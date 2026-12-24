// Tracks in-flight check-phone refreshes by key (e.g. `${characterId}:weibo`)
// at module scope, so that navigating away mid-refresh and back still shows the
// spinning indicator and picks up the result when the background request lands.
// Page state alone can't do this: switching apps unmounts the page, dropping its
// local `loading` while the async generate keeps running.

import { useCallback, useEffect, useSyncExternalStore, useRef, type Dispatch, type SetStateAction } from "react";

import type { CheckPhoneAppId, CheckPhoneSnapshot } from "./checkphone-config";
import { loadPhoneSnapshot, yieldCheckPhoneImportToLocal, isCheckPhoneDesktopClearing, isCheckPhoneSnapshotSaving } from "./checkphone-storage";

type Listener = () => void;

const singleRefresh = Symbol("single refresh");
// These apps may write canonical records outside their own snapshot. Never
// supersede an active request while its staged effects are being committed.
const exclusiveRefreshApps = new Set<CheckPhoneAppId>(["chat", "messages", "phone", "youtube", "assets", "x"]);
const inFlight = new Map<string, symbol>();
export type CheckPhoneBatchStatus = { success: boolean; message: string };
const batches = new Map<string, Promise<CheckPhoneBatchStatus>>();
const listeners = new Set<Listener>();

export function isAnyCheckPhoneRefreshing(): boolean {
  return inFlight.size > 0;
}

export function isCheckPhoneCharacterRefreshing(characterId: string): boolean {
  return [...inFlight.keys()].some(key => key.slice(0, key.lastIndexOf(":")) === characterId);
}

export function isCheckPhoneRefreshing(key: string): boolean {
  return inFlight.has(key);
}

export function beginCheckPhoneRefresh(key: string): boolean {
  // Synchronous ownership acquisition: a stale render or double tap cannot
  // start a second request and later release the first request’s lock.
  if (inFlight.has(key) || isCheckPhoneSnapshotSaving(key) || isCheckPhoneDesktopClearing(key.slice(0, key.lastIndexOf(":")))) return false;
  yieldCheckPhoneImportToLocal(key);
  inFlight.set(key, singleRefresh);
  emit();
  return true;
}

export function endCheckPhoneRefresh(key: string): void {
  if (inFlight.get(key) === singleRefresh && inFlight.delete(key)) emit();
}

// A batch owns the request AND its writes, not the component that started it.
// Identical selections join the same completion. Different selections can
// overlap for snapshots; only the newest owner of each app can commit it.
export function runCheckPhoneBatch(
  characterId: string,
  appIds: CheckPhoneAppId[],
  execute: (owns: (id: CheckPhoneAppId) => boolean) => Promise<CheckPhoneBatchStatus>,
): Promise<CheckPhoneBatchStatus> {
  if (isCheckPhoneDesktopClearing(characterId)) return Promise.resolve({success:false,message:"正在清空该角色桌面，请稍后重试。"});
  const batchKey = JSON.stringify([characterId, [...appIds].sort()]);
  const existing = batches.get(batchKey);
  if (existing) return existing;

  const key = (id: CheckPhoneAppId) => `${characterId}:${id}`;
  for (const id of appIds) {
    const owner = inFlight.get(key(id));
    // Don't supersede single-app refreshes or non-idempotent ledger/post writes.
    if (isCheckPhoneSnapshotSaving(key(id)) || (owner && (owner === singleRefresh || exclusiveRefreshApps.has(id)))) {
      return Promise.resolve({ success: false, message: "所选应用正在生成，请稍后重试。" });
    }
  }

  const owner = Symbol();
  const owns = (id: CheckPhoneAppId) => inFlight.get(key(id)) === owner;
  for (const id of appIds) {
    yieldCheckPhoneImportToLocal(key(id));
    inFlight.set(key(id), owner);
  }
  const task = Promise.resolve().then(() => execute(owns)).finally(() => {
    batches.delete(batchKey);
    for (const id of appIds) if (owns(id)) inFlight.delete(key(id));
    emit();
  });
  batches.set(batchKey, task);
  emit();
  return task;
}

export function subscribeCheckPhoneRefresh(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      /* ignore listener errors */
    }
  }
}

/**
 * Drop-in replacement for `useState(false)` driving a check-phone page's
 * `loading` flag, but backed by the module-level tracker keyed by
 * `${characterId}:${appId}`. Because the state lives outside the component:
 *   - re-entering a page mid-refresh keeps the spinner turning;
 *   - when a background refresh (possibly started by a now-unmounted instance)
 *     finishes, the freshly-saved snapshot is reloaded via `onSnapshot`.
 * `handleRefresh` keeps calling `setLoading(true/false)` exactly as before.
 */
export function useCheckPhoneRefresh<T>(
  characterId: string,
  appId: CheckPhoneAppId,
  onSnapshot?: Dispatch<SetStateAction<CheckPhoneSnapshot<T> | null>>,
): [boolean, (loading: boolean) => boolean] {
  const key = `${characterId}:${appId}`;
  const loading = useSyncExternalStore(
    subscribeCheckPhoneRefresh, () => isCheckPhoneRefreshing(key), () => false,
  );
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  const wasLoading = useRef(loading);

  useEffect(() => {
    if (wasLoading.current && !loading && onSnapshotRef.current) {
      // A refresh just ended (here or in another mount) → pull the latest snapshot.
      void loadPhoneSnapshot<T>(characterId, appId).then((latest) => onSnapshotRef.current?.(latest));
    }
    wasLoading.current = loading;
  }, [loading, characterId, appId]);

  const setLoading = useCallback(
    (next: boolean) => {
      if (next) return beginCheckPhoneRefresh(key);
      endCheckPhoneRefresh(key);
      return true;
    },
    [key],
  );

  return [loading, setLoading];
}
