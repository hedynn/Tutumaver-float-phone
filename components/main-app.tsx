"use client";

import { initializeShellLayout, isMobileShell } from "@/lib/mobile-shell";
import { installRangeThumbDrag } from "@/lib/range-thumb-drag";
import {isAndroidApp} from "@/lib/android-runtime";
import { useEffect, useState } from "react";

import { AccountGate } from "@/components/auth/account-gate";
import { AndroidLocalBackupScheduler } from "@/components/settings/android-local-backup";
import { CloudBackupScheduler } from "@/components/cloud-backup-scheduler";
import { MediaMaintenanceScheduler } from "@/components/media-maintenance-scheduler";
import { PhoneLockScreen } from "./phone-lock-screen";
import { DesktopShell } from "./desktop-shell";
import { preparePhoneLockForFirstPaint, type PreparedPhoneLock } from "@/lib/phone-lock-startup";
import { MusicProvider } from "@/lib/music-context";
import { startContactRecommendationScheduler } from "@/lib/contact-recommendation";
import { acknowledgeResourceStartup } from "@/lib/resource-updates";
import { prepareChatMigration } from "@/lib/chat-db";
import { hydrateSettingsDb } from "@/lib/settings-db";
import { hydrateKvDb, isKvHydrated } from "@/lib/kv-db";
import { getThemeAssetMap, readThemeProfile } from "@/lib/theme-storage";
import { resolveActiveIconSkins, type ThemeProfile } from "@/lib/theme-types";
import { shouldRequestPwaFullscreen } from "@/lib/pwa-display-mode";

function SplashScreen({ lock, onInteract, onEnter }: {
  lock: PreparedPhoneLock | null;
  onInteract: () => void;
  onEnter: () => void;
}) {
  return (
    <main className="app-root splash-root">
      <section
        className="phone-shell-wrap splash-shell-wrap"
        aria-label={lock ? "手机锁屏" : "正在启动"}
        onPointerDownCapture={lock ? onInteract : undefined}
        onKeyDownCapture={lock ? onInteract : undefined}
      >
        <div className="phone-case">
          <div className="phone-frame">
            <div className="phone-shell splash-phone-screen">
              {lock ? (
                <PhoneLockScreen ready wallpaper={lock.wallpaper} onEnter={onEnter} />
              ) : (
                <span className="startup-spinner" role="status" aria-label="正在读取本机数据" />
              )}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

type PreparedDesktopTheme = {
  profile: ThemeProfile;
  assets: Record<string, string>;
};

function collectFirstPaintThemeAssetIds(profile: ThemeProfile): string[] {
  const ids = [
    profile.wallpaperAssetId,
    profile.fontAssetId,
    profile.dockSkinAssetId,
    ...Object.values(resolveActiveIconSkins(profile))
  ].filter((value): value is string => Boolean(value));
  return Array.from(new Set(ids));
}

function preloadImageDataUrl(url: string): Promise<void> {
  if (typeof window === "undefined" || !url.startsWith("data:image/")) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const image = new Image();
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      if (typeof image.decode === "function") {
        void image.decode().catch(() => undefined).finally(resolve);
        return;
      }
      resolve();
    };
    image.onload = finish;
    image.onerror = finish;
    image.src = url;
    if (image.complete) {
      finish();
    }
  });
}

async function prepareDesktopThemeForFirstPaint(): Promise<PreparedDesktopTheme> {
  const profile = readThemeProfile();
  const assetIds = collectFirstPaintThemeAssetIds(profile);
  const assets = assetIds.length ? await getThemeAssetMap(assetIds) : {};
  await Promise.all(Array.from(new Set(Object.values(assets)), preloadImageDataUrl));
  return { profile, assets };
}

export function MainApp() {
  useEffect(() => installRangeThumbDrag(), []);
  const [preparedDesktopTheme, setPreparedDesktopTheme] = useState<PreparedDesktopTheme | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [preparedPhoneLock, setPreparedPhoneLock] = useState<PreparedPhoneLock | null>(null);
  useEffect(() => { if (!hydrated) return; const frame = requestAnimationFrame(() => { void acknowledgeResourceStartup(); }); return () => cancelAnimationFrame(frame); }, [hydrated]);
  const [storageLoadFailed, setStorageLoadFailed] = useState(false);
  const [initAttempt, setInitAttempt] = useState(0);

  useEffect(() => {
    initializeShellLayout();
    let lastWidth = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      initializeShellLayout();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let recommendationCleanup: (() => void) | undefined;

    // 申请持久化存储：批准后 iOS/安卓不会再因存储压力擅自回收 IndexedDB
    // （摊主钥匙、聊天记录等都存在里面）。静默尽力而为，被拒也无碍。
    void navigator.storage?.persist?.().catch(() => {});

    void (async () => {
      await hydrateKvDb();
      if (cancelled) return;
      // 水合失败绝不放行：此时所有 KV 数据（设置/绑定/线下记录等）在内存里都是
      // 空的，进入后任何一次保存都会拿空数据整包覆盖 IndexedDB 里的真实历史。
      if (!isKvHydrated()) {
        setStorageLoadFailed(true);
        return;
      }
      // All three paths depend on KV, but settings and migration do not need theme assets.
      const themeTask = prepareDesktopThemeForFirstPaint().catch(error => {
        console.warn("[MainApp] desktop theme preload failed:", error);
        return null;
      });
      try {
        const lockTask = preparePhoneLockForFirstPaint().then(lock => {
          if (!cancelled && lock.config.enabled) setPreparedPhoneLock(lock);
        });
        const [theme] = await Promise.all([themeTask, lockTask, hydrateSettingsDb(), prepareChatMigration()]);
        if (cancelled) return;
        setPreparedDesktopTheme(theme);
      } catch (error) {
        console.warn("[MainApp] storage unavailable", error);
        if (!cancelled) setStorageLoadFailed(true);
        return;
      }
      recommendationCleanup = startContactRecommendationScheduler();
      setHydrated(true);
    })();

    // 安卓全屏兜底。是否请求全屏在每次点击时读取，设置切换后无需重载。
    const isMobile = isMobileShell();
    if (!isMobile) return () => {
      cancelled = true;
      recommendationCleanup?.();
    };

    function tryFullscreen() {
      if (isAndroidApp() || !shouldRequestPwaFullscreen()) return;
      const doc = document.documentElement;
      if (document.fullscreenElement) return;
      doc.requestFullscreen?.().catch(() => { });
    }
    document.addEventListener("click", tryFullscreen);
    return () => {
      cancelled = true;
      recommendationCleanup?.();
      document.removeEventListener("click", tryFullscreen);
    };
  }, [initAttempt]);

  if (storageLoadFailed) {
    return (
      <main className="app-root" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100dvh", padding: "0 28px", background: "#0c0c12", color: "#e8e8ef" }}>
        <div style={{ maxWidth: 340, textAlign: "center" }}>
          <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>本机数据暂时读取失败</div>
          <div style={{ fontSize: 13, lineHeight: 1.8, opacity: 0.75, marginBottom: 20 }}>
            暂时无法完整读取本机数据。为避免覆盖已有存档，应用已暂停启动。
            <br />可以先重试；仍然不行的话，试试关掉本站的其他标签页、重启浏览器，或确认没有开无痕/隐私模式。
          </div>
          <button
            type="button"
            onClick={() => { setPreparedPhoneLock(null); setStorageLoadFailed(false); setInitAttempt((n) => n + 1); }}
            style={{ padding: "10px 32px", borderRadius: 20, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 14, cursor: "pointer" }}
          >
            重试
          </button>
        </div>
      </main>
    );
  }

  return (
    <AccountGate>
      <StartupContent hydrated={hydrated} preparedPhoneLock={preparedPhoneLock} preparedDesktopTheme={preparedDesktopTheme} />
    </AccountGate>
  );
}

// Keep unlock state inside AccountGate. A pending PIN or swipe must survive
// the transition to ready, and a failed read or sign-out must discard it.
function StartupContent({ hydrated, preparedPhoneLock, preparedDesktopTheme }: {
  hydrated: boolean;
  preparedPhoneLock: PreparedPhoneLock | null;
  preparedDesktopTheme: PreparedDesktopTheme | null;
}) {
  const [interacting, setInteracting] = useState(false);
  const [entered, setEntered] = useState(false);
  if (!hydrated || (interacting && !entered)) {
    return (
      <SplashScreen
        lock={entered ? null : preparedPhoneLock}
        onInteract={() => setInteracting(true)}
        onEnter={() => setEntered(true)}
      />
    );
  }
  return (
    <main className="app-root">
      <MusicProvider>
        <DesktopShell
          initialLockEnabled={Boolean(preparedPhoneLock && !entered)}
          initialLockWallpaper={preparedPhoneLock?.wallpaper}
          initialLockSource={preparedPhoneLock?.source}
          initialThemeProfile={preparedDesktopTheme?.profile}
          initialThemeAssets={preparedDesktopTheme?.assets}
        />
        <CloudBackupScheduler />
        <AndroidLocalBackupScheduler />
        <MediaMaintenanceScheduler />
      </MusicProvider>
    </main>
  );
}
