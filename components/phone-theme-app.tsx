"use client";
import { SystemStylePicker } from "./ui/system-style-picker";
import { PhoneLockSettings } from "@/components/chat/phone-lock-settings";
import {glassMaterialFill} from "@/lib/glass-material";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEventHandler, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AppWindow,
  Bookmark,
  Check,
  ChevronRight,
  CheckCircle2,
  Code2,
  Download,
  LayoutGrid,
  Layers,
  LockKeyhole,
  PaintBucket,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  Type,
  Upload,
  Wallpaper,
  type LucideIcon,
} from "lucide-react";
import CSSSchemeBar from "@/components/ui/css-scheme-picker";
import styles from "./phone-theme-app.module.css";
import { GlassIcon } from "@/components/ui/glass-icon";
import { NativeSettingsContext, useIOSControls, useNativeSettings } from "@/lib/system-style";
import { DEFAULT_THEME_PROFILE, normalizeThemeProfile, resolveActiveIconSkins, resolveThemeAppearance, captureThemeAppearance, type ThemeProfile } from "@/lib/theme-types";
import type { DesktopIconId, IconId } from "@/lib/desktop-config";
import { ICONS } from "@/lib/desktop-config";
import type { DesktopFolderMap, DesktopIconLayout } from "@/lib/desktop-layout-storage";
import { CUSTOM_APPS_UPDATED_EVENT, loadInstalledCustomApps } from "@/lib/custom-app-storage";
import { toCustomAppIconId, type InstalledCustomApp } from "@/lib/custom-app-types";
import { PageShell } from "@/components/ui/page-shell";
import { readPwaDisplayPreference, writePwaDisplayPreference, type PwaDisplayPreference } from "@/lib/pwa-display-mode";
import { readShellModeOverride, writeShellModeOverride, shellChannel, type ShellModeOverride } from "@/lib/mobile-shell";
import {
  normalizeDesktopGrid,
  type DesktopGridConfig,
  WIDGET_CATALOG,
  type WidgetInstance,
  type WidgetType,
} from "@/lib/widget-types";
import {
  loadDIYTemplates,
  saveDIYTemplates,
} from "@/lib/widget-storage";
import { WidgetRenderer } from "@/components/widgets/widget-renderer";
import { IconGlyph } from "@/components/icon-glyph";
import {
  saveThemeAssetFromBlob,
  deleteThemeAsset,
  getThemeAssetMap,
  describeAssetSaveError,
} from "@/lib/theme-storage";
import { BINDING_ACCENTS } from "@/lib/ui-accent-colors";
import { ConfirmDialog, ContentDialog } from "@/components/ui/modal";
import type { DIYWidgetTemplate } from "@/lib/widget-types";
import { DIYWidgetEditor } from "@/components/widgets/diy-widget-editor";
import {
  createThemePackageBlob,
  installThemePackageFile,
  resetThemePackageState,
} from "@/lib/theme-package";
import {
  deleteThemePreset,
  readThemePresets,
  saveThemePreset,
  THEME_PRESET_LIMIT,
  type ThemePreset,
} from "@/lib/theme-preset-storage";

type ThemeSection =
  | "menu"
  | "palette"
  | "wallpaper"
  | "icons"
  | "widgets"
  | "case"
  | "text"
  | "css"
  | "lock";

type ThemeMenuItemSection = Exclude<ThemeSection, "menu"> | "presets" | "transfer" | "reset";
type WallpaperSliderField = "wallpaperOpacity" | "wallpaperBlur" | "wallpaperScale" | "wallpaperX" | "wallpaperY";

type PhoneThemeAppProps = {
  draft: ThemeProfile;
  effectiveAppearance: "day" | "night";
  onDraftChange: (next: ThemeProfile) => void;
  onApply: (next: ThemeProfile) => Promise<void> | void;
  onClose: () => void;
  onNotice: (text: string) => void;
  widgets: WidgetInstance[];
  onWidgetsChange: (next: WidgetInstance[]) => void;
  onDesktopThemeChange: (next: {
    widgets: WidgetInstance[];
    iconLayout: DesktopIconLayout;
    dock?: DesktopIconId[];
    folders?: DesktopFolderMap;
    themeProfile?: ThemeProfile;
  }) => void;
  pageIcons: DesktopIconLayout;
  iconSkins: Record<string, string | null>;
  wallpaperStyle?: CSSProperties;
};

const APPEARANCES = [
  {key:"day",label:"日间"},
  {key:"night",label:"夜间"},
  {key:"system",label:"跟随系统"},
] as const;
const DESIGN_SECTIONS = [
  {section:"palette",icon:PaintBucket,label:"主题色",desc:"调色板预设"},
  {section:"wallpaper",icon:Wallpaper,label:"壁纸",desc:"桌面背景"},
  {section:"icons",icon:LayoutGrid,label:"图标",desc:"应用图标"},
  {section:"widgets",icon:AppWindow,label:"桌面组件",desc:"小组件"},
] as const;

function AppearanceThumbnail({ mode }: { mode: typeof APPEARANCES[number]["key"] }) {
  return <span className={styles.thumbnail} data-mode={mode} aria-hidden="true">
    <span className={styles.thumbnailStatus}><i/><i/></span>
    <span className={styles.thumbnailHeading}/>
    <span className={styles.thumbnailRows}><i/><i/><i/></span>
    <span className={styles.thumbnailRows}><i/><i/></span>
    <span className={styles.thumbnailHome}/>
  </span>;
}

function ThemeGroup({ title, children }: { title: string; children: ReactNode }) {
  return <section className={styles.group} aria-label={title}>
    <h2>{title}</h2><div className={styles.groupSurface}>{children}</div>
  </section>;
}

function ThemeRowContent({icon:Icon,label,desc,children,navigate}: {
  icon:LucideIcon;label:string;desc?:string;children?:ReactNode;navigate?:boolean;
}) {
  return <>
    <span className={styles.rowIcon}><Icon size={19} strokeWidth={1.65} aria-hidden="true"/></span>
    <span className={styles.rowLabel}><span>{label}</span>{desc&&<small>{desc}</small>}</span>
    {children}
    {navigate&&<ChevronRight className={styles.chevron} size={16} aria-hidden="true"/>}
  </>;
}

function ThemeAction({icon,label,desc,item,variant,navigate=true,onClick}: {
  icon:LucideIcon;label:string;desc?:string;item?:ThemeSection;variant?:"danger";navigate?:boolean;onClick:MouseEventHandler<HTMLButtonElement>;
}) {
  return <button type="button" className={styles.row} data-list-item={item} data-variant={variant} onClick={onClick}>
    <ThemeRowContent icon={icon} label={label} desc={desc} navigate={navigate}/>
  </button>;
}

function ThemeSwitch({icon,label,checked,onChange}: {
  icon:LucideIcon;label:string;checked:boolean;onChange:(next:boolean)=>void;
}) {
  return <label className={styles.row}>
    <ThemeRowContent icon={icon} label={label}>
      <span className={styles.switchControl}>
        <input type="checkbox" role="switch" checked={checked} onChange={event=>onChange(event.currentTarget.checked)}/>
        <span aria-hidden="true"/>
      </span>
    </ThemeRowContent>
  </label>;
}
function IconChevronRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

function IconPalette() {
  return <PaintBucket size={22} strokeWidth={1.75} />;
}

function IconWallpaper() {
  return <Wallpaper size={22} strokeWidth={1.75} />;
}

function IconGrid() {
  return <LayoutGrid size={22} strokeWidth={1.75} />;
}

function IconWidgets() {
  return <AppWindow size={22} strokeWidth={1.75} />;
}

function IconCase() {
  return <Smartphone size={22} strokeWidth={1.75} />;
}

function IconCode() {
  return <Code2 size={22} strokeWidth={1.75} />;
}

function IconTransfer() {
  return <Download size={22} strokeWidth={1.75} />;
}

function IconPresets() {
  return <Bookmark size={22} strokeWidth={1.75} />;
}

function IconReset() {
  return <RotateCcw size={22} strokeWidth={1.75} />;
}

const MENU_ITEMS: Array<{
  section: ThemeMenuItemSection;
  icon: () => React.JSX.Element;
  /** 菜单里用的玻璃图标名，见 assets/glass-icons/ */
  glass: string;
  label: string;
  desc?: string;
  color?: string;
  glow?: string;
}> = [
  { section: "palette", icon: IconPalette, label: "主题色", desc: "调色板预设", color: BINDING_ACCENTS.preset, glow: `color-mix(in srgb, ${BINDING_ACCENTS.preset} 35%, transparent)`, glass: "palette" },
  { section: "wallpaper", icon: IconWallpaper, label: "壁纸", desc: "桌面背景", color: BINDING_ACCENTS.api, glow: `color-mix(in srgb, ${BINDING_ACCENTS.api} 35%, transparent)`, glass: "wallpaper" },
  { section: "icons", icon: IconGrid, label: "图标", desc: "应用图标", color: BINDING_ACCENTS.regex, glow: `color-mix(in srgb, ${BINDING_ACCENTS.regex} 35%, transparent)`, glass: "icons" },
  { section: "widgets", icon: IconWidgets, label: "桌面组件", desc: "小组件", color: BINDING_ACCENTS.voice, glow: `color-mix(in srgb, ${BINDING_ACCENTS.voice} 35%, transparent)`, glass: "widgets" },
  { section: "case", icon: IconCase, label: "状态栏", color: BINDING_ACCENTS.memory, glass: "status-bar" },
  { section: "css", icon: IconCode, label: "CSS 变量", desc: "当前配置的样式变量", color: BINDING_ACCENTS.embedding, glow: `color-mix(in srgb, ${BINDING_ACCENTS.embedding} 35%, transparent)`, glass: "css" },
  { section: "presets", icon: IconPresets, label: "主题预设", desc: "保存、切换与管理", color: BINDING_ACCENTS.preset, glow: `color-mix(in srgb, ${BINDING_ACCENTS.preset} 35%, transparent)`, glass: "theme-transfer" },
  { section: "transfer", icon: IconTransfer, label: "主题导入 / 导出", desc: "备份与迁移", color: BINDING_ACCENTS.api, glow: `color-mix(in srgb, ${BINDING_ACCENTS.api} 35%, transparent)`, glass: "theme-transfer" },
  { section: "reset", icon: IconReset, label: "恢复默认", desc: "重置外观", color: BINDING_ACCENTS.regex, glow: `color-mix(in srgb, ${BINDING_ACCENTS.regex} 30%, transparent)`, glass: "theme-reset" },
];

const menuIconStyle = (color?: string): CSSProperties => ({
  "--icon-color": color ?? "var(--c-icon)",
} as CSSProperties);

const SECTION_TITLES: Record<Exclude<ThemeSection, "menu">, string> = {
  palette: "\u4E3B\u9898\u8272",
  wallpaper: "\u58C1\u7EB8",
  icons: "\u56FE\u6807",
  widgets: "\u684C\u9762\u7EC4\u4EF6",
  case: "\u624B\u673A\u58F3",
  text: "\u6587\u5B57",
  css: "CSS \u53D8\u91CF",
  lock: "手机锁屏",
};

const THEME_SECTIONS = new Set<string>(["menu", "palette", "wallpaper", "icons", "widgets", "case", "text", "css", "lock"]);

function isThemeSection(value: string): value is ThemeSection {
  return THEME_SECTIONS.has(value);
}

function ThemeGlassPreview({draft,night}:{draft:ThemeProfile;night:boolean}){
 const previewRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const root=previewRef.current;if(!root)return;
  const update=()=>{
   const box=root.getBoundingClientRect();if(!box.width||!root.offsetWidth)return;
   const scale=box.width/root.offsetWidth;
   root.querySelectorAll<HTMLElement>(".theme-glass-sampled-wall").forEach(layer=>{
    const surface=layer.parentElement!.getBoundingClientRect();
    Object.assign(layer.style,{width:`${root.offsetWidth}px`,height:`${root.offsetHeight}px`,left:`${(box.left-surface.left)/scale}px`,top:`${(box.top-surface.top)/scale}px`});
   });
  };
  update();const observer=new ResizeObserver(update);observer.observe(root);
  root.querySelectorAll(".theme-glass-surface").forEach(surface=>observer.observe(surface));
  return()=>observer.disconnect();
 },[]);
 const [url,setUrl]=useState<string|null>(null);
 useEffect(()=>{let alive=true;setUrl(null);const id=draft.wallpaperAssetId;if(id)void getThemeAssetMap([id]).then(map=>{if(alive)setUrl(map[id]||null)}).catch(()=>{});return()=>{alive=false}},[draft.wallpaperAssetId]);
 const vars:Record<string,string>={
  "--theme-preview-wall-blur":`${draft.wallpaperBlur||0}px`,"--widget-glass-tint":"20%","--widget-glass-blur":"22px","--widget-glass-saturation":"160%","--widget-glass-highlight":".25","--widget-glass-edge":"1px",
  "--c-home-card":night?"rgba(24,26,32,.75)":"rgba(255,255,255,.01)",
  "--c-home-text":night?"rgba(255,255,255,.92)":"rgba(0,0,0,.65)",
  "--c-home-border":night?"rgba(255,255,255,.12)":"rgba(0,0,0,.06)",
  "--c-home-pink":"rgba(255,160,175,.5)","--c-desktop-icon":"#ffffff",
  "--desktop-shadow-strength":draft.cssOverrides["--desktop-global-shadow"]||(draft.enableGlobalShadows?".5":"0")
 };
 const mask=Number((1-(draft.wallpaperOpacity??1)).toFixed(3));
 const previewWallpaper:CSSProperties={...(url?{backgroundColor:"#ffffff",
  backgroundImage:`linear-gradient(rgba(255,255,255,${mask}),rgba(255,255,255,${mask})),url("${url}")`,
  backgroundPosition:`${draft.wallpaperX??50}% ${draft.wallpaperY??50}%`,
  backgroundSize:draft.wallpaperScale!==100?`${draft.wallpaperScale??100}%`:"cover",
  filter:draft.wallpaperBlur?`blur(${draft.wallpaperBlur}px)`:undefined,
  inset:draft.wallpaperBlur?`${-2*draft.wallpaperBlur}px`:undefined
 }:{backgroundImage:"radial-gradient(circle at 15% 20%,#f5ae81 0 12%,transparent 40%),radial-gradient(circle at 80% 15%,#8e72bd 0 16%,transparent 44%),repeating-linear-gradient(125deg,#429ba5 0 18px,#a8d6be 18px 36px,#e9bf9a 36px 54px)"})};
 vars["--widget-glass-fill"]=glassMaterialFill(draft.cssOverrides,night)||"color-mix(in srgb,var(--c-home-card) var(--widget-glass-tint,20%),transparent)";
 for(const key of ["--widget-glass-tint","--widget-glass-blur","--widget-glass-saturation","--widget-glass-highlight","--widget-glass-edge","--c-home-card","--c-home-text","--c-home-pink","--c-home-border","--c-desktop-icon","--desktop-shadow-strength"])if(draft.cssOverrides[key])vars[key]=draft.cssOverrides[key];
 const sampleWall=<span aria-hidden="true" className="theme-glass-sampled-wall" style={previewWallpaper}/>;
 return <div ref={previewRef} className="theme-glass-preview" style={vars as CSSProperties}>
   <div className="theme-glass-preview-wall" style={previewWallpaper}/>
   <div className="theme-glass-preview-row">
    <div className="widget-glass"><div className="theme-glass-sample-card theme-glass-surface"><span className="theme-glass-sample-cover"><svg viewBox="0 0 32 32" width="24" height="24" fill="currentColor"><path d="M11 8.5 25 5v15.5a4.5 4.5 0 1 1-2.5-3.6V11l-9 2.25V24a4.5 4.5 0 1 1-2.5-3.6Z"/></svg></span><span><strong>小组件</strong><small>玻璃材质</small><i/></span>{sampleWall}</div></div>
    <div className="theme-glass-sample-icon"><div className="icon-glyph-box theme-glass-surface"><AppWindow size={22}/>{sampleWall}</div><small>图标</small></div>
    <div className="theme-glass-sample-icon"><div className="icon-glyph-box theme-glass-sample-folder theme-glass-surface">{[0,1,2,3].map(i=><i className="folder-mini" key={i}/>)}{sampleWall}</div><small>文件夹</small></div>
   </div>
   <div className="dock theme-glass-sample-dock theme-glass-surface">{[0,1,2,3].map(i=><span className="icon-glyph-box" key={i}><span className="theme-glass-sample-dot"/></span>)}{sampleWall}</div>
   {!url&&<small className="theme-glass-preview-note">{draft.wallpaperAssetId?"壁纸读取中或暂不可用，当前使用示意背景":"未设置壁纸，当前使用示意背景"}</small>}
 </div>;
}
export function PhoneThemeApp({
  draft: rootDraft,
  effectiveAppearance,
  onDraftChange: onRootDraftChange,
  onApply: onRootApply,
  onClose,
  onNotice,
  widgets,
  onWidgetsChange,
  onDesktopThemeChange,
  pageIcons,
  iconSkins,
  wallpaperStyle,
}: PhoneThemeAppProps) {
  const ios = useIOSControls();
  const editingNight = effectiveAppearance === "night";
  const draft = useMemo(() => resolveThemeAppearance(rootDraft, editingNight), [rootDraft, editingNight]);
  const mergeEdit = useCallback((next: ThemeProfile): ThemeProfile => {
    if (!editingNight) return next;
    return {
      ...rootDraft,
      nightAppearance: captureThemeAppearance(next),
      // The library is shared; only the selected wallpaper belongs to this appearance.
      wallpaperLibrary: next.wallpaperLibrary,
    };
  }, [rootDraft, editingNight]);
  const onDraftChange = useCallback((next: ThemeProfile) => onRootDraftChange(mergeEdit(next)), [onRootDraftChange, mergeEdit]);
  const onApply = useCallback((next: ThemeProfile) => onRootApply(mergeEdit(next)), [onRootApply, mergeEdit]);
  const [section, setSection] = useState<ThemeSection>(() => {
    if (typeof window !== "undefined") {
      const pending = sessionStorage.getItem("mascot-theme-section");
      if (pending) {
        sessionStorage.removeItem("mascot-theme-section");
        return isThemeSection(pending) ? pending : "menu";
      }
    }
    return "menu";
  });
  const applyGlobal = (next: ThemeProfile) => {
    onRootDraftChange(next);
    return onRootApply(next);
  };
  const gridConfig = normalizeDesktopGrid(rootDraft.desktopGrid);
  const changeDesktopGrid = async (patch: Partial<DesktopGridConfig>) => {
    const next = {...rootDraft, desktopGrid: normalizeDesktopGrid({...gridConfig, ...patch})};
    try { await onRootApply(next); onRootDraftChange(next); }
    catch(error) { onNotice(error instanceof Error ? error.message : "桌面布局调整失败"); }
  };
  const [showStatusBarAdjust, setShowStatusBarAdjust] = useState(false);
  const [showShellMode, setShowShellMode] = useState(false);
  const [shellMode, setShellMode] = useState<ShellModeOverride>("auto");
  // 屏幕形态：未设置偏好时展示渠道默认挡位（beta=标准 / stable=沉浸全屏）
  const [screenPref, setScreenPref] = useState<PwaDisplayPreference>("fullscreen");
  const [showTextAdjust, setShowTextAdjust] = useState(false);
  const [showThemeTransfer, setShowThemeTransfer] = useState(false);
  const [themeTransferBusy, setThemeTransferBusy] = useState(false);
  const [showThemePresets, setShowThemePresets] = useState(false);
  const [themePresets, setThemePresets] = useState<ThemePreset[]>([]);
  const [presetName, setPresetName] = useState("");
  const [presetBusyId, setPresetBusyId] = useState<string | null>(null);
  const [presetPendingDelete, setPresetPendingDelete] = useState<ThemePreset | null>(null);
  const [confirmThemeReset, setConfirmThemeReset] = useState<"night" | "all" | null>(null);
  const scrollBody = useRef<HTMLDivElement>(null);
  const menuScrollTop = useRef(0);
  useLayoutEffect(() => {
    if (scrollBody.current) scrollBody.current.scrollTop = section === "menu" ? (ios ? menuScrollTop.current : scrollBody.current.scrollTop) : 0;
  }, [section, ios]);
  function openSection(next: Exclude<ThemeSection, "menu">) {
    menuScrollTop.current = scrollBody.current?.scrollTop ?? 0;
    setSection(next);
  }
  const resetOrigin = useRef<{ body: HTMLDivElement; trigger: HTMLButtonElement; scrollTop: number } | null>(null);
  const restoreResetOrigin = useRef(false);
  function openThemeReset(trigger: HTMLButtonElement, target: "night" | "all") {
    const body = scrollBody.current;
    resetOrigin.current = body ? { body, trigger, scrollTop: body.scrollTop } : null;
    setConfirmThemeReset(target);
  }
  function cancelThemeReset() {
    if (themeTransferBusy) return;
    restoreResetOrigin.current = true;
    setConfirmThemeReset(null);
  }
  useLayoutEffect(() => {
    if (confirmThemeReset || !restoreResetOrigin.current) return;
    restoreResetOrigin.current = false;
    const origin = resetOrigin.current;
    resetOrigin.current = null;
    if (!origin || origin.body !== scrollBody.current || !origin.body.isConnected) return;
    if (origin.trigger.isConnected) origin.trigger.focus({ preventScroll: true });
    if (origin.body.scrollTop !== origin.scrollTop) origin.body.scrollTop = origin.scrollTop;
  }, [confirmThemeReset]);
  const importFileRef = useRef<HTMLInputElement>(null);
  const statusBarTop = Number(rootDraft.cssOverrides["--status-bar-top"]?.replace("px", "") || "12");
  const islandHidden = rootDraft.cssOverrides["--status-island-visibility"] === "hidden";

  const openThemePresets = useCallback(() => {
    setThemePresets(readThemePresets());
    setPresetName(draft.name === "默认主题" ? "" : draft.name);
    setShowThemePresets(true);
  }, [draft.name]);

  const handleSaveThemePreset = useCallback(() => {
    try {
      const saved = saveThemePreset(presetName, {
        themeProfile: rootDraft,
        iconLayout: pageIcons,
        widgets,
      });
      setThemePresets(readThemePresets());
      setPresetName(saved.name);
      onNotice(`已保存主题预设「${saved.name}」`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "主题预设保存失败");
    }
  }, [rootDraft, onNotice, pageIcons, presetName, widgets]);

  const handleApplyThemePreset = useCallback(async (preset: ThemePreset) => {
    setPresetBusyId(preset.id);
    try {
      const nextThemeProfile = normalizeThemeProfile({
        ...preset.themeProfile,
        nightAppearance: preset.themeProfile.nightAppearance ?? rootDraft.nightAppearance,
        cssOverrides: {...preset.themeProfile.cssOverrides, "--phone-appearance": rootDraft.cssOverrides["--phone-appearance"] || "day"},
        // 壁纸库是用户的公共素材库，不应因为切换预设而丢掉其他已上传壁纸。
        wallpaperLibrary: Array.from(new Set([
          ...draft.wallpaperLibrary,
          ...preset.themeProfile.wallpaperLibrary,
        ])),
      });
      onDesktopThemeChange({
        widgets: preset.widgets,
        iconLayout: preset.iconLayout,
        dock: preset.dock,
        folders: preset.folders,
        themeProfile: nextThemeProfile,
      });
      await onRootApply(nextThemeProfile);
      onRootDraftChange(nextThemeProfile);
      setShowThemePresets(false);
      onNotice(`已切换到主题预设「${preset.name}」`);
    } catch (error) {
      console.error(error);
      onNotice(error instanceof Error ? error.message : "主题预设应用失败");
    } finally {
      setPresetBusyId(null);
    }
  }, [draft.wallpaperLibrary, rootDraft, onRootApply, onDesktopThemeChange, onRootDraftChange, onNotice]);

  const handleDeleteThemePreset = useCallback(() => {
    if (!presetPendingDelete) return;
    deleteThemePreset(presetPendingDelete.id);
    setThemePresets(readThemePresets());
    onNotice(`已删除主题预设「${presetPendingDelete.name}」，当前外观不受影响`);
    setPresetPendingDelete(null);
  }, [onNotice, presetPendingDelete]);

  const handleExportTheme = useCallback(async () => {
    setThemeTransferBusy(true);
    try {
      const result = await createThemePackageBlob({
        themeProfile: rootDraft,
        iconLayout: pageIcons,
        widgets
      });
      const { downloadFile } = await import("@/lib/download-utils");
      await downloadFile(result.blob, result.fileName);
      setShowThemeTransfer(false);
      onNotice(`已导出主题包：${result.summary.assetCount} 个资源，${result.summary.widgetCount} 个桌面组件。`);
    } catch (error) {
      console.error(error);
      onNotice(error instanceof Error ? error.message : "主题导出失败");
    } finally {
      setThemeTransferBusy(false);
    }
  }, [rootDraft, onNotice, pageIcons, widgets]);

  const handleImportFileChange = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setThemeTransferBusy(true);
    try {
      const result = await installThemePackageFile(file);
      onDesktopThemeChange({ widgets: result.widgets, iconLayout: result.iconLayout, dock: result.dock, folders: result.folders, themeProfile: result.themeProfile });
      await onRootApply(result.themeProfile);
      onRootDraftChange(result.themeProfile);
      setShowThemeTransfer(false);
      onNotice(`已导入主题包：${result.summary.assetCount} 个资源，${result.summary.widgetCount} 个桌面组件。`);
    } catch (error) {
      console.error(error);
      onNotice(error instanceof Error ? error.message : "主题导入失败");
    } finally {
      setThemeTransferBusy(false);
    }
  }, [onRootApply, onDesktopThemeChange, onRootDraftChange, onNotice]);

  async function handleResetTheme() {
    if (!confirmThemeReset || themeTransferBusy) return;
    setThemeTransferBusy(true);
    try {
      if (confirmThemeReset === "night") {
        // An explicit default profile does not inherit customized day values.
        const next = { ...rootDraft, nightAppearance: captureThemeAppearance(DEFAULT_THEME_PROFILE) };
        await onRootApply(next);
        onRootDraftChange(next);
        onNotice("已恢复夜间默认，日间设置不变。");
      } else {
        const result = await resetThemePackageState();
        onDesktopThemeChange({ widgets: result.widgets, iconLayout: result.iconLayout, dock: result.dock, folders: result.folders, themeProfile: result.themeProfile });
        await onRootApply(result.themeProfile);
        onRootDraftChange(result.themeProfile);
        onNotice("已恢复默认外观，壁纸库、自定义组件和自定义 App 已保留。");
      }
      restoreResetOrigin.current = true;
      setConfirmThemeReset(null);
    } catch (error) {
      console.error(error);
      onNotice(error instanceof Error ? error.message : "恢复默认失败");
    } finally {
      setThemeTransferBusy(false);
    }
  }

  function handleBack() {
    if (section === "menu") {
      onClose();
    } else {
      setSection("menu");
    }
  }

  const title = section === "menu" ? ios ? "" : "\u5916\u89C2" : SECTION_TITLES[section];
  const desktopIconScale = Math.max(70, Math.min(120, Math.round((Number(rootDraft.cssOverrides["--desktop-app-icon-scale"]) || 1) * 100)));

  return (
    <NativeSettingsContext.Provider value={ios}>
    <PageShell largeTitleKey={ios ? section : undefined} title={title} onBack={handleBack} bodyRef={scrollBody} className={ios ? styles.shell : undefined}>
        {section === "menu" && ios ? (
          <section className={styles.menu} aria-label="主题">
            <header className={styles.heading}><h1>主题</h1></header>

            <ThemeGroup title="显示与外观">
              <div className={styles.appearances} role="group" aria-label="显示模式">
                {APPEARANCES.map(({ key, label }) => {
                  const selected = (rootDraft.cssOverrides["--phone-appearance"] || "day") === key;
                  return (
                    <button key={key} type="button" aria-pressed={selected} className={styles.appearance} onClick={() => {
                      if (selected) return;
                      const next = { ...rootDraft, cssOverrides: { ...rootDraft.cssOverrides, "--phone-appearance": key } };
                      void applyGlobal(next);
                    }}>
                      <AppearanceThumbnail mode={key} />
                      <span className={styles.appearanceLabel}>{label}</span>
                      <span className={styles.selectionMark} aria-hidden="true">{selected && <Check size={12} strokeWidth={2.7}/>}</span>
                    </button>
                  );
                })}
              </div>
              <SystemStylePicker rowStyles={styles} />
              <details className={styles.material}>
                <summary className={styles.row}>
                  <ThemeRowContent icon={Layers} label="玻璃材质" desc="实时预览与细节调整" navigate />
                </summary>
                <div className={styles.materialContent}>
                  <ThemeGlassPreview draft={draft} night={editingNight}/>
                  <p className={styles.caption}>实时预览 · {editingNight ? "夜间" : "日间"}</p>
                  {[
                    {key:"--widget-glass-tint",label:"底色不透明度",min:0,max:80,initial:20,unit:"%"},
                    {key:"--widget-glass-blur",label:"背景模糊",min:0,max:30,initial:22,unit:"px"},
                    {key:"--widget-glass-saturation",label:"背景饱和度",min:100,max:200,initial:160,unit:"%"},
                    {key:"--widget-glass-highlight",label:"边缘高光",min:0,max:100,initial:25,unit:"%"},
                    {key:"--widget-glass-edge",label:"边缘宽度",min:0,max:2,initial:1,unit:"px"},
                  ].map(item=>{
                    const stored=parseFloat(draft.cssOverrides[item.key]??"");
                    const value=Number.isFinite(stored)?Math.min(item.max,Math.max(item.min,item.key.endsWith("-highlight")?stored*100:stored)):item.initial;
                    return <label key={item.key} className={styles.materialSlider}>
                      <span><span>{item.label}</span><span>{Math.round(value)}{item.unit}</span></span>
                      <input className="ui-slider w-full" aria-label={item.label} type="range" min={item.min} max={item.max} step={1} value={value} onChange={e=>{
                        const n=Number(e.target.value);
                        const next={...draft,cssOverrides:{...draft.cssOverrides,[item.key]:item.key.endsWith("-highlight")?String(n/100):n+item.unit}};
                        onDraftChange(next);
                      }}/>
                    </label>;
                  })}
                  <div className={styles.materialActions}>
                    <button type="button" onClick={()=>{
                      const cssOverrides={...draft.cssOverrides};
                      for(const key of ["--widget-glass-tint","--widget-glass-blur","--widget-glass-saturation","--widget-glass-highlight","--widget-glass-edge"])delete cssOverrides[key];
                      const next={...draft,cssOverrides};onDraftChange(next);void onApply(next);
                    }}>重置玻璃材质</button>
                    <button type="button" onClick={()=>{void onApply(draft);onNotice("玻璃材质已保存");}}>保存材质</button>
                  </div>
                  <p className={styles.caption}>适用于玻璃模式的小组件、图标外罩、文件夹和 Dock。透明样式和自定义皮肤不变。</p>
                </div>
              </details>
              {DESIGN_SECTIONS.map(item => (
                <ThemeAction key={item.section} item={item.section} icon={item.icon} label={item.label} desc={item.desc} onClick={()=>openSection(item.section)}/>
              ))}
            </ThemeGroup>

            <ThemeGroup title="桌面">
              <div className={styles.row}>
                <ThemeRowContent icon={LayoutGrid} label="桌面行列">
                  <div className={styles.selects}>
                    <select data-picker="inline" aria-label="桌面列数" value={gridConfig.cols} onChange={e=>void changeDesktopGrid({cols:Number(e.target.value)})}>{[3,4,5].map(n=><option key={n} value={n}>{n} 列</option>)}</select>
                    <select data-picker="inline" aria-label="桌面行数" value={gridConfig.rows} onChange={e=>void changeDesktopGrid({rows:Number(e.target.value)})}>{[4,5,6,7].map(n=><option key={n} value={n}>{n} 行</option>)}</select>
                  </div>
                </ThemeRowContent>
              </div>
              <label className={styles.row}>
                <ThemeRowContent icon={LayoutGrid} label="App 图标大小">
                  <span className={styles.rangeControl}>
                    <input className="ui-slider" type="range" min={70} max={120} step={1} aria-label="APP 图标大小" value={desktopIconScale} onChange={e=>{const next={...rootDraft,cssOverrides:{...rootDraft.cssOverrides,"--desktop-app-icon-scale":String(Number(e.target.value)/100)}};void applyGlobal(next);}}/>
                    <span>{desktopIconScale}%</span>
                  </span>
                </ThemeRowContent>
              </label>
              <ThemeSwitch icon={Type} label="隐藏应用名称" checked={gridConfig.hideLabels} onChange={checked=>void changeDesktopGrid({hideLabels:checked})}/>
              <ThemeSwitch icon={AppWindow} label="显示底部导航条" checked={rootDraft.showDesktopRecents === true} onChange={checked=>void applyGlobal({...rootDraft,showDesktopRecents:checked})}/>
              {rootDraft.showDesktopRecents && ([
                ["desktopHomeBarLift", "导航条位置", -30, 40, 0],
                ["desktopHomeBarWidth", "导航条长度", 48, 180, 92],
              ] as const).map(([key, label, min, max, fallback]) => (
                <label key={key} className={styles.row}>
                  <ThemeRowContent icon={AppWindow} label={label}>
                    <span className={styles.rangeControl}>
                      <input className="ui-slider" type="range" min={min} max={max} step={1} aria-label={label}
                        value={rootDraft[key] ?? fallback}
                        onChange={e => onRootDraftChange({...rootDraft, [key]: e.currentTarget.valueAsNumber})}
                        ref={input => {
                          // Native change fires on commit. Leave the thumb's drag handling to Safari.
                          if (input) input.onchange = () => void onRootApply({...rootDraft, [key]: input.valueAsNumber});
                        }}/>
                      <span>{rootDraft[key] ?? fallback}px</span>
                    </span>
                  </ThemeRowContent>
                </label>
              ))}
            </ThemeGroup>

            <ThemeGroup title="锁屏、文字与显示">
              <ThemeAction item="lock" icon={LockKeyhole} label="手机锁屏" desc="壁纸、时间样式与密码" onClick={()=>openSection("lock")}/>
              <ThemeAction icon={Smartphone} label="状态栏" desc="位置、灵动岛与系统状态栏" onClick={()=>{
                const stored = readPwaDisplayPreference(document.cookie);
                setScreenPref(stored ?? (shellChannel() === "beta" ? "browser" : "fullscreen"));
                setShowStatusBarAdjust(true);
              }}/>
              <ThemeSwitch icon={Layers} label="显示状态栏" checked={!rootDraft.hideTopBar} onChange={checked=>void applyGlobal({...rootDraft,hideTopBar:!checked})}/>
              <ThemeAction icon={AppWindow} label="显示形态" onClick={()=>{setShellMode(readShellModeOverride());setShowShellMode(true);}}/>
              <ThemeAction icon={Type} label="文字" onClick={()=>setShowTextAdjust(true)}/>
            </ThemeGroup>

            <ThemeGroup title="预设与高级设置">
              <ThemeAction icon={Bookmark} label="主题预设" desc="保存、切换与管理" onClick={openThemePresets}/>
              <ThemeAction item="css" icon={Code2} label="CSS 变量" desc="自定义样式" onClick={()=>openSection("css")}/>
              <ThemeAction icon={Download} label="主题导入 / 导出" desc="备份与迁移" onClick={()=>setShowThemeTransfer(true)}/>
            </ThemeGroup>

            <ThemeGroup title="恢复默认">
              <ThemeAction variant="danger" icon={RotateCcw} label="恢复夜间默认" desc="保留日间和当前显示模式" onClick={event=>openThemeReset(event.currentTarget,"night")}/>
              <ThemeAction variant="danger" icon={RotateCcw} label="恢复默认外观" desc="保留已导入的素材" onClick={event=>openThemeReset(event.currentTarget,"all")}/>
            </ThemeGroup>
          </section>
        ) : section === "menu" ? (
          <div className="page-menu appearance-main-menu">
            {/* Section 1: 外观定制 — 2x2 card grid */}
            <div>
              <h3 className="appearance-menu-section-title">Appearance</h3>
              <div className="card-grid mt-2.5">
                {MENU_ITEMS.filter(item => ["palette", "wallpaper", "icons", "widgets"].includes(item.section)).map((item) => (
                  <button
                    key={item.section}
                    data-list-item={item.section}
                    className="app-card card-card"
                    type="button"
                    onClick={() => {
                      if (item.section !== "transfer" && item.section !== "reset" && item.section !== "presets") {
                        setSection(item.section);
                      }
                    }}
                  >
                    <span className="card-icon card-icon-glass">
                      <GlassIcon name={item.glass} />
                    </span>
                    <span className="card-card-body">
                      <span className="card-label">{item.label}</span>
                      <span className="card-desc">{item.desc}</span>
                    </span>
                    <span className="card-card-chevron" aria-hidden="true"><IconChevronRight /></span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="appearance-menu-section-title">Lock Screen</h3>
              <button type="button" data-list-item="lock" className="app-card card-featured mt-2.5" onClick={()=>setSection("lock")}>
                <span className="card-icon card-icon-glass"><LockKeyhole size={21} strokeWidth={1.75}/></span>
                <div className="card-featured-body"><div className="card-featured-label">手机锁屏</div><div className="card-featured-desc">壁纸、时间样式与密码</div></div>
                <span className="card-featured-chevron"><IconChevronRight/></span>
              </button>
            </div>

            {/* Section 2: 系统设置 — Glass list group (has toggle) */}
            <div>
              <h3 className="appearance-menu-section-title">System Settings</h3>
              <div className="menu-group mt-2.5">
                <section aria-label="显示模式" className="menu-item" style={{display:"block",padding:"12px 14px"}}>
                  <h4 className="mb-3 ts-14 font-medium">显示与外观</h4>
                  <div className="grid grid-cols-3 gap-2">
                    {[{key:"day",label:"日间"},{key:"night",label:"夜间"},{key:"system",label:"跟随系统"}].map(item=>{
                      const selected=(rootDraft.cssOverrides["--phone-appearance"]||"day")===item.key;
                      return <button key={item.key} type="button" aria-pressed={selected} className="flex flex-col items-center gap-2 ts-12" onClick={()=>{
                        if(selected)return;
                        const next={...rootDraft,cssOverrides:{...rootDraft.cssOverrides,"--phone-appearance":item.key}};
                        void applyGlobal(next);
                      }}>
                        <span className="phone-screen-thumbnail relative w-full max-w-[58px] border" style={{borderColor:selected?"var(--c-icon-active)":"var(--c-card-border)",background:item.key==="system"?"linear-gradient(90deg,#f3f3f7 50%,#202126 50%)":item.key==="night"?"#202126":"#f3f3f7"}}>
                          {[0,1,2].map(i=><span key={i} className="absolute left-[12%] right-[12%] h-[16%] rounded-md" style={{top:`${19+i*23}%`,background:item.key==="system"?"linear-gradient(90deg,#fff 50%,#383940 50%)":item.key==="night"?"#383940":"#fff"}}/>)}
                        </span>
                        <span>{item.label}</span>
                        <span aria-hidden="true" className="w-4 h-4 rounded-full border flex items-center justify-center" style={{borderColor:selected?"var(--c-icon-active)":"var(--c-card-border)"}}>{selected&&<span className="w-2 h-2 rounded-full bg-[var(--c-icon-active)]"/>}</span>
                      </button>;
                    })}
                  </div>
                </section>
                <SystemStylePicker />
                <details className="menu-item appearance-glass-settings">
                  <summary className="menu-item glass-material-summary">
                    <span className="card-icon card-icon-glass"><Layers size={20} aria-hidden="true" /></span>
                    <span className="menu-label appearance-menu-item-label">玻璃材质</span>
                    <span className="menu-right" aria-hidden="true"><IconChevronRight /></span>
                  </summary>
                  <div className="flex flex-col gap-3 px-4 pt-3 pb-4">
                    <ThemeGlassPreview draft={draft} night={editingNight}/>
                    <p className="ts-11 text-[var(--c-text)]">实时预览 · {editingNight ? "夜间" : "日间"}</p>
                    {[
                      {key:"--widget-glass-tint",label:"底色不透明度",min:0,max:80,initial:20,unit:"%"},
                      {key:"--widget-glass-blur",label:"背景模糊",min:0,max:30,initial:22,unit:"px"},
                      {key:"--widget-glass-saturation",label:"背景饱和度",min:100,max:200,initial:160,unit:"%"},
                      {key:"--widget-glass-highlight",label:"边缘高光",min:0,max:100,initial:25,unit:"%"},
                      {key:"--widget-glass-edge",label:"边缘宽度",min:0,max:2,initial:1,unit:"px"},
                    ].map(item=>{
                      const stored=parseFloat(draft.cssOverrides[item.key]??"");
                      const value=Number.isFinite(stored)?Math.min(item.max,Math.max(item.min,item.key.endsWith("-highlight")?stored*100:stored)):item.initial;
                      return <label key={item.key} className="flex flex-col gap-1">
                        <span className="flex justify-between ts-12"><span>{item.label}</span><span className="tabular-nums">{Math.round(value)}{item.unit}</span></span>
                        <input className="ui-slider w-full" aria-label={item.label} type="range" min={item.min} max={item.max} step={1} value={value} onChange={e=>{
                          const n=Number(e.target.value);
                          const next={...draft,cssOverrides:{...draft.cssOverrides,[item.key]:item.key.endsWith("-highlight")?String(n/100):n+item.unit}};
                          onDraftChange(next);
                        }}/>
                      </label>;
                    })}
                    <div className="glass-material-actions">
                      <button type="button" className="glass-material-action glass-material-reset" onClick={()=>{
                        const cssOverrides={...draft.cssOverrides};
                        for(const key of ["--widget-glass-tint","--widget-glass-blur","--widget-glass-saturation","--widget-glass-highlight","--widget-glass-edge"])delete cssOverrides[key];
                        const next={...draft,cssOverrides};onDraftChange(next);void onApply(next);
                      }}><RotateCcw size={15} aria-hidden="true"/>重置玻璃材质</button>
                      <button type="button" className="glass-material-action glass-material-save" onClick={()=>{void onApply(draft);onNotice("玻璃材质已保存");}}><Save size={15} aria-hidden="true"/>保存材质</button>
                    </div>
                    <p className="ts-11 text-[var(--c-text)]">适用于玻璃模式的小组件、图标外罩、文件夹和 Dock；透明样式及自定义皮肤保持原样。</p>
                  </div>
                </details>
                <div className="menu-item desktop-grid-setting">
                  <span className="card-icon card-icon-glass"><LayoutGrid size={20}/></span>
                  <span className="menu-label appearance-menu-item-label">桌面行列</span>
                  <div className="desktop-grid-selects">
                    <select data-picker="inline" aria-label="桌面列数" value={gridConfig.cols} onChange={e=>void changeDesktopGrid({cols:Number(e.target.value)})}>{[3,4,5].map(n=><option key={n} value={n}>{n} 列</option>)}</select>
                    <select data-picker="inline" aria-label="桌面行数" value={gridConfig.rows} onChange={e=>void changeDesktopGrid({rows:Number(e.target.value)})}>{[4,5,6,7].map(n=><option key={n} value={n}>{n} 行</option>)}</select>
                  </div>
                </div>
                <label className="menu-item desktop-grid-setting desktop-icon-size-setting">
                  <span className="card-icon card-icon-glass"><LayoutGrid size={20}/></span>
                  <span className="menu-label appearance-menu-item-label">APP 图标大小</span>
                  <span className="desktop-icon-size-control">
                    <input className="ui-slider" type="range" min={70} max={120} step={1} aria-label="APP 图标大小" value={Math.max(70,Math.min(120,Math.round((Number(rootDraft.cssOverrides["--desktop-app-icon-scale"])||1)*100)))} onChange={e=>{const next={...rootDraft,cssOverrides:{...rootDraft.cssOverrides,"--desktop-app-icon-scale":String(Number(e.target.value)/100)}};void applyGlobal(next);}}/>
                    <span className="menu-desc tabular-nums">{Math.max(70,Math.min(120,Math.round((Number(rootDraft.cssOverrides["--desktop-app-icon-scale"])||1)*100)))}%</span>
                  </span>
                </label>
                <div className="menu-item desktop-grid-setting">
                  <span className="card-icon card-icon-glass"><Type size={20}/></span>
                  <span className="menu-label appearance-menu-item-label">隐藏应用名称</span>
                  <label className="block w-10 h-[22px] cursor-pointer relative shrink-0 ml-auto">
                    <input aria-label="隐藏应用名称" type="checkbox" role="switch" checked={gridConfig.hideLabels} onChange={e=>void changeDesktopGrid({hideLabels:e.target.checked})} className="w-full h-full rounded-[11px] m-0 outline-none" style={{appearance:"none",backgroundColor:gridConfig.hideLabels?"var(--c-success)":"var(--c-page-body-bg)",transition:"0.2s"}}/>
                    <div className="absolute w-[18px] h-[18px] bg-white rounded-full top-[2px] pointer-events-none" style={{left:gridConfig.hideLabels?20:2,transition:"0.2s",boxShadow:"0 2px 4px rgba(0,0,0,0.15)"}}/>
                  </label>
                </div>
                <div className="menu-item desktop-grid-setting">
                  <span className="card-icon card-icon-glass"><AppWindow size={20}/></span>
                  <span className="menu-label appearance-menu-item-label">显示底部导航条</span>
                  <label className="block w-10 h-[22px] cursor-pointer relative shrink-0 ml-auto">
                    <input aria-label="显示底部导航条" type="checkbox" role="switch" checked={rootDraft.showDesktopRecents===true} onChange={e=>{const next={...rootDraft,showDesktopRecents:e.target.checked};void applyGlobal(next);}} className="w-full h-full rounded-[11px] m-0 outline-none" style={{appearance:"none",backgroundColor:rootDraft.showDesktopRecents?"var(--c-success)":"var(--c-page-body-bg)",transition:"0.2s"}}/>
                    <div className="absolute w-[18px] h-[18px] bg-white rounded-full top-[2px] pointer-events-none" style={{left:rootDraft.showDesktopRecents?20:2,transition:"0.2s",boxShadow:"0 2px 4px rgba(0,0,0,0.15)"}}/>
                  </label>
                </div>
                {rootDraft.showDesktopRecents && ([
                  ["desktopHomeBarLift", "导航条位置", -30, 40, 0],
                  ["desktopHomeBarWidth", "导航条长度", 48, 180, 92],
                ] as const).map(([key, label, min, max, fallback]) => (
                  <label key={key} className="menu-item desktop-grid-setting desktop-icon-size-setting">
                    <span className="card-icon card-icon-glass"><AppWindow size={20}/></span>
                    <span className="menu-label appearance-menu-item-label">{label}</span>
                    <span className="desktop-icon-size-control">
                      <input className="ui-slider" type="range" min={min} max={max} step={1} aria-label={label}
                        value={rootDraft[key] ?? fallback}
                        onChange={e => onRootDraftChange({...rootDraft, [key]: e.currentTarget.valueAsNumber})}
                        ref={input => {
                          // Native change fires on commit. Leave the thumb's drag handling to Safari.
                          if (input) input.onchange = () => void onRootApply({...rootDraft, [key]: input.valueAsNumber});
                        }}/>
                      <span className="menu-desc tabular-nums">{rootDraft[key] ?? fallback}px</span>
                    </span>
                  </label>
                ))}
                {/* 状态栏开关 + 位置调节 */}
                {(() => {
                  const caseItem = MENU_ITEMS.find(i => i.section === "case")!;
                  return (
                    <div className="menu-item cursor-pointer" onClick={() => {
                        const stored = readPwaDisplayPreference(document.cookie);
                        setScreenPref(stored ?? (shellChannel() === "beta" ? "browser" : "fullscreen"));
                        setShowStatusBarAdjust(true);
                      }}>
                      <span className="card-icon card-icon-glass"><GlassIcon name={caseItem.glass} /></span>
                      <span className="menu-label appearance-menu-item-label">{caseItem.label}</span>
                      <label
                        className="block w-10 h-[22px] cursor-pointer relative shrink-0 ml-auto"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox" role="switch"
                          checked={!rootDraft.hideTopBar}
                          onChange={(e) => { const next = { ...rootDraft, hideTopBar: !e.target.checked }; void applyGlobal(next); }}
                          className="w-full h-full rounded-[11px] m-0 outline-none"
                          style={{
                            appearance: "none",
                            backgroundColor: !rootDraft.hideTopBar ? "var(--c-success)" : "var(--c-page-body-bg)",
                            transition: "0.2s",
                          }}
                        />
                        <div className="absolute w-[18px] h-[18px] bg-white rounded-full top-[2px] pointer-events-none" style={{
                          left: !rootDraft.hideTopBar ? 20 : 2,
                          transition: "0.2s",
                          boxShadow: "0 2px 4px rgba(0,0,0,0.15)",
                        }} />
                      </label>
                    </div>
                  );
                })()}
                <button
                  className="menu-item"
                  type="button"
                  onClick={() => { setShellMode(readShellModeOverride()); setShowShellMode(true); }}
                >
                  <span className="card-icon card-icon-glass"><GlassIcon name="agent-computer" /></span>
                  <span className="menu-label appearance-menu-item-label">{"显示形态"}</span>
                </button>
                <button type="button" className="menu-item" onClick={() => setShowTextAdjust(true)}>
                  <span className="card-icon card-icon-glass"><GlassIcon name="text" /></span>
                  <span className="menu-label appearance-menu-item-label">文字</span>
                  <span className="menu-right"><IconChevronRight /></span>
                </button>
                <button type="button" className="menu-item" onClick={event => openThemeReset(event.currentTarget, "night")}>
                  <span className="card-icon card-icon-glass"><RotateCcw size={20} aria-hidden="true" /></span>
                  <span className="menu-label appearance-menu-item-label">恢复默认</span>
                  <span className="menu-right"><IconChevronRight /></span>
                </button>
              </div>
            </div>

            {/* Section 3: 高级 — Featured card for CSS */}
            {(() => {
              const presetItem = MENU_ITEMS.find(i => i.section === "presets")!;
              return (
                <div>
                  <h3 className="appearance-menu-section-title">Theme Presets</h3>
                  <button
                    className="app-card card-featured mt-2.5"
                    type="button"
                    onClick={openThemePresets}
                  >
                    <span className="card-icon" style={menuIconStyle(presetItem.color)}>
                      <Bookmark size={21} strokeWidth={1.75} />
                    </span>
                    <div className="card-featured-body">
                      <div className="card-featured-label">{presetItem.label}</div>
                      <div className="card-featured-desc">{presetItem.desc}</div>
                    </div>
                    <span className="card-featured-chevron"><IconChevronRight /></span>
                  </button>
                </div>
              );
            })()}

            {/* Section 4: 高级 — Featured card for CSS */}
            {(() => {
              const cssItem = MENU_ITEMS.find(i => i.section === "css")!;
              return (
                <div>
                  <h3 className="appearance-menu-section-title">Advanced</h3>
                  <button
                    className="app-card card-featured mt-2.5"
                    type="button"
                    data-list-item="css"
                    onClick={() => setSection("css")}
                  >
                    <span className="card-icon card-icon-glass">
                      <GlassIcon name={cssItem.glass} />
                    </span>
                    <div className="card-featured-body">
                      <div className="card-featured-label">{cssItem.label}</div>
                      <div className="card-featured-desc">{cssItem.desc}</div>
                    </div>
                    <span className="card-featured-chevron"><IconChevronRight /></span>
                  </button>
                </div>
              );
            })()}

            {/* Section 5: 系统 — 2-column card grid */}
            <div>
              <h3 className="appearance-menu-section-title">System</h3>
              <div className="card-grid mt-2.5">
                {MENU_ITEMS.filter(item => ["transfer", "reset"].includes(item.section)).map((item) => (
                  <button
                    key={item.section}
                    className="app-card card-card"
                    type="button"
                    onClick={event => {
                      if (item.section === "transfer") {
                        setShowThemeTransfer(true);
                      } else {
                        openThemeReset(event.currentTarget, "all");
                      }
                    }}
                  >
                    <span className="card-icon card-icon-glass">
                      <GlassIcon name={item.glass} />
                    </span>
                    <span className="card-card-body">
                      <span className="card-label">{item.label}</span>
                      {item.desc && <span className="card-desc">{item.desc}</span>}
                    </span>
                    <span className="card-card-chevron" aria-hidden="true"><IconChevronRight /></span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : section === "lock" ? (
          <PhoneLockSettings standalone/>
        ) : section === "wallpaper" ? (
          <WallpaperPage
            draft={draft}
            onDraftChange={onDraftChange}
            onApply={onApply}
            onNotice={onNotice}
          />
        ) : section === "widgets" ? (
          <WidgetManagerPage
            widgets={widgets}
            onWidgetsChange={onWidgetsChange}
            pageIcons={pageIcons}
            iconSkins={iconSkins}
            wallpaperStyle={wallpaperStyle}
          />
        ) : section === "palette" ? (
          <PalettePresetPage draft={draft} onDraftChange={onDraftChange} onApply={onApply} onNotice={onNotice} />
        ) : section === "css" ? (
          <GlobalCSSPage draft={draft} onDraftChange={onDraftChange} onApply={onApply} onNotice={onNotice} />
        ) : section === "icons" ? (
          <IconSkinPage draft={draft} onDraftChange={onDraftChange} onApply={onApply} onNotice={onNotice} />
        ) : (
          <div className="flex-1 overflow-y-auto items-start justify-center flex">
            <p className="ts-14 text-[var(--c-icon)]">{"\u300C"}{SECTION_TITLES[section]}{"\u300D\u529F\u80FD\u5F00\u53D1\u4E2D\u2026"}</p>
          </div>
        )}
      {/* 不限定 accept：.ai-theme 是自定义后缀，iOS「文件」选择器会把
          没有注册 UTI 的类型置灰导致选不中。放开后由 installThemePackageFile
          校验包内 manifest.json，非法文件照样会被拒。 */}
      <input
        ref={importFileRef}
        type="file"
        className="hidden"
        onChange={handleImportFileChange}
      />
      {showThemeTransfer && createPortal(
        <ContentDialog
          title="主题导入 / 导出"
          confirmLabel={undefined}
          cancelLabel="关闭"
          onConfirm={() => setShowThemeTransfer(false)}
          onCancel={() => {
            if (!themeTransferBusy) setShowThemeTransfer(false);
          }}
        >
          <div className="flex flex-col gap-4">
            <p className="ts-13 leading-relaxed text-[var(--c-text)]">
              主题包会包含主题色、壁纸、图标、桌面组件、自定义组件，以及桌面图标和组件位置。
            </p>
            <div className="grid grid-cols-2 gap-8 py-1">
              <button
                type="button"
                className="inline-flex min-h-[74px] flex-col items-center justify-center gap-2 bg-transparent px-2 text-xs font-bold text-[var(--c-text-title)] transition-all active:scale-95 disabled:opacity-40"
                onClick={() => importFileRef.current?.click()}
                disabled={themeTransferBusy}
              >
                <span className="card-icon" style={menuIconStyle(BINDING_ACCENTS.api)}>
                  <Upload size={20} strokeWidth={1.75} />
                </span>
                <span>导入</span>
              </button>
              <button
                type="button"
                className="inline-flex min-h-[74px] flex-col items-center justify-center gap-2 bg-transparent px-2 text-xs font-bold text-[var(--c-text-title)] transition-all active:scale-95 disabled:opacity-40"
                onClick={handleExportTheme}
                disabled={themeTransferBusy}
              >
                <span className="card-icon" style={menuIconStyle(BINDING_ACCENTS.embedding)}>
                  <Download size={20} strokeWidth={1.75} />
                </span>
                <span>导出</span>
              </button>
            </div>
          </div>
        </ContentDialog>,
        document.querySelector(".phone-shell") ?? document.body
      )}
      {showThemePresets && createPortal(
        <ContentDialog
          title="主题预设"
          confirmLabel=""
          cancelLabel="关闭"
          onConfirm={() => setShowThemePresets(false)}
          onCancel={() => {
            if (!presetBusyId) setShowThemePresets(false);
          }}
        >
          <div className="flex flex-col gap-4">
            <div className="flex gap-2">
              <input
                className="ui-input min-w-0 flex-1"
                value={presetName}
                maxLength={24}
                placeholder="输入预设名称"
                onChange={(event) => setPresetName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleSaveThemePreset();
                }}
              />
              <button
                type="button"
                className="ui-btn ui-btn-primary shrink-0"
                onClick={handleSaveThemePreset}
              >
                <Save size={16} />
                保存
              </button>
            </div>
            <p className="ts-11 leading-relaxed text-[var(--c-icon)]">
              保存当前主题色、壁纸、图标、桌面组件、文字与 CSS；同名保存会更新原预设。最多 {THEME_PRESET_LIMIT} 个。
            </p>
            <div className="flex max-h-[46vh] flex-col gap-2 overflow-y-auto pr-1">
              {themePresets.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--c-card-border)] px-4 py-8 text-center ts-13 text-[var(--c-icon)]">
                  还没有保存主题预设
                </div>
              ) : themePresets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex items-center gap-3 rounded-2xl border border-[var(--c-card-border)] bg-[var(--c-card)] px-3 py-3"
                >
                  <span
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{ ...menuIconStyle(BINDING_ACCENTS.preset), color: BINDING_ACCENTS.preset, background: `color-mix(in srgb, ${BINDING_ACCENTS.preset} 12%, transparent)` }}
                  >
                    <Bookmark size={18} strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate ts-14 font-semibold text-[var(--c-text-title)]">{preset.name}</div>
                    <div className="mt-0.5 ts-10 text-[var(--c-icon)]">
                      {new Date(preset.updatedAt).toLocaleString(undefined, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="inline-flex h-9 min-w-[56px] shrink-0 items-center justify-center gap-1 rounded-xl bg-[var(--c-icon-active)] px-2 ts-11 font-semibold text-white transition active:scale-95 disabled:opacity-40"
                    disabled={Boolean(presetBusyId)}
                    onClick={() => void handleApplyThemePreset(preset)}
                  >
                    <CheckCircle2 size={15} />
                    {presetBusyId === preset.id ? "切换中" : "使用"}
                  </button>
                  <button
                    type="button"
                    aria-label={`删除${preset.name}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--c-danger)] transition active:scale-90 disabled:opacity-40"
                    disabled={Boolean(presetBusyId)}
                    onClick={() => setPresetPendingDelete(preset)}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              ))}
            </div>
            <p className="ts-11 leading-relaxed text-[var(--c-icon)]">
              删除预设不会删除当前正在使用的外观，也不会删除壁纸库中的图片。
            </p>
          </div>
        </ContentDialog>,
        document.querySelector(".phone-shell") ?? document.body
      )}
      {presetPendingDelete && (
        <ConfirmDialog
          title="删除主题预设？"
          message={`将删除「${presetPendingDelete.name}」。当前正在使用的外观不会改变。`}
          icon={Trash2}
          variant="danger"
          confirmLabel="删除"
          cancelLabel="取消"
          onConfirm={handleDeleteThemePreset}
          onCancel={() => setPresetPendingDelete(null)}
        />
      )}
      {confirmThemeReset && (
        <ConfirmDialog
          title={confirmThemeReset === "night" ? "恢复夜间默认？" : "恢复默认外观？"}
          message={confirmThemeReset === "night"
            ? "只恢复夜间的主题色、壁纸、玻璃材质、文字、图标和 CSS。日间设置、当前显示模式、桌面布局和素材库不变。"
            : "将恢复默认主题色、当前壁纸、图标、桌面组件和桌面位置；已导入的壁纸库和自定义组件会保留，但不会继续应用在桌面上。已安装的自定义 App 图标会自动排回桌面空位。"}
          icon={AlertCircle}
          variant="danger"
          confirmLabel={themeTransferBusy ? "恢复中" : "恢复默认"}
          cancelLabel="取消"
          onConfirm={handleResetTheme}
          onCancel={cancelThemeReset}
        />
      )}
      {showStatusBarAdjust && createPortal(
        <ContentDialog
          title={"状态栏"}
          confirmLabel={"确定"}
          cancelLabel={"重置"}
          onConfirm={() => setShowStatusBarAdjust(false)}
          onCancel={() => {
            const next = { ...rootDraft, cssOverrides: { ...rootDraft.cssOverrides } };
            delete next.cssOverrides["--status-bar-top"];
            void applyGlobal(next);
            setShowStatusBarAdjust(false);
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "var(--c-text)", fontWeight: 600 }}>{"屏幕形态"}</div>
            {([
              { value: "fullscreen", label: "沉浸全屏", desc: "无状态栏，点一下屏幕进入全屏。" },
              { value: "browser", label: "标准", desc: "不强制全屏，保留应用自己的状态栏。" },
              { value: "standalone", label: "显示系统状态栏", desc: "显示手机系统的状态栏（时间/电量/通知）；已装到桌面的需删除后重新「添加到主屏幕」才完全生效。" },
            ] as Array<{ value: PwaDisplayPreference; label: string; desc: string }>).map(option => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  writePwaDisplayPreference(option.value);
                  setScreenPref(option.value);
                  if (option.value !== "fullscreen" && document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
                  onNotice(option.value === "standalone"
                    ? "已开启系统状态栏，重新添加到桌面后完全生效"
                    : option.value === "fullscreen" ? "已选择沉浸全屏，点一下屏幕进入" : "已选择标准形态");
                }}
                style={{
                  textAlign: "left", padding: "9px 12px", borderRadius: 10, cursor: "pointer",
                  border: screenPref === option.value ? "1.5px solid var(--c-success)" : "1px solid var(--c-input-border)",
                  background: screenPref === option.value ? "color-mix(in srgb, var(--c-success) 8%, transparent)" : "transparent",
                  color: "var(--c-text)",
                }}
              >
                <div style={{ fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 600, marginBottom: 2 }}>
                  {screenPref === option.value ? "● " : "○ "}{option.label}
                </div>
                <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-icon)", lineHeight: 1.5 }}>{option.desc}</div>
              </button>
            ))}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "var(--c-text)" }}>{"顶部偏移"}</span>
              <span style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "var(--c-text-title)", fontWeight: 600 }}>{statusBarTop}px</span>
            </div>
            <input
              type="range"
              min={-40}
              max={40}
              step={1}
              value={statusBarTop}
              onChange={(e) => {
                const val = Number(e.target.value);
                const next = { ...rootDraft, cssOverrides: { ...rootDraft.cssOverrides, "--status-bar-top": `${val}px` } };
                void applyGlobal(next);
              }}
              className="ui-slider"
              data-ui="slider"
            />
            <p style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-icon)", lineHeight: 1.4 }}>
              {"调节状态栏文字和图标的垂直位置，适配不同设备。可设为负值上移（顶部空间偏大的浏览器如 Edge 适用）。点「重置」恢复默认值。"}
            </p>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
              <span style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "var(--c-text)" }}>{"隐藏灵动岛"}</span>
              <label
                className="block w-10 h-[22px] cursor-pointer relative shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="checkbox" role="switch"
                  checked={islandHidden}
                  onChange={(e) => {
                    const next = { ...rootDraft, cssOverrides: { ...rootDraft.cssOverrides, "--status-island-visibility": e.target.checked ? "hidden" : "visible" } };
                    void applyGlobal(next);
                  }}
                  className="w-full h-full rounded-[11px] m-0 outline-none"
                  style={{ appearance: "none", backgroundColor: islandHidden ? "var(--c-success)" : "var(--c-page-body-bg)", border: islandHidden ? "none" : "1px solid var(--c-input-border)", transition: "0.2s" }}
                />
                <div className="absolute w-[18px] h-[18px] bg-white rounded-full top-[2px] pointer-events-none" style={{ left: islandHidden ? 20 : 2, transition: "0.2s", boxShadow: "0 2px 4px rgba(0,0,0,0.15)" }} />
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
              <span style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "var(--c-text)" }}>{"状态栏占位上移"}</span>
              <span style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "var(--c-text-title)", fontWeight: 600 }}>{rootDraft.statusBarDropPx ?? 0}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={120}
              step={1}
              value={rootDraft.statusBarDropPx ?? 0}
              onChange={(e) => {
                const next = { ...rootDraft, statusBarDropPx: Number(e.target.value) };
                void applyGlobal(next);
              }}
              className="ui-slider"
              data-ui="slider"
            />
            <p style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-icon)", lineHeight: 1.4 }}>
              {"安卓部分浏览器不能全屏（底部被真实状态栏顶出屏幕）时调大：把整块画面上移、裁掉顶部状态栏占位，让底部栏回到屏幕内。调到刚好铺满即可（约等于真实状态栏高度）。iOS 能正常全屏，保持 0。"}
            </p>
          </div>
        </ContentDialog>,
        document.querySelector(".phone-shell") ?? document.body
      )}
      {showShellMode && createPortal(
        <ContentDialog
          title={"显示形态"}
          confirmLabel={"确定"}
          cancelLabel={undefined}
          onConfirm={() => setShowShellMode(false)}
          onCancel={() => setShowShellMode(false)}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {([
              { value: "auto", label: "自动（推荐）", desc: "按设备特征自适应显示，手机和平板不再显示外框。" },
              { value: "phone", label: "手机全屏", desc: "手机/平板想满屏显示却看到一圈\u201c壳\u201d或居中小屏时选这个（设备被误判成了电脑）。" },
              { value: "desktop", label: "取消强制", desc: "取消额外的手机识别与大屏缩放，保留自适应布局。" },
            ] as Array<{ value: ShellModeOverride; label: string; desc: string }>).map(option => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  writeShellModeOverride(option.value);
                  setShellMode(option.value);
                  onNotice("显示形态已切换，部分布局重启应用后完全生效");
                }}
                style={{
                  textAlign: "left", padding: "10px 12px", borderRadius: 10, cursor: "pointer",
                  border: shellMode === option.value ? "1.5px solid var(--c-success)" : "1px solid var(--c-input-border)",
                  background: shellMode === option.value ? "color-mix(in srgb, var(--c-success) 8%, transparent)" : "transparent",
                  color: "var(--c-text)",
                }}
              >
                <div style={{ fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 600, marginBottom: 2 }}>
                  {shellMode === option.value ? "● " : "○ "}{option.label}
                </div>
                <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-icon)", lineHeight: 1.5 }}>{option.desc}</div>
              </button>
            ))}
            <p style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-icon)", lineHeight: 1.5, margin: 0 }}>
              {"选择存在本机。切换会立即调整壳判定与缩放，个别深层布局在下次启动后完全对齐。"}
            </p>
          </div>
        </ContentDialog>,
        document.querySelector(".phone-shell") ?? document.body
      )}
      {showTextAdjust && createPortal(
        <ContentDialog
          title={"文字"}
          confirmLabel={"确定"}
          cancelLabel={undefined}
          onConfirm={() => setShowTextAdjust(false)}
          onCancel={() => setShowTextAdjust(false)}
        >
          <TextScalePage
            draft={draft}
            onDraftChange={onDraftChange}
            onApply={onApply}
            onNotice={onNotice}
            compact
          />
        </ContentDialog>,
        document.querySelector(".phone-shell") ?? document.body
      )}
    </PageShell>
    </NativeSettingsContext.Provider>
  );
}

/* ══════════════════════════════════════════
   Palette (Seed Color) Editor
   ══════════════════════════════════════════ */

type ColorItem = { key: string; label: string; defaultValue: string };
const COLOR_ITEMS: ColorItem[] = [
  { key: "--c-header-bg", label: "标题栏", defaultValue: "#FFFFFF" },
  { key: "--c-page-body-bg", label: "内容区", defaultValue: "#F1F2F6" },
  { key: "--c-card", label: "卡片", defaultValue: "rgba(255, 255, 255, 0.7)" },
  { key: "--c-card-border", label: "卡片边框", defaultValue: "#E0E0E0" },
  { key: "--c-panel", label: "面板", defaultValue: "#FFFFFF" },
  { key: "--c-panel-border", label: "面板边框", defaultValue: "#D9DADB" },
  { key: "--c-input", label: "输入框", defaultValue: "#F2F3F5" },
  { key: "--c-input-border", label: "输入框边框", defaultValue: "rgba(224, 226, 229, 0)" },
];

/** Parse any CSS color string into { hex, alpha } */
function parseColorAlpha(val: string): { hex: string; alpha: number } {
  const rgbaMatch = val.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]), g = Number(rgbaMatch[2]), b = Number(rgbaMatch[3]);
    const a = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    const hex = `#${[r, g, b].map(c => c.toString(16).padStart(2, "0")).join("")}`;
    return { hex, alpha: a };
  }
  if (val.startsWith("#") && (val.length === 4 || val.length === 7 || val.length === 9)) {
    if (val.length === 9) {
      const a = parseInt(val.slice(7, 9), 16) / 255;
      return { hex: val.slice(0, 7), alpha: a };
    }
    return { hex: val.length === 4 ? `#${val[1]}${val[1]}${val[2]}${val[2]}${val[3]}${val[3]}` : val, alpha: 1 };
  }
  return { hex: "#000000", alpha: 1 };
}

/** Build CSS color string from hex + alpha */
function buildColor(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function PalettePresetPage({
  draft,
  onDraftChange,
  onApply,
  onNotice,
}: {
  draft: ThemeProfile;
  onDraftChange: (next: ThemeProfile) => void;
  onApply: (next: ThemeProfile) => Promise<void> | void;
  onNotice: (text: string) => void;
}) {
  function handleColorChange(key: string, value: string) {
    const newOverrides = { ...draft.cssOverrides };
    if (!value.trim()) {
      delete newOverrides[key];
    } else {
      newOverrides[key] = value.trim();
    }
    const next = normalizeThemeProfile({ ...draft, cssOverrides: newOverrides });
    onDraftChange(next);
  }

  function handleApplyAll() {
    onApply(draft);
    onNotice("主题色已应用");
  }

  function handleReset() {
    const newOverrides = { ...draft.cssOverrides };
    for (const item of COLOR_ITEMS) {
      delete newOverrides[item.key];
    }
    const next = normalizeThemeProfile({ ...draft, cssOverrides: newOverrides });
    onDraftChange(next);
    onApply(next);
    onNotice("已恢复默认颜色");
  }

  const [activeKey, setActiveKey] = useState<string | null>(null);
  const ios = useNativeSettings();
  if (ios) return (
    <div className={`theme-section-page ${styles.editor}`} data-bottom-reserve>
      <ThemeGroup title="配色">
        <div className={styles.swatchGrid}>
          {COLOR_ITEMS.map((seed) => {
            const currentValue = draft.cssOverrides[seed.key] || seed.defaultValue;
            const isActive = activeKey === seed.key;
            return (
              <button type="button" key={seed.key} className={styles.swatchOption} aria-pressed={isActive} onClick={() => setActiveKey(isActive ? null : seed.key)}>
                <span className={styles.swatch}><i style={{ background: currentValue }}/>{isActive && <span aria-hidden="true"><Check size={13} strokeWidth={2.6}/></span>}</span>
                <span>{seed.label}</span>
              </button>
            );
          })}
        </div>
      </ThemeGroup>
      {activeKey && (() => {
        const seed = COLOR_ITEMS.find(s => s.key === activeKey);
        if (!seed) return null;
        const currentValue = draft.cssOverrides[seed.key] || seed.defaultValue;
        const { hex, alpha } = parseColorAlpha(currentValue);
        return (
          <ThemeGroup title={seed.label}>
            <div className={styles.swatchEditor}>
              <label className={styles.swatchPreview}>
                <span style={{ background: currentValue }} />
                <input aria-label={`选择${seed.label}`} type="color" value={hex}
                  onChange={(e) => handleColorChange(seed.key, buildColor(e.target.value, alpha))}/>
              </label>
              <label className={styles.materialSlider}>
                <span><span>透明度</span><span>{Math.round(alpha * 100)}%</span></span>
                <input aria-label="透明度" type="range" min={0} max={100} step="any" value={alpha * 100}
                  onChange={(e) => handleColorChange(seed.key, buildColor(hex, Number(e.target.value) / 100))}
                  className="ui-slider" />
              </label>
              <code className={styles.caption}>{seed.key}</code>
            </div>
          </ThemeGroup>
        );
      })()}
      <ThemeGroup title="主题色设置">
        <ThemeAction icon={PaintBucket} label="应用" onClick={handleApplyAll} navigate={false}/>
        <ThemeAction icon={RotateCcw} label="重置" onClick={handleReset} variant="danger" navigate={false}/>
      </ThemeGroup>
    </div>
  );

  return (
    <div className="theme-section-page" data-bottom-reserve>
      <div className="flex flex-col gap-4">
        <div>
          <div className="grid grid-cols-4 gap-2">
            {COLOR_ITEMS.map((seed) => {
              const currentValue = draft.cssOverrides[seed.key] || seed.defaultValue;
              const isActive = activeKey === seed.key;
              return (
                <div key={seed.key} className="flex flex-col items-center cursor-pointer" onClick={() => setActiveKey(isActive ? null : seed.key)}>
                  <div className="relative w-full aspect-square rounded-lg overflow-hidden border-2"
                    style={{
                      backgroundImage: "conic-gradient(#ccc 25%, #fff 25% 50%, #ccc 50% 75%, #fff 75%)",
                      backgroundSize: "8px 8px",
                      borderColor: isActive ? "var(--c-icon-active)" : "var(--c-card-border)",
                    }}>
                    <div className="absolute inset-0" style={{ background: currentValue }} />
                  </div>
                  <div className="ts-10 font-medium mt-1 text-center leading-tight truncate w-full">{seed.label}</div>
                </div>
              );
            })}
          </div>
          {activeKey && (() => {
            const seed = COLOR_ITEMS.find(s => s.key === activeKey);
            if (!seed) return null;
            const currentValue = draft.cssOverrides[seed.key] || seed.defaultValue;
            const { hex, alpha } = parseColorAlpha(currentValue);
            return (
              <div className="mt-3 rounded-xl bg-[var(--c-card)] border border-[var(--c-card-border)] overflow-hidden">
                <label className="relative block w-full h-[120px] cursor-pointer"
                  style={{ backgroundImage: "conic-gradient(#ccc 25%, #fff 25% 50%, #ccc 50% 75%)", backgroundSize: "12px 12px" }}>
                  <div className="absolute inset-0" style={{ background: currentValue }} />
                  <input type="color" value={hex}
                    onChange={(e) => handleColorChange(seed.key, buildColor(e.target.value, alpha))}
                    className="absolute inset-0 opacity-0 cursor-pointer" />
                </label>
                <div className="px-3 py-2.5 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="ts-11 text-[var(--c-text)] flex-shrink-0">透明度</span>
                    <input type="range" min={0} max={100} step="any"
                      value={alpha * 100}
                      onChange={(e) => handleColorChange(seed.key, buildColor(hex, Number(e.target.value) / 100))}
                      className="ui-slider flex-1" />
                    <span className="ui-slider-value">{Math.round(alpha * 100)}%</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="ts-12 font-medium">{seed.label}</span>
                    <span className="ts-10 text-[var(--c-text)] font-mono">{seed.key}</span>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
      <div className="flex items-center gap-2 mt-4">
        <button
          type="button"
          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[20px] border border-black/10 bg-white px-4 text-xs font-bold text-gray-800 shadow-sm transition-all hover:bg-gray-50 hover:shadow-md active:scale-95 focus:outline-none"
          onClick={handleReset}
        >
          <RotateCcw size={15} strokeWidth={1.8} />
          <span>重置</span>
        </button>
        <button
          type="button"
          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[20px] bg-black px-4 text-xs font-bold text-white shadow-sm transition-all hover:bg-gray-800 hover:shadow-md active:scale-95 focus:outline-none"
          onClick={handleApplyAll}
        >
          <PaintBucket size={15} strokeWidth={1.8} />
          <span>应用</span>
        </button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   Global Custom CSS Page
   ══════════════════════════════════════════ */

function TextScalePage({
  draft,
  onDraftChange,
  onApply,
  onNotice,
  compact = false,
}: {
  draft: ThemeProfile;
  onDraftChange: (next: ThemeProfile) => void;
  onApply: (next: ThemeProfile) => Promise<void> | void;
  onNotice: (text: string) => void;
  compact?: boolean;
}) {
  const fontFileRef = useRef<HTMLInputElement>(null);
  const scale = Number(draft.cssOverrides["--app-text-scale"] || "1");
  const pct = Math.round(scale * 100);
  const updateScale = (val: number) => {
    const next = { ...draft, cssOverrides: { ...draft.cssOverrides, "--app-text-scale": String(val) } };
    onDraftChange(next);
    onApply(next);
  };
  const handleFontClear = useCallback(async () => {
    const assetId = draft.fontAssetId;
    const { "--app-font-family": _fontOverride, ...cssOverrides } = draft.cssOverrides;
    const next = normalizeThemeProfile({ ...draft, fontAssetId: null, cssOverrides });
    let cleanupFailed = false;
    try {
      onDraftChange(next);
      await onApply(next);
      if (assetId) {
        try {
          await deleteThemeAsset(assetId);
        } catch (err) {
          cleanupFailed = true;
          console.warn("[Font] asset cleanup failed:", err);
        }
      }
      onNotice(cleanupFailed ? "已清除上传字体，资源稍后可再清理" : "已清除上传字体");
    } catch (err) {
      console.error("[Font] clear failed:", err);
      onNotice("清除失败：" + String(err));
    }
  }, [draft, onDraftChange, onApply, onNotice]);
  const handleFontUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      console.log("[Font] uploading:", file.name, file.size, file.type);
      const assetId = await saveThemeAssetFromBlob(file, "font");
      console.log("[Font] saved assetId:", assetId);
      const { "--app-font-family": _fontOverride, ...cssOverrides } = draft.cssOverrides;
      const next = normalizeThemeProfile({ ...draft, fontAssetId: assetId, fontFamily: draft.fontFamily, cssOverrides });
      console.log("[Font] applying theme, fontAssetId:", next.fontAssetId, "fontFamily:", next.fontFamily);
      onDraftChange(next);
      await onApply(next);
      onNotice("字体已上传：" + file.name);
    } catch (err) {
      console.error("[Font] upload failed:", err);
      onNotice("上传失败：" + String(err));
    }
  }, [draft, onDraftChange, onApply, onNotice]);
  return (
    <div className="theme-section-page" style={{ padding: compact ? 0 : "16px 28px 24px" }}>
      {/* 文字缩放 */}
      <div className="wp-sliders">
        <div className="wp-slider-row">
          <label>{"文字缩放"}</label>
          <input
            className="ui-slider"
            type="range"
            min={75}
            max={150}
            step={5}
            value={pct}
            onChange={(e) => updateScale(Number(e.target.value) / 100)}
          />
          <span className="wp-slider-value">{pct}%</span>
        </div>
      </div>

      {/* 字体选择 */}
      <div className="mt-4">
        <p className="ts-13 font-medium mb-8" style={{ color: "var(--c-text-title)" }}>{"字体"}</p>
        {draft.fontAssetId && (
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-black/10 bg-white/70 px-3 ts-11 font-medium text-[var(--c-text)] shadow-sm transition-all hover:bg-white active:scale-95 focus:outline-none"
              onClick={handleFontClear}
              title="清除上传字体"
            >
              <RotateCcw size={12} strokeWidth={1.8} />
              <span>清除字体</span>
            </button>
          </div>
        )}
        <div className="my-3">
          <button
            type="button"
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[20px] bg-black px-4 text-xs font-bold text-white shadow-sm transition-all hover:bg-gray-800 hover:shadow-md active:scale-95 focus:outline-none"
            onClick={() => fontFileRef.current?.click()}
          >
            <Type size={15} strokeWidth={1.8} />
            <span>上传字体</span>
          </button>
        </div>
        <input
          ref={fontFileRef}
          type="file"
          accept=".ttf,.otf,.woff,.woff2"
          className="hidden"
          onChange={handleFontUpload}
        />
      </div>

      <p className="ts-11 text-[var(--c-icon)] leading-relaxed mt-12">
        {"文字缩放：以当前设计字号为 100%，范围 75% ~ 150%。"}
        <br />
        {"字体：上传 .ttf / .otf / .woff2 文件。"}
      </p>
    </div>
  );
}

function GlobalCSSPage({
  draft,
  onDraftChange,
  onApply,
  onNotice,
}: {
  draft: ThemeProfile;
  onDraftChange: (next: ThemeProfile) => void;
  onApply: (next: ThemeProfile) => Promise<void> | void;
  onNotice: (text: string) => void;
}) {
  const [localCSS, setLocalCSS] = useState(draft.globalCustomCSS);

  function handleApply() {
    const next = normalizeThemeProfile({ ...draft, globalCustomCSS: localCSS });
    onDraftChange(next);
    onApply(next);
    console.log("[GlobalCSS] Applied CSS length:", localCSS.length, "| preview:", localCSS.slice(0, 80));
    onNotice("自定义 CSS 已应用");
  }

  return (
    <div className="theme-section-page">
      <p className="ts-13 text-[var(--c-text)] mb-3 leading-relaxed">
        {"编写自定义 CSS，覆盖 :root 变量或为任意元素添加样式。修改后点击「应用」生效。"}
      </p>
      <textarea
        className="ui-textarea font-mono ts-13 leading-relaxed flex-1"
        style={{ minHeight: 280, resize: "none" }}
        placeholder={'[data-ui="card"] {\n  border-radius: 14px;\n}\n\n.ui-btn {\n  border-radius: 999px;\n}'}
        value={localCSS}
        onChange={(e) => setLocalCSS(e.target.value)}
        spellCheck={false}
      />
      <div className="flex gap-2 mt-3 items-center">
        <CSSSchemeBar target="global" currentCSS={localCSS} onLoad={setLocalCSS} />
        <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => setLocalCSS("")}>清除</button>
        <button type="button" className="ui-btn ui-btn-soft-action flex-1" onClick={handleApply}>应用</button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   Icon Skin Page
   ══════════════════════════════════════════ */

// 全部内置图标，以及用户新增的自定义 App 图标；不依赖默认桌面页数。
const BUILTIN_ICON_SKIN_IDS = (Object.keys(ICONS) as IconId[]).filter(id => id !== "moments" && id !== "group_chat");

type IconSkinItem = {
  id: DesktopIconId;
  label: string;
  builtinId: IconId | null;
  iconDataUrl?: string;
};

function updateIconSkin(draft: ThemeProfile, iconId: DesktopIconId, assetId: string | null): ThemeProfile {
  const skins = { ...draft.iconSkins };
  if (assetId) skins[iconId] = assetId; else delete skins[iconId];

  const schemes = draft.iconSchemes.map(s =>
    s.id === draft.activeIconSchemeId
      ? { ...s, iconSkins: { ...skins }, updatedAt: new Date().toISOString() }
      : s
  );

  return normalizeThemeProfile({ ...draft, iconSkins: skins, iconSchemes: schemes });
}

function IconSkinPage({
  draft,
  onDraftChange,
  onApply,
  onNotice,
}: {
  draft: ThemeProfile;
  onDraftChange: (next: ThemeProfile) => void;
  onApply: (next: ThemeProfile) => Promise<void> | void;
  onNotice: (text: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const dockFileRef = useRef<HTMLInputElement>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [dockThumbUrl, setDockThumbUrl] = useState<string | null>(null);
  const [iconUrlDrafts, setIconUrlDrafts] = useState<Record<string, string>>(() => {
    const skins = resolveActiveIconSkins(draft);
    return Object.fromEntries(Object.entries(skins).filter((entry): entry is [string, string] => typeof entry[1] === "string" && /^https?:\/\//i.test(entry[1])));
  });
  const [uploadTarget, setUploadTarget] = useState<DesktopIconId | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<{ iconId: DesktopIconId; assetId: string } | null>(null);
  const [confirmDeleteDock, setConfirmDeleteDock] = useState(false);
  const [customApps, setCustomApps] = useState<InstalledCustomApp[]>(() => (
    typeof window === "undefined" ? [] : loadInstalledCustomApps()
  ));

  const activeSkins = resolveActiveIconSkins(draft);
  const allAssetIds = Object.values(activeSkins).filter(Boolean) as string[];
  const iconSkinItems = useMemo<IconSkinItem[]>(() => [
    ...BUILTIN_ICON_SKIN_IDS.map((id) => ({
      id,
      label: ICONS[id].label,
      builtinId: id,
    })),
    ...customApps.map((app) => ({
      id: toCustomAppIconId(app.id),
      label: app.name,
      builtinId: null,
      iconDataUrl: app.iconDataUrl,
    })),
  ], [customApps]);

  useEffect(() => {
    const refreshCustomApps = () => setCustomApps(loadInstalledCustomApps());
    refreshCustomApps();
    window.addEventListener(CUSTOM_APPS_UPDATED_EVENT, refreshCustomApps);
    return () => window.removeEventListener(CUSTOM_APPS_UPDATED_EVENT, refreshCustomApps);
  }, []);

  useEffect(() => {
    const idsToLoad = [...allAssetIds];
    if (draft.dockSkinAssetId) idsToLoad.push(draft.dockSkinAssetId);
    if (idsToLoad.length === 0) {
      setThumbs({});
      setDockThumbUrl(null);
      return;
    }
    let cancelled = false;
    getThemeAssetMap(idsToLoad).then((map) => {
      if (cancelled) return;
      setThumbs(map);
      setDockThumbUrl(draft.dockSkinAssetId ? map[draft.dockSkinAssetId] ?? null : null);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allAssetIds.join(","), draft.dockSkinAssetId]);

  const triggerUpload = useCallback((iconId: DesktopIconId) => {
    setUploadTarget(iconId);
    fileRef.current?.click();
  }, []);

  const handleUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !uploadTarget) return;
    e.target.value = "";

    try {
      const assetId = await saveThemeAssetFromBlob(file, "icon_skin");
      const next = updateIconSkin(draft, uploadTarget, assetId);
      setIconUrlDrafts(current => ({ ...current, [uploadTarget]: "" }));
      onDraftChange(next);
      await onApply(next);
      const map = await getThemeAssetMap(
        (Object.values(resolveActiveIconSkins(next)).filter(Boolean) as string[])
      );
      setThumbs(map);
    } catch (error) {
      onNotice(describeAssetSaveError(error));
    }
    setUploadTarget(null);
  }, [draft, uploadTarget, onDraftChange, onApply, onNotice]);

  const handleDeleteClick = useCallback((iconId: DesktopIconId, assetId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId({ iconId, assetId });
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!confirmDeleteId) return;
    const { iconId, assetId } = confirmDeleteId;
    setConfirmDeleteId(null);
    const next = updateIconSkin(draft, iconId, null);
    setIconUrlDrafts(current => ({ ...current, [iconId]: "" }));
    onDraftChange(next);
    await onApply(next);
    if (!/^https?:\/\//i.test(assetId)) await deleteThemeAsset(assetId);
    onNotice("已还原默认图标");
  }, [confirmDeleteId, draft, onDraftChange, onApply, onNotice]);

  const handleApplyIconUrl = useCallback(async (iconId: DesktopIconId) => {
    const value = (iconUrlDrafts[iconId] || "").trim();
    if (value && !/^https?:\/\//i.test(value)) {
      onNotice("图标 URL 必须以 http:// 或 https:// 开头");
      return;
    }
    const next = updateIconSkin(draft, iconId, value || null);
    onDraftChange(next);
    await onApply(next);
    if (value) setThumbs(current => ({ ...current, [value]: value }));
    onNotice(value ? "已应用图床图标" : "已还原默认图标");
  }, [draft, iconUrlDrafts, onDraftChange, onApply, onNotice]);

  const triggerDockUpload = useCallback(() => {
    dockFileRef.current?.click();
  }, []);

  const handleDockUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      const assetId = await saveThemeAssetFromBlob(file, "dock_skin");
      const next = normalizeThemeProfile({ ...draft, dockSkinAssetId: assetId });
      onDraftChange(next);
      await onApply(next);
      const map = await getThemeAssetMap([assetId]);
      setDockThumbUrl(map[assetId] ?? null);
    } catch (error) {
      onNotice(describeAssetSaveError(error));
    }
  }, [draft, onDraftChange, onApply, onNotice]);

  const handleDockDeleteClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteDock(true);
  }, []);

  const handleDockDeleteConfirm = useCallback(async () => {
    setConfirmDeleteDock(false);
    const assetId = draft.dockSkinAssetId;
    const next = normalizeThemeProfile({ ...draft, dockSkinAssetId: null });
    onDraftChange(next);
    await onApply(next);
    if (assetId) await deleteThemeAsset(assetId);
    setDockThumbUrl(null);
    onNotice("已还原 DOCK 栏背景");
  }, [draft, onDraftChange, onApply, onNotice]);

  const handleResetAll = useCallback(async () => {
    const ids = Object.values(activeSkins).filter(Boolean) as string[];
    if (draft.dockSkinAssetId) ids.push(draft.dockSkinAssetId);
    const cleared: ThemeProfile = {
      ...draft,
      iconSkins: {},
      iconSchemes: draft.iconSchemes.map(s =>
        s.id === draft.activeIconSchemeId
          ? { ...s, iconSkins: {}, updatedAt: new Date().toISOString() }
          : s
      ),
      dockSkinAssetId: null,
    };
    const next = normalizeThemeProfile(cleared);
    onDraftChange(next);
    await onApply(next);
    await Promise.all(ids.filter(id => !/^https?:\/\//i.test(id)).map(id => deleteThemeAsset(id)));
    setThumbs({});
    setIconUrlDrafts({});
    setDockThumbUrl(null);
    onNotice("已还原全部图标");
  }, [activeSkins, draft, onDraftChange, onApply, onNotice]);

  return (
    <div className="theme-section-page" data-bottom-reserve style={{ gap: 14 }}>
      <h3 className="appearance-menu-section-title">Icons</h3>
      <div className="is-grid">
        {iconSkinItems.map(item => {
          const skinAssetId = activeSkins[item.id];
          const skinUrl = skinAssetId ? thumbs[skinAssetId] : null;
          const previewUrl = skinUrl ?? item.iconDataUrl ?? null;
          return (
            <div key={item.id} className="is-cell" style={{ minWidth: 0, alignSelf: "start" }}>
              <div className="is-frame" onClick={() => triggerUpload(item.id)} {...(previewUrl ? { "data-skinned": "" } : {})}>
                {previewUrl ? (
                  <img className="is-frame-img" src={previewUrl} alt="" />
                ) : item.builtinId ? (
                  <IconGlyph id={item.builtinId} className="is-frame-glyph" />
                ) : (
                  <IconGlyph id="appmarket" className="is-frame-glyph" />
                )}
                {skinAssetId && (
                  <button className="ui-card-delete" onClick={e => handleDeleteClick(item.id, skinAssetId, e)}>×</button>
                )}
              </div>
              <span className="is-label">{item.label}</span>
              <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 4, marginTop: 5 }}>
                <input
                  type="url"
                  inputMode="url"
                  value={iconUrlDrafts[item.id] ?? (/^https?:\/\//i.test(skinAssetId || "") ? skinAssetId : "")}
                  placeholder="图床 URL"
                  aria-label={`${item.label}图标 URL`}
                  onChange={(event) => setIconUrlDrafts(current => ({ ...current, [item.id]: event.target.value }))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleApplyIconUrl(item.id);
                    }
                  }}
                  style={{ width: "100%", minWidth: 0, height: 26, padding: "0 6px", border: "1px solid rgba(100,116,139,.18)", borderRadius: 7, background: "rgba(255,255,255,.72)", color: "inherit", fontSize: 9, outline: "none" }}
                />
                <button
                  type="button"
                  onClick={() => void handleApplyIconUrl(item.id)}
                  style={{ width: "100%", height: 24, border: 0, borderRadius: 7, background: "rgba(100,116,139,.11)", color: "inherit", fontSize: 9, fontWeight: 600 }}
                >
                  应用 URL
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <p className="is-empty-hint">点击图标可上传图片，也可以在每个图标下粘贴图床直链</p>

      <h3 className="appearance-menu-section-title">Dock</h3>
      <div
        className="is-dock-preview"
        onClick={triggerDockUpload}
        {...(dockThumbUrl ? { "data-skinned": "" } : {})}
      >
        {dockThumbUrl ? (
          <>
            <img className="is-dock-preview-img" src={dockThumbUrl} alt="" />
            <button className="ui-card-delete" onClick={handleDockDeleteClick}>×</button>
          </>
        ) : (
          <span className="is-empty-hint">点击上传 DOCK 栏背景</span>
        )}
      </div>

      {(Object.keys(activeSkins).length > 0 || draft.dockSkinAssetId) && (
        <button
          type="button"
          className="inline-flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-[20px] border border-black/10 bg-white px-4 text-xs font-bold text-gray-800 shadow-sm transition-all hover:bg-gray-50 hover:shadow-md active:scale-95 focus:outline-none"
          onClick={handleResetAll}
        >
          <RotateCcw size={15} strokeWidth={1.8} />
          <span>全部还原</span>
        </button>
      )}

      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleUpload} />
      <input ref={dockFileRef} type="file" accept="image/*" className="hidden" onChange={handleDockUpload} />

      {confirmDeleteId && (
        <ConfirmDialog
          title="确定要还原这个图标吗？"
          message="将恢复为默认图标样式。"
          icon={AlertCircle}
          variant="danger"
          confirmLabel="还原"
          cancelLabel="取消"
          onConfirm={handleDeleteConfirm}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}

      {confirmDeleteDock && (
        <ConfirmDialog
          title="确定要还原 DOCK 栏背景吗？"
          message="将恢复为默认毛玻璃效果。"
          icon={AlertCircle}
          variant="danger"
          confirmLabel="还原"
          cancelLabel="取消"
          onConfirm={handleDockDeleteConfirm}
          onCancel={() => setConfirmDeleteDock(false)}
        />
      )}
    </div>
  );
}

/* ══════════════════════════════════════════
   Wallpaper Page
   ══════════════════════════════════════════ */

function WallpaperPage({
  draft,
  onDraftChange,
  onApply,
  onNotice,
}: {
  draft: ThemeProfile;
  onDraftChange: (next: ThemeProfile) => void;
  onApply: (next: ThemeProfile) => Promise<void> | void;
  onNotice: (text: string) => void;
}) {
  const ios = useNativeSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [sliderDraft, setSliderDraft] = useState<ThemeProfile>(draft);
  const sliderDraftRef = useRef<ThemeProfile>(draft);
  const sliderFrameRef = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), 1500);
  }, []);

  const library = draft.wallpaperLibrary;
  const hasWallpaper = !!draft.wallpaperAssetId;

  useEffect(() => {
    sliderDraftRef.current = draft;
    setSliderDraft(draft);
  }, [
    draft.wallpaperAssetId,
    draft.wallpaperOpacity,
    draft.wallpaperBlur,
    draft.wallpaperScale,
    draft.wallpaperX,
    draft.wallpaperY,
  ]);

  useEffect(() => {
    return () => {
      if (sliderFrameRef.current !== null) cancelAnimationFrame(sliderFrameRef.current);
    };
  }, []);

  const scheduleSliderPreview = useCallback(() => {
    if (sliderFrameRef.current !== null) return;
    sliderFrameRef.current = requestAnimationFrame(() => {
      sliderFrameRef.current = null;
      onDraftChange(sliderDraftRef.current);
    });
  }, [onDraftChange]);

  // Load thumbnails when library contents change (join for stable dep)
  useEffect(() => {
    if (library.length === 0) {
      setThumbs({});
      return;
    }
    let cancelled = false;
    getThemeAssetMap(library).then((map) => {
      if (!cancelled) setThumbs(map);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library.join(",")]);

  const handleUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset input so same file can be re-selected
    e.target.value = "";

    try {
      const assetId = await saveThemeAssetFromBlob(file, "wallpaper");
      const updatedLibrary = [...draft.wallpaperLibrary, assetId];
      const next = normalizeThemeProfile({
        ...draft,
        wallpaperAssetId: assetId,
        wallpaperLibrary: updatedLibrary,
      });
      onDraftChange(next);
      await onApply(next);
      // Reload thumbnails for the new asset
      const map = await getThemeAssetMap(next.wallpaperLibrary);
      setThumbs(map);
    } catch (error) {
      onNotice(describeAssetSaveError(error));
    }
  }, [draft, onDraftChange, onApply, onNotice]);

  const handleSelect = useCallback(async (assetId: string) => {
    if (draft.wallpaperAssetId === assetId) {
      const next = normalizeThemeProfile({ ...draft, wallpaperAssetId: null });
      onDraftChange(next);
      await onApply(next);
      showToast("\u5DF2\u53D6\u6D88\u5E94\u7528\u58C1\u7EB8");
      return;
    }
    const next = normalizeThemeProfile({
      ...draft,
      wallpaperAssetId: assetId,
    });
    onDraftChange(next);
    await onApply(next);
    showToast("\u5DF2\u5207\u6362\u58C1\u7EB8");
  }, [draft, onDraftChange, onApply, showToast]);

  const handleDeleteClick = useCallback((assetId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(assetId);
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!confirmDeleteId) return;
    const assetId = confirmDeleteId;
    const updatedLibrary = draft.wallpaperLibrary.filter((id) => id !== confirmDeleteId);
    const next = normalizeThemeProfile({
      ...draft,
      wallpaperAssetId: draft.wallpaperAssetId === confirmDeleteId ? null : draft.wallpaperAssetId,
      wallpaperLibrary: updatedLibrary,
    });
    setConfirmDeleteId(null);
    onDraftChange(next);
    await onApply(next);
    await deleteThemeAsset(assetId);
  }, [confirmDeleteId, draft, onDraftChange, onApply]);

  const handleDeleteCancel = useCallback(() => {
    setConfirmDeleteId(null);
  }, []);

  const handleSliderChange = useCallback((field: WallpaperSliderField, value: number) => {
    const next = normalizeThemeProfile({ ...sliderDraftRef.current, [field]: value });
    sliderDraftRef.current = next;
    setSliderDraft(next);
    scheduleSliderPreview();
  }, [scheduleSliderPreview]);

  const handleSliderCommit = useCallback(() => {
    if (sliderFrameRef.current !== null) {
      cancelAnimationFrame(sliderFrameRef.current);
      sliderFrameRef.current = null;
    }
    const next = sliderDraftRef.current;
    onDraftChange(next);
    onApply(next);
  }, [onApply, onDraftChange]);

  return (
    <div className="theme-section-page" data-bottom-reserve style={{ gap: 14 }}>
      {ios ? (
      <ThemeGroup title="桌面壁纸">
        <ThemeAction icon={Plus} label="添加壁纸" onClick={()=>fileRef.current?.click()} navigate={false}/>
      </ThemeGroup>
      ) : (
      <div className="flex flex-col items-center justify-center pt-2 pb-4 border-b border-black/5">
        <button
          type="button"
          className="inline-flex items-center justify-center gap-1.5 rounded-[20px] bg-black px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-all hover:bg-gray-800 hover:shadow-md active:scale-95 focus:outline-none"
          onClick={() => fileRef.current?.click()}
        >
          <Plus size={15} strokeWidth={1.8} />
          {"\u6DFB\u52A0\u58C1\u7EB8"}
        </button>
        <p className="mt-3 text-[calc(11px*var(--app-text-scale,1))] font-medium text-gray-400">上传并管理个性化桌面壁纸</p>
      </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleUpload}
      />

      {/* Sliders — only when a wallpaper is active */}
      {hasWallpaper && (
        <div className="g-card wp-sliders">
          <div className="wp-slider-row">
            <label>{"\u900F\u660E\u5EA6"}</label>
            <input
              className="ui-slider"
              type="range"
              min={0}
              max={100}
              step="any"
              value={sliderDraft.wallpaperOpacity * 100}
              onChange={(e) => handleSliderChange("wallpaperOpacity", Number(e.target.value) / 100)}
              onMouseUp={handleSliderCommit}
              onTouchEnd={handleSliderCommit}
            />
            <span className="wp-slider-value">{Math.round(sliderDraft.wallpaperOpacity * 100)}</span>
          </div>
          <div className="wp-slider-row">
            <label>{"\u6A21\u7CCA\u5EA6"}</label>
            <input
              className="ui-slider"
              type="range"
              min={0}
              max={24}
              step="any"
              value={sliderDraft.wallpaperBlur}
              onChange={(e) => handleSliderChange("wallpaperBlur", Number(e.target.value))}
              onMouseUp={handleSliderCommit}
              onTouchEnd={handleSliderCommit}
            />
            <span className="wp-slider-value">{Math.round(sliderDraft.wallpaperBlur)}</span>
          </div>
          <div className="wp-slider-row">
            <label>{"\u7F29\u653E\u5EA6"}</label>
            <input
              className="ui-slider"
              type="range"
              min={10}
              max={200}
              step="any"
              value={sliderDraft.wallpaperScale}
              onChange={(e) => handleSliderChange("wallpaperScale", Number(e.target.value))}
              onMouseUp={handleSliderCommit}
              onTouchEnd={handleSliderCommit}
            />
            <span className="wp-slider-value">{Math.round(sliderDraft.wallpaperScale)}%</span>
          </div>
          <div className="wp-slider-row">
            <label>{"X \u504F\u79FB"}</label>
            <input
              className="ui-slider"
              type="range"
              min={0}
              max={100}
              step="any"
              value={sliderDraft.wallpaperX}
              onChange={(e) => handleSliderChange("wallpaperX", Number(e.target.value))}
              onMouseUp={handleSliderCommit}
              onTouchEnd={handleSliderCommit}
            />
            <span className="wp-slider-value">{Math.round(sliderDraft.wallpaperX)}%</span>
          </div>
          <div className="wp-slider-row">
            <label>{"Y \u504F\u79FB"}</label>
            <input
              className="ui-slider"
              type="range"
              min={0}
              max={100}
              step="any"
              value={sliderDraft.wallpaperY}
              onChange={(e) => handleSliderChange("wallpaperY", Number(e.target.value))}
              onMouseUp={handleSliderCommit}
              onTouchEnd={handleSliderCommit}
            />
            <span className="wp-slider-value">{Math.round(sliderDraft.wallpaperY)}%</span>
          </div>
        </div>
      )}

      {/* Wallpaper library grid */}
      {library.length > 0 ? (
        <div className="wp-grid">
          {library.map((assetId, index) => {
            const isActive = draft.wallpaperAssetId === assetId;
            const src = thumbs[assetId];
            return (
              ios ? (
              <div key={assetId} className={`wp-card${isActive ? " wp-card-active" : ""}`}>
                <button type="button" className={styles.wallpaperPick} aria-pressed={isActive} aria-label={`壁纸 ${index + 1}`} onClick={()=>handleSelect(assetId)}>
                  {src ? (
                    <img className="wp-card-img" src={src} alt="" />
                  ) : (
                    <span className="wp-card-img bg-[var(--c-page-body-bg)]" />
                  )}
                  {isActive && <span className="wp-card-badge">使用中</span>}
                </button>
                <button
                  type="button"
                  className="ui-card-delete"
                  onClick={(e) => handleDeleteClick(assetId, e)}
                  aria-label={"\u5220\u9664"}
                >
                  {"\u00D7"}
                </button>
              </div>
              ) : (
              <div
                key={assetId}
                className={`wp-card${isActive ? " wp-card-active" : ""}`}
                onClick={() => handleSelect(assetId)}
                role="button"
                tabIndex={0}
              >
                {src ? (
                  <img className="wp-card-img" src={src} alt="" />
                ) : (
                  <div className="wp-card-img bg-[var(--c-page-body-bg)]" />
                )}
                {isActive && <span className="wp-card-badge">{"\u4F7F\u7528\u4E2D"}</span>}
                <button
                  type="button"
                  className="ui-card-delete"
                  onClick={(e) => handleDeleteClick(assetId, e)}
                  aria-label={"\u5220\u9664"}
                >
                  {"\u00D7"}
                </button>
              </div>
              )
            );
          })}
        </div>
      ) : (
        <p className="wp-empty">{"\u8FD8\u6CA1\u6709\u58C1\u7EB8\uFF0C\u70B9\u51FB\u4E0A\u65B9\u6DFB\u52A0"}</p>
      )}

      {/* Bottom toast */}
      {toast && <div className="wp-toast">{toast}</div>}

      {/* Delete confirmation dialog */}
      {confirmDeleteId && (
        <ConfirmDialog
          title="确定要删除这张壁纸吗？"
          message="删除壁纸后无法恢复。是否继续？"
          icon={AlertCircle}
          variant="danger"
          confirmLabel="删除"
          cancelLabel="取消"
          onConfirm={handleDeleteConfirm}
          onCancel={handleDeleteCancel}
        />
      )}
    </div>
  );
}

/* ══════════════════════════════════════════
   Widget Manager Page
   ══════════════════════════════════════════ */

function WidgetManagerPage({
  widgets,
  onWidgetsChange,
  pageIcons,
  iconSkins,
  wallpaperStyle,
}: {
  widgets: WidgetInstance[];
  onWidgetsChange: (next: WidgetInstance[]) => void;
  pageIcons: DesktopIconLayout;
  iconSkins: Record<string, string | null>;
  wallpaperStyle?: CSSProperties;
}) {
  const [diyTemplates, setDiyTemplates] = useState<DIYWidgetTemplate[]>([]);
  const [showStudio, setShowStudio] = useState<boolean>(false);
  const [editingTemplate, setEditingTemplate] = useState<DIYWidgetTemplate | undefined>(undefined);

  useEffect(() => {
    setDiyTemplates(loadDIYTemplates());
  }, []);

  const mergedCatalog = useMemo(() => {
    const diyEntries = diyTemplates.map(t => ({
      type: t.id as WidgetType,
      name: t.name || "DIY组件",
      desc: t.mode === "image" ? "图片贴纸" : "自定义代码",
      size: t.size,
      track: "freestyle" as const
    }));
    return [...WIDGET_CATALOG, ...diyEntries];
  }, [diyTemplates]);

  return (
    <div className="theme-section-page flex flex-col gap-6" data-bottom-reserve style={{ padding: "16px 20px 0" }}>
      
      {/* Studio Header Toggle */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center justify-center pt-2 pb-4 border-b border-black/5">
          <button
             className={`px-6 py-2.5 rounded-[20px] text-sm font-bold shadow-sm transition-all focus:outline-none ${(showStudio && !editingTemplate) ? 'bg-gray-200 text-gray-700 hover:bg-gray-300' : 'bg-black text-white hover:bg-gray-800 hover:shadow-md active:scale-95'}`}
             onClick={() => {
               if (showStudio && !editingTemplate) {
                 setShowStudio(false);
               } else {
                 setEditingTemplate(undefined);
                 setShowStudio(true);
               }
             }}
          >
            {(showStudio && !editingTemplate) ? "收起面板" : "➕ 创建新组件"}
          </button>
          <p className="text-[calc(11px*var(--app-text-scale,1))] text-gray-400 font-medium mt-3">创建和管理个性化桌面组件</p>
        </div>
        
        {/* 新建面板（顶部）。编辑已有组件改为在该组件下方就地展开。 */}
        {showStudio && !editingTemplate && (
          <div className="rounded-[32px] w-full">
             <DIYWidgetEditor
               template={undefined}
               onClose={() => setShowStudio(false)}
               onSave={(newTemplate) => {
                 const updated = [...diyTemplates, newTemplate];
                 saveDIYTemplates(updated);
                 setDiyTemplates(updated);
                 setShowStudio(false);
               }}
             />
          </div>
        )}
      </div>

      {/* Widget catalog */}
      <div className="wm-catalog" style={{ marginTop: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3 className="wm-catalog-title" style={{ margin: 0 }}>{"\u7EC4\u4EF6\u4ED3\u5E93"}</h3>
          <span className="text-[calc(11px*var(--app-text-scale,1))] text-gray-400 font-medium">长按手机桌面的空白处即可将组件添加到主屏幕</span>
        </div>
        <div className="wm-catalog-list">
          {mergedCatalog.map((entry) => {
            const sizeClass = `wm-cat-size-${entry.size}`;
            const dummyWidget: WidgetInstance = {
              id: `cat-${entry.type}`,
              type: entry.type,
              size: entry.size,
              page: 1,
              row: 1,
              col: 1,
            };
            const isDIY = entry.type.startsWith("diy-");
            const isEditingThis = isDIY && showStudio && editingTemplate?.id === entry.type;
            return (
              <Fragment key={entry.type}>
              <div
                className={`wm-cat-item ${sizeClass} relative group ${isEditingThis ? "wm-cat-active" : ""}`}
                style={{ overflow: "visible" }}
              >
                {isDIY && (
                  <button
                    className="absolute top-0 right-0 translate-x-1/4 -translate-y-1/4 z-20 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center shadow-md border-2 border-white transition-transform active:scale-95"
                    title="删除自制组件"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm("确定要删除这个自制组件吗？桌面上已添加的相关组件可能也会丢失界面。")) {
                         const updated = diyTemplates.filter(t => t.id !== entry.type);
                         saveDIYTemplates(updated);
                         setDiyTemplates(updated);
                         if (editingTemplate?.id === entry.type) { setShowStudio(false); setEditingTemplate(undefined); }
                      }
                    }}
                  >
                   <span className="mb-[2px] leading-none text-sm font-bold">×</span>
                  </button>
                )}
                <div role="button" tabIndex={0} onClick={() => {
                    if(isDIY) {
                      if (isEditingThis) {
                        setShowStudio(false);
                        setEditingTemplate(undefined);
                      } else {
                        const template = diyTemplates.find(t => t.id === entry.type);
                        setEditingTemplate(template);
                        setShowStudio(true);
                      }
                    }
                  }} className="w-full h-full flex flex-col items-center gap-2">
                  <WidgetRenderer widget={dummyWidget} preview />
                  <span className="wm-cat-name">{entry.name}</span>
                </div>
              </div>
              {isEditingThis && (
                <div style={{ flexBasis: "100%", width: "100%" }} className="rounded-[32px]">
                  <DIYWidgetEditor
                    template={editingTemplate}
                    onClose={() => { setShowStudio(false); setEditingTemplate(undefined); }}
                    onSave={(newTemplate) => {
                      const updated = diyTemplates.map(t => t.id === newTemplate.id ? newTemplate : t);
                      saveDIYTemplates(updated);
                      setDiyTemplates(updated);
                      setShowStudio(false);
                      setEditingTemplate(undefined);
                    }}
                  />
                </div>
              )}
              </Fragment>
            );
          })}
        </div>
      </div>
      
    </div>
  );
}


