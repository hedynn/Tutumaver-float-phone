"use client";

import { lazy, Suspense, useState, type ComponentType } from "react";

function deferredApp<P extends { onClose: () => void }>(load: () => Promise<ComponentType<P>>) {
  // A failed chunk must not take down the desktop. Reopening retries the import.
  let cached: ComponentType<P> | undefined;
  return function DeferredApp(props: P) {
    const [App] = useState<ComponentType<P>>(() => cached ?? lazy(async () => {
      try {
        cached = await load();
        return { default: cached };
      } catch (error) {
        console.warn("[Desktop] App loading failed", error);
        return { default: function LoadFailure({ onClose }: P) {
          return <div role="alert" style={{ padding: 24 }}>
            应用加载失败，请联网后重新打开。
            <button type="button" onClick={() => onClose()}>返回桌面</button>
          </div>;
        } };
      }
    }));
    return <Suspense fallback={<div role="status" style={{ padding: 24 }}>加载中…</div>}>
      <App {...props} />
    </Suspense>;
  };
}

export const ReadingApp = deferredApp(() => import("@/components/reading/reading-app").then(m => m.default));
export const MapApp = deferredApp(() => import("@/components/map/map-app").then(m => m.default));
export const ShoppingApp = deferredApp(() => import("@/components/shopping/shopping-app").then(m => m.ShoppingApp));
export const CheckPhoneApp = deferredApp(() => import("@/components/checkphone/checkphone-app").then(m => m.CheckPhoneApp));
export const GameHubApp = deferredApp(() => import("@/components/game/game-hub-app").then(m => m.GameHubApp));
