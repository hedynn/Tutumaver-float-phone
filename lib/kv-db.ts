// lib/kv-db.ts
// Generic IndexedDB-backed key-value store with synchronous in-memory cache.
// Replaces all localStorage usage to avoid the ~5-10MB quota limit.

import Dexie from "dexie";
import { ChatWalletRetryBlockedError, tryInitialChatWalletLease, isChatWalletRecoveryRequired, requireChatWalletRecovery, WalletRetryRecoveryRequiredError, withExclusiveChatWalletRetry } from "./chat-wallet-retry-lock";

class KvDatabase extends Dexie {
    entries!: Dexie.Table<{ key: string; value: string }, string>;
    constructor() {
        super("AiPhoneKvDB");
        this.version(1).stores({ entries: "key" });
    }
}

const kvDb = new KvDatabase();

// ── In-memory cache ──
const _cache = new Map<string, string>();
let _hydrated = false;
let _hydratePromise: Promise<void> | null = null;
let _hydrateError: unknown = null;

// ── Migration registry ──
// Keep legacy saves migratable without importing the retired apps.
const _fixedKeys: string[] = [
    "ai_phone_cocreate_session_v1",
    "ai_phone_cocreate_library_v1",
    "ai_phone_vn_scenes_v1",
    "ai_phone_vn_sprites_v1",
    "ai_phone_character_world_layout_v1",
    "ai_phone_black_market_state_v1",
    "ai_phone_black_market_user_id_v1",
    "ai_phone_black_market_scene_sessions_v1",
];
const _dynamicPrefixes: string[] = ["ai_phone_cocreate_events_", "ai_phone_black_market_theater_events_"];

export function registerKvMigration(lsKey: string): void {
    _fixedKeys.push(lsKey);
    // If hydration already ran, this module was imported late (e.g. a lazily
    // loaded app). Migrate its key now so its localStorage data isn't stranded
    // forever — hydrateKvDb only migrates keys registered before it ran.
    if (_hydrated) migrateLegacyKey(lsKey);
}

export function registerDynamicPrefix(prefix: string): void {
    _dynamicPrefixes.push(prefix);
    if (_hydrated) migrateLegacyPrefix(prefix);
}

// Migrate a single legacy localStorage key into the cache + IDB, then drop it
// from localStorage. Used by both initial hydration and late registration.
function migrateLegacyKey(lsKey: string): void {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem(lsKey);
    if (raw === null) return;
    if (_cache.get(lsKey) !== raw) {
        _cache.set(lsKey, raw);
        kvDb.entries.put({ key: lsKey, value: raw }).then(()=>removeLegacyLocalStorageKeyIfValue(lsKey,raw)).catch(err=>reportStorageFailure(err));
    }
    // Legacy bytes are removed only after successful IndexedDB commit.
}

function migrateLegacyPrefix(prefix: string): void {
    if (typeof window === "undefined") return;
    const matched: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) matched.push(k);
    }
    for (const k of matched) migrateLegacyKey(k);
}

function matchesDynamicPrefix(key: string): boolean {
    return _dynamicPrefixes.some(prefix => key.startsWith(prefix));
}

function isManagedLegacyKey(key: string): boolean {
    return _fixedKeys.includes(key) || matchesDynamicPrefix(key);
}

function removeLegacyLocalStorageKey(key: string): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.removeItem(key);
    } catch {
        // Ignore localStorage cleanup failures; IndexedDB remains the source of truth.
    }
}

function removeLegacyLocalStorageKeyIfValue(key: string, value: string): void {
    if (typeof window === "undefined") return;
    try {
        if (localStorage.getItem(key) === value) localStorage.removeItem(key);
    } catch {
        // Ignore localStorage cleanup failures; IndexedDB remains the source of truth.
    }
}

// localStorage 配额只有 ~5MB,超过这个量级的 value(如自定义APP的整批
// 音频/封面 dataURL)镜像必失败,setItem 前还得整份拷贝一次内存——直接跳过。
const LOCAL_STORAGE_MIRROR_MAX_LENGTH = 400_000;

function writeFallbackLocalStorage(key: string, value: string): void {
    if (typeof window === "undefined" || !isManagedLegacyKey(key)) return;
    if (value.length > LOCAL_STORAGE_MIRROR_MAX_LENGTH) return;
    try {
        localStorage.setItem(key, value);
    } catch {
        // Ignore fallback persistence failures; in-memory cache is already updated.
    }
}

function isAbortLikeError(err: unknown): boolean {
    if (!err || typeof err !== "object") return false;
    const maybe = err as { name?: string; message?: string; inner?: unknown };
    return (
        maybe.name === "AbortError"
        || maybe.message?.includes("transaction was aborted") === true
        || isAbortLikeError(maybe.inner)
    );
}

// ── Hydration (call once at app startup) ──
// 语义与 chat-storage 对齐：成功才置 _hydrated，失败清掉在途 promise 允许下次重试。
// 此前失败也置 _hydrated=true：IndexedDB 一次临时读不出来，缓存就是空的，kvGet
// 全部返回 null，「读取失败」和「本来就没有」无法区分——下一次任何整包
// 读改写（如线下记录追加）都会拿空数据把 IndexedDB 里的真实历史覆盖掉。
export function hydrateKvDb(): Promise<void> {
    if (_hydrated || typeof window === "undefined") return Promise.resolve();
    if (_hydratePromise) return _hydratePromise;
    _hydratePromise = (async () => {
        await ensureChatWalletReady();
        // Load existing IDB data into cache
        const all = await kvDb.entries.toArray();
        _cache.clear();
        await saveKvRecoveryCheckpoint(all).catch(reportStorageFailure);

        for (const { key, value } of all) {
            if (!_cache.has(key)) _cache.set(key, value);
        }

        // Migrate from localStorage
        const batch: { key: string; value: string }[] = [];
        const removeKeys = new Set<string>();

        // Fixed keys
        for (const lsKey of _fixedKeys) {
            const raw = localStorage.getItem(lsKey);
            if (raw === null) continue;
            if (_cache.get(lsKey) !== raw) {
                batch.push({ key: lsKey, value: raw });
                _cache.set(lsKey, raw);
            }
            removeKeys.add(lsKey);
        }

        // Dynamic prefix keys
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !matchesDynamicPrefix(k)) continue;
            const raw = localStorage.getItem(k);
            if (raw !== null) {
                if (_cache.get(k) !== raw) {
                    batch.push({ key: k, value: raw });
                    _cache.set(k, raw);
                }
                removeKeys.add(k);
            }
        }

        if (batch.length > 0) await kvDb.entries.bulkPut(batch);
        for (const k of removeKeys) localStorage.removeItem(k);
    })().then(() => {
        _hydrated = true;
        _hydrateError = null;
        _hydratePromise = null;
    }).catch(err => {
        // 不向上抛：既有调用方大多不接 catch。失败状态通过 isKvHydrated() /
        // getKvHydrationError() 暴露，入口（MainApp）负责拦住用户并提供重试。
        console.warn("[KvDB] hydration failed, will retry on next call:", err);
        _hydrateError = err;
        _hydratePromise = null;
    });
    return _hydratePromise;
}

/** 最近一次水合失败的错误（成功后清空）。配合 isKvHydrated() 判断失败态。 */
export function getKvHydrationError(): unknown {
    return _hydrateError;
}

// ── Synchronous read (IndexedDB-backed in-memory cache only) ──
/** kv 是否已从 IndexedDB 水合完成。孤儿素材清理等「以 kv 内容为安全依据」的
 *  流程必须先确认此状态：未水合时 kvEntries() 是空的，扫不到引用会导致误删。 */
export function isKvHydrated(): boolean {
    return _hydrated;
}

export function kvGet(key: string): string | null {
    const cached = _cache.get(key);
    if (cached !== undefined) return cached;
    return null;
}

// ── Write: update cache + fire-and-forget to IDB ──
type PendingWrite = { key: string; value: string };
const dirtyWrites = new Map<string, PendingWrite>();
// Used only for operations which require compare-and-commit durability. A
// normal KV writer must not stage a replacement while the same key is locked.
const durableCommitKeys = new Set<string>();
let clearingKvKeys: ((key: string) => boolean) | undefined;
function assertKvKeyWritable(key: string): void {
    if (isChatWalletRecoveryRequired() && (key === "ai_phone_wallet_state_v1" || key.startsWith("ai_phone_character_wallet_v1_") || key.startsWith("ai_phone_user_wallet_v1_"))) {
        throw new WalletRetryRecoveryRequiredError();
    }
    if (durableCommitKeys.has(key)) throw new Error("该账本正在确认保存，请稍后重试。");
    if (clearingKvKeys?.(key)) throw new Error("该数据正在清除，请稍后重试。");
}

function stageWrite(key: string, value: string): PendingWrite {
    const write = { key, value };
    dirtyWrites.set(key, write);
    _cache.set(key, value);
    if (isManagedLegacyKey(key)) {
        // Replace a pending mirror in one operation when possible.
        if (value.length > LOCAL_STORAGE_MIRROR_MAX_LENGTH) removeLegacyLocalStorageKey(key);
        else writeFallbackLocalStorage(key, value);
    }
    return write;
}

async function persistWrite(write: PendingWrite): Promise<void> {
    const { key, value } = write;
    if (dirtyWrites.get(key) !== write) return;
    try {
        await kvDb.entries.put(write);
    } catch (error) {
        if (dirtyWrites.get(key) === write) {
            reportStorageFailure(error);
            if (!isAbortLikeError(error)) console.warn("[KvDB] put failed:", key, error);
        }
        throw error;
    }
    if (dirtyWrites.get(key) !== write) return;
    dirtyWrites.delete(key);
    if (isManagedLegacyKey(key)) removeLegacyLocalStorageKeyIfValue(key, value);
}

export function kvSet(key: string, value: string): void {
    if (_hydrateError) throw new Error("本地数据尚未成功读取，已阻止覆盖保存，请重试启动。");
    if (!_hydrated) { console.warn("[KvDB] blocked pre-hydration write", key); return; }
    assertKvKeyWritable(key);
    void persistWrite(stageWrite(key, value)).catch(() => { /* retained for retry */ });
}

export async function kvSetAsync(key: string, value: string): Promise<void> {
    if (!_hydrated || _hydrateError) throw new Error("本地数据读取尚未完成，不能保存");
    assertKvKeyWritable(key);
    await persistWrite(stageWrite(key, value));
}

/** A durable compare-and-set for a single key. In contrast to ordinary KV
 * writes, never publish new bytes to cache or fallback storage before the
 * IndexedDB transaction commits. Failed/aborted writes are not queued for
 * retry. Used for historical wallet settlement, not ordinary UI updates.
 */
export async function kvCommitIfUnchanged(key: string, expected: string | null, value: string, conflictText = "本地账本已变更，旧流水未结算。", stillCurrent: () => boolean = () => true): Promise<void> {
    if (!_hydrated || _hydrateError) throw new Error("本地数据读取尚未完成，不能保存");
    assertKvKeyWritable(key);
    if (kvGet(key) !== expected) throw new Error(conflictText);
    durableCommitKeys.add(key);
    try {
        // If an ordinary wallet write is in flight, confirm its existing
        // bytes before comparing the durable version. Never stage new money.
        const pending = dirtyWrites.get(key);
        if (pending) await persistWrite(pending);
        if (dirtyWrites.has(key) || kvGet(key) !== expected) {
            throw new Error("本地账本尚未完成保存，旧流水未结算。");
        }
        let diskConflict = false;
        try {
            await kvDb.transaction("rw", kvDb.entries, async () => {
                const stored = await kvDb.entries.get(key);
                if ((stored?.value ?? null) !== expected) {
                    diskConflict = true;
                    throw new Error(expected === null || conflictText !== "本地账本已变更，旧流水未结算。" ? conflictText : "账本在其他页面已变更，请重新打开应用后重试。");
                }
                if (!stillCurrent()) {
                    diskConflict = true;
                    throw new Error("当前生成结果已过期，未同步旧记录。");
                }
                await kvDb.entries.put({ key, value });
            });
        } catch (err) {
            if (!diskConflict) reportStorageFailure(err);
            throw err;
        }
        // There has been no same-page writer since acquiring the lock.
        // A process terminated after commit will hydrate these same bytes.
        _cache.set(key, value);
        if (isManagedLegacyKey(key) && expected !== null) removeLegacyLocalStorageKeyIfValue(key, expected);
    } finally {
        durableCommitKeys.delete(key);
    }
}

// The journal row is committed with its chat replacement, not with the
// wallet. Therefore no wallet bytes are ever changed for an aborted retry.
export type WalletRetryEdit = {key:string;expected:string|null;value:string};
export type WalletRetryJournal = {id:string;edits:readonly WalletRetryEdit[];purpose?:"custom-wallet-card"};
export { WalletRetryRecoveryRequiredError, ChatWalletRetryBlockedError } from "./chat-wallet-retry-lock";

const CHARACTER_WALLET_RETRY_PREFIX = "ai_phone_character_wallet_v1_";
const retryLedgerConflict = "钱包在其他页面已变更，不能覆盖，请重新打开应用后重试。";
function validateRetryWalletEdits(edits: readonly WalletRetryEdit[],purpose?:WalletRetryJournal["purpose"]): void {
    const keys = new Set<string>();
    if (!Array.isArray(edits) || !edits.length) throw new Error("没有要结算的聊天钱包。");
    if (purpose !== undefined && purpose !== "custom-wallet-card") throw new Error("未知的钱包结算记录类型。");
    if (purpose !== undefined && edits.length > 2) throw new Error("群聊金钱卡片每次最多结算两个钱包。");
    const validKey = (key:string) => (key.startsWith(CHARACTER_WALLET_RETRY_PREFIX) && key.length > CHARACTER_WALLET_RETRY_PREFIX.length)
        || (purpose !== undefined && (key === "ai_phone_wallet_state_v1" || /^ai_phone_user_wallet_v1_.+$/u.test(key)));
    for (const {key, expected, value} of edits) {
        if (typeof key !== "string" || !validKey(key)
            || keys.has(key) || typeof value !== "string"
            || (expected !== null && typeof expected !== "string") || expected === value) {
            throw new Error("聊天钱包的结算记录无效。");
        }
        keys.add(key);
    }
}
/** Used by retry preflight to disambiguate a pending card whose receiver
 * transaction may already be durable after a previous interrupted claim. */
export async function readPersistedWalletRecords(): Promise<Array<{key:string;value:string}>> {
    const legacyKey = "ai_phone_wallet_state_v1";
    const prefixes = [CHARACTER_WALLET_RETRY_PREFIX, "ai_phone_user_wallet_v1_"];
    const isWallet = (key: string) => key === legacyKey || prefixes.some(prefix => key.startsWith(prefix));
    // Ordinary wallet writes are optimistic, so include existing recipient
    // writes before authorizing a refund. A failed write is never ignored.
    for (const write of [...dirtyWrites.values()]) {
        if (isWallet(write.key)) await persistWrite(write);
    }
    if ([...dirtyWrites.keys()].some(isWallet)) throw new ChatWalletRetryBlockedError("钱包尚未完成保存，请稍后重试。");
    return kvDb.transaction("r", kvDb.entries, async () => {
        const [legacy, scoped] = await Promise.all([
            kvDb.entries.get(legacyKey),
            kvDb.entries.where("key").startsWithAnyOf(prefixes).toArray(),
        ]);
        return legacy ? [legacy,...scoped] : scoped;
    });
}
async function walletRetryRevisions(edits: readonly WalletRetryEdit[]): Promise<(string|null)[]> {
    const rows = await kvDb.entries.bulkGet(edits.map(({key}) => key));
    return rows.map(row => row?.value ?? null);
}
function assertWalletRetryMirrors(edits: readonly WalletRetryEdit[]): void {
    if (typeof window !== "undefined") for (const {key,expected,value} of edits) {
        const mirror = localStorage.getItem(key);
        if (mirror !== null && mirror !== expected && mirror !== value) throw new ChatWalletRetryBlockedError(retryLedgerConflict);
    }
}
async function applyWalletRetryJournal(journal: WalletRetryJournal): Promise<void> {
    validateRetryWalletEdits(journal.edits,journal.purpose);
    assertWalletRetryMirrors(journal.edits);
    await kvDb.transaction("rw", kvDb.entries, async () => {
        const actual = await walletRetryRevisions(journal.edits);
        if (journal.edits.every(({value}, i) => actual[i] === value)) return; // Already applied before interruption.
        if (!journal.edits.every(({expected}, i) => actual[i] === expected)) throw new ChatWalletRetryBlockedError(retryLedgerConflict);
        await kvDb.entries.bulkPut(journal.edits.map(({key,value}) => ({key,value})));
    });
    // On startup legacy migration has not yet run. Do not leave an old
    // fallback mirror that could later overwrite an already-settled ledger.
    for (const {key,expected} of journal.edits) if (expected !== null) removeLegacyLocalStorageKeyIfValue(key,expected);
    const {chatDb} = await import("./chat-db");
    await chatDb.walletRetryJournal.delete(journal.id);
    if (_hydrated) for (const {key,value} of journal.edits) _cache.set(key,value);
}

let walletReady: Promise<void> | undefined;
/** Gate both independent startup paths before reading cached chat or wallet. */
export function ensureChatWalletReady(): Promise<void> {
    if (typeof window === "undefined") return Promise.resolve();
    if (isChatWalletRecoveryRequired()) return Promise.reject(new WalletRetryRecoveryRequiredError());
    return walletReady ??= (async () => {
        const {chatDb} = await import("./chat-db");
        const pending = async () => (await chatDb.walletRetryJournal.limit(1).count()) > 0;
        const recover = async () => {
            await withExclusiveChatWalletRetry(async () => {
                for (const row of await chatDb.walletRetryJournal.toArray()) await applyWalletRetryJournal(row);
            });
        };
        // Check after acquiring the shared lease. If Web Locks is unavailable
        // an ordinary startup is still allowed, but a pending redo must not
        // be exposed to any reader without first recovering it.
        const leased = await tryInitialChatWalletLease();
        if (await pending()) {
            if (!leased) throw new ChatWalletRetryBlockedError("当前浏览器无法安全恢复待结算的聊天钱包，请重新打开支持 Web Locks 的页面。");
            await recover();
        }
    })().catch(error => { walletReady = undefined; throw error; });
}

/** Character-only retry remains unchanged; group settlement opts in explicitly to
 * the scoped journal that may touch the participating user's wallet. */
export async function commitChatWalletRetry(edits: readonly WalletRetryEdit[],commitChat:(journal:WalletRetryJournal)=>Promise<void>,publish?:()=>void,assertWalletCurrent?:()=>Promise<void>,onSettled?:()=>void):Promise<void>{
    return commitChatWalletJournal(edits,commitChat,publish,assertWalletCurrent,onSettled);
}
export async function commitCustomChatWallet(edits:readonly WalletRetryEdit[],commitChat:(journal:WalletRetryJournal)=>Promise<void>,publish:()=>void):Promise<void>{
    return commitChatWalletJournal(edits,commitChat,publish,undefined,undefined,"custom-wallet-card");
}

async function commitChatWalletJournal(
    edits: readonly WalletRetryEdit[],
    commitChat: (journal: WalletRetryJournal) => Promise<void>,
    publish?: () => void,
    assertWalletCurrent?: () => Promise<void>,
    onSettled?: () => void,
    purpose?: WalletRetryJournal["purpose"],
): Promise<void> {
    if (!_hydrated || _hydrateError) throw new Error("本地钱包尚未成功读取，请重试启动。");
    validateRetryWalletEdits(edits,purpose);
    await withExclusiveChatWalletRetry(async () => {
        for (const {key,expected} of edits) {
            assertKvKeyWritable(key);
            if (kvGet(key) !== expected) throw new ChatWalletRetryBlockedError(retryLedgerConflict);
        }
        for (const {key} of edits) durableCommitKeys.add(key);
        let recoveryNeeded = false;
        try {
            for (const {key} of edits) {
                const pending = dirtyWrites.get(key);
                if (pending) await persistWrite(pending);
                if (dirtyWrites.has(key)) throw new Error("钱包尚未完成保存，请稍后重试。");
            }
            const actual = await walletRetryRevisions(edits);
            if (!edits.every(({expected},i) => actual[i] === expected)) throw new ChatWalletRetryBlockedError(retryLedgerConflict);
            await assertWalletCurrent?.();
            assertWalletRetryMirrors(edits);
            const journal:WalletRetryJournal = {id:crypto.randomUUID(), edits,...(purpose?{purpose}:{})};
            await commitChat(journal);
            // Non-cancellable after the chat transaction's commit point.
            for (let attempt = 0; ; attempt++) {
                try { await applyWalletRetryJournal(journal); break; }
                catch (error) {
                    if (attempt < 2) continue;
                    recoveryNeeded = true;
                    requireChatWalletRecovery();
                    const failure = new WalletRetryRecoveryRequiredError();
                    _hydrateError = failure;
                    reportStorageFailure(error);
                    throw failure;
                }
            }
            publish?.();
        } finally {
            // Release key locks while the shared retry gate is still closed;
            // deferred ordinary senders may write as soon as that gate opens.
            if (!recoveryNeeded) for (const {key} of edits) durableCommitKeys.delete(key);
        }
    }, onSettled);
}

/** Data-management clear uses the same lock as historical settlement, held
 * before any async storage access. One committed delete updates the cache
 * afterwards, rather than deleting disk first and invoking kvRemove again. */
export async function kvClearMatching(matches: (key: string) => boolean): Promise<number> {
    if (!_hydrated || _hydrateError) throw new Error("本地数据读取尚未完成，不能删除");
    if (clearingKvKeys) throw new Error("已有数据正在清除，请稍后重试。");
    for (const key of durableCommitKeys) {
        if (matches(key)) throw new Error("该账本正在确认保存，请稍后重试。");
    }
    clearingKvKeys = matches;
    try {
        const removed = await kvDb.transaction("rw", kvDb.entries, async () => {
            // Include pending cache-only keys, as the old clear path did.
            const keys = [...new Set([
                ...(await kvDb.entries.toCollection().primaryKeys()),
                ..._cache.keys(),
            ])].filter(matches);
            await kvDb.entries.bulkDelete(keys);
            return keys;
        });
        for (const key of removed) {
            dirtyWrites.delete(key);
            _cache.delete(key);
            if (isManagedLegacyKey(key)) removeLegacyLocalStorageKey(key);
        }
        return removed.length;
    } finally {
        clearingKvKeys = undefined;
    }
}

/** Replace just a registered key scope in one durable transaction. Returns the
 * previous values so a multi-source app restore can compensate on failure. */
export async function kvReplaceMatching(matches: (key: string) => boolean, incoming: Array<{key:string;value:string}>, expected?: Array<{key:string;value:string}>): Promise<Array<{key:string;value:string}>> {
    if (!_hydrated || _hydrateError) throw new Error("本地数据读取尚未完成，不能覆盖");
    if (clearingKvKeys) throw new Error("已有数据正在修改，请稍后重试。");
    if (incoming.some(row => !matches(row.key))) throw new Error("键值数据超出当前应用范围");
    for (const key of [...durableCommitKeys,...dirtyWrites.keys()]) {
        if (matches(key)) throw new Error("该应用正在保存，请稍后重试。");
    }
    clearingKvKeys = matches;
    try {
        const previous = await kvDb.transaction("rw", kvDb.entries, async () => {
            const records = await kvDb.entries.filter(row => matches(row.key)).toArray();
            if(expected){
                const actual=new Map(records.map(row=>[row.key,row.value]));
                if(actual.size!==expected.length||expected.some(row=>actual.get(row.key)!==row.value)) throw new Error("本机应用在覆盖后发生修改，保留较新的内容");
            }
            await kvDb.entries.bulkDelete(records.map(row => row.key));
            await kvDb.entries.bulkPut(incoming);
            return records;
        });
        for (const key of [..._cache.keys()].filter(matches)) {
            _cache.delete(key);
            if (isManagedLegacyKey(key)) removeLegacyLocalStorageKey(key);
        }
        for (const row of incoming) _cache.set(row.key,row.value);
        return previous;
    } finally {
        clearingKvKeys = undefined;
    }
}

export async function flushKvWrites(): Promise<void> {
    for (const write of [...dirtyWrites.values()]) {
        if (clearingKvKeys?.(write.key)) throw new Error("该数据正在清除，请稍后重试保存。");
        await persistWrite(write);
    }
}

// ── Delete ──
export function kvRemove(key: string): void {
    if(!_hydrated)throw new Error("本地数据读取尚未完成，不能删除");
    assertKvKeyWritable(key);
    dirtyWrites.delete(key);
    _cache.delete(key);
    if (isManagedLegacyKey(key)) removeLegacyLocalStorageKey(key);
    kvDb.entries.delete(key).catch(err =>
        console.warn("[KvDB] delete failed:", key, err));
}

// ── Iterate keys with a prefix (for dynamic keys) ──
export function kvKeysWithPrefix(prefix: string): string[] {
    const result: string[] = [];
    for (const k of _cache.keys()) {
        if (k.startsWith(prefix)) result.push(k);
    }
    return result;
}

export function kvEntries(): Array<{ key: string; value: string }> {
    return Array.from(_cache.entries()).map(([key, value]) => ({ key, value }));
}

export function reportStorageFailure(error:unknown){if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("local-storage-failure",{detail:{message:"本地保存失败，请保持应用打开，重试保存或导出备份。"}}));console.warn("[Storage] write failed",error);}
/** Retain two KV checkpoints before version changes, never silently restore or clear live data. Media databases remain untouched. */
async function saveKvRecoveryCheckpoint(entries: Array<{ key: string; value: string }>) {
    if (!entries.length || typeof window === "undefined") return;
    const version = "float-1.0.1";
    const db = new Dexie("AiPhoneRecoveryDB");
    db.version(1).stores({ snapshots: "id,createdAt" });
    try {
        const table = db.table("snapshots");
        // Check existence and retention by key without copying entire archives into memory.
        if (await table.where(":id").equals(version).count()) return;
        await table.put({ id: version, createdAt: Date.now(), entries });
        const keys = await table.orderBy("createdAt").reverse().primaryKeys();
        for (const key of keys.slice(2)) await table.delete(key);
    } finally {
        db.close();
    }
}

// Publish a migration only after the whole transaction commits. A second tab
// must never replace an already migrated store with its stale copy.
export async function kvInitializeGroup(entries: { key: string; value: string }[]) {
    if (!_hydrated || _hydrateError) throw new Error("本地数据未就绪");
    for (const { key } of entries) assertKvKeyWritable(key);
    const rows = await kvDb.transaction("rw", kvDb.entries, async () => {
        const existing = await kvDb.entries.bulkGet(entries.map(row => row.key));
        if (existing.every(Boolean)) return existing;
        if (existing.some(Boolean)) throw new Error("迁移数据不完整");
        await kvDb.entries.bulkAdd(entries);
        return entries;
    });
    for (const row of rows) if (row) _cache.set(row.key, row.value);
}
