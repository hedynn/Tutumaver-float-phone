import { withChatWalletStorageMaintenance } from "../chat-wallet-retry-lock";
import type {
  ClearResult,
  DataSource,
  IndexedDbSource,
  IndexedDbSourceBackup,
  KvSource,
  KvSourceBackup,
  LocalStorageSource,
  LocalStorageSourceBackup,
  SourceBackup,
  StoreIndexBackup,
  StoreRecordBackup,
} from "./types";
import {
  deserializeStorageString,
  deserializeValue,
  estimateValueBytes,
  serializeStorageString,
  serializeValue,
  type MediaCollector,
  type MediaResolver,
} from "./serializers";
import { kvEntries, kvGet, kvClearMatching, kvSetAsync, kvReplaceMatching } from "../kv-db";
import { acceptImportedCheckPhoneRecord, reserveCheckPhoneImport, checkPhoneImportKey, invalidateCheckPhoneReplacementCaches, assertCheckPhoneReplacementReady, reserveCheckPhoneReplacement } from "../checkphone-storage";
import { isCheckPhoneRefreshing, isAnyCheckPhoneRefreshing } from "../checkphone-refresh-tracker";
import {
  CHECKPHONE_DB, CHECKPHONE_SNAPSHOTS, keepCheckPhoneControlOnMerge,
  hasLegacyCheckPhoneIds, mergeCheckPhoneSnapshot, prepareCheckPhoneOrigins, validateCheckPhoneSnapshot, withLegacyCheckPhoneIds,
} from "./checkphone-merge";

type SourceStats = {
  records: number;
  bytes: number;
  details?: Array<{ id: string; label: string; records: number; bytes: number }>;
};

const MEMORY_DB_NAME = "ai_phone_memory_db_v1";
const MEMORY_STORE_NAME = "memories";
const MEMORY_INDEX_SPECS: StoreIndexBackup[] = [
  { name: "by_character", keyPath: "characterId", unique: false, multiEntry: false },
  { name: "by_character_type", keyPath: ["characterId", "type"], unique: false, multiEntry: false },
  { name: "by_character_created", keyPath: ["characterId", "createdAt"], unique: false, multiEntry: false },
];

function hasIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function getMissingKnownStoreIndexes(dbName: string, store: IDBObjectStore): StoreIndexBackup[] {
  if (dbName !== MEMORY_DB_NAME || store.name !== MEMORY_STORE_NAME) return [];
  return MEMORY_INDEX_SPECS.filter((index) => !store.indexNames.contains(index.name));
}

function ensureKnownStoreIndexes(dbName: string, store: IDBObjectStore): void {
  for (const index of getMissingKnownStoreIndexes(dbName, store)) {
    store.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry });
  }
}

function matchesKey(key: string, source: { keys?: string[]; prefixes?: string[]; includeAll?: boolean; excludeKeys?: string[]; excludePrefixes?: string[] }): boolean {
  if (source.excludeKeys?.includes(key)) return false;
  if (source.excludePrefixes?.some((prefix) => key.startsWith(prefix))) return false;
  if (source.includeAll) return true;
  if (source.keys?.includes(key)) return true;
  return source.prefixes?.some((prefix) => key.startsWith(prefix)) ?? false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function keyPathValue(value: unknown, path: string): unknown {
  if (path === "") return value;
  return path.split(".").reduce<unknown>((item, component) => {
    if (component === "length" && (Array.isArray(item) || typeof item === "string")) return item.length;
    if (item instanceof Blob && (component === "size" || component === "type")) return item[component];
    if (typeof File !== "undefined" && item instanceof File && (component === "name" || component === "lastModified")) {
      return item[component];
    }
    return item && typeof item === "object" && Object.hasOwn(item, component)
      ? (item as Record<string, unknown>)[component] : undefined;
  }, value);
}

function checkedImportKey(store: Pick<IDBObjectStore,"keyPath"|"autoIncrement">, archiveKey: unknown, value: unknown): IDBValidKey | undefined {
  // Older serialized records used null for an omitted outer key too.
  const explicit = archiveKey !== undefined && archiveKey !== null;
  const keyPath = store.keyPath;
  // An inline store resolves its own destination when put(value) runs.
  // Look up that exact destination even when a legacy ZIP omits record.key.
  const actual = Array.isArray(keyPath) ? keyPath.map(path => keyPathValue(value, path))
    : keyPath === null ? (explicit ? archiveKey : undefined) : keyPathValue(value, keyPath);
  if (actual === undefined) {
    if (!explicit && store.autoIncrement) return undefined;
    throw new Error("存档记录缺少可匹配的主键，未导入该记录");
  }
  try {
    indexedDB.cmp(actual as IDBValidKey, actual as IDBValidKey);
  } catch {
    throw new Error("存档记录的主键无效，未导入该记录");
  }
  if (explicit && keyPath !== null) {
    let matches = false;
    try { matches = indexedDB.cmp(archiveKey as IDBValidKey, actual as IDBValidKey) === 0; } catch { /* Reject invalid explicit keys too. */ }
    if (!matches) throw new Error("存档记录主键与内容中的主键不一致，未导入该记录");
  }
  return actual as IDBValidKey;
}

function getArrayMergeKey(value: unknown): string | null {
  if (!isRecord(value)) return null;
  for (const field of ["id", "key", "characterId", "bookId"]) {
    const raw = value[field];
    if (typeof raw === "string" && raw.trim()) return `${field}:${raw}`;
    if (typeof raw === "number" && Number.isFinite(raw)) return `${field}:${raw}`;
  }
  return null;
}

function tryMergeJsonArrayByKey(existingRaw: string, incomingRaw: string, keepExisting = false): string | null {
  let existing: unknown;
  let incoming: unknown;
  try {
    existing = JSON.parse(existingRaw);
    incoming = JSON.parse(incomingRaw);
  } catch {
    return null;
  }

  if (!Array.isArray(existing) || !Array.isArray(incoming)) return null;
  if (incoming.length === 0) return null;

  const merged = [...existing];
  const indexByKey = new Map<string, number>();
  for (let index = 0; index < merged.length; index += 1) {
    const key = getArrayMergeKey(merged[index]);
    if (key) indexByKey.set(key, index);
  }

  let changed = false;
  for (const item of incoming) {
    const key = getArrayMergeKey(item);
    if (!key) return null;
    const existingIndex = indexByKey.get(key);
    if (existingIndex === undefined) {
      indexByKey.set(key, merged.length);
      merged.push(item);
      changed = true;
      continue;
    }
    if (keepExisting) continue;
    const before = JSON.stringify(merged[existingIndex]);
    const after = JSON.stringify(item);
    if (before !== after) {
      merged[existingIndex] = item;
      changed = true;
    }
  }

  return changed ? JSON.stringify(merged) : null;
}

function isEffectivelyEmptyJson(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (isRecord(value)) return Object.values(value).every(isEffectivelyEmptyJson);
  return false;
}

function tryReplaceEmptyJsonValue(existingRaw: string, incomingRaw: string): string | null {
  let existing: unknown;
  let incoming: unknown;
  try {
    existing = JSON.parse(existingRaw);
    incoming = JSON.parse(incomingRaw);
  } catch {
    return null;
  }
  if (!isEffectivelyEmptyJson(existing) || isEffectivelyEmptyJson(incoming)) return null;
  return incomingRaw;
}

// Delete a whole IndexedDB database (used to clean up orphaned legacy DBs).
// Resolves regardless of outcome; never throws.
export function deleteDatabase(dbName: string): Promise<void> {
  return new Promise((resolve) => {
    if (!hasIndexedDb()) return resolve();
    const request = indexedDB.deleteDatabase(dbName);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

async function openDb(
  dbName: string,
  version?: number,
  upgrade?: (db: IDBDatabase, tx: IDBTransaction | null) => void,
  opts: { blockedGraceMs?: number; deadlineMs?: number } = {},
): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return null;
  return new Promise((resolve) => {
    const request = version ? indexedDB.open(dbName, version) : indexedDB.open(dbName);
    let settled = false;
    let blockedTimer: ReturnType<typeof setTimeout> | undefined;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    const settle = (db: IDBDatabase | null) => {
      if (settled) {
        // 超时放弃之后连接才姗姗来迟：没人用了，关掉防泄漏。
        db?.close();
        return;
      }
      settled = true;
      if (blockedTimer) clearTimeout(blockedTimer);
      if (deadlineTimer) clearTimeout(deadlineTimer);
      resolve(db);
    };
    // 排在一个被 blocked 的升级请求后面的 open 不会收到任何事件，只会无限挂起，
    // 需要总体超时兜底（IDBOpenDBRequest 无法取消，迟到的连接由 settle 关闭）。
    if (opts.deadlineMs && opts.deadlineMs > 0) {
      deadlineTimer = setTimeout(() => settle(null), opts.deadlineMs);
    }
    request.onupgradeneeded = () => upgrade?.(request.result, request.transaction);
    request.onsuccess = () => settle(request.result);
    request.onerror = () => settle(null);
    // blocked ≠ 失败：持有旧连接的页面随时可能松手（Dexie 等库收到 versionchange
    // 会自动关闭），之后 success 照常触发。立刻放弃会让「应用自己开着库」这种
    // 最常见的场景整库导入失败（恢复内容不全），所以给一个宽限窗口，等不到再放弃。
    request.onblocked = () => {
      const grace = opts.blockedGraceMs ?? 0;
      if (grace <= 0) return settle(null);
      if (!blockedTimer) blockedTimer = setTimeout(() => settle(null), grace);
    };
  });
}

function runRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function formatImportError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (error && typeof error === "object") {
    const maybe = error as { name?: unknown; message?: unknown };
    const name = typeof maybe.name === "string" ? maybe.name : "Error";
    const message = typeof maybe.message === "string" ? maybe.message : "";
    return message ? `${name}: ${message}` : name;
  }
  return String(error);
}

const chatArchiveStores = new Set(["messages","sessions","contacts"]);
function isArchivableStore(dbName: string, storeName: string): boolean {
  return dbName !== "AiPhoneChatDB" || chatArchiveStores.has(storeName);
}
export function assertArchivableSource(payload: SourceBackup): void {
  if (payload.type === "indexeddb" && payload.stores.some(store => !isArchivableStore(payload.dbName,store.name))) {
    throw new Error("备份含内部聊天结算记录，未导入该数据源。");
  }
}

function getStoreNames(db: IDBDatabase, source: IndexedDbSource): string[] {
  const all = Array.from(db.objectStoreNames).filter(store => isArchivableStore(source.dbName,store));
  return source.stores?.filter((store) => all.includes(store)) ?? all;
}

function recordTimeMs(value: Record<string, unknown>): number | null {
  const raw = value.createdAt;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string") return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

type ImageRangeResult = { skip: boolean; value: unknown };

/**
 * Build a backup-only copy with old dynamic images removed.
 * Text, messages, posts and comments remain intact; the live IndexedDB record is never mutated.
 * Avatars and desktop/theme assets live in other sources and deliberately bypass this filter.
 */
function filterOldDynamicImages(
  dbName: string,
  storeName: string,
  value: unknown,
  imageCutoffMs?: number,
): ImageRangeResult {
  if (!imageCutoffMs || !isRecord(value)) return { skip: false, value };
  const createdAt = recordTimeMs(value);
  if (createdAt === null || createdAt >= imageCutoffMs) return { skip: false, value };

  if (dbName === "AiPhoneMediaCacheDB" && storeName === "entries") {
    return value.mediaCategory === "image"
      ? { skip: true, value }
      : { skip: false, value };
  }

  if (dbName === "AiPhoneMomentsDB" && storeName === "posts" && typeof value.photoUrl === "string") {
    const next = { ...value };
    delete next.photoUrl;
    return { skip: false, value: next };
  }

  if (dbName === "AiPhoneChatDB" && storeName === "messages") {
    const mediaType = value.mediaType;
    const mediaData = isRecord(value.mediaData) ? value.mediaData : null;
    const isImageMessage = mediaType === "image"
      || (mediaType === "media_file" && mediaData?.fileType === "image")
      || (typeof value.mediaUrl === "string" && value.mediaUrl.startsWith("data:image/"));
    const isImageShare = mediaType === "xiaohongshu_note_share"
      && typeof mediaData?.xiaohongshuImageAssetId === "string";
    if (!isImageMessage && !isImageShare) return { skip: false, value };

    const next = { ...value };
    const nextMediaData = mediaData ? { ...mediaData } : null;
    if (isImageMessage) {
      delete next.mediaUrl;
      if (nextMediaData) delete nextMediaData.imageGenerationMediaRef;
    }
    if (isImageShare && nextMediaData) delete nextMediaData.xiaohongshuImageAssetId;
    if (nextMediaData) next.mediaData = nextMediaData;
    return { skip: false, value: next };
  }

  return { skip: false, value };
}

async function exportIndexedDbSource(
  source: IndexedDbSource,
  collector?: MediaCollector,
  excludeMedia = false,
  imageCutoffMs?: number,
): Promise<IndexedDbSourceBackup> {
  const db = await openDb(source.dbName);
  if (!db) {
    // 打不开 ≠ 没数据：无版本 open 对不存在的库会新建空库并成功返回，
    // 走到这里说明是真报错（被浏览器清除中/损坏/被占用）。必须带出错误，
    // 否则会打出一个"看起来成功、实际缺整库"的备份（用户实报踩坑）。
    return { type: "indexeddb", dbName: source.dbName, stores: [], error: `无法打开数据库 ${source.dbName}（可能已被浏览器清除或损坏）` };
  }

  try {
    const storeNames = getStoreNames(db, source);
    const stores: IndexedDbSourceBackup["stores"] = [];

    for (const storeName of storeNames) {
      const transaction = db.transaction(storeName, "readonly");
      const store = transaction.objectStore(storeName);
      // Capture index definitions synchronously — store.index() throws once the
      // transaction has finished (it auto-commits after the cursor drains).
      const indexes = Array.from(store.indexNames).map((indexName) => {
        const index = store.index(indexName);
        return {
          name: index.name,
          keyPath: index.keyPath as string | string[],
          unique: index.unique,
          multiEntry: index.multiEntry,
        };
      });
      const records: StoreRecordBackup[] = [];
      const rawRecords: StoreRecordBackup[] = [];
      const request = store.openCursor();

      await new Promise<void>((resolve, reject) => {
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve();
            return;
          }
          rawRecords.push({ key: cursor.primaryKey, value: cursor.value });
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      });

      // 逐条序列化，并立刻松开原始记录的引用。游标必须先排空（IDB 事务里不能 await），
      // 但排空之后没理由让原始值和序列化结果两份同时活着——大库导出时这份多余的拷贝
      // 就是压垮移动端的最后一根稻草。原地置空，顺序不变，边走边还内存。
      for (let index = 0; index < rawRecords.length; index += 1) {
        const record = rawRecords[index];
        rawRecords[index] = undefined as unknown as StoreRecordBackup;
        const filtered = filterOldDynamicImages(source.dbName, storeName, record.value, imageCutoffMs);
        if (filtered.skip) continue;
        records.push({
          key: await serializeValue(record.key),
          value: await serializeValue(filtered.value, collector, { excludeMedia }),
        });
      }

      stores.push({
        name: store.name,
        keyPath: store.keyPath as string | string[] | null,
        autoIncrement: store.autoIncrement,
        indexes,
        records,
      });
    }

    return { type: "indexeddb", dbName: source.dbName, stores };
  } finally {
    db.close();
  }
}

type KvRecord = KvSourceBackup["records"][number];
export type KvReader = (source: KvSource) => Promise<KvRecord[]>;

// Each inspection/export owns its reader. Route the single cursor to all selected
// sources, including overlapping rules, and release each bucket after consumption.
export function createKvReader(modules: readonly { sources: readonly DataSource[] }[]): KvReader {
  const sources = modules.flatMap(module => module.sources).filter((s): s is KvSource => s.type === "kv");
  let pending: Promise<Map<KvSource, KvRecord[]>> | undefined;
  return async source => {
    const buckets = await (pending ??= readKvBuckets(sources));
    const records = buckets.get(source);
    if (!records) throw new Error("备份数据源未注册或已读取，请重试。");
    buckets.delete(source);
    return records;
  };
}

async function readKvBuckets(sources: KvSource[]): Promise<Map<KvSource, KvRecord[]>> {
  // 读不到真实存储时必须失败，绝不静默退回内存缓存：KV 水合失败时缓存可能是
  // 空的/不完整的，退回缓存会生成一份「导出成功」但缺数据的备份——用户换设备
  // 导入后才发现历史没了。宁可备份报错，也不产出表面正常的残缺 ZIP。
  const buckets = new Map(sources.map(source => [source, [] as KvRecord[]]));
  const cached = new Map(kvEntries().map(record => [record.key, record]));
  function route(record: KvRecord) {
    for (const [source, records] of buckets) {
      if (matchesKey(record.key, source)) records.push(record);
    }
  }
  const db = await openDb("AiPhoneKvDB");
  if (!db) {
    throw new Error("本机数据库（AiPhoneKvDB）打不开，为避免生成不完整的备份已中止。请重启浏览器后重试。");
  }
  try {
    // 库刚建、还没有 entries 表 = 这台设备确实没写过 KV 数据，不算读取失败
    if (Array.from(db.objectStoreNames).includes("entries")) {
      const transaction = db.transaction("entries", "readonly");
      const request = transaction.objectStore("entries").openCursor();
      await new Promise<void>((resolve, reject) => {
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve();
          const record = cursor.value as { key: string; value: string };
          // Prefer pending in-memory writes and avoid holding another copy of large values.
          if (!cached.has(record.key)) route(record);
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    }
  } catch (error) {
    throw new Error(`本机数据读取失败，为避免生成不完整的备份已中止（${error instanceof Error ? error.message : String(error)}）。请重试。`);
  } finally {
    db.close();
  }

  // 内存缓存仍然要并进来：kvSet 是先写缓存再异步落盘，缓存可能比 IndexedDB 新
  for (const record of cached.values()) route(record);
  for (const records of buckets.values()) records.sort((a, b) => a.key.localeCompare(b.key));
  return buckets;
}

async function readKvRecords(source: KvSource): Promise<KvRecord[]> {
  return (await readKvBuckets([source])).get(source)!;
}

async function exportKvSource(source: KvSource, collector?: MediaCollector, read: KvReader = readKvRecords): Promise<KvSourceBackup> {
  const records = await read(source);
  if (!collector) return { type: "kv", records };
  for (let index = 0; index < records.length; index += 1) {
    records[index] = { ...records[index], value: await serializeStorageString(records[index].value, collector) };
  }
  return { type: "kv", records };
}

async function exportLocalStorageSource(source: LocalStorageSource, collector?: MediaCollector): Promise<LocalStorageSourceBackup> {
  if (typeof window === "undefined") return { type: "localStorage", records: [] };
  const records: { key: string; value: string }[] = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key || !matchesKey(key, source)) continue;
    const value = window.localStorage.getItem(key);
    if (value !== null) records.push({ key, value: await serializeStorageString(value, collector) });
  }
  return { type: "localStorage", records };
}

export function exportSource(...args: Parameters<typeof exportSourceAfterWalletGuard>) {
  return withChatWalletStorageMaintenance(() => exportSourceAfterWalletGuard(...args));
}
async function exportSourceAfterWalletGuard(
  source: DataSource,
  collector?: MediaCollector,
  excludeMedia = false,
  imageCutoffMs?: number,
  readKv?: KvReader,
): Promise<SourceBackup> {
  if (source.type === "indexeddb") return exportIndexedDbSource(source, collector, excludeMedia, imageCutoffMs);
  if (source.type === "kv") return exportKvSource(source, collector, readKv);
  return exportLocalStorageSource(source, collector);
}

export async function inspectSource(source: DataSource, readKv?: KvReader): Promise<SourceStats> {
  if (source.type === "indexeddb") {
    const db = await openDb(source.dbName);
    if (!db) return { records: 0, bytes: 0, details: [] };

    try {
      const storeNames = getStoreNames(db, source);
      const details: SourceStats["details"] = [];
      let records = 0;
      let bytes = 0;

      for (const storeName of storeNames) {
        const transaction = db.transaction(storeName, "readonly");
        const store = transaction.objectStore(storeName);
        const request = store.openCursor();
        let storeRecords = 0;
        let storeBytes = 0;

        await new Promise<void>((resolve, reject) => {
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
              resolve();
              return;
            }
            storeRecords += 1;
            storeBytes += estimateValueBytes(cursor.primaryKey) + estimateValueBytes(cursor.value);
            cursor.continue();
          };
          request.onerror = () => reject(request.error);
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        });

        records += storeRecords;
        bytes += storeBytes;
        details?.push({
          id: `${source.dbName}/${storeName}`,
          label: `${source.label ?? source.dbName} / ${storeName}`,
          records: storeRecords,
          bytes: storeBytes,
        });
      }

      return { records, bytes, details };
    } finally {
      db.close();
    }
  }

  const payload = await exportSource(source, undefined, false, undefined, readKv) as KvSourceBackup | LocalStorageSourceBackup;
  let bytes = 0;
  for (const record of payload.records) {
    bytes += new Blob([record.key, record.value]).size;
  }
  return {
    records: payload.records.length,
    bytes,
    details: [{
      id: source.type === "kv" ? `kv/${source.label ?? "selected"}` : `localStorage/${source.label ?? "selected"}`,
      label: source.label ?? (source.type === "kv" ? "键值数据" : "localStorage"),
      records: payload.records.length,
      bytes,
    }],
  };
}

type StoreSpec = {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes?: StoreIndexBackup[];
};

// Recreate the indexes the backup declared (e.g. Dexie's bookId / compound indexes)
// on a store. Without them, indexed queries throw SchemaError after restoring into
// a browser where the owning app never created the schema itself.
function applySpecIndexes(store: IDBObjectStore, spec: StoreSpec): void {
  for (const idx of spec.indexes ?? []) {
    if (store.indexNames.contains(idx.name)) continue;
    try {
      store.createIndex(idx.name, idx.keyPath, { unique: idx.unique, multiEntry: idx.multiEntry });
    } catch {
      // An incompatible existing schema shouldn't abort the record restore.
    }
  }
}

// Create every needed object store for a DB in a SINGLE version bump. Bumping the
// version once per store (the old behaviour) pushed a freshly-restored DB far above
// the version the app opens it at (e.g. reading-db's 5 stores → v6 vs the app's v3),
// which then failed with "lower version than existing". One bump caps the gap at +1
// so the app's own open just upgrades over it.
async function ensureStores(dbName: string, specs: StoreSpec[]): Promise<IDBDatabase | null> {
  let db = await openDb(dbName);
  if (!db) return null;
  const existing = new Set(Array.from(db.objectStoreNames));
  const missing = specs.filter((s) => !existing.has(s.name));
  // Only repair the memory store when its indexes are actually missing.
  // Always bumping the DB version can be blocked by a live memory-page
  // connection, which makes restore skip the real memory records.
  let knownIndexRepairNeeded = false;
  if (dbName === MEMORY_DB_NAME && existing.has(MEMORY_STORE_NAME)) {
    try {
      const tx = db.transaction(MEMORY_STORE_NAME, "readonly");
      knownIndexRepairNeeded = getMissingKnownStoreIndexes(dbName, tx.objectStore(MEMORY_STORE_NAME)).length > 0;
    } catch {
      knownIndexRepairNeeded = true;
    }
  }

  // Existing stores that lack indexes the backup declares need an upgrade pass too
  // (repairs DBs left index-less by restores made before indexes were backed up).
  let indexRepairNeeded = false;
  const presentWithIndexes = specs.filter((s) => existing.has(s.name) && (s.indexes?.length ?? 0) > 0);
  if (presentWithIndexes.length > 0) {
    try {
      const tx = db.transaction(presentWithIndexes.map((s) => s.name), "readonly");
      indexRepairNeeded = presentWithIndexes.some((s) =>
        s.indexes!.some((idx) => !tx.objectStore(s.name).indexNames.contains(idx.name)));
    } catch {
      indexRepairNeeded = false;
    }
  }

  if (missing.length === 0 && !knownIndexRepairNeeded && !indexRepairNeeded) return db;

  const nextVersion = db.version + 1;
  db.close();
  db = await openDb(dbName, nextVersion, (upgradeDb, upgradeTx) => {
    for (const spec of specs) {
      let store: IDBObjectStore;
      if (!upgradeDb.objectStoreNames.contains(spec.name)) {
        store = spec.keyPath === null
          ? upgradeDb.createObjectStore(spec.name, { autoIncrement: spec.autoIncrement })
          : upgradeDb.createObjectStore(spec.name, { keyPath: spec.keyPath, autoIncrement: spec.autoIncrement });
      } else {
        if (!upgradeTx) continue;
        store = upgradeTx.objectStore(spec.name);
      }
      applySpecIndexes(store, spec);
      ensureKnownStoreIndexes(dbName, store);
    }
  }, { blockedGraceMs: 15_000 });
  // 升级被占用/失败时退回无版本打开：能写进已存在的 store 就写，缺失的 store
  // 由导入侧逐个上报。整库直接放弃（旧行为）= 用户看到「恢复完成」但整块数据没了。
  // 这个回退 open 会排在仍然 blocked 的升级请求后面，必须带总体超时。
  if (!db) db = await openDb(dbName, undefined, undefined, { deadlineMs: 3_000 });
  return db;
}

export function importSource(...args: Parameters<typeof importSourceAfterWalletGuard>) {
  return withChatWalletStorageMaintenance(() => importSourceAfterWalletGuard(...args));
}
async function importSourceAfterWalletGuard(
  payload: SourceBackup,
  overwrite = false,
  resolver?: MediaResolver,
  onProgress?: (done: number, total: number) => void,
): Promise<{ added: number; merged: number; skipped: number; overwritten: number; errors: string[] }> {
  const result = { added: 0, merged: 0, skipped: 0, overwritten: 0, errors: [] as string[] };
  const totalRecords = payload.type === "indexeddb"
    ? payload.stores.reduce((sum, store) => sum + store.records.length, 0)
    : payload.records.length;
  let doneRecords = 0;
  const tick = () => {
    doneRecords += 1;
    onProgress?.(doneRecords, totalRecords);
  };

  if (payload.type === "localStorage") {
    for (const record of payload.records) {
      // 单条失败（配额满、单条数据损坏）只损失这一条，剩下的照常导入。
      try {
        const exists = window.localStorage.getItem(record.key) !== null;
        if (exists && !overwrite) {
          result.skipped += 1;
          continue;
        }
        const value = await deserializeStorageString(record.value, resolver);
        window.localStorage.setItem(record.key, value);
        if (exists) result.overwritten += 1;
        else result.added += 1;
      } catch (error) {
        result.errors.push(`localStorage.${record.key}: ${formatImportError(error)}`);
      } finally {
        tick();
      }
    }
    return result;
  }

  if (payload.type === "kv") {
    for (const record of payload.records) {
      // 逐条兜底：以前整个循环包在一个 try 里，第一条出错后剩余记录全部
      // 静默丢弃——正是「恢复内容不全」的来源之一。
      try {
        const existing = kvGet(record.key);
        if (!overwrite && keepCheckPhoneControlOnMerge(record.key, existing)) {
          result.skipped += 1;
          continue;
        }
        const incoming = await deserializeStorageString(record.value, resolver);
        const exists = existing !== null;
        if (!exists) {
          await kvSetAsync(record.key, incoming);
          result.added += 1;
          continue;
        }
        if (overwrite) {
          await kvSetAsync(record.key, incoming);
          result.overwritten += 1;
          continue;
        }
        const checkPhoneHistory = record.key.startsWith("ai_phone_checkphone_events_");
        const merged = tryMergeJsonArrayByKey(existing, incoming, checkPhoneHistory)
          ?? (checkPhoneHistory ? null : tryReplaceEmptyJsonValue(existing, incoming));
        if (!merged) {
          result.skipped += 1;
          continue;
        }
        await kvSetAsync(record.key, merged);
        if (checkPhoneHistory) result.merged += 1;
        else result.overwritten += 1;
      } catch (error) {
        result.errors.push(`kv.${record.key}: ${formatImportError(error)}`);
      } finally {
        tick();
      }
    }
    return result;
  }

  if (payload.dbName === "AiPhoneKvDB") {
    result.errors.push("键值数据库必须通过键值存档格式导入，不能直接覆盖底层数据库。");
    return result;
  }

  try { assertArchivableSource(payload); }
  catch (error) { result.errors.push(formatImportError(error)); return result; }

  // Create every store the payload needs in ONE version bump, then write each.
  const db = await ensureStores(
    payload.dbName,
    payload.stores.map((s) => ({ name: s.name, keyPath: s.keyPath, autoIncrement: s.autoIncrement, indexes: s.indexes })),
  );
  if (!db) {
    result.errors.push(`无法打开 ${payload.dbName}`);
    return result;
  }
  try {
    for (const storePayload of payload.stores) {
      if (!db.objectStoreNames.contains(storePayload.name)) {
        // 升级被其它连接挡住又等不到 → 该 store 建不出来。一次性上报清楚，
        // 而不是对每条记录抛一个 NotFoundError。
        result.errors.push(`${payload.dbName}.${storePayload.name}: 数据库被其它页面占用，无法创建该对象仓库，已跳过 ${storePayload.records.length} 条（请关闭其它标签页后重试）`);
        doneRecords += storePayload.records.length;
        onProgress?.(doneRecords, totalRecords);
        continue;
      }
      for (let recordIndex = 0; recordIndex < storePayload.records.length; recordIndex += 1) {
        let done: Promise<void> | null = null;
        let releasePhoneImport: (() => void) | undefined;
        let yieldedToPhoneEdit = false;
        try {
          const record = storePayload.records[recordIndex];
          const archiveKey = await deserializeValue(record.key);
          let value = await deserializeValue(record.value, resolver);
          const checkPhoneSnapshot = payload.dbName === CHECKPHONE_DB && storePayload.name === CHECKPHONE_SNAPSHOTS;
          let archiveOrigins: Awaited<ReturnType<typeof prepareCheckPhoneOrigins>> | undefined;
          if (checkPhoneSnapshot) {
            validateCheckPhoneSnapshot(archiveKey == null && isRecord(value) ? value.id : archiveKey, value);
            // Derive deterministic collision aliases outside the transaction.
            // No permanent "already imported" marker: a missing row can be
            // imported from this exact archive again.
            if (!overwrite || hasLegacyCheckPhoneIds(value)) archiveOrigins = await prepareCheckPhoneOrigins(value);
          }
          const transaction = db.transaction(storePayload.name, "readwrite");
          let publishPhoneCommit = false;
          if (payload.dbName === CHECKPHONE_DB) transaction.addEventListener("complete", () => {
            if (!publishPhoneCommit) return;
            try { acceptImportedCheckPhoneRecord(storePayload.name, value); }
            finally {
              releasePhoneImport?.();
              releasePhoneImport = undefined;
            }
          }, { once: true });
          done = transactionDone(transaction);
          const store = transaction.objectStore(storePayload.name);
          const key = checkedImportKey(store, archiveKey, value);
          if (checkPhoneSnapshot) validateCheckPhoneSnapshot(key, value);
          if (payload.dbName === CHECKPHONE_DB && storePayload.name === "manifests"
            && (!isRecord(value) || key !== value.characterId || typeof key !== "string" || !key)) {
            throw new Error("查手机桌面与角色 ID 不一致，未导入该记录");
          }
          const existing = key !== undefined ? await runRequest(store.get(key)) : undefined;
          let mergedSnapshot = false;
          if (existing !== undefined && !overwrite) {
            const merged = checkPhoneSnapshot ? mergeCheckPhoneSnapshot(key, existing, value, archiveOrigins) : undefined;
            if (!merged) {
              await done;
              result.skipped += 1;
              continue;
            }
            value = merged;
            mergedSnapshot = true;
          }
          if (checkPhoneSnapshot) {
            if (!mergedSnapshot) {
              validateCheckPhoneSnapshot(key, value);
              value = withLegacyCheckPhoneIds(value, archiveOrigins);
            }
          }
          if (payload.dbName === CHECKPHONE_DB && (storePayload.name === CHECKPHONE_SNAPSHOTS || storePayload.name === "manifests")) {
            if (typeof key === "string" && isCheckPhoneRefreshing(checkPhoneImportKey(storePayload.name,key))) {
              throw new Error("这项查手机内容正在生成，请等生成结束后再导入。");
            }
            releasePhoneImport = reserveCheckPhoneImport(storePayload.name, key, () => {
              transaction.abort();
              yieldedToPhoneEdit = true;
            });
          }
          const request = store.keyPath === null && key !== undefined ? store.put(value, key) : store.put(value);
          publishPhoneCommit = true;
          await runRequest(request);
          await done;
          if (mergedSnapshot) result.merged += 1;
          else if (existing !== undefined) result.overwritten += 1;
          else result.added += 1;
        } catch (error) {
          await done?.catch(() => undefined);
          const detail = yieldedToPhoneEdit
            ? "本机查手机内容正在修改，保留本机修改；请保存后再导入"
            : formatImportError(error);
          result.errors.push(`${payload.dbName}.${storePayload.name}#${recordIndex + 1}: ${detail}`);
        } finally {
          releasePhoneImport?.();
          tick();
        }
      }
    }
  } finally {
    db.close();
  }

  return result;
}

export function clearSource(...args: Parameters<typeof clearSourceAfterWalletGuard>) {
  return withChatWalletStorageMaintenance(() => clearSourceAfterWalletGuard(...args));
}
async function clearSourceAfterWalletGuard(source: DataSource): Promise<ClearResult> {
  const result: ClearResult = { removed: 0, errors: [] };

  if (source.type === "localStorage") {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key && matchesKey(key, source)) keys.push(key);
    }
    for (const key of keys) {
      window.localStorage.removeItem(key);
      result.removed += 1;
    }
    return result;
  }

  if (source.type === "kv") {
    try {
      result.removed = await kvClearMatching(key => matchesKey(key, source));
    } catch (error) {
      result.errors.push(String(error));
    }
    return result;
  }

  if (source.dbName === "AiPhoneKvDB") {
    result.errors.push("键值数据库必须通过键值数据源清除。");
    return result;
  }
  const db = await openDb(source.dbName);
  if (!db) return result;
  try {
    const storeNames = getStoreNames(db, source);
    for (const storeName of storeNames) {
      const transaction = db.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const count = await runRequest(store.count());
      store.clear();
      result.removed += count;
      await transactionDone(transaction);
    }
  } catch (error) {
    result.errors.push(String(error));
  } finally {
    db.close();
  }
  return result;
}

// Exact replacement is reserved for trusted, standalone app registrations.
type ExactStore = { spec: StoreSpec; rows: Array<{key:IDBValidKey;value:unknown}> };
type ExactSource =
  | { kind:"idb"; source:IndexedDbSource; stores:ExactStore[] }
  | { kind:"kv"|"localStorage"; source:KvSource|LocalStorageSource; rows:Array<{key:string;value:string}> };
type Undo = () => Promise<void>;
function matchExactSource(source: DataSource, archive: SourceBackup): boolean {
  if (source.type !== archive.type) return false;
  if (source.type === "indexeddb" && archive.type === "indexeddb") {
    return source.dbName === archive.dbName && archive.dbName !== "AiPhoneKvDB"
      && archive.stores.every(store => isArchivableStore(archive.dbName,store.name) && (!source.stores || source.stores.includes(store.name)));
  }
  if (source.type !== "indexeddb" && archive.type !== "indexeddb") {
    return archive.records.every(row => matchesKey(row.key,source));
  }
  return false;
}
export function matchAppSourceScope(sources: DataSource[], payloads: SourceBackup[]) {
  if (sources.length !== payloads.length) throw new Error("应用备份的数据源缺失或重复，未导入任何数据");
  const used = new Set<number>();
  return sources.map(source => {
    const matches = payloads.map((payload,index) => ({payload,index})).filter(({payload,index}) => !used.has(index) && matchExactSource(source,payload));
    if (matches.length !== 1) throw new Error("应用备份的数据源范围不明确，未覆盖任何数据");
    const {payload,index} = matches[0]; used.add(index);
    return {source,payload};
  });
}
async function prepareExactSources(sources: DataSource[], payloads: SourceBackup[], resolver: MediaResolver): Promise<ExactSource[]> {
  const prepared: ExactSource[] = [];
  for (const {source,payload} of matchAppSourceScope(sources,payloads)) {
    if (payload.type === "indexeddb" && source.type === "indexeddb") {
      if (payload.error) throw new Error(payload.error);
      if (new Set(payload.stores.map(s=>s.name)).size !== payload.stores.length) throw new Error("备份包含重复对象仓库");
      const stores: ExactStore[] = [];
      for (const store of payload.stores) {
        if (!store.name || typeof store.autoIncrement !== "boolean" ||
          !(store.keyPath === null || typeof store.keyPath === "string" || (Array.isArray(store.keyPath) && store.keyPath.every(x=>typeof x==="string")))) throw new Error("备份对象仓库结构无效");
        const rows: ExactStore["rows"] = [];
        for (const row of store.records) {
          if (!isRecord(row) || !Object.hasOwn(row,"value")) throw new Error("备份记录结构无效");
          let value = await deserializeValue(row.value, resolver);
          const key = checkedImportKey(store, await deserializeValue(row.key), value);
          if (key === undefined) throw new Error("完整覆盖要求每条记录有稳定主键");
          if (source.dbName === CHECKPHONE_DB && store.name === CHECKPHONE_SNAPSHOTS) {
            validateCheckPhoneSnapshot(key,value);
            if (hasLegacyCheckPhoneIds(value)) value = withLegacyCheckPhoneIds(value, await prepareCheckPhoneOrigins(value));
          }
          if (source.dbName === CHECKPHONE_DB && store.name === "manifests" && (!isRecord(value) || key !== value.characterId || typeof key !== "string" || !key)) throw new Error("查手机桌面归属不一致");
          rows.push({key,value});
        }
        const keys = rows.map(row=>row.key).sort((a,b)=>indexedDB.cmp(a,b));
        if(keys.some((key,i)=>i>0&&indexedDB.cmp(key,keys[i-1])===0)) throw new Error("备份记录主键重复");
        stores.push({spec:{name:store.name,keyPath:store.keyPath,autoIncrement:store.autoIncrement,indexes:store.indexes},rows});
      }
      prepared.push({kind:"idb",source,stores});
    } else if (source.type !== "indexeddb" && payload.type !== "indexeddb") {
      if (new Set(payload.records.map(row=>row.key)).size !== payload.records.length) throw new Error("备份键值记录重复");
      const rows = [];
      for(const row of payload.records) rows.push({key:row.key,value:await deserializeStorageString(row.value,resolver)});
      prepared.push({kind:source.type,source,rows});
    } else throw new Error("应用备份来源不符");
  }
  return prepared;
}
function localRows(matches:(key:string)=>boolean) {
  const values: Array<{key:string;value:string}> = [];
  for(let i=0;i<window.localStorage.length;i++){
    const key=window.localStorage.key(i);
    if(key!==null && matches(key)){
      const value=window.localStorage.getItem(key);
      if(value!==null) values.push({key,value});
    }
  }
  return values;
}
function replaceLocalRows(matches:(key:string)=>boolean, rows:Array<{key:string;value:string}>, expected?:Array<{key:string;value:string}>) {
  const previous = localRows(matches);
  if(expected && !equalKeyRows(previous,expected)) throw new Error("本机设置在覆盖后发生修改，保留较新的内容");
  const apply = (contents:Array<{key:string;value:string}>) => {
    for(const row of localRows(matches)) window.localStorage.removeItem(row.key);
    for(const row of contents) window.localStorage.setItem(row.key,row.value);
  };
  try { apply(rows); } catch(error) {
    try { apply(previous); } catch(restoreError) { throw new Error("应用本地设置回滚未成功："+formatImportError(error)+"；"+formatImportError(restoreError)); }
    throw error;
  }
  return previous;
}

function equalKeyRows(a:Array<{key:string;value:string}>,b:Array<{key:string;value:string}>) {
  if(a.length!==b.length)return false;
  const map=new Map(a.map(r=>[r.key,r.value]));
  return b.every(row=>map.get(row.key)===row.value);
}
function equalNative(a:unknown,b:unknown):boolean {
  if(Object.is(a,b))return true;
  if(a instanceof Date && b instanceof Date)return a.getTime()===b.getTime();
  if(a instanceof ArrayBuffer && b instanceof ArrayBuffer)return new Uint8Array(a).every((x,i)=>x===new Uint8Array(b)[i])&&a.byteLength===b.byteLength;
  if(ArrayBuffer.isView(a)&&ArrayBuffer.isView(b))return a.constructor===b.constructor&&equalNative(a.buffer.slice(a.byteOffset,a.byteOffset+a.byteLength),b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((x,i)=>equalNative(x,b[i]));
  if(isRecord(a)&&isRecord(b)&&Object.getPrototypeOf(a)===Object.prototype&&Object.getPrototypeOf(b)===Object.prototype){
    const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equalNative(a[k],b[k]));
  }
  // Blob/File or any unsupported native value: cannot prove equality inside
  // the transaction. Stop recovery instead of overwriting a possible edit.
  return false;
}
function equalExactRows(a:ExactStore["rows"],b:ExactStore["rows"]){
  if(a.length!==b.length)return false;
  const ordered=[...b].sort((x,y)=>indexedDB.cmp(x.key,y.key));
  return a.every((row,i)=>indexedDB.cmp(row.key,ordered[i].key)===0&&equalNative(row.value,ordered[i].value));
}

/** The clear and new records for a dedicated DB commit together, including
 * unique-index validation. A failed write aborts the entire database scope. */
async function replaceExactDb(db:IDBDatabase, source:IndexedDbSource, incoming:ExactStore[], checkPhone=true, expected?:ExactStore[]):Promise<ExactStore[]> {
  const names=getStoreNames(db,source);
  const cp=db.name===CHECKPHONE_DB;
  if(cp&&checkPhone){assertCheckPhoneReplacementReady();if(isAnyCheckPhoneRefreshing()) throw new Error("查手机正在生成，请稍后覆盖导入");}
  if(!names.length) { if(cp) invalidateCheckPhoneReplacementCaches(); return []; }
  const transaction=db.transaction(names,"readwrite");
  const done=transactionDone(transaction);
  const release:Array<()=>void>=[];
  const previous:ExactStore[]=[];
  try {
    if(cp&&checkPhone) release.push(reserveCheckPhoneReplacement(()=>transaction.abort()));
    for(const name of names){
      const store=transaction.objectStore(name);
      const rows:ExactStore["rows"]=[];
      await new Promise<void>((resolve,reject)=>{
        const cursor=store.openCursor();
        cursor.onsuccess=()=>{
          const entry=cursor.result;
          if(!entry){resolve();return;}
          rows.push({key:entry.primaryKey,value:entry.value});entry.continue();
        };
        cursor.onerror=()=>reject(cursor.error);
      });
      if(expected&&!equalExactRows(rows,expected.find(s=>s.spec.name===name)?.rows??[])) throw new Error("本机应用在覆盖后发生修改或无法安全确认原值，保留当前内容");
      previous.push({spec:{name,keyPath:store.keyPath as string|string[]|null,autoIncrement:store.autoIncrement},rows});
      const next=incoming.find(s=>s.spec.name===name);
      if(next && (JSON.stringify(store.keyPath)!==JSON.stringify(next.spec.keyPath) || store.autoIncrement!==next.spec.autoIncrement)) throw new Error("备份对象仓库与当前应用结构不一致");
      for(const row of next?.rows??[]) checkedImportKey(store,row.key,row.value);
      await runRequest(store.clear());
      for(const row of next?.rows??[]) await runRequest(store.keyPath===null?store.put(row.value,row.key):store.put(row.value));
    }
    await done;
    if(cp){
      invalidateCheckPhoneReplacementCaches();
      for(const store of incoming)for(const row of store.rows) acceptImportedCheckPhoneRecord(store.spec.name,row.value);
    }
    return previous;
  } catch(error){
    try{transaction.abort();}catch{}
    await done.catch(()=>undefined);
    throw error;
  }finally{for(const fn of release)fn();}
}
export function replaceAppSources(...args: Parameters<typeof replaceAppSourcesAfterWalletGuard>) {
  return withChatWalletStorageMaintenance(() => replaceAppSourcesAfterWalletGuard(...args));
}
async function replaceAppSourcesAfterWalletGuard(sources:DataSource[], payloads:SourceBackup[], resolver:MediaResolver) {
  const result={added:0,merged:0,skipped:0,overwritten:0,errors:[] as string[]};
  const prepared=await prepareExactSources(sources,payloads,resolver);
  const undos:Undo[]=[];
  const opened:IDBDatabase[]=[];
  try {
    const databases=new Map<ExactSource,IDBDatabase>();
    for(const entry of prepared)if(entry.kind==="idb"){
      if(entry.source.dbName===CHECKPHONE_DB){
        assertCheckPhoneReplacementReady();
        if(isAnyCheckPhoneRefreshing()) throw new Error("查手机正在生成，请稍后覆盖导入");
      }
      const db=await ensureStores(entry.source.dbName,entry.stores.map(s=>s.spec));
      if(!db) throw new Error("无法打开应用数据库");
      opened.push(db); databases.set(entry,db);
      for(const store of entry.stores){
        if(!db.objectStoreNames.contains(store.spec.name)) throw new Error("应用对象仓库无法创建");
        const live=db.transaction(store.spec.name,"readonly").objectStore(store.spec.name);
        if(JSON.stringify(live.keyPath)!==JSON.stringify(store.spec.keyPath)||live.autoIncrement!==store.spec.autoIncrement) throw new Error("备份对象仓库结构不一致");
      }
    }
    const order=[...prepared.filter(entry=>entry.kind!=="idb"),...prepared.filter(entry=>entry.kind==="idb")];
    for(const entry of order){
      if(entry.kind==="idb"){
        const db=databases.get(entry)!;
        const previous=await replaceExactDb(db,entry.source,entry.stores);
        undos.push(async()=>{await replaceExactDb(db,entry.source,previous,true,entry.stores);});
        for(const store of entry.stores){
          const old=previous.find(s=>s.spec.name===store.spec.name)?.rows??[];
          const oldKeys=old.map(r=>r.key).sort((a,b)=>indexedDB.cmp(a,b));
          for(const row of store.rows){
            let lo=0,hi=oldKeys.length;
            while(lo<hi){const mid=(lo+hi)>>>1;if(indexedDB.cmp(oldKeys[mid],row.key)<0)lo=mid+1;else hi=mid;}
            if(lo<oldKeys.length&&indexedDB.cmp(oldKeys[lo],row.key)===0)result.overwritten++;else result.added++;
          }
        }
      }else{
        const matches=(key:string)=>matchesKey(key,entry.source);
        let previous:Array<{key:string;value:string}>;
        if(entry.kind==="kv"){
          previous=await kvReplaceMatching(matches,entry.rows);
          undos.push(async()=>{await kvReplaceMatching(matches,previous,entry.rows);});
        }else{
          previous=replaceLocalRows(matches,entry.rows);
          undos.push(async()=>{replaceLocalRows(matches,previous,entry.rows);});
        }
        const keys=new Set(previous.map(r=>r.key));
        for(const row of entry.rows)keys.has(row.key)?result.overwritten++:result.added++;
      }
    }
    return result;
  }catch(error){
    const recoveryErrors=[];
    for(const undo of undos.reverse())try{await undo();}catch(err){recoveryErrors.push(formatImportError(err));}
    if(recoveryErrors.length) throw new Error("应用覆盖失败，部分数据回滚未成功："+formatImportError(error)+"；"+recoveryErrors.join("；"));
    if (formatImportError(error).includes("回滚未成功")) throw new Error(formatImportError(error));
    throw new Error("应用覆盖失败，原数据已保留："+formatImportError(error));
  }finally{for(const db of opened)db.close();}
}
