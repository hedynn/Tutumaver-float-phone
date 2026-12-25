import {browserShareMemory} from './browser-video-share';
import {reconciliationMemory} from './phone-reconcile';
import {reverseMemory} from "./reverse-phone-state";
import {secretInspectionProjectionEntries} from "./secret-phone-inspection";
import {phonePlayMemory,visitMemory} from "./checkphone-play";
import { deletePhoneItems, mergePhoneHistory, type HistoryTarget } from "./checkphone-history";
import { loadCheckPhoneSettings } from "./checkphone-settings";
import Dexie from "dexie";
import { CHECKPHONE_APP_SPECS, type CheckPhoneAppId, type CheckPhoneManifest, type CheckPhoneSnapshot, type CheckPhoneSnapshotCommit } from "./checkphone-config";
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
let cacheEpoch = 0;
const ownerCacheEpochs = new Map<string,number>();
const ownerEpoch = (owner:string) => ownerCacheEpochs.get(owner) ?? 0;
const activeManifestWrites = new Map<string, number>();
const manifestWriteRevision = new Map<string, symbol>();
const failedManifestWrites = new Set<string>();
const clearingDesktops = new Set<string>();
const snapshotOwner = (key: string) => key.slice(0, key.lastIndexOf(":"));

export function isCheckPhoneDesktopClearing(characterId: string): boolean {
  return clearingDesktops.has(characterId);
}

function startManifestWrite(characterId: string) {
  if (clearingDesktops.has(characterId)) throw new Error("正在清空该角色桌面，请稍后重试。");
  yieldCheckPhoneImportToLocal(checkPhoneImportKey("manifests",characterId));
  const revision = Symbol();
  manifestWriteRevision.set(characterId,revision);
  activeManifestWrites.set(characterId,(activeManifestWrites.get(characterId) ?? 0)+1);
  return revision;
}
function finishManifestWrite(characterId: string, revision: symbol, succeeded: boolean) {
  if (manifestWriteRevision.get(characterId) === revision) {
    if (succeeded) failedManifestWrites.delete(characterId);
    else failedManifestWrites.add(characterId);
  }
  const count = (activeManifestWrites.get(characterId) ?? 1)-1;
  if (count) activeManifestWrites.set(characterId,count);
  else {
    activeManifestWrites.delete(characterId);
    manifestWriteRevision.delete(characterId);
  }
}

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
  const epoch = cacheEpoch;
  const ownerEpochs = new Map(ownerCacheEpochs);
  try {
    const [rows, snapshots] = await Promise.all([
      db.manifests.toArray(),
      db.snapshots.toArray(),
    ]);
    if(epoch !== cacheEpoch) return;
    for (const row of rows) {
      if (ownerEpoch(row.characterId) === (ownerEpochs.get(row.characterId) ?? 0) && !manifestCache.has(row.characterId) && !activeManifestWrites.has(row.characterId) && !failedManifestWrites.has(row.characterId)) manifestCache.set(row.characterId, row);
    }
    for (const row of snapshots) {
      if (ownerEpoch(row.characterId) === (ownerEpochs.get(row.characterId) ?? 0) && !snapshotCache.has(row.id)) snapshotCache.set(row.id, row);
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
  if (activeManifestWrites.has(characterId) || failedManifestWrites.has(characterId)) return null;
  const epoch = cacheEpoch;
  const localEpoch = ownerEpoch(characterId);
  try {
    const row = await db.manifests.get(characterId);
    if (epoch === cacheEpoch && localEpoch === ownerEpoch(characterId) && row && !manifestCache.has(characterId) && !activeManifestWrites.has(characterId) && !failedManifestWrites.has(characterId)) manifestCache.set(characterId, row);
    return readPhoneManifestCache(characterId);
  } catch (error) {
    console.warn("[CheckPhoneStorage] load manifest error:", error);
  }
  return null;
}

export async function savePhoneManifest(manifest: CheckPhoneManifest): Promise<void> {
  const key = manifest.characterId;
  const revision = startManifestWrite(key);
  manifestCache.set(key, manifest);
  let succeeded = false;
  try {
    await db.manifests.put(manifest);
    succeeded = true;
  } catch (error) {
    console.warn("[CheckPhoneStorage] save manifest error:", error);
  } finally {
    finishManifestWrite(key,revision,succeeded);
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
  const epoch = cacheEpoch;
  const localEpoch = ownerEpoch(characterId);
  try {
    const row = await db.snapshots.get(key);
    // Another read or a completed refresh may have populated the cache while
    // IndexedDB was pending. Keep that canonical version for pending batches.
    if (epoch === cacheEpoch && localEpoch === ownerEpoch(characterId) && row && !snapshotCache.has(key)) snapshotCache.set(key, row);
    return readPhoneSnapshotCache<AppPayload>(characterId, appId);
  } catch (error) {
    console.warn("[CheckPhoneStorage] load snapshot error:", error);
  }
  return null;
}

const failedSnapshots = new Map<string, { snapshot: CheckPhoneSnapshot; batch: boolean; commit?: CheckPhoneSnapshotCommit }>();

// Restore must not replace a snapshot whose only current copy is an unsaved
// generation. Check before the import transaction writes; accept only on commit.
const activeSnapshotWrites = new Map<string, number>();
export function isCheckPhoneSnapshotSaving(key:string):boolean { return activeSnapshotWrites.has(key); }
const importingRecords = new Map<string, () => void>();
/** Shared key with the refresh tracker: manifest uses the reserved :manifest suffix. */
export function checkPhoneImportKey(storeName:string,key:string):string {
  return storeName === "manifests" ? `${key}:manifest` : key;
}
let importingReplacement: (()=>void) | undefined;
export function assertCheckPhoneImportReady(storeName: string, key: unknown): void {
  if (typeof key === "string" && clearingDesktops.has(storeName === "snapshots" ? snapshotOwner(key) : key)) throw new Error("正在清空该角色桌面，请稍后重试。");
  if (importingReplacement) throw new Error("查手机正在覆盖导入，请稍后重试。");
  if(typeof key !== "string") return;
  const importKey = checkPhoneImportKey(storeName,key);
  if(importingRecords.has(importKey)
    || (storeName === "snapshots" && (failedSnapshots.has(key) || activeSnapshotWrites.has(key)))
    || (storeName === "manifests" && (failedManifestWrites.has(key) || activeManifestWrites.has(key)))) {
    throw new Error("此查手机记录正在保存或上次保存失败。请先保存当前内容，再重新导入。");
  }
}
export function reserveCheckPhoneImport(storeName: string, key: unknown, abort: () => void): () => void {
  assertCheckPhoneImportReady(storeName, key);
  if ((storeName !== "snapshots" && storeName !== "manifests") || typeof key !== "string") return () => {};
  const importKey = checkPhoneImportKey(storeName,key);
  importingRecords.set(importKey, abort);
  return () => { if (importingRecords.get(importKey) === abort) importingRecords.delete(importKey); };
}

// Local work wins: cancel the conflicting import transaction instead of
// dropping a generated result that an open or unmounted page still owns.
export function yieldCheckPhoneImportToLocal(key: string): void {
  const abort = importingReplacement ?? importingRecords.get(key);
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
    if (typeof row.characterId === "string" && !activeManifestWrites.has(row.characterId) && !failedManifestWrites.has(row.characterId)) manifestCache.set(row.characterId, row);
  }
}

/** Invalidate the entire dedicated DB cache (including keys never present in
 * the durable cursor). A local write that yielded after commit still wins. */
export function invalidateCheckPhoneReplacementCaches(): void {
  cacheEpoch++;
  for (const key of manifestCache.keys()) {
    if (!activeManifestWrites.has(key) && !failedManifestWrites.has(key)) manifestCache.delete(key);
  }
  for (const key of snapshotCache.keys()) {
    if (!activeSnapshotWrites.has(key) && !failedSnapshots.has(key)) snapshotCache.delete(key);
  }
}

export function assertCheckPhoneReplacementReady(): void {
  if (activeSnapshotWrites.size || failedSnapshots.size || importingRecords.size
      || activeManifestWrites.size || failedManifestWrites.size || importingReplacement || clearingDesktops.size) {
    throw new Error("查手机正在保存或上次保存失败，请先保存当前内容再覆盖导入。");
  }
}

/** Whole-DB lock: even a manifest/snapshot whose key did not occur in the old
 * cursor can cancel the replacement in favour of a new local write. */
export function reserveCheckPhoneReplacement(abort:()=>void): ()=>void {
  assertCheckPhoneReplacementReady();
  importingReplacement=abort;
  return ()=>{if(importingReplacement===abort) importingReplacement=undefined;};
}

export async function savePhoneSnapshot<AppPayload = unknown>(
  snapshot: CheckPhoneSnapshot<AppPayload>,
  batch = false,
  commit?: CheckPhoneSnapshotCommit,
  owns: () => boolean = () => true,
): Promise<boolean> {
  const previous = snapshotCache.get(snapshot.id);
  // Ordinary generation is the live virtual state, even if its rows reuse
  // recalled IDs (or the user generated exactly the same content).
  snapshot.historicalStateAt = null;
  // All refresh pages render this same draft immediately after saving.
  if (previous && loadCheckPhoneSettings().accumulate) {
    snapshot.payload = mergePhoneHistory(previous.payload, snapshot.payload);
  }
  return persistSnapshot(snapshot, batch, false, commit, owns);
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

async function persistSnapshot(snapshot: CheckPhoneSnapshot, batch: boolean, editing = false, commit?: CheckPhoneSnapshotCommit, owns: () => boolean = () => true) {
  if (clearingDesktops.has(snapshot.characterId) || !owns()) return false;
  yieldCheckPhoneImportToLocal(snapshot.id);
  const previous = snapshotCache.get(snapshot.id);
  const pending = failedSnapshots.get(snapshot.id);
  failedSnapshots.delete(snapshot.id);
  snapshotCache.set(snapshot.id, snapshot);
  activeSnapshotWrites.set(snapshot.id, (activeSnapshotWrites.get(snapshot.id) ?? 0) + 1);
  let stored = false;
  const stillCurrent = () => owns() && snapshotCache.get(snapshot.id) === snapshot && !clearingDesktops.has(snapshot.characterId);
  try {
    await db.snapshots.put(snapshot);
    stored = true;
    if (!stillCurrent()) return false;
    // Native/shared effects run only after the owning snapshot is durable.
    // Hold the same active write guard through the effect and any async wait.
    if (commit) await commit(stillCurrent);
    return stillCurrent();
  } catch (error) {
    if (stillCurrent()) {
      // If the local snapshot is already durable, keep it and retry only the
      // idempotent staged effect on the same candidate; never roll it back.
      failedSnapshots.set(snapshot.id, { snapshot, batch, commit });
      if (!stored && (batch || editing)) {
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
export async function flushPhoneSnapshots(isRefreshing: (key:string)=>boolean = () => false): Promise<void> {
  for (const [key, pending] of [...failedSnapshots]) {
    if (failedSnapshots.get(key) !== pending) continue;
    if (isRefreshing(key) || activeSnapshotWrites.has(key)) throw new Error("查手机仍在生成或保存，请稍后重试。");
    const { snapshot, batch, commit } = pending;
    if (!await persistSnapshot(snapshot, batch, false, commit)) throw new Error("查手机内容保存或共享记录同步失败，请稍后重试");
    if (batch) {
      const { characterId, appId } = snapshot;
      saveCheckPhoneUnreadAppIds(characterId, [...loadCheckPhoneUnreadAppIds(characterId), appId]);
    }
  }
}

export async function clearPhoneSnapshot(characterId: string, appId: CheckPhoneAppId): Promise<void> {
  if (clearingDesktops.has(characterId)) throw new Error("正在清空该角色桌面，请稍后重试。");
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

/** Clear only the generated desktop of this character, including apps no longer
 * shown on the desktop. The manifest and snapshots are one durable transaction. */
export async function clearPhoneDesktop(characterId: string): Promise<void> {
  if (!characterId || clearingDesktops.has(characterId) || importingReplacement
      || activeManifestWrites.has(characterId)
      || [...activeSnapshotWrites.keys(), ...importingRecords.keys()].some(key => snapshotOwner(key) === characterId)) {
    throw new Error("该角色的查手机内容正在保存或导入，请稍后重试。");
  }
  clearingDesktops.add(characterId);
  try {
    await db.transaction("rw", db.manifests, db.snapshots, async () => {
      await db.manifests.delete(characterId);
      await db.snapshots.where("characterId").equals(characterId).delete();
    });
    // Invalidate only this owner’s pending reads; other roles remain valid.
    ownerCacheEpochs.set(characterId, ownerEpoch(characterId)+1);
    manifestCache.delete(characterId);
    failedManifestWrites.delete(characterId);
    for (const key of snapshotCache.keys()) if (snapshotOwner(key) === characterId) snapshotCache.delete(key);
    for (const key of failedSnapshots.keys()) if (snapshotOwner(key) === characterId) failedSnapshots.delete(key);
    try { saveCheckPhoneUnreadAppIds(characterId, []); }
    catch (error) { console.warn("[CheckPhoneStorage] clear unread error:", error); }
  } finally {
    clearingDesktops.delete(characterId);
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
