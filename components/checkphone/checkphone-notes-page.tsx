"use client";

import { useEffect, useMemo, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { ChevronLeft, Pin, RefreshCw, Search, Trash2 } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type { CheckPhoneNotesPayload, CheckPhoneSnapshot } from "@/lib/checkphone-config";
import { generateCheckPhoneNotes } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";

type CheckPhoneNotesPageProps = { character: Character; onBack: () => void };

export function CheckPhoneNotesPage({ character, onBack }: CheckPhoneNotesPageProps) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhoneNotesPayload> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "notes", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setDebugRawOutput(null);
    setSnapshot(null);
    setSelectedNoteId(null);
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhoneNotesPayload>(character.id, "notes");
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
    const { payload, summary, error: nextError, debugRawOutput: nextDebugRawOutput } =
      await generateCheckPhoneNotes(character.id, snapshot?.payload ?? null, snapshot?.updatedAt);
    if (payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhoneNotesPayload> = {
        id: `${character.id}:notes`, characterId: character.id, appId: "notes",
        generatedAt: snapshot?.generatedAt ?? now, updatedAt: now, summary, payload,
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
    setSelectedNoteId(null);
    setSearchText("");
    setError(null);
    setDebugRawOutput(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const notes = useMemo(() => payload?.notes ?? [], [payload]);
  const visibleNotes = useMemo(() => {
    const query = searchText.trim().toLocaleLowerCase();
    const sorted = [...notes].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    if (!query) return sorted;
    return sorted.filter((note) => `${note.title} ${note.preview} ${note.body} ${note.tagLabel ?? ""}`.toLocaleLowerCase().includes(query));
  }, [notes, searchText]);
  const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;

  return (
    <div className="cp-notes-native" data-view={selectedNote ? "detail" : "list"}>
      <div className="cp-notes-native-scroll">
        {selectedNote ? (
          <>
            <header className="cp-notes-native-toolbar">
              <button type="button" className="cp-notes-back" onClick={() => setSelectedNoteId(null)} aria-label="返回备忘录列表">
                <ChevronLeft size={24} strokeWidth={2.1} />
              </button>
              <div className="cp-notes-toolbar-actions">
                <button type="button" onClick={handleRefresh} disabled={loading} aria-label="刷新备忘录">
                  <RefreshCw size={18} className={loading ? "cp-spin" : ""} />
                </button>
                <button type="button" onClick={() => setConfirmClearOpen(true)} disabled={loading || !snapshot} aria-label="清空备忘录">
                  <Trash2 size={17} />
                </button>
              </div>
            </header>
            <article className="cp-notes-native-detail">
              {selectedNote.title ? <h1><CheckPhoneBilingualText text={selectedNote.title} tone="notes" /></h1> : null}
              <div className="cp-notes-detail-date">{selectedNote.updatedLabel}</div>
              <div className="cp-notes-detail-body"><CheckPhoneBilingualText text={selectedNote.body || selectedNote.preview} tone="notes" /></div>
              {selectedNote.imageDescription ? (
                <div className="cp-notes-detail-image-note"><CheckPhoneBilingualText text={selectedNote.imageDescription} tone="notes" /></div>
              ) : null}
              {selectedNote.tagLabel || selectedNote.pinned ? (
                <div className="cp-notes-detail-meta">
                  {selectedNote.pinned ? <span className="cp-notes-detail-pinned"><Pin size={12} fill="currentColor" />已置顶</span> : null}
                  {selectedNote.tagLabel ? <span className="cp-notes-detail-tag">{selectedNote.tagLabel}</span> : null}
                </div>
              ) : null}
            </article>
          </>
        ) : (
          <>
            <header className="cp-notes-native-toolbar cp-notes-list-toolbar">
              <button type="button" className="cp-notes-back" onClick={onBack} aria-label="返回查手机"><ChevronLeft size={24} strokeWidth={2.1} /></button>
              <div className="cp-notes-toolbar-actions">
                <button type="button" onClick={handleRefresh} disabled={loading} aria-label="刷新备忘录"><RefreshCw size={18} className={loading ? "cp-spin" : ""} /></button>
                <button type="button" onClick={() => setConfirmClearOpen(true)} disabled={loading || !snapshot} aria-label="清空备忘录"><Trash2 size={17} /></button>
              </div>
            </header>
            <section className="cp-notes-native-heading">
              <h1>备忘录</h1>
              <div className="cp-notes-native-count">{notes.length} 个备忘录</div>
            </section>
            <label className="cp-notes-native-search">
              <Search size={16} />
              <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="搜索" aria-label="搜索备忘录" />
            </label>
            {loading ? <div className="cp-notes-native-loading">正在更新备忘录…</div> : null}
            {!loaded ? <div className="cp-notes-native-empty">正在载入备忘录…</div> : null}
            {loaded && !payload && !loading ? <div className="cp-notes-native-empty"><strong>暂无备忘录</strong><span>刷新以查看角色的备忘录</span></div> : null}
            {loaded && payload && visibleNotes.length === 0 ? <div className="cp-notes-native-empty">没有找到相关备忘录</div> : null}
            {visibleNotes.length > 0 ? (
              <section className="cp-notes-native-list" aria-label="备忘录列表">
                {visibleNotes.map((note) => (
                  <button type="button" className="cp-notes-native-row" key={note.id} onClick={() => setSelectedNoteId(note.id)}>
                    <span className="cp-notes-row-copy">
                      <strong>{note.title || "无标题"}</strong>
                      <span className="cp-notes-row-preview"><CheckPhoneBilingualText text={note.preview || note.body} tone="notes" /></span>
                      <span className="cp-notes-row-meta">{note.updatedLabel}{note.tagLabel ? ` · ${note.tagLabel}` : ""}</span>
                    </span>
                    {note.pinned ? <Pin className="cp-notes-row-pin" size={13} fill="currentColor" /> : null}
                    <ChevronLeft className="cp-notes-row-chevron" size={15} />
                  </button>
                ))}
              </section>
            ) : null}
            {error ? <div className="cp-notes-native-error"><CheckPhoneDebugErrorCard error={error} debugRawOutput={debugRawOutput} /></div> : null}
          </>
        )}
      </div>
      {confirmClearOpen ? (
        <ConfirmDialog title="清空备忘录内容？" message="确认后会清空当前备忘录缓存。之后重新刷新时，不会再带入旧备忘录内容。" variant="danger" confirmLabel="确认清空" cancelLabel="取消" onConfirm={handleClear} onCancel={() => setConfirmClearOpen(false)} />
      ) : null}
    </div>
  );
}
