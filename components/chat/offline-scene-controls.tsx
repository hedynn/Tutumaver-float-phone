"use client";
import type { OfflineHit } from "./offline-record-search";
import { useLayoutEffect, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Clock, Folder, ChevronRight, ChevronLeft, Pencil, Trash2, X } from "lucide-react";
import type { ChatSession } from "@/lib/chat-storage";
import { ensureChatOfflineScene, loadChatOfflineSceneState, loadChatOfflineTurns, updateChatOfflineScene, deleteChatOfflineArchive, changeChatOfflineArchivedTurn, OFFLINE_SCENE_UPDATED, type ChatOfflineArchive, type ChatOfflineTurn } from "@/lib/chat-offline-storage";
import { DEFAULT_OFFLINE_SUMMARY_CHAR_LIMIT, DEFAULT_OFFLINE_SUMMARY_CHUNK_LIMIT, saveChatOfflineScene, summarizeChatOfflineScene, summarizeChatOfflineArchive, editChatOfflineArchive, offlineStoryLabel, validateOfflineStoryTime, type OfflineSceneDraft } from "@/lib/chat-offline-scene-memory";
import { kvGet, kvSet } from "@/lib/kv-db";
import { loadCharacters } from "@/lib/character-storage";
import { offlineSpeakerMap } from "@/lib/offline-speakers";
import { parseOfflineDialogue } from "@/lib/offline-dialogue";
import { OfflineDialogueText } from "./offline-dialogue-text";
import { OfflineArchiveScrollRail } from "./offline-archive-scroll-rail";
const OFFLINE_SUMMARY_DIRECT_LIMIT_KEY = "ai_phone_offline_summary_direct_char_limit";
const OFFLINE_SUMMARY_CHUNK_LIMIT_KEY = "ai_phone_offline_summary_chunk_char_limit";

export const OFFLINE_SCENE_ACTION = "chat-offline-scene-action";
export function requestOfflineSceneAction(element: HTMLElement, action: "archive" | "history" | "clock" | OfflineHit) {
    element.closest(".chat-room-wrapper")?.dispatchEvent(new CustomEvent(OFFLINE_SCENE_ACTION, { detail: action }));
}
function localTime(value: string) {
    const d = new Date(value); if (!Number.isFinite(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}T${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
}
export function OfflineSceneClock({ sessionId, disabled }: { sessionId: string; disabled?: boolean }) {
    const [paused, setPaused] = useState(false);
    useEffect(() => { const sync = () => setPaused(loadChatOfflineSceneState(sessionId)?.active?.status === "paused"); sync(); window.addEventListener(OFFLINE_SCENE_UPDATED, sync); return () => window.removeEventListener(OFFLINE_SCENE_UPDATED, sync); }, [sessionId]);
    return <button type="button" aria-label={paused ? "本场已暂停，查看时间与状态" : "本场时间与状态"} title={paused ? "暂停 · 待续写" : "本场时间与状态"} data-paused={paused} disabled={disabled} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); requestOfflineSceneAction(e.currentTarget, "clock"); }}><Clock size={15} /></button>;
}
export function OfflineSceneControls({ session, turnCount, generating, getContainer, onArchived, onBusyChange, userName = "我", characterName = "角色" }: {
    session: ChatSession; turnCount: number; generating: boolean; getContainer: () => HTMLElement | null;
    onArchived: () => void; onBusyChange: (busy: boolean) => void; userName?: string; characterName?: string;
}) {
    const [view, setView] = useState<"confirm" | "summary" | "archives" | "clock" | "edit" | null>(null);
    const [draft, setDraft] = useState<OfflineSceneDraft | null>(null);
    const [summary, setSummary] = useState(""); const [title, setTitle] = useState("");
    const [start, setStart] = useState(""); const [end, setEnd] = useState("");
    const [directCharLimit, setDirectCharLimit] = useState(() => kvGet(OFFLINE_SUMMARY_DIRECT_LIMIT_KEY) ?? String(DEFAULT_OFFLINE_SUMMARY_CHAR_LIMIT));
    const [chunkCharLimit, setChunkCharLimit] = useState(() => kvGet(OFFLINE_SUMMARY_CHUNK_LIMIT_KEY) ?? String(DEFAULT_OFFLINE_SUMMARY_CHUNK_LIMIT));
    const [participants, setParticipants] = useState<string[]>([]);
    const speakers = offlineSpeakerMap(session);
    const [status, setStatus] = useState<"active" | "paused">("active");
    const [busy, setBusy] = useState(false); const [error, setError] = useState("");
    const [archives, setArchives] = useState<ChatOfflineArchive[]>([]);
    const [selected, setSelected] = useState<ChatOfflineArchive | null>(null);
    const [turnDraft, setTurnDraft] = useState<{ original: ChatOfflineTurn; userContent: string; assistantContent: string } | null>(null);
    const [turnError, setTurnError] = useState<{ id: string; message: string } | null>(null);
    const [jump, setJump] = useState<OfflineHit | null>(null);
    const archiveSheet = useRef<HTMLElement>(null);
    const archiveSheetId = useId();
    const editorAnchor = useRef<{ card: HTMLElement; sheet: HTMLElement; top: number } | null>(null);
    const pendingAnchor = useRef<typeof editorAnchor.current>(null);
    const editedTurnId = turnDraft?.original.id;
    useLayoutEffect(() => {
        const anchor = pendingAnchor.current;
        pendingAnchor.current = null;
        if (!anchor) return;
        const { card, sheet, top } = anchor;
        const restore = () => {
            if (!card.isConnected || !sheet.contains(card)) return;
            const drift = card.getBoundingClientRect().top - sheet.getBoundingClientRect().top - top;
            if (Math.abs(drift) > .5) sheet.scrollTop += drift;
        };
        restore();
        const frame = window.requestAnimationFrame(restore);
        // On iPhone, closing the keyboard can resize the sheet after the saved text renders.
        const viewport = window.visualViewport;
        const keyboardClosing = !editedTurnId && viewport && viewport.height < window.innerHeight - 80;
        const onResize = () => restore();
        if (keyboardClosing) viewport.addEventListener("resize", onResize);
        const timer = keyboardClosing ? window.setTimeout(() => viewport.removeEventListener("resize", onResize), 450) : undefined;
        return () => {
            window.cancelAnimationFrame(frame);
            if (timer !== undefined) window.clearTimeout(timer);
            viewport?.removeEventListener("resize", onResize);
        };
    }, [editedTurnId]);
    useLayoutEffect(() => {
        if (!jump) return;
        const target = getContainer()?.querySelector<HTMLElement>("[data-archive-hit]");
        target?.scrollIntoView({ block: "center" });
        target?.animate?.([{ opacity: 0.45 }, { opacity: 1 }], 450);
        setJump(null);
    }, [jump, getContainer]);
    const roster = loadCharacters().filter(c => session.participantIds?.includes(c.id) || (view === "edit" && selected?.participantIds?.includes(c.id)));
    const request = useRef<AbortController | null>(null); const locked = useRef(false); const saving = useRef(false); const alive = useRef(true);
    const latest = useRef({ generating, turnCount, getContainer }); latest.current = { generating, turnCount, getContainer };
    function refresh() { setArchives(loadChatOfflineSceneState(session.id)?.archives || []); }
    useEffect(() => {
        alive.current = true; ensureChatOfflineScene(session.id, session.contactId); refresh();
        const root = getContainer();
        const open = (event: Event) => {
            if (locked.current || latest.current.generating) return;
            const action = (event as CustomEvent<string | OfflineHit>).detail;
            editorAnchor.current = null; pendingAnchor.current = null;
            setTurnDraft(null); setTurnError(null);
            if (action && typeof action === "object") {
                const list = loadChatOfflineSceneState(session.id)?.archives ?? [];
                const archive = list.find(a => a.id === action.archiveId);
                setArchives(list);
                setSelected(archive ?? null);
                setJump(action);
                setError("");
                setView("archives");
                return;
            }
            const scene = ensureChatOfflineScene(session.id, session.contactId);
            setError(""); setSelected(null); setStart(localTime(scene.storyStartedAt || scene.startedAt)); setEnd(scene.storyEndedAt ? localTime(scene.storyEndedAt) : ""); setStatus(scene.status || "active");
            if (action === "history") { refresh(); setView("archives"); return; }
            if (action === "clock") { setView("clock"); return; }
            if (!latest.current.turnCount) { setError("本场还没有内容。"); setView("confirm"); return; }
            if (latest.current.getContainer()?.querySelector<HTMLTextAreaElement>(".chat-input-textarea")?.value.trim()) { setError("请先发送或清空输入框里的文字。"); setView("confirm"); return; }
            setView("confirm");
        };
        root?.addEventListener(OFFLINE_SCENE_ACTION, open);
        return () => { alive.current = false; request.current?.abort(); root?.removeEventListener(OFFLINE_SCENE_ACTION, open); onBusyChange(false); };
    // The listener uses live refs so an input rerender cannot cancel a summary request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.id, session.contactId, onBusyChange]);
    function close() {
        if (saving.current) return;
        request.current?.abort(); request.current = null; locked.current = false; setBusy(false); setView(null); setError(""); setSelected(null); setTurnDraft(null); setTurnError(null); onBusyChange(false);
    }
    async function generate() {
        if (locked.current) return;
        try { validateOfflineStoryTime(start, end); } catch(e) { setError((e as Error).message); return; }
        const limit = Number(directCharLimit);
        const chunkLimit = Number(chunkCharLimit);
        if (!Number.isSafeInteger(limit) || limit < 1000) {
            setError("整场直发上限请输入至少 1000 的整数。");
            return;
        }
        if (!Number.isSafeInteger(chunkLimit) || chunkLimit < 1000) {
            setError("每块上限请输入至少 1000 的整数。");
            return;
        }
        locked.current = true; setBusy(true); setError(""); const controller = new AbortController(); request.current = controller;
        try {
            kvSet(OFFLINE_SUMMARY_DIRECT_LIMIT_KEY, String(limit));
            kvSet(OFFLINE_SUMMARY_CHUNK_LIMIT_KEY, String(chunkLimit));
            const archived = view === "edit" && selected;
            const result = archived
                ? await summarizeChatOfflineArchive(session, archived.id, controller.signal, start, end || undefined, limit, chunkLimit)
                : await summarizeChatOfflineScene(session, controller.signal, start, end, limit, chunkLimit);
            if (!alive.current || controller.signal.aborted || request.current !== controller) return;
            if (typeof result === "string") setSummary(result);
            else { setDraft(result); setSummary(result.summary); }
        } catch(e) { if (alive.current && !controller.signal.aborted && request.current === controller) setError(e instanceof Error ? e.message : "总结失败，原文已保留。"); }
        finally { if (request.current === controller) { locked.current = false; if (alive.current) setBusy(false); } }
    }
    function beginSummary() {
        if (generating || !turnCount || locked.current) return;
        if (getContainer()?.querySelector<HTMLTextAreaElement>(".chat-input-textarea")?.value.trim()) { setError("请先发送或清空输入框里的文字。"); return; }
        const scene = ensureChatOfflineScene(session.id, session.contactId);
        setDraft({ scene, fingerprint: JSON.stringify(loadChatOfflineTurns(session.id)), summary: "" });
        const spoken = new Set(loadChatOfflineTurns(session.id).flatMap(t=>parseOfflineDialogue(t.assistantContent).filter(p=>p.kind==='dialogue').map(p=>p.kind==='dialogue'?speakers[p.speaker]:'')).filter(Boolean));
        setParticipants(roster.filter(c=>spoken.has(c.id)).map(c=>c.id));
        setTitle(scene.title || ""); setSummary(""); setError(""); setView("summary"); onBusyChange(true);
    }
    async function save() {
        if (locked.current || (!draft && view !== "edit")) return;
        saving.current = true; locked.current = true; setBusy(true); setError("");
        try {
            if (view === "edit" && selected) {
                await editChatOfflineArchive(session, selected, title, summary, start, end || undefined, participants);
                const updated = loadChatOfflineSceneState(session.id)?.archives.find(a => a.id === selected.id);
                setSelected(updated || null); refresh(); setView("archives"); onBusyChange(false);
            } else if (draft) {
                await saveChatOfflineScene(session, draft, title, summary, start, end || undefined, participants);
                if (!alive.current) return;
                setView(null); onBusyChange(false); onArchived();
            }
        } catch(e) { if (alive.current) setError(e instanceof Error ? e.message : "保存失败，原文已保留。"); }
        finally { saving.current = false; locked.current = false; if (alive.current) setBusy(false); }
    }
    function saveClock() {
        try {
            validateOfflineStoryTime(start, end);
            updateChatOfflineScene(session.id, { storyStartedAt: start, storyEndedAt: end || undefined, status }); close();
        } catch(e) { setError((e as Error).message); }
    }
    function editArchive() {
        if (!selected) return;
        setParticipants(selected.participantIds || []); setTitle(selected.title); setSummary(selected.summary); setStart(localTime(selected.storyStartedAt || selected.startedAt)); setEnd(selected.storyEndedAt ? localTime(selected.storyEndedAt) : ""); setView("edit"); onBusyChange(true);
    }
    function returnToArchives() {
        editorAnchor.current = null;
        pendingAnchor.current = null;
        setSelected(null);
        setTurnDraft(null);
        setTurnError(null);
        setError("");
    }

    function deleteWholeArchive() {
        if (!selected || !window.confirm("删除这份归档及其原文？对应短期总结会移除，已经提炼的长期记忆会保留。")) return;
        try {
            deleteChatOfflineArchive(session.id, selected.id);
            returnToArchives();
            refresh();
        } catch (e) { setError(e instanceof Error ? e.message : "删除失败，请重试。"); }
    }
    function finishArchivedTurnEdit() {
        pendingAnchor.current = editorAnchor.current;
        editorAnchor.current = null;
        setTurnDraft(null);
        setTurnError(null);
    }
    function changeArchivedTurn(turn: ChatOfflineTurn, text: Pick<ChatOfflineTurn, "userContent" | "assistantContent"> | null) {
        if (!selected) return;
        if (!text && !window.confirm("删除这一轮归档原文？整场归档和已有总结不会删除。")) return;
        try {
            setSelected(changeChatOfflineArchivedTurn(session.id, selected.id, turn, text));
            refresh();
            finishArchivedTurnEdit();
        } catch (e) {
            setTurnError({ id: turn.id, message: e instanceof Error ? e.message : "操作失败，请重试。" });
        }
    }
    if (!view) return null;
    const archiveDetail = view === "archives" ? selected : null;
    const compact = view !== "archives";
    const timeFields = <div className="offline-time-fields"><label>开始时间<input type="datetime-local" aria-label="故事开始时间" required value={start} disabled={busy} onChange={e => setStart(e.target.value)} /></label><label>结束时间（可选）<input type="datetime-local" aria-label="故事结束时间" value={end} disabled={busy} onChange={e => setEnd(e.target.value)} /></label></div>;
    const dialog = <div className={`chat-offline-scenes-dialog ${compact ? "offline-centered" : ""}`} role="dialog" aria-modal="true" aria-label={view === "confirm" ? "结束本次线下" : view === "clock" ? "本场时间与状态" : view === "archives" && !archiveDetail ? "往期归档" : "归档详情"} onPointerDown={e => e.stopPropagation()}>
        <section ref={archiveSheet} id={archiveDetail ? archiveSheetId : undefined} className={`chat-offline-scenes-sheet${archiveDetail ? " offline-archive-detail-sheet" : ""}`}>
            {archiveDetail ? <header className="offline-archive-detail-top">
                <button type="button" aria-label="返回归档列表" title="返回归档列表" onClick={returnToArchives}><ChevronLeft size={21} strokeWidth={1.8} aria-hidden="true" /></button>
                <div className="offline-archive-detail-heading">
                    <strong>{archiveDetail.title}</strong>
                    <span>{offlineStoryLabel(archiveDetail.storyStartedAt || archiveDetail.startedAt, archiveDetail.storyEndedAt)}</span>
                </div>
                <button type="button" className="offline-archive-delete" aria-label="删除整份归档" title="删除整份归档" disabled={!!turnDraft} onClick={deleteWholeArchive}><Trash2 size={17} strokeWidth={1.7} aria-hidden="true" /></button>
            </header> : view === "archives" ? <header className="offline-archive-list-top" data-has-archives={archives.length > 0}>
                <button type="button" className="offline-archive-list-title" aria-label="往期归档，返回上一级" onClick={close}><strong>往期归档</strong></button>
            </header> : <header>
                <strong>{view === "confirm" ? "结束本次线下？" : view === "clock" ? "本场时间与状态" : "归档详情"}</strong>
                <button type="button" disabled={saving.current} aria-label="关闭" onClick={close}><X size={18} /></button>
            </header>}
            {view === "confirm" ? <><p>结束后整理整场总结，审阅保存后进入短期记忆并归档。</p>{error ? <p role="alert" className="chat-offline-scenes-error">{error}</p> : null}<footer><button onClick={close}>取消</button><button disabled={!turnCount || !!error} onClick={beginSummary}>结束</button></footer></> : view === "clock" ? <>{timeFields}<div className="offline-state-choices"><button aria-pressed={status === "active"} onClick={() => setStatus("active")}>进行中</button><button aria-pressed={status === "paused"} onClick={() => setStatus("paused")}>暂停 · 待续写</button></div><p>暂停保留本场进度，不将角色锁定在现场。故事时间可手动调整。</p>{error ? <p role="alert" className="chat-offline-scenes-error">{error}</p> : null}<footer><button onClick={close}>取消</button><button onClick={saveClock}>保存</button></footer></> : view === "summary" || view === "edit" ? <>
                <label>标题<input aria-label="归档标题" value={title} disabled={busy} placeholder="给这次见面起个名字" onChange={e => setTitle(e.target.value)} /></label>
                {timeFields}{session.isGroup ? <fieldset className="offline-participants"><legend>本场实际参与者（请核对，只有勾选者接收场次总结）</legend>{roster.map(c=><label key={c.id}><input type="checkbox" checked={participants.includes(c.id)} disabled={busy} onChange={e=>setParticipants(ids=>e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/>{c.name}</label>)}</fieldset> : null}<label>线下总结<textarea aria-label="整场摘要" value={summary} disabled={busy} aria-busy={busy} onChange={e => setSummary(e.target.value)} placeholder={busy ? "正在整理整场经历…" : "直接手写本场总结，也可以点击“生成总结”"} /></label>
                <details>
                    <summary className="cursor-pointer">总结输入上限</summary>
                    <div className="mt-2 grid gap-2">
                        <label>整场直发上限（字符）
                            <input type="number" inputMode="numeric" min={1000} step={1} value={directCharLimit} disabled={busy} onChange={e => setDirectCharLimit(e.target.value)} />
                            <small>超过这个数字时开始分段。</small>
                        </label>
                        <label>分段后每块上限（字符）
                            <input type="number" inputMode="numeric" min={1000} step={1} value={chunkCharLimit} disabled={busy} onChange={e => setChunkCharLimit(e.target.value)} />
                        </label>
                    </div>
                </details>
                {view === "edit" ? <p>{selected?.turns?.length ? "保存后覆盖这场归档的总结和对应记忆。" : "这场归档没有保存原文，可以手动编辑总结。"}</p> : null}
                {busy && !saving.current ? <p role="status">正在重新整理场次原文…</p> : null}
                {error ? <p role="alert" className="chat-offline-scenes-error">{error}</p> : null}
                <footer>
                    <button type="button" disabled={busy || (view === "edit" && !selected?.turns?.length)} onClick={() => void generate()}>
                        {view === "edit" || summary.trim() ? "重新生成总结" : "生成总结"}
                    </button>
                    <button type="button" disabled={busy || !summary.trim() || !title.trim() || !start} onClick={() => void save()}>
                        {busy ? "处理中…" : view === "edit" ? "保存并覆盖" : "保存"}
                    </button>
                </footer>
            </> : selected ? <>
                <div className="offline-archive-summary" data-archive-hit={jump?.role === "summary" || undefined}>
                    <h3>线下总结</h3>
                    <div className="chat-offline-archive-text">{selected.summary}</div>
                    <footer className="offline-archive-summary-actions">
                        <button type="button" onClick={editArchive}>{selected.memoryTarget === "short_term" ? "编辑归档与短期总结" : "编辑归档与长期记忆"}</button>
                    </footer>
                </div>
                {error ? <p role="alert" className="chat-offline-scenes-error">{error}</p> : null}<h3>原文</h3>
                {!selected.turns?.length ? <p>没有保留的原文。</p> : null}
                {(selected.turns ?? []).map(turn => {
                    const editing = turnDraft?.original.id === turn.id ? turnDraft : null;
                    return <article className="chat-offline-archive-turn" key={turn.id}>
                        <div className="offline-archive-turn-heading">
                            <small data-archive-hit={turn.userContent ? jump?.turnId === turn.id && jump?.role === "user" || undefined : jump?.turnId === turn.id && jump?.role === "assistant" || undefined}>{turn.userContent ? userName : characterName}</small>
                            {!editing ? <div className="offline-archive-turn-actions">
                                <button type="button" aria-label="编辑这一轮原文" title="编辑这一轮原文" onClick={event => {
                                    const card = event.currentTarget.closest<HTMLElement>(".chat-offline-archive-turn");
                                    const sheet = card?.closest<HTMLElement>(".offline-archive-detail-sheet");
                                    editorAnchor.current = card && sheet ? {
                                        card, sheet, top: Math.max(0, card.getBoundingClientRect().top - sheet.getBoundingClientRect().top),
                                    } : null;
                                    pendingAnchor.current = editorAnchor.current;
                                    setTurnError(null);
                                    setTurnDraft({ original: turn, userContent: turn.userContent, assistantContent: turn.assistantContent });
                                }} disabled={!!turnDraft}><Pencil size={16} strokeWidth={1.65} aria-hidden="true" /></button>
                                <button type="button" aria-label="删除这一轮原文" title="删除这一轮原文" disabled={!!turnDraft} onClick={() => changeArchivedTurn(turn, null)}><Trash2 size={16} strokeWidth={1.65} aria-hidden="true" /></button>
                            </div> : null}
                        </div>
                        {editing ? <>
                            {turn.userContent ? <label>{userName}<textarea aria-label="编辑我的原文" value={editing.userContent} onChange={event => setTurnDraft({ ...editing, userContent: event.target.value })} /></label> : null}
                            <label>{characterName}<textarea aria-label="编辑角色原文" value={editing.assistantContent} onChange={event => setTurnDraft({ ...editing, assistantContent: event.target.value })} /></label>
                            <p>只修改这一轮原文，不会重写本场总结或记忆。</p>
                            <footer>
                                <button type="button" onClick={finishArchivedTurnEdit}>取消</button>
                                <button type="button" onClick={() => changeArchivedTurn(editing.original, { userContent: editing.userContent, assistantContent: editing.assistantContent })}>保存原文</button>
                            </footer>
                        </> : <>
                            {turn.userContent ? <><OfflineDialogueText text={turn.userContent} role="user" characterId={session.contactId} speakers={speakers} defaultExpanded={session.collapseBilingualTranslation === false} /><small data-archive-hit={jump?.turnId === turn.id && jump?.role === "assistant" || undefined}>{characterName}</small></> : null}
                            <OfflineDialogueText text={turn.assistantContent} role="assistant" characterId={session.contactId} speakers={speakers} defaultExpanded={session.collapseBilingualTranslation === false} />
                        </>}
                        {turnError?.id === turn.id ? <p role="alert" className="chat-offline-scenes-error">{turnError.message}</p> : null}
                    </article>;
                })}
            </> : <>{archives.length ? <div className="offline-archive-list">{[...archives].sort((a,b) => (b.storyStartedAt || b.startedAt).localeCompare(a.storyStartedAt || a.startedAt)).map(a => <button type="button" className="chat-offline-archive-row" key={a.id} onClick={() => setSelected(a)}><Folder size={20} /><span><strong>{a.title}</strong><small>{offlineStoryLabel(a.storyStartedAt || a.startedAt, a.storyEndedAt)}</small></span><ChevronRight size={16} /></button>)}</div> : <p>还没有归档的见面。</p>}</>}
        </section>
        {archiveDetail ? <OfflineArchiveScrollRail key={archiveDetail.id} sheet={archiveSheet} controlsId={archiveSheetId} /> : null}
    </div>;
    return getContainer() ? createPortal(dialog, getContainer()!) : dialog;
}
