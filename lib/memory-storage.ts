import {splitMemoryEntry,planMemoryMerge,detectMemoryMergeGroups} from "./memory-entry-parts";
import {memoryRunState,updateMemoryRunState,withMemoryRun} from "./memory-runtime";
import { projectMemoryEntry } from "./memory-event-meta";
// lib/memory-storage.ts
// IndexedDB persistence for long-term memory entries + short-term events + localStorage config.

import type { MemoryEntry, MemoryConfig } from "./memory-types";
import { DEFAULT_MEMORY_CONFIG } from "./memory-types";
import { kvGet, kvSet, registerKvMigration, registerDynamicPrefix } from "./kv-db";
import { openIndexedDbAtLeast } from "./idb-open";

// ── Long-term memory DB (unchanged from v1) ──

const DB_NAME = "ai_phone_memory_db_v1";
const DB_VERSION = 3;
const STORE_NAME = "memories";

const CONFIG_KEY = "ai_phone_memory_config_v1";

function hasBrowserApi(): boolean {
    return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function ensureMemoryIndexes(store: IDBObjectStore): void {
    if (!store.indexNames.contains("by_character")) {
        store.createIndex("by_character", "characterId", { unique: false });
    }
    if (!store.indexNames.contains("by_character_type")) {
        store.createIndex("by_character_type", ["characterId", "type"], { unique: false });
    }
    if (!store.indexNames.contains("by_character_created")) {
        store.createIndex("by_character_created", ["characterId", "createdAt"], { unique: false });
    }
}

async function openDb(): Promise<IDBDatabase | null> {
    if (!hasBrowserApi()) return null;
    // Open at >= DB_VERSION: a backup restore may have bumped the stored version
    // higher, and opening at a fixed lower version would throw a VersionError.
    return openIndexedDbAtLeast(DB_NAME, DB_VERSION, (db, _oldVersion, tx) => {
        let store: IDBObjectStore;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
            store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        } else {
            store = tx!.objectStore(STORE_NAME);
        }
        ensureMemoryIndexes(store);
    }).catch(() => null);
}

function runRequest<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

// ── Long-term Entry CRUD ──

export async function saveMemoryEntry(entry: MemoryEntry): Promise<MemoryEntry[]> {
    const parts=splitMemoryEntry(entry);
    const db=await openDb();if(!db)throw new Error("记忆数据库暂时不可用，内容尚未保存，请保留草稿后重试");
    try{await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(STORE_NAME,"readwrite"),store=tx.objectStore(STORE_NAME);
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||new Error("记忆保存事务已取消"));tx.onerror=()=>reject(tx.error);
      const read=store.getAll();read.onsuccess=()=>{
        const existing=read.result as MemoryEntry[];
        const stale=existing.filter(e=>e.id===entry.id);
        const ids=new Set(stale.map(e=>e.id));
        for(const e of stale)if(!parts.some(p=>p.id===e.id))store.delete(e.id);
        for(const part of parts)store.put(part);
        if(parts.length>1||stale.length>1)for(const e of existing){
          const refs=e.metadata?.sourceLongTermIds;
          if(e.type==='core'&&Array.isArray(refs)&&refs.some(id=>ids.has(String(id))))store.put({...e,metadata:{...e.metadata,sourceLongTermIds:[...new Set([...refs.filter(id=>!ids.has(String(id))),...parts.map(p=>p.id)])]}});
        }
      };
    });return parts;}finally{db.close();}
}

/** Revalidate the preview inside a single write transaction. No counters or API calls. */
export async function mergeLongTermMemoryGroups(characterId:string, groups:MemoryEntry[][], automatic=false):Promise<MemoryEntry[]> {
    if(!groups.length||groups.some(g=>g.length<2))throw new Error("请选择至少两条记忆");
    const result=await withMemoryRun<MemoryEntry[]|null>(characterId,async()=>{
        const db=await openDb();if(!db)throw new Error("记忆数据库暂时不可用");
        try{return await new Promise<MemoryEntry[]>((resolve,reject)=>{
            const tx=db.transaction(STORE_NAME,"readwrite"),store=tx.objectStore(STORE_NAME);
            let saved:MemoryEntry[]=[];let failure:unknown;
            tx.oncomplete=()=>resolve(saved);
            tx.onabort=()=>reject(failure||tx.error||new Error("合并已取消，原记忆保留"));
            tx.onerror=()=>{failure=tx.error;};
            const read=store.getAll();
            read.onsuccess=()=>{
                try{
                    const all=read.result as MemoryEntry[];
                    const byId=new Map(all.map(e=>[e.id,e]));
                    const seen=new Set<string>();
                    const plans=groups.map(preview=>{
                        const actual=preview.map(p=>{
                            const e=byId.get(p.id), visible=e&&projectMemoryEntry(e);
                            if(!e||!visible||e.characterId!==characterId||e.type!=="long_term"||seen.has(e.id)||JSON.stringify(visible)!==JSON.stringify(p)||JSON.stringify(visible)!==JSON.stringify(e))throw new Error("记忆已变化或关联来源已删除，请重新选择");
                            seen.add(e.id);return e;
                        });
                        if(automatic&&!detectMemoryMergeGroups(actual).length)throw new Error("拆分记录不完整，请手动检查");
                        return {actual,parts:planMemoryMerge(actual)};
                    });
                    saved=plans.flatMap(p=>p.parts);
                    const newIds=new Set<string>();
                    for(const e of saved){if(newIds.has(e.id)||(byId.has(e.id)&&!seen.has(e.id)))throw new Error("记忆编号冲突，请重新选择");newIds.add(e.id);}
                    // Update core references together with the actual replacement.
                    for(const e of all){
                        const refs=e.metadata?.sourceLongTermIds;
                        if(e.characterId!==characterId||e.type!=="core"||!Array.isArray(refs))continue;
                        let updated=refs.map(String),changed=false;
                        const historical=Array.isArray(e.metadata?.historicalSourceLongTermIds)?e.metadata.historicalSourceLongTermIds.map(String):[];
                        for(const p of plans){
                            const ids=new Set(p.actual.map(a=>a.id));
                            if(!updated.some(id=>ids.has(id)))continue;
                            const covered=new Set(updated.filter(id=>ids.has(id)));
                            historical.push(...covered);
                            updated=updated.filter(id=>!ids.has(id));
                            // Preserve historical references and only mark fully covered new cards.
                            for(const part of p.parts){const owners=part.metadata?.mergedSourceIds;if(Array.isArray(owners)&&owners.length&&owners.every(id=>covered.has(String(id))))updated.push(part.id);}
                            changed=true;
                        }
                        if(changed)store.put({...e,metadata:{...e.metadata,sourceLongTermIds:[...new Set(updated)],historicalSourceLongTermIds:[...new Set(historical)]}});
                    }
                    for(const id of seen)store.delete(id);
                    for(const e of saved)store.put(e);
                }catch(error){failure=error;tx.abort();}
            };
        });}finally{db.close();}
    },null);
    if(!result)throw new Error("当前正在处理记忆，请完成后再合并");
    return result;
}

export async function loadMemoryEntries(characterId: string): Promise<MemoryEntry[]> {
    const db = await openDb();
    if (!db) return [];
    try {
        let entries: MemoryEntry[];
        try {
            const tx = db.transaction(STORE_NAME, "readonly");
            const store = tx.objectStore(STORE_NAME);
            const idx = store.index("by_character");
            entries = await runRequest(idx.getAll(characterId));
        } catch {
            const tx = db.transaction(STORE_NAME, "readonly");
            const allEntries: MemoryEntry[] = await runRequest(tx.objectStore(STORE_NAME).getAll());
            entries = allEntries.filter(entry => entry.characterId === characterId);
        }
        entries.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||String(a.metadata?.splitParentId||a.id).localeCompare(String(b.metadata?.splitParentId||b.id))||Number(a.metadata?.splitPart||0)-Number(b.metadata?.splitPart||0)||a.id.localeCompare(b.id));
        return entries.map(projectMemoryEntry).filter((entry): entry is MemoryEntry => entry !== null);
    } finally {
        db.close();
    }
}

export async function loadMemoryEntriesByType(
    characterId: string,
    type: MemoryEntry["type"],
): Promise<MemoryEntry[]> {
    const entries = await loadMemoryEntries(characterId);
    return entries.filter(entry => entry.type === type);
}

export async function deleteMemoryEntry(id: string): Promise<void> {
    const db = await openDb();
    if (!db) return;
    try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(id);
        await new Promise<void>((res, rej) => {
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
        });
    } finally {
        db.close();
    }
}

export async function deleteMemoryEntries(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await openDb();
    if (!db) return;
    try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        for (const id of ids) {
            store.delete(id);
        }
        await new Promise<void>((res, rej) => {
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
        });
    } finally {
        db.close();
    }
}

export async function deleteCharacterMemories(characterId: string): Promise<void> {
    const entries = await loadMemoryEntries(characterId);
    await deleteMemoryEntries(entries.map(e => e.id));
}

export async function deleteCharacterMemoriesByType(
    characterId: string,
    type: MemoryEntry["type"],
): Promise<void> {
    const entries = await loadMemoryEntriesByType(characterId, type);
    await deleteMemoryEntries(entries.map(e => e.id));
}

export async function getAllCharacterIdsWithMemories(): Promise<string[]> {
    const db = await openDb();
    if (!db) return [];
    try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const entries: MemoryEntry[] = await runRequest(tx.objectStore(STORE_NAME).getAll());
        const ids = new Set<string>();
        for (const e of entries) ids.add(e.characterId);
        return Array.from(ids);
    } finally {
        db.close();
    }
}

export async function getMemoryCount(characterId: string): Promise<number> {
    const entries = await loadMemoryEntries(characterId);
    return entries.length;
}

export async function getMemoryCountByType(
    characterId: string,
    type: MemoryEntry["type"],
): Promise<number> {
    const entries = await loadMemoryEntriesByType(characterId, type);
    return entries.length;
}

// ── Config (localStorage for fast sync access) ──

export function loadMemoryConfig(): MemoryConfig {
    if (typeof window === "undefined") return { ...DEFAULT_MEMORY_CONFIG };
    try {
        const raw = kvGet(CONFIG_KEY);
        if (!raw) return { ...DEFAULT_MEMORY_CONFIG };
        return { ...DEFAULT_MEMORY_CONFIG, ...JSON.parse(raw) };
    } catch {
        return { ...DEFAULT_MEMORY_CONFIG };
    }
}

export function saveMemoryConfig(config: MemoryConfig): void {
    if (typeof window === "undefined") return;
    kvSet(CONFIG_KEY, JSON.stringify(config));
}

// ── Per-character event counter (localStorage) ──

const EVENT_COUNTER_PREFIX = "ai_phone_mem_evt_count_";
const LAST_SUMMARY_TS_PREFIX = "ai_phone_mem_last_sum_";
const CORE_COUNTER_PREFIX = "ai_phone_mem_core_count_";
const LAST_CORE_SUMMARY_TS_PREFIX = "ai_phone_mem_last_core_sum_";
registerKvMigration(CONFIG_KEY);
registerDynamicPrefix(EVENT_COUNTER_PREFIX);
registerDynamicPrefix(LAST_SUMMARY_TS_PREFIX);
registerDynamicPrefix(CORE_COUNTER_PREFIX);
registerDynamicPrefix(LAST_CORE_SUMMARY_TS_PREFIX);

export function getEventCounter(characterId: string): number {
    if (typeof window === "undefined") return 0;
    const val = kvGet(EVENT_COUNTER_PREFIX + characterId);
    return val ? parseInt(val, 10) || 0 : 0;
}

export function incrementEventCounter(characterId: string, at?: string): number {
    if(!memoryRunState(characterId).baseline){const time=Date.parse(at||new Date().toISOString());updateMemoryRunState(characterId,{baseline:new Date((Number.isFinite(time)?time:Date.now())-1).toISOString(),historyPending:true});kvSet(EVENT_COUNTER_PREFIX+characterId,"0");}
    const next = getEventCounter(characterId) + 1;
    if (typeof window !== "undefined") {
        kvSet(EVENT_COUNTER_PREFIX + characterId, String(next));
    }
    return next;
}

export function resetEventCounter(characterId: string): void {
    if (typeof window === "undefined") return;
    kvSet(EVENT_COUNTER_PREFIX + characterId, "0");
}

export function getLastSummarizedTimestamp(characterId: string): string | null {
    if (typeof window === "undefined") return null;
    return kvGet(LAST_SUMMARY_TS_PREFIX + characterId) || null;
}

export function setLastSummarizedTimestamp(characterId: string, ts: string): void {
    if (typeof window === "undefined") return;
    kvSet(LAST_SUMMARY_TS_PREFIX + characterId, ts);
}

export function getCoreMemoryCounter(characterId: string): number {
    if (typeof window === "undefined") return 0;
    const val = kvGet(CORE_COUNTER_PREFIX + characterId);
    return val ? parseInt(val, 10) || 0 : 0;
}

export function incrementCoreMemoryCounter(characterId: string): number {
    const next = getCoreMemoryCounter(characterId) + 1;
    if (typeof window !== "undefined") {
        kvSet(CORE_COUNTER_PREFIX + characterId, String(next));
    }
    return next;
}

export function resetCoreMemoryCounter(characterId: string): void {
    if (typeof window === "undefined") return;
    kvSet(CORE_COUNTER_PREFIX + characterId, "0");
}

export function getLastCoreSummarizedTimestamp(characterId: string): string | null {
    if (typeof window === "undefined") return null;
    return kvGet(LAST_CORE_SUMMARY_TS_PREFIX + characterId) || null;
}

export function setLastCoreSummarizedTimestamp(characterId: string, ts: string): void {
    if (typeof window === "undefined") return;
    kvSet(LAST_CORE_SUMMARY_TS_PREFIX + characterId, ts);
}

export function acknowledgeMemoryEvents(characterId:string,count:number){kvSet(EVENT_COUNTER_PREFIX+characterId,String(Math.max(0,getEventCounter(characterId)-Math.max(0,count))));}

export function acknowledgeCoreEvents(characterId:string,count:number){kvSet(CORE_COUNTER_PREFIX+characterId,String(Math.max(0,getCoreMemoryCounter(characterId)-Math.max(0,count))));}
