"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { PageShell } from "@/components/ui/page-shell";
import { loadChatOfflineSceneState, loadChatOfflineTurns, type ChatOfflineTurn } from "@/lib/chat-offline-storage";

export type OfflineHit = {
    archiveId?: string;
    turnId?: string;
    role: "user" | "assistant" | "summary";
};

type Entry = OfflineHit & { text: string; scene: string; date: string };
const PAGE = 30;

function records(sessionId: string) {
    const rows: Entry[] = [];
    function append(turns: ChatOfflineTurn[], scene: string, archiveId?: string) {
        for (let i = turns.length - 1; i >= 0; i--) {
            const turn = turns[i];
            for (const role of ["assistant", "user"] as const) {
                const text = (role === "user" ? turn.userContent : turn.assistantContent)?.trim();
                if (text) rows.push({ archiveId, turnId: turn.id, role, text, scene, date: turn.createdAt });
            }
        }
    }
    append(loadChatOfflineTurns(sessionId), "本场");
    const archives = loadChatOfflineSceneState(sessionId)?.archives ?? [];
    for (const a of [...archives].reverse()) {
        const scene = a.title || "往期归档";
        rows.push({ archiveId: a.id, role: "summary", scene, date: a.storyStartedAt || a.startedAt,
            text: [a.title, a.summary].filter(Boolean).join(" · ") || scene });
        append(a.turns ?? [], scene, a.id);
    }
    return rows;
}

export function OfflineRecordSearch({ sessionId, user, character, onBack, onJump }: {
    sessionId: string; user: string; character: string; onBack: () => void; onJump: (hit: OfflineHit) => void;
}) {
    const entries = useMemo(() => records(sessionId), [sessionId]);
    const [draft, setDraft] = useState("");
    const [query, setQuery] = useState("");
    const [limit, setLimit] = useState(PAGE);
    const matches = useMemo(() => {
        if (!query) return entries;
        const result: Entry[] = [];
        for (const entry of entries) {
            if (entry.text.toLowerCase().includes(query)) result.push(entry);
            if (result.length > limit) break;
        }
        return result;
    }, [entries, query, limit]);

    return <div className="absolute inset-0 z-[9999] bg-[var(--c-page-body-bg)]">
        <PageShell title="查找线下记录" onBack={onBack}>
            <form className="px-4 pt-2 pb-3 flex items-center gap-2" onSubmit={event => {
                event.preventDefault();
                setQuery(draft.trim().toLowerCase());
                setLimit(PAGE);
                event.currentTarget.querySelector("input")?.blur();
            }}>
                <input autoFocus className="ui-input flex-1 min-w-0" enterKeyHint="search" aria-label="搜索线下记录"
                    placeholder="搜索本场和往期归档" value={draft}
                    onChange={e => { setDraft(e.target.value); if (!e.target.value) { setQuery(""); setLimit(PAGE); } }} />
                <button type="submit" aria-label="搜索" className="h-10 w-10 grid place-items-center text-[var(--c-icon)]"><Search size={20} /></button>
            </form>
            <div className="flex flex-col gap-3 px-4 pb-4">
                {!matches.length && <div className="ui-empty">{query ? "无相关线下记录" : "暂无线下记录"}</div>}
                {matches.slice(0, limit).map(row => {
                    const at = row.text.toLowerCase().indexOf(query);
                    const start = Math.max(0, at - 38);
                    const end = Math.max(start + 130, at + query.length + 48);
                    const name = row.role === "summary" ? "归档总结" : row.role === "user" ? user : character;
                    return <button type="button" key={JSON.stringify([row.archiveId, row.turnId, row.role])}
                        className="menu-group text-left p-4" onClick={() => onJump(row)}>
                        <span className="menu-desc block break-words">{row.scene} · {name} · {new Date(row.date).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" })}</span>
                        <span className="block mt-1 ts-14 leading-relaxed whitespace-pre-wrap break-words text-[var(--c-text-title)]">
                            {start > 0 && "…"}{row.text.slice(start, at)}
                            {query && <mark className="bg-amber-200 text-black">{row.text.slice(at, at + query.length)}</mark>}
                            {row.text.slice(at + query.length, end)}{row.text.length > end && "…"}
                        </span>
                    </button>;
                })}
                {matches.length > limit && <button className="ui-btn ui-btn-ghost" onClick={() => setLimit(limit + PAGE)}>查看更多记录</button>}
            </div>
        </PageShell>
    </div>;
}
