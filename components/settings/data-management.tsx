"use client";

import { useNativeSettings } from "@/lib/system-style";
import { AndroidLocalBackupSettings } from "./android-local-backup";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  AlertTriangle,
  Archive,
  Brain,
  Database,
  Download,
  HardDrive,
  Loader2,
  MessageCircle,
  Palette,
  RotateCcw,
  Share2,
  ShieldCheck,
  Settings2,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  Upload,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { APP_DATA, DATA_MODULES, PRIMARY_DATA_MODULES, getLightModuleIds, getLegacyAppExportCandidates } from "@/lib/data-management/modules";
import { BINDING_ACCENTS, CONTENT_APP_ACCENTS } from "@/lib/ui-accent-colors";
import { Select, Toggle } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";
import { CloudUpload } from "lucide-react";
import {
  DEFAULT_CLOUD_BACKUP_CONFIG,
  isCloudBackupConfigured,
  loadCloudBackupConfig,
  saveCloudBackupConfig,
  type CloudBackupConfig,
} from "@/lib/cloud-backup/config";
import { getRuntimePwaDisplayMode } from "@/lib/pwa-display-mode";
import { listCloudBackups, loadCloudBackupState, restoreFromCloudManifest, runCloudBackup, type CloudBackupListItem, type CloudBackupState } from "@/lib/cloud-backup/engine";
import { CloudDownload } from "lucide-react";
import {
  clearModules,
  createBackupBlob,
  downloadBackupBlob,
  formatBytes,
  importBackupBlob,
  inspectData,
  readBackupManifest,
} from "@/lib/data-management/backup";
import {
  cleanupOrphanThemeAssets,
  DEFAULT_MEDIA_MAINTENANCE_CONFIG,
  formatMediaMaintenanceResult,
  loadMediaMaintenanceConfig,
  loadMediaMaintenanceState,
  runMediaMaintenance,
  saveMediaMaintenanceConfig,
  type MediaMaintenanceConfig,
  type MediaMaintenanceState,
} from "@/lib/media-maintenance";
import { clearStorageCategory, scanStorageSpace, type StorageCategoryId, type StorageCategoryStat } from "@/lib/storage-space";
import { isAndroidBrowser, isIOSBrowser } from "@/lib/download-utils";
import type { BackupManifest, DataModuleId, DataSnapshot, ImportResult, ModuleStats } from "@/lib/data-management/types";

type PendingImport = {
  file: File;
  manifest: BackupManifest;
};

type PendingExport = {
  blob: Blob;
  manifest: BackupManifest;
};

type PendingCloudRestore = {
  item: CloudBackupListItem;
};

type DynamicImageRange = "all" | "7d" | "3d";

type ConfirmRequest =
  | { type: "export"; appId?: string; moduleIds: DataModuleId[]; labels: string; dynamicImageDays?: 3 | 7 }
  | { type: "import"; moduleIds: DataModuleId[]; labels: string; overwrite: boolean; standaloneApp?: boolean }
  | { type: "clear"; moduleIds: DataModuleId[]; labels: string }
  | { type: "media-maintenance" }
  | { type: "orphan-theme" };

type DataManagementProps = {
  onNotice?: (message: string) => void;
};

const ALL_MODULE_IDS = PRIMARY_DATA_MODULES.map((module) => module.id);

const MODULE_ICONS: Record<DataModuleId, LucideIcon> = {
  voice_favorites: Archive,
  chat: MessageCircle,
  settings: Settings2,
  characters: UserRound,
  desktop: Palette,
  memory: Brain,
  social: UsersRound,
  apps: Smartphone,
  resource_hub: Store,
  creative: Sparkles,
  media: HardDrive,
  library: Database,
  temporary: Archive,
  cache: Archive,
};

const MODULE_ACCENTS: Record<DataModuleId, string> = {
  voice_favorites: BINDING_ACCENTS.voice,
  chat: CONTENT_APP_ACCENTS.chat,
  settings: BINDING_ACCENTS.api,
  characters: BINDING_ACCENTS.preset,
  desktop: BINDING_ACCENTS.voice,
  memory: BINDING_ACCENTS.memory,
  social: CONTENT_APP_ACCENTS.moments,
  apps: CONTENT_APP_ACCENTS.calendar,
  resource_hub: CONTENT_APP_ACCENTS.shopping,
  creative: CONTENT_APP_ACCENTS.story,
  media: BINDING_ACCENTS.voice,
  library: CONTENT_APP_ACCENTS.calendar,
  temporary: BINDING_ACCENTS.api,
  cache: BINDING_ACCENTS.regex,
};

const iconStyle = (color: string): CSSProperties => ({
  "--icon-color": color,
} as CSSProperties);

function DataSettingsIcon({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
  return (
    <span className="card-icon" style={iconStyle(color)}>
      <Icon size={22} strokeWidth={1.75} />
    </span>
  );
}

function DataSectionTitle({ children }: { children: string }) {
  return (
    <div className="flex justify-between items-center gap-3">
      <p className="settings-menu-section-title">{children}</p>
    </div>
  );
}

type ModuleChipItem = {
  id: DataModuleId;
  label: string;
  meta?: string;
};

function ModuleChipSelector({
  items,
  selectedIds,
  onChange,
  ariaLabel,
}: {
  items: ModuleChipItem[];
  selectedIds: DataModuleId[];
  onChange: (ids: DataModuleId[]) => void;
  ariaLabel: string;
}) {
  return (
    <div className="data-module-chip-grid" role="group" aria-label={ariaLabel}>
      {items.map((item) => {
        const selected = selectedIds.includes(item.id);
        const Icon = MODULE_ICONS[item.id];
        return (
          <button
            key={item.id}
            type="button"
            className="data-module-chip"
            aria-pressed={selected}
            style={iconStyle(MODULE_ACCENTS[item.id])}
            {...(selected ? { "data-selected": "" } : {})}
            onClick={() => {
              if (selected) onChange(selectedIds.filter((id) => id !== item.id));
              else onChange([...selectedIds, item.id]);
            }}
          >
            <span className="data-chip-mark" aria-hidden="true">
              <Icon size={13} strokeWidth={2} />
            </span>
            <span className="data-chip-main">
              <span className="data-chip-label">{item.label}</span>
              {item.meta && <span className="data-chip-meta">{item.meta}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Several modules share an app accent. Give each segment a distinct, stable key.
const STORAGE_COLORS = {
  ...MODULE_ACCENTS,
  desktop: "#ff9f0a", media: "#ff375f", creative: "#af52de",
  library: "#5ac8fa", temporary: "#8e8e93", resource_hub: "#c69564",
};

function StorageBreakdown({ modules, totalBytes }: { modules: ModuleStats[]; totalBytes: number }) {
  const [expanded, setExpanded] = useState(false);
  const sorted = [...modules].sort((a, b) => b.bytes - a.bytes);
  const limit = 5;
  const visible = expanded ? sorted : sorted.slice(0, limit);
  return (
    <div className="storage-breakdown">
      <div className="storage-overview">
        <div><strong>Tutuma</strong><span>已用 {formatBytes(totalBytes)}</span></div>
        <div className="storage-strip" aria-hidden="true">
          {sorted.filter(item => item.bytes > 0).map(item =>
            <span key={item.moduleId} style={{ flex: item.bytes, background: STORAGE_COLORS[item.moduleId] }} />
          )}
        </div>
      </div>
      {visible.map(item => {
        const row = <>
          <i style={{ background: STORAGE_COLORS[item.moduleId] }} />
          <span>{item.label}</span>
          <span>{formatBytes(item.bytes)}</span>
        </>;
        return item.details?.length ? (
          <details key={item.moduleId}>
            <summary>{row}</summary>
            <dl>{item.details.map((detail, index) =>
              <div key={index}><dt>{detail.label}</dt><dd>{formatBytes(detail.bytes)}</dd></div>
            )}</dl>
          </details>
        ) : <div key={item.moduleId} className="storage-static">{row}</div>;
      })}
      {sorted.length > limit && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          {expanded ? "收起" : `显示全部 ${sorted.length} 项`}
        </button>
      )}
    </div>
  );
}

function ModulePieChart({ modules, totalBytes }: { modules: ModuleStats[]; totalBytes: number }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const visibleModules = modules.filter((module) => module.bytes > 0);
  let offset = 0;

  return (
    <div className="data-pie-panel" aria-label="模块数据占比">
      <div className="data-pie-chart">
        <svg viewBox="0 0 120 120" role="img" aria-label="模块占比饼图">
          <circle className="data-pie-track" cx="60" cy="60" r={radius} />
          {visibleModules.length > 0 ? visibleModules.map((module) => {
            const length = totalBytes > 0 ? (module.bytes / totalBytes) * circumference : 0;
            const gap = visibleModules.length > 1 ? Math.min(1.2, length * 0.2) : 0;
            const dash = Math.max(0, length - gap);
            const segment = (
              <circle
                key={module.moduleId}
                className="data-pie-segment"
                cx="60"
                cy="60"
                r={radius}
                stroke={MODULE_ACCENTS[module.moduleId]}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
              />
            );
            offset += length;
            return segment;
          }) : null}
        </svg>
        <div className="data-pie-center">
          <span>{formatBytes(totalBytes)}</span>
          <small>总量</small>
        </div>
      </div>
      <div className="data-pie-legend">
        {modules.map((module) => (
          <div key={module.moduleId} className="data-pie-legend-item">
            <span className="data-pie-dot" style={{ background: MODULE_ACCENTS[module.moduleId] }} />
            <span className="data-pie-name">{module.label}</span>
            <span className="data-pie-value">{module.percent}% · {formatBytes(module.bytes)}</span>
            {module.details && module.details.length > 0 && (
              <span className="data-pie-detail">
                {module.details.slice(0, 3).map((detail) => `${detail.label}: ${formatBytes(detail.bytes)}`).join(" / ")}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function moduleLabel(id: DataModuleId): string {
  return DATA_MODULES.find((module) => module.id === id)?.label ?? id;
}

function formatTime(value?: string): string {
  if (!value) return "无记录";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

type RestartNotice = {
  title: string;
  summary: string;
};

/**
 * 导入 / 云端恢复 / 清理之后必须彻底重启应用。
 *
 * kv 层（lib/kv-db.ts）是「IndexedDB + 同步内存缓存」：启动时把整张 kv 表读进内存，
 * 之后所有读都只走内存。导入是直接写 IndexedDB 的，不会回灌这份内存缓存，所以留在
 * 当前页面不仅看到的还是旧数据，接下来任何一次写入都会用内存里的旧值把刚恢复的数据
 * 覆盖掉。以前只用一条 2.2 秒的 toast 提示「请刷新」，用户基本看不到，改成弹窗。
 */
function buildRestartMessage(summary: string): string {
  const standalone = typeof window !== "undefined" && getRuntimePwaDisplayMode() !== "browser";
  const howTo = standalone
    ? "请彻底关闭应用（从系统后台任务列表里划掉），然后重新打开。"
    : "请彻底重启应用：点下方按钮，或手动关掉页面重新进入。";
  return `${summary}\n\n数据已经写进本机，但当前页面还在用重启前的旧缓存运行。${howTo}\n\n在重启之前继续使用，可能让旧缓存把刚导入的数据重新覆盖掉。`;
}

export function DataManagement({ onNotice }: DataManagementProps) {
  const ios = useNativeSettings();
  const [snapshot, setSnapshot] = useState<DataSnapshot | null>(null);
  const [exportAppId, setExportAppId] = useState("");
  const exportApp = APP_DATA.find(app => app.id === exportAppId);
  const [selectedExportModules, setSelectedExportModules] = useState<DataModuleId[]>(ALL_MODULE_IDS);
  const [dynamicImageRange, setDynamicImageRange] = useState<DynamicImageRange>("all");
  const [selectedImportModules, setSelectedImportModules] = useState<DataModuleId[]>([]);
  const [selectedClearModules, setSelectedClearModules] = useState<DataModuleId[]>([]);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [pendingExport, setPendingExport] = useState<PendingExport | null>(null);
  const [exportSaving, setExportSaving] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [restartNotice, setRestartNotice] = useState<RestartNotice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [persistSupported, setPersistSupported] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cloudConfig, setCloudConfig] = useState<CloudBackupConfig>(DEFAULT_CLOUD_BACKUP_CONFIG);
  const [cloudBackingUp, setCloudBackingUp] = useState(false);
  const [cloudProgress, setCloudProgress] = useState<{ percent: number; detail: string } | null>(null);
  const [cloudState, setCloudState] = useState<CloudBackupState>({});
  const [showRestore, setShowRestore] = useState(false);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [restoreList, setRestoreList] = useState<CloudBackupListItem[]>([]);
  const [restorePending, setRestorePending] = useState<PendingCloudRestore | null>(null);
  const [mediaConfig, setMediaConfig] = useState<MediaMaintenanceConfig>(DEFAULT_MEDIA_MAINTENANCE_CONFIG);
  const [mediaState, setMediaState] = useState<MediaMaintenanceState>({});
  const [spaceStats, setSpaceStats] = useState<StorageCategoryStat[] | null>(null);
  const [spaceScanning, setSpaceScanning] = useState(false);
  const [spaceScanDetail, setSpaceScanDetail] = useState<string | null>(null);
  const [spaceClearPending, setSpaceClearPending] = useState<StorageCategoryStat | null>(null);
  const [spaceClearRange, setSpaceClearRange] = useState<number>(30);

  useEffect(() => {
    setCloudConfig(loadCloudBackupConfig());
    setCloudState(loadCloudBackupState());
  }, []);

  useEffect(() => {
    setMediaConfig(loadMediaMaintenanceConfig());
    setMediaState(loadMediaMaintenanceState());
    const handleUpdate = () => setMediaState(loadMediaMaintenanceState());
    window.addEventListener("media-maintenance-updated", handleUpdate);
    return () => window.removeEventListener("media-maintenance-updated", handleUpdate);
  }, []);

  const runBackupNow = async () => {
    if (cloudBackingUp) return;
    setCloudBackingUp(true);
    try {
      saveCloudBackupConfig(cloudConfig);
      // Cloud uploads are chunked → large media is fine; always back up in full (incl. images).
      const result = await runCloudBackup(cloudConfig, { force: true, excludeMedia: false, onProgress: setCloudProgress });
      setCloudState(loadCloudBackupState());
      if (result.status === "anomaly") {
        onNotice?.("数据明显变小，已存为待复核备份并保留之前的备份。");
      } else if (result.status === "skipped") {
        onNotice?.("数据没有变化，已跳过本次备份。");
      } else {
        onNotice?.(`已备份：上传 ${result.uploadedModules} 个模块，${formatBytes(result.totalBytes)}。`);
      }
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : "备份失败。");
      setCloudState(loadCloudBackupState());
    } finally {
      setCloudBackingUp(false);
      setCloudProgress(null);
    }
  };

  const openRestore = async () => {
    const next = !showRestore;
    setShowRestore(next);
    if (!next) return;
    setRestoreLoading(true);
    try {
      saveCloudBackupConfig(cloudConfig);
      setRestoreList(await listCloudBackups(cloudConfig));
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : "读取云端备份列表失败。");
      setRestoreList([]);
    } finally {
      setRestoreLoading(false);
    }
  };

  const confirmRestore = (pending: PendingCloudRestore) => runAction("恢复中", async () => {
    try {
      // Cloud restore is a recovery path: "merge" keeps extra local records, but
      // same-ID conflicts should still prefer the backup so partial/empty local
      // shells cannot block a complete cloud backup from coming back.
      const result = await restoreFromCloudManifest(cloudConfig, pending.item.name, { overwrite: true, onProgress: setCloudProgress });
      setRestorePending(null);
      setShowRestore(false);
      if (result.errors.length > 0) {
        console.warn("[DataManagement] cloud restore errors:", result.errors);
      }
      const restoredCount = result.added + result.overwritten + (result.merged ?? 0);
      if (restoredCount === 0 && result.errors.length > 0) {
        throw new Error(`云端恢复失败：${result.errors[0]}`);
      }
      const errorNote = result.errors.length > 0 ? `，${result.errors.length} 项出错` : "";
      const errorDetails = result.errors.length > 0
        ? `\n错误详情：${result.errors.slice(0, 3).join("；")}`
        : "";
      setRestartNotice({
        title: result.errors.length > 0 ? "恢复部分完成，请彻底重启应用" : "恢复完成，请彻底重启应用",
        summary: `已从云端恢复：新增 ${result.added}，合并项 ${result.merged ?? 0}，覆盖 ${result.overwritten}，跳过 ${result.skipped}${errorNote}。${result.merged ? "合并项按存储记录计数，不等于消息条数。" : ""}${errorDetails}`,
      });
    } finally {
      setCloudProgress(null);
    }
  });

  const updateCloud = (patch: Partial<CloudBackupConfig>) => {
    setCloudConfig((prev) => {
      const next = { ...prev, ...patch };
      saveCloudBackupConfig(next);
      return next;
    });
  };

  const updateMediaMaintenance = (enabled: boolean) => {
    const next = saveMediaMaintenanceConfig({ enabled });
    setMediaConfig(next);
  };

  const moduleChipItems = useMemo<ModuleChipItem[]>(
    () => PRIMARY_DATA_MODULES.map((module) => ({ id: module.id, label: module.label })),
    [],
  );
  const pendingImportIsApp = Boolean(pendingImport && (pendingImport.manifest.appId !== undefined ||
    (pendingImport.manifest.modules.length === 1 && getLegacyAppExportCandidates(pendingImport.manifest.modules[0]).length === 1)));
  const pendingImportItems = useMemo<ModuleChipItem[]>(
    () => pendingImport?.manifest.modules.map((module) => ({
      id: module.id,
      label: module.label,
      meta: `${module.records} 项 · ${formatBytes(module.bytes)}`,
    })) ?? [],
    [pendingImport],
  );
  const reloadStats = async () => {
    const nextSnapshot = await inspectData();
    setSnapshot(nextSnapshot);
    setPersisted(nextSnapshot.storage?.persisted ?? null);
  };

  useEffect(() => {
    setPersistSupported(typeof navigator !== "undefined" && Boolean(navigator.storage?.persist));
    void reloadStats().catch((error) => {
      onNotice?.("读取数据统计失败。");
      console.warn("[DataManagement] inspect failed:", error);
    });
  }, [onNotice]);

  const runAction = async (label: string, action: () => Promise<string | void>) => {
    setBusy(label);
    try {
      const message = await action();
      if (message) onNotice?.(message);
      await reloadStats();
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : "操作失败，请稍后再试。");
      console.warn("[DataManagement] action failed:", error);
    } finally {
      setBusy(null);
    }
  };

  const handleExport = (moduleIds: DataModuleId[]) => {
    if (!exportApp && moduleIds.length === 0) {
      onNotice?.("请选择要导出的模块。");
      return;
    }
    const full = !exportApp && moduleIds.length === ALL_MODULE_IDS.length;
    const labels = exportApp?.label ?? (full ? "全部模块" : moduleIds.map(moduleLabel).join("、"));
    const dynamicImageDays = cloudConfig.excludeMedia
      ? undefined
      : dynamicImageRange === "3d" ? 3 : dynamicImageRange === "7d" ? 7 : undefined;
    setConfirmRequest({
      type: "export", appId: exportApp?.id, labels, dynamicImageDays,
      moduleIds: exportApp ? [exportApp.module] : full ? [...moduleIds, "cache"] : moduleIds,
    });
  };

  const executeExport = (moduleIds: DataModuleId[], dynamicImageDays?: 3 | 7, appId?: string) => runAction("导出中", async () => {
    // 本地文件带上云服务连接信息：恢复后云备份直接是通的，不用再走一遍部署
    const { blob, manifest, warnings } = await createBackupBlob(moduleIds, {
      excludeMedia: cloudConfig.excludeMedia,
      dynamicImageDays,
      includeCloudCredentials: !appId, appId,
    });
    const note = manifest.mediaExcluded
      ? "（不含图片/多媒体）"
      : manifest.dynamicImageDays
        ? `（动态图片仅最近${manifest.dynamicImageDays}天，头像与主题资源完整）`
        : "";
    // 导出侧不静默：数据库打不开 / 关键模块 0 记录必须当面告知，
    // 否则用户会带着一个"看起来成功、实际缺整库"的备份走（用户实报踩坑）
    const warnNote = warnings.length > 0 ? `⚠️ ${warnings.join("；")}` : "";
    if (isIOSBrowser() || isAndroidBrowser()) {
      setPendingExport({ blob, manifest });
      return `备份文件已生成：${manifest.modules.length} 个模块，${formatBytes(manifest.totalBytes)}${note}。请点“保存备份文件”。${warnNote}`;
    }
    await downloadBackupBlob(blob, manifest, { disableNativeShare: true });
    return `已导出 ${manifest.modules.length} 个模块，${formatBytes(manifest.totalBytes)}${note}。${warnNote}`;
  });

  const savePendingExport = async () => {
    if (!pendingExport || exportSaving) return;
    setExportSaving(true);
    try {
      const useNativeShare = isIOSBrowser();
      await downloadBackupBlob(pendingExport.blob, pendingExport.manifest, useNativeShare ? { nativeShareOnly: true } : { disableNativeShare: true });
      setPendingExport(null);
      onNotice?.(useNativeShare ? "已打开系统分享，请选择“存储到文件”。" : "已开始下载备份文件。");
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : "无法打开系统分享，请稍后再试。");
    } finally {
      setExportSaving(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    await runAction("读取备份", async () => {
      const manifest = await readBackupManifest(file);
      setPendingImport({ file, manifest });
      setSelectedImportModules(manifest.modules.map((module) => module.id));
      return `已读取备份：${manifest.modules.map((module) => module.label).join("、")}`;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleImport = (overwrite = false) => {
    if (!pendingImport) {
      onNotice?.("请先选择备份文件。");
      return;
    }
    if (selectedImportModules.length === 0) {
      onNotice?.("请选择要导入的模块。");
      return;
    }
    const labels = pendingImport.manifest.modules.filter(item => selectedImportModules.includes(item.id)).map(item => item.label).join("、");
    setConfirmRequest({ type: "import", moduleIds: selectedImportModules, labels, overwrite, standaloneApp: pendingImportIsApp });
  };

  const executeImport = (moduleIds: DataModuleId[], overwrite = false) => runAction("导入中", async () => {
    if (!pendingImport) return "请先选择备份文件。";
    const result: ImportResult = await importBackupBlob(pendingImport.file, moduleIds, { overwrite });
    const importedCount = result.added + result.overwritten + (result.merged ?? 0);
    if (importedCount === 0 && result.errors.length > 0) {
      throw new Error(`导入失败：${result.errors[0]}`);
    }
    setPendingImport(null);
    const summary = `导入完成：新增 ${result.added}，合并项 ${result.merged ?? 0}，跳过 ${result.skipped}，覆盖 ${result.overwritten}`;
    const errorNote = result.errors.length > 0
      ? `，错误 ${result.errors.length} 个${result.errors[0] ? `\n首个错误：${result.errors[0]}` : ""}`
      : "";
    setRestartNotice({ title: "导入完成，请彻底重启应用", summary: `${summary}${errorNote}。${result.merged ? "合并项按存储记录计数，不等于消息条数。" : ""}` });
  });

  const handlePersist = () => runAction("申请保护", async () => {
    if (!navigator.storage?.persist) return "当前浏览器不支持持久化存储申请。";
    const ok = await navigator.storage.persist();
    setPersisted(ok);
    return ok ? "已开启浏览器持久化保护。" : "浏览器未授予持久化保护，可继续使用文件备份。";
  });

  const handlePersistToggle = (next: boolean) => {
    if (next) {
      void handlePersist();
      return;
    }
    void runAction("更新保护", async () => "浏览器不允许网页主动关闭持久化保护，请在浏览器的网站设置中撤销或清除站点数据。");
  };

  const handleClearSelected = () => {
    if (selectedClearModules.length === 0) {
      onNotice?.("请选择要清理的模块。");
      return;
    }
    const labels = selectedClearModules.map(moduleLabel).join("、");
    setConfirmRequest({ type: "clear", moduleIds: selectedClearModules, labels });
  };

  const executeClearSelected = (moduleIds: DataModuleId[]) => runAction("清理中", async () => {
    const result = await clearModules(moduleIds);
    setSelectedClearModules([]);
    const errorNote = result.errors.length > 0 ? `，另有 ${result.errors.length} 个错误` : "";
    setRestartNotice({ title: "清理完成，请彻底重启应用", summary: `已清理 ${result.removed} 项${errorNote}。` });
  });

  const executeMediaMaintenance = () => runAction("媒体清理中", async () => {
    const result = await runMediaMaintenance({ force: true });
    setMediaState(loadMediaMaintenanceState());
    return formatMediaMaintenanceResult(result);
  });

  const rescanStorageSpace = async (silent = false) => {
    if (spaceScanning) return;
    setSpaceScanning(true);
    if (!silent) setSpaceStats(null);
    try {
      const stats = await scanStorageSpace((detail) => setSpaceScanDetail(detail));
      setSpaceStats(stats);
    } catch (error) {
      onNotice?.(error instanceof Error ? error.message : "扫描存储占用失败。");
    } finally {
      setSpaceScanning(false);
      setSpaceScanDetail(null);
    }
  };

  const executeStorageClear = (categoryId: StorageCategoryId, label: string, keepDays?: number) => runAction("空间清理中", async () => {
    const result = await clearStorageCategory(categoryId, { keepDays });
    // 清理完成后自动重扫，让列表反映真实占用（不清空已展示的列表，避免闪烁）
    void rescanStorageSpace(true);
    return `已清理「${label}」${result.cleared} 项，释放约 ${formatBytes(result.freedBytes)}。`;
  });

  const executeOrphanThemeCleanup = () => runAction("孤儿素材清理中", async () => {
    const result = await cleanupOrphanThemeAssets();
    setMediaState(loadMediaMaintenanceState());
    if (result.deletedAssets === 0) return "没有发现确定无引用的主题素材。";
    return `已删除 ${result.deletedAssets} 个未引用主题素材，预计释放 ${formatBytes(result.freedBytes)}。`;
  });

  const handleConfirmRequest = () => {
    if (!confirmRequest) return;
    const request = confirmRequest;
    setConfirmRequest(null);
    if (request.type === "export") {
      void executeExport(request.moduleIds, request.dynamicImageDays, request.appId);
      return;
    }
    if (request.type === "import") {
      void executeImport(request.moduleIds, request.overwrite);
      return;
    }
    if (request.type === "media-maintenance") {
      void executeMediaMaintenance();
      return;
    }
    if (request.type === "orphan-theme") {
      void executeOrphanThemeCleanup();
      return;
    }
    void executeClearSelected(request.moduleIds);
  };

  const retrySaveRow = (
    <button type="button" className="menu-item" disabled={Boolean(busy)} onClick={()=>void runAction("重试本地保存",async()=>{
      const [{ flushKvWrites }, { flushPendingChatMessages }, { flushPhoneSnapshots }, { isCheckPhoneRefreshing }] = await Promise.all([
        import("@/lib/kv-db"), import("@/lib/chat-db"), import("@/lib/checkphone-storage"), import("@/lib/checkphone-refresh-tracker"),
      ]);
      await Promise.all([flushKvWrites(), flushPendingChatMessages(), flushPhoneSnapshots(isCheckPhoneRefreshing)]);
      return "待保存数据已重试写入。";
    })}>
      <DataSettingsIcon icon={Database} color={BINDING_ACCENTS.api}/>
      <div className="menu-label-group"><span className="menu-label">重试本地保存</span><span className="menu-desc">尝试写入尚未保存的数据，不会清除现有数据。</span></div>
    </button>
  );

  return (
    <div className="page-menu data-management-menu" style={{ padding: 0 }}>
      <div className="data-section">
        <DataSectionTitle>{ios ? "本地数据占用" : "Module Breakdown"}</DataSectionTitle>
        <div className="menu-group">
          {snapshot?.modules.length ? ios ? (
            <StorageBreakdown modules={snapshot.modules} totalBytes={snapshot.totalBytes} />
          ) : (
            <div className="menu-item data-readonly-item data-pie-item">
              <ModulePieChart modules={snapshot.modules} totalBytes={snapshot.totalBytes} />
            </div>
          ) : (
            <div className="menu-item data-readonly-item">
              <DataSettingsIcon icon={Database} color={BINDING_ACCENTS.api} />
              <div className="menu-label-group">
                <span className="menu-label">正在统计</span>
                <span className="menu-desc">读取本地存储中</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="data-section">
        <DataSectionTitle>{ios ? "本地保护" : "Local Protection"}</DataSectionTitle>
        <div className="menu-group">
          <div className="menu-item data-readonly-item">
            <DataSettingsIcon icon={ShieldCheck} color={persisted ? BINDING_ACCENTS.embedding : BINDING_ACCENTS.regex} />
            <div className="menu-label-group">
              <span className="menu-label">浏览器持久化保护</span>
              <span className="menu-desc">{persistSupported ? persisted ? "已开启；关闭需到浏览器网站设置中撤销" : "降低被自动清理的概率，但不能替代备份" : "当前浏览器不支持持久化申请，请依赖文件备份"}</span>
            </div>
            <span className="menu-right">
              <Toggle checked={Boolean(persisted)} onChange={handlePersistToggle} disabled={!persistSupported || Boolean(busy && !persisted)} />
            </span>
          </div>
          {ios && retrySaveRow}
        </div>
      </div>
      {!ios && <div className="data-section"><div className="menu-group">{retrySaveRow}</div></div>}
      <AndroidLocalBackupSettings />

      <div className="data-section">
        <DataSectionTitle>{ios ? "媒体清理" : "Media Cleanup"}</DataSectionTitle>
        <div className="menu-group">
          <div className="menu-item data-readonly-item">
            <DataSettingsIcon icon={Archive} color={CONTENT_APP_ACCENTS.moments} />
            <div className="menu-label-group">
              <span className="menu-label">图片/多媒体文件自动压缩及清理</span>
              <span className="menu-desc">开启后每天最多执行一次：4 天以上压缩聊天、朋友圈、小红书动态图片；7 天以上清理聊天图片、朋友圈/小红书真实图和本地音乐。壁纸、图标、dock、字体等常驻资源不纳入自动清理。</span>
            </div>
            <span className="menu-right">
              <Toggle checked={mediaConfig.enabled} onChange={updateMediaMaintenance} disabled={Boolean(busy)} />
            </span>
          </div>
          <div className="menu-item data-readonly-item data-image-range-item">
            <div className="menu-label-group">
              <span className="menu-label">动态图片备份范围</span>
              <span className="menu-desc">限制聊天与朋友圈图片的时间范围；用户/角色头像、主题图片、图标和壁纸始终完整保留。</span>
            </div>
            <div className="data-image-range-options" role="group" aria-label="动态图片备份范围">
              {([
                { value: "all", label: "全部" },
                { value: "7d", label: "最近7天" },
                { value: "3d", label: "最近3天" },
              ] as const).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`ui-btn data-image-range-button ${dynamicImageRange === option.value && !cloudConfig.excludeMedia ? "ui-btn-primary" : "ui-btn-outline"}`}
                  onClick={() => {
                    setDynamicImageRange(option.value);
                    if (cloudConfig.excludeMedia) updateCloud({ excludeMedia: false });
                  }}
                  disabled={Boolean(busy)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="menu-item data-readonly-item">
            <div className="menu-label-group">
              <span className="menu-label">清理状态</span>
              <span className="menu-desc">
                {mediaState.lastRunAt ? `上次执行：${formatTime(mediaState.lastRunAt)}。` : "尚未执行。"}
                {mediaState.lastResult ? formatMediaMaintenanceResult(mediaState.lastResult) : ""}
                {mediaState.lastError ? ` 最近错误：${mediaState.lastError}` : ""}
              </span>
            </div>
          </div>
          <div className="data-menu-actions data-media-cleanup-actions">
            <button
              type="button"
              className={`ui-btn ui-btn-primary ${busy === "媒体清理中" ? "is-busy" : ""}`}
              onClick={() => setConfirmRequest({ type: "media-maintenance" })}
              disabled={Boolean(busy)}
            >
              {busy === "媒体清理中" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
              <span>{busy === "媒体清理中" ? "执行中…" : "立即执行"}</span>
            </button>
            <button
              type="button"
              className={`ui-btn ui-btn-outline ${busy === "孤儿素材清理中" ? "is-busy" : ""}`}
              onClick={() => setConfirmRequest({ type: "orphan-theme" })}
              disabled={Boolean(busy)}
            >
              {busy === "孤儿素材清理中" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Trash2 size={16} aria-hidden="true" />}
              <span>{busy === "孤儿素材清理中" ? "清理中…" : "清理未引用主题素材"}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="data-section">
        <DataSectionTitle>{ios ? "浏览器存储空间" : "Storage Space"}</DataSectionTitle>
        <div className="menu-group">
          <div className="menu-item data-readonly-item">
            <DataSettingsIcon icon={HardDrive} color={BINDING_ACCENTS.api} />
            <div className="menu-label-group">
              <span className="menu-label">存储空间占用</span>
              <span className="menu-desc">
                {spaceScanning
                  ? (spaceScanDetail ?? "扫描中…")
                  : spaceStats
                    ? `共约 ${formatBytes(spaceStats.reduce((sum, item) => sum + item.bytes, 0))}，按内容类别列出，可单独清理`
                    : "按图片、语音、音乐等内容类别统计占用，看得懂再清理"}
              </span>
            </div>
            <div className="menu-right data-inline-actions">
              <button
                type="button"
                className="ui-btn ui-btn-outline py-1 px-3 ts-12"
                onClick={() => void rescanStorageSpace()}
                disabled={spaceScanning || Boolean(busy)}
              >
                {spaceScanning ? <Loader2 size={14} className="animate-spin" /> : spaceStats ? "重新扫描" : "扫描占用"}
              </button>
            </div>
          </div>
          {spaceStats?.map((stat) => (
            <div key={stat.id} className="menu-item data-readonly-item">
              <div className="menu-label-group">
                <span className="menu-label">
                  {stat.label} · {formatBytes(stat.bytes)}{stat.count > 0 ? `（${stat.count} 项）` : ""}
                </span>
                <span className="menu-desc">{stat.description}</span>
              </div>
              <div className="menu-right data-inline-actions">
                <button
                  type="button"
                  className="ui-btn ui-btn-outline py-1 px-3 ts-12"
                  onClick={() => {
                    setSpaceClearRange(30);
                    setSpaceClearPending(stat);
                  }}
                  disabled={Boolean(busy) || spaceScanning || (stat.bytes === 0 && stat.count === 0)}
                >
                  清理
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="data-section">
        <DataSectionTitle>{ios ? "导出与导入" : "Export & Import"}</DataSectionTitle>
        <div className="menu-group">
          <div className="menu-item data-readonly-item">
            <div className="menu-label-group">
              <span className="menu-label">本地导出·不含图片/多媒体</span>
              <span className="menu-desc">仅【本地导出备份文件】生效：去掉壁纸、聊天图、朋友圈图等大文件（保留角色头像），文件更小、导出不卡。云端备份已支持分片上传，会完整备份图片，不受此开关影响。</span>
            </div>
            <span className="menu-right">
              <Toggle checked={cloudConfig.excludeMedia} onChange={(checked) => updateCloud({ excludeMedia: checked })} />
            </span>
          </div>
          <label className="menu-item data-readonly-item data-export-scope">
            <span className="menu-label-group"><span className="menu-label">导出范围</span></span>
            <Select data-picker="inline" aria-label="导出范围" value={exportAppId} onChange={event => setExportAppId(event.target.value)} disabled={Boolean(busy)}>
              <option value="">按模块导出</option>
              <optgroup label="单独导出应用">
                {APP_DATA.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </optgroup>
            </Select>
          </label>
          {exportApp ? (
            <div className="data-chip-panel">
              <p className="menu-desc">只导出「{exportApp.label}」的本地记录，不含独立角色卡、共享媒体库或全局设置。换设备请使用完整备份。</p>
            </div>
          ) : <>
            <div className="menu-item data-readonly-item">
              <div className="menu-label-group">
                <span className="menu-label">导出模块</span>
                <span className="menu-desc">已选择 {selectedExportModules.length} / {PRIMARY_DATA_MODULES.length} 个模块</span>
              </div>
              <div className="menu-right data-inline-actions">
                <button type="button" className="ui-btn ui-btn-outline py-1 px-3 ts-12" onClick={() => setSelectedExportModules(ALL_MODULE_IDS)}>
                  全选
                </button>
                <button type="button" className="ui-btn ui-btn-outline py-1 px-3 ts-12" onClick={() => setSelectedExportModules(getLightModuleIds())}>
                  轻量
                </button>
              </div>
            </div>
            <div className="data-chip-panel">
              <ModuleChipSelector
                items={moduleChipItems}
                selectedIds={selectedExportModules}
                onChange={setSelectedExportModules}
                ariaLabel="选择导出模块"
              />
              <details className="mt-3 text-left ts-12">
                <summary>查看各模块包含的内容</summary>
                {PRIMARY_DATA_MODULES.map(module => (
                  <p key={module.id} className="mt-2"><strong>{module.label}</strong> · {module.description}</p>
                ))}
              </details>
              {selectedExportModules.length < ALL_MODULE_IDS.length && (
                <p className="menu-desc mt-2">
                  本次未选中{PRIMARY_DATA_MODULES.filter(module => !selectedExportModules.includes(module.id)).map(module => module.label).join("、")}。
                  {selectedExportModules.includes("chat") && !selectedExportModules.includes("media") && "部分聊天附件可能无法恢复。"}
                </p>
              )}
            </div>
          </>}
          <div className="data-menu-actions">
            <button type="button" className={`ui-btn ui-btn-primary ${busy === "导出中" ? "is-busy" : ""}`} onClick={() => handleExport(selectedExportModules)} disabled={Boolean(busy)}>
              {busy === "导出中" ? <><Loader2 size={16} className="animate-spin" /> 导出中…</> : <><Download size={16} /> 导出备份</>}
            </button>
            <button type="button" className={`ui-btn ui-btn-outline ${busy === "读取备份" ? "is-busy" : ""}`} onClick={() => fileInputRef.current?.click()} disabled={Boolean(busy)}>
              {busy === "读取备份" ? <><Loader2 size={16} className="animate-spin" /> 读取中…</> : <><Upload size={16} /> 导入备份</>}
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".aiphone,.zip,application/zip"
            className="hidden"
            onChange={(event) => void handleFileSelected(event.target.files?.[0])}
          />
        </div>
      </div>

      <div className="data-section">
        <DataSectionTitle>{ios ? "云端备份" : "Cloud Backup"}</DataSectionTitle>
        <div className="menu-group">
          <div className="menu-item data-readonly-item">
            <DataSettingsIcon icon={CloudUpload} color={BINDING_ACCENTS.api} />
            <div className="menu-label-group">
              <span className="menu-label">备份到你的 Supabase</span>
              <span className="menu-desc">云端备份与恢复</span>
            </div>
          </div>

          <div className="data-cloud-form">
            <div className="flex items-center gap-3">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${isCloudBackupConfigured(cloudConfig) ? "bg-green-500" : "bg-black/20"}`} />
              <span className="menu-label flex-1">{isCloudBackupConfigured(cloudConfig) ? "已部署" : "未部署"}</span>
              <button
                type="button"
                className="ui-btn ui-btn-outline shrink-0 py-1 px-3 ts-12"
                onClick={() => window.dispatchEvent(new CustomEvent("settings-navigate", { detail: { page: "cloud" } }))}
              >
                {isCloudBackupConfigured(cloudConfig) ? "重新部署" : "去部署"}
              </button>
            </div>

            <div className="data-cloud-actions">
              <button
                type="button"
                className={`ui-btn ui-btn-primary ${cloudBackingUp ? "is-busy" : ""}`}
                onClick={() => void runBackupNow()}
                disabled={cloudBackingUp || !isCloudBackupConfigured(cloudConfig)}
              >
                {cloudBackingUp ? <><Loader2 size={16} className="animate-spin" /> 备份中…</> : <><CloudUpload size={16} /> 立即备份</>}
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-outline"
                onClick={() => void openRestore()}
                disabled={cloudBackingUp || !isCloudBackupConfigured(cloudConfig)}
              >
                <CloudDownload size={16} /> {showRestore ? "收起" : "云端恢复"}
              </button>
            </div>

            {cloudBackingUp && cloudProgress && (
              <div className="data-cloud-progress" role="status">
                <div className="data-cloud-progress-track">
                  <div className="data-cloud-progress-fill" style={{ width: `${Math.min(100, Math.round(cloudProgress.percent))}%` }} />
                </div>
                <span className="data-cloud-progress-text">{cloudProgress.detail} · {Math.round(cloudProgress.percent)}%</span>
              </div>
            )}

            {cloudState.lastCreatedAt && (
              <div className="data-cloud-status">
                上次备份：{formatTime(cloudState.lastCreatedAt)}
                {typeof cloudState.lastTotalBytes === "number" ? ` · ${formatBytes(cloudState.lastTotalBytes)}` : ""}
                {cloudState.lastResult === "anomaly" ? " · ⚠️ 待复核（数据异常变小）" : ""}
                {cloudState.lastResult === "skipped" ? " · 无变化已跳过" : ""}
              </div>
            )}
            {cloudState.lastResult === "error" && cloudState.lastError && (
              <div className="data-cloud-result is-err" role="status">
                最近一次云备份失败：{cloudState.lastError}
              </div>
            )}

            {showRestore && (
              <div className="data-cloud-restore">
                <div className="data-cloud-status">恢复会合并写入：同 ID 以云端为准，本机额外数据会保留。</div>
                {busy === "恢复中" ? (
                  <div className="data-cloud-progress" role="status">
                    <div className="data-cloud-progress-track">
                      <div className="data-cloud-progress-fill" style={{ width: `${Math.min(100, Math.round(cloudProgress?.percent ?? 0))}%` }} />
                    </div>
                    <span className="data-cloud-progress-text">
                      {cloudProgress ? `${cloudProgress.detail} · ${Math.round(cloudProgress.percent)}%` : "正在从云端恢复，请稍候…"}
                    </span>
                  </div>
                ) : restoreLoading ? (
                  <div className="data-cloud-status"><Loader2 size={14} className="animate-spin" /> 读取云端备份…</div>
                ) : restoreList.length === 0 ? (
                  <div className="data-cloud-status">云端还没有备份。</div>
                ) : (
                  <ul className="data-cloud-restore-list">
                    {restoreList.map((item) => (
                      <li key={item.name} className="data-cloud-restore-item">
                        <div className="menu-label-group">
                          <span className="menu-label">
                            {formatTime(item.createdAt)}{item.error ? " · 清单损坏" : item.quarantine ? " · 待复核" : ""}
                          </span>
                          <span className="menu-desc">
                            {item.error ?? `${formatBytes(item.totalBytes)} · ${item.totalRecords} 项`}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="ui-btn ui-btn-outline py-1 px-3 ts-12"
                          onClick={() => setRestorePending({ item })}
                          disabled={Boolean(busy) || Boolean(item.error)}
                        >
                          恢复
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="menu-item data-readonly-item">
            <div className="menu-label-group">
              <span className="menu-label">自动备份</span>
              <span className="menu-desc">开启后按间隔在后台静默备份。</span>
            </div>
            <span className="menu-right">
              <Toggle
                checked={cloudConfig.enabled}
                onChange={(checked) => updateCloud({ enabled: checked })}
                disabled={!isCloudBackupConfigured(cloudConfig)}
              />
            </span>
          </div>

          <div className="data-cloud-options">
            <label className="data-cloud-field">
              <span className="menu-desc ml-1">备份间隔</span>
              <Select
                value={String(cloudConfig.intervalHours)}
                onChange={(e) => updateCloud({ intervalHours: Number(e.target.value) })}
                disabled={!cloudConfig.enabled}
              >
                <option value="0.5">每 30 分钟</option>
                <option value="1">每小时</option>
                <option value="6">每 6 小时</option>
                <option value="12">每 12 小时</option>
                <option value="24">每天</option>
              </Select>
            </label>
            <label className="data-cloud-field">
              <span className="menu-desc ml-1">保留份数</span>
              <Select
                value={String(cloudConfig.keepCount)}
                onChange={(e) => updateCloud({ keepCount: Number(e.target.value) })}
                disabled={!cloudConfig.enabled}
              >
                <option value="2">2 份</option>
                <option value="3">3 份</option>
              </Select>
            </label>
          </div>
        </div>
      </div>

      {spaceClearPending && (
        <div className="modal-overlay" data-ui="modal" onClick={() => { if (!busy) setSpaceClearPending(null); }}>
          <div className="modal-dialog data-import-modal" data-ui="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" data-ui="modal-header">
              <h3 className="modal-title">清理{spaceClearPending.label}</h3>
            </div>
            <div className="modal-body" data-ui="modal-body" style={{ textAlign: "left", width: "100%" }}>
              <p className="menu-desc" style={{ marginBottom: 12 }}>
                当前占用 {formatBytes(spaceClearPending.bytes)}（{spaceClearPending.count} 项）。{spaceClearPending.description}
              </p>
              {spaceClearPending.supportsKeepDays ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[
                    { value: 30, label: "清理 30 天前的内容", note: "最近 30 天的保留" },
                    { value: 7, label: "清理 7 天前的内容", note: "最近 7 天的保留" },
                    { value: 0, label: "全部清理", note: "该类内容全部删除" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`ui-btn ${spaceClearRange === option.value ? "ui-btn-primary" : "ui-btn-outline"}`}
                      style={{ width: "100%", justifyContent: "space-between", whiteSpace: "nowrap" }}
                      onClick={() => setSpaceClearRange(option.value)}
                    >
                      <span>{option.label}</span>
                      <span className="ts-12" style={{ opacity: 0.7 }}>{option.note}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="menu-desc">该类别将整体清理。建议先做一次备份。</p>
              )}
            </div>
            <div className="modal-footer" data-ui="modal-footer" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                className="ui-btn ui-btn-danger"
                style={{ width: "100%", whiteSpace: "nowrap" }}
                onClick={() => {
                  const stat = spaceClearPending;
                  setSpaceClearPending(null);
                  void executeStorageClear(stat.id, stat.label, stat.supportsKeepDays ? spaceClearRange : undefined);
                }}
                disabled={Boolean(busy)}
              >
                <Trash2 size={16} /> 确认清理
              </button>
              <button type="button" className="ui-btn ui-btn-outline" style={{ width: "100%", whiteSpace: "nowrap" }} onClick={() => setSpaceClearPending(null)} disabled={Boolean(busy)}>取消</button>
            </div>
          </div>
        </div>
      )}

      {pendingExport && (
        <div className="modal-overlay" data-ui="modal" onClick={() => { if (!exportSaving) setPendingExport(null); }}>
          <div className="modal-dialog data-import-modal" data-ui="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" data-ui="modal-header">
              <h3 className="modal-title">保存备份文件</h3>
            </div>
            <div className="modal-body" data-ui="modal-body" style={{ textAlign: "left", width: "100%" }}>
              <p className="menu-desc" style={{ marginBottom: 12 }}>
                {pendingExport.manifest.modules.length} 个模块 · {formatBytes(pendingExport.manifest.totalBytes)}
                {pendingExport.manifest.mediaExcluded ? " · 不含图片/多媒体" : ""}
                {pendingExport.manifest.dynamicImageDays ? ` · 动态图片最近${pendingExport.manifest.dynamicImageDays}天` : ""}
              </p>
              <p className="menu-desc">
                {isIOSBrowser()
                  ? "iOS 需要从系统分享面板保存备份文件。请点击下方按钮，然后选择“存储到文件”。"
                  : "备份文件已准备好。请点击下方按钮下载文件。"}
              </p>
            </div>
            <div className="modal-footer" data-ui="modal-footer" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button type="button" className="ui-btn ui-btn-primary" style={{ width: "100%", whiteSpace: "nowrap" }} onClick={() => void savePendingExport()} disabled={exportSaving}>
                {exportSaving
                  ? <><Loader2 size={16} className="animate-spin" /> {isIOSBrowser() ? "打开中…" : "下载中…"}</>
                  : isIOSBrowser()
                    ? <><Share2 size={16} /> 分享/保存文件</>
                    : <><Download size={16} /> 下载备份文件</>}
              </button>
              <button type="button" className="ui-btn ui-btn-outline" style={{ width: "100%", whiteSpace: "nowrap" }} onClick={() => setPendingExport(null)} disabled={exportSaving}>取消</button>
            </div>
          </div>
        </div>
      )}

      {pendingImport && (
        <div className="modal-overlay" data-ui="modal" onClick={() => { if (!busy) setPendingImport(null); }}>
          <div className="modal-dialog data-import-modal" data-ui="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" data-ui="modal-header">
              <h3 className="modal-title">导入备份</h3>
            </div>
            <div className="modal-body" data-ui="modal-body" style={{ textAlign: "left", width: "100%" }}>
              <p className="menu-desc" style={{ marginBottom: 12 }}>
                {formatTime(pendingImport.manifest.createdAt)} · {formatBytes(pendingImport.manifest.totalBytes)}
                {pendingImport.manifest.mediaExcluded ? " · 不含图片" : ""}
                {pendingImport.manifest.dynamicImageDays ? ` · 动态图片最近${pendingImport.manifest.dynamicImageDays}天` : ""}
              </p>
              <div className="data-import-selection">
                <span className="menu-desc">选择要导入的{pendingImportIsApp ? "应用" : "模块"}（{selectedImportModules.length} / {pendingImportItems.length}）</span>
                <div className="data-import-selection-actions">
                  <button type="button" className="ui-btn ui-btn-outline" onClick={() => setSelectedImportModules(pendingImportItems.map((item) => item.id))}>全选</button>
                  <button type="button" className="ui-btn ui-btn-outline" onClick={() => setSelectedImportModules([])}>清空</button>
                </div>
              </div>
              <div className="data-chip-panel">
                <ModuleChipSelector
                  items={pendingImportItems}
                  selectedIds={selectedImportModules}
                  onChange={setSelectedImportModules}
                  ariaLabel="选择导入模块"
                />
              </div>
            </div>
            <div className="modal-footer" data-ui="modal-footer" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button type="button" className="ui-btn ui-btn-primary" style={{ width: "100%", whiteSpace: "nowrap" }} onClick={() => handleImport(false)} disabled={Boolean(busy)}>
                {busy === "导入中" ? <Loader2 size={16} className="animate-spin" /> : null} 合并导入
              </button>
              <button type="button" className="ui-btn ui-btn-outline" style={{ width: "100%", whiteSpace: "nowrap" }} onClick={() => handleImport(true)} disabled={Boolean(busy)}>
                {busy === "导入中" ? <Loader2 size={16} className="animate-spin" /> : null} 覆盖导入
              </button>
              <button type="button" className="ui-btn ui-btn-outline" style={{ width: "100%", whiteSpace: "nowrap" }} onClick={() => setPendingImport(null)} disabled={Boolean(busy)}>取消</button>
            </div>
          </div>
        </div>
      )}

      <div className="data-section data-cleanup-section">
        <DataSectionTitle>{ios ? "按模块清理" : "Module Cleanup"}</DataSectionTitle>
        {ios ? (
          <p className="cleanup-note" role="note">
            <AlertTriangle size={15} aria-hidden />
            <span>清理会删除所选模块的本地数据，只能通过备份恢复。请先导出备份。</span>
          </p>
        ) : (
          <div className="data-danger-alert" role="note" aria-label="危险操作提示">
            <span className="data-danger-icon" aria-hidden="true">
              <AlertTriangle size={17} strokeWidth={2.1} />
            </span>
            <div className="data-danger-copy">
              <span>危险操作</span>
              <p>清理会删除所选模块的本地数据。执行前请先导出备份，误删后只能通过备份文件恢复。</p>
            </div>
          </div>
        )}
        <div className="menu-group">
          <div className="menu-item data-readonly-item">
            <DataSettingsIcon icon={Trash2} color="#E5484D" />
            <div className="menu-label-group">
              <span className="menu-label">清理模块</span>
              <span className="menu-desc">已选择 {selectedClearModules.length} / {PRIMARY_DATA_MODULES.length} 个模块{!ios && "，清理前会先尝试备份"}</span>
            </div>
            <div className="menu-right data-inline-actions">
              <button type="button" className="ui-btn ui-btn-outline py-1 px-3 ts-12" onClick={() => setSelectedClearModules([])}>
                {ios ? "取消选择" : "清空"}
              </button>
            </div>
          </div>
          <div className="data-chip-panel">
            <ModuleChipSelector
              items={moduleChipItems}
              selectedIds={selectedClearModules}
              onChange={setSelectedClearModules}
              ariaLabel="选择清理模块"
            />
          </div>
          <div className="data-menu-actions data-menu-actions-single">
            <button type="button" className="ui-btn ui-btn-danger" onClick={handleClearSelected} disabled={Boolean(busy)}>
              <Trash2 size={16} /> 清理选中模块
            </button>
          </div>
        </div>
      </div>

      {confirmRequest && (
        <ConfirmDialog
          title={
            confirmRequest.type === "export"
              ? "确认导出备份？"
              : confirmRequest.type === "import"
                ? confirmRequest.overwrite ? "确认覆盖导入？" : "确认合并导入？"
                : confirmRequest.type === "media-maintenance"
                  ? "确认立即清理媒体？"
                  : confirmRequest.type === "orphan-theme"
                    ? "确认清理未引用主题素材？"
                    : "确认清理模块？"
          }
          message={
            confirmRequest.type === "export"
              ? `将导出「${confirmRequest.labels}」。${cloudConfig.excludeMedia ? "本次不包含图片/多媒体。" : confirmRequest.dynamicImageDays ? `聊天与朋友圈动态图片仅包含最近${confirmRequest.dynamicImageDays}天，头像与主题资源完整保留。` : "包含所选范围内的图片和多媒体。"}是否继续？`
              : confirmRequest.type === "import"
                ? confirmRequest.overwrite
                  ? confirmRequest.standaloneApp
                    ? `仅完整覆盖「${confirmRequest.labels}」这一个应用。该应用中备份没有的本机数据会删除，其他应用及公共数据不会覆盖。备份中主动排除的媒体不会恢复。建议先备份本机数据。是否继续？`
                    : `将导入「${confirmRequest.labels}」。同一条记录以备份为准。整张列表若存为一条记录，本机新增的列表项可能丢失；其他未包含的记录保留。建议先备份本机数据。是否继续？`
                  : `将合并导入「${confirmRequest.labels}」。查手机可合并同一快照内能安全识别的历史，本机冲突内容保留。其他数据中，缺少的记录会补入，部分列表会用备份替换同 ID 的整项。建议先备份本机数据。是否继续？`
                : confirmRequest.type === "media-maintenance"
                  ? "将按规则压缩/清理过期动态媒体：4 天以上压缩图片，7 天以上清理聊天图片、朋友圈/小红书真实图和本地音乐，并清理确定无引用的旧主题素材。壁纸、图标、dock、字体等仍在引用的常驻资源不会删除。是否继续？"
                  : confirmRequest.type === "orphan-theme"
                    ? "将扫描当前仍被引用的主题素材，只删除确定无引用的旧图片、旧字体、旧 dock、旧图标皮肤等素材。是否继续？"
                    : `清理 ${confirmRequest.labels} 会删除对应数据。建议先备份。是否继续？`
          }
          icon={confirmRequest.type === "export" ? Download : confirmRequest.type === "import" ? Upload : confirmRequest.type === "media-maintenance" ? Archive : AlertTriangle}
          variant={confirmRequest.type === "clear" || confirmRequest.type === "media-maintenance" || confirmRequest.type === "orphan-theme" || (confirmRequest.type === "import" && confirmRequest.overwrite) ? "danger" : "action"}
          confirmLabel={
            confirmRequest.type === "export"
              ? "确认导出"
              : confirmRequest.type === "import"
                ? confirmRequest.overwrite ? "确认覆盖" : "确认导入"
                : confirmRequest.type === "media-maintenance"
                  ? "立即执行"
                  : "确认清理"
          }
          onConfirm={handleConfirmRequest}
          onCancel={() => setConfirmRequest(null)}
        />
      )}

      {restorePending && (
        <ConfirmDialog
          title="确认从云端恢复？"
          message={`将把 ${formatTime(restorePending.item.createdAt)} 这份云端备份合并到本机数据；本机没有的数据会新增，同 ID 数据以云端为准，本机额外数据会保留。建议先「立即备份」当前数据。是否继续？`}
          icon={CloudDownload}
          variant="action"
          confirmLabel="确认恢复"
          onConfirm={() => { const pending = restorePending; setRestorePending(null); if (pending) void confirmRestore(pending); }}
          onCancel={() => setRestorePending(null)}
        />
      )}

      {/* 不给遮罩挂 onClick：这条必须让用户显式选一个，误触关掉就等于没提示过。 */}
      {restartNotice && (
        <div className="modal-overlay" data-ui="modal">
          <div className="modal-dialog" data-ui="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" data-ui="modal-header">
              <div className="ui-icon-circle"><RotateCcw size={20} /></div>
              <h3 className="modal-title">{restartNotice.title}</h3>
            </div>
            <div className="modal-body" data-ui="modal-body" style={{ textAlign: "left", width: "100%" }}>
              <p style={{ whiteSpace: "pre-line" }}>{buildRestartMessage(restartNotice.summary)}</p>
            </div>
            <div className="modal-footer" data-ui="modal-footer" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                className="ui-btn ui-btn-primary"
                style={{ width: "100%", whiteSpace: "nowrap" }}
                onClick={() => window.location.reload()}
              >
                <RotateCcw size={16} /> 立即重启
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
