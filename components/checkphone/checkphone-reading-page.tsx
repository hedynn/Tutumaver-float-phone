"use client";

import { usePhoneHistory } from "./checkphone-history";
import { useEffect, useMemo, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { BookOpenText, ChevronLeft, Highlighter, LibraryBig, NotebookText, RefreshCw, Trash2 } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type {
  CheckPhoneReadingBook,
  CheckPhoneReadingPayload,
  CheckPhoneSnapshot,
} from "@/lib/checkphone-config";
import { generateCheckPhoneReading } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";
import { checkPhoneHistoricalDayFromId } from "@/lib/checkphone-historical-run";
import { checkPhoneRecordDate, sortCheckPhoneRecords } from "@/lib/checkphone-record-date";

type CheckPhoneReadingPageProps = {
  character: Character;
  onBack: () => void;
};

type ReadingTabId = "current" | "highlights" | "library" | "notes";

const READING_TABS: Array<{ id: ReadingTabId; label: string; icon: typeof BookOpenText }> = [
  { id: "current", label: "在读", icon: BookOpenText },
  { id: "highlights", label: "书摘", icon: Highlighter },
  { id: "library", label: "书架", icon: LibraryBig },
  { id: "notes", label: "笔记", icon: NotebookText },
];

const READING_TITLES: Record<ReadingTabId, string> = {
  current: "继续阅读",
  highlights: "书摘",
  library: "书库",
  notes: "读书笔记",
};

const BOOK_STATUS: Record<CheckPhoneReadingBook["status"], string> = {
  reading: "在读",
  finished: "已读完",
  wishlist: "想读",
  paused: "暂停",
};

function ReadingCover({ book }: { book: CheckPhoneReadingBook }) {
  return (
    <div className={`cp-reader-cover cp-reader-cover--${book.tone}`} aria-hidden="true">
      <span>{book.author}</span>
      <strong>{book.title}</strong>
      <span className="cp-reader-cover-mark">{book.coverIcon}</span>
    </div>
  );
}

function ReadingBookCard({ book, onOpen }: { book: CheckPhoneReadingBook; onOpen: () => void }) {
  return (
    <button type="button" data-list-item={book.id} className="cp-reader-library-item" onClick={onOpen}>
      <ReadingCover book={book} />
      <strong>{book.title}</strong>
      <span>{book.author}</span>
      <span className="cp-reader-book-progress">{book.progressLabel || BOOK_STATUS[book.status]}</span>
    </button>
  );
}

function bookProgress(label: string): number | null {
  const match = label.match(/(\d+(?:\.\d+)?)\s*[%％]/);
  if (!match) return null;
  return Math.min(100, Number(match[1]));
}

export function CheckPhoneReadingPage({ character, onBack }: CheckPhoneReadingPageProps) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhoneReadingPayload> | null>(null);
  const [selectedTab, setSelectedTab] = useState<ReadingTabId>("current");
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "reading", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [debugSanitizedOutput, setDebugSanitizedOutput] = useState<string | null>(null);
  const [debugParseError, setDebugParseError] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const historyTools = usePhoneHistory(snapshot, setSnapshot, loading);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseError(null);
    setSnapshot(null);
    setSelectedTab("current");
    setSelectedBookId(null);
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhoneReadingPayload>(character.id, "reading");
      if (cancelled) return;
      setSnapshot(cached);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [character.id]);

  async function handleRefresh() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseError(null);
    const {
      payload,
      summary,
      error: nextError,
      debugRawOutput: nextDebugRawOutput,
      debugSanitizedOutput: nextDebugSanitizedOutput,
      debugParseError: nextDebugParseError,
    } = await generateCheckPhoneReading(
      character.id,
      snapshot?.payload ?? null,
      snapshot?.updatedAt,
    );
    if (payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhoneReadingPayload> = {
        id: `${character.id}:reading`,
        characterId: character.id,
        appId: "reading",
        generatedAt: snapshot?.generatedAt ?? now,
        updatedAt: now,
        summary,
        payload,
      };
      await savePhoneSnapshot(nextSnapshot);
      setSnapshot(nextSnapshot);
      setSelectedBookId(null);
    }
    setError(nextError ?? null);
    setDebugRawOutput(nextDebugRawOutput ?? null);
    setDebugSanitizedOutput(nextDebugSanitizedOutput ?? null);
    setDebugParseError(nextDebugParseError ?? null);
    setLoading(false);
    setLoaded(true);
  }

  async function handleClear() {
    if (loading) return;
    await clearPhoneSnapshot(character.id, "reading");
    setSnapshot(null);
    setSelectedTab("current");
    setSelectedBookId(null);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseError(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const referenceIso = snapshot?.updatedAt ?? snapshot?.generatedAt;
  const noteDates = useMemo(
    () => new Map((payload?.notes ?? []).map(note => [note.id, checkPhoneRecordDate(checkPhoneHistoricalDayFromId(note.id) || note.updatedLabel, referenceIso)])),
    [payload?.notes, referenceIso],
  );
  const recentNotes = useMemo(
    () => sortCheckPhoneRecords(payload?.notes ?? [], note => noteDates.get(note.id)?.order ?? null),
    [payload?.notes, noteDates],
  );
  const allBooks = useMemo(() => {
    const seen = new Set<string>();
    const books = [...(payload?.currentBooks ?? []), ...(payload?.libraryBooks ?? [])];
    return books.filter((book) => {
      if (seen.has(book.id)) return false;
      seen.add(book.id);
      return true;
    });
  }, [payload]);
  const activeBook = useMemo(
    () => allBooks.find((book) => book.id === selectedBookId) ?? null,
    [allBooks, selectedBookId],
  );
  const activeBookHighlights = useMemo(
    () => activeBook && payload ? payload.highlights.filter((item) => item.bookId === activeBook.id).slice(0, 2) : [],
    [activeBook, payload],
  );
  const activeBookNotes = useMemo(
    () => activeBook ? recentNotes.filter((item) => item.bookId === activeBook.id).slice(0, 2) : [],
    [activeBook, recentNotes],
  );

  const [featuredBook, ...otherCurrentBooks] = payload?.currentBooks ?? [];
  const featuredProgress = featuredBook ? bookProgress(featuredBook.progressLabel) : null;

  const backAction = activeBook
    ? () => setSelectedBookId(null)
    : onBack;

  return (
    <div className="cp-reading-module cp-reader-library">
      <header className="cp-reading-appbar">
        <button type="button" className="cp-float-back" onClick={backAction} aria-label="返回">
          <ChevronLeft size={22} strokeWidth={2.5} />
        </button>
        <div className="cp-appbar-actions">
          <button type="button" className="cp-float-refresh" onClick={handleRefresh} disabled={loading} aria-label="刷新书库">
            <RefreshCw size={18} strokeWidth={2.5} className={loading ? "cp-spin" : ""} />
          </button>
          <button
            type="button"
            className="cp-float-clear"
            onClick={() => setConfirmClearOpen(true)}
            disabled={loading || !snapshot}
            aria-label="清空书库"
          >
            <Trash2 size={17} strokeWidth={2.25} />
          </button>
        </div>
      </header>

      {loading && (
        <div className="cp-refresh-indicator cp-refresh-indicator--floating" aria-live="polite">
          <span className="cp-refresh-indicator-text">正在刷新阅读</span>
          <span className="cp-refresh-indicator-dots" aria-hidden="true">
            <i></i><i></i><i></i>
          </span>
        </div>
      )}

      <div className="cp-reading-body">
        {!loaded && <div className="cp-reading-status">正在同步书库…</div>}

        {loaded && !payload && !loading && (
          <div className="cp-reading-status cp-empty-copy">
            <p>暂无阅读内容</p>
            <span className="cp-reading-hint">点刷新同步在读书摘书架和笔记</span>
          </div>
        )}

        {error ? (
          <CheckPhoneDebugErrorCard
            error={error}
            debugRawOutput={debugRawOutput}
            debugSanitizedOutput={debugSanitizedOutput}
            debugParseError={debugParseError}
          />
        ) : null}

        {payload && (
          <>
            <div key={selectedTab} className="cp-reading-scroll cp-reader-page">
              <h1 className="cp-reader-page-title">{READING_TITLES[selectedTab]}</h1>

              {selectedTab === "current" && (
                <>
                  {featuredBook && (
                    <button {...historyTools.hold("currentBooks", featuredBook.id)} className="cp-reader-featured" type="button" onClick={() => setSelectedBookId(featuredBook.id)}>
                      <ReadingCover book={featuredBook} />
                      <div className="cp-reader-featured-info">
                        <strong>{featuredBook.title}</strong>
                        <span>{featuredBook.author}</span>
                        {featuredBook.summary && <p>{featuredBook.summary}</p>}
                        {featuredProgress !== null && <progress max={100} value={featuredProgress} aria-label="阅读进度" />}
                        <span className="cp-reader-book-progress">{featuredBook.progressLabel || BOOK_STATUS[featuredBook.status]}</span>
                      </div>
                    </button>
                  )}
                  {otherCurrentBooks.length > 0 && (
                    <section className="cp-reader-current">
                      <h2>其他在读</h2>
                      <div className="cp-reader-shelf">
                        {otherCurrentBooks.map((book) => historyTools.card("currentBooks", book, <ReadingBookCard key={book.id} book={book} onOpen={() => setSelectedBookId(book.id)} />))}
                      </div>
                    </section>
                  )}
                  {(payload.profile.status || payload.profile.summary) && (
                    <aside className="cp-reader-journal">
                      <h2>阅读手记</h2>
                      <p><CheckPhoneBilingualText text={payload.profile.status || payload.profile.summary || ""} tone="reading" /></p>
                      <span>{[character.name, payload.profile.updatedLabel].filter(Boolean).join(" · ")}</span>
                    </aside>
                  )}
                  {!featuredBook && <p className="cp-reader-empty">暂无在读书籍</p>}
                </>
              )}

              {selectedTab === "highlights" && (
                <section className="cp-reading-list">
                  {!payload.highlights.length && <p className="cp-reader-empty">暂无书摘</p>}
                  {payload.highlights.map((item) => {
                    const book = allBooks.find((entry) => entry.id === item.bookId);
                    return (
                      historyTools.row("highlights", item, <article
                        key={item.id}
                        className="cp-reading-highlight-card"
                      >
                        <strong><CheckPhoneBilingualText text={item.quote} tone="reading" /></strong>
                        <p><CheckPhoneBilingualText text={item.note} tone="reading" /></p>
                        <div className="cp-reading-meta-row">
                          <span><CheckPhoneBilingualText text={book?.title || "未知书籍"} tone="reading" /></span>
                          <em>{item.chapterLabel}</em>
                        </div>
                      </article>)
                    );
                  })}
                </section>
              )}

              {selectedTab === "library" && (
                <section className="cp-reader-shelf">
                  {!payload.libraryBooks.length && <p className="cp-reader-empty">书架里暂无书籍</p>}
                  {payload.libraryBooks.map((book) => (
                    historyTools.card("libraryBooks", book, <ReadingBookCard key={book.id} book={book} onOpen={() => setSelectedBookId(book.id)} />)
                  ))}
                </section>
              )}

              {selectedTab === "notes" && (
                <section className="cp-reading-list">
                  {!recentNotes.length && <p className="cp-reader-empty">暂无笔记</p>}
                  {recentNotes.map((item) => {
                    const book = allBooks.find((entry) => entry.id === item.bookId);
                    return (
                      historyTools.row("notes", item, <article
                        key={item.id}
                        className="cp-reading-note-card"
                      >
                        <strong><CheckPhoneBilingualText text={item.title} tone="reading" /></strong>
                        <p><CheckPhoneBilingualText text={item.body} tone="reading" /></p>
                        <div className="cp-reading-meta-row">
                          <span><CheckPhoneBilingualText text={book?.title || "未知书籍"} tone="reading" /></span>
                          <em>{noteDates.get(item.id)?.label ?? item.updatedLabel}</em>
                        </div>
                      </article>)
                    );
                  })}
                </section>
              )}
            </div>

            <nav className="cp-reading-tabbar" aria-label="阅读导航">
              {READING_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = selectedTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`cp-reading-tab ${active ? "is-active" : ""}`}
                    onClick={() => setSelectedTab(tab.id)}
                  >
                    <Icon size={16} strokeWidth={2.1} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </>
        )}

      </div>

      {payload && activeBook && (
        <div
          className="cp-reading-book-modal-backdrop"
          role="presentation"
          onClick={() => setSelectedBookId(null)}
        >
          <article
            className="cp-reading-book-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${activeBook.title} 详情`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="cp-reading-book-modal-close"
              onClick={() => setSelectedBookId(null)}
              aria-label="关闭图书详情"
            >
              ×
            </button>
            <div className="cp-reading-book-modal-scroll">
              <div className="cp-reading-book-modal-head">
                <ReadingCover book={activeBook} />
                <div className="cp-reading-book-modal-title">
                  <span>{activeBook.author}</span>
                  <h3><CheckPhoneBilingualText text={activeBook.title} tone="reading" /></h3>
                  <div className="cp-reading-meta-row cp-reading-book-modal-meta">
                    <span>{activeBook.progressLabel}</span>
                    <em>{BOOK_STATUS[activeBook.status]}</em>
                  </div>
                </div>
              </div>
              <div className="cp-reading-tag-row">
                {activeBook.tags.map((tag) => <em key={tag}>#{tag}</em>)}
              </div>
              {activeBook.summary && (
                <section className="cp-reader-book-about">
                  <h4>图书简介</h4>
                  <p className="cp-reading-detail-body"><CheckPhoneBilingualText text={activeBook.summary} tone="reading" /></p>
                </section>
              )}
              {(activeBookHighlights.length > 0 || activeBookNotes.length > 0) && (
                <div className="cp-reading-related cp-reading-book-modal-related">
                  {activeBookHighlights.length > 0 && (
                    <>
                      <div className="cp-reading-section-head">相关书摘</div>
                      {activeBookHighlights.map((item) => (
                        <div key={item.id} className="cp-reading-related-card">
                          <strong><CheckPhoneBilingualText text={item.quote} tone="reading" /></strong>
                          <p><CheckPhoneBilingualText text={item.note} tone="reading" /></p>
                        </div>
                      ))}
                    </>
                  )}
                  {activeBookNotes.length > 0 && (
                    <>
                      <div className="cp-reading-section-head">相关笔记</div>
                      {activeBookNotes.map((item) => (
                        <div key={item.id} className="cp-reading-related-card">
                          <strong><CheckPhoneBilingualText text={item.title} tone="reading" /></strong>
                          <p><CheckPhoneBilingualText text={item.body} tone="reading" /></p>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </article>
        </div>
      )}

      {historyTools.panel}
      {confirmClearOpen && (
        <ConfirmDialog
          title="清空阅读内容？"
          message="确认后会清空当前阅读缓存。之后重新刷新时，不会再带入旧阅读内容。"
          variant="danger"
          confirmLabel="确认清空"
          cancelLabel="取消"
          onConfirm={handleClear}
          onCancel={() => setConfirmClearOpen(false)}
        />
      )}
    </div>
  );
}
