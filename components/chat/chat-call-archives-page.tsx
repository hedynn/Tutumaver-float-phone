"use client";

import { useMemo, useState } from "react";
import { Check, ChevronRight, Pencil, Phone, Trash2, Video, X } from "lucide-react";
import { PageShell } from "@/components/ui/page-shell";
import { Toggle } from "@/components/ui/form";
import { deleteCallArchive, isAutoCallArchive, loadCallArchives, renameCallArchive, setAutoCallArchive, type CallArchive, type CallArchiveLine } from "@/lib/chat-call-archives";

const callKinds = ["voice", "video"] as const;
const callLabels = { voice: "语音通话", video: "视频通话" } as const;
const callIcons = { voice: Phone, video: Video };
const archiveDateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
});

function formatArchiveDate(timestamp: number) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "日期未知" : archiveDateFormat.format(date);
}

function groupArchiveLines(lines: CallArchiveLine[]) {
  const turns: { id: string; speaker: string; lines: CallArchiveLine[] }[] = [];
  for (const line of lines) {
    const last = turns[turns.length - 1];
    if (last?.speaker === line.speaker) last.lines.push(line);
    else turns.push({ id: line.id, speaker: line.speaker, lines: [line] });
  }
  return turns;
}

export function ChatCallArchivesPage({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [automatic, setAutomatic] = useState(() => isAutoCallArchive(sessionId));
  const [entries, setEntries] = useState(() => loadCallArchives(sessionId));
  const [tab, setTab] = useState<"voice" | "video">("voice");
  const [selected, setSelected] = useState<CallArchive | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const refresh = () => setEntries(loadCallArchives(sessionId));
  const visibleEntries = entries.filter(entry => entry.kind === tab);
  const turns = useMemo(() => selected ? groupArchiveLines(selected.lines) : [], [selected]);
  const ArchiveIcon = callIcons[selected?.kind ?? "voice"];

  function saveTitle() {
    if (!selected) return;
    renameCallArchive(selected.id, title);
    refresh();
    setSelected({ ...selected, title: title.trim() || selected.title });
    setEditing(false);
  }

  function removeSelected() {
    if (!selected || !window.confirm("删除这份归档？原通话不会删除。")) return;
    deleteCallArchive(selected.id);
    refresh();
    setSelected(null);
  }

  return <div className="absolute inset-0 z-[110] bg-[var(--c-page-body-bg)]">
    <PageShell title="通话记录" onBack={selected ? () => setSelected(null) : onClose}>
      <div className="page-menu chat-info-menu call-archive-menu">
        <div className="menu-group">
          <div className="menu-item">
            <div className="menu-label-group min-w-0"><span className="menu-label">自动归档</span><span className="menu-desc">通话结束后保存文字，不保存声音或视频</span></div>
            <div className="menu-right shrink-0"><Toggle checked={automatic} onChange={value => { setAutomatic(value); setAutoCallArchive(sessionId, value); }} /></div>
          </div>
        </div>
        <div className="call-archive-tabs" role="group" aria-label="通话类型">
          {callKinds.map(kind => <button key={kind} type="button" aria-pressed={tab === kind} onClick={() => setTab(kind)}>
            <span>{callLabels[kind]}</span><span className="call-archive-count">({entries.filter(entry => entry.kind === kind).length})</span>
          </button>)}
        </div>
        <div className="menu-group">
          {visibleEntries.map(entry => {
            const KindIcon = callIcons[entry.kind];
            return <button type="button" key={entry.id} className="menu-item call-archive-entry" onClick={() => { setSelected(entry); setEditing(false); }}>
              <span className="call-archive-kind-icon" aria-hidden="true"><KindIcon size={17} strokeWidth={1.7} /></span>
              <div className="menu-label-group min-w-0 flex-1"><span className="menu-label block truncate">{entry.title}</span><span className="menu-desc block truncate">{formatArchiveDate(entry.date)} · {entry.duration || "未知时长"}</span></div>
              <div className="menu-right shrink-0" aria-hidden="true"><ChevronRight size={15} strokeWidth={1.7} /></div>
            </button>;
          })}
          {!visibleEntries.length && <p className="menu-desc call-archive-empty">暂无归档</p>}
        </div>
      </div>
      {selected && <div className="modal-overlay call-archive-overlay" onClick={() => setSelected(null)}>
        <section className="modal-dialog call-archive-dialog" role="dialog" aria-modal="true" aria-label={`${callLabels[selected.kind]}归档`} onClick={e => e.stopPropagation()}>
          <header className="call-archive-heading">
            <div className="call-archive-titlebar">
              <span className="call-archive-kind-icon" aria-hidden="true"><ArchiveIcon size={17} strokeWidth={1.7} /></span>
              {editing ? <input className="ui-input call-archive-title-input" value={title} maxLength={100} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) saveTitle(); }} aria-label="归档标题" /> : <h3 className="call-archive-title">{selected.title}</h3>}
              <div className="call-archive-actions">
                {editing ? <button type="button" aria-label="保存标题" onClick={saveTitle}><Check size={17} strokeWidth={1.7} /></button> : <button type="button" aria-label="修改标题" onClick={() => { setTitle(selected.title); setEditing(true); }}><Pencil size={16} strokeWidth={1.7} /></button>}
                <button type="button" aria-label="删除归档" onClick={removeSelected}><Trash2 size={16} strokeWidth={1.7} /></button>
                <button type="button" aria-label="关闭" onClick={() => setSelected(null)}><X size={18} strokeWidth={1.7} /></button>
              </div>
            </div>
            <p className="menu-desc call-archive-meta">{formatArchiveDate(selected.date)} · {selected.duration || "未知时长"}</p>
          </header>
          <div className="call-archive-transcript" role="region" aria-label="通话转写" tabIndex={0}>
            {turns.map(turn => <div key={turn.id} className="call-archive-turn">
              <p className="call-archive-speaker">{turn.speaker}</p>
              {turn.lines.map(line => <p key={line.id} className={line.action ? "call-archive-line is-action" : "call-archive-line"}>{line.text}</p>)}
            </div>)}
          </div>
        </section>
      </div>}
    </PageShell>
  </div>;
}
