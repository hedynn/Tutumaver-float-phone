"use client";
import { timerStatus } from "@/lib/bg-timer";
import { pushStatus, bookedUntil } from "@/lib/push-recovery";
import { isPersonalPushCloudActive } from "@/lib/personal-push-cloud";
import { peekAccountPushSubscribed } from "@/lib/push-client";
import { loadAllFollowUpSchedules } from "@/lib/chat-storage";
import { loadTimedWakeSchedules } from "@/lib/timed-wake-storage";
import { loadIdleReconnectRules } from "@/lib/idle-reconnect-storage";
import { loadKeepAlive, saveKeepAlive, keepAliveStatus } from "@/lib/keep-alive";
import {isAndroidApp} from "@/lib/android-runtime";
import {AndroidSettings} from "./settings/android-settings";

import { useState, useEffect, useLayoutEffect, useCallback, useRef, createContext, type CSSProperties, type ReactNode } from "react";
import { Activity, ChevronRight, Check, Database, Fingerprint, Globe, HardDrive, Image, Info, KeyRound, Laptop, Layers, Link2, Loader2, LogOut, Mic, SlidersHorizontal, UserCircle, Wrench, X, RefreshCw, CloudUpload, ChevronLeft, Clock, Timer, Shield, FileText, Zap, Headphones, Images } from "lucide-react";
import { BottomSheet, ConfirmDialog } from "./ui/modal";
import { useAccount } from "@/lib/account-context";
import { isSelfHostedModeEnabled } from "@/lib/self-hosting";
import { changeAccountPassword } from "@/lib/account-client";
import { ApiSettings } from "./settings/api-settings";
import { VoiceSettings } from "./settings/voice-settings";
import { ImageGenerationSettings } from "./settings/image-generation-settings";
import { PresetManager } from "./settings/preset-manager";
import { WorldBookManager } from "./settings/worldbook-manager";
import { RegexManager } from "./settings/regex-manager";
import { VoiceFavoritesPage } from "./settings/voice-favorites-page";
import { DataManagement } from "./settings/data-management";
import { UserIdentitySettings } from "./settings/user-identity";
import { AboutDeclaration } from "./settings/about-declaration";
import { ContentPromptSettings } from "./settings/content-prompt-settings";
import { AiBehaviorSettings } from "./settings/ai-behavior-settings";

import { BindingManager } from "./settings/binding-manager";
import { CloudServicesPage } from "./settings/cloud-services-setup";
import { ToolboxSettings } from "./settings/toolbox-settings";
import { ModerationCenter } from "./settings/moderation-center";
import { AgentComputerSettings } from "./settings/agent-computer-settings";
import { fetchIsAdmin } from "@/lib/moderation-client";
import { PageShell } from "./ui/page-shell";
import { SettingsControlRow, SettingsGroup, SettingsRow } from "./ui/settings-group";
import { CardGrid, FeaturedCard, type CardItem, type FeaturedCardItem } from "./ui/card-grid";
import { GlassIcon } from "./ui/glass-icon";
import { useIOSControls, NativeSettingsContext } from "@/lib/system-style";
import { Toggle } from "./ui/form";
import { loadChatAppSettings, saveChatAppSettings } from "@/lib/chat-storage";
import { BINDING_ACCENTS, CONTENT_APP_ACCENTS } from "@/lib/ui-accent-colors";

export const SettingsContext = createContext<{
    setSubpageTitle: (title: string | null) => void;
    setOverrideBack: (action: (() => void) | null) => void;
    setSubpageRightAction: (page: string, action: ReactNode | null) => void;
}>({ setSubpageTitle: () => { }, setOverrideBack: () => { }, setSubpageRightAction: () => { } });

type SettingsPageProps = {
    onClose: () => void;
    onNotice: (msg: string) => void;
};

type SubPage =
    | "android"
    | "aiBehavior"
    | "contentPrompts"
    | "main"
    | "api"
    | "voice"
    | "imageGeneration"
    | "presets"
    | "worldbook"
    | "regex"
    | "voiceFavorites"
    | "data"
    | "binding"
    | "identity"
    | "cloud"
    | "toolbox"
    | "agentComputer"
    | "moderation"
    | "about";

const SETTINGS_MENU = [
    { id: "contentPrompts", icon: SlidersHorizontal, label: "内容提示词", desc: "各应用内容方向与生成语言", iconColor: BINDING_ACCENTS.api, glass: "" },
    { id: "aiBehavior", icon: SlidersHorizontal, label: "图片设置", desc: "配图倾向与相册来源权限", iconColor: BINDING_ACCENTS.api, glass: "" },

    { id: "api", icon: HardDrive, label: "API 设置", desc: "大模型接口", iconColor: BINDING_ACCENTS.api , glass: "api" },
    { id: "voice", icon: Mic, label: "语音 API", desc: "语音合成", iconColor: BINDING_ACCENTS.voice , glass: "voice" },
    { id: "imageGeneration", icon: Image, label: "图像生成 API", desc: "模型、参考图与提示词", iconColor: CONTENT_APP_ACCENTS.moments , glass: "image-generation" },
    { id: "presets", icon: Fingerprint, label: "预设", desc: "角色预设", iconColor: BINDING_ACCENTS.preset , glass: "presets" },
    { id: "worldbook", icon: Globe, label: "世界书", desc: "世界观设定", iconColor: BINDING_ACCENTS.worldBook , glass: "worldbook" },
    { id: "regex", icon: Database, label: "正则规则", desc: "文本替换", iconColor: BINDING_ACCENTS.regex , glass: "regex" },
    { id: "voiceFavorites", icon: Layers, label: "语音收藏", desc: "本地回听与按模块导出", iconColor: BINDING_ACCENTS.api, glass: "" },
    { id: "data", icon: Layers, label: "数据管理", desc: "导入导出", iconColor: BINDING_ACCENTS.api , glass: "data" },
    { id: "binding", icon: Link2, label: "配置绑定", desc: "管理全局默认、角色与应用的配置绑定关系", iconColor: BINDING_ACCENTS.identity , glass: "binding" },
    { id: "cloud", icon: CloudUpload, label: "云服务部署", desc: "备份 / 离线推送一站配置", iconColor: BINDING_ACCENTS.api , glass: "" },
    { id: "toolbox", icon: Wrench, label: "聊天工具箱", desc: "外部工具调用", iconColor: BINDING_ACCENTS.voice , glass: "toolbox" },
    { id: "agentComputer", icon: Laptop, label: "角色电脑", desc: "云端小电脑（自部署）", iconColor: BINDING_ACCENTS.memory , glass: "agent-computer" },
    { id: "identity", icon: UserCircle, label: "用户身份", desc: "个人信息", iconColor: BINDING_ACCENTS.identity , glass: "identity" },
    { id: "about", icon: Info, label: "关于与声明", desc: "版本与协议", iconColor: BINDING_ACCENTS.memory , glass: "about" },
] as const;

const accountIconStyle = {
    "--icon-color": BINDING_ACCENTS.identity,
} as CSSProperties;

const passwordIconStyle = {
    "--icon-color": BINDING_ACCENTS.api,
} as CSSProperties;

const logoutIconStyle = {
    "--icon-color": "var(--c-danger)",
} as CSSProperties;

function readKeepAliveStatus() {
    const local = keepAliveStatus();
    const timer = timerStatus();
    const cloud = isPersonalPushCloudActive();
    const push = pushStatus();
    const subscribed = peekAccountPushSubscribed();
    const now = Date.now();
    const unconfirmed = cloud ? [
        ...loadTimedWakeSchedules().filter(item => item.fireAt > now).map(item => `timedwake:${item.id}`),
        ...loadAllFollowUpSchedules().filter(item => item.fireAt > now).map(item => `followup:${item.sessionId}:${item.count + 1}`),
        ...loadIdleReconnectRules().map(item => `idle:${item.id}:${item.consecutiveCount}`),
    ].filter(key => bookedUntil(key) <= now).length : 0;
    return [
        ["保活音频", local.audio],
        ["计时器", timer.mode + " · " + timer.count],
        ["屏幕常亮锁", local.screen],
        ["个人云", !cloud ? "未启用" : !navigator.onLine ? "设备离线" :
            subscribed === null ? "已配置，订阅待确认" : subscribed ? "已订阅" : "未订阅"],
        ["上次心跳响应", push.heartbeat ? new Date(push.heartbeat).toLocaleTimeString() : "本次尚无记录"],
        ["本机已确认的未来预约", String(push.booked)],
        ["未确认排期 / 待撤销", unconfirmed + " / " + push.cancelling],
        ["最近中断", local.lastInterruption || "无"],
        ["音频恢复次数", String(local.recoveries)],
        ["最近云端错误", push.failure || "无"],
    ];
}

function SettingsInfoButton({ label, onClick }: { label: string; onClick: () => void }) {
    return (
        <button
            type="button"
            className="settings-tools-info-btn"
            onClick={onClick}
            aria-label={label}
            title={label}
        >
            <span className="settings-tools-info-circle">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M15.32 18.27L15.10 19.19Q14.09 19.58 13.49 19.79Q12.89 20 12.10 20Q10.88 20 10.21 19.41Q9.53 18.81 9.53 17.90Q9.53 17.54 9.58 17.17Q9.63 16.80 9.74 16.33L10.58 13.37Q10.69 12.94 10.77 12.56Q10.84 12.18 10.84 11.86Q10.84 11.29 10.61 11.07Q10.37 10.85 9.71 10.85Q9.39 10.85 9.05 10.95Q8.71 11.05 8.46 11.14L8.69 10.23Q9.51 9.89 10.26 9.65Q11.01 9.41 11.69 9.41Q12.89 9.41 13.55 10Q14.20 10.58 14.20 11.52Q14.20 11.71 14.16 12.20Q14.11 12.69 13.99 13.09L13.16 16.05Q13.06 16.40 12.98 16.86Q12.89 17.32 12.89 17.55Q12.89 18.14 13.16 18.35Q13.42 18.57 14.07 18.57Q14.38 18.57 14.76 18.46Q15.15 18.35 15.32 18.27M15.54 5.87Q15.54 6.64 14.95 7.18Q14.37 7.73 13.54 7.73Q12.72 7.73 12.13 7.18Q11.54 6.64 11.54 5.87Q11.54 5.10 12.13 4.55Q12.72 4 13.54 4Q14.37 4 14.95 4.55Q15.54 5.10 15.54 5.87" />
                </svg>
            </span>
        </button>
    );
}

function KeepAliveDiagnostics({ onClose }: { onClose: () => void }) {
    const [rows, setRows] = useState(readKeepAliveStatus);
    const ios = useIOSControls();
    if (ios) {
        const groups = [
            { title: "本机状态", entries: rows.slice(0, 3) },
            { title: "云端与排期", entries: rows.slice(3, 7) },
            { title: "恢复与错误", entries: rows.slice(7) },
        ];
        return (
            <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={onClose}>
                <section className="modal-sheet native-settings-editor diagnostic-sheet" role="dialog" aria-modal="true"
                    aria-label="保活运行诊断" onClick={event => event.stopPropagation()}>
                    <div className="modal-header">
                        <button type="button" className="modal-header-btn" aria-label="刷新保活运行诊断"
                            onClick={() => setRows(readKeepAliveStatus())}>
                            <RefreshCw size={19} aria-hidden />
                        </button>
                        <h3 className="modal-title">保活运行诊断</h3>
                        <button type="button" className="modal-header-btn modal-header-btn-action" onClick={onClose}>完成</button>
                    </div>
                    <div className="modal-body diagnostic-report" aria-live="polite">
                        {groups.map(({title, entries}) => (
                            <section key={title}>
                                <h4>{title}</h4>
                                <dl>
                                    {entries.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
                                </dl>
                            </section>
                        ))}
                    </div>
                </section>
            </div>
        );
    }
    return (
        <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={onClose}>
            <div className="modal-sheet" data-ui="modal-sheet" role="dialog" aria-modal="true"
                aria-label="保活运行诊断" onClick={event => event.stopPropagation()}>
                <div className="modal-header" data-ui="modal-header">
                    <span style={{ width: 44 }} />
                    <h3 className="modal-title">保活运行诊断</h3>
                    <button type="button" className="modal-header-btn" aria-label="刷新保活运行诊断"
                        style={{ width: 44, height: 44, marginBlock: -8, background: "none", boxShadow: "none", border: 0, color: "inherit", WebkitTapHighlightColor: "transparent" }}
                        onClick={() => setRows(readKeepAliveStatus())}>
                        <RefreshCw size="var(--app-dialog-title-size, calc(15.3px * var(--app-text-scale, 1)))" aria-hidden="true" />
                    </button>
                </div>
                <div className="modal-body modal-body-tight" data-ui="modal-body">
                    <dl className="menu-group" style={{ margin: 0 }}>
                        {rows.map(([name, value]) => (
                            <div className="menu-item" key={name} style={{ justifyContent: "space-between", fontSize: "calc(13px * var(--app-text-scale, 1))" }}>
                                <dt>{name}</dt>
                                <dd style={{ margin: 0, textAlign: "right", color: "var(--c-text-secondary)" }}>{value}</dd>
                            </div>
                        ))}
                    </dl>
                    <button type="button" className="w-full py-3 text-sm font-semibold" onClick={onClose}>完成</button>
                </div>
            </div>
        </div>
    );
}

export function PhoneSettingsApp({ onClose, onNotice }: SettingsPageProps) {
    const ios = useIOSControls();
    const [currentPage, setCurrentPage] = useState<SubPage>("main");
    const [subpageTitle, setSubpageTitle] = useState<string | null>(null);
    const [subpageRightActions, setSubpageRightActions] = useState<Record<string, ReactNode>>({});
    const [overrideBack, setOverrideBack] = useState<(() => void) | null>(null);
    const [timeAware, setTimeAware] = useState(true);
    const [promptViewerEnabled, setPromptViewerEnabled] = useState(false);
    const [quickActionEnabled, setQuickActionEnabled] = useState(false);
    const [errorDiagnosticsEnabled, setErrorDiagnosticsEnabled] = useState(false);
    const [floatingDockEnabled, setFloatingDockEnabled] = useState(false);
    const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
    const [floatingDockSheetOpen, setFloatingDockSheetOpen] = useState(false);
    const [keepAlive, setKeepAlive] = useState(false);
    // 角色电脑：施工中弹窗（返回 / 仍要看看）
    const pageBodyRef = useRef<HTMLDivElement | null>(null);

    // ── 账号：显示当前登录 / 修改密码 / 退出登录 ──
    const selfHostedMode = isSelfHostedModeEnabled();
    const { account, logout } = useAccount();
    const [pwdModalOpen, setPwdModalOpen] = useState(false);
    const [oldPwd, setOldPwd] = useState("");
    const [newPwd, setNewPwd] = useState("");
    const [confirmPwd, setConfirmPwd] = useState("");
    const [pwdBusy, setPwdBusy] = useState(false);
    const [pwdError, setPwdError] = useState("");
    const [confirmLogout, setConfirmLogout] = useState(false);
    const [accountSheetOpen, setAccountSheetOpen] = useState(false);

    // ── 管理中心入口：仅 role=admin 的账号可见 ──
    const [isAdmin, setIsAdmin] = useState(false);
    useEffect(() => {
        if (selfHostedMode || !account) return;
        let cancelled = false;
        void fetchIsAdmin().then(result => { if (!cancelled) setIsAdmin(result); });
        return () => { cancelled = true; };
    }, [selfHostedMode, account]);

    const closePwdModal = () => {
        if (pwdBusy) return;
        setPwdModalOpen(false);
        setOldPwd("");
        setNewPwd("");
        setConfirmPwd("");
        setPwdError("");
    };

    const handleChangePassword = async () => {
        if (pwdBusy) return;
        if (!oldPwd || !newPwd) { setPwdError("请填写当前密码和新密码。"); return; }
        if (newPwd.length < 6) { setPwdError("新密码至少需要 6 位。"); return; }
        if (newPwd !== confirmPwd) { setPwdError("两次输入的新密码不一致。"); return; }
        setPwdBusy(true);
        setPwdError("");
        try {
            const result = await changeAccountPassword({ oldPassword: oldPwd, newPassword: newPwd });
            if (!result.ok) { setPwdError(result.error || "修改失败。"); return; }
            setPwdModalOpen(false);
            setOldPwd("");
            setNewPwd("");
            setConfirmPwd("");
            onNotice("密码已修改");
        } finally {
            setPwdBusy(false);
        }
    };

    const handleCopyUsername = () => {
        if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(account.username).then(() => onNotice("用户名已复制"));
        } else {
            onNotice(`用户名：${account.username}`);
        }
    };

    const defaultTitle = currentPage === "main"
        ? "设置"
        : currentPage === "api" || currentPage === "voice" || currentPage === "imageGeneration" || currentPage === "presets" || currentPage === "worldbook" || currentPage === "regex" || currentPage === "identity"
            ? ""
            : currentPage === "moderation"
                ? "管理中心"
                : SETTINGS_MENU.find(m => m.id === currentPage)?.label || "设置";
    const title = subpageTitle || (currentPage === "android" ? "关于与更新" : ios && currentPage === "identity" ? "个人资料" : defaultTitle || (ios && SETTINGS_MENU.find(m => m.id === currentPage)?.label));

    const setSubpageRightAction = useCallback((page: string, action: ReactNode | null) => {
        setSubpageRightActions(prev => {
            if (action === null) {
                const next = { ...prev };
                delete next[page];
                return next;
            }
            return { ...prev, [page]: action };
        });
    }, []);

    const handleBack = () => {
        if (overrideBack) {
            overrideBack();
        } else if (currentPage !== "main") {
            if (pwdModalOpen) { closePwdModal(); return; }
            if (confirmLogout) { setConfirmLogout(false); return; }
            setCurrentPage("main");
            setSubpageTitle(null);
            setOverrideBack(null);
        } else {
            onClose();
        }
    };

    const settingRow = (id: typeof SETTINGS_MENU[number]["id"], description?: string) => {
        const item = SETTINGS_MENU.find(entry => entry.id === id)!;
        const Icon = id === "aiBehavior" ? Images : id === "voiceFavorites" ? Headphones : item.icon;
        return <SettingsRow key={id} id={id} icon={<Icon size={18} strokeWidth={2} />}
            label={item.label} accessibleLabel={item.label + "，" + (description ?? item.desc)}
            onClick={() => setCurrentPage(id)} />;
    };
    const makeCardItem = (item: typeof SETTINGS_MENU[number]): CardItem => ({
        id: item.id,
        icon: item.icon,
        label: item.label,
        desc: item.desc,
        iconColor: item.iconColor,
        glassIcon: item.glass,
        onClick: () => {
            // 施工中：角色电脑先弹提示，可选择仍要看看
            setCurrentPage(item.id as SubPage);
        },
    });

    const handleTimeAwareChange = useCallback((next: boolean) => {
        setTimeAware(next);
        saveChatAppSettings({ ...loadChatAppSettings(), timeAware: next });
        if (!ios) onNotice(next ? "已开启全局真实时间感知" : "已关闭全局真实时间感知");
    }, [ios, onNotice]);

    const handlePromptViewerChange = useCallback((next: boolean) => {
        setPromptViewerEnabled(next);
        saveChatAppSettings({ ...loadChatAppSettings(), promptViewerEnabled: next });
        if (!ios) onNotice(next ? "已开启提示词查看器" : "已关闭提示词查看器");
    }, [ios, onNotice]);

    const handleQuickActionChange = useCallback((next: boolean) => {
        setQuickActionEnabled(next);
        saveChatAppSettings({ ...loadChatAppSettings(), quickActionEnabled: next });
        if (!ios) onNotice(next ? "已开启快捷操作" : "已关闭快捷操作");
    }, [ios, onNotice]);

    const handleErrorDiagnosticsChange = useCallback((next: boolean) => {
        setErrorDiagnosticsEnabled(next);
        saveChatAppSettings({ ...loadChatAppSettings(), errorDiagnosticsEnabled: next });
        if (!ios) onNotice(next ? "错误诊断已开启，请再试一次刚才的操作" : "错误诊断已关闭");
    }, [ios, onNotice]);

    const handleFloatingDockChange = useCallback((next: boolean) => {
        setFloatingDockEnabled(next);
        saveChatAppSettings({ ...loadChatAppSettings(), floatingDockEnabled: next });
        if (!ios) onNotice(next ? "已开启悬浮球贴边收拢" : "已关闭悬浮球贴边收拢");
    }, [ios, onNotice]);

    const handleKeepAliveChange = useCallback((next: boolean) => {
        setKeepAlive(next);
        saveKeepAlive(next);
        if (!ios) onNotice(next ? "已开启后台保活" : "已关闭后台保活");
    }, [ios, onNotice]);

    const imageGenerationItem = SETTINGS_MENU.find(i => i.id === "imageGeneration")!;
    const imageGenerationFeaturedItem: FeaturedCardItem = {
        id: imageGenerationItem.id,
        icon: imageGenerationItem.icon,
        label: imageGenerationItem.label,
        desc: imageGenerationItem.desc,
        iconColor: imageGenerationItem.iconColor,
        glassIcon: imageGenerationItem.glass,
        onClick: () => setCurrentPage("imageGeneration"),
    };

    const cloudItem = SETTINGS_MENU.find(i => i.id === "cloud")!;
    const cloudFeaturedItem: FeaturedCardItem = {
        id: cloudItem.id,
        icon: cloudItem.icon,
        label: cloudItem.label,
        desc: cloudItem.desc,
        iconColor: cloudItem.iconColor,
        onClick: () => setCurrentPage("cloud"),
    };

    const agentComputerItem = SETTINGS_MENU.find(i => i.id === "agentComputer")!;
    const agentComputerFeaturedItem: FeaturedCardItem = {
        id: agentComputerItem.id,
        icon: agentComputerItem.icon,
        label: agentComputerItem.label,
        desc: agentComputerItem.desc,
        iconColor: agentComputerItem.iconColor,
        glassIcon: agentComputerItem.glass,
        onClick: () => setCurrentPage("agentComputer"),
    };

    const bindingItem = SETTINGS_MENU.find(i => i.id === "binding")!;
    const bindingFeaturedItem: FeaturedCardItem = {
        id: bindingItem.id,
        icon: bindingItem.icon,
        label: bindingItem.label,
        desc: bindingItem.desc,
        iconColor: bindingItem.iconColor,
        glassIcon: bindingItem.glass,
        onClick: () => setCurrentPage("binding"),
    };

    const profileAvatar = ios && <span className="settings-profile-avatar" aria-hidden="true">
        {(!selfHostedMode && (account?.displayName || account?.username)?.trim() && Array.from((account.displayName || account.username).trim())[0].toUpperCase()) || <UserCircle size={31} strokeWidth={1.5} />}
    </span>;
    const renderSubPage = () => {
        switch (currentPage) {
            case "android": return <AndroidSettings onNotice={onNotice}/>;
            case "contentPrompts": return <ContentPromptSettings />;
            case "aiBehavior": return <AiBehaviorSettings />;

            case "api":
                return <ApiSettings />;
            case "voice":
                return <VoiceSettings />;
            case "imageGeneration":
                return <ImageGenerationSettings />;
            case "presets":
                return <PresetManager isActive />;
            case "worldbook":
                return <WorldBookManager isActive />;
            case "regex":
                return <RegexManager isActive />;
            case "voiceFavorites":
                return <VoiceFavoritesPage />;
            case "data":
                return <DataManagement onNotice={onNotice} />;
            case "binding":
                return <BindingManager />;
            case "cloud":
                return <CloudServicesPage />;
            case "toolbox":
                return <ToolboxSettings />;
            case "agentComputer":
                return <AgentComputerSettings onNotice={onNotice} />;
            case "moderation":
                return <ModerationCenter onNotice={onNotice} />;
            case "identity":
                if (ios) return <UserIdentitySettings accountSection={!selfHostedMode && account ? <>
                    <div className="settings-profile-detail">
                        {profileAvatar}
                        <strong>{account.displayName || account.username}</strong>
                        {account.displayName && <span>@{account.username}</span>}
                    </div>
                    <SettingsGroup title="登录与安全">
                        <SettingsControlRow label="用户名" value={`@${account.username}`}
                            control={<button type="button" className="native-settings-action" onClick={handleCopyUsername}>复制</button>} />
                        <SettingsRow icon={<KeyRound size={19} />} label="修改密码" onClick={() => setPwdModalOpen(true)} />
                    </SettingsGroup>
                </> : null} accountFooter={!selfHostedMode && account ? <SettingsGroup>
                    <SettingsControlRow label={<button type="button" className="native-settings-action" data-danger
                        onClick={() => setConfirmLogout(true)}>退出登录</button>} />
                </SettingsGroup> : null} />;
                return <UserIdentitySettings />;
            case "about":
                return <AboutDeclaration />;
            default:
                return null;
        }
    };

    const menuOffset = useRef(0);
    useLayoutEffect(() => {
        const body = pageBodyRef.current;
        if (!body) return;
        if (!ios) { body.scrollTop = 0; return; }
        body.scrollTop = currentPage === "main" ? menuOffset.current : 0;
        if (currentPage !== "main") return;
        const remember = () => { menuOffset.current = Math.max(0, body.scrollTop); };
        body.addEventListener("scroll", remember, { passive: true });
        return () => body.removeEventListener("scroll", remember);
    }, [currentPage, ios]);

    // Check for pending mascot navigation mode on mount (stored by desktop-shell)
    useEffect(() => {
        const pending = sessionStorage.getItem("mascot-settings-mode");
        if (pending) {
            sessionStorage.removeItem("mascot-settings-mode");
            if (SETTINGS_MENU.some(m => m.id === pending)) {
                setCurrentPage(pending as SubPage);
            }
        }
    }, []);

    useEffect(() => {
        const settings = loadChatAppSettings();
        setTimeAware(settings.timeAware !== false);
        setPromptViewerEnabled(settings.promptViewerEnabled === true);
        setQuickActionEnabled(settings.quickActionEnabled === true);
        setErrorDiagnosticsEnabled(settings.errorDiagnosticsEnabled === true);
        setFloatingDockEnabled(settings.floatingDockEnabled === true);
        setKeepAlive(loadKeepAlive());
    }, []);

    // Listen for mascot navigation mode (e.g. jump to worldbook/regex tab)
    useEffect(() => {
        const onMode = (e: Event) => {
            const { mode } = (e as CustomEvent).detail ?? {};
            if (mode && SETTINGS_MENU.some(m => m.id === mode)) {
                setCurrentPage(mode as SubPage);
            }
        };
        window.addEventListener("mascot-navigate-mode", onMode);
        return () => window.removeEventListener("mascot-navigate-mode", onMode);
    }, []);

    // Listen for internal settings tab navigation (e.g. mascot "修改绑定" button)
    useEffect(() => {
        const onNav = (e: Event) => {
            const { page } = (e as CustomEvent).detail ?? {};
            if (page) setCurrentPage(page as SubPage);
        };
        window.addEventListener("settings-navigate", onNav);
        return () => window.removeEventListener("settings-navigate", onNav);
    }, []);

    return (
      <NativeSettingsContext.Provider value={ios}>
        <SettingsContext.Provider value={{ setSubpageTitle, setOverrideBack, setSubpageRightAction }}>
            <PageShell className={ios ? "ios-settings" : "settings-unified"} largeTitleKey={ios ? currentPage : undefined} title={ios && currentPage === "main" ? "" : title} onBack={handleBack} backContent={!ios || currentPage === "main" ? undefined : <><ChevronLeft size={23} strokeWidth={2} /><span>{subpageTitle ? "返回" : "设置"}</span></>} rightAction={currentPage !== "main" ? subpageRightActions[currentPage] : undefined} bodyRef={pageBodyRef}>
                {currentPage === "main" && ios && (
                    <div className="page-menu settings-main-menu">
                        <h1 className="native-settings-page-title">设置</h1>
                        <SettingsGroup>
                            <SettingsRow id="identity" variant="profile" icon={profileAvatar}
                                label={(!selfHostedMode && (account?.displayName || account?.username)) || "用户身份"}
                                description={!selfHostedMode && account ? "用户身份、账号与安全" : "管理身份卡片与个人资料"}
                                onClick={() => setCurrentPage("identity")} />
                        </SettingsGroup>
                        <SettingsGroup title="模型与接口">
                            {settingRow("api")}
                            {settingRow("voice")}
                            {settingRow("imageGeneration")}
                        </SettingsGroup>
                        <SettingsGroup title="角色与内容">
                            {(["binding", "presets", "worldbook", "regex", "contentPrompts", "aiBehavior"] as const).map(id => settingRow(id))}
                        </SettingsGroup>
                        <SettingsGroup title="储存与备份">
                            {settingRow("data", "导入、导出与备份")}
                            {settingRow("voiceFavorites")}
                        </SettingsGroup>
                        <SettingsGroup title="连接与工具">
                            {settingRow("cloud")}
                            {settingRow("toolbox")}
                            {settingRow("agentComputer")}
                        </SettingsGroup>
                        <SettingsGroup title="运行设置">
                            <SettingsControlRow icon={<Clock size={18} />} label="真实时间感知" description="在历史事件中加入时间戳"
                                control={<Toggle checked={timeAware} onChange={handleTimeAwareChange} className="settings-toggle-control" />} />
                            <SettingsControlRow icon={<Timer size={18} />} label={<span className="native-settings-inline">后台保活<SettingsInfoButton label="保活运行诊断" onClick={() => setDiagnosticsOpen(true)} /></span>}
                                description="延长后台运行时间，返回时自动恢复"
                                control={<Toggle checked={keepAlive} onChange={handleKeepAliveChange} className="settings-toggle-control" />} />
                        </SettingsGroup>
                        {isAdmin && <SettingsGroup title="管理">
                            <SettingsRow icon={<Shield size={18} />} label="管理中心" description="举报队列、应用审核与用户封禁" onClick={() => setCurrentPage("moderation")} />
                        </SettingsGroup>}
                        <SettingsGroup title="悬浮工具" trailing={<SettingsInfoButton label="悬浮球偏好设置" onClick={() => setFloatingDockSheetOpen(true)} />}>
                            <SettingsControlRow icon={<FileText size={18} />} label="提示词查看器" description="查看当前发送的提示词"
                                control={<Toggle checked={promptViewerEnabled} onChange={handlePromptViewerChange} className="settings-toggle-control" />} />
                            <SettingsControlRow icon={<Zap size={18} />} label="快捷操作" description="快速切换 API 与世界书"
                                control={<Toggle checked={quickActionEnabled} onChange={handleQuickActionChange} className="settings-toggle-control" />} />
                            <SettingsControlRow icon={<Activity size={18} strokeWidth={1.8} />} label="错误诊断悬浮球" description="重试后查看报错原因和建议"
                                control={<Toggle checked={errorDiagnosticsEnabled} onChange={handleErrorDiagnosticsChange} className="settings-toggle-control" />} />
                        </SettingsGroup>
                        <SettingsGroup title="关于">
                            {isAndroidApp() && <SettingsRow id="android" icon={<Info size={18} />} label="关于与更新" description="版本、导入更新包与网站服务" onClick={() => setCurrentPage("android")} />}
                            {settingRow("about")}
                        </SettingsGroup>
                        {diagnosticsOpen && <KeepAliveDiagnostics onClose={() => setDiagnosticsOpen(false)} />}
                        {floatingDockSheetOpen && (
                            <BottomSheet compact closeLabel="完成" title="悬浮球设置" onClose={() => setFloatingDockSheetOpen(false)}>
                                <div className="dock-preference">
                                    <span>贴边时半透明收起</span>
                                    <Toggle checked={floatingDockEnabled} onChange={handleFloatingDockChange} className="settings-toggle-control" />
                                </div>
                            </BottomSheet>
                        )}
                    </div>
                )}
                {currentPage === (ios ? "identity" : "main") && <>
                    {pwdModalOpen && (
                        <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={closePwdModal}>
                            <div className={ios ? "modal-sheet native-settings-editor" : "modal-sheet"} data-ui="modal-sheet" role="dialog" aria-modal="true" aria-label="修改密码" onClick={event => event.stopPropagation()}>
                                <div className="modal-header" data-ui="modal-header">
                                    <button type="button" aria-label="取消" className="modal-header-btn modal-header-btn-muted" onClick={closePwdModal} disabled={pwdBusy}><X size={18} /></button>
                                    <h3 className="modal-title">修改密码</h3>
                                    <button type="button" aria-label="确认修改密码" className="modal-header-btn modal-header-btn-action" onClick={() => void handleChangePassword()} disabled={pwdBusy}>
                                        {pwdBusy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                                    </button>
                                </div>
                                <div className="modal-body" data-ui="modal-body">
                                    <div className="flex flex-col gap-3 px-1">
                                        <input type="password" className="ui-input" placeholder="当前密码" autoComplete="current-password"
                                            value={oldPwd} onChange={event => setOldPwd(event.target.value)} />
                                        <input type="password" className="ui-input" placeholder="新密码（至少 6 位）" autoComplete="new-password"
                                            value={newPwd} onChange={event => setNewPwd(event.target.value)} />
                                        <input type="password" className="ui-input" placeholder="确认新密码" autoComplete="new-password"
                                            value={confirmPwd} onChange={event => setConfirmPwd(event.target.value)} />
                                        {pwdError ? <p className="ts-12" style={{ color: "var(--c-danger)" }}>{pwdError}</p> : null}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {confirmLogout && (
                        <ConfirmDialog
                            title="退出登录"
                            message={`当前账号 @${account.username}。退出后需要重新输入用户名和密码才能登录，密码无法找回，请确认已牢记。`}
                            icon={LogOut}
                            variant="danger"
                            confirmLabel="退出登录"
                            onConfirm={() => { setConfirmLogout(false); void logout(); }}
                            onCancel={() => setConfirmLogout(false)}
                        />
                    )}
                </>}
                {currentPage === "main" && !ios && (
                    <div className="page-menu settings-main-menu">
                        {!selfHostedMode && (
                            <button type="button" className="settings-account-card" onClick={() => setAccountSheetOpen(true)}>
                                <span className="settings-account-avatar"><GlassIcon name="account" /></span>
                                <span className="settings-account-copy">
                                    <span className="settings-account-name">{account.displayName || account.username}</span>
                                    <span className="settings-account-sub">账号、密码与登录</span>
                                </span>
                                <ChevronRight size={18} className="settings-account-chevron" />
                            </button>
                        )}
                        <CardGrid
                            label={"API Config"}
                            labelClassName="settings-menu-section-title"
                            items={SETTINGS_MENU.filter(item => ["api", "voice"].includes(item.id)).map(makeCardItem)}
                        />
                        <div className="settings-data-rules-section">
                            <h3 className="settings-menu-section-title">Data & Rules</h3>
                            <div className="mt-[10px] flex flex-col gap-3">
                                <CardGrid
                                    items={SETTINGS_MENU.filter(item => ["presets", "worldbook", "regex", "voiceFavorites", "aiBehavior", "contentPrompts"].includes(item.id)).map(makeCardItem)}
                                />
                                <FeaturedCard item={{...makeCardItem(SETTINGS_MENU.find(item => item.id === "data")!),desc:"导入、导出与备份"}} />
                                <FeaturedCard item={bindingFeaturedItem} />
                            </div>
                        </div>
                        <div className="settings-image-generation-section">
                            <h3 className="settings-menu-section-title">Image Generation</h3>
                            <div className="mt-[10px]">
                                <FeaturedCard item={imageGenerationFeaturedItem} />
                            </div>
                        </div>
                        <div>
                            <h3 className="settings-menu-section-title">Connections</h3>
                            <div className="mt-[10px]">
                                <FeaturedCard item={cloudFeaturedItem} />
                            </div>
                            <div className="mt-[10px]">
                                <FeaturedCard item={{ ...makeCardItem(SETTINGS_MENU.find(item => item.id === "toolbox")!), desc: "外部工具调用" }} />
                            </div>
                            <div className="mt-[10px]">
                                <FeaturedCard item={agentComputerFeaturedItem} />
                            </div>
                        </div>
                        {isAndroidApp()&&<FeaturedCard item={{id:"android",icon:Info,label:"关于与更新",desc:"版本、导入更新包与网站服务",iconColor:BINDING_ACCENTS.api,onClick:()=>setCurrentPage("android")}}/>}
                        <div className="settings-realtime-section">
                            <h3 className="settings-menu-section-title">Runtime</h3>
                            <div className="app-card card-featured settings-toggle-card">
                                <span className="card-icon card-icon-glass">
                                    <GlassIcon name="time-aware" />
                                </span>
                                <div className="card-featured-body">
                                    <div className="card-featured-label">真实时间感知</div>
                                    <div className="card-featured-desc">控制全局历史事件流中是否注入时间戳</div>
                                </div>
                                <Toggle checked={timeAware} onChange={handleTimeAwareChange} className="settings-toggle-control" />
                            </div>
                            <div className="app-card card-featured settings-toggle-card">
                                <span className="card-icon card-icon-glass">
                                    <GlassIcon name="keep-alive" />
                                </span>
                                <div className="card-featured-body">
                                    <div className="card-featured-label" style={{ display: "flex", alignItems: "center" }}>
                                        后台保活
                                        <SettingsInfoButton label="保活运行诊断" onClick={() => setDiagnosticsOpen(true)} />
                                    </div>
                                    <div className="card-featured-desc">尽量延长后台运行时间，返回时自动恢复</div>
                                </div>
                                <Toggle checked={keepAlive} onChange={handleKeepAliveChange} className="settings-toggle-control" />
                            </div>
                        </div>
                        {isAdmin ? (
                            <div className="settings-moderation-section">
                                <h3 className="settings-menu-section-title">Moderation</h3>
                                <div className="app-card card-featured settings-toggle-card" role="button" tabIndex={0} style={{ cursor: "pointer" }} onClick={() => setCurrentPage("moderation")}>
                                    <span className="card-icon card-icon-glass">
                                        <GlassIcon name="moderation" />
                                    </span>
                                    <div className="card-featured-body">
                                        <div className="card-featured-label">管理中心</div>
                                        <div className="card-featured-desc">举报队列、应用审核与用户封禁</div>
                                    </div>
                                    <ChevronRight size={18} className="settings-account-chevron" />
                                </div>
                            </div>
                        ) : null}
                        <div className="settings-tools-section">
                            <div className="settings-tools-header">
                                <div className="settings-tools-title-wrap">
                                    <h3 className="settings-menu-section-title">Tools</h3>
                                    <SettingsInfoButton label="悬浮球偏好设置" onClick={() => setFloatingDockSheetOpen(true)} />
                                </div>
                            </div>
                            <div className="menu-group settings-tools-menu">
                                <div className="menu-item settings-tools-menu-item">
                                    <span className="card-icon card-icon-glass">
                                        <GlassIcon name="prompt-viewer" />
                                    </span>
                                    <span className="settings-tools-menu-copy">
                                        <span className="menu-label appearance-menu-item-label">提示词查看器</span>
                                        <span className="menu-desc settings-tools-menu-desc">开启后显示悬浮按钮，可查看当前提示词</span>
                                    </span>
                                    <span className="menu-right settings-tools-menu-toggle">
                                        <Toggle checked={promptViewerEnabled} onChange={handlePromptViewerChange} className="settings-toggle-control" />
                                    </span>
                                </div>
                                <div className="menu-item settings-tools-menu-item">
                                    <span className="card-icon card-icon-glass">
                                        <GlassIcon name="quick-action" />
                                    </span>
                                    <span className="settings-tools-menu-copy">
                                        <span className="menu-label appearance-menu-item-label">快捷操作</span>
                                        <span className="menu-desc settings-tools-menu-desc">快速切换 API 与世界书</span>
                                    </span>
                                    <span className="menu-right settings-tools-menu-toggle">
                                        <Toggle checked={quickActionEnabled} onChange={handleQuickActionChange} className="settings-toggle-control" />
                                    </span>
                                </div>
                                <div className="menu-item settings-tools-menu-item">
                                    <span className="card-icon card-icon-glass"><Activity size={20} strokeWidth={1.8} /></span>
                                    <span className="settings-tools-menu-copy">
                                        <span className="menu-label appearance-menu-item-label">错误诊断悬浮球</span>
                                        <span className="menu-desc settings-tools-menu-desc">遇到报错时开启，再试一次并查看排查建议</span>
                                    </span>
                                    <span className="menu-right settings-tools-menu-toggle"><Toggle checked={errorDiagnosticsEnabled} onChange={handleErrorDiagnosticsChange} className="settings-toggle-control" /></span>
                                </div>
                            </div>
                        </div>
                        <CardGrid
                            label={"User"}
                            labelClassName="settings-menu-section-title"
                            items={SETTINGS_MENU.filter(item => ["identity", "about"].includes(item.id)).map(makeCardItem)}
                        />
                        {diagnosticsOpen && <KeepAliveDiagnostics onClose={() => setDiagnosticsOpen(false)} />}
                        {floatingDockSheetOpen && (
                            <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={() => setFloatingDockSheetOpen(false)}>
                                <div className="modal-sheet" data-ui="modal-sheet" onClick={event => event.stopPropagation()}>
                                    <div className="modal-header" data-ui="modal-header">
                                        <span style={{ width: 44 }} />
                                        <h3 className="modal-title">悬浮球设置</h3>
                                        <button className="modal-header-btn modal-header-btn-muted" onClick={() => setFloatingDockSheetOpen(false)} aria-label="关闭"><X size={18} /></button>
                                    </div>
                                    <div className="modal-body modal-body-tight" data-ui="modal-body">
                                        <div className="menu-group">
                                            <div className="menu-item settings-tools-menu-item">
                                                <span className="card-icon card-icon-glass">
                                                    <SlidersHorizontal size={20} strokeWidth={1.8} />
                                                </span>
                                                <span className="settings-tools-menu-copy">
                                                    <span className="menu-label appearance-menu-item-label">贴边半透明收拢模式</span>
                                                </span>
                                                <span className="menu-right settings-tools-menu-toggle">
                                                    <Toggle checked={floatingDockEnabled} onChange={handleFloatingDockChange} className="settings-toggle-control" />
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                        {accountSheetOpen && (
                            <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={() => setAccountSheetOpen(false)}>
                                <div className="modal-sheet" data-ui="modal-sheet" onClick={event => event.stopPropagation()}>
                                    <div className="modal-header" data-ui="modal-header">
                                        <button className="modal-header-btn modal-header-btn-muted" onClick={() => setAccountSheetOpen(false)}><X size={18} /></button>
                                        <h3 className="modal-title">账号</h3>
                                        <span style={{ width: 44 }} />
                                    </div>
                                    <div className="modal-body modal-body-tight" data-ui="modal-body">
                                        <div className="menu-group">
                                            <div className="menu-item settings-tools-menu-item">
                                                <span className="card-icon" style={accountIconStyle}>
                                                    <UserCircle size={22} strokeWidth={1.75} />
                                                </span>
                                                <span className="settings-tools-menu-copy">
                                                    <span className="menu-label appearance-menu-item-label">当前账号</span>
                                                    <span className="menu-desc settings-tools-menu-desc">@{account.username}</span>
                                                </span>
                                                <span className="menu-right">
                                                    <button className="ui-btn ui-btn-outline py-1 px-3 ts-12" style={{ whiteSpace: "nowrap" }} onClick={handleCopyUsername}>复制</button>
                                                </span>
                                            </div>
                                            <button type="button" className="menu-item settings-tools-menu-item w-full text-left" onClick={() => { setAccountSheetOpen(false); setPwdModalOpen(true); }}>
                                                <span className="card-icon" style={passwordIconStyle}>
                                                    <KeyRound size={22} strokeWidth={1.75} />
                                                </span>
                                                <span className="settings-tools-menu-copy">
                                                    <span className="menu-label appearance-menu-item-label">修改密码</span>
                                                    <span className="menu-desc settings-tools-menu-desc">需验证当前密码</span>
                                                </span>
                                                <span className="menu-right"><ChevronRight size={17} className="settings-account-chevron" /></span>
                                            </button>
                                            <button type="button" className="menu-item settings-tools-menu-item w-full text-left" onClick={() => { setAccountSheetOpen(false); setConfirmLogout(true); }}>
                                                <span className="card-icon" style={logoutIconStyle}>
                                                    <LogOut size={22} strokeWidth={1.75} />
                                                </span>
                                                <span className="settings-tools-menu-copy">
                                                    <span className="menu-label appearance-menu-item-label" style={{ color: "var(--c-danger)" }}>退出登录</span>
                                                    <span className="menu-desc settings-tools-menu-desc">退出后需重新输入用户名和密码</span>
                                                </span>
                                                <span className="menu-right"><ChevronRight size={17} className="settings-account-chevron" /></span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                    </div>
                )}

                {currentPage !== "main" && (
                    // shrink-0：page-body 是 flex 容器，包裹层默认可压缩——内容超一屏时会被压到
                    // 恰好一屏高、卡片从中溢出，底部 padding 落不到内容末尾，最后一张卡贴死滚动边界
                    //（iOS 底部工具栏/安全区一盖就"没放下又滚不动"）。尾部留白 = 原 pb-8 + 安全区。
                    <div className={ios ? "native-settings-detail" : "block min-h-full shrink-0 p-4 box-border"} data-settings-page={ios ? currentPage : undefined} style={ios ? undefined : {paddingBottom:"calc(32px + env(safe-area-inset-bottom, 0px))"}}>
                        {renderSubPage()}
                    </div>
                )}
            </PageShell>
        </SettingsContext.Provider>
      </NativeSettingsContext.Provider>
    );
}
