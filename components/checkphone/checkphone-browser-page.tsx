"use client";

import { BrowserApp } from "@/components/browser/browser-app";
import { useEffect, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { Bookmark, Clock, Globe, RefreshCw, Trash2, Search, ChevronRight, X } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { normalizeBilingualTextInput, splitBilingualText } from "@/lib/bilingual-text";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type { CheckPhoneBrowserPayload, CheckPhoneSnapshot } from "@/lib/checkphone-config";
import { generateCheckPhoneBrowser } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";

type CheckPhoneBrowserPageProps = { character: Character; onBack: () => void };

type BrowserTab = "history" | "bookmarks";

type SafariTheme = "editorial" | "commerce" | "social" | "technology" | "travel" | "guide" | "neutral";

function readBrowserText(value: string) {
  const normalized = normalizeBilingualTextInput(value);
  const split = splitBilingualText(normalized);
  return { title: split?.original ?? normalized, translation: split?.translated };
}

function classifySiteLabel(label: string): SafariTheme | undefined {
  if (/(?:\b(?:auto|autos|car|cars|vehicle|automotive)\b|汽车|防冻液|胎压|车主|车型|用车|冬季保养)/i.test(label)) return "guide";
  if (/(?:\b(?:youtube|bilibili|tiktok|instagram|weibo|reddit|forum|community|social|video)\b|论坛|社交|视频|帖子|社区)/i.test(label)) return "social";
  if (/(?:\b(?:shop|store|mall|market|amazon|taobao|tmall|jd)\b|淘宝|天猫|京东|购物|旗舰店|商品|优惠)/i.test(label)) return "commerce";
  if (/(?:\b(?:travel|trip|hotel|flight|booking)\b|旅游|旅行|酒店|机票|景点|民宿)/i.test(label)) return "travel";
  if (/(?:\b(?:github|developer|docs|software|technology|tech)\b|代码|编程|开发文档|技术资料)/i.test(label)) return "technology";
  if (/(?:\b(?:news|journal|times|daily|report)\b|新闻|资讯|报道|专栏|时政|财经)/i.test(label)) return "editorial";
  return undefined;
}

function inferSafariTheme(item: SafariPageItem, hostname: string): SafariTheme {
  const category = "categoryLabel" in item ? item.categoryLabel : "";
  return classifySiteLabel(hostname) ?? classifySiteLabel(item.siteTitle ?? "")
    ?? classifySiteLabel(category) ?? classifySiteLabel(item.title) ?? "neutral";
}

function getSafariSourceLabel(value: string): string {
  const text = value.trim();
  if (!text || text === "未记录网址") return "";
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const host = new URL(candidate).hostname.replace(/^www\./i, "");
    return host.includes(".") ? host : text;
  } catch {
    return text;
  }
}

// The original site banner used these section mastheads when an entry had no explicit site name.
const defaultSiteMasthead: Record<SafariTheme, string> = {
  editorial: "EDITORIAL", commerce: "SHOPPING", social: "COMMUNITY",
  technology: "TECHNOLOGY", travel: "TRAVEL GUIDE", guide: "Auto Guide", neutral: "WEB ARTICLE",
};

const siteSection: Record<SafariTheme, string> = {
  editorial: "资讯", commerce: "购物指南", social: "社区", technology: "技术资料",
  travel: "旅行指南", guide: "用车指南", neutral: "",
};

const siteLayouts = {
  guide: "compact", technology: "compact", neutral: "compact",
  commerce: "paper", editorial: "paper", travel: "center", social: "center",
} as const;

const siteMarks = {
  guide: "M1 23 13 5l5 8M8 23 18 8l5 7M12 23q7-9 21-7M18 23q6-5 14-4",
  technology: "m11 6-9 8 9 8M23 6l9 8-9 8M20 3l-6 22",
  neutral: "M2 21 12 7h8L10 21ZM15 21 25 7h7L23 21Z",
  travel: "m1 18 10-11 5 5 7-9 10 13M8 21q8-6 19-5-14 3-9 5t-6 5",
  social: "M3 3h21v14H11l-6 5v-5H3ZM28 9h4v13h-3v4l-6-4h-8",
};

function SiteBanner({ theme, name }: { theme: SafariTheme; name: string }) {
  return (
    <header className="cp-safari-site-banner">
      {theme === "commerce" || theme === "editorial" ? (
        <svg aria-hidden="true" width="150" height="68" viewBox="0 0 150 68" className="cp-site-lines">
          {Array.from({ length: 14 }, (_, i) => (
            <path key={i} transform={`translate(${i * 10 - 55} 0)`} d="M0 74C23 25 49 65 68 27S110 18 122 -10" />
          ))}
        </svg>
      ) : (
        <svg aria-hidden="true" width="32" height="26" viewBox="0 0 34 28" fill="none" stroke="currentColor"
          strokeWidth={theme === "guide" ? 2.7 : 1.7} strokeLinejoin="round" strokeLinecap="round">
          <path d={siteMarks[theme]} />
        </svg>
      )}
      <span className="cp-safari-site-name" title={name}>{name}</span>
      {siteLayouts[theme] === "compact" && siteSection[theme] && <small>{siteSection[theme]}</small>}
    </header>
  );
}

type PageBlock = { type: "paragraph" | "heading"; text: string } | { type: "list"; items: string[] };

function browserPageBlocks(content: string): PageBlock[] {
  const normalized = normalizeBilingualTextInput(content);
  // Avoid separating a shared bilingual translation from its original.
  if (splitBilingualText(normalized)) return [{ type: "paragraph", text: normalized }];
  const blocks: PageBlock[] = [];
  let lines: string[] = [];
  const flush = () => {
    if (lines.length) blocks.push({ type: "paragraph", text: lines.join("\n") });
    lines = [];
  };
  for (const line of normalized.split(/\r?\n/)) {
    const heading = line.match(/^\s*#{2,6}\s+(.+)$/);
    const bullet = line.match(/^\s*[-•]\s+(.+)$/);
    if (heading) {
      flush();
      blocks.push({ type: "heading", text: heading[1] });
    } else if (bullet) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.type === "list") last.items.push(bullet[1]);
      else blocks.push({ type: "list", items: [bullet[1]] });
    } else if (line.trim()) lines.push(line);
    else flush();
  }
  flush();
  return blocks;
}

type SafariPageItem = CheckPhoneBrowserPayload["history"][number] | CheckPhoneBrowserPayload["bookmarks"][number];

function SafariWebpage({ item }: { item: SafariPageItem }) {
  const title = readBrowserText(item.title);
  const source = getSafariSourceLabel(item.urlLabel);
  const theme = inferSafariTheme(item, source);
  const masthead = item.siteTitle?.trim()
    ? readBrowserText(item.siteTitle).title
    : theme === "neutral" && source ? source : defaultSiteMasthead[theme];
  const notes = "createdAt" in item
    ? [{ label: "浏览情境", value: item.context }, { label: "当时想法", value: item.innerThought }]
    : [{ label: "收藏原因", value: item.reason }];
  const visibleNotes = notes.filter(note => note.value?.trim());
  const body = item.content?.trim();
  const blocks = body && body !== item.title.trim() ? browserPageBlocks(body) : [];
  return (
    <div className="cp-safari-reading-page" data-theme={theme} data-layout={siteLayouts[theme]}>
      <SiteBanner theme={theme} name={masthead} />
      <article className="cp-safari-site-article">
        <header className="cp-safari-article-heading">
          {siteLayouts[theme] !== "compact" && siteSection[theme] && (
            <div className="cp-safari-article-kicker">{siteSection[theme]}</div>
          )}
          <h1>{title.title}</h1>
          {title.translation && <p className="cp-safari-article-subtitle">{title.translation}</p>}
        </header>
        <div className="cp-safari-reading-body">
          {!blocks.length && <p className="cp-safari-no-content">这条记录没有保存网页正文。</p>}
          {blocks.map((block, index) => {
            if (block.type === "heading") return <h2 key={index}><CheckPhoneBilingualText text={block.text} tone="browser" /></h2>;
            if (block.type === "list") return <ul key={index}>{block.items.map((text, i) => <li key={i}><CheckPhoneBilingualText text={text} tone="browser" /></li>)}</ul>;
            return <p key={index}><CheckPhoneBilingualText text={block.text} tone="browser" /></p>;
          })}
        </div>
      </article>
      {visibleNotes.length > 0 && (
        <aside className="cp-safari-reading-notes" aria-label={"createdAt" in item ? "浏览记录" : "收藏记录"}>
          <dl>{visibleNotes.map(note => <div key={note.label}><dt>{note.label}</dt><dd><CheckPhoneBilingualText text={note.value} tone="browser" /></dd></div>)}</dl>
        </aside>
      )}
    </div>
  );
}

export function CheckPhoneBrowserPage({ character, onBack }: CheckPhoneBrowserPageProps) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhoneBrowserPayload> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "browser", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [debugSanitizedOutput, setDebugSanitizedOutput] = useState<string | null>(null);
  const [debugParseMode, setDebugParseMode] = useState<"raw" | "sanitized" | "failed" | null>(null);
  const [debugParseError, setDebugParseError] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<BrowserTab>("history");
  const [searchText, setSearchText] = useState("");
  const [selectedItem, setSelectedItem] = useState<CheckPhoneBrowserPayload["history"][number] | CheckPhoneBrowserPayload["bookmarks"][number] | null>(null);
  const [forwardItem, setForwardItem] = useState<CheckPhoneBrowserPayload["history"][number] | CheckPhoneBrowserPayload["bookmarks"][number] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setSnapshot(null);
    setSelectedItem(null);
    setForwardItem(null);
    setSearchText("");
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseMode(null);
    setDebugParseError(null);
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhoneBrowserPayload>(character.id, "browser");
      if (cancelled) return;
      setSnapshot(cached);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [character.id]);

  async function handleRefresh() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseMode(null);
    setDebugParseError(null);
    const result = await generateCheckPhoneBrowser(character.id, snapshot?.payload ?? null, snapshot?.updatedAt);
    if (result.payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhoneBrowserPayload> = {
        id: `${character.id}:browser`, characterId: character.id, appId: "browser",
        generatedAt: snapshot?.generatedAt ?? now, updatedAt: now, summary: result.summary, payload: result.payload,
      };
      await savePhoneSnapshot(nextSnapshot);
      setSnapshot(nextSnapshot);
    }
    setError(result.error ?? null);
    setDebugRawOutput(result.debugRawOutput ?? null);
    setDebugSanitizedOutput(result.debugSanitizedOutput ?? null);
    setDebugParseMode(result.debugParseMode ?? null);
    setDebugParseError(result.debugParseError ?? null);
    setLoading(false);
    setLoaded(true);
  }

  async function handleClear() {
    if (loading) return;
    await clearPhoneSnapshot(character.id, "browser");
    setSnapshot(null);
    setSelectedItem(null);
    setForwardItem(null);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseMode(null);
    setDebugParseError(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const history = payload?.history ?? [];
  const bookmarks = payload?.bookmarks ?? [];
  const query = searchText.trim().toLocaleLowerCase();
  const visibleHistory = history.filter((item) => !query || `${item.title} ${item.urlLabel}`.toLocaleLowerCase().includes(query));
  const visibleBookmarks = bookmarks.filter((item) => !query || `${item.title} ${item.urlLabel} ${item.categoryLabel}`.toLocaleLowerCase().includes(query));
  const visibleItems = activeTab === "history" ? visibleHistory : visibleBookmarks;
  const formatVisitedAt = (value: string) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
  };
  const articleTitle = selectedItem ? readBrowserText(selectedItem.title) : null;
  const ordinary = (
    <div className={`cp-browser-module cp-safari-module${selectedItem ? " is-reading" : ""}`}>
      <div key={selectedItem ? `detail:${selectedItem.id}` : "list"} className="cp-safari-content">
        {selectedItem ? (
          <SafariWebpage item={selectedItem} />
        ) : <>
        <div className="cp-safari-heading">
          <div>
            <h1>{activeTab === "history" ? "历史记录" : "个人收藏"}</h1>
          </div>
          <div className="cp-safari-heading-actions">
            <button type="button" className="cp-safari-icon-button" onClick={handleRefresh} disabled={loading} aria-label="刷新浏览记录">
              <RefreshCw size={18} className={loading ? "cp-spin" : ""} />
            </button>
            <button type="button" className="cp-safari-icon-button cp-safari-clear" onClick={() => setConfirmClearOpen(true)} disabled={loading || !snapshot} aria-label="清空浏览记录">
              <Trash2 size={17} />
            </button>
          </div>
        </div>

        <div className="cp-safari-segmented" role="tablist" aria-label="浏览器内容">
          <button type="button" role="tab" aria-selected={activeTab === "history"} className={activeTab === "history" ? "active" : ""} onClick={() => setActiveTab("history")}>
            <Clock size={14} /> 历史记录
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "bookmarks"} className={activeTab === "bookmarks" ? "active" : ""} onClick={() => setActiveTab("bookmarks")}>
            <Bookmark size={14} /> 收藏夹
          </button>
        </div>

        <div className="cp-safari-search">
          <Search size={16} aria-hidden="true" />
          <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder={activeTab === "history" ? "搜索历史记录" : "搜索收藏夹"} aria-label="搜索网页标题和网址" />
          {searchText ? <button type="button" onClick={() => setSearchText("")} aria-label="清除搜索"><X size={15} /></button> : null}
        </div>

        {loading && <div className="cp-safari-loading" aria-live="polite"><RefreshCw size={14} className="cp-spin" /> 正在同步浏览记录…</div>}
        {!loaded && <div className="cp-safari-state">正在打开浏览器…</div>}
        {loaded && !payload && !loading && !error && (
          <div className="cp-safari-empty"><Globe size={28} /><strong>暂无浏览记录</strong><span>刷新后同步角色手机中的历史记录与收藏</span></div>
        )}
        {error && <CheckPhoneDebugErrorCard title="暂时无法解析浏览器内容。" error={error} debugParseMode={debugParseMode} debugParseError={debugParseError} debugRawOutput={debugRawOutput} debugSanitizedOutput={debugSanitizedOutput} />}

        {loaded && payload && (
          <section className="cp-safari-list-section" aria-label={activeTab === "history" ? "历史记录列表" : "收藏夹列表"}>
            <div className="cp-safari-list-caption">{query ? `找到 ${visibleItems.length} 条结果` : activeTab === "history" ? `${history.length} 条浏览记录` : `${bookmarks.length} 个收藏网页`}</div>
            {!visibleItems.length && <div className="cp-safari-empty-list">{query ? "没有找到相关网页" : activeTab === "history" ? "暂无历史记录" : "暂无收藏网页"}</div>}
            {activeTab === "history" && visibleHistory.map((item) => {
              return (
                <article key={item.id} data-list-item={item.id} className="cp-safari-row">
                  <button type="button" className="cp-safari-row-main" onClick={() => { setSelectedItem(item); setForwardItem(null); }}>
                    <span className="cp-safari-favicon"><Globe size={17} /></span>
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title">{readBrowserText(item.title).title}</span>
                      <span className="cp-safari-row-url">{item.urlLabel}</span>
                      {item.content?.trim() ? <span className="cp-safari-row-snippet">{readBrowserText(item.content).title}</span> : null}
                      <time className="cp-safari-row-time">{formatVisitedAt(item.createdAt)}</time>
                    </span>
                    <span className="cp-safari-row-meta" aria-hidden="true"><ChevronRight size={16} /></span>
                  </button>
                </article>
              );
            })}
            {activeTab === "bookmarks" && visibleBookmarks.map((item) => {
              return (
                <article key={item.id} data-list-item={item.id} className="cp-safari-row cp-safari-bookmark-row">
                  <button type="button" className="cp-safari-row-main" onClick={() => { setSelectedItem(item); setForwardItem(null); }}>
                    <span className="cp-safari-favicon cp-safari-bookmark-favicon"><Bookmark size={16} /></span>
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title">{readBrowserText(item.title).title}</span>
                      <span className="cp-safari-row-url">{item.urlLabel}</span>
                    </span>
                    <span className="cp-safari-row-meta" aria-hidden="true"><ChevronRight size={16} /></span>
                  </button>
                </article>
              );
            })}
          </section>
        )}
        </>}
      </div>
      {confirmClearOpen && <ConfirmDialog title="清空浏览器内容？" message="确认后会清空当前浏览器缓存。之后重新刷新时，不会再带入旧浏览内容。" variant="danger" confirmLabel="确认清空" cancelLabel="取消" onConfirm={handleClear} onCancel={() => setConfirmClearOpen(false)} />}
    </div>
  );
  return (
    <BrowserApp
      owner={character.id}
      onClose={onBack}
      ordinary={ordinary}
      ordinaryToolbar={{
        address: selectedItem?.urlLabel,
        onBack: selectedItem ? () => { setForwardItem(selectedItem); setSelectedItem(null); } : onBack,
        onForward: !selectedItem && forwardItem ? () => { setSelectedItem(forwardItem); setForwardItem(null); } : undefined,
        share: selectedItem && articleTitle ? { title: articleTitle.title, text: selectedItem.urlLabel } : undefined,
        onRefresh: handleRefresh,
        refreshDisabled: loading,
        onBookmarks: () => { setSelectedItem(null); setForwardItem(null); setActiveTab("bookmarks"); },
      }}
    />
  );
}
