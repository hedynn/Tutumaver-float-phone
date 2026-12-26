"use client";

import { useCallback, useState } from "react";
import { Filter, ListChecks, MoreHorizontal } from "lucide-react";
import { MemoryBankPage } from "./memory/memory-bank-page";
import { loadCharacters } from "@/lib/character-storage";
import { PageShell } from "./ui/page-shell";

type MemoryView = "list" | "detail" | "settings";

export function PhoneMemoryApp({ onClose, onNotice }: { onClose: () => void; onNotice?: (msg: string) => void }) {
    const [memoryView, setMemoryView] = useState<MemoryView>("list");
    const [prevMemoryView, setPrevMemoryView] = useState<MemoryView>("list");
    const [memoryCharId, setMemoryCharId] = useState<string>("");
    const [memoryCharName, setMemoryCharName] = useState<string>("");
    const [memoryFilterOpen, setMemoryFilterOpen] = useState(false);
    const [memoryMergeOpen,setMemoryMergeOpen]=useState(false);
    const [memoryFilterState, setMemoryFilterState] = useState({ visible: false, activeCount: 0, mergeVisible:false });

    const handleMemoryFilterStateChange = useCallback((state: { visible: boolean; activeCount: number; mergeVisible?:boolean }) => {
        setMemoryFilterState({...state,mergeVisible:!!state.mergeVisible});
    }, []);

    const handleBack = () => {
        if (memoryMergeOpen) return setMemoryMergeOpen(false);
        if (memoryFilterOpen) return setMemoryFilterOpen(false);
        if (memoryView === "settings") return setMemoryView(prevMemoryView);
        if (memoryView === "detail") {
            setMemoryCharId("");
            setMemoryCharName("");
            return setMemoryView("list");
        }
        onClose();
    };

    const handleSelectChar = (charId: string) => {
        const chars = loadCharacters();
        const char = chars.find(c => c.id === charId);
        setMemoryCharId(charId);
        setMemoryCharName(char?.name ?? "");
        setMemoryView("detail");
    };

    const title = memoryView === "settings" ? "记忆设置"
        : memoryView === "detail" ? (memoryCharName || "记忆详情") : "记忆库";
    const showMemoryFilterIcon = memoryView === "detail" && memoryFilterState.visible;

    return (
        <PageShell
            title={title}
            onBack={handleBack}
            className={memoryView === "detail" ? "mem-detail" : undefined}
            rightAction={memoryView !== "settings" ? (
                <div className="memory-header-actions">
                    {memoryView==="detail"&&memoryFilterState.mergeVisible&&<button onClick={()=>setMemoryMergeOpen(true)} className="page-back-btn memory-header-filter-btn" type="button" aria-label="合并记忆" title="合并记忆"><ListChecks size={20} strokeWidth={1.6}/></button>}
                    {showMemoryFilterIcon ? (
                        <button
                            onClick={() => setMemoryFilterOpen(true)}
                            className="page-back-btn memory-header-filter-btn"
                            type="button"
                            aria-label="筛选记忆来源"
                            title="筛选记忆来源"
                        >
                            <Filter size={20} strokeWidth={1.6} />
                            {memoryFilterState.activeCount > 0 ? (
                                <span className="memory-header-filter-badge">{memoryFilterState.activeCount}</span>
                            ) : null}
                        </button>
                    ) : null}
                    <button
                        onClick={() => { setMemoryFilterOpen(false); setMemoryMergeOpen(false); setPrevMemoryView(memoryView); setMemoryView("settings"); }}
                        className="page-back-btn"
                        type="button"
                        aria-label="更多"
                    >
                        <MoreHorizontal size={22} strokeWidth={1.5} />
                    </button>
                </div>
            ) : undefined}
        >
            <div className="flex-1 relative" style={{ overflowY: memoryView === "detail" ? "hidden" : "auto" }}>
                <MemoryBankPage
                    view={memoryView}
                    selectedCharId={memoryCharId}
                    onSelectChar={handleSelectChar}
                    onNotice={onNotice}
                    filterOpen={memoryFilterOpen}
                    onFilterOpenChange={setMemoryFilterOpen}
                    onFilterStateChange={handleMemoryFilterStateChange}
                    mergeOpen={memoryMergeOpen}
                    onMergeOpenChange={setMemoryMergeOpen}
                />
            </div>
        </PageShell>
    );
}
