"use client";

import { BrowserApp } from "@/components/browser/browser-app";
import { useEffect, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { Bookmark, Clock, Globe, RefreshCw, Trash2, ChevronDown, ShieldCheck } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type { CheckPhoneBrowserPayload, CheckPhoneSnapshot } from "@/lib/checkphone-config";
import { generateCheckPhoneBrowser } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";
import { formatChatUiTime } from "@/lib/chat-time";

type CheckPhoneBrowserPageProps = { character: Character; onBack: () => void };

type BrowserTab = "history" | "bookmarks";

function OrdinaryBrowserPage({ character }: CheckPhoneBrowserPageProps) {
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
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setSnapshot(null);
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
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseMode(null);
    setDebugParseError(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  useEffect(() => {
    const onToolbarAction = (event: Event) => {
      const action = (event as CustomEvent<{ action?: string }>).detail?.action;
      if (action === "refresh") void handleRefresh();
      if (action === "bookmarks") { setActiveTab("bookmarks"); setExpandedId(null); }
      if (action === "history") { setActiveTab("history"); setExpandedId(null); }
      if (action === "clear") setConfirmClearOpen(true);
    };
    window.addEventListener("checkphone-browser-action", onToolbarAction);
    return () => window.removeEventListener("checkphone-browser-action", onToolbarAction);
  }, [loading, snapshot, character.id]);

  const payload = snapshot?.payload ?? null;
  const history = payload?.history ?? [];
  const bookmarks = payload?.bookmarks ?? [];
  const activeItems = activeTab === "history" ? history : bookmarks;

  return (
    <div className="cp-browser-module cp-safari-module">
      <div className="cp-safari-content">
        <div className="cp-safari-heading">
          <div>
            <p className="cp-safari-eyebrow">{activeTab === "history" ? "RECENT ACTIVITY" : "SAVED PAGES"}</p>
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
          <button type="button" role="tab" aria-selected={activeTab === "history"} className={activeTab === "history" ? "active" : ""} onClick={() => { setActiveTab("history"); setExpandedId(null); }}>
            <Clock size={14} /> 历史记录
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "bookmarks"} className={activeTab === "bookmarks" ? "active" : ""} onClick={() => { setActiveTab("bookmarks"); setExpandedId(null); }}>
            <Bookmark size={14} /> 收藏夹
          </button>
        </div>

        {loading && <div className="cp-safari-loading" aria-live="polite"><RefreshCw size={14} className="cp-spin" /> 正在同步浏览记录…</div>}
        {!loaded && <div className="cp-safari-state">正在打开浏览器…</div>}
        {loaded && !payload && !loading && !error && (
          <div className="cp-safari-empty"><Globe size={28} /><strong>暂无浏览记录</strong><span>刷新后同步角色手机中的历史记录与收藏</span></div>
        )}
        {error && <CheckPhoneDebugErrorCard title="暂时无法解析浏览器内容。" error={error} debugParseMode={debugParseMode} debugParseError={debugParseError} debugRawOutput={debugRawOutput} debugSanitizedOutput={debugSanitizedOutput} />}

        {loaded && payload && (
          <section className="cp-safari-list-section" aria-label={activeTab === "history" ? "历史记录列表" : "收藏夹列表"}>
            <div className="cp-safari-list-caption">{activeTab === "history" ? `${history.length} 条浏览记录` : `${bookmarks.length} 个收藏网页`}</div>
            {!activeItems.length && <div className="cp-safari-empty-list">{activeTab === "history" ? "暂无历史记录" : "暂无收藏网页"}</div>}
            {activeTab === "history" && history.map((item) => {
              const expanded = expandedId === item.id;
              return (
                <article key={item.id} className={`cp-safari-row ${expanded ? "expanded" : ""}`}>
                  <button type="button" className="cp-safari-row-main" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : item.id)}>
                    <span className="cp-safari-favicon"><Globe size={17} /></span>
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title"><CheckPhoneBilingualText text={item.title} tone="browser" variant="inline" /></span>
                      <span className="cp-safari-row-url">{item.urlLabel}</span>
                      {item.content && <span className="cp-safari-row-snippet"><CheckPhoneBilingualText text={item.content} tone="browser" /></span>}
                    </span>
                    <span className="cp-safari-row-meta"><time>{formatChatUiTime(item.createdAt) || item.createdAt}</time><ChevronDown size={15} /></span>
                  </button>
                  {expanded && (item.context || item.innerThought) && (
                    <div className="cp-safari-row-details">
                      {item.context && <p><b>浏览情境</b><span><CheckPhoneBilingualText text={item.context} tone="browser" /></span></p>}
                      {item.innerThought && <p><b>当时想法</b><span><CheckPhoneBilingualText text={item.innerThought} tone="browser" /></span></p>}
                    </div>
                  )}
                </article>
              );
            })}
            {activeTab === "bookmarks" && bookmarks.map((item) => {
              const expanded = expandedId === item.id;
              return (
                <article key={item.id} className={`cp-safari-row cp-safari-bookmark-row ${expanded ? "expanded" : ""}`}>
                  <button type="button" className="cp-safari-row-main" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : item.id)}>
                    <span className="cp-safari-favicon cp-safari-bookmark-favicon"><Bookmark size={16} /></span>
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title"><CheckPhoneBilingualText text={item.title} tone="browser" variant="inline" /></span>
                      <span className="cp-safari-row-url">{item.urlLabel}</span>
                      {item.content && <span className="cp-safari-row-snippet"><CheckPhoneBilingualText text={item.content} tone="browser" /></span>}
                    </span>
                    <span className="cp-safari-row-meta"><span className="cp-safari-category">{item.categoryLabel}</span><ChevronDown size={15} /></span>
                  </button>
                  {expanded && item.reason && <div className="cp-safari-row-details"><p><b>收藏原因</b><span><CheckPhoneBilingualText text={item.reason} tone="browser" /></span></p></div>}
                </article>
              );
            })}
          </section>
        )}
        <div className="cp-safari-privacy"><ShieldCheck size={13} /> 角色手机中的模拟浏览记录</div>
      </div>
      {confirmClearOpen && <ConfirmDialog title="清空浏览器内容？" message="确认后会清空当前浏览器缓存。之后重新刷新时，不会再带入旧浏览内容。" variant="danger" confirmLabel="确认清空" cancelLabel="取消" onConfirm={handleClear} onCancel={() => setConfirmClearOpen(false)} />}
    </div>
  );
}

export function CheckPhoneBrowserPage(props: CheckPhoneBrowserPageProps) {
  return <BrowserApp owner={props.character.id} onClose={props.onBack} ordinary={<OrdinaryBrowserPage {...props} />} />;
}
