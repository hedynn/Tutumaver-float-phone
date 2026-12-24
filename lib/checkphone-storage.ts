import {browserShareMemory} from './browser-video-share';
import {reconciliationMemory} from './phone-reconcile';
import {reverseMemory} from "./reverse-phone-state";
import {secretInspectionProjectionEntries} from "./secret-phone-inspection";
import {phonePlayMemory,visitMemory} from "./checkphone-play";
import { deletePhoneItems, mergePhoneHistory, type HistoryTarget } from "./checkphone-history";
import { loadCheckPhoneSettings } from "./checkphone-settings";
import Dexie from "dexie";
import { CHECKPHONE_APP_SPECS, type CheckPhoneAppId, type CheckPhoneManifest, type CheckPhoneSnapshot } from "./checkphone-config";
import { kvGet, kvRemove, kvSet, registerDynamicPrefix } from "./kv-db";

type CheckPhoneManifestRow = CheckPhoneManifest;
type CheckPhoneSnapshotRow = CheckPhoneSnapshot;
export type CheckPhoneProjectionEntry = {
  id: string;
  appId: CheckPhoneAppId;
  timestamp: string;
  content: string;
};

const CHECKPHONE_EVENT_PREFIX = "ai_phone_checkphone_events_";
const CHECKPHONE_UNREAD_PREFIX = "ai_phone_checkphone_unread_";
const MAX_CHECKPHONE_EVENTS_PER_CHARACTER = 120;

registerDynamicPrefix(CHECKPHONE_EVENT_PREFIX);
registerDynamicPrefix(CHECKPHONE_UNREAD_PREFIX);

class CheckPhoneDatabase extends Dexie {
  manifests!: Dexie.Table<CheckPhoneManifestRow, string>;
  snapshots!: Dexie.Table<CheckPhoneSnapshotRow, string>;

  constructor() {
    super("AiPhoneCheckPhoneDB");
    this.version(1).stores({
      manifests: "characterId, updatedAt",
    });
    this.version(2).stores({
      manifests: "characterId, updatedAt",
      snapshots: "id, characterId, appId, updatedAt, [characterId+appId]",
    });
  }
}

const db = new CheckPhoneDatabase();
const manifestCache = new Map<string, CheckPhoneManifest>();
const snapshotCache = new Map<string, CheckPhoneSnapshot>();
let hydrated = false;

function projectionStorageKey(characterId: string): string {
  return `${CHECKPHONE_EVENT_PREFIX}${characterId}`;
}

function unreadStorageKey(characterId: string): string {
  return `${CHECKPHONE_UNREAD_PREFIX}${characterId}`;
}

export function loadCheckPhoneUnreadAppIds(characterId: string): CheckPhoneAppId[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = kvGet(unreadStorageKey(characterId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((appId): appId is CheckPhoneAppId =>
      typeof appId === "string" && appId in CHECKPHONE_APP_SPECS
    ))];
  } catch {
    return [];
  }
}

export function saveCheckPhoneUnreadAppIds(characterId: string, appIds: CheckPhoneAppId[]): void {
  if (typeof window === "undefined") return;
  const normalized = [...new Set(appIds.filter((appId) => appId in CHECKPHONE_APP_SPECS))];
  if (normalized.length === 0) {
    kvRemove(unreadStorageKey(characterId));
    return;
  }
  kvSet(unreadStorageKey(characterId), JSON.stringify(normalized));
}

function cleanEventText(value: unknown, maxLength: number): string {
  const text = String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function loadProjectionEventsByKey(key: string): CheckPhoneProjectionEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = kvGet(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is CheckPhoneProjectionEntry =>
        entry
        && typeof entry.id === "string"
        && typeof entry.appId === "string"
        && entry.appId in CHECKPHONE_APP_SPECS
        && typeof entry.timestamp === "string"
        && typeof entry.content === "string"
      )
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  } catch {
    return [];
  }
}

function saveProjectionEventsByKey(key: string, entries: CheckPhoneProjectionEntry[]): void {
  if (typeof window === "undefined") return;
  const compacted = [...entries]
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .slice(-MAX_CHECKPHONE_EVENTS_PER_CHARACTER);
  kvSet(key, JSON.stringify(compacted));
}

export async function hydrateCheckPhoneStorage(): Promise<void> {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const [rows, snapshots] = await Promise.all([
      db.manifests.toArray(),
      db.snapshots.toArray(),
    ]);
    for (const row of rows) {
      if (!manifestCache.has(row.characterId)) manifestCache.set(row.characterId, row);
    }
    for (const row of snapshots) {
      if (!snapshotCache.has(row.id)) snapshotCache.set(row.id, row);
    }
  } catch (error) {
    console.warn("[CheckPhoneStorage] hydrate error:", error);
  }
}

export function readPhoneManifestCache(characterId: string): CheckPhoneManifest | null {
  return manifestCache.get(characterId) ?? null;
}

export async function loadPhoneManifest(characterId: string): Promise<CheckPhoneManifest | null> {
  const cached = manifestCache.get(characterId);
  if (cached) return cached;
  try {
    const row = await db.manifests.get(characterId);
    if (row && !manifestCache.has(characterId)) manifestCache.set(characterId, row);
    return readPhoneManifestCache(characterId);
  } catch (error) {
    console.warn("[CheckPhoneStorage] load manifest error:", error);
  }
  return null;
}

export async function savePhoneManifest(manifest: CheckPhoneManifest): Promise<void> {
  manifestCache.set(manifest.characterId, manifest);
  try {
    await db.manifests.put(manifest);
  } catch (error) {
    console.warn("[CheckPhoneStorage] save manifest error:", error);
  }
}

export async function clearPhoneManifest(characterId: string): Promise<void> {
  manifestCache.delete(characterId);
  try {
    await db.manifests.delete(characterId);
  } catch (error) {
    console.warn("[CheckPhoneStorage] clear manifest error:", error);
  }
}

function snapshotKey(characterId: string, appId: CheckPhoneAppId): string {
  return `${characterId}:${appId}`;
}

export function readPhoneSnapshotCache<AppPayload = unknown>(
  characterId: string,
  appId: CheckPhoneAppId,
): CheckPhoneSnapshot<AppPayload> | null {
  return (snapshotCache.get(snapshotKey(characterId, appId)) as CheckPhoneSnapshot<AppPayload> | undefined) ?? null;
}

export async function loadPhoneSnapshot<AppPayload = unknown>(
  characterId: string,
  appId: CheckPhoneAppId,
): Promise<CheckPhoneSnapshot<AppPayload> | null> {
  const key = snapshotKey(characterId, appId);
  const cached = snapshotCache.get(key);
  if (cached) return cached as CheckPhoneSnapshot<AppPayload>;
  try {
    const row = await db.snapshots.get(key);
    // Another read or a completed refresh may have populated the cache while
    // IndexedDB was pending. Keep that canonical version for pending batches.
    if (row && !snapshotCache.has(key)) snapshotCache.set(key, row);
    return readPhoneSnapshotCache<AppPayload>(characterId, appId);
  } catch (error) {
    console.warn("[CheckPhoneStorage] load snapshot error:", error);
  }
  return null;
}

const failedSnapshots = new Map<string, { snapshot: CheckPhoneSnapshot; batch: boolean }>();

// Restore must not replace a snapshot whose only current copy is an unsaved
// generation. Check before the import transaction writes; accept only on commit.
const activeSnapshotWrites = new Map<string, number>();
const importingSnapshots = new Map<string, () => void>();
export function assertCheckPhoneImportReady(storeName: string, key: unknown): void {
  if (storeName === "snapshots" && typeof key === "string"
      && (failedSnapshots.has(key) || activeSnapshotWrites.has(key) || importingSnapshots.has(key))) {
    throw new Error("此查手机快照正在保存或上次保存失败。请先保存当前内容，再重新导入。");
  }
}

export function reserveCheckPhoneImport(storeName: string, key: unknown, abort: () => void): () => void {
  assertCheckPhoneImportReady(storeName, key);
  if (storeName !== "snapshots" || typeof key !== "string") return () => {};
  importingSnapshots.set(key, abort);
  return () => { if (importingSnapshots.get(key) === abort) importingSnapshots.delete(key); };
}

// Local work wins: cancel the conflicting import transaction instead of
// dropping a generated result that an open or unmounted page still owns.
export function yieldCheckPhoneImportToLocal(key: string): void {
  const abort = importingSnapshots.get(key);
  if (!abort) return;
  try { abort(); } catch (error) {
    if ((error as { name?: string })?.name !== "InvalidStateError") throw error;
    // Already committed: the new local transaction is ordered after it.
  }
}

export function acceptImportedCheckPhoneRecord(storeName: string, value: unknown): void {
  if (!value || typeof value !== "object") return;
  if (storeName === "snapshots") {
    const row = value as CheckPhoneSnapshot;
    if (typeof row.characterId !== "string" || !(row.appId in CHECKPHONE_APP_SPECS)
        || row.id !== snapshotKey(row.characterId, row.appId)) return;
    // A newer in-flight generation owns its cache and its eventual retry.
    if (activeSnapshotWrites.has(row.id) || failedSnapshots.has(row.id)) return;
    snapshotCache.set(row.id, row);
  } else if (storeName === "manifests") {
    const row = value as CheckPhoneManifest;
    if (typeof row.characterId === "string") manifestCache.set(row.characterId, row);
  }
}

export async function savePhoneSnapshot<AppPayload = unknown>(
  snapshot: CheckPhoneSnapshot<AppPayload>,
  batch = false,
): Promise<boolean> {
  const previous = snapshotCache.get(snapshot.id);
  // All refresh pages render this same draft immediately after saving.
  if (previous && loadCheckPhoneSettings().accumulate) {
    snapshot.payload = mergePhoneHistory(previous.payload, snapshot.payload);
  }
  return persistSnapshot(snapshot, batch);
}

export function savePhoneHistoricalSimulation(snapshot: CheckPhoneSnapshot, expected: CheckPhoneSnapshot | null) {
  if (readPhoneSnapshotCache(snapshot.characterId,snapshot.appId) !== expected) return Promise.resolve(false);
  // Already appended, irrespective of the normal accumulation switch. Never
  // queue a failed historical request for automatic retry.
  return persistSnapshot(snapshot,true,true);
}

export async function deleteGeneratedItems<T>(snapshot: CheckPhoneSnapshot<T>, targets: readonly HistoryTarget[]) {
  if (snapshotCache.get(snapshot.id) !== snapshot || activeSnapshotWrites.has(snapshot.id)) return null;
  const payload = deletePhoneItems(snapshot.appId, snapshot.payload, targets);
  if (payload === snapshot.payload) return null;
  const next = { ...snapshot, payload, summary: undefined, updatedAt: new Date().toISOString() };
  // One snapshot write: never commit only part of a confirmed selection.
  return await persistSnapshot(next, false, true) ? next : null;
}
export async function deleteGeneratedItem<T>(snapshot: CheckPhoneSnapshot<T>, target: HistoryTarget) {
  return deleteGeneratedItems(snapshot,[target]);
}

async function persistSnapshot(snapshot: CheckPhoneSnapshot, batch: boolean, editing = false) {
  yieldCheckPhoneImportToLocal(snapshot.id);
  const previous = snapshotCache.get(snapshot.id);
  const pending = failedSnapshots.get(snapshot.id);
  failedSnapshots.delete(snapshot.id);
  snapshotCache.set(snapshot.id, snapshot);
  activeSnapshotWrites.set(snapshot.id, (activeSnapshotWrites.get(snapshot.id) ?? 0) + 1);
  try {
    await db.snapshots.put(snapshot);
    return snapshotCache.get(snapshot.id) === snapshot;
  } catch (error) {
    if (snapshotCache.get(snapshot.id) === snapshot) {
      failedSnapshots.set(snapshot.id, { snapshot, batch });
      if (batch || editing) {
        if (editing) {
          if (pending) failedSnapshots.set(snapshot.id, pending);
          else failedSnapshots.delete(snapshot.id);
        }
        if (previous) snapshotCache.set(snapshot.id, previous);
        else snapshotCache.delete(snapshot.id);
      } else if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("local-storage-failure"));
      }
    }
    console.warn("[CheckPhoneStorage] save snapshot error:", error);
    return false;
  } finally {
    const remaining = (activeSnapshotWrites.get(snapshot.id) ?? 1) - 1;
    if (remaining) activeSnapshotWrites.set(snapshot.id, remaining);
    else activeSnapshotWrites.delete(snapshot.id);
  }
}

// Retry the generated data only. A later refresh or clear cancels the old retry.
export async function flushPhoneSnapshots(): Promise<void> {
  for (const [key, pending] of [...failedSnapshots]) {
    if (failedSnapshots.get(key) !== pending) continue;
    const { snapshot, batch } = pending;
    if (!await persistSnapshot(snapshot, batch)) throw new Error("查手机内容保存失败，请稍后重试");
    if (batch) {
      const { characterId, appId } = snapshot;
      saveCheckPhoneUnreadAppIds(characterId, [...loadCheckPhoneUnreadAppIds(characterId), appId]);
    }
  }
}

export async function clearPhoneSnapshot(characterId: string, appId: CheckPhoneAppId): Promise<void> {
  const key = snapshotKey(characterId, appId);
  yieldCheckPhoneImportToLocal(key);
  failedSnapshots.delete(key);
  snapshotCache.delete(key);
  try {
    await db.snapshots.delete(key);
  } catch (error) {
    console.warn("[CheckPhoneStorage] clear snapshot error:", error);
  }
}

/** 清除某角色查手机（查岗）写入短期记忆的全部记录。 */
export function clearCheckPhoneProjectionEntries(characterId: string): void {
  if (typeof window === "undefined") return;
  kvRemove(projectionStorageKey(characterId));
}

/** 删除某角色查手机记录中的一条。 */
export function removeCheckPhoneProjectionEntry(characterId: string, entryId: string): void {
  if (typeof window === "undefined") return;
  const key = projectionStorageKey(characterId);
  const remaining = loadProjectionEventsByKey(key).filter(entry => entry.id !== entryId);
  if (remaining.length === 0) {
    kvRemove(key);
    return;
  }
  saveProjectionEventsByKey(key, remaining);
}

export function loadCheckPhoneProjectionEntries(
  characterId: string,
  options?: { afterTimestamp?: string },
): CheckPhoneProjectionEntry[] {
  const entries = [...loadProjectionEventsByKey(projectionStorageKey(characterId)), ...visitMemory(characterId), ...phonePlayMemory(characterId),...browserShareMemory(characterId),...reverseMemory(characterId),...secretInspectionProjectionEntries(characterId),...reconciliationMemory(characterId)];
  if (!options?.afterTimestamp) return entries;
  return entries.filter(entry => entry.timestamp > options.afterTimestamp!);
}
