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

type SafariTheme = "editorial" | "commerce" | "social" | "technology" | "travel" | "neutral";

function readBrowserText(value: string) {
  const normalized = normalizeBilingualTextInput(value);
  const split = splitBilingualText(normalized);
  return { title: split?.original ?? normalized, translation: split?.translated };
}

function inferSafariTheme(item: CheckPhoneBrowserPayload["history"][number] | CheckPhoneBrowserPayload["bookmarks"][number]): SafariTheme {
  const category = "categoryLabel" in item ? item.categoryLabel : "";
  const source = `${item.urlLabel} ${item.title} ${category} ${(item.content || "").slice(0, 500)}`.toLocaleLowerCase();
  if (/(shop|store|mall|market|淘宝|天猫|京东|商品|购物|价格|优惠|购买|旗舰店)/i.test(source)) return "commerce";
  if (/(video|youtube|bilibili|tiktok|instagram|weibo|social|community|论坛|社交|视频|短视频|动态|帖子)/i.test(source)) return "social";
  if (/(travel|trip|hotel|flight|booking|旅游|旅行|酒店|机票|景点|攻略|民宿)/i.test(source)) return "travel";
  if (/(github|developer|docs\.|api\.|software|technology|tech|代码|开发|编程|技术|人工智能|ai模型)/i.test(source)) return "technology";
  if (/(news|journal|times|post|daily|report|新闻|资讯|报道|专栏|时政|财经|文章)/i.test(source)) return "editorial";
  return "neutral";
}

function getSafariSourceLabel(value: string): string {
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    return new URL(candidate).hostname.replace(/^www\./i, "");
  } catch {
    return value.split("/")[0].replace(/^www\./i, "");
  }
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
  const selectedIsHistory = selectedItem ? "createdAt" in selectedItem : false;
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
          <>
            <article className="cp-safari-reading-page" data-theme={inferSafariTheme(selectedItem)}>
              <div className="cp-safari-site-banner" aria-hidden="true">
                <span>{({ editorial: "EDITORIAL", commerce: "SHOPPING", social: "COMMUNITY", technology: "TECHNOLOGY", travel: "TRAVEL GUIDE", neutral: "WEB ARTICLE" } as const)[inferSafariTheme(selectedItem)]}</span>
                <i />
              </div>
              <div className="cp-safari-article-heading">
                <div className="cp-safari-article-kicker">
                  <span>{({ editorial: "ARTICLE", commerce: "SHOPPING GUIDE", social: "VIDEO · COMMUNITY", technology: "TECH NOTES", travel: "TRAVEL JOURNAL", neutral: "WEB PAGE" } as const)[inferSafariTheme(selectedItem)]}</span>
                  <span>{getSafariSourceLabel(selectedItem.urlLabel)}</span>
                </div>
                <h1>{articleTitle?.title}</h1>
                {articleTitle?.translation && <p className="cp-safari-article-subtitle">{articleTitle.translation}</p>}
              </div>
              <div className="cp-safari-reading-body">
                {(selectedItem.content || selectedItem.title).split(/\n\s*\n/).filter(Boolean).map((paragraph, index) => (
                  <p key={index}><CheckPhoneBilingualText text={paragraph} tone="browser" /></p>
                ))}
              </div>
              {selectedIsHistory ? (
                <div className="cp-safari-reading-notes">
                  {(selectedItem as CheckPhoneBrowserPayload["history"][number]).context ? (
                    <section className="cp-safari-reading-note">
                      <span className="cp-safari-reading-note-label">浏览情境</span>
                      <p><CheckPhoneBilingualText text={(selectedItem as CheckPhoneBrowserPayload["history"][number]).context} tone="browser" /></p>
                    </section>
                  ) : null}
                  {(selectedItem as CheckPhoneBrowserPayload["history"][number]).innerThought ? (
                    <section className="cp-safari-reading-note cp-safari-reading-note-thought">
                      <span className="cp-safari-reading-note-label">当时想法</span>
                      <p><CheckPhoneBilingualText text={(selectedItem as CheckPhoneBrowserPayload["history"][number]).innerThought} tone="browser" /></p>
                    </section>
                  ) : null}
                </div>
              ) : (selectedItem as CheckPhoneBrowserPayload["bookmarks"][number]).reason ? (
                <div className="cp-safari-reading-notes">
                  <section className="cp-safari-reading-note cp-safari-reading-note-thought">
                    <span className="cp-safari-reading-note-label">收藏原因</span>
                    <p><CheckPhoneBilingualText text={(selectedItem as CheckPhoneBrowserPayload["bookmarks"][number]).reason} tone="browser" /></p>
                  </section>
                </div>
              ) : null}
            </article>
          </>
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
