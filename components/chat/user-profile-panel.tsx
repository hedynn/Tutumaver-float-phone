"use client";
import {isAndroidApp,nativeNotificationGranted,refreshNativeNotificationPermission} from "@/lib/android-notifications";
import {RoutineSettings} from "./routine-settings";
import { useChatUserAvatar } from "./use-chat-user-avatar";

import { useState, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import CSSSchemeBar from "@/components/ui/css-scheme-picker";
import {
    loadFollowUpConfig,
    saveFollowUpConfig,
    getDefaultFollowUpConfig,
    loadUserIdentities,
    resolveUserIdentity,
    saveUserIdentities,
    USER_IDENTITIES_UPDATED_EVENT,
} from "@/lib/settings-storage";
import { fileToUserAvatarDataUrl } from "@/lib/user-avatar-image";
import { loadChatAppSettings, saveChatAppSettings } from "@/lib/chat-storage";
import type { UserIdentity } from "@/components/settings/user-identity";
import { getApiLogs, clearApiLogs, type DebugInfo } from "@/lib/chat-engine";
import type { FollowUpConfig } from "@/lib/settings-storage";
import { PageShell } from "@/components/ui/page-shell";
import { CHAT_APP_CSS_EXAMPLE } from "@/lib/css-examples";
import { Toggle } from "@/components/ui/form";
import { StickerManager } from "./sticker-manager";
import { getChatPluginRuntime } from "@/lib/chat-plugin-runtime";
import { lettersConfig, lettersEnabled, setNativeLetters } from "@/lib/chat-plugin-storage";
import { ChatPluginManager } from "./chat-plugin-manager";
import { ChatPluginPageBoundary } from "./chat-plugin-page-boundary";
import { GlobalChatInfoSettings } from "./global-chat-info-settings";
import { WalletPanel } from "./wallet-panel";
import { useAppBack } from "@/lib/back-navigation";
import { loadMomentsConfig, saveMomentsConfig, DEFAULT_MOMENTS_CONFIG, type MomentsInteractionConfig, getAllPosts } from "@/lib/moments-storage";
import { loadChatContacts } from "@/lib/chat-storage";
import { loadCharacters } from "@/lib/character-storage";
import { triggerImmediatePost } from "@/lib/moments-engine";
import type { Character } from "@/lib/character-types";
import { requestNotificationPermission } from "@/lib/browser-notification";
import { disableOfflinePush, enableOfflinePush, getOfflinePushState, isShellEnvironment, loadPushQuietHours, savePushQuietHours, sendTestOfflinePush, type OfflinePushState } from "@/lib/push-client";
import { isPersonalPushCloudActive, setPersonalPushCloudScheduled } from "@/lib/personal-push-cloud";
import { loadPushCloudScheduled, savePushCloudScheduled } from "@/lib/cloud-deploy-status";
import { armIdleReconnectBailout, armTimedWakeBailout, cancelBailoutKey, cancelBailoutPrefix } from "@/lib/push-bailout-client";
import { loadTimedWakeSchedules, makeTimedWakeId, removeTimedWakeSchedule, saveTimedWakeSchedule, type TimedWakeSchedule } from "@/lib/timed-wake-storage";
import { IDLE_RECONNECT_MAX_CONSECUTIVE, loadIdleReconnectRules, removeIdleReconnectRule, upsertIdleReconnectRule, type IdleReconnectRule } from "@/lib/idle-reconnect-storage";
import { addChatContact, createOrGetSession } from "@/lib/chat-storage";
import { kvGet, kvSet, kvSetAsync, kvRemove } from "@/lib/kv-db";
import { formatCurrencyAmount, getWalletAssetEstimate, loadWalletState, WALLET_UPDATED_EVENT } from "@/lib/wallet-storage";
import { ChatFallbackAvatar } from "./chat-fallback-avatar";
import {
    Mail,
    Loader2,
    Bell,
    CloudUpload,
    ChevronRight,
    Clock,
    FileCode2,
    Images,
    MessageSquare,
    MessageSquareDashed,
    Palette,
    Puzzle,
    Keyboard,
    Vibrate,
    Wallet,
    Radio,
    RotateCcw,
    Moon,
    MoreHorizontal,
    Satellite,
    Send,
    X,
    SlidersHorizontal,
    Sticker,
    ThumbsUp,
    Trash2,
    User,
    type LucideIcon,
} from "lucide-react";
import { BINDING_ACCENTS, CONTENT_APP_ACCENTS } from "@/lib/ui-accent-colors";

type UserProfilePanelProps = {
    onClose: () => void;
    className?: string;
};

const PROFILE_BACKGROUND_KEY = "chat-profile-background-v1";

const profileSettingsIconStyle = (color: string): CSSProperties => ({
    "--icon-color": color,
} as CSSProperties);

function ProfileSettingsIcon({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
    return (
        <span className="chat-info-icon" style={profileSettingsIconStyle(color)}>
            <Icon size={22} strokeWidth={1.75} />
        </span>
    );
}

function ProfileSettingsSliderItem({
    icon,
    color,
    label,
    desc,
    value,
    valueLabel,
    min,
    max,
    step,
    onChange,
}: {
    icon: LucideIcon;
    color: string;
    label: string;
    desc?: string;
    value: number;
    valueLabel: string;
    min: number;
    max: number;
    step: number;
    onChange: (value: number) => void;
}) {
    return (
        <div className="menu-item profile-slider-item">
            <div className="profile-slider-header">
                <ProfileSettingsIcon icon={icon} color={color} />
                <div className="menu-label-group">
                    <span className="menu-label">{label}</span>
                    {desc && <span className="menu-desc">{desc}</span>}
                </div>
                <span className="profile-slider-current">{valueLabel}</span>
            </div>
            <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={event => onChange(Number(event.target.value))}
                className="ui-slider profile-settings-slider"
            />
        </div>
    );
}

function readBrowserNotificationPermissionHint(): string {
    if(isAndroidApp())return "安卓系统通知："+(nativeNotificationGranted()?"已允许":"未允许")+"；进程结束后的远程提醒仍需推送服务。";
    if (typeof window === "undefined") return "当前浏览器权限：未知（服务端渲染）";
    if (!("Notification" in window)) return "当前浏览器权限：不支持 Notification API";
    const permission = Notification.permission;
    const secureHint = window.isSecureContext ? "" : "；当前不是 HTTPS/安全上下文";
    const originHint = `当前站点：${window.location.origin}`;
    if (permission === "granted") return `${originHint}；浏览器权限：已允许（granted）${secureHint}`;
    if (permission === "denied") return `${originHint}；浏览器权限：已拒绝（denied）${secureHint}`;
    return `${originHint}；浏览器权限：未授权（default）${secureHint}`;
}

function isBrowserNotificationGranted(): boolean {
    if(isAndroidApp())return nativeNotificationGranted();
    return typeof window !== "undefined"
        && "Notification" in window
        && Notification.permission === "granted";
}

/* ══════════════════════════════════════════
   Main export
   ══════════════════════════════════════════ */
export function UserProfilePanel({ onClose, className }: UserProfilePanelProps) {
    const [showFollowUpEditor, setShowFollowUpEditor] = useState(false);
    const [showApiLog, setShowApiLog] = useState(false);
    const [showStickerManager, setShowStickerManager] = useState(false);
    const [showPluginManager, setShowPluginManager] = useState(false);
    const [showCSSEditor, setShowCSSEditor] = useState(false);
    const [showMomentsSettings, setShowMomentsSettings] = useState(false);
    const [showWalletPanel, setShowWalletPanel] = useState(false);
    // Consume native back while Wallet is open; return to Chat More instead of closing Chat.
    useAppBack(() => { setShowWalletPanel(false); }, () => showWalletPanel, 65);
    const [identity, setIdentity] = useState<UserIdentity | null>(null);
    const [notifEnabled, setNotifEnabled] = useState(false);
    const [notifHint, setNotifHint] = useState<string | null>(null);
    const [notifChecking, setNotifChecking] = useState(false);
    const [showPushSettings, setShowPushSettings] = useState(false);
    const [showGlobalChatInfo, setShowGlobalChatInfo] = useState(false);
    const displayedUserAvatar = useChatUserAvatar();
    const profileAvatarInputRef = useRef<HTMLInputElement>(null);
    const profileBackgroundInputRef = useRef<HTMLInputElement>(null);
    const profileBackgroundMenuRef = useRef<HTMLDialogElement>(null);
    useAppBack(() => profileBackgroundMenuRef.current?.close(), () => profileBackgroundMenuRef.current?.open === true, 65);
    const [profileBackground, setProfileBackground] = useState(() => kvGet(PROFILE_BACKGROUND_KEY) || "");
    const [backgroundUpdating, setBackgroundUpdating] = useState(false);
    const [enterToSendEnabled, setEnterToSendEnabled] = useState(false);
    const [callVibrationEnabled, setCallVibrationEnabled] = useState(true);
    const [userStats, setUserStats] = useState({ chats: 0, moments: 0, visitors: 1234 });
    const [walletSummary, setWalletSummary] = useState(() => {
        const wallet = loadWalletState();
        return {
            totalLabel: formatCurrencyAmount(getWalletAssetEstimate(wallet), wallet.displayCurrency),
            cardCount: 1 + Number(Boolean(wallet.creditEnabled)),
        };
    });

    useEffect(() => {
        setIdentity(resolveUserIdentity());
        const settings = loadChatAppSettings();
        if(isAndroidApp())void refreshNativeNotificationPermission().then(granted=>{setNotifEnabled(settings.browserNotificationsEnabled===true&&granted);setNotifHint(readBrowserNotificationPermissionHint());});
        const browserGranted = isBrowserNotificationGranted();
        setNotifEnabled(settings.browserNotificationsEnabled === true && browserGranted);
        setEnterToSendEnabled(settings.enterToSendEnabled === true);
        setCallVibrationEnabled(settings.callVibrationEnabled !== false);
        if (settings.browserNotificationsEnabled === true && !browserGranted) {
            setNotifHint(readBrowserNotificationPermissionHint());
        }
        const wallet = loadWalletState();
        setWalletSummary({
            totalLabel: formatCurrencyAmount(getWalletAssetEstimate(wallet), wallet.displayCurrency),
            cardCount: 1 + Number(Boolean(wallet.creditEnabled)),
        });

        // Fetch dynamic user stats
        try {
            const contactsCount = loadChatContacts().length;
            const userPostsCount = getAllPosts().filter(p => p.authorType === "user").length;
            setUserStats({
                chats: contactsCount,
                moments: userPostsCount,
                visitors: 1234 + contactsCount * 17 + userPostsCount * 43 // simple deterministic mock equation
            });
        } catch (e) { }
    }, []);

    useEffect(() => {
        const syncIdentity = () => setIdentity(resolveUserIdentity());
        window.addEventListener(USER_IDENTITIES_UPDATED_EVENT, syncIdentity);
        window.addEventListener("settings-bindings-updated", syncIdentity);
        return () => {
            window.removeEventListener(USER_IDENTITIES_UPDATED_EVENT, syncIdentity);
            window.removeEventListener("settings-bindings-updated", syncIdentity);
        };
    }, []);

    const handleProfileAvatarChange = async (file?: File) => {
        if (!file) return;
        const currentIdentity = resolveUserIdentity();
        if (!currentIdentity) {
            window.alert("请先在设置的“用户信息”中创建用户身份");
            return;
        }
        try {
            const avatarUrl = await fileToUserAvatarDataUrl(file);
            const chatSettings = loadChatAppSettings();
            if (chatSettings.globalChatUserAvatar) { saveChatAppSettings({ ...chatSettings, globalChatUserAvatar: avatarUrl }); return; }
            const identities = loadUserIdentities();
            saveUserIdentities(identities.map(item => (
                item.id === currentIdentity.id ? { ...item, avatarUrl } : item
            )));
        } catch (error) {
            console.error("更新用户资料头像失败", error);
            window.alert("头像读取失败，请换一张图片后重试");
        }
    };

    async function updateProfileBackground(file?: File) {
        setBackgroundUpdating(true);
        try {
            const url = file ? await fileToUserAvatarDataUrl(file, 1280) : "";
            await kvSetAsync(PROFILE_BACKGROUND_KEY, url);
            setProfileBackground(url);
        } catch (error) {
            console.error("更新主页背景失败", error);
            window.alert(file ? "无法设置背景，请换一张图片后重试" : "无法清空背景，请重试");
        } finally {
            setBackgroundUpdating(false);
        }
    }

    useEffect(() => {
        const syncWallet = () => {
            const wallet = loadWalletState();
            setWalletSummary({
                totalLabel: formatCurrencyAmount(getWalletAssetEstimate(wallet), wallet.displayCurrency),
                cardCount: 1 + Number(Boolean(wallet.creditEnabled)),
            });
        };
        window.addEventListener(WALLET_UPDATED_EVENT, syncWallet);
        window.addEventListener(USER_IDENTITIES_UPDATED_EVENT, syncWallet);
        window.addEventListener("settings-bindings-updated", syncWallet);
        return () => {
            window.removeEventListener(WALLET_UPDATED_EVENT, syncWallet);
            window.removeEventListener(USER_IDENTITIES_UPDATED_EVENT, syncWallet);
            window.removeEventListener("settings-bindings-updated", syncWallet);
        };
    }, []);

    const handleNotificationToggle = async (enabled: boolean) => {
        if (notifChecking) return;

        if (!enabled) {
            setNotifEnabled(false);
            saveChatAppSettings({ ...loadChatAppSettings(), browserNotificationsEnabled: false });
            setNotifHint(`已关闭。${readBrowserNotificationPermissionHint()}`);
            return;
        }

        setNotifChecking(true);
        setNotifHint("正在检查通知权限...");
        try {
            const granted = await requestNotificationPermission();
            const permissionHint = readBrowserNotificationPermissionHint();
            if (granted && isBrowserNotificationGranted()) {
                setNotifEnabled(true);
                saveChatAppSettings({ ...loadChatAppSettings(), browserNotificationsEnabled: true });
                setNotifHint(permissionHint);
            } else {
                setNotifEnabled(false);
                saveChatAppSettings({ ...loadChatAppSettings(), browserNotificationsEnabled: false });
                setNotifHint(permissionHint);
            }
        } finally {
            setNotifChecking(false);
        }
    };

    const handleEnterToSendToggle = (enabled: boolean) => {
        setEnterToSendEnabled(enabled);
        saveChatAppSettings({ ...loadChatAppSettings(), enterToSendEnabled: enabled });
    };

    const handleCallVibrationToggle = (enabled: boolean) => {
        setCallVibrationEnabled(enabled);
        saveChatAppSettings({ ...loadChatAppSettings(), callVibrationEnabled: enabled });
    };

    const withFullscreenPage = (page: ReactNode) => <><span hidden data-chat-fullscreen-page />{page}</>;
    if (showFollowUpEditor) {
        return withFullscreenPage(<FollowUpSettingsEditor onBack={() => { setShowFollowUpEditor(false); }} />);
    }
    if (showPushSettings) {
        return withFullscreenPage(<OfflinePushSettingsPage onBack={() => { setShowPushSettings(false); }} />);
    }
    if (showGlobalChatInfo) {
        return withFullscreenPage(<GlobalChatInfoSettings onBack={() => { setShowGlobalChatInfo(false); }} />);
    }
    if (showPluginManager) {
        return withFullscreenPage(
            <ChatPluginPageBoundary page="扩展插件" onClose={() => { setShowPluginManager(false); }}>
                <ChatPluginManager onBack={() => { setShowPluginManager(false); }} />
            </ChatPluginPageBoundary>
        );
    }
    if (showApiLog) {
        return withFullscreenPage(<ApiLogViewer onBack={() => { setShowApiLog(false); }} />);
    }
    if (showCSSEditor) {
        return withFullscreenPage(<ChatCSSEditor onBack={() => { setShowCSSEditor(false); }} />);
    }
    if (showStickerManager) {
        return withFullscreenPage(<StickerManager onBack={() => { setShowStickerManager(false); }} />);
    }
    if (showMomentsSettings) {
        return withFullscreenPage(<InlineMomentsSettings onBack={() => { setShowMomentsSettings(false); }} />);
    }
    if (showWalletPanel) {
        return withFullscreenPage(<WalletPanel cardholderName={identity?.name} onBack={() => { setShowWalletPanel(false); }} />);
    }

    return (
        <>
            <style>{`
                .user-profile-page-root {
                    background: var(--kkt-list-background, #f7f7f7) !important;
                }
                .user-profile-page-root .page-header {
                    background: transparent !important;
                    backdrop-filter: none !important;
                    -webkit-backdrop-filter: none !important;
                    border-bottom: none !important;
                    z-index: 30;
                }
                .user-profile-page-root > .page-body {
                    position: absolute;
                    top: calc(var(--page-header-safe-top, 48px) + var(--page-header-content-height, 54px));
                    left: 0;
                    right: 0;
                    bottom: 0;
                    padding-top: 0 !important;
                    background: transparent !important;
                }
                .user-profile-page-root .page-title {
                    display: none;
                }
                .chat-profile-overview,
                .chat-profile-shortcuts,
                .chat-profile-settings-group {
                    overflow: hidden;
                    border-radius: 20px;
                    background: var(--c-panel);
                }
                .chat-profile-identity {
                    position: relative;
                    isolation: isolate;
                    display: grid;
                    justify-items: center;
                    gap: 10px;
                    padding: 22px 18px 18px;
                    text-align: center;
                }
                .chat-profile-background-picker {
                    position: absolute;
                    inset: 0;
                    z-index: -1;
                    width: 100%;
                    padding: 0;
                    border: 0;
                    background: transparent;
                    color: var(--c-text);
                    cursor: pointer;
                }
                .chat-profile-background-picker img {
                    position: absolute;
                    inset: 0;
                    width: 100%;
                    height: 100%;
                    pointer-events: none;
                    object-fit: cover;
                }
                .chat-profile-background-menu {
                    position: fixed;
                    inset: clamp(12px, var(--profile-menu-top, 50dvh), calc(100dvh - 132px - env(safe-area-inset-bottom, 0px))) 0 auto;
                    width: min(248px, calc(100% - 40px));
                    max-height: calc(100dvh - 24px);
                    margin: 0 auto;
                    padding: 0;
                    border: 0;
                    border-radius: 14px;
                    background: rgb(248 248 250 / 88%);
                    -webkit-backdrop-filter: blur(22px);
                    backdrop-filter: blur(22px);
                    color: #25272b;
                    box-shadow: 0 8px 30px rgb(0 0 0 / 14%);
                }
                .chat-app[data-chat-theme="dark"] .chat-profile-background-menu {
                    background: rgb(42 43 48 / 90%);
                    color: #f3f3f5;
                }
                .chat-profile-background-menu::backdrop {
                    background: transparent;
                }
                .chat-profile-background-menu button {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    width: 100%;
                    min-height: 49px;
                    padding: 10px 15px;
                    border: 0;
                    background: transparent;
                    color: inherit;
                    font-family: -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
                    font-size: 18px;
                    font-weight: 400;
                    line-height: 1.35;
                    text-align: left;
                    cursor: pointer;
                }
                .chat-profile-background-menu button + button {
                    border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
                }
                .chat-profile-background-menu svg {
                    flex: none;
                }
                .chat-profile-background-picker,
                .chat-profile-background-menu,
                .chat-profile-background-menu button {
                    outline: none;
                    -webkit-tap-highlight-color: transparent;
                }
                .chat-profile-identity > .chat-profile-name-block,
                .chat-profile-identity > .chat-profile-stats {
                    pointer-events: none;
                }
                .chat-profile-identity[data-has-background] :is(.chat-profile-name, .chat-profile-status, .chat-profile-stats, .chat-profile-stats dd) {
                    color: #fff;
                    text-shadow: 0 1px 3px rgb(0 0 0 / 75%);
                }
                .chat-profile-avatar {
                    display: grid;
                    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
                    place-items: center;
                    width: 78px;
                    height: 78px;
                    padding: 3px;
                    overflow: hidden;
                    border: 1px solid color-mix(in srgb, var(--c-text-title) 20%, var(--c-panel));
                    border-radius: 50%;
                    background: var(--c-panel);
                    color: var(--c-icon);
                }
                .chat-profile-avatar img {
                    width: 100%;
                    height: 100%;
                    border-radius: inherit;
                    object-fit: cover;
                }
                .chat-profile-name {
                    margin: 0;
                    line-height: 1.2;
                    overflow-wrap: anywhere;
                }
                .chat-profile-status {
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    margin-top: 5px;
                    color: var(--c-text);
                }
                .chat-profile-status::before {
                    content: "";
                    width: 5px;
                    height: 5px;
                    border-radius: 50%;
                    background: var(--c-action-blue, #80a9df);
                }
                .chat-profile-stats {
                    display: grid;
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    gap: 8px;
                    width: 100%;
                    margin: 4px 0 0;
                    color: var(--c-text);
                }
                .chat-profile-stats > div {
                    display: flex;
                    flex-direction: column-reverse;
                    gap: 2px;
                    min-width: 0;
                    overflow-wrap: anywhere;
                }
                .chat-profile-stats dd {
                    margin: 0;
                    color: var(--c-text-title);
                    font-variant-numeric: tabular-nums;
                }
                .chat-profile-wallet-card {
                    display: grid;
                    grid-template-columns: auto minmax(0, 1fr) auto auto;
                    align-items: center;
                    gap: 9px;
                    width: 100%;
                    min-height: 59px;
                    padding: 10px 15px;
                    border-top: 1px solid var(--wallet-border, #ebe8e4);
                    background: var(--wallet-page, #fbfaf9);
                    color: var(--c-text-title);
                    text-align: left;
                }
                .chat-profile-wallet-title {
                    display: grid;
                    gap: 3px;
                    min-width: 0;
                }
                .chat-profile-wallet-label,
                .chat-profile-wallet-count,
                .chat-profile-settings-desc {
                    color: var(--c-text);
                    opacity: .7;
                }
                .chat-profile-wallet-amount {
                    line-height: 1.2;
                    font-variant-numeric: tabular-nums;
                    overflow-wrap: anywhere;
                }
                .chat-profile-wallet-count {
                    max-width: 7em;
                    text-align: right;
                    overflow-wrap: anywhere;
                }
                .chat-profile-shortcuts {
                    display: grid;
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    padding: 4px 8px;
                }
                .chat-profile-shortcuts button {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 6px;
                    min-height: 63px;
                    padding: 9px 3px;
                    color: var(--c-text-title);
                    overflow-wrap: anywhere;
                }
                .chat-profile-settings-group {
                    padding-inline: 15px;
                }
                .chat-profile-settings-row {
                    display: grid;
                    grid-template-columns: 17px minmax(0, 1fr) auto;
                    align-items: center;
                    gap: 9px;
                    position: relative;
                    width: 100%;
                    min-height: 57px;
                    padding: 10px 0;
                    color: var(--c-text-title);
                    text-align: left;
                }
                .chat-profile-settings-row + .chat-profile-settings-row::before {
                    content: "";
                    position: absolute;
                    inset: 0 0 auto 26px;
                    border-top: 1px solid color-mix(in srgb, var(--c-text-title) 9%, transparent);
                    pointer-events: none;
                }
                .chat-profile-settings-copy {
                    display: grid;
                    gap: 3px;
                    min-width: 0;
                    overflow-wrap: anywhere;
                }
                .chat-profile-shortcuts button > svg,
                .chat-profile-settings-row > svg {
                    color: var(--c-icon);
                    opacity: .7;
                }
                .chat-profile-settings-row > svg:last-child {
                    opacity: .5;
                }
                .chat-profile-shortcuts button:focus-visible,
                button.chat-profile-settings-row:focus-visible {
                    outline: 2px solid currentColor;
                    outline-offset: -2px;
                }
            `}</style>
            <PageShell title="" onBack={onClose} className={`user-profile-page-root ${className || ""}`}>
                <div className="relative z-[1] w-full max-w-2xl mx-auto flex flex-col pb-8">

                    <section className="chat-profile-overview mx-4 mb-4" aria-labelledby="chat-profile-name">
                        <div className="chat-profile-identity" data-has-background={profileBackground ? "" : undefined}>
                            <button
                                type="button"
                                className="chat-profile-background-picker"
                                aria-label={profileBackground ? "更换主页背景" : "设置主页背景"}
                                aria-haspopup={profileBackground ? "dialog" : undefined}
                                onClick={event => {
                                    if (!profileBackground) {
                                        profileBackgroundInputRef.current?.click();
                                        return;
                                    }
                                    const menu = profileBackgroundMenuRef.current;
                                    if (!menu) return;
                                    const trigger = event.currentTarget.getBoundingClientRect();
                                    const top = event.detail ? event.clientY + 10 : trigger.top + trigger.height / 2;
                                    menu.style.setProperty("--profile-menu-top", `${top}px`);
                                    menu.showModal();
                                }}
                                disabled={backgroundUpdating}
                            >
                                {profileBackground && <img src={profileBackground} alt="" />}
                            </button>
                            <input
                                ref={profileBackgroundInputRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={event => {
                                    const file = event.target.files?.[0];
                                    event.target.value = "";
                                    if (file) void updateProfileBackground(file);
                                }}
                            />
                            <dialog
                                ref={profileBackgroundMenuRef}
                                className="chat-profile-background-menu"
                                aria-label="主页背景"
                                onClick={event => {
                                    if (event.target === event.currentTarget) event.currentTarget.close();
                                }}
                            >
                                <div>
                                    <button type="button" onClick={() => {
                                        profileBackgroundMenuRef.current?.close();
                                        profileBackgroundInputRef.current?.click();
                                    }}>
                                        <span>更换图片</span>
                                        <Images size={19} strokeWidth={1.65} aria-hidden="true" />
                                    </button>
                                    <button type="button" onClick={() => {
                                        profileBackgroundMenuRef.current?.close();
                                        void updateProfileBackground();
                                    }}>
                                        <span>清空当前背景</span>
                                        <Trash2 size={19} strokeWidth={1.65} aria-hidden="true" />
                                    </button>
                                </div>
                            </dialog>
                            <div>
                                <button
                                    type="button"
                                    className="chat-profile-avatar active:scale-[0.97] transition-transform"
                                    onClick={() => profileAvatarInputRef.current?.click()}
                                    aria-label="更换用户资料头像"
                                >
                                    {displayedUserAvatar ? (
                                        <img src={displayedUserAvatar} alt="" />
                                    ) : (
                                        <User size={32} aria-hidden="true" />
                                    )}
                                </button>
                                <input
                                    ref={profileAvatarInputRef}
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={event => {
                                        const file = event.target.files?.[0];
                                        event.target.value = "";
                                        void handleProfileAvatarChange(file);
                                    }}
                                />
                            </div>

                            <div className="chat-profile-name-block">
                                <h1 id="chat-profile-name" className="chat-profile-name ts-24 font-bold text-[var(--c-text-title)]">{identity?.name || "未设置身份"}</h1>
                                <span className="chat-profile-status ts-12">手机在线</span>
                            </div>

                            <dl className="chat-profile-stats ts-12">
                                <div><dt>Chatting</dt><dd className="ts-18 font-semibold">{userStats.chats}</dd></div>
                                <div><dt>Moments</dt><dd className="ts-18 font-semibold">{userStats.moments}</dd></div>
                                <div><dt>Visitors</dt><dd className="ts-18 font-semibold">{userStats.visitors}</dd></div>
                            </dl>
                        </div>

                        <button
                            type="button"
                            className="chat-profile-wallet-card"
                            onClick={() => { setShowWalletPanel(true); }}
                        >
                            <Wallet size={17} strokeWidth={1.65} aria-hidden="true" />
                            <span className="chat-profile-wallet-title">
                                <span className="chat-profile-wallet-label ts-12">钱包余额</span>
                                <strong className="chat-profile-wallet-amount ts-18 font-semibold">{walletSummary.totalLabel}</strong>
                            </span>
                            <span className="chat-profile-wallet-count ts-12">{walletSummary.cardCount} 张银行卡</span>
                            <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                    </section>

                    <div className="chat-profile-shortcuts mx-4 mb-4">
                        <button type="button" onClick={() => { setShowMomentsSettings(true); }}>
                            <Radio size={20} strokeWidth={1.65} aria-hidden="true" />
                            <span className="ts-12 font-semibold">朋友圈互动</span>
                        </button>
                        <button type="button" onClick={() => { setShowStickerManager(true); }}>
                            <Sticker size={20} strokeWidth={1.65} aria-hidden="true" />
                            <span className="ts-12 font-semibold">表情包仓储</span>
                        </button>
                        <button type="button" onClick={() => { setShowCSSEditor(true); }}>
                            <Palette size={20} strokeWidth={1.65} aria-hidden="true" />
                            <span className="ts-12 font-semibold">外观CSS</span>
                        </button>
                    </div>

                    {/* 主动消息 */}
                    <div className="chat-profile-settings-group mx-4 mb-4">
                        <button type="button" className="chat-profile-settings-row" onClick={() => { setShowFollowUpEditor(true); }}>
                            <Send size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">时间来信与追发</span>
                                <span className="chat-profile-settings-desc ts-12">主动联系、时间约定与话题跟进</span>
                            </div>
                            <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                        <button type="button" className="chat-profile-settings-row" onClick={() => { setShowPushSettings(true); }}>
                            <Satellite size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">离线推送与定时消息</span>
                                <span className="chat-profile-settings-desc ts-12">关掉后台也能收到推送、安静时段、定时主动消息</span>
                            </div>
                            <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                        <button type="button" className="chat-profile-settings-row" onClick={() => { setShowGlobalChatInfo(true); }}>
                            <SlidersHorizontal size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">全局聊天信息</span>
                                <span className="chat-profile-settings-desc ts-12">私聊默认头像、状态栏、背景、CSS 与最近图片</span>
                            </div>
                            <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                    </div>

                    {/* 输入与提醒 */}
                    <div className="chat-profile-settings-group mx-4 mb-4">
                        <div className="chat-profile-settings-row">
                            <Keyboard size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">回车发送</span>
                                <span className="chat-profile-settings-desc ts-12">开启后 Enter 发送，Shift+Enter 换行</span>
                            </div>
                            <Toggle checked={enterToSendEnabled} onChange={handleEnterToSendToggle} />
                        </div>

                        <div className="chat-profile-settings-row">
                            <Vibrate size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">语音/视频来电振动</span>
                                <span className="chat-profile-settings-desc ts-12">角色来电等待接听时手机振动（iOS 网页不支持振动）</span>
                            </div>
                            <Toggle checked={callVibrationEnabled} onChange={handleCallVibrationToggle} />
                        </div>

                        <div className="chat-profile-settings-row">
                            <Bell size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">后台通知</span>
                                <span className="chat-profile-settings-desc ts-12">{notifHint || "允许后台新消息显示系统通知"}</span>
                            </div>
                            <Toggle checked={notifEnabled} disabled={notifChecking} onChange={handleNotificationToggle} />
                        </div>
                    </div>

                    {/* 高级工具 */}
                    <div className="chat-profile-settings-group mx-4">
                        <button type="button" className="chat-profile-settings-row" onClick={() => { setShowPluginManager(true); }}>
                            <Puzzle size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">扩展插件</span>
                                <span className="chat-profile-settings-desc ts-12">JS 插件拦截聊天管线、注入提示词、自由渲染界面</span>
                            </div>
                            <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
                        </button>

                        <button type="button" className="chat-profile-settings-row" onClick={() => { setShowApiLog(true); }}>
                            <FileCode2 size={17} strokeWidth={1.65} aria-hidden="true" />
                            <div className="chat-profile-settings-copy">
                                <span className="ts-14 font-semibold">底层调用大模型日志</span>
                                <span className="chat-profile-settings-desc ts-12">查看网络通信中大模型的原始数据流</span>
                            </div>
                            <ChevronRight size={15} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </PageShell>
        </>
    );
}


/* ══════════════════════════════════════════
   Chat CSS Editor (sub-page)
   ══════════════════════════════════════════ */
function ChatCSSEditor({ onBack }: { onBack: () => void }) {
    const [css, setCss] = useState(() => kvGet("chat-app-custom-css") || "");

    const handleApply = () => {
        const trimmed = css.trim();
        if (trimmed) kvSet("chat-app-custom-css", trimmed);
        else kvRemove("chat-app-custom-css");
        window.dispatchEvent(new CustomEvent("chat-app-css-updated"));
    };

    const handleClear = () => {
        setCss("");
        kvRemove("chat-app-custom-css");
        window.dispatchEvent(new CustomEvent("chat-app-css-updated"));
    };

    return (
        <PageShell title="自定义 CSS" onBack={onBack}>
            <div className="p-4 flex flex-col gap-3 flex-1">
                <div className="ts-12 text-[var(--c-text)] opacity-70">
                    在此输入 CSS 自定义聊天页面样式（联系人列表、朋友圈、聊天室默认样式等）。单独聊天室的 CSS 优先级更高。
                </div>
                <textarea
                    value={css}
                    onChange={(e) => setCss(e.target.value)}
                    placeholder="/* 输入 CSS 自定义聊天页面样式... */"
                    className="ui-textarea font-mono ts-13 leading-relaxed flex-1"
                    style={{ minHeight: 280, resize: "none", scrollbarWidth: "none" }}
                />
                <div className="flex gap-2 items-center">
                    <CSSSchemeBar target="chat_app" currentCSS={css} onLoad={setCss} />
                    <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => setCss(CHAT_APP_CSS_EXAMPLE)}>示例</button>
                    <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={handleClear}>清除</button>
                    <button type="button" className="ui-btn ui-btn-soft-action flex-1" onClick={handleApply}>应用</button>
                </div>
            </div>
        </PageShell>
    );
}

/* ══════════════════════════════════════════
   Follow-Up Settings Editor (sub-page)
   ══════════════════════════════════════════ */
function FollowUpSettingsEditor({ onBack }: { onBack: () => void }) {
    const [enabled, setEnabled] = useState(lettersEnabled);
    const [attempt, retry] = useState(0);
    const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
    const host = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let cancelled = false;
        let dispose: (() => void) | undefined;
        const runtime = getChatPluginRuntime();
        setStatus("loading");
        const timeout = window.setTimeout(() => setStatus("error"), 12000);
        void runtime.syncLetters().then(() => {
            if (cancelled) return;
            if (enabled !== lettersEnabled()) {
                setEnabled(lettersEnabled());
                return;
            }
            if (enabled && host.current) dispose = runtime.mountLetters(host.current);
            setStatus("ready");
        }).catch(error => {
            console.error("时间来信设置读取失败", error);
            if (!cancelled) setStatus("error");
        }).finally(() => window.clearTimeout(timeout));
        return () => { cancelled = true; window.clearTimeout(timeout); dispose?.(); };
    }, [enabled, attempt]);
    const defaults = getDefaultFollowUpConfig();
    const [config, setConfig] = useState<FollowUpConfig>(defaults);

    useEffect(() => {
        setConfig(loadFollowUpConfig());
    }, []);

    const updateConfig = (patch: Partial<FollowUpConfig>) => {
        const next = { ...config, ...patch };
        setConfig(next);
        saveFollowUpConfig(next);
    };

    const handleResetDefaults = () => {
        setConfig(defaults);
        saveFollowUpConfig(defaults);
    };

    return (
        <PageShell title="时间来信与追发" onBack={onBack} className="absolute inset-0 z-[100]">
            <div className="page-menu profile-settings-menu followup-menu">
                <div className="menu-group">
                    <div className="menu-item">
                        <ProfileSettingsIcon icon={Mail} color={BINDING_ACCENTS.api} />
                        <div className="menu-label-group">
                            <span className="menu-label">时间来信</span>
                            <span className="menu-desc">按角色主动联系、记住约定</span>
                        </div>
                        <div className="menu-right">
                            <Toggle checked={enabled} onChange={async next => {
                                if (status === "loading") return;
                                try {
                                    await setNativeLetters(next);
                                    updateConfig({enabled: false});
                                    setEnabled(next);
                                } catch { setStatus("error"); }
                            }} />
                        </div>
                    </div>
                </div>
                {status === "loading" && <p className="menu-group-desc">正在读取本机记录…</p>}
                {status === "error" && <button className="menu-group-desc" onClick={() => retry(n => n + 1)}>
                    读取失败，请保留旧插件。点此重试
                </button>}
                {status === "ready" && lettersConfig()?.migrated &&
                    <p className="menu-group-desc">旧数据已迁入本机，卸载原插件不影响记录。</p>}
                {enabled && <>
                    <div ref={host} className="letters-host" />
                    <p className="menu-group-desc">在「设置 → 配置绑定 → 时间来信 API」选择识别与扫描模型。发消息仍用聊天模型。</p>
                </>}
                {!enabled && status === "ready" && <>
                <div className="menu-group">
                    <div className="menu-item">
                        <ProfileSettingsIcon icon={Send} color={BINDING_ACCENTS.preset} />
                        <div className="menu-label-group">
                            <span className="menu-label">普通追发</span>
                            <span className="menu-desc">单聊未回复时，角色可再次调用模型补充消息</span>
                        </div>
                        <div className="menu-right"><Toggle checked={config.enabled!==false} onChange={enabled=>updateConfig({enabled})}/></div>
                    </div>
                    <ProfileSettingsSliderItem icon={Clock} color={BINDING_ACCENTS.voice} label="最短等待" value={config.anxietyMinDelay} valueLabel={`${config.anxietyMinDelay}秒`} min={5} max={300} step={5} onChange={v=>updateConfig({anxietyMinDelay:v,anxietyMaxDelay:Math.max(v,config.anxietyMaxDelay)})}/>
                    <ProfileSettingsSliderItem icon={Clock} color={BINDING_ACCENTS.voice} label="最长等待" value={config.anxietyMaxDelay} valueLabel={`${config.anxietyMaxDelay}秒`} min={15} max={600} step={15} onChange={v=>updateConfig({anxietyMaxDelay:v,anxietyMinDelay:Math.min(v,config.anxietyMinDelay)})}/>
                    <ProfileSettingsSliderItem icon={Send} color={BINDING_ACCENTS.preset} label="连续追发上限" desc="你回复后重新计数" value={config.maxConsecutive??3} valueLabel={`${config.maxConsecutive??3}次`} min={1} max={10} step={1} onChange={v=>updateConfig({maxConsecutive:v})}/>
                </div>

                {/* Reset button */}
                <div className="menu-group">
                    <button className="menu-item" onClick={handleResetDefaults}>
                        <ProfileSettingsIcon icon={RotateCcw} color={BINDING_ACCENTS.regex} />
                        <div className="menu-label-group"><span className="menu-label menu-label-danger">恢复默认</span></div>
                    </button>
                </div>
                </>}
            </div>
        </PageShell>
    );
}

/* ══════════════════════════════════════════
   API Log Viewer (sub-page)
   ══════════════════════════════════════════ */
function ApiLogViewer({ onBack }: { onBack: () => void }) {
    const [logs, setLogs] = useState<DebugInfo[]>([]);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    // 来源过滤：hiddenSources 里记录被取消勾选的来源；空集 = 全部显示。
    // 选择器收进右上角三点按钮打开的底部弹窗，列表区不再占一块
    const [hiddenSources, setHiddenSources] = useState<Set<string>>(new Set());
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);

    useEffect(() => {
        setLogs([...getApiLogs()].reverse());
    }, []);

    // 从日志里提取所有来源（聊天角色名 / 记忆总结·角色名 等标签）
    const allSources = useMemo(() => {
        const set = new Set<string>();
        for (const log of logs) set.add(log.characterName || "未标注来源");
        return [...set].sort();
    }, [logs]);

    const toggleSource = (source: string) => {
        setHiddenSources(prev => {
            const next = new Set(prev);
            if (next.has(source)) next.delete(source); else next.add(source);
            return next;
        });
    };

    // 全部勾选 = 清空隐藏集；全部取消 = 隐藏所有来源
    const allChecked = hiddenSources.size === 0;
    const toggleAll = () => {
        if (allChecked) setHiddenSources(new Set(allSources));
        else setHiddenSources(new Set());
    };

    const visibleLogs = useMemo(() => {
        if (hiddenSources.size === 0) return logs;
        return logs.filter(log => !hiddenSources.has(log.characterName || "未标注来源"));
    }, [logs, hiddenSources]);

    const handleClear = () => {
        clearApiLogs();
        setLogs([]);
    };

    const formatTime = (ts: string) => {
        const d = new Date(ts);
        return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
    };

    return (
        <PageShell
            title="后台记录"
            onBack={onBack}
            className="absolute inset-0 z-[100]"
            rightAction={logs.length > 0 ? (
                <button
                    type="button"
                    className="page-back-btn"
                    onClick={() => setSourcePickerOpen(true)}
                    title="来源过滤"
                    aria-label="来源过滤"
                >
                    <MoreHorizontal size={22} strokeWidth={1.5} />
                </button>
            ) : undefined}
        >
            <div className="page-menu api-log-menu">
                {logs.length === 0 ? (
                    <div className="ui-empty">
                        <span className="menu-desc">还没有 API 调用记录</span>
                    </div>
                ) : (
                    <>
                        {/* 来源过滤：右上角三点打开的底部弹窗，样式同记忆库的「记忆来源」 */}
                        {sourcePickerOpen ? (
                            <div className="modal-overlay modal-overlay-bottom" data-ui="modal" onClick={() => setSourcePickerOpen(false)}>
                                <div className="modal-sheet memory-source-sheet" data-ui="modal-sheet" onClick={event => event.stopPropagation()}>
                                    <div className="modal-header" data-ui="modal-header">
                                        <button
                                            type="button"
                                            className="ui-bare-btn ts-12 font-semibold text-[var(--c-icon-active)]"
                                            onClick={toggleAll}
                                        >
                                            {allChecked ? "全不选" : "全选"}
                                        </button>
                                        <h3 className="modal-title">来源过滤</h3>
                                        <button className="modal-header-btn modal-header-btn-muted" onClick={() => setSourcePickerOpen(false)}><X size={18} /></button>
                                    </div>
                                    <div className="modal-body modal-body-tight" data-ui="modal-body">
                                        <div className="memory-source-chips" style={{ "--chip-accent": "var(--c-icon-active)" } as CSSProperties}>
                                            {allSources.map(src => {
                                                const isChecked = !hiddenSources.has(src);
                                                return (
                                                    <button
                                                        key={src}
                                                        type="button"
                                                        className="memory-source-chip"
                                                        data-off={isChecked ? undefined : ""}
                                                        aria-pressed={isChecked}
                                                        title={src}
                                                        onClick={() => toggleSource(src)}
                                                    >
                                                        {src}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : null}

                        {visibleLogs.length === 0 ? (
                            <div className="ui-empty">
                                <span className="menu-desc">当前来源过滤下没有调用记录</span>
                            </div>
                        ) : (
                        <div className="flex flex-col gap-3">
                            {visibleLogs.map(log => {
                                const isOpen = expandedId === log.id;
                                return (
                                    <div key={log.id} className="menu-group">
                                        <button
                                            onClick={() => setExpandedId(isOpen ? null : log.id)}
                                            className="menu-item"
                                        >
                                            <div className="menu-label-group">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    {log.characterName && (
                                                        <span className="ts-11 font-semibold text-white bg-[var(--c-icon-active)] rounded-[4px] px-[6px] py-[1px] shrink-0">
                                                            {log.characterName}
                                                        </span>
                                                    )}
                                                    <span className="menu-label font-semibold">{formatTime(log.timestamp)}</span>
                                                    <span className="menu-desc">{log.messages.length} 条消息</span>
                                                </div>
                                                <div className="menu-desc mt-1 flex gap-3 flex-wrap">
                                                    {log.model && <span>Model: {log.model}</span>}
                                                    {log.usage && (
                                                        <span>Tokens: {log.usage.prompt_tokens ?? "—"} / {log.usage.completion_tokens ?? "—"} / {log.usage.total_tokens ?? "—"}</span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="menu-right">
                                                <ChevronRight
                                                    size={16}
                                                    className="ui-chevron-flip"
                                                    {...(isOpen ? { "data-open": "" } : {})}
                                                />
                                            </div>
                                        </button>

                                        {isOpen && (
                                            <div className="api-log-panel">
                                                <div className="font-bold px-1 pt-3 pb-2 text-[var(--c-warning)]">
                                                    Prompt ({log.messages.length} 条消息)
                                                </div>
                                                {log.messages.map((m, i) => (
                                                    <div key={i} className="api-log-entry" data-role={m.role}>
                                                        <div className="flex items-center gap-[6px] mb-1 flex-wrap">
                                                            <span className="font-bold text-[var(--log-role-color)]">
                                                                [{i}] {m.role}
                                                            </span>
                                                            {(m as any).marker && (
                                                                <span className="api-log-marker">
                                                                    {(m as any).marker}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="whitespace-pre-wrap break-all leading-[1.4]">
                                                            {m.content}
                                                        </div>
                                                    </div>
                                                ))}
                                                {log.reasoning && (
                                                    <>
                                                        <div className="font-bold px-1 pt-3 pb-2 text-[var(--c-warning)]">
                                                            思维链（Reasoning）
                                                        </div>
                                                        <div className="api-log-reasoning whitespace-pre-wrap break-all leading-[1.4]">
                                                            {log.reasoning}
                                                        </div>
                                                    </>
                                                )}
                                                <div className="font-bold mt-3 mb-[6px] text-[var(--c-danger)]">AI 原始回复</div>
                                                <div className="api-log-response whitespace-pre-wrap break-all leading-[1.4]">
                                                    {log.rawResponse}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        )}

                        <button type="button" className="ui-btn ui-btn-danger w-full" onClick={handleClear}>
                            <Trash2 size={16} aria-hidden="true" /> 清空记录
                        </button>
                    </>
                )}

            </div>
        </PageShell>
    );
}

/* ══════════════════════════════════════════
   Inline Moments Interaction Settings (testing)
   ══════════════════════════════════════════ */
function InlineMomentsSettings({ onBack }: { onBack: () => void }) {
    const [config, setConfig] = useState<MomentsInteractionConfig>(loadMomentsConfig);
    const [editingBilingualPrompt, setEditingBilingualPrompt] = useState(false);
    const [bilingualPromptDraft, setBilingualPromptDraft] = useState(config.bilingualTranslationPrompt);
    const [showCharPicker, setShowCharPicker] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [posting, setPosting] = useState(false);
    const [showAutoPostList, setShowAutoPostList] = useState(false);

    const contacts = loadChatContacts();
    const chars = loadCharacters();
    const enriched = contacts
        .map(c => ({ ...c, char: chars.find(ch => ch.id === c.characterId) }))
        .filter(c => c.char) as (typeof contacts[number] & { char: Character })[];

    const update = (patch: Partial<MomentsInteractionConfig>) => {
        const next = { ...config, ...patch };
        setConfig(next);
        saveMomentsConfig(next);
    };

    // 自动发帖角色开关：只拦调度发帖；评论/点赞/手动立即发帖不受影响
    const disabledAutoPostIds = new Set(config.autoPostDisabledCharacterIds);
    // 徽标只统计好友范围内被关闭的——生成配角会被预置进禁用名单但未必是好友
    const disabledContactCount = enriched.filter(c => disabledAutoPostIds.has(c.characterId)).length;
    const toggleAutoPost = (characterId: string, enabled: boolean) => {
        const next = new Set(config.autoPostDisabledCharacterIds);
        if (enabled) next.delete(characterId); else next.add(characterId);
        update({ autoPostDisabledCharacterIds: [...next] });
    };

    const openBilingualPromptEditor = () => {
        setBilingualPromptDraft(config.bilingualTranslationPrompt || DEFAULT_MOMENTS_CONFIG.bilingualTranslationPrompt);
        setEditingBilingualPrompt(true);
    };

    const saveBilingualPromptDraft = () => {
        update({ bilingualTranslationPrompt: bilingualPromptDraft });
        setEditingBilingualPrompt(false);
    };

    const toggleSelect = (charId: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(charId)) next.delete(charId); else next.add(charId);
            return next;
        });
    };

    const handleBatchPost = () => {
        if (selectedIds.size === 0 || posting) return;
        setPosting(true);
        setShowCharPicker(false);
        triggerImmediatePost([...selectedIds]);
        setSelectedIds(new Set());
    };

    useEffect(() => {
        const handler = () => setPosting(false);
        window.addEventListener("moments-immediate-post-done", handler);
        return () => window.removeEventListener("moments-immediate-post-done", handler);
    }, []);

    return (
        <PageShell title="朋友圈互动设置" onBack={onBack} className="absolute inset-0 z-[100]">
            <div className="page-menu profile-settings-menu">
                <div className="menu-group">
                    <ProfileSettingsSliderItem
                        icon={Radio}
                        color={CONTENT_APP_ACCENTS.moments}
                        label="最短发帖间隔"
                        desc={`${config.postIntervalMinHours}-${config.postIntervalMaxHours} 小时范围`}
                        value={config.postIntervalMinHours}
                        valueLabel={`${config.postIntervalMinHours}小时`}
                        min={1}
                        max={48}
                        step={1}
                        onChange={v => update({ postIntervalMinHours: Math.min(v, config.postIntervalMaxHours) })}
                    />
                    <ProfileSettingsSliderItem
                        icon={Clock}
                        color={BINDING_ACCENTS.voice}
                        label="最长发帖间隔"
                        desc="自动发帖等待时间上限"
                        value={config.postIntervalMaxHours}
                        valueLabel={`${config.postIntervalMaxHours}小时`}
                        min={1}
                        max={72}
                        step={1}
                        onChange={v => update({ postIntervalMaxHours: Math.max(v, config.postIntervalMinHours) })}
                    />
                </div>

                <div className="menu-group">
                    <ProfileSettingsSliderItem
                        icon={MessageSquare}
                        color={CONTENT_APP_ACCENTS.chat}
                        label="首条评论延迟"
                        desc="发布后第一条评论的等待时间"
                        value={config.firstCommentDelaySec}
                        valueLabel={`${config.firstCommentDelaySec}秒`}
                        min={5}
                        max={600}
                        step={5}
                        onChange={v => update({ firstCommentDelaySec: v })}
                    />
                    <ProfileSettingsSliderItem
                        icon={MessageSquareDashed}
                        color={CONTENT_APP_ACCENTS.group_chat}
                        label="后续评论间隔"
                        desc="连续评论之间的等待时间"
                        value={config.commentGapSec}
                        valueLabel={`${config.commentGapSec}秒`}
                        min={5}
                        max={300}
                        step={5}
                        onChange={v => update({ commentGapSec: v })}
                    />
                </div>

                <div className="menu-group">
                    <ProfileSettingsSliderItem
                        icon={MessageSquare}
                        color={BINDING_ACCENTS.api}
                        label="评论概率"
                        desc="角色看到动态后发表评论的概率"
                        value={Math.round(config.commentProb * 100)}
                        valueLabel={`${Math.round(config.commentProb * 100)}%`}
                        min={0}
                        max={100}
                        step={5}
                        onChange={v => update({ commentProb: v / 100 })}
                    />
                    <ProfileSettingsSliderItem
                        icon={ThumbsUp}
                        color={CONTENT_APP_ACCENTS.shopping}
                        label="点赞概率"
                        desc="角色看到动态后点赞的概率"
                        value={Math.round(config.likeProb * 100)}
                        valueLabel={`${Math.round(config.likeProb * 100)}%`}
                        min={0}
                        max={100}
                        step={5}
                        onChange={v => update({ likeProb: v / 100 })}
                    />
                </div>

                <div className="menu-group">
                    <ProfileSettingsSliderItem
                        icon={Clock}
                        color={CONTENT_APP_ACCENTS.calendar}
                        label="NPC互动延迟"
                        desc="NPC 对朋友圈产生互动的延迟"
                        value={config.npcReactionDelayMin}
                        valueLabel={`${config.npcReactionDelayMin}分钟`}
                        min={1}
                        max={60}
                        step={1}
                        onChange={v => update({ npcReactionDelayMin: v })}
                    />
                    <ProfileSettingsSliderItem
                        icon={Bell}
                        color={BINDING_ACCENTS.embedding}
                        label="角色回复NPC评论延迟"
                        desc="角色回复 NPC 评论前的等待时间"
                        value={config.replyDelaySec}
                        valueLabel={`${config.replyDelaySec}秒`}
                        min={1}
                        max={30}
                        step={1}
                        onChange={v => update({ replyDelaySec: v })}
                    />
                </div>

                <div className="menu-group">
                    <div className="menu-item">
                        <ProfileSettingsIcon icon={MessageSquare} color={CONTENT_APP_ACCENTS.moments} />
                        <div className="menu-label-group">
                            <span className="menu-label">朋友圈双语翻译</span>
                            <span className="menu-desc">外语帖子、评论和回复自动附中文译文</span>
                        </div>
                        <div className="menu-right">
                            <Toggle
                                checked={config.bilingualTranslationEnabled}
                                onChange={checked => update({ bilingualTranslationEnabled: checked })}
                            />
                        </div>
                    </div>
                    {config.bilingualTranslationEnabled && (
                        <>
                            <div className="menu-item">
                                <ProfileSettingsIcon icon={MessageSquareDashed} color={BINDING_ACCENTS.voice} />
                                <div className="menu-label-group">
                                    <span className="menu-label">折叠中文译文</span>
                                    <span className="menu-desc">关闭后默认直接展开中文</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle
                                        checked={config.collapseBilingualTranslation}
                                        onChange={checked => update({ collapseBilingualTranslation: checked })}
                                    />
                                </div>
                            </div>
                            <button className="menu-item" onClick={openBilingualPromptEditor}>
                                <ProfileSettingsIcon icon={FileCode2} color={BINDING_ACCENTS.api} />
                                <div className="menu-label-group">
                                    <span className="menu-label">朋友圈双语提示词</span>
                                </div>
                                <div className="menu-right">
                                    <span className="menu-desc mr-1">
                                        {config.bilingualTranslationPrompt === DEFAULT_MOMENTS_CONFIG.bilingualTranslationPrompt ? "默认" : "已自定义"}
                                    </span>
                                    <ChevronRight size={16} />
                                </div>
                            </button>
                        </>
                    )}
                </div>

                <div className="menu-group">
                    <div className="menu-item" onClick={() => setShowAutoPostList(!showAutoPostList)} style={{ cursor: "pointer" }}>
                        <ProfileSettingsIcon icon={Radio} color={CONTENT_APP_ACCENTS.moments} />
                        <div className="menu-label-group">
                            <span className="menu-label">自动发帖角色</span>
                            <span className="menu-desc">
                                {disabledContactCount > 0
                                    ? `已关闭 ${disabledContactCount} 个角色的自动发帖`
                                    : "所有好友角色都会按间隔自动发帖"}
                            </span>
                        </div>
                        <div className="menu-right">
                            <ChevronRight size={16} style={showAutoPostList ? { transform: "rotate(90deg)" } : undefined} />
                        </div>
                    </div>
                    {showAutoPostList && enriched.map(c => (
                        <div key={c.characterId} className="menu-item" style={{ cursor: "default" }}>
                            <div className="chat-contact-avatar" style={{ width: 32, height: 32 }}>
                                {c.char.avatar ? <img src={c.char.avatar} alt="" /> : <ChatFallbackAvatar />}
                            </div>
                            <div className="menu-label-group">
                                <span className="menu-label">{c.char.name}</span>
                            </div>
                            <div className="menu-right">
                                <Toggle
                                    checked={!disabledAutoPostIds.has(c.characterId)}
                                    onChange={checked => toggleAutoPost(c.characterId, checked)}
                                />
                            </div>
                        </div>
                    ))}
                    {showAutoPostList && enriched.length === 0 && (
                        <div className="menu-item" style={{ cursor: "default" }}>
                            <div className="menu-label-group"><span className="menu-desc">还没有好友角色</span></div>
                        </div>
                    )}
                </div>

                <div className="menu-group">
                    <div className="menu-item" onClick={() => setShowCharPicker(!showCharPicker)} style={{ cursor: "pointer" }}>
                        <ProfileSettingsIcon icon={Send} color={CONTENT_APP_ACCENTS.chat} />
                        <div className="menu-label-group">
                            <span className="menu-label">立即发帖</span>
                            <span className="menu-desc">{posting ? "发帖中..." : "选择角色立即发一条朋友圈"}</span>
                        </div>
                        {showCharPicker && selectedIds.size > 0 && (
                            <button className="ui-btn ui-btn-success ts-12" style={{ padding: "4px 12px" }}
                                onClick={e => { e.stopPropagation(); handleBatchPost(); }}
                            >发帖 ({selectedIds.size})</button>
                        )}
                    </div>
                    {showCharPicker && (
                        <div className="chat-contact-list">
                            {enriched.map(c => (
                                <div key={c.characterId} className="chat-contact-item" onClick={() => toggleSelect(c.characterId)}>
                                    <div className="chat-contact-avatar"
                                        style={selectedIds.has(c.characterId) ? { outline: "3px solid var(--c-success)", outlineOffset: "2px" } : undefined}
                                    >
                                        {c.char.avatar ? (
                                            <img src={c.char.avatar} alt="" />
                                        ) : (
                                            <ChatFallbackAvatar />
                                        )}
                                    </div>
                                    <span className="chat-contact-name">{c.char.name}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="menu-group">
                    <button className="menu-item" onClick={() => { setConfig(DEFAULT_MOMENTS_CONFIG); saveMomentsConfig(DEFAULT_MOMENTS_CONFIG); }}>
                        <ProfileSettingsIcon icon={RotateCcw} color={BINDING_ACCENTS.regex} />
                        <div className="menu-label-group"><span className="menu-label menu-label-danger">恢复默认</span></div>
                    </button>
                </div>

            </div>
            {editingBilingualPrompt && (
                <div className="modal-overlay">
                    <div className="modal-dialog chat-bilingual-prompt-dialog">
                        <div className="ts-17 font-semibold text-center text-[var(--c-text)]">朋友圈双语提示词</div>
                        <textarea
                            className="ui-input chat-bilingual-prompt-textarea"
                            value={bilingualPromptDraft}
                            onChange={event => setBilingualPromptDraft(event.target.value)}
                        />
                        <div className="flex gap-3 w-full">
                            <button
                                onClick={() => setBilingualPromptDraft(DEFAULT_MOMENTS_CONFIG.bilingualTranslationPrompt)}
                                className="ui-btn ui-btn-outline flex-1"
                            >
                                恢复默认
                            </button>
                            <button onClick={() => setEditingBilingualPrompt(false)} className="ui-btn ui-btn-ghost flex-1">
                                取消
                            </button>
                            <button onClick={saveBilingualPromptDraft} className="ui-btn ui-btn-success flex-1">
                                保存
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </PageShell>
    );
}

/* ══════════════════════════════════════════
   Offline Push & Timed Messages (sub-page)
   ══════════════════════════════════════════ */
function OfflinePushSettingsPage({ onBack }: { onBack: () => void }) {
    const [offlinePushState, setOfflinePushState] = useState<OfflinePushState>("unsupported");
    const [isShellApp, setIsShellApp] = useState(false);
    const [offlinePushBusy, setOfflinePushBusy] = useState(false);
    const [offlinePushHint, setOfflinePushHint] = useState<string | null>(null);
    const [personalCloudActive, setPersonalCloudActive] = useState(false);
    const [pushCloudScheduled, setPushCloudScheduled] = useState(() => loadPushCloudScheduled());
    const [pushScheduleBusy, setPushScheduleBusy] = useState(false);
    const [pushScheduleHint, setPushScheduleHint] = useState("");

    const handleTogglePushCloudSchedule = async (enabled: boolean) => {
        if (pushScheduleBusy) return;
        setPushScheduleBusy(true);
        setPushScheduleHint("");
        try {
            await setPersonalPushCloudScheduled(enabled);
            savePushCloudScheduled(enabled);
            setPushCloudScheduled(enabled);
            setPushScheduleHint(enabled ? "云端任务已开启。" : "云端任务已停用，零配额消耗；重新打开即可恢复。");
        } catch (error) {
            setPushScheduleHint(error instanceof Error ? error.message : String(error));
        } finally {
            setPushScheduleBusy(false);
        }
    };
    const storedQuiet = loadPushQuietHours().match(/^(\d{1,2}):(\d{2})\s*[-~—]\s*(\d{1,2}):(\d{2})$/);
    const [quietEnabled, setQuietEnabled] = useState(Boolean(storedQuiet));
    const [quietStart, setQuietStart] = useState(storedQuiet ? `${storedQuiet[1].padStart(2, "0")}:${storedQuiet[2]}` : "23:00");
    const [quietEnd, setQuietEnd] = useState(storedQuiet ? `${storedQuiet[3].padStart(2, "0")}:${storedQuiet[4]}` : "08:00");
    const [timedSchedules, setTimedSchedules] = useState<TimedWakeSchedule[]>([]);
    const [idleRules, setIdleRules] = useState<IdleReconnectRule[]>([]);
    const [tmMode, setTmMode] = useState<"idle" | "once">("idle");
    const [tmCharId, setTmCharId] = useState("");
    const [tmValue, setTmValue] = useState("60");
    const [tmUnit, setTmUnit] = useState<"minute" | "hour" | "day">("minute");
    const [tmIdleValue, setTmIdleValue] = useState("60");
    const [tmIdleMax,setTmIdleMax]=useState("240");
    const [tmIdleUnit, setTmIdleUnit] = useState<"minute" | "hour" | "day">("minute");
    const [tmHint, setTmHint] = useState<string | null>(null);
    const [tmBusy, setTmBusy] = useState(false);

    const refreshTimedSchedules = () => {
        setTimedSchedules(loadTimedWakeSchedules().slice().sort((a, b) => a.fireAt - b.fireAt));
        setIdleRules(loadIdleReconnectRules().slice().sort((a, b) => a.createdAt - b.createdAt));
    };

    useEffect(() => {
        setIsShellApp(isShellEnvironment());
        setPersonalCloudActive(isPersonalPushCloudActive());
        void getOfflinePushState().then(setOfflinePushState);
        refreshTimedSchedules();
    }, []);

    const handleOfflinePushToggle = async (enabled: boolean) => {
        if (offlinePushBusy) return;
        setOfflinePushBusy(true);
        setOfflinePushHint(enabled ? "正在开启..." : null);
        try {
            if (enabled) {
                const result = await enableOfflinePush();
                if (result.ok) {
                    setOfflinePushState("on");
                    setOfflinePushHint("已开启。可点「测试」验证通道是否连通。");
                } else {
                    setOfflinePushState("off");
                    setOfflinePushHint(result.error || "开启失败。");
                }
            } else {
                await disableOfflinePush();
                setOfflinePushState("off");
                setOfflinePushHint("已关闭，本设备不再接收离线推送。");
            }
        } finally {
            setOfflinePushBusy(false);
        }
    };

    const handleOfflinePushTest = async () => {
        if (offlinePushBusy) return;
        setOfflinePushBusy(true);
        setOfflinePushHint("已安排测试推送：现在就杀掉后台，约 6 秒后送达。");
        try {
            const result = await sendTestOfflinePush();
            if (!result.ok) setOfflinePushHint(result.error || "发送失败。");
        } finally {
            setOfflinePushBusy(false);
        }
    };

    const persistQuietHours = (enabled: boolean, start: string, end: string) => {
        savePushQuietHours(enabled && start && end ? `${start}-${end}` : "");
    };

    const UNIT_MS = { minute: 60_000, hour: 3_600_000, day: 86_400_000 } as const;
    const UNIT_LABEL = { minute: "分钟", hour: "小时", day: "天" } as const;

    const handleCreateIdleRule = async () => {
        if (tmBusy) return;
        if (!tmCharId) { setTmHint("请选择角色。"); return; }
        const amount = Number(tmIdleValue);
        if (!Number.isFinite(amount) || amount <= 0) { setTmHint("请填写有效的沉默时长。"); return; }
        const totalMinutes = Math.max(1, Math.round(amount * UNIT_MS[tmIdleUnit] / 60000));
        if (totalMinutes < 1) { setTmHint("沉默阈值至少 1 分钟。"); return; }
        if (totalMinutes > 72 * 60) { setTmHint("最长 72 小时。"); return; }
        const maxMinutes=Number(tmIdleMax)*UNIT_MS[tmIdleUnit]/60000;
        if(!Number.isFinite(maxMinutes)||maxMinutes<totalMinutes||maxMinutes>4320){setTmHint("最长等待需不小于最短等待，且不超过72小时。");return;}
        addChatContact(tmCharId);
        const session = createOrGetSession(tmCharId);
        const rule: IdleReconnectRule = {
            id: `idle_${tmCharId}_${Date.now().toString(36)}`,
            characterId: tmCharId,
            sessionId: session.id,
            intervalMinutes: totalMinutes,
            maxIntervalMinutes: maxMinutes,
            intent: "",
            consecutiveCount: 0,
            createdAt: Date.now(),
        };
        upsertIdleReconnectRule(rule);
        setTmBusy(true);
        setTmHint("已保存本地规则，正在预约离线推送...");
        const armResult = await armIdleReconnectBailout(rule);
        setTmBusy(false);
        setTmHint(armResult.ok
            ? `已创建：每次在 ${amount}～${tmIdleMax}${UNIT_LABEL[tmIdleUnit]}内随机等待，再决定是否联系；服务端离线推送已预约。`
            : `已创建本地规则，但离线推送未预约成功：${armResult.reason}`);
        refreshTimedSchedules();
    };

    const handleDeleteIdleRule = (rule: IdleReconnectRule) => {
        removeIdleReconnectRule(rule.id);
        void cancelBailoutPrefix(`idle:${rule.id}:`);
        refreshTimedSchedules();
    };

    const handleCreateTimedMsg = async () => {
        if (tmBusy) return;
        if (!tmCharId) { setTmHint("请选择角色。"); return; }
        const amount = Number(tmValue);
        if (!Number.isFinite(amount) || amount <= 0) { setTmHint("请填写有效的时间间隔。"); return; }
        const delayMs = amount * UNIT_MS[tmUnit];
        if (delayMs < 60_000) { setTmHint("间隔至少 1 分钟。"); return; }
        if (delayMs > 7 * 86_400_000) { setTmHint("间隔最长 7 天。"); return; }
        addChatContact(tmCharId);
        const session = createOrGetSession(tmCharId);
        const now = Date.now();
        const schedule: TimedWakeSchedule = {
            id: makeTimedWakeId(session.id),
            sessionId: session.id,
            characterId: tmCharId,
            createdAt: now,
            fireAt: now + delayMs,
            delayMinutes: Math.max(1, Math.round(delayMs / 60000)),
            intent: "主动联系",
            source: "user",
        };
        saveTimedWakeSchedule(schedule);
        setTmBusy(true);
        setTmHint("已保存本地定时，正在预约离线推送...");
        const armResult = await armTimedWakeBailout(schedule);
        setTmBusy(false);
        setTmHint(armResult.ok
            ? `已创建：${amount}${UNIT_LABEL[tmUnit]}后 TA 会主动来找你；服务端离线推送已预约。`
            : `已创建本地定时，但离线推送未预约成功：${armResult.reason}`);
        refreshTimedSchedules();
    };

    const handleDeleteTimedMsg = (schedule: TimedWakeSchedule) => {
        removeTimedWakeSchedule(schedule.id);
        cancelBailoutKey(`timedwake:${schedule.id}`);
        refreshTimedSchedules();
    };

    const formatFireAt = (fireAt: number) => {
        const remainMinutes = Math.max(0, Math.round((fireAt - Date.now()) / 60000));
        const remain = remainMinutes >= 1440
            ? `${Math.round(remainMinutes / 1440 * 10) / 10} 天后`
            : remainMinutes >= 60
                ? `${Math.round(remainMinutes / 60 * 10) / 10} 小时后`
                : `${remainMinutes} 分钟后`;
        const absolute = new Date(fireAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
        return `${remain}（${absolute}）`;
    };

    return (
      <>
        <PageShell title="离线推送" onBack={onBack} className="absolute inset-0 z-[100] lab-chat-settings">
            <div className="page-menu profile-settings-menu">
                {(
                    <>
                        <p className="menu-group-desc mx-2">运行位置</p>
                        <div className="menu-group">
                            <div className="menu-item" style={{ alignItems: "stretch", flexDirection: "column", gap: 10 }}>
                                <div className="flex items-start gap-3">
                                    <ProfileSettingsIcon icon={CloudUpload} color={BINDING_ACCENTS.api} />
                                    <div className="menu-label-group">
                                        <span className="menu-label">部署到我的 Supabase</span>
                                        <span className="menu-desc">离线预约、生成和回传使用你自己的 Supabase</span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${personalCloudActive ? "bg-green-500" : "bg-black/20"}`} />
                                    <span className="menu-label flex-1">{personalCloudActive ? "已部署" : "未部署"}</span>
                                    <button
                                        type="button"
                                        className="ui-btn ui-btn-outline shrink-0 whitespace-nowrap !gap-1.5 !px-3 !text-[12px]"
                                        onClick={() => {
                                            sessionStorage.setItem("mascot-settings-mode", "cloud");
                                            window.dispatchEvent(new CustomEvent("mascot-navigate", { detail: { app: "settings", mode: "cloud" } }));
                                        }}
                                    >
                                        <CloudUpload size={14} /> {personalCloudActive ? "重新部署" : "去部署"}
                                    </button>
                                </div>
                                {personalCloudActive && (
                                    <div className="flex items-center gap-3">
                                        <div className="flex-1 flex flex-col">
                                            <span className="menu-label">云端任务</span>
                                            <span className="menu-desc !mt-0">开着才会派发离线预约；关掉零配额消耗</span>
                                        </div>
                                        {pushScheduleBusy
                                            ? <Loader2 size={18} className="animate-spin shrink-0" />
                                            : (
                                                <Toggle
                                                    checked={pushCloudScheduled}
                                                    onChange={v => void handleTogglePushCloudSchedule(v)}
                                                />
                                            )}
                                    </div>
                                )}
                                {pushScheduleHint && (
                                    <span className="menu-desc !mt-0">{pushScheduleHint}</span>
                                )}
                            </div>
                        </div>
                        <p className="menu-group-desc mx-2">系统推送</p>
                        <div className="menu-group">
                            <div className="menu-item">
                                <ProfileSettingsIcon icon={Satellite} color={BINDING_ACCENTS.api} />
                                <div className="menu-label-group">
                                    <span className="menu-label">离线推送</span>
                                    <span className="menu-desc">关掉后台后仍由系统推送通知（本设备）</span>
                                </div>
                                <div className="menu-right flex items-center gap-2">
                                    {(offlinePushState === "on" || isShellApp) && (
                                        <button className="ui-btn ui-btn-outline py-1 px-2 ts-11" style={{ whiteSpace: "nowrap" }} onClick={() => void handleOfflinePushTest()} disabled={offlinePushBusy}>测试</button>
                                    )}
                                    <Toggle
                                        checked={offlinePushState === "on" || isShellApp}
                                        disabled={offlinePushBusy || isShellApp || offlinePushState === "unsupported"}
                                        onChange={enabled => void handleOfflinePushToggle(enabled)}
                                    />
                                </div>
                            </div>
                            <div className="menu-item">
                                <ProfileSettingsIcon icon={Moon} color={BINDING_ACCENTS.memory} />
                                <div className="menu-label-group">
                                    <span className="menu-label">安静时段</span>
                                    <span className="menu-desc">时段内角色不主动推送，回复你的消息不受影响</span>
                                </div>
                                <Toggle
                                    checked={quietEnabled}
                                    onChange={enabled => { setQuietEnabled(enabled); persistQuietHours(enabled, quietStart, quietEnd); }}
                                />
                            </div>
                            {quietEnabled && (
                                <div className="menu-item">
                                    <div className="menu-label-group">
                                        <span className="menu-label">时段</span>
                                    </div>
                                    <div className="menu-right flex items-center gap-1">
                                        <input
                                            type="time"
                                            className="border-none outline-none bg-transparent ts-13 text-[var(--c-text)]"
                                            value={quietStart}
                                            onChange={e => { setQuietStart(e.target.value); persistQuietHours(true, e.target.value, quietEnd); }}
                                        />
                                        <span className="ts-13 opacity-60">至</span>
                                        <input
                                            type="time"
                                            className="border-none outline-none bg-transparent ts-13 text-[var(--c-text)]"
                                            value={quietEnd}
                                            onChange={e => { setQuietEnd(e.target.value); persistQuietHours(true, quietStart, e.target.value); }}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                        <p className="menu-group-desc mx-2">
                            {offlinePushHint || (isShellApp
                                ? "App 版自带推送通道，已自动接管离线推送；保持系统通知权限开启即可，可点「测试」验证。"
                                : offlinePushState === "unsupported" ? "当前环境不支持。iOS 请先添加到主屏幕，从主屏幕打开后再开启。" : "")}
                        </p>
                    </>
                )}
                <RoutineSettings/>
                <p className="menu-group-desc mx-2">定时主动消息</p>
                <div className="menu-group">
                    <div className="menu-item">
                        <ProfileSettingsIcon icon={Send} color={BINDING_ACCENTS.preset} />
                        <div className="menu-label-group">
                            <span className="menu-label">触发方式</span>
                        </div>
                        <div className="menu-right">
                            <select
                                className="text-right border-none outline-none ts-13 text-[var(--c-text)] bg-transparent"
                                value={tmMode}
                                onChange={e => setTmMode(e.target.value as "idle" | "once")}
                            >
                                <option value="idle">长时间没消息时（可重复）</option>
                                <option value="once">固定时间后（一次）</option>
                            </select>
                        </div>
                    </div>
                    <div className="menu-item">
                        <ProfileSettingsIcon icon={User} color={BINDING_ACCENTS.identity} />
                        <div className="menu-label-group">
                            <span className="menu-label">角色</span>
                        </div>
                        <div className="menu-right">
                            <select
                                className="text-right border-none outline-none ts-13 text-[var(--c-text)] bg-transparent"
                                value={tmCharId}
                                onChange={e => setTmCharId(e.target.value)}
                            >
                                <option value="">选择角色...</option>
                                {loadCharacters().map(character => (
                                    <option key={character.id} value={character.id}>{character.name}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                    {tmMode === "once" ? (
                        <div className="menu-item">
                            <ProfileSettingsIcon icon={Clock} color={BINDING_ACCENTS.voice} />
                            <div className="menu-label-group">
                                <span className="menu-label">多久之后</span>
                            </div>
                            <div className="menu-right flex items-center gap-1">
                                <input
                                    type="number"
                                    min={1}
                                    className="w-[64px] text-right border-none outline-none ts-13 text-[var(--c-text)] bg-transparent"
                                    value={tmValue}
                                    onChange={e => setTmValue(e.target.value)}
                                />
                                <select
                                    className="border-none outline-none ts-13 text-[var(--c-text)] bg-transparent"
                                    value={tmUnit}
                                    onChange={e => setTmUnit(e.target.value as "minute" | "hour" | "day")}
                                >
                                    <option value="minute">分钟</option>
                                    <option value="hour">小时</option>
                                    <option value="day">天</option>
                                </select>
                            </div>
                        </div>
                    ) : (
                        <div className="menu-item">
                            <ProfileSettingsIcon icon={Clock} color={BINDING_ACCENTS.voice} />
                            <div className="menu-label-group">
                                <span className="menu-label">随机等待范围</span>
                            </div>
                            <div className="menu-right flex items-center gap-1 ts-13">
                                <input
                                    type="number"
                                    min={1}
                                    className="w-[64px] text-right border-none outline-none ts-13 text-[var(--c-text)] bg-transparent"
                                    value={tmIdleValue}
                                    onChange={e => setTmIdleValue(e.target.value)}
                                /><span>至</span><input type="number" min={1} className="w-[64px] text-right border-none outline-none ts-13 text-[var(--c-text)] bg-transparent" value={tmIdleMax} onChange={e=>setTmIdleMax(e.target.value)}/>
                                <select
                                    className="border-none outline-none ts-13 text-[var(--c-text)] bg-transparent"
                                    value={tmIdleUnit}
                                    onChange={e => setTmIdleUnit(e.target.value as "minute" | "hour" | "day")}
                                >
                                    <option value="minute">分钟</option>
                                    <option value="hour">小时</option>
                                    <option value="day">天</option>
                                </select>
                            </div>
                        </div>
                    )}
                    <div className="menu-item" style={{ alignItems: "stretch", flexDirection: "column", gap: 8 }}>
                        <button className="ui-btn ui-btn-soft-action w-full" onClick={tmMode === "idle" ? handleCreateIdleRule : handleCreateTimedMsg} disabled={tmBusy}>
                            {tmBusy ? "创建中..." : "创建"}
                        </button>
                    </div>
                </div>
                <p className="menu-group-desc mx-2">
                    {tmHint || (tmMode === "idle"
                        ? `你长时间不发消息时 TA 会主动来找你；不回复最多连发 ${IDLE_RECONNECT_MAX_CONSECUTIVE} 次，回复后重新开始计。每个角色一条规则。`
                        : "每个角色同时仅保留一条，新建会替换旧的。关掉后台由服务端接管生成并推送（需开启离线推送）。")}
                </p>

                {(timedSchedules.length > 0 || idleRules.length > 0) && (
                    <>
                        <p className="menu-group-desc mx-2">已排期</p>
                        <div className="menu-group">
                            {idleRules.map(rule => {
                                const charName = loadCharacters().find(c => c.id === rule.characterId)?.name ?? "未知角色";
                                const hours = Math.floor(rule.intervalMinutes / 60);
                                const minutes = rule.intervalMinutes % 60;
                                const intervalLabel = `${hours ? `${hours}小时` : ""}${minutes ? `${minutes}分钟` : hours ? "" : "0分钟"}`;
                                const max=rule.maxIntervalMinutes??rule.intervalMinutes;const maxLabel=`${Math.floor(max/60)?`${Math.floor(max/60)}小时`:""}${max%60?`${max%60}分钟`:max>=60?"":"0分钟"}`;
                                return (
                                    <div key={rule.id} className="menu-item">
                                        <div className="menu-label-group" style={{ minWidth: 0, flex: 1 }}>
                                            <span className="menu-label">{charName} · 随机 {intervalLabel}～{maxLabel}（连发 {rule.consecutiveCount}/{IDLE_RECONNECT_MAX_CONSECUTIVE}）</span>
                                            <span className="menu-desc" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>每轮重新抽取机会，有待回复时优先处理</span>
                                        </div>
                                        <button className="ui-btn ui-btn-outline py-1 px-3 ts-12" style={{ whiteSpace: "nowrap", color: "var(--c-danger)" }} onClick={() => handleDeleteIdleRule(rule)}>删除</button>
                                    </div>
                                );
                            })}
                            {timedSchedules.map(schedule => {
                                const charName = loadCharacters().find(c => c.id === schedule.characterId)?.name ?? "未知角色";
                                return (
                                    <div key={schedule.id} className="menu-item">
                                        <div className="menu-label-group" style={{ minWidth: 0, flex: 1 }}>
                                            <span className="menu-label">{charName} · {formatFireAt(schedule.fireAt)}</span>
                                            <span className="menu-desc" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>固定时间后主动来找你</span>
                                        </div>
                                        <button className="ui-btn ui-btn-outline py-1 px-3 ts-12" style={{ whiteSpace: "nowrap", color: "var(--c-danger)" }} onClick={() => handleDeleteTimedMsg(schedule)}>删除</button>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>
        </PageShell>
      </>
    );
}
