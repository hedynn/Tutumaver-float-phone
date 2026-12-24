"use client";

import { checkPhoneRecordDate, sortCheckPhoneRecords } from "@/lib/checkphone-record-date";
import { usePhoneHistory } from "./checkphone-history";
import { useEffect, useMemo, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { ChevronLeft, RefreshCw, Trash2, Search, Share2, MoreHorizontal, ListChecks, Paperclip, PenTool, SquarePen, Pin } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type {
  CheckPhoneNotesPayload,
  CheckPhoneSnapshot,
} from "@/lib/checkphone-config";
import { generateCheckPhoneNotes } from "@/lib/checkphone-engine";
import {
  clearPhoneSnapshot,
  loadPhoneSnapshot,
  savePhoneSnapshot,
} from "@/lib/checkphone-storage";

type CheckPhoneNotesPageProps = {
  character: Character;
  onBack: () => void;
};

export function CheckPhoneNotesPage({
  character,
  onBack,
}: CheckPhoneNotesPageProps) {
  const [snapshot, setSnapshot] =
    useState<CheckPhoneSnapshot<CheckPhoneNotesPayload> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "notes", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const historyTools = usePhoneHistory(snapshot, setSnapshot, loading);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setDebugRawOutput(null);
    setSnapshot(null);
    setSelectedNoteId(null);
    setSearchQuery("");
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhoneNotesPayload>(
        character.id,
        "notes",
      );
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
    if (!setLoading(true)) return;
    setError(null);
    setDebugRawOutput(null);
    const {
      payload,
      summary,
      error: nextError,
      debugRawOutput: nextDebugRawOutput,
    } = await generateCheckPhoneNotes(
      character.id,
      snapshot?.payload ?? null,
      snapshot?.updatedAt,
    );
    if (payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhoneNotesPayload> = {
        id: `${character.id}:notes`,
        characterId: character.id,
        appId: "notes",
        generatedAt: snapshot?.generatedAt ?? now,
        updatedAt: now,
        summary,
        payload,
      };
      await savePhoneSnapshot(nextSnapshot);
      setSnapshot(nextSnapshot);
    }
    setError(nextError ?? null);
    setDebugRawOutput(nextDebugRawOutput ?? null);
    setLoading(false);
    setLoaded(true);
  }

  async function handleClear() {
    if (loading) return;
    await clearPhoneSnapshot(character.id, "notes");
    setSnapshot(null);
    setError(null);
    setDebugRawOutput(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const noteDates = useMemo(
    () => new Map((payload?.notes ?? []).map(note => [note.id, checkPhoneRecordDate(note.updatedLabel, snapshot?.updatedAt ?? snapshot?.generatedAt)])),
    [payload, snapshot?.updatedAt, snapshot?.generatedAt],
  );
  const notes = useMemo(
    () => sortCheckPhoneRecords(payload?.notes ?? [], note => noteDates.get(note.id)?.order ?? null, note => note.pinned === true),
    [payload, noteDates],
  );
  const selectedNote = useMemo(
    () => notes.find((note) => note.id === selectedNoteId) ?? null,
    [notes, selectedNoteId],
  );
  const visibleNotes = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) return notes;
    return notes.filter((note) => `${note.title} ${note.preview} ${note.body} ${note.tagLabel ?? ""}`.toLocaleLowerCase().includes(query));
  }, [notes, searchQuery]);

  return (
    <div className="cp-notes-native" data-view={selectedNote ? "detail" : "list"}>
      <header className="cp-notes-native-toolbar">
        {selectedNote ? (
          <button type="button" className="cp-notes-back" onClick={() => setSelectedNoteId(null)} aria-label="返回备忘录列表">
            <ChevronLeft size={25} strokeWidth={2.2} />
          </button>
        ) : (
          <button type="button" className="cp-notes-back" onClick={onBack} aria-label="返回查手机">
            <ChevronLeft size={25} strokeWidth={2.2} />
          </button>
        )}
        {selectedNote ? (
          <div className="cp-notes-toolbar-actions cp-notes-detail-actions" aria-label="备忘录功能">
            <span aria-label="分享" title="分享"><Share2 /></span>
            <span aria-label="更多功能" title="更多功能"><MoreHorizontal /></span>
          </div>
        ) : (
          <div className="cp-notes-toolbar-actions">
            <button type="button" onClick={handleRefresh} disabled={loading} aria-label="刷新备忘录">
              <RefreshCw className={loading ? "cp-spin" : ""} />
            </button>
            <button type="button" onClick={() => setConfirmClearOpen(true)} disabled={loading || !snapshot} aria-label="清空备忘录">
              <Trash2 />
            </button>
          </div>
        )}
      </header>

      {loading && (
        <div className="cp-refresh-indicator cp-refresh-indicator--floating" aria-live="polite">
          <span className="cp-refresh-indicator-text">正在刷新备忘录</span>
          <span className="cp-refresh-indicator-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        </div>
      )}

      <div key={selectedNote ? `detail:${selectedNote.id}` : "list"} className="cp-notes-native-scroll">
        {!selectedNote ? (
          <>
            <div className="cp-notes-native-heading">
              <h1>备忘录</h1>
              <div className="cp-notes-native-count">{notes.length} 条备忘录</div>
            </div>
            <label className="cp-notes-native-search">
              <Search size={15} />
              <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="搜索备忘录" />
            </label>
            {!loaded && <div className="cp-notes-native-loading">正在同步备忘录…</div>}
            {loaded && !payload && !loading && <div className="cp-notes-native-empty"><strong>暂无备忘录</strong><span>点右上角刷新同步备忘录片段</span></div>}
            {error ? <div className="cp-notes-native-error"><CheckPhoneDebugErrorCard error={error} debugRawOutput={debugRawOutput} /></div> : null}
            {payload && visibleNotes.length > 0 && (
              <div className="cp-notes-native-list">
                {visibleNotes.map((note) => (
                  historyTools.row("notes", note, <button key={note.id} type="button" data-list-item={note.id} className="cp-notes-native-row" onClick={() => setSelectedNoteId(note.id)}>
                    <div className="cp-notes-row-copy">
                      <strong><CheckPhoneBilingualText text={note.title || "无标题"} tone="notes" /></strong>
                      <span className="cp-notes-row-preview"><CheckPhoneBilingualText text={note.preview || note.body} tone="notes" /></span>
                      <span className="cp-notes-row-meta">
                        <span className="cp-notes-row-time">{noteDates.get(note.id)?.label}</span>
                        {note.tagLabel && <span className="cp-notes-row-tag">{note.tagLabel}</span>}
                      </span>
                    </div>
                    {note.pinned ? <Pin size={15} className="cp-notes-row-pin" /> : <ChevronLeft size={17} className="cp-notes-row-chevron" />}
                  </button>)
                ))}
              </div>
            )}
            {payload && visibleNotes.length === 0 && <div className="cp-notes-native-empty">没有找到相关备忘录</div>}
          </>
        ) : (
          <article className="cp-notes-native-detail">
            <h1><CheckPhoneBilingualText text={selectedNote.title || "无标题"} tone="notes" /></h1>
            <div className="cp-notes-detail-date">{noteDates.get(selectedNote.id)?.label}</div>
            <div className="cp-notes-detail-body"><CheckPhoneBilingualText text={selectedNote.body} tone="notes" /></div>
            {selectedNote.imageDescription && <div className="cp-notes-detail-image-note"><CheckPhoneBilingualText text={selectedNote.imageDescription} tone="notes" /></div>}
            {(selectedNote.pinned || selectedNote.tagLabel) && (
              <div className="cp-notes-detail-meta">
                {selectedNote.pinned && <span className="cp-notes-detail-pinned"><Pin size={12} /> 已置顶</span>}
                {selectedNote.tagLabel && <span className="cp-notes-detail-tag">{selectedNote.tagLabel}</span>}
              </div>
            )}
          </article>
        )}
      </div>

      {selectedNote && (
        <footer className="cp-notes-detail-bottom" aria-label="备忘录工具栏">
          <span title="清单"><ListChecks /></span>
          <span title="附件"><Paperclip /></span>
          <span title="标记"><PenTool /></span>
          <span title="新建备忘录"><SquarePen /></span>
        </footer>
      )}
      {historyTools.panel}
      {confirmClearOpen && (
        <ConfirmDialog
          title="清空备忘录内容？"
          message="确认后会清空当前备忘录缓存。之后重新刷新时，不会再带入旧备忘录内容。"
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
