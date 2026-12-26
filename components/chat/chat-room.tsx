"use client";
import { ChatTextEditor } from "./chat-text-editor";
import { mountReplyEditorViewport, resolveReplyEditorHost, captureReplyEditorSelection, restoreReplyEditorSelection, type ReplyEditorSelection } from "./reply-editor-viewport";
import { copyTextToClipboard } from "@/lib/clipboard";
import { trackAnchorImages } from "./track-anchor-images";
import { useOnlineChatKeyboardInset } from "./use-online-chat-keyboard-inset";
import {OfflineReplyVersionDialog} from "./offline-reply-version-dialog";
import {commitChatOfflineReplyRetry,loadChatOfflineReplyVersionSets,selectChatOfflineReplyVersion} from "@/lib/chat-offline-storage";

import {bubbleContextAnchor,placeChatContextMenu,type ContextMenuAnchor} from "./chat-context-menu-position";
import {loadApiConfigs} from "@/lib/settings-storage";
import { RecommendContactModal } from "./recommend-contact-modal";
import { introductionCandidates, introduceContact } from "@/lib/contact-introduction";
import {markMediaSent, prepareSocialMedia} from '@/lib/social-media';

import {ReversePhoneRecord,ReconciliationRecord,ReverseComposerStatus,useReverseVisit} from "./reverse-phone-overlay";
import {captureSelectedChat} from "@/lib/chat-screenshot";
import {ChatScreenshotPreview} from "./chat-screenshot-preview";
import {Users,Share2,ScanLine,PhoneCall,Archive} from "lucide-react";
import {archiveCallSnapshot} from "@/lib/chat-call-archives";
import {startReversePhone,REVERSE_TYPE} from "@/lib/reverse-phone-runtime";
import {useAppBack} from "@/lib/back-navigation";
import { LivePhotoInput } from "./live-photo";
import {activeReverse,isReverseActive,noteReverseUserMessage} from "@/lib/reverse-phone-state";
import {callSafeWindowStart} from "@/lib/call-record-window";
import {finishOpenCall} from "./use-call-end-record";
import { loadManualCallGroups, saveManualCallGroup, removeManualCallGroup } from "@/lib/manual-call-groups";
import { ManualCallDialog } from "./manual-call-dialog";
import { VoiceFavoriteDialog, type FavoriteVoiceDraft } from "./voice-favorite-dialog";
import { existingVoiceBlob } from "@/lib/voice-favorites";
import { chatQuotePreview, readKakaoQuoteSkin, type KakaoQuoteSkin } from "@/lib/chat-quote-preview";
import { originalCallSpeech, displayCallAction } from "@/lib/call-transcript";

import { createForwardedChatRecord, forwardedChatPrompt } from "@/lib/chat-forward";
import type { ForwardedChatRecord } from "@/lib/chat-forward";
import { ForwardAvatar } from "./forwarded-chat-record";
import { chatContactDisplayName, chatPokeDisplayName } from "@/lib/communication-display-name";
import { chooseBusyResumeAt, clearBusyHoldPending, getActiveCalendarBusy, loadBusyHoldPending, saveBusyHoldPending } from "@/lib/chat-busy-hold";

import { forwardRef, Fragment, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { afterChatCommit, planChatRetry, type ChatRetry } from "@/lib/chat-retry";
import { isChatWalletSessionCommitBusy, commitChatRetry, ChatSession, ChatMessage, CHAT_APP_SETTINGS_UPDATED_EVENT, CHAT_INITIAL_VISIBLE_MESSAGE_COUNT, CHAT_LOAD_MORE_MESSAGE_COUNT, CHAT_REQUEST_REPLY_EVENT, loadChatAppSettings, loadChatMessages, loadChatContacts, loadChatSessions, saveChatSessions, pushChatMessage, deleteChatMessage, deleteChatMessagesFrom, deleteChatMessagesByIds, retractChatMessage, editChatMessage, updateMessageMediaData, replaceResponseBatchWithParts, replaceGroupResponseRound, isReadingDiscussMessage, isSystemInstructionMessage, createResponseBatchId, createResponseRoundId, getLatestStateValues, getLatestCharacterStateValues, compareChatMessages, isSessionStreamingEnabled, resolveChatBackgroundImage, resolveChatUserAvatar } from "@/lib/chat-storage";
import { cleanStreamText, splitStreamPreviewSegments, stripLiteralTexts, stripXmlTagBlocks } from "@/lib/stream-preview";
import type { StateValue } from "@/lib/chat-storage";
import { isChatWalletRetryBusy, waitForChatWalletRetry } from "@/lib/chat-db";
import { parseAIResponse, type ParsedMessagePart } from "@/lib/rich-message-parser";
import { isKnownStickerLabel, findStickerByName } from "@/lib/sticker-data";
import { subscribeChatMessageRefresh } from "@/lib/chat-message-refresh";
import { findCustomStickerByName } from "@/lib/custom-sticker-storage";
import { translateReasoningText } from "@/lib/reasoning-translate";
import { QuoteReference, MessageBubble, MediaDetailModal, prewarmStickerCache, BilingualTextBlock, isStandaloneHtmlPreviewContent, normalizeTextBubbleContent, regenerateChatVoice } from "./message-bubble";
import { GeneratedImageErrorDialog } from "./generated-image-error-dialog";
import { PhotoInputModal, TextPhotoModal, VoiceRecordModal, RedPacketModal, LocationInputModal, SystemInstructionModal } from "./rich-input-modals";
import { EmojiPanel, StickerPanel } from "./emoji-panel";
import { StickerSearchSuggest } from "./sticker-search-suggest";
import { StateValuesPanel } from "./state-values-panel";
import {FACE_SCENE_ID,faceActionText,parseUserFaceAction,canQuoteChatMessage} from "@/lib/chat-face-to-face";
import { ChatStateTrigger } from "./chat-state-dialog";
import { generateChatCompletion, generateOfflineChatCompletion, flattenCompletionResult, TimeLettersReplyRejectedError, UnresolvedChatDraftError } from "@/lib/chat-engine";
import { offlineSpeakerMap } from "@/lib/offline-speakers";
import { RotateCcw, Volume2, History } from "lucide-react";
import { formatOfflineStreamParagraphDisplay, OfflineDialogueText } from "./offline-dialogue-text";
import {OfflineImageAttachment,OfflineImageComposeDialog,OfflinePendingImage} from "./offline-image-attachment";
import {OfflineMusicFloat} from "./offline-music-float";
import {loadOfflineImageDraft,saveOfflineImageDraft} from "@/lib/chat-offline-storage";
import {offlineMusicContext} from "@/lib/offline-music-state";
import { OfflineIcon } from "./offline-icons";
import { offlineTextCount } from "@/lib/offline-dialogue";
import type { OfflineHit } from "./offline-record-search";
import { OfflineSceneClock, requestOfflineSceneAction, OfflineSceneControls } from "./offline-scene-controls";
import { formatOfflineTurnXml as formatOfflineTurnXmlShared, buildOfflinePromptHistory as buildOfflinePromptHistoryShared } from "@/lib/offline-prompt-builder";
import { GLOBAL_CHAT_STATUS_REGION_ID, getStatusRegionConfig, isCustomStatusRegionActive, STATUS_REGION_UPDATED_EVENT } from "@/lib/chat-status-region";
import { CustomStatusFrame } from "@/components/chat/custom-status-frame";
import { sendBrowserNotification } from "@/lib/browser-notification";
import { dispatchChatMessageNotice } from "@/lib/chat-notification-events";
import { shouldSendChatInputOnEnter } from "@/lib/chat-input-keyboard";
import { useChatBottomReserve } from "./use-chat-bottom-reserve";
import { createPortal } from "react-dom";

import { CHARACTERS_UPDATED_EVENT, loadCharacters } from "@/lib/character-storage";
import { Character } from "@/lib/character-types";
import {
    CHAT_CHARACTER_PROFILES_UPDATED_EVENT,
    resolveChatCharacterAvatar,
    resolveChatCharacterDisplayName,
} from "@/lib/chat-profile-storage";
import { applyGroupSelfNicknameTag, groupMemberName } from "@/lib/group-chat-profile";
import { loadCustomAppChatPlusActions, type RegisteredCustomAppChatPlusAction } from "@/lib/custom-app-chat-directives";
import { CUSTOM_APPS_UPDATED_EVENT, getInstalledCustomApp } from "@/lib/custom-app-storage";
import { toCustomAppIconId, type InstalledCustomApp } from "@/lib/custom-app-types";
import { CustomAppRunner } from "@/components/app-market/custom-app-runner";
import { CustomAppForegroundBoundary } from "@/components/app-market/custom-app-failure";

import { ChatSettingsPanel } from "./chat-settings-panel";
import { usePreloadCallBackgrounds } from "@/lib/chat-call-appearance";
import { VoiceCallScreen } from "./voice-call-screen";
import { VideoCallScreen } from "./video-call-screen";
import { GroupCallScreen } from "./group-call-screen";
import { TransferTargetModal } from "./transfer-target-modal";
import { GiftPickerModal } from "./gift-picker-modal";
import { ConfirmDialog } from "@/components/ui/modal";
import { loadBindingConfig, loadPresets, loadRegexes, resolveBinding, resolveUserIdentity, USER_IDENTITIES_UPDATED_EVENT } from "@/lib/settings-storage";
import { generateGroupChatCompletion, generateGroupOfflineChatCompletion, parseGroupChatResponse, buildEditableGroupRoundText } from "@/lib/group-chat-engine";
import { ensureChatOfflineScene, appendChatOfflineTurn, deleteChatOfflineTurn, deleteChatOfflineTurnsFrom, extractThinkingTag, loadChatOfflineTurns, offlineCardContent, parseOfflineResponse, saveChatOfflineTurns, updateChatOfflineTurn, type ChatOfflineTurn, type ChatOfflineImage } from "@/lib/chat-offline-storage";
import { applyDisplayRegex, applyEditRegex } from "@/lib/llm-prompt-assembler";
import { scheduleFollowUp, cancelFollowUp, cancelBackgroundGeneration, isBackgroundReplyGenerating } from "@/lib/follow-up-service";
import { useKeyboardDismissAutoSend } from "@/components/chat/use-keyboard-dismiss-auto-send";
import { cancelBailoutKey } from "@/lib/push-bailout-client";
import { PENDING_REPLY_PREFIX } from "@/lib/friend-request-engine";
import type { UserIdentity } from "@/components/settings/user-identity";
import { AlertCircle, Blocks, CalendarDays, Share, List, Pencil, Check, Trash2, User, ChevronLeft, ChevronRight, Clapperboard, Clock, Gift, Languages, Loader2, MoreHorizontal, X, ImagePlus } from "lucide-react";
import { setDebugChatState } from "@/lib/debug-store";
import { SessionCustomCSS } from "@/components/ui/session-custom-css";
import { resolveChatRoomCustomCSS } from "@/lib/css-scoper";
import { setChatActive } from "@/lib/music-action-queue";
import { getMusicControlBridge } from "@/lib/music-control-bridge";
import { findPlayableMatch, getNeteaseLyrics, getNeteaseSongDetail } from "@/lib/music-service";
import { approveMemoryWriteRequest } from "@/lib/tool-executor";
import type { MemoryWriteRequest, ToolResult } from "@/lib/tool-executor";
import { formatChatUiTime } from "@/lib/chat-time";
import { splitBilingualText } from "@/lib/bilingual-text";
import { ChatContextMenuSurface } from "./chat-context-menu-surface";
import { translateContentTexts } from "@/lib/content-translation";
import { isForeignOriginal } from "@/lib/bilingual-edit";
import { pushChatMessageWithCustomWallet, settleCustomMoneyCard, settleGroupCustomMoneyCard, updateChatMessage, updateChatMessageTranslation, assertChatMessagesCanRemovePendingPayments } from "@/lib/chat-storage";
import { chatCustomMoneyAmountLabel, isChatCustomMoneyData } from "@/lib/chat-custom-money";
import { isChatReplyPhoto, replyTextWithoutPhotoDirectives } from "@/lib/chat-reply-photo";
import { restoreMissingReplyQuoteDirectives } from "@/lib/chat-reply-quote";
import { replyStickerLabel, restoreMissingReplyStickerDirectives } from "@/lib/chat-reply-sticker";
import { findTextImage, saveTextImage } from "@/lib/text-image-storage";
import { getSavedMomentsScreenName } from "@/lib/moments-profile";
import { parseActionTags } from "@/lib/action-parser";
import { kvGet, kvSet, kvRemove, WalletRetryRecoveryRequiredError } from "@/lib/kv-db";
import { claimGroupPacket, moneyUnits } from "@/lib/group-red-packet";
import { isCanceledChatWalletCard, loadWalletState, recordWalletPayment, recordWalletCredit, formatCurrencyAmount, walletCurrency, findUserWalletIdentityByTransaction, getActiveUserWalletIdentityId } from "@/lib/wallet-storage";
import { loadDeliveredShoppingGifts, type ShoppingGiftCandidate } from "@/lib/shopping-gift-utils";
import { syncShoppingDeliveries } from "@/lib/shopping-delivery";
import { settleShoppingPaymentRequest } from "@/lib/shopping-payment-request";
import type { RegexConfig } from "@/lib/settings-types";
import { MacroEngine } from "@/lib/macro-engine";
import {
    createPendingChatGeneratedImageData,
    generateAndApplyChatGeneratedImage,
    isPendingChatGeneratedImageMessage,
    retryChatGeneratedImage,
} from "@/lib/generated-image-retry";
import { scrollElementWithinContainer } from "@/lib/dom-scroll";
import { ChatFallbackAvatar } from "./chat-fallback-avatar";
import {
    formatChatDiceResultMessage,
    isDiceOnlyMessage,
    rollChatDiceFace,
} from "@/lib/chat-screen-effects";
import { abortableDelay, throwIfAborted } from "@/lib/abort-utils";
import { GROUP_SELF_KEY, canGroupAdminAct, applyGroupAdminAction, buildGroupAdminNoticeText, getGroupMemberDisplayName, getGroupMuteRemainingMs, getGroupRole, isGroupMuted, formatMuteRemainingLabel, resolveGroupMemberKeyByName, type GroupAdminAction } from "@/lib/group-admin";
import { extractTextToolDirectiveText } from "@/lib/text-tool-protocol";
import { emitChatPluginEvent, getChatPluginHookBus, runChatPluginTransform } from "@/lib/chat-plugin-hooks";
import { currentLetters, noteLettersOfflineInteraction, openLettersRoom, updateLettersMode, LETTERS_TOAST_EVENT } from "@/lib/time-letters-events";
import { CHAT_PLUGIN_TOAST_EVENT, getChatPluginRuntime } from "@/lib/chat-plugin-runtime";
import { ChatPluginSlot } from "@/components/chat/chat-plugin-slot";

// ── Call system message detection ──────────────────────────
// Call messages are stored with user/assistant role for correct prompt alternation,
// but should render as centered system notifications in the UI.
const CALL_SYS_RE = /^\[[^\]\n]*(?:(?:发起了|挂断了|拒绝了|取消了)群?(?:语音|视频)通话|(?:语音|视频)通话已结束)\]/;
function isCallSysMsg(msg: ChatMessage): boolean {
    return CALL_SYS_RE.test(msg.content);
}
/** Returns the effective UI role: call messages render as "system" regardless of stored role */
const ACTION_MEDIA_TYPES = new Set(["poke", "accept_red_packet", "decline_red_packet", "accept_transfer", "decline_transfer", "accept_payment_request", "decline_payment_request", "group_admin_notice"]);
// 拍一拍/群管理通知/通话留痕渲染成灰色系统小字，没有 💭 面板入口——
// 状态栏/内心独白/状态值挂上去会被显示层吞掉，挂载时必须跳过它们
function canCarryFoldedPanel(part: { content?: string; mediaType?: ChatMessage["mediaType"]; faceToFaceAction?: boolean }): boolean {
    if(part.faceToFaceAction||part.content?.startsWith("【现场动作】"))return false;
    if (part.mediaType === "poke" || part.mediaType === "group_admin_notice") return false;
    return !CALL_SYS_RE.test(part.content || "");
}
function uiRole(msg: ChatMessage): string {
    if (msg.mediaData?.callEvent) return "system";
    if (msg.role === "system" || ACTION_MEDIA_TYPES.has(msg.mediaType || "")) return "system";
    if (isCallSysMsg(msg)) return "system";
    return msg.role;
}

function isChatRoomElementVisible(element: HTMLElement | null): boolean {
    if (!element || !element.isConnected) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden";
}

function splitOfflineParagraphs(text: string): string[] {
    const normalized = text.replace(/\r\n?/g, "\n").trim();
    if (!normalized) return [];
    const splitPlainText = (value: string) => value
        .split(/\n\s*\n+/)
        .map(part => part.trim())
        .filter(Boolean);

    const parts: string[] = [];
    const fenceRx = /(^|\n)([ \t]*)(```|~~~)[^\n]*\n[\s\S]*?\n[ \t]*\3(?=\n|$)/g;
    let cursor = 0;
    let match: RegExpExecArray | null;

    while ((match = fenceRx.exec(normalized)) !== null) {
        const fenceStart = match.index + match[1].length;
        const before = normalized.slice(cursor, fenceStart);
        parts.push(...splitPlainText(before));

        const fencedBlock = normalized.slice(fenceStart, fenceRx.lastIndex).trim();
        if (fencedBlock) parts.push(fencedBlock);
        cursor = fenceRx.lastIndex;
    }

    parts.push(...splitPlainText(normalized.slice(cursor)));
    return parts;
}

function hasOfflineHtmlPreview(text: string): boolean {
    return splitOfflineParagraphs(text).some(part => isStandaloneHtmlPreviewContent(part));
}

const CHAT_VISUAL_MEDIA_TYPES = new Set([
    "sticker",
    "dice",
    "red_packet",
    "transfer",
    "payment_request",
    "gift",
    "chat_record",
    "contact_card",
    "image",
    "location",
    "music_share",
    "xiaohongshu_note_share",
    "app_card",
    "audio",
    "video",
    "quote",
    "media_file",
]);

const CHAT_MEDIA_BUBBLE_TYPES = new Set([
    "sticker",
    "dice",
    "red_packet",
    "transfer",
    "payment_request",
    "gift",
    "chat_record",
    "contact_card",
    "image",
    "location",
    "music_share",
    "xiaohongshu_note_share",
    "app_card",
    "media_file",
]);

const STANDALONE_CARD_BUBBLE_STYLE = {
    background: "transparent",
    border: "none",
    boxShadow: "none",
    backdropFilter: "none",
    WebkitBackdropFilter: "none",
    padding: 0,
    overflow: "visible",
} as const;

function getChatFlowVisibleContent(msg: ChatMessage, displayContent?: string): string {
    return normalizeTextBubbleContent(displayContent ?? msg.content);
}

function isChatVisualMedia(msg: ChatMessage): boolean {
    return !!msg.mediaType && CHAT_VISUAL_MEDIA_TYPES.has(msg.mediaType);
}
/** 思维链触发条的单行摘要：取首个非空行并剥离 markdown 标记（**、`、# 等），避免星号原样显示 */
function reasoningPreviewLine(text: string): string {
    for (const rawLine of text.split("\n")) {
        const line = rawLine
            .replace(/```+/g, "")
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
            .replace(/\*\*([^*]+)\*\*/g, "$1")
            .replace(/__([^_]+)__/g, "$1")
            .replace(/\*([^*]+)\*/g, "$1")
            .replace(/`([^`]+)`/g, "$1")
            .replace(/^\s*#{1,6}\s+/, "")
            .replace(/^\s*>\s+/, "")
            .replace(/^\s*[-*+]\s+/, "")
            .replace(/[*`]+/g, "")
            .trim();
        if (line) return line;
    }
    return "思考过程";
}

function isHiddenChatFlowMessage(msg: ChatMessage, displayContent?: string): boolean {
    if (msg.mediaType === "tool_result" || msg.mediaType === "tool_call") return true;
    return !isChatVisualMedia(msg)
        && !getChatFlowVisibleContent(msg, displayContent)
        && uiRole(msg) !== "system"
        && !msg.statusPanel
        && !msg.innerMonologue
        && !msg.reasoningText && !msg.recoveredDraftText;
}

// ── Background generation tracking ──────────────────────────
const GENERATING_PREFIX = "chat-generating:";
const CHAT_BG_COMPLETE = "chat-bg-complete";
const CHAT_OFFLINE_MODE_PREFIX = "chat-offline-mode:";
const CHAT_THEATER_MODE_PREFIX = "chat-theater-mode:";
const GENERATING_LOCK_TTL_MS = 5 * 60 * 1000;
const OFFLINE_INITIAL_LOAD = 10;
const OFFLINE_LOAD_MORE_COUNT = 10;

type PendingNativeToolCall = {
    id: string;
    name: string;
};

type ActiveGenerationRun = {
    runId: string;
    controller: AbortController;
    pendingNativeToolCalls: PendingNativeToolCall[];
};

type GenerationRunGuard = {
    signal?: AbortSignal;
    isActive?: () => boolean;
};

type AssistantMessageDraft = Omit<ChatMessage, "id" | "createdAt" | "status"> & { status?: ChatMessage["status"] };

type ManagedGenerationOptions = {
    retry?: ChatRetry;
    history: ChatMessage[];
    errorPrefix?: string;
    onDecline?: () => void | Promise<void>;
    /** 围观群本轮一次性导演指令：不落库、不作为用户消息。 */
    directorInstruction?: string;
};

const activeGenerationRuns = new Map<string, ActiveGenerationRun>();
const activeOfflineGenerationRuns = new Map<string, Omit<ActiveGenerationRun, "pendingNativeToolCalls">>();

function generationLockKey(sessionId: string): string {
    return GENERATING_PREFIX + sessionId;
}

function setGenerationLock(sessionId: string): void {
    kvSet(generationLockKey(sessionId), JSON.stringify({ startedAt: Date.now() }));
}

function clearGenerationLock(sessionId: string): void {
    kvRemove(generationLockKey(sessionId));
}

function hasActiveGenerationLock(sessionId: string): boolean {
    const key = generationLockKey(sessionId);
    const raw = kvGet(key);
    if (!raw) return false;
    let startedAt = 0;
    try {
        const parsed = JSON.parse(raw);
        startedAt = Number(parsed?.startedAt) || 0;
    } catch {
        startedAt = 0;
    }
    if (!startedAt || Date.now() - startedAt > GENERATING_LOCK_TTL_MS) {
        kvRemove(key);
        return false;
    }
    return true;
}

function createGenerationRun(sessionId: string): ActiveGenerationRun {
    const existing = activeGenerationRuns.get(sessionId);
    existing?.controller.abort();
    const run: ActiveGenerationRun = {
        runId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        controller: new AbortController(),
        pendingNativeToolCalls: [],
    };
    activeGenerationRuns.set(sessionId, run);
    return run;
}

function isGenerationRunActive(sessionId: string, runId: string): boolean {
    const run = activeGenerationRuns.get(sessionId);
    return Boolean(run && run.runId === runId && !run.controller.signal.aborted);
}

function finishGenerationRun(sessionId: string, runId: string): boolean {
    const run = activeGenerationRuns.get(sessionId);
    if (!run || run.runId !== runId) return false;
    activeGenerationRuns.delete(sessionId);
    return true;
}

function trackNativeToolCalls(sessionId: string, runId: string, calls: PendingNativeToolCall[]): void {
    const run = activeGenerationRuns.get(sessionId);
    if (!run || run.runId !== runId) return;
    const existingIds = new Set(run.pendingNativeToolCalls.map(call => call.id));
    for (const call of calls) {
        if (call.id && !existingIds.has(call.id)) {
            run.pendingNativeToolCalls.push(call);
            existingIds.add(call.id);
        }
    }
}

function resolveNativeToolCall(sessionId: string, runId: string, toolCallId: string): void {
    const run = activeGenerationRuns.get(sessionId);
    if (!run || run.runId !== runId) return;
    run.pendingNativeToolCalls = run.pendingNativeToolCalls.filter(call => call.id !== toolCallId);
}

function cancelGenerationRun(sessionId: string): ActiveGenerationRun | null {
    const run = activeGenerationRuns.get(sessionId);
    if (!run) return null;
    run.controller.abort();
    activeGenerationRuns.delete(sessionId);
    return run;
}

function isAbortLikeError(error: unknown): boolean {
    if (!error) return false;
    if (error instanceof DOMException && error.name === "AbortError") return true;
    if (error instanceof Error) {
        return error.name === "AbortError" || /aborted|abort/i.test(error.message);
    }
    return false;
}

function throwIfGenerationStopped(guard?: GenerationRunGuard): void {
    throwIfAborted(guard?.signal);
    if (guard?.isActive && !guard.isActive()) {
        throw new DOMException("Aborted", "AbortError");
    }
}

function createOfflineGenerationRun(sessionId: string): Omit<ActiveGenerationRun, "pendingNativeToolCalls"> {
    const existing = activeOfflineGenerationRuns.get(sessionId);
    existing?.controller.abort();
    const run = {
        runId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        controller: new AbortController(),
    };
    activeOfflineGenerationRuns.set(sessionId, run);
    return run;
}

function isOfflineGenerationRunActive(sessionId: string, runId: string): boolean {
    const run = activeOfflineGenerationRuns.get(sessionId);
    return Boolean(run && run.runId === runId && !run.controller.signal.aborted);
}

function finishOfflineGenerationRun(sessionId: string, runId: string): boolean {
    const run = activeOfflineGenerationRuns.get(sessionId);
    if (!run || run.runId !== runId) return false;
    activeOfflineGenerationRuns.delete(sessionId);
    return true;
}

function cancelOfflineGenerationRun(sessionId: string): boolean {
    const run = activeOfflineGenerationRuns.get(sessionId);
    if (!run) return false;
    run.controller.abort();
    activeOfflineGenerationRuns.delete(sessionId);
    return true;
}

// ── Rich media reprocessing on mount ──────────────────────────

// Keep the original direct child structure for ordinary Float bubbles.
function ChatBubbleLine({ wrap, children, ...props }: React.HTMLAttributes<HTMLDivElement> & { wrap: boolean }) {
    return wrap ? <div {...props}>{children}</div> : <>{children}</>;
}

function kktCalendarDay(dateStr: string): string {
    const date = new Date(dateStr);
    return Number.isNaN(date.getTime()) ? dateStr : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function kktCalendarMinute(dateStr: string): string {
    const date = new Date(dateStr);
    return Number.isNaN(date.getTime()) ? dateStr : String(Math.floor(date.getTime() / 60_000));
}

function formatKktChatDate(dateStr: string): string {
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return "";
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    if (day.getTime() === today.getTime()) return "Today";
    if (day.getTime() === yesterday.getTime()) return "Yesterday";
    return new Intl.DateTimeFormat("en-US", {
        weekday: "long", month: "short", day: "numeric", year: "numeric",
    }).format(date);
}

function formatKktChatClock(dateStr: string): string {
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return "";
    const hour = date.getHours();
    return `${hour % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}


function KktDateDivider({ dateTime }: { dateTime: string }) {
    return (
        <div className="chat-date-divider-row flex justify-center w-full">
            <span className="chat-sys-msg chat-kkt-day-divider py-[2px] px-2 rounded select-none">
                <CalendarDays size={12} aria-hidden="true" />
                <span>{formatKktChatDate(dateTime)}</span>
                <ChevronRight size={12} aria-hidden="true" />
            </span>
        </div>
    );
}

type KktMessageGroup = { key: string; firstId: string; lastId: string };

/** Build display groups without changing message history or generation behavior. */
function buildKktDisplayGroups(items: ChatMessage[], isGroup: boolean) {
    const byId = new Map<string, KktMessageGroup>();
    const groups = new Map<string, KktMessageGroup>();
    const dateStarts = new Set<string>();
    const speakerChanges = new Set<string>();
    const replyChanges = new Set<string>();
    const continuousMessages = new Set<string>();
    let previousSpeaker: string | null = null;
    let previousReply: string | null = null;
    let previousDay: string | null = null;
    let previousUser: { minute: string; key: string } | null = null;
    for (const message of items) {
        const day = kktCalendarDay(message.createdAt);
        if (day !== previousDay) {
            dateStarts.add(message.id);
            previousSpeaker = null;
        }
        previousDay = day;
        const role = uiRole(message);
        if (role !== "user" && role !== "assistant") {
            previousSpeaker = null;
            previousUser = null;
            continue; // Centered state/receipt notices have no side clock or unread mark.
        }
        // Retracted messages and panel-only records have no visible speech/card edge.
        if (message.isRetracted || (!message.mediaType &&
            !getChatFlowVisibleContent(message) &&
            (message.statusPanel || message.innerMonologue || message.reasoningText))) {
            previousSpeaker = null;
            previousUser = null;
            continue;
        }
        // Speaker changes are distinct from minute/response-batch clock boundaries.
        // Centered actions and draft-only entries are not visible speaking turns.
        if (message.faceToFaceKind === "action" || (!message.mediaType && message.recoveredDraftText && !getChatFlowVisibleContent(message))) {
            previousSpeaker = null;
        } else {
            const speaker = role === "assistant" && isGroup
                ? `assistant:${message.senderCharacterId || message.senderName || "assistant"}`
                : role;
            const reply = role === "assistant" ? message.responseBatchId || message.responseRoundId || message.id : kktCalendarMinute(message.createdAt);
            if (previousSpeaker !== null) {
                if (speaker !== previousSpeaker) speakerChanges.add(message.id);
                else if (reply !== previousReply) replyChanges.add(message.id);
                else continuousMessages.add(message.id);
            }
            previousSpeaker = speaker;
            previousReply = reply;
        }
        let key: string;
        if (role === "user") {
            const minute = kktCalendarMinute(message.createdAt);
            key = previousUser?.minute === minute ? previousUser.key : `user:${minute}:${message.id}`;
            previousUser = { minute, key };
        } else {
            previousUser = null;
            const batch = message.responseBatchId || message.responseRoundId || message.id;
            key = `assistant:${isGroup ? message.senderCharacterId || message.senderName || "assistant" : "assistant"}:${day}:${batch}`;
        }
        const group = groups.get(key) || { key, firstId: message.id, lastId: message.id };
        group.lastId = message.id;
        groups.set(key, group);
        byId.set(message.id, group);
    }
    return { byId, dateStarts, speakerChanges, replyChanges, continuousMessages };
}

type ChatRoomProps = {
    isActive?: boolean;
    session: ChatSession;
    onBack: () => void;
    /** 会话在设置页被删除后回调：由外层卸载本聊天室并回到列表 */
    onDeleted?: () => void;
};

type OfflineActionTarget = {
    turnId: string;
    role: "user" | "assistant";
};



type RenderChatMessage = ChatMessage & {
    displayProjected?: boolean;
    displaySourceId?: string;
};

type ScrollAnchorSnapshot = {
    messageId: string;
    offsetDelta: number;
};

type PendingMessageJump = {
    messageId: string;
    fallbackMessageId?: string;
};

const TRANSIENT_MESSAGE_PREFIX = "ui-transient-";
type RichModalKind = "recommend_contact" | "live_photo" | "photo" | "text_photo" | "red_packet" | "transfer" | "location" | "transfer_target" | "voice_msg" | "gift" | "system_instruction";
type ChatTextInputHandle = {
    appendText: (text: string, options?: { focus?: boolean }) => void;
    clear: () => void;
};
type OfflineTextInputHandle = {
    clear: () => void;
    setText: (text: string) => void;
    restoreIfEmpty: (text: string) => void;
};

function isTransientMessage(msg: Pick<ChatMessage, "id"> | string): boolean {
    return (typeof msg === "string" ? msg : msg.id).startsWith(TRANSIENT_MESSAGE_PREFIX);
}

function MemoryWriteRequestCard({
    msg,
    onApprove,
    onIgnore,
}: {
    msg: ChatMessage;
    onApprove: (msg: ChatMessage) => void | Promise<void>;
    onIgnore: (msg: ChatMessage) => void;
}) {
    const status = msg.mediaData?.memoryRequestStatus || "pending";
    const content = msg.mediaData?.memoryContent || msg.content;
    const reason = msg.mediaData?.memoryReason;
    const importance = msg.mediaData?.memoryImportance;
    const statusText = status === "approved" ? "已写入长期记忆" : status === "ignored" ? "已忽略本次写入" : "等待你确认";

    return (
        <div className="w-[280px] rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)]/95 backdrop-blur px-4 py-3 flex flex-col gap-3 ui-bubble-shadow">
            <div className="flex items-center justify-between gap-3">
                <span className="menu-label">对方想记住这件事</span>
                <span className="menu-desc !mt-0 shrink-0">{statusText}</span>
            </div>
            <div className="rounded-xl bg-[var(--c-input)]/70 px-3 py-2">
                <p className="menu-desc !mt-0 leading-6 whitespace-pre-wrap">{content}</p>
            </div>
            {(reason || typeof importance === "number") && (
                <div className="flex flex-col gap-1">
                    {reason && <span className="menu-desc !mt-0">原因：{reason}</span>}
                    {typeof importance === "number" && <span className="menu-desc !mt-0">重要性：{importance.toFixed(2)}</span>}
                </div>
            )}
            {status === "pending" ? (
                <div className="flex gap-2">
                    <button onClick={() => void onApprove(msg)} className="ui-btn ui-btn-primary flex-1">确认写入</button>
                    <button onClick={() => onIgnore(msg)} className="ui-btn ui-btn-outline flex-1">忽略</button>
                </div>
            ) : null}
        </div>
    );
}

function SystemInstructionCard({ content }: { content: string }) {
    return (
        <>
            <div className="chat-system-instruction-head">
                <span className="chat-system-instruction-title">系统指令</span>
            </div>
            <div className="chat-system-instruction-body">{content}</div>
        </>
    );
}

type CustomChatPlusPresentation = "panel" | "modal" | "fullscreen" | "none";

type ActiveCustomChatPlus = {
    app: InstalledCustomApp;
    action: RegisteredCustomAppChatPlusAction;
    presentation: Exclude<CustomChatPlusPresentation, "fullscreen">;
    launchContext: Record<string, unknown>;
};

function getCustomChatPlusPresentation(action: RegisteredCustomAppChatPlusAction): CustomChatPlusPresentation {
    if (action.presentation === "fullscreen" || action.presentation === "app") return "fullscreen";
    if (action.presentation === "modal") return "modal";
    if (action.presentation === "none") return "none";
    return "panel";
}

function normalizeCustomPanelHeight(value: unknown): string | undefined {
    const text = String(value ?? "").trim();
    if (!text) return undefined;
    if (/^\d{2,3}$/.test(text)) return `${Math.max(220, Math.min(680, Number(text)))}px`;
    if (/^\d{2,3}px$/.test(text)) return text;
    if (/^\d{2,3}vh$/.test(text)) return text;
    if (/^calc\([^)]+\)$/.test(text)) return text;
    return undefined;
}

const ChatTextInputBar = memo(forwardRef<ChatTextInputHandle, {
    characterName: string;
    characterId: string;
    stickerCharacterIds?: string[];
    stickerUserIdentityId?: string;
    isGroup: boolean;
    isSpectator: boolean;
    muteUntilMs: number;
    isGenerating: boolean;
    theaterMode: boolean;
    enterToSendEnabled: boolean;
    quotingMessage: ChatMessage | null;
    showEmojiPanel: boolean;
    showStickerPanel: boolean;
    showPlusMenu: boolean;
    customPlusActions: RegisteredCustomAppChatPlusAction[];
    faceToFaceEnabled?: boolean;
    onToggleFaceToFace?: () => void;
    onClearQuote: () => void;
    onToggleOfflineMode: () => void;
    onClosePanels: () => void;
    onToggleEmojiPanel: () => void;
    onToggleStickerPanel: () => void;
    onTogglePlusMenu: () => void;
    onToggleTheaterMode: () => void;
    onCloseTheaterMode: () => void;
    onOpenRichModal: (modal: RichModalKind) => void;
    onOpenCustomPlusAction: (action: RegisteredCustomAppChatPlusAction) => void;
    onStartVideoCall: () => void;
    onStartVoiceCall: () => void;
    onSendText: (text: string, options?: { autoReply?: boolean }) => boolean;
    onSendDirectorInstruction: (text: string) => boolean;
    onStopGeneration: () => void;
    onTriggerAIResponse: () => void;
	onSendSticker: (name: string, url?: string) => void;
}>(function ChatTextInputBar({
    characterName,
    characterId,
    stickerCharacterIds,
    stickerUserIdentityId,
    isGroup,
    isSpectator,
    muteUntilMs,
    isGenerating,
    theaterMode,
    enterToSendEnabled,
    quotingMessage,
    showEmojiPanel,
    showStickerPanel,
    showPlusMenu,
    customPlusActions,
    faceToFaceEnabled,onToggleFaceToFace,
    onClearQuote,
    onToggleOfflineMode,
    onClosePanels,
    onToggleEmojiPanel,
    onToggleStickerPanel,
    onTogglePlusMenu,
    onToggleTheaterMode,
    onCloseTheaterMode,
    onOpenRichModal,
    onOpenCustomPlusAction,
    onStartVideoCall,
    onStartVoiceCall,
    onSendText,
    onSendDirectorInstruction,
    onStopGeneration,
    onTriggerAIResponse,
    onSendSticker,
}, ref) {
    const reverseControl=useReverseVisit();
    const [inputText, setInputText] = useState("");
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    // 表情包搜索联想：ESC/失焦置 true 隐藏，输入变化重新开启
    const [suggestClosed, setSuggestClosed] = useState(false);
    // 围观群/被禁言：输入与富媒体入口全部锁定，只留线下切换和生成按钮
    const [muteNowTick, setMuteNowTick] = useState(() => Date.now());
    useEffect(() => {
        if (!muteUntilMs || muteUntilMs <= Date.now()) return;
        const timer = window.setInterval(() => setMuteNowTick(Date.now()), 30000);
        return () => window.clearInterval(timer);
    }, [muteUntilMs]);
    const muteRemainingMs = muteUntilMs > muteNowTick ? muteUntilMs - muteNowTick : 0;
    // 围观群允许在输入框写“一次性导演指令”，但仍禁止以用户身份发言和使用富媒体。
    const memberInputLocked = isSpectator || muteRemainingMs > 0;
    const textInputDisabled = !isSpectator && muteRemainingMs > 0;

    const resetTextareaHeight = () => {
        if (textareaRef.current) textareaRef.current.style.height = "auto";
    };

    const appendText = useCallback((text: string, options?: { focus?: boolean }) => {
        setInputText(prev => prev + text);
        requestAnimationFrame(() => {
            const ta = textareaRef.current;
            if (!ta) return;
            ta.style.height = "auto";
            ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
            if (options?.focus !== false) ta.focus();
        });
    }, []);

    useImperativeHandle(ref, () => ({
        appendText,
        clear: () => {
            setInputText("");
            resetTextareaHeight();
        },
    }), [appendText]);

    const handleSubmit = () => {
        if (isGenerating) {
            onStopGeneration();
            return;
        }
        const trimmed = inputText.trim();
        if (!trimmed) return;
        if (isSpectator) {
            if (!onSendDirectorInstruction(trimmed)) return;
        } else {
            if (textInputDisabled) return;
            if (!onSendText(trimmed)) return;
        }
        setInputText("");
        resetTextareaHeight();
        onClosePanels();
    };

    const panelOpen = showEmojiPanel || showStickerPanel || showPlusMenu;
    const suggestCharacterIds = useMemo(
        () => (isGroup ? (stickerCharacterIds || []) : characterId ? [characterId] : []),
        [isGroup, stickerCharacterIds, characterId],
    );
    const suggestEnabled = !memberInputLocked && !panelOpen && !suggestClosed && inputText.trim().length > 0;
    const plusMenuItems = [
        ...(onToggleFaceToFace?[{icon:<Users size={22} strokeWidth={1.5} color={faceToFaceEnabled?"#F3CA52":"var(--c-text)"}/>,label:"线上走线下",active:!!faceToFaceEnabled,onClick:onToggleFaceToFace}]:[]),
        ...(!isGroup ? [{icon: <Users size={22} strokeWidth={1.5}/>, label: "推荐好友名片", onClick: () => onOpenRichModal("recommend_contact")}] : []),
        ...(!isGroup&&characterId?[{icon:<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/></svg>,label:"让TA查手机",onClick:()=>window.dispatchEvent(new CustomEvent('reverse-invite',{detail:{owner:characterId}}))}]:[]),
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg>, label: "照片墙", onClick: () => onOpenRichModal("photo") },
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><line x1="7" y1="8" x2="17" y2="8" /><line x1="7" y1="12" x2="14" y2="12" /><line x1="7" y1="16" x2="11" y2="16" /></svg>, label: "文字图片", onClick: () => onOpenRichModal("text_photo") },
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" aria-hidden="true"><circle cx="12" cy="12" r="10" strokeDasharray="1 2.2"/><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.5" fill="var(--c-text)" stroke="none"/></svg>, label:"实况", onClick:()=>onOpenRichModal("live_photo") },
        { icon: <AlertCircle size={22} strokeWidth={1.5} color="var(--c-text)" />, label: "系统指令", onClick: () => onOpenRichModal("system_instruction") },
        { icon: <Clapperboard size={22} strokeWidth={1.5} color={theaterMode ? "var(--c-icon-active)" : "var(--c-text)"} />, label: "番外指令模式", active: theaterMode, onClick: onToggleTheaterMode },
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M23 7l-7 5 7 5V7z" /><rect x="1" y="5" width="15" height="14" rx="2" ry="2" /></svg>, label: "视频通话", onClick: onStartVideoCall },
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="22" /></svg>, label: "语音通话", onClick: onStartVoiceCall },
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>, label: "红包", onClick: () => onOpenRichModal("red_packet") },
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M7 14h10m-4-4 4 4-4 4" /></svg>, label: "转账", onClick: () => onOpenRichModal(isGroup ? "transfer_target" : "transfer") },
        ...(!isGroup ? [{ icon: <Gift size={22} strokeWidth={1.5} color="var(--c-text)" />, label: "礼物", onClick: () => onOpenRichModal("gift") }] : []),
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>, label: "位置", onClick: () => onOpenRichModal("location") },
        { icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--c-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="22" /><line x1="8" y1="22" x2="16" y2="22" /></svg>, label: "语音条", onClick: () => onOpenRichModal("voice_msg") },
        ...customPlusActions.map(action => ({
            icon: action.appIconDataUrl
                ? <span className="chat-plus-custom-app-icon" style={{ backgroundImage: `url(${action.appIconDataUrl})` }} aria-hidden="true" />
                : <Blocks size={22} strokeWidth={1.5} color="var(--c-text)" />,
            label: action.label,
            onClick: () => onOpenCustomPlusAction(action),
        })),
    ];

    return (
        <div className="chat-input-bar chat-room-main-pane flex flex-col" data-ui="input" data-face-to-face-active={faceToFaceEnabled && !isSpectator ? "true" : undefined} data-reverse-control={reverseControl?.paused?"true":undefined}>
            <ReverseComposerStatus/>
            {theaterMode && (
                <div className="chat-theater-mode-strip" role="status">
                    <span className="chat-theater-mode-icon" aria-hidden="true">
                        <Clapperboard size={16} strokeWidth={1.8} />
                    </span>
                    <span className="chat-theater-mode-title">番外指令模式</span>
                    <button
                        type="button"
                        className="chat-theater-mode-close"
                        onClick={onCloseTheaterMode}
                        aria-label="关闭番外指令模式"
                        title="关闭番外指令模式"
                    >
                        <X size={14} strokeWidth={2} />
                    </button>
                </div>
            )}
            {isSpectator && (
                <div className="chat-director-mode-strip" role="status">
                    <span className="chat-director-mode-icon" aria-hidden="true"><Clapperboard size={15} strokeWidth={1.8} /></span>
                    <span className="chat-director-mode-title">导演指令</span>
                    <span className="chat-director-mode-note">仅影响下一轮，不会发进群聊</span>
                </div>
            )}
            {quotingMessage && (
                <div className="chat-quote-bar">
                    <div className="flex-1 ts-12 text-[var(--c-icon)] overflow-hidden text-ellipsis whitespace-nowrap">
                        引用 {quotingMessage.role === "user" ? "你" : characterName}: {chatQuotePreview(quotingMessage).slice(0, 40)}
                    </div>
                    <button onClick={onClearQuote} className="ui-bare-btn text-[var(--c-icon)] ts-16 leading-none p-[2px]">✕</button>
                </div>
            )}

            {suggestEnabled && (
                <StickerSearchSuggest
                    query={inputText}
                    characterIds={suggestCharacterIds}
                    userIdentityId={stickerUserIdentityId}
                    onSend={(name, url) => {
                        onSendSticker(name, url);
                        setInputText("");
                        resetTextareaHeight();
                    }}
                    onClose={() => setSuggestClosed(true)}
                />
            )}
            <textarea
                ref={textareaRef}
                rows={1}
                value={inputText}
                onChange={e => {
                    setInputText(e.target.value);
                    setSuggestClosed(false);
                    e.target.style.height = "auto";
                    e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
                }}
                onFocus={() => {
                    // Keep the focus from this tap when dismissing a panel. A later
                    // .focus() loses the native tap's caret position on iOS.
                    if (panelOpen) onClosePanels();
                    setSuggestClosed(false);
                }}
                onBlur={() => setSuggestClosed(true)}
                onKeyDown={e => {
                    if (e.key === "Escape") {
                        setSuggestClosed(true);
                        return;
                    }
                    if (shouldSendChatInputOnEnter(e, enterToSendEnabled)) {
                        e.preventDefault();
                        handleSubmit();
                    }
                }}
                enterKeyHint={enterToSendEnabled ? "send" : "enter"}
                className="chat-input-textarea"
                disabled={textInputDisabled}
                readOnly={!!reverseControl&&!reverseControl.paused}
                placeholder={reverseControl&&!reverseControl.paused ? "TA正在看 不准动哦…" : isSpectator
                    ? "写下希望他们下一轮怎么聊……"
                    : (textInputDisabled
                        ? `禁言中，剩余${Math.ceil(muteRemainingMs / 60000)}分钟`
                        : (theaterMode ? "写下番外指令..." : faceToFaceEnabled ? "台词直接输入，动作用【…】" : undefined))}
            />

            <div className="chat-input-actions">
                <button
                    onClick={onToggleOfflineMode}
                    className="ui-bare-btn text-[var(--c-text)] chat-offline-toggle"
                    aria-label="线下模式"
                    title="线下模式"
                >
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0Z" />
                        <circle cx="12" cy="10" r="3" />
                    </svg>
                </button>
                <button onClick={onToggleEmojiPanel} disabled={memberInputLocked} className="ui-bare-btn text-[var(--c-text)]" style={memberInputLocked ? { opacity: 0.35 } : undefined}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><line x1="9" y1="9" x2="9.01" y2="9" /><line x1="15" y1="9" x2="15.01" y2="9" /></svg>
                </button>
                <button onClick={onToggleStickerPanel} disabled={memberInputLocked} className="ui-bare-btn text-[var(--c-text)]" style={memberInputLocked ? { opacity: 0.35 } : undefined}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z" /><polyline points="14 3 14 8 21 8" /><path d="M8 13h0" /><path d="M16 13h0" /><path d="M10 17c.5.3 1.2.5 2 .5s1.5-.2 2-.5" /></svg>
                </button>
                <button onClick={onTogglePlusMenu} data-chat-plus-trigger="" aria-label={faceToFaceEnabled && !isSpectator ? "更多操作，线上走线下已开启" : "更多操作"} title={faceToFaceEnabled && !isSpectator ? "线上走线下已开启" : "更多操作"} disabled={memberInputLocked} className="ui-bare-btn text-[var(--c-text)]" style={memberInputLocked ? { opacity: 0.35 } : undefined}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
                </button>
                <button
                    onClick={handleSubmit}
                    disabled={!isGenerating && !inputText.trim()}
                    style={textInputDisabled && !isGenerating ? { opacity: 0.35 } : undefined}
                    className="ui-bare-btn text-[var(--c-text)]"
                    aria-label={isGenerating ? "停止本轮生成" : "发送"}
                    title={isGenerating ? "停止本轮生成" : "发送"}
                >
                    {isGenerating ? (
                        <span className="chat-generating-dots" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                        </span>
                    ) : (
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
                    )}
                </button>
                {!isGenerating && (
                    <button
                        className="ui-bare-btn text-[var(--c-text)]"
                        title={isSpectator && inputText.trim() ? "用这条导演指令生成下一轮" : (!memberInputLocked && inputText.trim() ? "发送输入框内容并触发回复" : "触发 AI 主动回复")}
                        onClick={() => {
                            const trimmed = inputText.trim();
                            if (isSpectator && trimmed) {
                                if (!onSendDirectorInstruction(trimmed)) return;
                                setInputText("");
                                resetTextareaHeight();
                            } else if (!memberInputLocked && trimmed) {
                                // 输入框已有文字：发送输入框内容并立即触发模型回复（一次按键完成）。
                                if (!onSendText(trimmed, { autoReply: true })) return;
                                setInputText("");
                                resetTextareaHeight();
                            } else {
                                onTriggerAIResponse();
                            }
                            onClosePanels();
                        }}
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.582a.5.5 0 0 1 0 .963L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
                            <path d="M20 3v4" /><path d="M22 5h-4" />
                        </svg>
                    </button>
                )}
            </div>

            {showPlusMenu && (
                <div className="chat-plus-menu">
                    {plusMenuItems.map((item, i) => (
                        <div key={`${item.label}-${i}`} onClick={item.onClick} className="chat-plus-menu-item flex flex-col items-center gap-1.5 cursor-pointer" {...(item.active ? { "data-active": "" } : {})} {...(item.label === "线上走线下" ? { "data-chat-mode": "face-to-face", role: "switch", "aria-label": item.label, "aria-checked": !!item.active, tabIndex: 0, onKeyDown: (event: React.KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); item.onClick(); } } } : {})}>
                            <div className="chat-plus-icon-box">
                                {item.icon}
                            </div>
                            <span className="ts-11 text-[var(--c-text)]">{item.label}</span>
                        </div>
                    ))}
                </div>
            )}
            {showPlusMenu && (
                <ChatPluginSlot name="chat.inputToolbar" slotProps={{ isGroup }} className="chat-plugin-input-toolbar" />
            )}

            {showEmojiPanel && (
                <EmojiPanel
                    onSelect={(emoji) => appendText(emoji, { focus: false })}
                    onEffectSend={(text) => {
                        if (memberInputLocked || isGenerating) return;
                        onSendText(text);
                        onClosePanels();
                    }}
                />
            )}

            {showStickerPanel && (
                <StickerPanel
                    onSend={onSendSticker}
                    characterId={characterId}
                    characterIds={stickerCharacterIds}
                    userIdentityId={stickerUserIdentityId}
                />
            )}
        </div>
    );
}));

const LegacyOfflineTextInputBar = memo(forwardRef<OfflineTextInputHandle, {
    isOfflineGenerating: boolean;
    sceneBusy?: boolean;
    isSpectator: boolean;
    showEmojiPanel: boolean;
    enterToSendEnabled: boolean;
    onToggleOfflineMode: () => void;
    onCloseEmojiPanel: () => void;
    onToggleEmojiPanel: () => void;
    onSendText: (text: string) => boolean;
    onStopGeneration: () => void;
    onInsertImage?: () => void;
}>(function LegacyOfflineTextInputBar({
    isOfflineGenerating,
    sceneBusy = false,
    isSpectator,
    showEmojiPanel,
    enterToSendEnabled,
    onToggleOfflineMode,
    onCloseEmojiPanel,
    onToggleEmojiPanel,
    onSendText,
    onStopGeneration,
}, ref) {
    const [inputText, setInputText] = useState("");
    const inputTextRef = useRef("");
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);

    const resetTextareaHeight = () => {
        if (textareaRef.current) textareaRef.current.style.height = "auto";
    };

    const resizeTextarea = useCallback(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.style.height = "auto";
        ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
    }, []);

    const setTextAndResize = useCallback((text: string) => {
        inputTextRef.current = text;
        setInputText(text);
        requestAnimationFrame(resizeTextarea);
    }, [resizeTextarea]);

    const appendText = useCallback((text: string, options?: { focus?: boolean }) => {
        const nextText = inputTextRef.current + text;
        inputTextRef.current = nextText;
        setInputText(nextText);
        requestAnimationFrame(() => {
            resizeTextarea();
            if (options?.focus !== false) textareaRef.current?.focus();
        });
    }, [resizeTextarea]);

    useImperativeHandle(ref, () => ({
        clear: () => {
            inputTextRef.current = "";
            setInputText("");
            resetTextareaHeight();
        },
        setText: setTextAndResize,
        restoreIfEmpty: (text: string) => {
            if (inputTextRef.current.trim()) return;
            setTextAndResize(text);
        },
    }), [setTextAndResize]);

    const handleSubmit = () => {
        if (sceneBusy) return;
        if (isOfflineGenerating) {
            onSendText(inputTextRef.current);
            return;
        }
        const trimmed = inputTextRef.current.trim();
        if (!trimmed && !isSpectator) return;
        if (!onSendText(trimmed)) return;
        inputTextRef.current = "";
        setInputText("");
        resetTextareaHeight();
    };

    return (
        <div className="chat-input-bar chat-room-main-pane flex flex-col" data-ui="input">
            <textarea
                ref={textareaRef}
                rows={1}
                value={inputText}
                onChange={e => {
                    inputTextRef.current = e.target.value;
                    setInputText(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
                }}
                onFocus={(e) => {
                    if (showEmojiPanel) {
                        e.target.blur();
                        onCloseEmojiPanel();
                        const target = e.target as HTMLTextAreaElement;
                        requestAnimationFrame(() => requestAnimationFrame(() => target.focus()));
                    }
                }}
                onKeyDown={e => {
                    if (shouldSendChatInputOnEnter(e, enterToSendEnabled)) {
                        e.preventDefault();
                        handleSubmit();
                    }
                }}
                enterKeyHint={enterToSendEnabled ? "send" : "enter"}
                className="chat-input-textarea"
                disabled={isSpectator || sceneBusy}
                placeholder={isSpectator ? "围观中，点右侧按钮推进他们的线下互动" : undefined}
            />
            <div className="chat-input-actions">
                <button
                    type="button"
                    onClick={onToggleOfflineMode}
                    disabled={isOfflineGenerating || sceneBusy}
                    className="ui-bare-btn text-[var(--c-text)]"
                    aria-label="返回线上模式"
                    title="返回线上模式"
                >
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" />
                        <path d="M8 9h8" />
                        <path d="M8 13h5" />
                    </svg>
                </button>
                <button
                    onClick={onToggleEmojiPanel}
                    disabled={isSpectator || sceneBusy}
                    className="ui-bare-btn text-[var(--c-text)]"
                    style={isSpectator ? { opacity: 0.35 } : undefined}
                    aria-label="表情"
                    title="表情"
                >
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><line x1="9" y1="9" x2="9.01" y2="9" /><line x1="15" y1="9" x2="15.01" y2="9" /></svg>
                </button>
                <button
                    type="button"
                    onClick={() => { if (isOfflineGenerating) onStopGeneration(); else handleSubmit(); }}
                    disabled={sceneBusy || (!isOfflineGenerating && !isSpectator && !inputText.trim())}
                    className="ui-bare-btn text-[var(--c-text)]"
                    aria-label={isOfflineGenerating ? "停止线下生成" : "发送"}
                    title={isOfflineGenerating ? "停止线下生成" : "发送"}
                >
                    {isOfflineGenerating ? (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="10" />
                            <rect x="9" y="9" width="6" height="6" rx="1" />
                        </svg>
                    ) : (
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
                    )}
                </button>
            </div>
            {showEmojiPanel && (
                <EmojiPanel onSelect={(emoji) => appendText(emoji, { focus: false })} />
            )}
        </div>
    );
}));
const OfflineTextInputBar = memo(forwardRef<OfflineTextInputHandle, React.ComponentProps<typeof LegacyOfflineTextInputBar> & {hasPendingImage?:boolean}>(function OfflineTextInputBar(props, ref) {
    const [text, setText] = useState(""); const current = useRef("");
    const [dialogue, setDialogue] = useState(false);
    const composer=useRef<HTMLDivElement>(null);
    useEffect(()=>{const el=composer.current;if(!el)return;const host=el.closest<HTMLElement>('.chat-room-wrapper');const measure=()=>host?.style.setProperty('--offline-composer-height',`${el.offsetHeight}px`);const ro=new ResizeObserver(measure);ro.observe(el);measure();return()=>ro.disconnect();},[]);
    const textarea = useRef<HTMLTextAreaElement | null>(null);
    const pendingCaret = useRef<number | null>(null);
    useLayoutEffect(() => { const el = textarea.current; if (el && pendingCaret.current !== null) { const caret = pendingCaret.current; pendingCaret.current = null; el.focus(); el.setSelectionRange(caret, caret); syncSelection(); } }, [text]);
    const resize = () => { const el = textarea.current; if (el) { el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 150) + "px"; } };
    const update = (value: string) => { current.current = value; setText(value); requestAnimationFrame(resize); };
    useImperativeHandle(ref, () => ({ clear: () => { update(""); setDialogue(false); }, setText: update, restoreIfEmpty: value => { if (!current.current.trim()) update(value); } }));
    const syncSelection = () => { const el = textarea.current; if (!el) return; const before = current.current.slice(0, el.selectionStart); setDialogue(before.lastIndexOf('<speech speaker="user">') > before.lastIndexOf("</speech>")); };
    function toggleDialogue() {
        const el = textarea.current; if (!el) return;
        const start = el.selectionStart, end = el.selectionEnd, value = current.current;
        const before = value.slice(0, start);
        const inside = before.lastIndexOf('<speech speaker="user">') > before.lastIndexOf("</speech>");
        let next = value, caret = start;
        if (inside) { const close = value.indexOf("</speech>", end); if (close >= 0) caret = close + 9; else { next = value.slice(0,end) + "</speech>" + value.slice(end); caret = end+9; } }
        else { const opening = '<speech speaker="user">'; next = value.slice(0,start) + opening + value.slice(start,end) + "</speech>" + value.slice(end); caret = end > start ? end + opening.length + 9 : start + opening.length; }
        if (next === value) { el.focus(); el.setSelectionRange(caret, caret); syncSelection(); }
        else { pendingCaret.current = caret; update(next); }
    }
    function send() { if (props.sceneBusy) return; if (props.isOfflineGenerating) { props.onStopGeneration(); return; } const value = current.current.trim(); if ((value || props.hasPendingImage || props.isSpectator) && props.onSendText(value)) { update(""); setDialogue(false); } }
    return <div ref={composer} className="chat-input-bar chat-room-main-pane offline-composer" data-ui="input" data-offline-composer="true">
        <button type="button" className="offline-composer-online" aria-label="返回线上模式" title="返回线上模式" disabled={props.isOfflineGenerating || props.sceneBusy} onClick={props.onToggleOfflineMode}><OfflineIcon kind="online" /></button>
        <textarea ref={textarea} className="chat-input-textarea" rows={1} value={text} enterKeyHint="enter" disabled={props.sceneBusy || props.isSpectator} placeholder={dialogue ? "写下说出口的话…" : "写下此刻…"} onChange={e => { update(e.target.value); }} onSelect={syncSelection} />
        <button type="button" className="offline-composer-image" aria-label="插入线下图片" title="插入图片" disabled={props.isOfflineGenerating || props.sceneBusy || props.isSpectator} onClick={()=>props.onInsertImage?.()}><ImagePlus size={21}/></button>
        <button type="button" className="offline-composer-speech" aria-label="快捷添加语音台词" title="快捷添加语音台词" aria-pressed={dialogue} disabled={props.sceneBusy || props.isSpectator} onPointerDown={e => e.preventDefault()} onClick={toggleDialogue}><Volume2 size={23} /></button>
        <button type="button" className="offline-composer-send" aria-label={props.isOfflineGenerating ? "停止线下生成" : "发送"} title={props.isOfflineGenerating ? "停止线下生成" : "发送"} disabled={props.sceneBusy || (!props.isOfflineGenerating && !props.isSpectator && !props.hasPendingImage && !text.trim())} onClick={send}>{props.isOfflineGenerating ? <X size={23} /> : <OfflineIcon kind="send" />}</button>
    </div>;
}));


export function ChatRoom({ session, onBack, onDeleted, isActive = true }: ChatRoomProps) {
    const [, refreshFaceMode] = useState(0);
    const reverseControl=useReverseVisit();
    const reverseWindow=reverseControl?.messageWindows?.[session.id]?.join("|");
    useEffect(()=>{if(!reverseControl)return;const all=loadChatMessages(session.id);const ids=activeReverse()?.messageWindows?.[session.id];setMessages(ids?all.filter(m=>ids.includes(m.id)):all.slice(-50));},[session.id,reverseControl?.id,reverseWindow]);
    const [screenshot,setScreenshot]=useState<Blob|null>(null),[screenshotBusy,setScreenshotBusy]=useState(false);
    useAppBack(()=>{if(showPlusMenu)setShowPlusMenu(false);else if(showEmojiPanel)setShowEmojiPanel(false);else if(showStickerPanel)setShowStickerPanel(false);else if(richModal)setRichModal(null);else if(showLivePhoto)setShowLivePhoto(false);else if(screenshot)setScreenshot(null);else if(forwardDraft)setForwardDraft(null);else if(isMultiSelectMode){setIsMultiSelectMode(false);setSelectedMessageIds(new Set());}else if(showSettings)setShowSettings(false);else if((showVoiceCall||showVideoCall)&&!callMinimized)setCallMinimized(true);else onBack();},()=>!!wrapperRef.current?.getClientRects().length,18);
    useEffect(()=>{const invite=(event:Event)=>{if(session.isGroup||!wrapperRef.current?.getClientRects().length||(event as CustomEvent).detail?.owner!==session.contactId)return;setShowPlusMenu(false);void startReversePhone(session.contactId,session.id).catch(e=>showChatToast(String(e)));};const type=(event:Event)=>{const d=(event as CustomEvent).detail;if(d?.sessionId===session.id&&(!activeReverse()?.paused||d?.clear)){chatTextInputRef.current?.clear();if(d.text)chatTextInputRef.current?.appendText(d.text,{focus:false});}};window.addEventListener('reverse-invite',invite);window.addEventListener(REVERSE_TYPE,type);return()=>{window.removeEventListener('reverse-invite',invite);window.removeEventListener(REVERSE_TYPE,type);};},[session.id]);

    const [liveCSS, setLiveCSS] = useState(session.customCSS || "");
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [unreadKktBatches, setUnreadKktBatches] = useState<Set<string>>(() => new Set());
    const seenKktMessageIdsRef = useRef<Set<string> | null>(null);
    const [transientMessages, setTransientMessages] = useState<ChatMessage[]>([]);
    const [stickerReady, setStickerReady] = useState(false);
    const [character, setCharacter] = useState<Character | null>(() => {
        const chars = loadCharacters();
        return chars.find(c => c.id === session.contactId) || null;
    });
    const [chatProfileRevision, setChatProfileRevision] = useState(0);
    const [isGenerating, setIsGenerating] = useState(false);
    const [offlineMode, setOfflineMode] = useState(false);
    const [offlineSceneBusy, setOfflineSceneBusy] = useState(false);
    const [theaterMode, setTheaterMode] = useState(() => kvGet(CHAT_THEATER_MODE_PREFIX + session.id) === "1");
    const [offlineTurns, setOfflineTurns] = useState<ChatOfflineTurn[]>([]);
    const [offlineVersionTarget,setOfflineVersionTarget]=useState<string|null>(null);
    const offlineReplyVersions=useMemo(()=>loadChatOfflineReplyVersionSets(session.id),[session.id,offlineTurns]);
    useEffect(()=>setOfflineVersionTarget(null),[session.id,offlineMode]);
    const [offlineImageTarget,setOfflineImageTarget]=useState<{turnId:string;role:"user"|"assistant"}|null>(null);
    const [offlineImageDialog,setOfflineImageDialog]=useState(false);
    const [pendingOfflineImage,updatePendingOfflineImage]=useState<ChatOfflineImage|null>(()=>loadOfflineImageDraft(session.id));
    const setPendingOfflineImage=(image:ChatOfflineImage|null)=>{saveOfflineImageDraft(session.id,image);updatePendingOfflineImage(image);};
    useEffect(()=>{updatePendingOfflineImage(loadOfflineImageDraft(session.id));},[session.id]);

    const [offlineHit, setOfflineHit] = useState<OfflineHit | null>(null);
    const [offlineVisibleCount, setOfflineVisibleCount] = useState(OFFLINE_INITIAL_LOAD);
    const [pendingOfflineUserText, setPendingOfflineUserText] = useState("");
    const [isOfflineGenerating, setIsOfflineGenerating] = useState(false);
    // 流式生成预览：线上（单聊/群聊）与线下各一份，生成中实时刷新，结束后清空
    const [streamPreview, setStreamPreview] = useState<null | {
        /** 单聊：按空行定型的分段气泡列表，最后一段在打字 */
        texts?: string[];
        parts?: { characterId: string; characterName: string; texts: string[] }[];
    }>(null);
    const [offlineStreamPreview, setOfflineStreamPreview] = useState<null | { content: string; summary: string }>(null);
    const streamAccumRef = useRef("");
    const offlineStreamAccumRef = useRef("");
    // 群聊/单聊流式预览解析的 rAF 合并帧（限频：一帧最多解析一次全文）
    const streamParseFrameRef = useRef(0);
    const clearOnlineStreamPreview = useCallback(() => {
        if (streamParseFrameRef.current) cancelAnimationFrame(streamParseFrameRef.current);
        streamParseFrameRef.current = 0;
        streamAccumRef.current = "";
        setStreamPreview(null);
    }, []);
    // 线下模式流式预览解析的 rAF 合并帧（独立于线上，避免互相干扰）
    const offlineStreamFrameRef = useRef(0);
    const [activeOfflineTarget, setActiveOfflineTarget] = useState<OfflineActionTarget | null>(null);
    const [editingOfflineTarget, setEditingOfflineTarget] = useState<OfflineActionTarget | null>(null);
    const [editingOfflineContent, setEditingOfflineContent] = useState("");
    const [regexRevision, setRegexRevision] = useState(0);
    // Whether there are unsent user messages waiting for AI generation
    const [pendingGenerate, setPendingGenerate] = useState(false);
    // 生成期间又来了一次回复请求（如拉黑/解除拉黑事件）且被判定为忙碌丢弃：
    // 记一笔，等当前这轮生成收尾后强制补跑一轮，不能靠 pendingGenerate（它只认「最后一条是用户消息」）
    const pendingReplyRequestRef = useRef<{ requestId?: string } | null>(null);
    const [chatToast, setChatToast] = useState<string | null>(null);
    const chatToastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    // 自动生图失败：弹一次弹窗提示，关掉即消失（同一轮里多张失败只提示第一条）
    const [imageGenerationFailure, setImageGenerationFailure] = useState<string | null>(null);
    const [showPlusMenu, setShowPlusMenu] = useState(false);
    const [customPlusActions, setCustomPlusActions] = useState<RegisteredCustomAppChatPlusAction[]>(() => loadCustomAppChatPlusActions());
    const [activeCustomChatPlus, setActiveCustomChatPlus] = useState<ActiveCustomChatPlus | null>(null);
    const [showSettings, setShowSettings] = useState(false);
    usePreloadCallBackgrounds(session, isActive);
    const [showVoiceCall, setShowVoiceCall] = useState(false);
    const [showVideoCall, setShowVideoCall] = useState(false);
    const [callAcceptedOnIsland, setCallAcceptedOnIsland] = useState(false);
    const [callMinimized, setCallMinimized] = useState(false);
    useEffect(()=>{const fn=(event:Event)=>{if((showVoiceCall||showVideoCall)&&(event as CustomEvent).detail!=="chat")setCallMinimized(true);};window.addEventListener("rabbit-app-visibility",fn);return()=>window.removeEventListener("rabbit-app-visibility",fn);},[showVoiceCall,showVideoCall]);
    const restoreFloatingCall=()=>{window.dispatchEvent(new CustomEvent("rabbit-restore-call",{detail:{sessionId:session.id}}));setCallMinimized(false);};
    const [callInitiator, setCallInitiator] = useState<"user" | "character">("user");
    const [callInitiatorName, setCallInitiatorName] = useState<string>("");
    const [userIdentity, setUserIdentity] = useState<UserIdentity | null>(null);
    const pendingSettingsRefresh = useRef(false);
    const [chatAppSettingsRevision, setChatAppSettingsRevision] = useState(0);
    const chatDisplayName = character ? resolveChatCharacterDisplayName(character) : `User_${session.contactId.slice(-4)}`;
    const quoteCharacterName = session.alias?.trim()
        || loadChatContacts().find(contact => contact.characterId === session.contactId)?.nickname?.trim()
        || chatDisplayName;
    const quoteUserName = getSavedMomentsScreenName() || userIdentity?.name || "你";
    const chatAvatar = session.isGroup ? session.groupAvatar || null : character ? resolveChatCharacterAvatar(character) : null;
    const offlineSpeakers = offlineSpeakerMap(session);
    void chatProfileRevision;

    // Rich media input modals
    const [showLivePhoto, setShowLivePhoto] = useState(false);
    const [richModal, setRichModal] = useState<RichModalKind | null>(null);
    const pendingCustomSendRef=useRef(false);
    const [transferTarget, setTransferTarget] = useState<Character | null>(null);
    // Media detail modal (red packet / transfer detail view)
    const [mediaDetailMsg, setMediaDetailMsg] = useState<ChatMessage | null>(null);
    // Quote reply
    const [quotingMessage, setQuotingMessage] = useState<ChatMessage | null>(null);
    useEffect(() => { if (quotingMessage && !canQuoteChatMessage(quotingMessage)) setQuotingMessage(null); }, [quotingMessage]);
    // Emoji panel
    const [showEmojiPanel, setShowEmojiPanel] = useState(false);
    const [showStickerPanel, setShowStickerPanel] = useState(false);
    const chatTextInputRef = useRef<ChatTextInputHandle | null>(null);
    const offlineTextInputRef = useRef<OfflineTextInputHandle | null>(null);

    // Cached rooms catch up before becoming visible, without rendering on every settings edit.
    useLayoutEffect(() => {
        const refresh = (event?: Event) => {
            if (event?.type === STATUS_REGION_UPDATED_EVENT) {
                const id = (event as CustomEvent).detail?.sessionId;
                if (id && id !== session.id && (session.isGroup || id !== GLOBAL_CHAT_STATUS_REGION_ID)) return;
            }
            pendingSettingsRefresh.current = !isActive;
            if (isActive) setChatAppSettingsRevision(value => value + 1);
        };
        if (isActive && pendingSettingsRefresh.current) refresh();
        window.addEventListener(CHAT_APP_SETTINGS_UPDATED_EVENT, refresh);
        window.addEventListener(STATUS_REGION_UPDATED_EVENT, refresh);
        return () => {
            window.removeEventListener(CHAT_APP_SETTINGS_UPDATED_EVENT, refresh);
            window.removeEventListener(STATUS_REGION_UPDATED_EVENT, refresh);
        };
    }, [isActive, session.id, session.isGroup]);

    useEffect(() => {
        const syncCustomPlusActions = () => setCustomPlusActions(loadCustomAppChatPlusActions());
        window.addEventListener(CUSTOM_APPS_UPDATED_EVENT, syncCustomPlusActions);
        return () => window.removeEventListener(CUSTOM_APPS_UPDATED_EVENT, syncCustomPlusActions);
    }, []);

    useEffect(() => {
        setTheaterMode(kvGet(CHAT_THEATER_MODE_PREFIX + session.id) === "1");
    }, [session.id]);

    useEffect(() => openLettersRoom(session.id, !!session.isGroup,
        kvGet(CHAT_OFFLINE_MODE_PREFIX + session.id) === "1"), [session.id, session.isGroup]);
    useEffect(() => {
        updateLettersMode(session.id, kvGet(CHAT_OFFLINE_MODE_PREFIX + session.id) === "1");
    }, [session.id, offlineMode]);

    // 聊天插件：进入聊天广播 session.opened
    useEffect(() => {
        emitChatPluginEvent("session.opened", { sessionId: session.id, isGroup: !!session.isGroup });
    }, [session.id, session.isGroup]);

    // 聊天插件：监听插件 toast（支持常驻加载态 + 手动关闭）
    const chatToastIdRef = useRef<string | null>(null);
    useEffect(() => {
        const handler = (e: Event) => {
            const detail = (e as CustomEvent<{ id?: string; text: string; durationMs?: number; close?: boolean }>).detail || { text: "" };
            // 关闭请求：仅当关闭的是当前正在显示的那条时才清除
            if (detail.close) {
                if (chatToastIdRef.current === detail.id) {
                    clearTimeout(chatToastTimer.current);
                    setChatToast(null);
                    chatToastIdRef.current = null;
                }
                return;
            }
            if (!detail.text) return;
            clearTimeout(chatToastTimer.current);
            chatToastIdRef.current = detail.id ?? null;
            setChatToast(detail.text);
            // durationMs <= 0 表示常驻（加载态），不自动消失；缺省用 2400ms
            if (detail.durationMs === undefined || detail.durationMs > 0) {
                chatToastTimer.current = setTimeout(() => {
                    setChatToast(null);
                    chatToastIdRef.current = null;
                }, detail.durationMs ?? 2400);
            }
        };
        window.addEventListener(CHAT_PLUGIN_TOAST_EVENT, handler);
        window.addEventListener(LETTERS_TOAST_EVENT, handler);
        return () => {
            window.removeEventListener(LETTERS_TOAST_EVENT, handler);
            window.removeEventListener(CHAT_PLUGIN_TOAST_EVENT, handler);
        };
    }, []);

    const chatSettings = useMemo(loadChatAppSettings, [chatAppSettingsRevision]);
    const enterToSendEnabled = chatSettings.enterToSendEnabled === true;
    const effectiveBackgroundImage = resolveChatBackgroundImage(session, undefined, chatSettings);
    const effectiveUserAvatar = resolveChatUserAvatar(session, userIdentity?.avatarUrl, chatSettings);
    const effectiveChatCSS = resolveChatRoomCustomCSS(liveCSS, chatSettings.globalChatCustomCSS);
    const defaultChatSpacing = !offlineMode && !effectiveChatCSS.trim();
    const [bgImageResolved, setBgImageResolved] = useState<string | null>(null);
    const [bgLoading, setBgLoading] = useState(!!effectiveBackgroundImage);

    const wrapperRef = useRef<HTMLDivElement>(null);
    // The skin plugin attaches its marker after mount and can be toggled live.
    const [kakao, setKakao] = useState(false);
    const [kakaoQuoteSkin, setKakaoQuoteSkin] = useState<KakaoQuoteSkin | null>(null);
    useLayoutEffect(() => {
        const room = wrapperRef.current;
        if (!room) return;
        const sync = () => {
            const style = room.getAttribute("data-ii-kkt-style");
            setKakao(style === "flat" || style === "glass");
            setKakaoQuoteSkin(readKakaoQuoteSkin(room));
        };
        sync();
        const observer = new MutationObserver(sync);
        observer.observe(room, { attributes: true, attributeFilter: ["data-ii-kkt-style", "data-offline-notes", "data-offline-mode"] });
        const app = room.closest(".chat-app");
        if (app) observer.observe(app, { attributes: true, attributeFilter: ["data-chat-theme"] });
        return () => observer.disconnect();
    }, [session.id, effectiveChatCSS, offlineMode]);
    const avatarImageClass = kakao
        ? "chat-msg-avatar-image bg-[var(--c-input)] overflow-hidden"
        : "w-[40px] h-[40px] rounded-[20px] bg-[var(--c-input)] overflow-hidden";
    const nativeOnlineKeyboard = !offlineMode && !session.isGroup;
    useOnlineChatKeyboardInset(wrapperRef, nativeOnlineKeyboard, !offlineMode && kakao);

    useEffect(() => {
        let cancelled = false;
        if (!effectiveBackgroundImage) {
            setBgImageResolved(null);
            setBgLoading(false);
            return;
        }
        if (/^(data:|https?:)/i.test(effectiveBackgroundImage)) {
            setBgImageResolved(effectiveBackgroundImage);
            setBgLoading(false);
            return;
        }
        setBgLoading(true);
        void import("@/lib/chat-asset-storage")
            .then(({ getChatImageFromIndexedDB }) => getChatImageFromIndexedDB(effectiveBackgroundImage))
            .then(dataUrl => { if (!cancelled) setBgImageResolved(dataUrl || null); })
            .catch(() => { if (!cancelled) setBgImageResolved(null); })
            .finally(() => { if (!cancelled) setBgLoading(false); });
        return () => { cancelled = true; };
    }, [effectiveBackgroundImage]);

    // Message Actions state
    const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
    const [contextMenuAnchor, setContextMenuAnchor] = useState<ContextMenuAnchor | null>(null);
    const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
    const [forwardDraft, setForwardDraft] = useState<ForwardedChatRecord | null>(null);
    const [forwardSearch, setForwardSearch] = useState("");
    const [forwardSending, setForwardSending] = useState(false);
    const [manualGroups,setManualGroups]=useState(()=>loadManualCallGroups());
    const [manualDialog,setManualDialog]=useState(false);
    const [favoriteVoice,setFavoriteVoice]=useState<FavoriteVoiceDraft|null>(null);
    useEffect(()=>{setManualGroups(loadManualCallGroups());setManualDialog(false);setFavoriteVoice(null);},[session.id]);
    const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set());
    useEffect(()=>{
        if(!forwardDraft)return;
        const close=(event:KeyboardEvent)=>{if(event.key==="Escape"&&!forwardSending)setForwardDraft(null);};
        window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close);
    },[forwardDraft,forwardSending]);

    const [showConfirmMultiDelete, setShowConfirmMultiDelete] = useState(false);
    // 本地草稿与供应商思维链分开显示。仅按用户明确点击翻译当前主文。
    const [reasoningSheet, setReasoningSheet] = useState<{ reasoningText?: string; recoveredDraftText?: string } | null>(null);
    const reasoningSheetText = reasoningSheet?.reasoningText || reasoningSheet?.recoveredDraftText;
    // 思维链翻译（弹窗内点击翻译按钮生成，切换弹窗内容时重置）
    const [reasoningTranslation, setReasoningTranslation] = useState<string | null>(null);
    const [reasoningTranslating, setReasoningTranslating] = useState(false);
    const [reasoningTranslateError, setReasoningTranslateError] = useState<string | null>(null);
    // 译文显示模式：对照（中文在上）/ 仅中文 / 仅原文
    const [reasoningViewMode, setReasoningViewMode] = useState<"both" | "zh" | "orig">("both");
    useEffect(() => {
        setReasoningTranslation(null);
        setReasoningTranslating(false);
        setReasoningTranslateError(null);
        setReasoningViewMode("both");
    }, [reasoningSheet]);
    const handleTranslateReasoning = async () => {
        if (!reasoningSheetText || reasoningTranslating) return;
        if (reasoningTranslation) { setReasoningTranslation(null); setReasoningViewMode("both"); return; }
        setReasoningTranslating(true);
        setReasoningTranslateError(null);
        try {
            const result = await translateReasoningText(reasoningSheetText);
            if (result.content) { setReasoningTranslation(result.content); setReasoningViewMode("both"); }
            else setReasoningTranslateError(result.error || "翻译失败，请重试");
        } catch {
            setReasoningTranslateError("翻译失败，请重试");
        } finally {
            setReasoningTranslating(false);
        }
    };
    const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
    const [editingContent, setEditingContent] = useState("");
    const [editingResponseBatchId, setEditingResponseBatchId] = useState<string | null>(null);
    const [editingResponseRoundId, setEditingResponseRoundId] = useState<string | null>(null);
    const [draftRecovery, setDraftRecovery] = useState<{ sessionId: string; text: string } | null>(null);
    const activeDraftRecovery = draftRecovery?.sessionId === session.id ? draftRecovery : null;
    useEffect(() => { setDraftRecovery(null); }, [session.id]);
    const editingMessage = editingMessageId ? messages.find(m => m.id === editingMessageId) : null;
    const editingUserMessage = editingMessage?.role === "user";
    const editorId = activeDraftRecovery ? "draft-recovery" : editingMessageId || editingResponseBatchId || editingResponseRoundId;
    const replyEditorOpen = isActive && !activeDraftRecovery && !editingMessageId && !!(editingResponseBatchId || editingResponseRoundId);
    const editorViewport = useRef<HTMLDivElement>(null);
    const replyEditorSelection = useRef<ReplyEditorSelection | null>(null);
    // Editing tools are native surfaces, not bubble/composer elements.
    // Kakao's possibly older saved room CSS must never style these dialogs.
    // Keep the portal inside its own kept-alive layer (unlike a body portal),
    // outside the styled .session-* wrapper and beneath the same .chat-app theme.
    const replyEditorHost = resolveReplyEditorHost(wrapperRef.current, kakaoQuoteSkin, offlineMode);
    const mountReplyEditor = (editor: ReactElement) => replyEditorHost
        ? createPortal(editor, replyEditorHost) : editor;
    useLayoutEffect(() => {
        const layer = editorViewport.current;
        if (!editorId || !layer) {
            if (!editorId) replyEditorSelection.current = null;
            return;
        }
        const card = layer.firstElementChild as HTMLElement | null;
        const field = card?.querySelector("textarea");
        if (!card || !field) return;
        if (layer.classList.contains("chat-reply-editor")) {
            if (!replyEditorOpen) return;
            const dispose = mountReplyEditorViewport(layer, field, wrapperRef.current);
            restoreReplyEditorSelection(field, editorId, replyEditorSelection.current);
            return () => {
                // A live CSS switch can move the portal without losing draft text
                // (controlled above) or the editing selection and scroll position.
                replyEditorSelection.current = captureReplyEditorSelection(field, editorId);
                dispose?.();
            };
        }
        const viewport = window.visualViewport;
        // iOS can pan the visual viewport and resize the room in separate frames.
        // Position within their intersection so keyboard space is never deducted twice.
        const fit = () => {
            const rect = layer.getBoundingClientRect();
            const top = viewport?.offsetTop ?? 0;
            const bottom = top + (viewport?.height ?? window.innerHeight);
            const above = Math.max(0, top - rect.top);
            const below = Math.max(0, rect.bottom - bottom);
            layer.style.paddingTop = `max(env(safe-area-inset-top, 0px), ${above + 8}px)`;
            layer.style.paddingBottom = `${below + 8}px`;
            // Short user edits otherwise leave the unused space split above and below.
            if (editingUserMessage) {
                const keyboardOpen = viewport && Math.abs(viewport.scale - 1) < 0.05
                    && Math.max(window.innerHeight, document.documentElement.clientHeight) - viewport.height > 80;
                card.style.alignSelf = keyboardOpen ? "flex-end" : "";
            }
        };
        card.style.display = "grid";
        card.style.gridTemplateColumns = "minmax(0, 1fr)";
        // Keep a usable editing row even during a transiently small iOS viewport.
        card.style.gridTemplateRows = editingUserMessage ? "auto minmax(88px, 180px) auto" : "auto minmax(0, 1fr) auto";
        if (editingUserMessage) card.style.overflowY = "auto";
        card.style.height = editingMessageId ? "auto" : "min(100%, 78vh)";
        card.style.maxHeight = "min(100%, 78vh)";
        card.style.minHeight = "0";
        field.style.minHeight = "0";
        field.style.height = editingMessageId && !editingUserMessage ? "180px" : "100%";
        field.style.maxHeight = "100%";
        field.style.overflowY = "auto";
        fit();
        field.focus({ preventScroll: true });
        restoreReplyEditorSelection(field, editorId, replyEditorSelection.current);
        let frame = 0;
        let settled = 0;
        const scheduleFit = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(fit);
            // The phone shell can finish translating after the final viewport
            // event without changing the overlay's border-box size.
            if (editingUserMessage) {
                window.clearTimeout(settled);
                settled = window.setTimeout(fit, 400);
            }
        };
        scheduleFit();
        const observer = new ResizeObserver(scheduleFit);
        observer.observe(layer, { box: "border-box" });
        viewport?.addEventListener("resize", scheduleFit);
        viewport?.addEventListener("scroll", scheduleFit);
        window.addEventListener("resize", scheduleFit);
        window.addEventListener("scroll", scheduleFit);
        return () => {
            replyEditorSelection.current = captureReplyEditorSelection(field, editorId);
            observer.disconnect();
            window.clearTimeout(settled);
            cancelAnimationFrame(frame);
            viewport?.removeEventListener("resize", scheduleFit);
            viewport?.removeEventListener("scroll", scheduleFit);
            window.removeEventListener("resize", scheduleFit);
            window.removeEventListener("scroll", scheduleFit);
        };
    }, [editorId, editingMessageId, editingUserMessage, replyEditorOpen, replyEditorHost]);
    const [editingResponseContent, setEditingResponseContent] = useState("");
    const [savingEditedResponse, setSavingEditedResponse] = useState(false);
    const savingEditedResponseRef = useRef(false);
    const [expandedVoiceCallIds, setExpandedVoiceCallIds] = useState<Set<string>>(new Set());
    const [searchCallPreview, setSearchCallPreview] = useState<{ callStartId: string; messageId: string } | null>(null);
    const [expandedBlacklistEventIds, setExpandedBlacklistEventIds] = useState<Set<string>>(new Set());
    const [hasMore, setHasMore] = useState(false);
    const INITIAL_LOAD = CHAT_INITIAL_VISIBLE_MESSAGE_COUNT;
    const LOAD_MORE_COUNT = CHAT_LOAD_MORE_MESSAGE_COUNT;


    const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
    const startPosRef = useRef<{ x: number, y: number } | null>(null);
    const longPressTriggeredRef = useRef(false);

    const scrollRef = useRef<HTMLDivElement>(null);
    // Skins can change the list gap. Measure it once per style change, not per bubble.
    useLayoutEffect(() => {
        const list = scrollRef.current;
        if (!list || (!defaultChatSpacing && !kakaoQuoteSkin) || (session.isGroup && !kakaoQuoteSkin) || offlineMode) return;
        const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
        list.style.setProperty("--assistant-turn-gap", Math.max(0, (kakaoQuoteSkin ? 16 : 24) - gap) + "px");
        return () => { list.style.removeProperty("--assistant-turn-gap"); };
    }, [session.id, session.isGroup, offlineMode, kakao, kakaoQuoteSkin, defaultChatSpacing, effectiveChatCSS]);
    const mountedRef = useRef(true);
    const isGeneratingRef = useRef(false);
    const visibleMessagesRef = useRef<ChatMessage[]>([]);
    const hasMoreRef = useRef(false);
    const offlineGenerationInputRef = useRef("");
    useEffect(() => () => { mountedRef.current = false; }, []);
    useEffect(() => { visibleMessagesRef.current = messages; }, [messages]);
    useEffect(() => { hasMoreRef.current = hasMore; }, [hasMore]);

    const selectStoredMessageWindow = useCallback((allMsgs: ChatMessage[]) => {
        if (allMsgs.length <= INITIAL_LOAD) {
            return { nextMessages: allMsgs, nextHasMore: false };
        }

        const visibleStoredMessages = visibleMessagesRef.current.filter(msg => !isTransientMessage(msg));
        const currentVisibleCount = Math.max(visibleStoredMessages.length, INITIAL_LOAD);

        if (!hasMoreRef.current && visibleStoredMessages.length >= allMsgs.length) {
            return { nextMessages: allMsgs, nextHasMore: false };
        }

        const firstVisibleId = visibleStoredMessages[0]?.id;
        const firstVisibleIndex = firstVisibleId
            ? allMsgs.findIndex(msg => msg.id === firstVisibleId)
            : -1;
        const startIndex = callSafeWindowStart(allMsgs,firstVisibleIndex >= 0
            ? firstVisibleIndex
            : Math.max(0, allMsgs.length - currentVisibleCount));

        return {
            nextMessages: allMsgs.slice(startIndex),
            nextHasMore: startIndex > 0,
        };
    }, []);

    const applyStoredMessageWindow = useCallback((allMsgs: ChatMessage[]) => {
        const { nextMessages, nextHasMore } = selectStoredMessageWindow(allMsgs);
        visibleMessagesRef.current = nextMessages;
        hasMoreRef.current = nextHasMore;
        setHasMore(nextHasMore);
        setMessages(nextMessages);
    }, [selectStoredMessageWindow]);

    const syncMessagesFromStorage = useCallback(() => {
        applyStoredMessageWindow(loadChatMessages(session.id));
    }, [applyStoredMessageWindow, session.id]);

    useEffect(() => {
        syncShoppingDeliveries();
        const timer = window.setInterval(syncShoppingDeliveries, 30_000);
        return () => window.clearInterval(timer);
    }, [session.id]);

    const closeContextMenu = () => {
        setActiveMessageId(null);
        setActiveOfflineTarget(null);
        setContextMenuAnchor(null);
    };

    const openMessageContextMenu = (msgId: string, anchor: ContextMenuAnchor) => {
        setActiveOfflineTarget(null);
        setContextMenuAnchor(anchor);
        setActiveMessageId(msgId);
    };

    const openOfflineContextMenu = (target: OfflineActionTarget, anchor: ContextMenuAnchor) => {
        setActiveMessageId(null);
        setContextMenuAnchor(anchor);
        setActiveOfflineTarget(target);
    };

    const getContextMenuInitialStyle = () => ({ left: 0, top: 0 });
    const positionFloatingContextMenu = (el: HTMLDivElement | null) => placeChatContextMenu(el, contextMenuAnchor, wrapperRef.current);

    // --- Music action queue: send music operations as system messages ---
    useEffect(() => {
        const flushCallback = (text: string) => {
            const sysMsg = pushChatMessage({ sessionId: session.id, role: "system", content: text });
            setMessages(prev => [...prev, sysMsg]);
        };
        setChatActive(true, flushCallback);
        return () => { setChatActive(false); };
    }, [session.id]);

    // --- Follow-up: listen for background service events ---
    useEffect(() => {
        const onStarted = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (detail?.sessionId === session.id) {
                console.log("[ChatRoom] followup-started received, setting isGenerating=true");
                setIsGenerating(true);
            }
        };
        const onMessageSaved = (e: Event) => {
            const detail = (e as CustomEvent<{ sessionId?: string; message?: ChatMessage }>).detail;
            if (detail?.sessionId !== session.id || !detail.message) return;
            setMessages(prev => (
                prev.some(item => item.id === detail.message!.id)
                    ? prev
                    : [...prev, detail.message!]
            ));
        };
        const onFired = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (detail?.sessionId === session.id) {
                console.log("[ChatRoom] followup-fired received, reloading messages, setting isGenerating=false");
                // Reload messages from storage (the service already saved them)
                syncMessagesFromStorage();
                setIsGenerating(false);
            }
        };
        window.addEventListener("followup-started", onStarted);
        window.addEventListener("followup-message-saved", onMessageSaved);
        window.addEventListener("followup-fired", onFired);
        // 生成中途才进入聊天室会错过 followup-started 事件，
        // 挂载时主动查一次后台生成状态，把「正在输入」补回来
        if (isBackgroundReplyGenerating(session.id)) {
            setIsGenerating(true);
        }
        return () => {
            window.removeEventListener("followup-started", onStarted);
            window.removeEventListener("followup-message-saved", onMessageSaved);
            window.removeEventListener("followup-fired", onFired);
        };
    }, [session.id, syncMessagesFromStorage]);

    useLayoutEffect(() => {
        setLiveCSS(session.customCSS ?? "");
    }, [session.id, session.customCSS]);

    // Listen for live CSS updates from 小卷
    useEffect(() => {
        const onCSSUpdate = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (detail?.sessionId === session.id) {
                setLiveCSS(detail.css || "");
            }
        };
        window.addEventListener("chat-session-css-updated", onCSSUpdate);
        return () => window.removeEventListener("chat-session-css-updated", onCSSUpdate);
    }, [session.id]);

    // Listen for messages inserted by other apps, such as share-to-chat cards.
    useEffect(() => {
        const onExternalMessageUpdate = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (detail?.sessionId === session.id) {
                syncMessagesFromStorage();
            }
        };
        const unsubscribe = subscribeChatMessageRefresh(session.id, syncMessagesFromStorage);
        window.addEventListener("chat-messages-updated", onExternalMessageUpdate);
        return () => { unsubscribe(); window.removeEventListener("chat-messages-updated", onExternalMessageUpdate); };
    }, [session.id, syncMessagesFromStorage]);

    // --- Background generation: reload messages when a bg API call completes ---
    useEffect(() => {
        const handler = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (detail?.sessionId === session.id) {
                syncMessagesFromStorage();
                isGeneratingRef.current = false;
                setIsGenerating(false);
                clearGenerationLock(session.id);
            }
        };
        window.addEventListener(CHAT_BG_COMPLETE, handler);
        return () => window.removeEventListener(CHAT_BG_COMPLETE, handler);
    }, [session.id, syncMessagesFromStorage]);


    // Group chat: map of characterId → Character for quick lookup
    const groupCharMap = useMemo(() => {
        if (!session.isGroup) return new Map<string, Character>();
        const chars = loadCharacters();
        const map = new Map<string, Character>();
        for (const id of session.participantIds || []) {
            const c = chars.find(ch => ch.id === id);
            if (c) map.set(id, c);
        }
        return map;
    }, [session.isGroup, session.participantIds]);

    // Flat array of group characters for components that need it
    const groupCharacters = useMemo(() => [...groupCharMap.values()], [groupCharMap]);
    const groupCharacterNames = useMemo(() => groupCharacters.map(item => item.name).filter(Boolean).join("、"), [groupCharacters]);

    const resolveGroupQuoteMetadata = useCallback((quotePreview?: string, prior?: ChatMessage[]): Partial<NonNullable<ChatMessage["mediaData"]>> => {
        const rawPreview = String(quotePreview || "").trim();
        if (!rawPreview) return {};
        const normalize = (value: string) => value.replace(/^\[语音(?:条)?[：:]\s*([^\]]*)\]$/, "$1").replace(/^\[语音\]\s*/, "").replace(/\s+/g, " ").trim();
        const variants = (value: string): string[] => {
            const raw = normalize(value);
            if (!raw) return [];
            const bilingual = splitBilingualText(value);
            return [...new Set([raw, normalize(bilingual?.original || ""), normalize(bilingual?.translated || "")].filter(Boolean))];
        };
        const previewVariants = variants(rawPreview);
        if (previewVariants.length === 0) return {};
        const history = prior ?? loadChatMessages(session.id);
        let fuzzy: ChatMessage | undefined;
        for (let index = history.length - 1; index >= 0; index -= 1) {
            const candidate = history[index];
            if (candidate.role === "system" || candidate.role === "tool" || !canQuoteChatMessage(candidate)) continue;
            const candidateVariants = variants(candidate.mediaType === "audio" ? chatQuotePreview(candidate) : candidate.content || candidate.mediaData?.label || "");
            if (candidate.mediaType === "sticker" && candidate.mediaData?.label) {
                const label = candidate.mediaData.label.trim();
                if (label) candidateVariants.push(label, chatQuotePreview(candidate), `[表情包:${label}]`, `[表情包：${label}]`);
            }
            if (candidate.mediaType && candidate.mediaType !== "quote") {
                const summary = chatQuotePreview(candidate);
                if (!/^\[[^\]]+\]$/.test(summary)) candidateVariants.push(...variants(summary));
            }
            if (candidateVariants.length === 0) continue;
            const exact = previewVariants.some(preview => candidateVariants.includes(preview));
            if (exact) {
                fuzzy = candidate;
                break;
            }
            if (!fuzzy) {
                const partial = previewVariants.some(preview => preview.length >= 4 && candidateVariants.some(candidateText => candidateText.includes(preview) || preview.includes(candidateText)));
                if (partial) fuzzy = candidate;
            }
        }
        if (!fuzzy) return {};
        const mediaPreview = (fuzzy.mediaType && fuzzy.mediaType !== "quote") ? {quotePreview: chatQuotePreview(fuzzy)} : {};
        if (!session.isGroup) return (fuzzy.mediaType && fuzzy.mediaType !== "quote") ? {quoteMessageId:fuzzy.id,quoteRole:fuzzy.role,...mediaPreview} : {};
        if (fuzzy.role === "user") {
            return {
                ...mediaPreview,
                quoteMessageId: fuzzy.id,
                quoteRole: "user",
                quoteSenderName: groupMemberName(session, GROUP_SELF_KEY, null, userIdentity?.name || "我"),
            };
        }
        const senderId = fuzzy.senderCharacterId || "";
        const senderChar = senderId ? groupCharMap.get(senderId) : undefined;
        return {
            ...mediaPreview,
            quoteMessageId: fuzzy.id,
            quoteRole: fuzzy.role,
            ...(senderId ? { quoteSenderCharacterId: senderId } : {}),
            quoteSenderName: groupMemberName(session, senderId, senderChar || null, fuzzy.senderName || "群成员"),
        };
    }, [groupCharMap, session, userIdentity?.name]);

    const activeRegexes = useMemo<RegexConfig[]>(() => {
        const bindings = loadBindingConfig();
        const activeSlot = resolveBinding(bindings, session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat");
        const allRegexes = loadRegexes();
        return (activeSlot.regexIds || [])
            .map(id => allRegexes.find(regex => regex.id === id))
            .filter((regex): regex is RegexConfig => Boolean(regex));
    }, [regexRevision, session.contactId, session.isGroup]);

    // 流式预览的标签净化配置：与引擎同源（当前会话绑定的预设）。预设开启标签式思维链时，
    // 生成过程中的预览也要按同一套标签剥掉思考过程/摘要，否则最终消息里被引擎剥掉的内容
    // 会先在预览气泡里闪现（cleanStreamText 自身不猜配置型标签名，由这里统一传入）。
    const streamPreviewTagConfig = useMemo(() => {
        const bindings = loadBindingConfig();
        const slot = resolveBinding(bindings, session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat");
        const preset = loadPresets().find(item => item.id === slot.presetId) || null;
        const withThoughtCompat = (tag: string): string[] => (tag === "thinking" ? ["thinking", "thought", "think"] : [tag]);
        return {
            online: preset?.online_thinking_enabled === true
                ? withThoughtCompat(preset.online_thinking_tag?.trim() || "thinking")
                : [],
            offlineThinking: preset?.offline_thinking_enabled === true
                ? withThoughtCompat(preset.thinking_tag?.trim() || "thinking")
                : [],
            summaryTag: preset?.story_summary_tag?.trim() || "summary",
            // 预设「剔除文本」：引擎最终会删，预览阶段同步删，避免闪现（字面量删除，成本极低）
            stripTexts: (preset?.strip_texts || []).filter(Boolean),
        };
    }, [regexRevision, session.contactId, session.isGroup]);

    const displayRegexMacroEngine = useMemo(() => {
        const charName = session.isGroup
            ? (session.groupName || groupCharacterNames || "群聊")
            : (character?.name || "对方");
        const engine = new MacroEngine(charName, userIdentity?.name || "你");
        engine.group = groupCharacterNames || (session.isGroup ? (session.groupName || "群聊") : "");
        return engine;
    }, [character?.name, groupCharacterNames, session.groupName, session.isGroup, userIdentity?.name]);

    const getRegexActiveTags = useCallback((isOffline: boolean) => (
        session.isGroup
            ? ["group_chat", isOffline ? "offline" : "text"]
            : ["chat", isOffline ? "offline" : "text"]
    ), [session.isGroup]);

    const renderDisplayText = useCallback((
        text: string,
        placement: 1 | 2 | 5 | 6,
        isOffline = false,
    ) => {
        if (!text || activeRegexes.length === 0) return text;
        return applyDisplayRegex(text, activeRegexes, placement, {
            macroEngine: displayRegexMacroEngine,
            activeTags: getRegexActiveTags(isOffline),
        });
    }, [activeRegexes, displayRegexMacroEngine, getRegexActiveTags]);

    const getMessageDisplayContent = useCallback((message: RenderChatMessage): string => (
        message.displayProjected
            ? message.content
            : renderDisplayText(message.content, message.role === "user" ? 1 : 2, false)
    ), [renderDisplayText]);

    const applyEditTextRegex = useCallback((
        text: string,
        placement: 1 | 2 | 5 | 6,
        isOffline = false,
    ) => {
        if (!text || activeRegexes.length === 0) return text;
        return applyEditRegex(text, activeRegexes, placement, {
            macroEngine: displayRegexMacroEngine,
            activeTags: getRegexActiveTags(isOffline),
        });
    }, [activeRegexes, displayRegexMacroEngine, getRegexActiveTags]);

    // 「丢弃角色输出的无效表情包」开关：滤除名称不在角色表情包/内置表情中的 sticker part
    const stripInvalidStickerParts = useCallback((parts: ParsedMessagePart[], senderCharacterId?: string, existing?: ChatMessage[]): ParsedMessagePart[] => {
        if (session.discardInvalidStickers !== true) return parts;
        const characterIds = senderCharacterId
            ? [senderCharacterId]
            : (session.isGroup ? (session.participantIds ?? []) : [session.contactId]);
        const stored = new Set(existing?.filter(row => row.senderCharacterId === senderCharacterId).map(replyStickerLabel));
        return parts.filter(part => part.mediaType !== "sticker"
            || stored.has(replyStickerLabel(part))
            || isKnownStickerLabel(part.mediaData?.label || "", characterIds));
    }, [session.discardInvalidStickers, session.isGroup, session.participantIds, session.contactId]);

    const normalizeDisplayParts = useCallback((parts: ReturnType<typeof parseAIResponse>["parts"]) => {
        const charN = character?.name || "对方";
        const userN = userIdentity?.name || "你";
        return parts.flatMap(part => {
            if (
                part.mediaType === "voice_call" ||
                part.mediaType === "video_call" ||
                part.mediaType === "accept_red_packet" ||
                part.mediaType === "decline_red_packet" ||
                part.mediaType === "accept_transfer" ||
                part.mediaType === "decline_transfer" ||
                part.mediaType === "accept_payment_request" ||
                part.mediaType === "decline_payment_request"
            ) {
                return [];
            }
            if (part.mediaType === "music") {
                const title = part.mediaData?.musicTitle || part.mediaData?.label;
                return title ? [{ content: `[音乐:${title}]` }] : [];
            }
            if (part.mediaType === "group_admin_notice") {
                const d = part.mediaData;
                if (!d?.adminAction || !d.adminActorName) return [];
                return [{
                    content: buildGroupAdminNoticeText(d.adminAction, d.adminActorName, d.adminTargetName || "", d.adminMuteMinutes),
                    mediaType: "group_admin_notice" as const,
                    mediaData: d,
                }];
            }
            if (part.mediaType === "poke") {
                const pokeSender = (part.mediaData?.pokeSender === "我" ? charN : part.mediaData?.pokeSender) || charN;
                const pokeTarget = part.mediaData?.pokeTarget || userN;
                return [{
                    content: `${pokeSender} 拍了拍 ${pokeTarget}`,
                    mediaType: "poke" as const,
                    mediaData: { pokeSender, pokeTarget },
                }];
            }
            return [part];
        }).filter(part => part.mediaType || part.content.trim());
    }, [character?.name, userIdentity?.name]);

    useEffect(() => {
        const refreshRegexes = () => setRegexRevision(value => value + 1);
        window.addEventListener("settings-regexes-updated", refreshRegexes);
        window.addEventListener("settings-bindings-updated", refreshRegexes);
        window.addEventListener("settings-presets-updated", refreshRegexes);
        return () => {
            window.removeEventListener("settings-regexes-updated", refreshRegexes);
            window.removeEventListener("settings-bindings-updated", refreshRegexes);
            window.removeEventListener("settings-presets-updated", refreshRegexes);
        };
    }, []);

    useEffect(() => {
        const refreshAvatars = () => {
            const latestCharacter = loadCharacters().find(item => item.id === session.contactId) || null;
            setCharacter(latestCharacter);
            setUserIdentity(resolveUserIdentity(session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat"));
        };
        const refreshChatProfile = () => setChatProfileRevision(value => value + 1);
        window.addEventListener(CHARACTERS_UPDATED_EVENT, refreshAvatars);
        window.addEventListener(USER_IDENTITIES_UPDATED_EVENT, refreshAvatars);
        window.addEventListener("settings-bindings-updated", refreshAvatars);
        window.addEventListener(CHAT_CHARACTER_PROFILES_UPDATED_EVENT, refreshChatProfile);
        window.addEventListener("moments-profile-updated", refreshChatProfile);
        return () => {
            window.removeEventListener(CHARACTERS_UPDATED_EVENT, refreshAvatars);
            window.removeEventListener(USER_IDENTITIES_UPDATED_EVENT, refreshAvatars);
            window.removeEventListener("settings-bindings-updated", refreshAvatars);
            window.removeEventListener(CHAT_CHARACTER_PROFILES_UPDATED_EVENT, refreshChatProfile);
            window.removeEventListener("moments-profile-updated", refreshChatProfile);
        };
    }, [session.contactId, session.isGroup]);

    const availableShoppingGifts = useMemo(
        () => loadDeliveredShoppingGifts(),
        [messages],
    );

    useEffect(() => {
        setUnreadKktBatches(new Set());
        setUserIdentity(resolveUserIdentity(session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat"));
        setTransientMessages([]);
        setOfflineMode(kvGet(CHAT_OFFLINE_MODE_PREFIX + session.id) === "1");
        setOfflineVisibleCount(OFFLINE_INITIAL_LOAD);
        offlineTextInputRef.current?.clear();
        setPendingOfflineUserText("");
        setIsOfflineGenerating(false);
        setActiveOfflineTarget(null);
        setContextMenuAnchor(null);
        setIsMultiSelectMode(false);
        setSelectedMessageIds(new Set());
        setShowConfirmMultiDelete(false);
        setEditingOfflineTarget(null);
        setEditingOfflineContent("");
        if (kvGet(CHAT_OFFLINE_MODE_PREFIX + session.id) === "1") ensureChatOfflineScene(session.id, session.contactId);
        setOfflineTurns(loadChatOfflineTurns(session.id));
        setOfflineSceneBusy(false);

        // Prewarm sticker cache for all relevant characters, then load messages
        const allMsgs = loadChatMessages(session.id);
        const initialStart=isReverseActive()?Math.max(0,allMsgs.length-50):callSafeWindowStart(allMsgs,Math.max(0,allMsgs.length-INITIAL_LOAD));
        const msgs=allMsgs.slice(initialStart);
        const nextHasMore=initialStart>0;
        hasMoreRef.current = nextHasMore;
        setHasMore(nextHasMore);
        const charIds = session.isGroup && session.participantIds
            ? session.participantIds
            : [session.contactId];
        let initialCancelled=false;
        Promise.all(charIds.map(id => prewarmStickerCache(id))).then(() => {
            if(initialCancelled)return;
            const fresh=loadChatMessages(session.id),freshStart=isReverseActive()?Math.max(0,fresh.length-50):callSafeWindowStart(fresh,Math.max(0,fresh.length-INITIAL_LOAD)),msgs=fresh.slice(freshStart);
            hasMoreRef.current=freshStart>0;setHasMore(freshStart>0);
            setStickerReady(true);
            needsInitialScrollRef.current = true;
            prevMsgCountRef.current = 0;
            visibleMessagesRef.current = msgs;
            seenKktMessageIdsRef.current = new Set(msgs.map(message => message.id));
            setMessages(msgs);
        });

        // If a background generation is still in progress, show loading indicator.
        // Old or expired locks are cleared so the room cannot stay frozen forever.
        if (hasActiveGenerationLock(session.id)) {
            isGeneratingRef.current = true;
            setIsGenerating(true);
        } else {
            isGeneratingRef.current = false;
            setIsGenerating(false);
        }

        // Auto-reply logic for newly added friends with a greeting
        const freshSession = loadChatSessions().find(s => s.id === session.id);
        const alreadyReplied = freshSession?.autoReplied;

        if (session.isGroup && !alreadyReplied && msgs.length === 1 && msgs[0].role === "system") {
            // Group chat initial greeting: single API call for all members
            const sessions2 = loadChatSessions();
            const sessIdx2 = sessions2.findIndex(s => s.id === session.id);
            if (sessIdx2 !== -1) {
                sessions2[sessIdx2].autoReplied = true;
                saveChatSessions(sessions2);
            }

            void runManagedGeneration({ history: msgs });
        } else if (!session.isGroup && !alreadyReplied &&
            msgs.length === 2 &&
            msgs[0].role === "system" && msgs[0].content.includes("已添加了") &&
            msgs[1].role === "user") {

            const sessions = loadChatSessions();
            const sessIdx = sessions.findIndex(s => s.id === session.id);
            if (sessIdx !== -1) {
                sessions[sessIdx].autoReplied = true;
                saveChatSessions(sessions);
            }

            void runManagedGeneration({ history: msgs, onDecline: triggerReply });
        }

        // Friend request accepted: trigger AI reply (localStorage flag set by handleAcceptFriendRequest)
        const pendingKey = PENDING_REPLY_PREFIX + session.id;
        if (kvGet(pendingKey)) {
            kvRemove(pendingKey);
            void runManagedGeneration({ history: msgs, onDecline: triggerReply });
        }
        return ()=>{initialCancelled=true;};
    }, [session.id]);

    // The small “1” is session display state. A side's unanswered groups stay
    // marked until a real message from the other side arrives (not on summon).
    useEffect(() => {
        if (session.isGroup || !kakao) {
            seenKktMessageIdsRef.current = null;
            setUnreadKktBatches(previous => previous.size ? new Set<string>() : previous);
            return;
        }
        const seen = seenKktMessageIdsRef.current;
        if (!seen) {
            seenKktMessageIdsRef.current = new Set(messages.map(message => message.id));
            return;
        }
        const lastKnownIndex = messages.reduce((index, message, current) => seen.has(message.id) ? current : index, -1);
        const fresh = messages.filter((message, index) => index > lastKnownIndex && !seen.has(message.id));
        messages.forEach(message => seen.add(message.id));
        if (!fresh.length) return;
        const { byId } = buildKktDisplayGroups(messages.filter(message =>
            !isHiddenChatFlowMessage(message) && !isCallSysMsg(message)), false);
        setUnreadKktBatches(previous => {
            const next = new Set(previous);
            for (const message of fresh) {
                const group = byId.get(message.id);
                if (!group) continue;
                const otherRole = message.role === "user" ? "assistant:" : "user:";
                for (const key of next) if (key.startsWith(otherRole)) next.delete(key);
                next.add(group.key);
            }
            return next;
        });
    }, [messages, session.isGroup, kakao]);

    useEffect(() => () => {
        seenKktMessageIdsRef.current = null;
    }, [session.id]);

    const needsInitialScrollRef = useRef(true);
    const prevMsgCountRef = useRef(0);
    const loadingMoreRef = useRef(false);
    const loadMoreScrollRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
    const offlineLoadMoreRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
    const loadMoreAnchorRef = useRef<ScrollAnchorSnapshot | null>(null);
    const stopImageTracking = useRef<(() => void) | null>(null);
    const initialScrollVersionRef = useRef(0);
    const pendingSearchJumpRef = useRef<PendingMessageJump | null>(null);
    const searchBrowsingSessionRef = useRef<string | null>(null);
    const searchNavigationStartedAtRef = useRef(0);
    const scrollToLatestAfterSearchRef = useRef(false);
    const isNearBottomRef = useRef(true);

    const stopLoadMoreAnchorTracking = useCallback(() => {
        stopImageTracking.current?.();
        stopImageTracking.current = null;
        loadMoreAnchorRef.current = null;
    }, []);

    useEffect(() => stopLoadMoreAnchorTracking, [stopLoadMoreAnchorTracking]);

    const releaseSearchHistory = useCallback(() => {
        if (searchBrowsingSessionRef.current !== session.id || isReverseActive()) return;
        searchBrowsingSessionRef.current = null;
        pendingSearchJumpRef.current = null;
        setSearchCallPreview(null);
        stopLoadMoreAnchorTracking();
        loadMoreScrollRestoreRef.current = null;
        loadingMoreRef.current = false;
        initialScrollVersionRef.current += 1;
        needsInitialScrollRef.current = true;
        scrollToLatestAfterSearchRef.current = true;
        prevMsgCountRef.current = 0;
        isNearBottomRef.current = true;

        const allMsgs = loadChatMessages(session.id);
        const startIndex = callSafeWindowStart(allMsgs, Math.max(0, allMsgs.length - INITIAL_LOAD));
        const latestMessages = allMsgs.slice(startIndex);
        const nextHasMore = startIndex > 0;
        visibleMessagesRef.current = latestMessages;
        hasMoreRef.current = nextHasMore;
        setHasMore(nextHasMore);
        setMessages(latestMessages);
    }, [INITIAL_LOAD, session.id, stopLoadMoreAnchorTracking]);

    // Rooms stay mounted behind the list. Release only a search's temporary history,
    // without unmounting the room, clearing its draft, or interrupting a reply.
    useLayoutEffect(() => {
        if (!isActive) releaseSearchHistory();
    }, [isActive, releaseSearchHistory]);

    const captureScrollAnchor = useCallback((): ScrollAnchorSnapshot | null => {
        const el = scrollRef.current;
        if (!el) return null;
        const containerRect = el.getBoundingClientRect();
        const candidates = Array.from(el.querySelectorAll<HTMLElement>('[id^="message-"]'));
        for (const candidate of candidates) {
            const rect = candidate.getBoundingClientRect();
            if (rect.bottom <= containerRect.top) continue;
            if (rect.top >= containerRect.bottom) continue;
            return {
                messageId: candidate.id.replace(/^message-/, ""),
                offsetDelta: candidate.offsetTop - el.scrollTop,
            };
        }
        return null;
    }, []);

    const restoreScrollAnchor = useCallback((anchor: ScrollAnchorSnapshot | null): boolean => {
        const el = scrollRef.current;
        if (!el || !anchor) return false;
        const target = document.getElementById(`message-${anchor.messageId}`);
        if (!target) return false;
        el.scrollTop = target.offsetTop - anchor.offsetDelta;
        return true;
    }, []);

    const watchLoadMoreAnchorImages = useCallback((anchor: ScrollAnchorSnapshot | null) => {
        const el = scrollRef.current;
        if (!el || !anchor) {
            stopLoadMoreAnchorTracking();
            return;
        }
        const target = document.getElementById(`message-${anchor.messageId}`);
        if (!target) {
            stopLoadMoreAnchorTracking();
            return;
        }

        stopImageTracking.current?.();
        stopImageTracking.current = trackAnchorImages(el, target, () => {
            if (loadMoreAnchorRef.current === anchor) restoreScrollAnchor(anchor);
        }, stopLoadMoreAnchorTracking);
    }, [restoreScrollAnchor, stopLoadMoreAnchorTracking]);

    const loadMore = useCallback(() => {
        if (isReverseActive() || !hasMore || loadingMoreRef.current) return;
        stopLoadMoreAnchorTracking();
        loadingMoreRef.current = true;
        initialScrollVersionRef.current += 1;
        const el = scrollRef.current;
        if (el) {
            loadMoreAnchorRef.current = captureScrollAnchor();
            loadMoreScrollRestoreRef.current = {
                scrollHeight: el.scrollHeight,
                scrollTop: el.scrollTop,
            };
        }
        const allMsgs = loadChatMessages(session.id);
        const currentCount = messages.length;
        const nextCount = Math.min(currentCount + LOAD_MORE_COUNT, allMsgs.length);
        if (nextCount <= currentCount) {
            hasMoreRef.current = false;
            setHasMore(false);
            stopLoadMoreAnchorTracking();
            loadMoreScrollRestoreRef.current = null;
            loadingMoreRef.current = false;
            return;
        }
        const nextMessages = allMsgs.slice(-nextCount);
        const nextHasMore = nextCount < allMsgs.length;
        visibleMessagesRef.current = nextMessages;
        hasMoreRef.current = nextHasMore;
        setHasMore(nextHasMore);
        setMessages(nextMessages);
    }, [captureScrollAnchor, hasMore, messages.length, session.id, stopLoadMoreAnchorTracking]);
    // useLayoutEffect: runs synchronously after DOM mutation, before browser paint
    // Prevents flash of wrong scroll position, works reliably under transform: scale()
    const displayMessages = useMemo(() => {
        return [...messages, ...transientMessages]
            .map((msg, index) => ({ msg, index }))
            .sort((a, b) => {
                const orderDiff = compareChatMessages(a.msg, b.msg);
                return orderDiff !== 0 ? orderDiff : a.index - b.index;
            })
            .map(item => item.msg);
    }, [messages, transientMessages]);

    useLayoutEffect(() => {
        const el = scrollRef.current;
        const restoringLatestAfterSearch = scrollToLatestAfterSearchRef.current;
        if (restoringLatestAfterSearch) {
            if (!isActive || !el) return;
            scrollToLatestAfterSearchRef.current = false;
            el.scrollTop = el.scrollHeight;
        }
        const anchor = loadMoreAnchorRef.current;
        const loadMoreRestore = loadMoreScrollRestoreRef.current;
        if (loadMoreRestore) {
            if (el && !restoreScrollAnchor(anchor)) {
                el.scrollTop = loadMoreRestore.scrollTop + (el.scrollHeight - loadMoreRestore.scrollHeight);
            }
            loadMoreScrollRestoreRef.current = null;
            loadingMoreRef.current = false;
            prevMsgCountRef.current = displayMessages.length;
            watchLoadMoreAnchorImages(anchor);
            return;
        }

        // The search effect resolves folded call members after their group can render.
        if (pendingSearchJumpRef.current) {
            prevMsgCountRef.current = displayMessages.length;
            return;
        }

        if (needsInitialScrollRef.current && displayMessages.length > 0 && el) {
            needsInitialScrollRef.current = false;
            prevMsgCountRef.current = displayMessages.length;
            initialScrollVersionRef.current += 1;
            el.scrollTop = el.scrollHeight;
        } else if (displayMessages.length > prevMsgCountRef.current && el) {
            el.scrollTop = el.scrollHeight;
        }
        prevMsgCountRef.current = displayMessages.length;
    }, [displayMessages, isActive, restoreScrollAnchor, watchLoadMoreAnchorImages]);

    // Online and offline content share a scroller, not a reading position.
    const onlineReturnRef = useRef<{ sessionId: string; top: number | null } | null>(null);
    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        if (offlineMode) {
            // A room reopened in offline mode has no previous online position.
            if (onlineReturnRef.current?.sessionId !== session.id) {
                onlineReturnRef.current = { sessionId: session.id, top: null };
            }
            el.scrollTop = el.scrollHeight;
            return;
        }
        const saved = onlineReturnRef.current;
        onlineReturnRef.current = null;
        if (saved?.sessionId === session.id && !pendingSearchJumpRef.current) {
            el.scrollTop = saved.top ?? el.scrollHeight;
        }
    }, [session.id, offlineMode, offlineTurns.length, isOfflineGenerating, pendingOfflineUserText]);

    // Measure the composer after restoring the right list, not against the other mode's offset.
    useChatBottomReserve(
        wrapperRef,
        scrollRef,
        `${session.id}:${offlineMode}:${isMultiSelectMode}:${showEmojiPanel}:${showStickerPanel}:${showPlusMenu}:${theaterMode}:${!!quotingMessage}`,
        nativeOnlineKeyboard,
        kakaoQuoteSkin === "glass" ? effectiveChatCSS : undefined,
    );

    // Reopening a kept-alive room may leave the message count unchanged.
    // Align once after the composer has reserved its space, including on remount.
    const roomReady = isActive && stickerReady && displayMessages.length > 0;
    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (!roomReady || offlineMode || !el) return;
        const version = initialScrollVersionRef.current;
        const canAlign = () => scrollRef.current === el && initialScrollVersionRef.current === version &&
            !pendingSearchJumpRef.current && searchBrowsingSessionRef.current !== session.id &&
            !loadingMoreRef.current && !loadMoreScrollRestoreRef.current;
        if (!canAlign()) return;

        // Only follow layout changes during entry. A gesture hands control back immediately.
        let stopped = false;
        let frame = 0;
        const align = () => {
            if (stopped || !canAlign() || !el.clientHeight) return;
            el.scrollTop = el.scrollHeight;
            isNearBottomRef.current = true;
        };
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(align);
        };
        const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(align);
        sizes?.observe(el);
        for (const child of Array.from(el.children)) sizes?.observe(child);
        const added = new MutationObserver(records => {
            for (const record of records) record.addedNodes.forEach(node => {
                if (node instanceof Element) sizes?.observe(node);
            });
            schedule();
        });
        added.observe(el, {childList:true});
        const stop = () => {
            stopped = true;
            clearTimeout(timer);
            cancelAnimationFrame(frame);
            sizes?.disconnect();
            added.disconnect();
            el.removeEventListener("load", schedule, true);
            el.removeEventListener("touchstart", stop);
            el.removeEventListener("wheel", stop);
            el.removeEventListener("pointerdown", stop, true);
        };
        const timer = window.setTimeout(stop, 3000);
        el.addEventListener("load", schedule, true);
        el.addEventListener("touchstart", stop, {passive:true});
        el.addEventListener("wheel", stop, {passive:true});
        el.addEventListener("pointerdown", stop, true);
        align();
        schedule();
        return stop;
    }, [roomReady, session.id, offlineMode]);

    // 流式预览增量更新时跟随滚动到底：仅在用户本来就停在底部附近时跟随，
    // 用户上翻历史/查看旧消息时绝不拽回底部（否则长回复生成中根本无法阅读）。
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        let manualReturnAt = 0;
        let lastTouchY: number | null = null;
        let previousTop = el.scrollTop;
        const onWheel = (event: WheelEvent) => {
            if (event.deltaY > 0) manualReturnAt = performance.now();
        };
        const onTouchStart = (event: TouchEvent) => {
            lastTouchY = event.touches[0]?.clientY ?? null;
        };
        const onTouchMove = (event: TouchEvent) => {
            const y = event.touches[0]?.clientY;
            if (y === undefined) return;
            if (lastTouchY !== null && y < lastTouchY) manualReturnAt = performance.now();
            lastTouchY = y;
        };
        const onScroll = () => {
            const top = el.scrollTop;
            const movingDown = top > previousTop + 0.5;
            previousTop = top;
            const remaining = el.scrollHeight - top - el.clientHeight;
            isNearBottomRef.current = remaining < 120;
            if (isActive && !offlineMode && movingDown && remaining <= 2 && manualReturnAt > searchNavigationStartedAtRef.current &&
                performance.now() - manualReturnAt < 2000 && !pendingSearchJumpRef.current &&
                !loadingMoreRef.current && !scrollToLatestAfterSearchRef.current) {
                releaseSearchHistory();
            }
        };
        el.addEventListener("wheel", onWheel, { passive: true });
        el.addEventListener("touchstart", onTouchStart, { passive: true });
        el.addEventListener("touchmove", onTouchMove, { passive: true });
        el.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            el.removeEventListener("wheel", onWheel);
            el.removeEventListener("touchstart", onTouchStart);
            el.removeEventListener("touchmove", onTouchMove);
            el.removeEventListener("scroll", onScroll);
        };
    }, [isActive, offlineMode, releaseSearchHistory]);

    // 只在接近底部时才跟随，且用 rAF 合并到下一帧，避免每帧 setState 后 layout 抖动
    const streamFollowRef = useRef(0);
    const followStreamScroll = useCallback(() => {
        if (streamFollowRef.current) return;
        streamFollowRef.current = window.requestAnimationFrame(() => {
            streamFollowRef.current = 0;
            if (!isNearBottomRef.current) return;
            const el = scrollRef.current;
            if (el) el.scrollTop = el.scrollHeight;
        });
    }, []);
    useLayoutEffect(() => {
        if (!streamPreview && !offlineStreamPreview) return;
        followStreamScroll();
    }, [streamPreview, offlineStreamPreview, offlineMode, followStreamScroll]);

    // 卸载时清理挂起的流式预览 rAF 帧，防止切会话后回调残留触发 setState
    useEffect(() => {
        return () => {
            if (streamParseFrameRef.current) cancelAnimationFrame(streamParseFrameRef.current);
            if (offlineStreamFrameRef.current) cancelAnimationFrame(offlineStreamFrameRef.current);
            if (streamFollowRef.current) cancelAnimationFrame(streamFollowRef.current);
            streamParseFrameRef.current = 0;
            offlineStreamFrameRef.current = 0;
            streamFollowRef.current = 0;
        };
    }, []);

    // Sync current session+messages to debug store for DebugPromptPanel
    useEffect(() => {
        setDebugChatState({ session, messages });
        return () => { setDebugChatState(null); };
    }, [session, messages]);

    // Listen for AI-initiated call triggers from follow-up service
    useEffect(() => {
        const handler = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            if (detail?.sessionId === session.id && detail.__fromBar) {
                // Only handle call if this ChatRoom is currently visible
                if (!isChatRoomElementVisible(wrapperRef.current)) return;
                if (detail.type !== "voice" && detail.type !== "video") return;
                setCallInitiator("character");
                setCallInitiatorName(detail.characterName || "");
                setCallAcceptedOnIsland(true);
                if (detail.type === "voice") setShowVoiceCall(true);
                else if (detail.type === "video") setShowVideoCall(true);
            }
        };
        window.addEventListener("ai-call-trigger", handler);
        return () => window.removeEventListener("ai-call-trigger", handler);
    }, [session.id]);

    // Helper: handle AI accepting/declining user's red packet or transfer
    const buildAssistantActionEditMeta = (rawResponseText: string) => ({
        responseBatchId: createResponseBatchId(),
        rawResponseText,
    });

    const handleAIMediaAction = async (actionType: string, charN: string, userN: string) => {
        if (isChatWalletRetryBusy()) return;
        // Find the target message in current messages (most recent matching user message with pending status)
        const targetMediaType = actionType.includes("payment_request")
            ? "payment_request"
            : actionType.includes("red_packet") ? "red_packet" : "transfer";
        const targetMsg = [...loadChatMessages(session.id)].reverse().find(
            m => m.role === "user" && m.mediaType === targetMediaType && m.mediaData?.status === "pending"
        );
        if (!targetMsg) return;

        let newStatus: "opened" | "received" | "declined" | "paid";
        let sysText: string;
        let rawResponseText: string;
        if (actionType === "accept_red_packet") {
            newStatus = "opened";
            const amt = targetMsg.mediaData?.amount;
            const amtStr = amt != null ? `，金额:${chatCustomMoneyAmountLabel(targetMsg.mediaData) ?? `${amt}元`}` : "";
            sysText = `${charN}领取了${userN}的红包${amtStr}`;
            rawResponseText = `[${charN}领取了${userN}的红包]`;
        } else if (actionType === "decline_red_packet") {
            newStatus = "declined";
            sysText = `${charN}退回了${userN}的红包`;
            rawResponseText = `[${charN}退回了${userN}的红包]`;
        } else if (actionType === "accept_transfer") {
            newStatus = "received";
            sysText = `${charN}领取了${userN}的转账`;
            rawResponseText = `[${charN}领取了${userN}的转账]`;
        } else if (actionType === "accept_payment_request") {
            newStatus = "paid";
            sysText = `${charN}接受了${userN}的代付请求`;
            rawResponseText = `[${charN}接受了${userN}的代付]`;
            const settled = settleShoppingPaymentRequest({
                orderId: targetMsg.mediaData?.shoppingOrderId,
                requestId: targetMsg.mediaData?.paymentRequestId,
                accepted: true,
                payerCharacterId: session.contactId,
                payerCharacterName: charN,
            });
            if (!settled || settled.paymentStatus !== "paid_by_character") {
                showChatToast(`${charN}的钱包余额不足，代付未完成`);
                return;
            }
        } else if (actionType === "decline_payment_request") {
            newStatus = "declined";
            sysText = `${charN}拒绝了${userN}的代付请求`;
            rawResponseText = `[${charN}拒绝了${userN}的代付]`;
            settleShoppingPaymentRequest({
                orderId: targetMsg.mediaData?.shoppingOrderId,
                requestId: targetMsg.mediaData?.paymentRequestId,
                accepted: false,
                payerCharacterId: session.contactId,
                payerCharacterName: charN,
            });
        } else {
            newStatus = "declined";
            sysText = `${charN}拒收了${userN}的转账`;
            rawResponseText = `[${charN}拒收了${userN}的转账]`;
        }

        if (isChatCustomMoneyData(targetMsg.mediaData)) {
            const settled = await settleCustomMoneyCard(targetMsg,{ownerId:session.contactId},newStatus === "declined" ? "refund" : "claim",charN);
            if (!settled.message) { showChatToast(settled.error || "款项未处理"); return; }
            const updated = settled.message;
            const sysMsg = pushChatMessage({sessionId:session.id,role:"assistant",content:sysText,mediaType:actionType as ChatMessage["mediaType"],...buildAssistantActionEditMeta(rawResponseText)});
            setMessages(prev => [...prev.map(m => m.id === updated.id ? updated : m),sysMsg]);
            return;
        }

        const refundReason = actionType === "decline_red_packet" ? "红包退回" : actionType === "decline_transfer" ? "转账退回" : null;
        const updatedMediaData = {
            ...(refundReason ? refundOutgoingMoneyMessage(targetMsg, refundReason) : targetMsg.mediaData),
            status: newStatus,
            ...(targetMediaType === "payment_request" ? {
                paymentResolvedAt: new Date().toISOString(),
                paymentPayerId: session.contactId,
                paymentPayerName: charN,
            } : {}),
        };
        if ((actionType === "accept_red_packet" || actionType === "accept_transfer") && session.contactId) {
            recordWalletCredit({ ownerId: session.contactId, amount: getMoneyMediaAmount(targetMsg.mediaData),
                currency: walletCurrency(targetMsg.mediaData?.currency), title: `收到 ${userN}的${actionType === "accept_red_packet" ? "红包" : "转账"}`,
                category: actionType === "accept_red_packet" ? "红包" : "转账", relatedMessageId: targetMsg.id });
        }
        updateMessageMediaData(targetMsg.id, updatedMediaData);
        setMessages(prev => prev.map(m =>
            m.id === targetMsg.id ? { ...m, mediaData: updatedMediaData } : m
        ));
        // Insert action notification (correct role + mediaType for prompt formatting)
        const sysMsg = pushChatMessage({
            sessionId: session.id,
            role: "assistant",
            content: sysText,
            mediaType: actionType as ChatMessage["mediaType"],
            ...buildAssistantActionEditMeta(rawResponseText),
        });
        setMessages(prev => [...prev, sysMsg]);
    };

    // ── 群聊红包/转账动作处理 ──
    // 获取消息发送人显示名（user→用户名，assistant→角色名）
    const getMsgSender = (m: ChatMessage) =>
        m.role === "user" ? (userIdentity?.name || "你") : (m.senderName || "未知");

    // All group claims (human or AI) go through the same wallet-and-message ledger.
    const handleGroupRedPacketAction = async (action: "accept" | "decline", claimerName: string, ownerName?: string, actorId?: string) => {
        if (isChatWalletRetryBusy()) return;
        if (action !== "accept") return;
        const recipient = groupCharacters.find(c => c.id === actorId) || groupCharacters.find(c => c.name === claimerName);
        if (!recipient) return;
        const fresh = loadChatMessages(session.id);
        const target = [...fresh].reverse().find(m => m.mediaType === "red_packet" && (!ownerName || getMsgSender(m) === ownerName));
        if (!target) return;
        const custom=isChatCustomMoneyData(target.mediaData);
        // The model cannot act as a different member when awarding a custom packet.
        if(custom&&actorId!==recipient.id)return;
        const result = custom ? await settleGroupCustomMoneyCard(target,{ownerId:recipient.id},"claim",recipient.name)
            : claimGroupPacket(target, { id: recipient.id, characterId: recipient.id, name: recipient.name });
        if (!result.message) { if (custom&&result.error)showChatToast(result.error);else if (result.error === "红包已领完") showChatToast(`${recipient.name}没抢到，红包已领完`); return; }
        const updated = result.message;
        setMessages(prev => prev.map(m => m.id === updated.id ? updated : m));
        const owner = getMsgSender(target);
        const sys = pushChatMessage({ sessionId: session.id, role: "assistant", senderName: recipient.name, senderCharacterId: recipient.id,
            content: `${recipient.name}领取了${owner}的红包，金额:${chatCustomMoneyAmountLabel(target.mediaData,result.amount) ?? formatCurrencyAmount(result.amount!, walletCurrency(target.mediaData?.currency))}`,
            mediaType: "accept_red_packet", mediaData: { claimer: recipient.name, owner },
            ...buildAssistantActionEditMeta(`[${recipient.name}领取了${owner}的红包]`) });
        setMessages(prev => [...prev, sys]);
    };

    // 转账：按 ownerName 匹配发送人，且验证 claimerName === recipientName
    const handleGroupTransferAction = async (action: "accept" | "decline", claimerName: string, ownerName?: string, actorId?:string) => {
        if (isChatWalletRetryBusy()) return;
        const freshMessages = loadChatMessages(session.id);
        const targetMsg = [...freshMessages].reverse().find(m => {
            if (m.mediaType !== "transfer" || m.mediaData?.status !== "pending") return false;
            if (!ownerName) return true;
            const sender = m.mediaData?.senderName || getMsgSender(m);
            return sender === ownerName;
        });
        if (!targetMsg) return;
        if (targetMsg.role === "assistant" && isCanceledChatWalletCard(targetMsg.senderCharacterId, targetMsg.id, targetMsg.mediaData?.walletTransactionId)) return;
        // 验证：只有收款人才能接受/拒收
        const recipient = targetMsg.mediaData?.recipientName;
        if (!isChatCustomMoneyData(targetMsg.mediaData) && recipient && recipient !== claimerName) return; // 旧卡无钱包身份，只保留姓名验证
        const owner = ownerName || targetMsg.mediaData?.senderName || getMsgSender(targetMsg);
        const ownerDisplay = owner === (userIdentity?.name) ? "你" : owner;
        const newStatus = action === "accept" ? "received" as const : "declined" as const;
        let customUpdated:ChatMessage|undefined;
        if(isChatCustomMoneyData(targetMsg.mediaData)){
            const recipientCharacter=groupCharacters.find(c=>c.id===actorId&&c.id===targetMsg.mediaData?.recipientId);
            if(!recipientCharacter)return;
            const result=await settleGroupCustomMoneyCard(targetMsg,{ownerId:recipientCharacter.id},action==="accept"?"claim":"refund",recipientCharacter.name);
            if(!result.message){if(result.error)showChatToast(result.error);return;}
            customUpdated=result.message;
        } else if (action === "accept" && targetMsg.role === "user") {
            const recipientCharacter = groupCharacters.find(item => item.id === targetMsg.mediaData?.recipientId || item.name === claimerName);
            if (recipientCharacter) recordWalletCredit({ ownerId: recipientCharacter.id, amount: getMoneyMediaAmount(targetMsg.mediaData),
                currency: walletCurrency(targetMsg.mediaData?.currency), title: `收到 ${ownerDisplay}的转账`, category: "转账", relatedMessageId: targetMsg.id });
        }
        const refundData = !customUpdated && action === "decline" && targetMsg.role === "user"
            ? refundOutgoingMoneyMessage(targetMsg, "转账退回")
            : targetMsg.mediaData;
        const updatedData = customUpdated?.mediaData || { ...refundData, status: newStatus };
        if(!customUpdated)updateMessageMediaData(targetMsg.id, updatedData);
        setMessages(prev => prev.map(m => m.id === targetMsg.id ? { ...m, mediaData: updatedData } : m));
        const isAccept = action === "accept";
        const sysText = isAccept
            ? `${claimerName}领取了${ownerDisplay}的转账`
            : `${claimerName}退回了${ownerDisplay}的转账`;
        const sysMsg = pushChatMessage({
            sessionId: session.id,
            role: "assistant",
            content: sysText,
            mediaType: isAccept ? "accept_transfer" : "decline_transfer",
            mediaData: { claimer: claimerName, owner: ownerDisplay },
            senderName: claimerName,
            ...buildAssistantActionEditMeta(
                isAccept
                    ? `[${claimerName}领取了${ownerDisplay}的转账]`
                    : `[${claimerName}退回了${ownerDisplay}的转账]`
            ),
        });
        setMessages(prev => [...prev, sysMsg]);
    };

    const applyAIGroupAdminAction = (actorCharacterId: string, data: ChatMessage["mediaData"], retry?: ChatRetry) => {
        if (!session.isGroup || !data?.adminAction) return null;
        const action = data.adminAction as GroupAdminAction;
        const userN = userIdentity?.name || "用户";
        const actorKey = resolveGroupMemberKeyByName(session, data.adminActorName || "", userN);
        // 执行人必须是输出该标签的角色本人
        if (!actorKey || actorKey !== actorCharacterId) return null;
        const targetKey = resolveGroupMemberKeyByName(session, data.adminTargetName || "", userN, { includeOutsiders: action === "invite" });
        if (!targetKey) return null;
        if (!canGroupAdminAct(session, actorKey, action, targetKey)) return null;
        if (retry?.historical) return null;
        afterChatCommit(retry, () => applyGroupAdminAction(session, action, actorKey, targetKey, data.adminMuteMinutes));
        const actorDisplay = getGroupMemberDisplayName(actorKey, userN);
        const targetDisplay = getGroupMemberDisplayName(targetKey, userN);
        return {
            content: buildGroupAdminNoticeText(action, actorDisplay, targetDisplay, data.adminMuteMinutes),
            mediaData: {
                adminAction: action,
                adminActorName: actorDisplay,
                adminTargetName: targetDisplay,
                ...(action === "mute" ? { adminMuteMinutes: data.adminMuteMinutes || 10 } : {}),
            } as ChatMessage["mediaData"],
            senderName: actorDisplay,
        };
    };

    const saveRetryDrafts = async (retry: ChatRetry, drafts: AssistantMessageDraft[], guard?: GenerationRunGuard) => {
        if (!drafts.some(row => row.content.trim() || row.mediaType)) {
            throw new Error("没有可替换的正式回复");
        }
        const saved = await commitChatRetry(session.id, retry.snapshot, retry.first.id, drafts,
            () => !guard?.signal?.aborted && (guard?.isActive?.() ?? true), retry.last.id);
        retry.committed = true;
        syncMessagesFromStorage();
        for (const effect of retry.effects) {
            try { effect(); } catch (error) { console.warn("[Chat] 重回后的附加操作失败", error); }
        }
        return saved;
    };

    // Helper: process group chat AI response parts with media filtering
    const processGroupParts = async (
        results: { characterId: string; characterName: string; responseText: string; recoveredDraft?: string }[],
        msgsSetter: typeof setMessages,
        guard?: GenerationRunGuard,
        roundReasoning?: string,
        // 流式生成已让用户看着内容长出来了：落库改为立即放出，跳过 800ms 模拟打字节奏，
        // 否则预览流完一遍后消息又逐条「重播」一遍，观感像两次流式
        revealOptions?: { instantReveal?: boolean; recoveredDraft?: string; retry?: ChatRetry },
    ) => {
        if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
        throwIfGenerationStopped(guard);
        const responseRoundId = createResponseRoundId();
        const retry = revealOptions?.retry;
        const drafts: AssistantMessageDraft[] = [];
        const publish = async (draft: AssistantMessageDraft) => {
            if(isChatCustomMoneyData(draft.mediaData))draft.mediaData={...draft.mediaData,walletExpectedIdentity:userIdentity?.id??null};
            if (retry) { drafts.push(draft); return; }
            const message = await pushChatMessageWithCustomWallet(draft,()=>!guard?.signal?.aborted&&(guard?.isActive?.()??true));
            msgsSetter(prev => [...prev, message]);
            return message;
        };
        const editableResponseText = buildEditableGroupRoundText(results);
        // 群聊一轮回复只有一份思维链，挂到本轮第一条落库消息上
        let reasoningAttached = !roundReasoning;
        const takeRoundReasoning = (): string | undefined => {
            if (reasoningAttached) return undefined;
            reasoningAttached = true;
            return roundReasoning;
        };
        let pendingDraft = revealOptions?.recoveredDraft || results.find(part => part.recoveredDraft)?.recoveredDraft;
        const takeRoundDraft = () => {
            const draft = pendingDraft;
            pendingDraft = undefined;
            return draft;
        };
        const imageReplacementTasks: Promise<unknown>[] = [];
        let photoResolutionQueue: Promise<unknown> = Promise.resolve();
        const currentStateByCharacter = new Map<string, StateValue[]>();
        const getCurrentStateForCharacter = (characterId: string): StateValue[] => {
            const cached = currentStateByCharacter.get(characterId);
            if (cached) return cached;
            const latest = getLatestCharacterStateValues(characterId, { before: retry?.first });
            currentStateByCharacter.set(characterId, latest);
            return latest;
        };
        let isFirst = true;
        for (const r of results) {
            if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
            throwIfGenerationStopped(guard);
            if(r.characterId===FACE_SCENE_ID){if(session.faceToFaceEnabled&&session.faceToFaceActions){await publish({sessionId:session.id,role:"assistant",content:r.responseText,faceToFaceMode:true,faceToFaceKind:"action",responseBatchId:createResponseBatchId(),responseRoundId,editableResponseText,rawResponseText:r.responseText});}continue;}
            // 被踢出或禁言中的角色本轮不再发声
            if (!(session.participantIds || []).includes(r.characterId)) continue;
            if (isGroupMuted(session, r.characterId)) continue;
            const responseBatchId = createResponseBatchId();
            const groupContent = applyGroupSelfNicknameTag(session, r.characterId, r.responseText, retry);
            const parsedGroupResponse = parseAIResponse(groupContent, getCurrentStateForCharacter(r.characterId));
            const { parts: rawParts } = parsedGroupResponse;
            const groupStatusEnabled = statusRegionCfg.mode !== "off";
            const stateValues = groupStatusEnabled ? parsedGroupResponse.stateValues : [];
            const freshStateValues = groupStatusEnabled ? parsedGroupResponse.freshStateValues : [];
            const statusPanel = groupStatusEnabled ? parsedGroupResponse.statusPanel : undefined;
            const innerMonologue = groupStatusEnabled ? parsedGroupResponse.innerMonologue : undefined;
            const parts = stripInvalidStickerParts(rawParts, r.characterId);
            let attachedState = false;
            for (const part of parts) {
                if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
                throwIfGenerationStopped(guard);
                if (part.mediaType === "meeting_invite") continue;
                if (part.mediaType === "gift" || part.mediaType === "payment_request" || part.mediaType === "accept_payment_request" || part.mediaType === "decline_payment_request") continue; // 礼物、外卖及代付仅单聊
                // Filter action types
                if (part.mediaType === "voice_call" || part.mediaType === "video_call") {
                    if (session.isSpectator) continue; // 围观群不能把用户卷进群通话
                    const callType = part.mediaType === "video_call" ? "video" : part.mediaData?.label === "native_phone" ? "phone" : "voice";
                    afterChatCommit(retry, () => window.dispatchEvent(new CustomEvent("ai-call-trigger", {
                        detail: { sessionId: session.id, type: callType, characterName: r.characterName },
                    })));
                    continue;
                }
                if (part.mediaType === "accept_red_packet") {
                    throwIfGenerationStopped(guard);
                    const claimer = part.mediaData?.claimer || r.characterName;
                    const owner = part.mediaData?.owner;
                    if(retry)afterChatCommit(retry,()=>{void handleGroupRedPacketAction("accept",claimer,owner,r.characterId);});
                    else await handleGroupRedPacketAction("accept",claimer,owner,r.characterId);
                    continue;
                }
                if (part.mediaType === "decline_red_packet") {
                    throwIfGenerationStopped(guard);
                    const claimer = part.mediaData?.claimer || r.characterName;
                    const owner = part.mediaData?.owner;
                    if(retry)afterChatCommit(retry,()=>{void handleGroupRedPacketAction("decline",claimer,owner,r.characterId);});
                    else await handleGroupRedPacketAction("decline",claimer,owner,r.characterId);
                    continue;
                }
                if (part.mediaType === "accept_transfer") {
                    throwIfGenerationStopped(guard);
                    const claimer = part.mediaData?.claimer || r.characterName;
                    const owner = part.mediaData?.owner;
                    if(retry)afterChatCommit(retry,()=>{void handleGroupTransferAction("accept",claimer,owner,r.characterId);});
                    else await handleGroupTransferAction("accept",claimer,owner,r.characterId);
                    continue;
                }
                if (part.mediaType === "decline_transfer") {
                    throwIfGenerationStopped(guard);
                    const claimer = part.mediaData?.claimer || r.characterName;
                    const owner = part.mediaData?.owner;
                    if(retry)afterChatCommit(retry,()=>{void handleGroupTransferAction("decline",claimer,owner,r.characterId);});
                    else await handleGroupTransferAction("decline",claimer,owner,r.characterId);
                    continue;
                }
                if (part.mediaType === "group_admin_notice") {
                    if (!isFirst && !revealOptions?.instantReveal) await abortableDelay(800, guard?.signal);
                    if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
                    throwIfGenerationStopped(guard);
                    const applied = applyAIGroupAdminAction(r.characterId, part.mediaData, retry);
                    if (!applied) continue; // 无权限/名字不合法：整个标签静默丢弃
                    isFirst = false;
                    // 带上段落自己的 batch 元数据（与拍一拍同款）：
                    // 投影层按 batch 连续排布，缺了会被后续气泡挤到整段末尾
                    await publish({
                        sessionId: session.id, role: "assistant",
                        content: applied.content,
                        mediaType: "group_admin_notice",
                        mediaData: applied.mediaData,
                        responseBatchId,
                        rawResponseText: r.responseText,
                        responseRoundId,
                        editableResponseText,
                        recoveredDraftText: takeRoundDraft(),
                        // 系统小字样式不显示面板，不在这里挂载（见 canCarryFoldedPanel）
                        senderCharacterId: r.characterId,
                        senderName: applied.senderName,
                    });
                    continue;
                }
                // Poke: keep it as a poke media message so UI renders it as a system notice.
                if (part.mediaType === "poke") {
                    const pokeSender = (part.mediaData?.pokeSender === "我" ? r.characterName : part.mediaData?.pokeSender) || r.characterName;
                    const pokeTarget = part.mediaData?.pokeTarget || "某人";
                    if (!isFirst && !revealOptions?.instantReveal) await abortableDelay(800, guard?.signal);
                    if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
                    throwIfGenerationStopped(guard);
                    isFirst = false;
                    await publish({
                        sessionId: session.id, role: "assistant",
                        content: `${pokeSender} 拍了拍 ${pokeTarget}`,
                        mediaType: "poke",
                        mediaData: { pokeSender, pokeTarget },
                        responseBatchId,
                        rawResponseText: r.responseText,
                        responseRoundId,
                        editableResponseText,
                        recoveredDraftText: takeRoundDraft(),
                        // 系统小字样式不显示面板，不在这里挂载（见 canCarryFoldedPanel）
                        senderCharacterId: r.characterId,
                        senderName: pokeSender,
                    });
                    if (!retry) dispatchChatMessageNotice({
                        sessionId: session.id,
                        senderName: session.groupName || "群聊",
                        body: `${pokeSender}: ${pokeSender} 拍了拍 ${pokeTarget}`.slice(0, 80),
                        isGroup: true,
                    });
                    continue;
                }
                if (!isFirst && !revealOptions?.instantReveal) await abortableDelay(800, guard?.signal);
                if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
                throwIfGenerationStopped(guard);
                isFirst = false;
                const attachHere = !attachedState && canCarryFoldedPanel(part);
                const quoteMetadata = part.mediaType === "quote"
                    ? resolveGroupQuoteMetadata(part.mediaData?.quotePreview, retry?.history)
                    : {};
                const partMediaData = part.mediaType === "quote"
                    ? { ...(part.mediaData || {}), ...quoteMetadata }
                    : part.mediaData;
                const draft = buildAssistantMessageDraft(part, {
                    sessionId: session.id,
                    role: "assistant",
                    content: part.content,
                    mediaType: part.mediaType,
                    mediaData: partMediaData,
                    faceToFaceMode:session.faceToFaceEnabled?true:undefined,
                    faceToFaceKind:session.faceToFaceEnabled?"speech":undefined,
                    responseBatchId,
                    rawResponseText: r.responseText,
                    responseRoundId,
                    editableResponseText,
                    statusPanel: attachHere && statusPanel ? statusPanel : undefined,
                    statusRegionMode: customStatusActive && attachHere && statusPanel ? "custom" as const : undefined,
                    innerMonologue: attachHere && innerMonologue ? innerMonologue : undefined,
                    reasoningText: takeRoundReasoning(),
                    recoveredDraftText: takeRoundDraft(),
                    stateValues: attachHere && stateValues.length > 0 ? stateValues : undefined,
                    freshStateValues: attachHere ? freshStateValues : undefined,
                    senderCharacterId: r.characterId,
                    senderName: r.characterName,
                }, guard);
                throwIfGenerationStopped(guard);
                const msg = await publish(draft);
                if (attachHere) attachedState = true;
                if (!msg) continue;
                if (isPendingChatGeneratedImageMessage(msg)) {
                    photoResolutionQueue = photoResolutionQueue.then(() => scheduleGeneratedImageReplacement(msg, r.characterId, guard));
                    imageReplacementTasks.push(photoResolutionQueue);
                }
                const body = msg.content.trim()
                    || (msg.mediaType === "media_file" && msg.mediaData?.fileType === "image" && msg.mediaData?.label
                        ? `发了一张照片: ${msg.mediaData.label}`
                        : (msg.mediaType ? "发来一条消息" : ""));
                dispatchChatMessageNotice({
                    sessionId: session.id,
                    senderName: session.groupName || "群聊",
                    body: `${r.characterName}: ${body}`.slice(0, 80),
                    isGroup: true,
                });
            }
            // 面板没落到任何正常气泡上（纯静默，或整段只有拍一拍/群管理通知）→ 补空消息驮面板
            if (!attachedState && (statusPanel || innerMonologue || stateValues.length > 0)) {
                throwIfGenerationStopped(guard);
                await publish({
                    sessionId: session.id,
                    role: "assistant",
                    content: "",
                    responseBatchId,
                    rawResponseText: r.responseText,
                    responseRoundId,
                    editableResponseText,
                    statusPanel,
                    statusRegionMode: customStatusActive && statusPanel ? "custom" as const : undefined,
                    innerMonologue,
                    reasoningText: takeRoundReasoning(),
                    recoveredDraftText: takeRoundDraft(),
                    stateValues: stateValues.length > 0 ? stateValues : undefined,
                    freshStateValues,
                    senderCharacterId: r.characterId,
                    senderName: r.characterName,
                });
            }
            if (stateValues.length > 0) {
                currentStateByCharacter.set(r.characterId, stateValues);
            }
        }
        if (retry) {
            const saved = await saveRetryDrafts(retry, drafts, guard);
            for (const msg of saved) {
                if (isPendingChatGeneratedImageMessage(msg)) await scheduleGeneratedImageReplacement(msg, msg.senderCharacterId, guard);
            }
        }
        if (imageReplacementTasks.length > 0) {
            await Promise.allSettled(imageReplacementTasks);
            throwIfGenerationStopped(guard);
        }
    };

    // AI auto-play: search & play a song by title/artist when AI recommends music
    const autoPlayMusic = async (title: string, charName: string, artist?: string) => {
        const musicBridge = getMusicControlBridge();
        if (!musicBridge) { console.warn("[AutoPlay] MusicPlayer not available"); return; }
        try {
            const found = await findPlayableMatch(title, artist);
            if (!found) {
                const playMsg = pushChatMessage({ sessionId: session.id, role: "system", content: `${charName}播放了「${title}」`, mediaType: "music_notify" });
                const failMsg = pushChatMessage({ sessionId: session.id, role: "system", content: "没有找到这个音乐哦~", mediaType: "music_not_found", mediaData: { musicTitle: title } });
                setMessages(prev => [...prev, playMsg, failMsg]);
                return;
            }

            let playedTitle = title;
            const { result: match, playUrl } = found;
            if (match.source === "local" && match.localTrack) {
                await musicBridge.playTrack(match.localTrack);
                playedTitle = match.localTrack.title;
            } else if (match.source === "netease" && match.neteaseResult && playUrl) {
                const r = match.neteaseResult;
                const detail = await getNeteaseSongDetail(r.id);
                const lyrics = await getNeteaseLyrics(r.id);
                playedTitle = detail?.name || r.name;
                await musicBridge.playTrack({
                    id: `netease_${r.id}`,
                    title: playedTitle,
                    artist: detail?.artists || r.artists,
                    duration: r.duration / 1000,
                    coverUrl: detail?.coverUrl,
                    lyrics,
                    liked: false,
                    addedAt: new Date().toISOString(),
                });
            }
            const okMsg = pushChatMessage({ sessionId: session.id, role: "system", content: `${charName}播放了「${playedTitle}」`, mediaType: "music_notify" });
            setMessages(prev => [...prev, okMsg]);
        } catch (err) {
            console.warn("[AutoPlay] Failed:", err);
            const playMsg = pushChatMessage({ sessionId: session.id, role: "system", content: `${charName}播放了「${title}」`, mediaType: "music_notify" });
            const failMsg = pushChatMessage({ sessionId: session.id, role: "system", content: "没有找到这个音乐哦~" });
            setMessages(prev => [...prev, playMsg, failMsg]);
        }
    };

    // ── Toast helper ──
    const clearChatToast = () => {
        clearTimeout(chatToastTimer.current);
        setChatToast(null);
    };

    const showChatToast = (text: string, duration = /失败|错误|超时|异常/.test(text) ? 5000 : /生成完成|刷新完成/.test(text) ? 3000 : 2200) => {
        clearTimeout(chatToastTimer.current);
        setChatToast(text);
        if (duration > 0) {
            chatToastTimer.current = setTimeout(() => setChatToast(null), duration);
        }
    };

    const showPersistentChatToast = (text: string) => {
        clearTimeout(chatToastTimer.current);
        setChatToast(text);
    };

    const clearStuckGeneration = () => {
        const cancelledRun = cancelGenerationRun(session.id);
        cancelBackgroundGeneration(session.id);
        cancelBailoutKey(`reply:${session.id}`);
        if (cancelledRun?.pendingNativeToolCalls.length) {
            for (const call of cancelledRun.pendingNativeToolCalls) {
                pushChatMessage({
                    sessionId: session.id,
                    role: "tool",
                    content: "本次动作已被用户取消。",
                    mediaType: "tool_result",
                    nativeToolResult: {
                        toolCallId: call.id,
                        name: call.name,
                        content: "本次动作已被用户取消。",
                    },
                });
            }
        }
        isGeneratingRef.current = false;
        setIsGenerating(false);
        clearGenerationLock(session.id);
        setPendingGenerate(true);
        syncMessagesFromStorage();
        showChatToast("已停止本轮生成");
    };

    const clearOfflineGeneration = () => {
        const cancelled = cancelOfflineGenerationRun(session.id);
        if (!cancelled && !isOfflineGenerating) return;
        const pendingText = offlineGenerationInputRef.current || pendingOfflineUserText;
        offlineTextInputRef.current?.restoreIfEmpty(pendingText);
        setPendingOfflineUserText("");
        offlineGenerationInputRef.current = "";
        setIsOfflineGenerating(false);
        showChatToast("已停止线下生成");
    };

    const stripEditableToolTags = (text: string) => text
        .replace(/\[[^\]]*?(?:获取指令|获取工具)[:：][^\]]*\]/g, "")
        .replace(/\[[^\]]*?(?:执行动作|工具调用)[:：][^\]]*?[（(][\s\S]*?[)）]\]/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    const cleanEditableAssistantText = (text: string) => {
        const { cleanText } = parseActionTags(text);
        return stripEditableToolTags(cleanText);
    };

    const hasKnownGroupSenderPrefix = (text: string) => {
        return groupCharacters.some((groupCharacter) => {
            const escapedName = groupCharacter.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            return new RegExp(`^\\[${escapedName}\\]:\\s*`, "m").test(text);
        });
    };

    const buildAssistantMessageDraft = (
        part: ParsedMessagePart,
        draft: AssistantMessageDraft,
        guard?: GenerationRunGuard,
    ): AssistantMessageDraft => {
        if (draft.mediaType === "tool_notice" || part.mediaType !== "image") return draft;

        const description = part.mediaData?.label?.trim();
        if (!description) return draft;

        throwIfGenerationStopped(guard);
        return {
            ...draft,
            mediaType: "image",
            mediaData: createPendingChatGeneratedImageData(part.mediaData, description),
        };
    };

    const scheduleGeneratedImageReplacement = (
        message: ChatMessage,
        characterId?: string,
        guard?: GenerationRunGuard,
    ): Promise<ChatMessage | null> => {
        if (!isPendingChatGeneratedImageMessage(message)) return Promise.resolve(null);
        return generateAndApplyChatGeneratedImage(message, characterId || session.contactId, { signal: guard?.signal })
            .catch(error => {
                if (!isAbortLikeError(error)) {
                    console.warn("[ImageGeneration] Failed to generate chat image:", error);
                    const reason = error instanceof Error ? error.message : String(error);
                    setImageGenerationFailure(prev => prev ?? reason);
                }
                return null;
            });
    };

    // ── Music Card Click-to-Play ──
    const handleMusicCardPlay = async (title: string, artist?: string) => {
        const musicBridge = getMusicControlBridge();
        if (!musicBridge) { showChatToast("音乐播放器未就绪"); return; }
        showPersistentChatToast("加载音乐中...");
        try {
            const found = await findPlayableMatch(title, artist);
            if (!found) {
                showChatToast("没有找到该音乐哦~");
                return;
            }
            const { result: match, playUrl } = found;
            if (match.source === "local" && match.localTrack) {
                await musicBridge.playTrack(match.localTrack);
            } else if (match.source === "netease" && match.neteaseResult && playUrl) {
                const r = match.neteaseResult;
                const detail = await getNeteaseSongDetail(r.id);
                const lyrics = await getNeteaseLyrics(r.id);
                await musicBridge.playTrack({
                    id: `netease_${r.id}`,
                    title: detail?.name || r.name,
                    artist: detail?.artists || r.artists,
                    duration: r.duration / 1000,
                    coverUrl: detail?.coverUrl,
                    lyrics,
                    liked: false,
                    addedAt: new Date().toISOString(),
                });
            }
            clearChatToast();
        } catch {
            showChatToast("没有找到该音乐哦~");
        }
    };

    // Helper: Split AI response by \n\n into multiple messages (online chat mode)
    // Uses shared parseAIResponse for rich-media support.
    // Returns { hasVisible, stateValues, hasDecline } — hasVisible is false if the AI chose [静默].
    const splitAndSaveAIMessages = async (
        aiResponseText: string,
        options?: {
            retry?: ChatRetry;
            lettersRequestId?: string;
            responseBatchId?: string;
            rawResponseText?: string;
            reasoningText?: string;
            recoveredDraftText?: string;
            /** 流式生成场景：用户已看过内容逐段长出，落库立即放出、跳过模拟打字节奏 */
            instantReveal?: boolean;
        } & GenerationRunGuard,
    ): Promise<{ hasVisible: boolean; stateValues: StateValue[]; triggerCall?: "phone" | "voice" | "video"; hasDecline?: boolean }> => {
        if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
        throwIfGenerationStopped(options);
        const retry = options?.retry;
        const responseBatchId = options?.responseBatchId || createResponseBatchId();
        const rawResponseText = options?.rawResponseText ?? aiResponseText;
        const previousState = session.isGroup
            ? getLatestStateValues(session.id)
            : getLatestCharacterStateValues(session.contactId, { before: retry?.first });

        const faceMode=!session.isGroup&&session.faceToFaceEnabled===true;
        const { parts: rawParts, stateValues, freshStateValues, statusPanel, innerMonologue, characterRemarkForUser } = parseAIResponse(aiResponseText, previousState,faceMode?{actions:!!session.faceToFaceActions}:undefined);
        const updateRemark = () => {
            if (session.isGroup || !characterRemarkForUser) return;
            const normalizedRemark = characterRemarkForUser.replace(/[\r\n]/g, " ").trim().slice(0, 20);
            if (normalizedRemark) {
                const updatedAt = new Date().toISOString();
                const sessions = loadChatSessions();
                const index = sessions.findIndex(item => item.id === session.id);
                if (index >= 0) {
                    sessions[index] = {
                        ...sessions[index],
                        characterRemarkForUser: normalizedRemark,
                        characterRemarkForUserUpdatedAt: updatedAt,
                    };
                    saveChatSessions(sessions);
                }
                Object.assign(session, {
                    characterRemarkForUser: normalizedRemark,
                    characterRemarkForUserUpdatedAt: updatedAt,
                });
                window.dispatchEvent(new CustomEvent("chat-character-remark-updated", {
                    detail: { sessionId: session.id, remark: normalizedRemark, updatedAt },
                }));
            }
        };
        afterChatCommit(retry, updateRemark);
        const parts = stripInvalidStickerParts(rawParts);
        throwIfGenerationStopped(options);

        // Detect call triggers and AI media actions, filter them out
        let triggerCall: "phone" | "voice" | "video" | undefined;
        let hasDecline = false;
        const charN = character?.name || "对方";
        const userN = userIdentity?.name || "你";
        const filteredParts: typeof parts = [];
        const afterPublishEffects: Array<((message: ChatMessage) => void) | undefined> = [];
        const pushFilteredPart = (part: (typeof parts)[number], afterPublish?: (message: ChatMessage) => void) => {
            filteredParts.push(part);
            afterPublishEffects.push(afterPublish);
        };
        for (const p of parts) {
            throwIfGenerationStopped(options);
            if (p.mediaType === "voice_call") { triggerCall = p.mediaData?.label === "native_phone" ? "phone" : "voice"; continue; }
            if (p.mediaType === "video_call") { triggerCall = "video"; continue; }
            if (p.mediaType === "meeting_invite") {
                // 仅允许私聊角色发起；把角色快照写进卡片，避免角色改名后旧邀请失去归属。
                if (session.isGroup || loadChatAppSettings().allowCharacterMeetingInvites !== true) continue;
                pushFilteredPart({
                    ...p,
                    content: p.content || `${charN}发出了线下见面邀请`,
                    mediaData: {
                        ...p.mediaData,
                        meetingInviteStatus: "pending",
                        meetingInviteCharacterId: session.contactId,
                        meetingInviteCharacterName: charN,
                    },
                });
                continue;
            }
            if (p.mediaType === "accept_red_packet" || p.mediaType === "decline_red_packet"
                || p.mediaType === "accept_transfer" || p.mediaType === "decline_transfer"
                || p.mediaType === "accept_payment_request" || p.mediaType === "decline_payment_request") {
                if (p.mediaType === "decline_red_packet" || p.mediaType === "decline_transfer" || p.mediaType === "decline_payment_request") {
                    hasDecline = true;
                }
                throwIfGenerationStopped(options);
                const mediaType = p.mediaType;
                if(retry)afterChatCommit(retry, () => { void handleAIMediaAction(mediaType, charN, userN); });
                else await handleAIMediaAction(mediaType,charN,userN);
                continue;
            }
            // Music: convert to plain text [音乐:xxx] (stays in history for AI), auto-play
            if (p.mediaType === "music") {
                const mTitle = p.mediaData?.musicTitle || p.mediaData?.label;
                if (mTitle) {
                    pushFilteredPart(
                        { content: `[音乐:${mTitle}]` },
                        () => autoPlayMusic(mTitle, charN, p.mediaData?.musicArtist || undefined),
                    );
                    continue;
                }
            }
            // Poke: keep mediaType so UI renders it as a system notice, while preserving response order.
            if (p.mediaType === "poke") {
                const pokeSender = (p.mediaData?.pokeSender === "我" ? charN : p.mediaData?.pokeSender) || charN;
                const pokeTarget = p.mediaData?.pokeTarget || userN;
                pushFilteredPart({
                    content: `${pokeSender} 拍了拍 ${pokeTarget}`,
                    mediaType: "poke",
                    mediaData: { pokeSender, pokeTarget },
                });
                continue;
            }
            pushFilteredPart(p);
        }

        if (filteredParts.length === 0) {
            if (retry) throw new Error("没有可替换的正式回复");
            // Silence: only status panel / inner monologue / reasoning, no visible chat text
            if (statusPanel || innerMonologue || options?.reasoningText) {
                throwIfGenerationStopped(options);
                const aiMsg = pushChatMessage({
                    sessionId: session.id,
                    role: "assistant",
                    content: "",
                    responseBatchId, lettersRequestId: options?.lettersRequestId,
                    rawResponseText,
                    statusPanel,
                    statusRegionMode: customStatusActive && statusPanel ? "custom" as const : undefined,
                    innerMonologue,
                    reasoningText: options?.reasoningText,
                    recoveredDraftText: options?.recoveredDraftText,
                    stateValues: stateValues.length > 0 ? stateValues : undefined,
                    freshStateValues,
                });
                setMessages(prev => [...prev, aiMsg]);
            }
            return { hasVisible: false, stateValues, triggerCall, hasDecline };
        }

        // Build rich-media drafts first, then publish them in the same order as the UI display.
        const messageDrafts: Array<{ draft: AssistantMessageDraft; afterPublish?: (message: ChatMessage) => Promise<unknown> | void }> = [];
        const imageReplacementTasks: Promise<unknown>[] = [];
        let photoResolutionQueue: Promise<unknown> = Promise.resolve();
        // 面板挂到第一条能显示它的消息上；全是拍一拍等系统样式时补空消息驮面板
        let metaIdx = filteredParts.findIndex(canCarryFoldedPanel);
        if (metaIdx === -1 && (statusPanel || innerMonologue || stateValues.length > 0)) {
            pushFilteredPart({ content: "" });
            metaIdx = filteredParts.length - 1;
        }
        for (let idx = 0; idx < filteredParts.length; idx += 1) {
            throwIfGenerationStopped(options);
            const part = filteredParts[idx];
            const mediaType = part.mediaType;
            const draft = buildAssistantMessageDraft(part, {
                sessionId: session.id,
                role: "assistant",
                content: part.content,
                faceToFaceMode:faceMode?true:undefined,
                faceToFaceKind:faceMode?(part.faceToFaceAction?"action":"speech"):undefined,
                mediaType,
                mediaData: part.mediaType === "quote" ? {...part.mediaData,...resolveGroupQuoteMetadata(part.mediaData?.quotePreview, retry?.history)} : part.mediaData,
                responseBatchId, lettersRequestId: options?.lettersRequestId,
                rawResponseText,
                statusPanel: idx === metaIdx && statusPanel ? statusPanel : undefined,
                statusRegionMode: customStatusActive && idx === metaIdx && statusPanel ? "custom" as const : undefined,
                innerMonologue: idx === metaIdx && innerMonologue ? innerMonologue : undefined,
                reasoningText: idx === metaIdx ? options?.reasoningText : undefined,
                recoveredDraftText: idx === Math.max(0, metaIdx) ? options?.recoveredDraftText : undefined,
                stateValues: idx === metaIdx && stateValues.length > 0 ? stateValues : undefined,
                freshStateValues: idx === metaIdx ? freshStateValues : undefined,
            }, options);
            throwIfGenerationStopped(options);
            messageDrafts.push({
                draft,
                afterPublish: isPendingChatGeneratedImageMessage(draft)
                    ? (message) => {
                        photoResolutionQueue = photoResolutionQueue.then(() => scheduleGeneratedImageReplacement(message, session.contactId, options));
                        return photoResolutionQueue;
                    }
                    : afterPublishEffects[idx],
            });
        }

        for(const {draft} of messageDrafts){
            if(isChatCustomMoneyData(draft.mediaData))draft.mediaData={...draft.mediaData,walletExpectedIdentity:userIdentity?.id??null};
        }
        if (retry) {
            const saved = await saveRetryDrafts(retry, messageDrafts.map(entry => entry.draft), options);
            for (const [index, message] of saved.entries()) {
                if (!retry.historical || isPendingChatGeneratedImageMessage(message)) {
                    await messageDrafts[index].afterPublish?.(message);
                }
            }
            return { hasVisible: true, stateValues, triggerCall, hasDecline };
        }

        const mediaLabels: Record<string, string> = {
            red_packet: "发了一个红包",
            transfer: "发了一笔转账",
            payment_request: "发起了代付请求",
            sticker: "发了一个表情",
            image: "发了一张照片",
            location: "分享了位置",
            audio: "发了一条语音",
            music_share: "分享了音乐",
            xiaohongshu_note_share: "分享了一条小红书帖子",
            app_card: "分享了一张应用卡片",
            quote: "引用回复",
        };
        const getNoticeBody = (m: ChatMessage): string => {
            const text = m.content.trim();
            if (text) return text;
            if (!m.mediaType) return "";
            if (m.mediaType === "sticker") return `发了一个表情 ${m.mediaData?.label || ""}`.trim();
            if (m.mediaType === "image") return m.mediaData?.label ? `发了一张照片: ${m.mediaData.label}` : "发了一张照片";
            if (m.mediaType === "media_file" && m.mediaData?.fileType === "image") {
                return m.mediaData?.label ? `发了一张照片: ${m.mediaData.label}` : "发了一张照片";
            }
            if (m.mediaType === "location") return `分享了位置: ${m.mediaData?.label || ""}`.trim();
            if (m.mediaType === "audio") return `发了一条语音: ${m.mediaData?.label || ""}`.trim();
            if (m.mediaType === "music_share") return `分享了音乐: ${m.mediaData?.musicTitle || ""}`.trim();
            if (m.mediaType === "xiaohongshu_note_share") return `分享了一条小红书帖子: ${m.mediaData?.xiaohongshuTitle || ""}`.trim();
            if (m.mediaType === "app_card") return `分享了${m.mediaData?.appName || "APP"}卡片: ${m.mediaData?.appCardTitle || m.mediaData?.appCardSummary || ""}`.trim();
            if (m.mediaType === "quote") return `引用回复: ${m.mediaData?.quotePreview || ""}`.trim();
            if (m.mediaType === "payment_request") return `发起了代付请求: ${m.mediaData?.paymentRequestAmountLabel || m.mediaData?.amount || ""}`.trim();
            return mediaLabels[m.mediaType] || "";
        };
        const dispatchVisibleNotice = (m: ChatMessage): void => {
            const body = getNoticeBody(m);
            if (!body) return;
            dispatchChatMessageNotice({
                sessionId: session.id,
                senderName: charN,
                avatar: chatAvatar || null,
                body: body.slice(0, 80),
            });
        };

        const publishVisibleMessage = async (entry: { draft: AssistantMessageDraft; afterPublish?: (message: ChatMessage) => void }): Promise<ChatMessage> => {
            throwIfGenerationStopped(options);
            const msg = await pushChatMessageWithCustomWallet(entry.draft,()=>!options?.signal?.aborted&&(options?.isActive?.()??true));
            setMessages(prev => [...prev, msg]);
            dispatchVisibleNotice(msg);
            const body = getNoticeBody(msg);
            if (body) {
                sendBrowserNotification(charN, { body: body.slice(0, 60), icon: chatAvatar || undefined });
            }
            const afterPublishResult = entry.afterPublish?.(msg);
            if (afterPublishResult) imageReplacementTasks.push(Promise.resolve(afterPublishResult));
            return msg;
        };

        // Display messages one by one with staggered delays; update preview and notice with the same rhythm.
        // 流式预览已经按段展示过一遍时（instantReveal）直接全部放出，避免二次「重播」。
        if (messageDrafts.length <= 1 || options?.instantReveal) {
            for(const d of messageDrafts)await publishVisibleMessage(d);
        } else {
            await publishVisibleMessage(messageDrafts[0]);
            for (let i = 1; i < messageDrafts.length; i++) {
                await abortableDelay(800, options?.signal);
                if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
                throwIfGenerationStopped(options);
                await publishVisibleMessage(messageDrafts[i]);
            }
        }
        if (imageReplacementTasks.length > 0) {
            await Promise.allSettled(imageReplacementTasks);
            throwIfGenerationStopped(options);
        }
        return { hasVisible: true, stateValues, triggerCall, hasDecline };
    };

    // Helper: handle AI-triggered call from splitAndSaveAIMessages result
    const handleCallTrigger = (triggerCall?: "phone" | "voice" | "video") => {
        if (!triggerCall) return;
        window.dispatchEvent(new CustomEvent("ai-call-trigger", { detail: { sessionId: session.id, type: triggerCall } }));
    };

    const persistHiddenToolResult = (content?: string, toolExecutionId?: string) => {
        if (!content) return;
        pushChatMessage({
            sessionId: session.id,
            role: "tool",
            content,
            mediaType: "tool_result",
            toolExecutionId,
        });
    };

    const persistHiddenAssistantToolCall = (content?: string, options?: {
        responseBatchId?: string;
        responseRoundId?: string;
        senderCharacterId?: string;
        senderName?: string;
    }) => {
        if (!content) return;
        pushChatMessage({
            sessionId: session.id,
            role: "assistant",
            content,
            mediaType: "tool_call",
            responseBatchId: options?.responseBatchId,
            responseRoundId: options?.responseRoundId,
            senderCharacterId: options?.senderCharacterId,
            senderName: options?.senderName,
        });
    };

    const persistToolNotice = (content?: string) => {
        if (!content) return;
        const msg = pushChatMessage({
            sessionId: session.id,
            role: "system",
            content,
            mediaType: "tool_notice",
        });
        setMessages(prev => [...prev, msg]);
    };

    const appendTransientMessage = (
        role: ChatMessage["role"],
        content: string,
        mediaType?: ChatMessage["mediaType"],
        mediaData?: ChatMessage["mediaData"],
    ) => {
        const transientMsg: ChatMessage = {
            id: `${TRANSIENT_MESSAGE_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            sessionId: session.id,
            role,
            content,
            status: "sent",
            createdAt: new Date().toISOString(),
            ...(mediaType ? { mediaType } : {}),
            ...(mediaData ? { mediaData } : {}),
        };
        setTransientMessages(prev => [...prev, transientMsg]);
    };

    const updateTransientMessage = (msgId: string, updater: (msg: ChatMessage) => ChatMessage) => {
        setTransientMessages(prev => prev.map(msg => msg.id === msgId ? updater(msg) : msg));
    };

    const removeTransientMessage = (msgId: string) => {
        setTransientMessages(prev => prev.filter(msg => msg.id !== msgId));
    };

    const handleToolExecution = (results: ToolResult[], guard?: GenerationRunGuard, toolExecutionId?: string) => {
        throwIfGenerationStopped(guard);
        const pending = results.find(result => result.pendingApproval && result.pendingRequest);
        if (pending?.pendingRequest) {
            throwIfGenerationStopped(guard);
            appendTransientMessage("system", pending.pendingRequest.content, "memory_write_request", {
                memoryContent: pending.pendingRequest.content,
                memoryReason: pending.pendingRequest.reason,
                memoryImportance: pending.pendingRequest.importance,
                memoryRequestStatus: "pending",
            });
        }
        for (const result of results) {
            for (const att of result.mediaAttachments || []) {
                throwIfGenerationStopped(guard);
                const msg = pushChatMessage({
                    sessionId: session.id,
                    role: "assistant",
                    content: att.title || "",
                    mediaType: "media_file",
                    mediaUrl: att.url,
                    mediaData: { fileType: att.type, fileName: att.title },
                    toolExecutionId,
                    ...(session.isGroup ? {
                        senderCharacterId: result.actorCharacterId,
                        senderName: result.actorName,
                    } : {}),
                });
                setMessages(prev => [...prev, msg]);
            }
        }
    };

    const handleApproveMemoryWrite = async (msg: ChatMessage) => {
        if (msg.mediaType !== "memory_write_request") return;
        persistHiddenToolResult("确认写入记忆");
        const request: MemoryWriteRequest = {
            capabilityId: "memory_write",
            sessionId: session.id,
            characterId: session.contactId,
            content: msg.mediaData?.memoryContent || msg.content,
            importance: msg.mediaData?.memoryImportance ?? 0.8,
            ...(msg.mediaData?.memoryReason ? { reason: msg.mediaData.memoryReason } : {}),
        };

        const result = await approveMemoryWriteRequest(request);
        if (result.success) {
            updateTransientMessage(msg.id, current => ({
                ...current,
                mediaData: {
                    ...current.mediaData,
                    memoryRequestStatus: "approved",
                },
            }));
        }

        persistToolNotice(result.userNotice || (result.success ? "已写入长期记忆" : (result.error || "记忆写入失败")));
    };

    const handleIgnoreMemoryWrite = (msg: ChatMessage) => {
        if (msg.mediaType !== "memory_write_request") return;
        persistHiddenToolResult("忽略写入记忆");
        updateTransientMessage(msg.id, current => ({
            ...current,
            mediaData: {
                ...current.mediaData,
                memoryRequestStatus: "ignored",
            },
        }));
        persistToolNotice("已忽略本次记忆写入");
    };

    // Helper: transform stored system message to UI display text
    // Stored (prompt): [XX向YY发起了语音通话] / [我向XX发起了语音通话]
    // UI: XX向群聊发起了视频通话 / 你向XX发起了语音通话 / XX向你发起了语音通话
    const formatSysMsgForUI = (content: string, msg?: ChatMessage): string => {
        if (msg?.mediaData?.label === "__shopping_delivery__") {
            return content.replace(/\s*·\s*对方(?:此前|现在).*$/, "");
        }
        let text = content;
        const charN = character?.name || "对方";
        const userN = userIdentity?.name;
        // Call initiation: [我向XX发起了语音/视频通话]
        text = text.replace(/\[我向(.+?)发起了((?:群?(?:语音|视频)通话))\]/, (_, target, callType) => {
            // 单聊：target=用户名 → 角色发起；target=角色名 → 用户发起
            // 群聊：target=群聊，用 role 判断
            if (userN && target === userN) return `${charN}向你发起了${callType}`;
            if (target === "群聊" && msg?.role === "assistant") {
                const sender = msg.senderName || charN;
                return `${sender}向群聊发起了${callType}`;
            }
            return `你向${target}发起了${callType}`;
        });
        // Follow-up AI initiated: [我发起了语音/视频通话]
        text = text.replace(/\[我发起了((?:语音|视频)通话)\]/, `${charN}发起了$1`);
        // Hangup: [我挂断了XX通话] (duration now in mediaData, not content)
        text = text.replace(/\[我挂断了(.+?通话)\](?:\(时长\s*(.+?)\))?/, (_, callType, dur) =>
            dur ? `你挂断了${callType}，时长 ${dur}` : `你挂断了${callType}`
        );
        // Reject: [我拒绝了XX通话]
        text = text.replace(/\[我拒绝了(.+?通话)\]/, `你拒绝了$1`);
        // Cancel: [我取消了XX通话]
        text = text.replace(/\[我取消了(.+?通话)\]/, `你取消了$1`);
        // General user name → "你"
        if (userN) text = text.replace(new RegExp(userN, "g"), "你");
        // Friend add normalization
        text = text.replace(/^.+(?=已添加了)/, "你");
        text = text.replace(/^.+向(.+)发起了好友申请\n.+通过了好友申请$/, "你已添加了$1，现在可以开始聊天了。");
        text = text.replace(/，备注：[\s\S]*$/, "");
        return text;
    };

    // QQ 式头衔徽标：群主/管理员，按当前群身份实时计算（被踢/卸任后旧消息不再显示）
    const renderGroupRoleBadge = (senderCharacterId?: string) => {
        if (!session.isGroup || !senderCharacterId) return null;
        if (!(session.participantIds || []).includes(senderCharacterId)) return null;
        const role = getGroupRole(session, senderCharacterId);
        if (role === "owner") return <span className="chat-role-badge chat-role-badge-owner">群主</span>;
        if (role === "admin") return <span className="chat-role-badge chat-role-badge-admin">管理员</span>;
        return null;
    };

    const runManagedGeneration = async ({
        history,
        retry,
        errorPrefix = "发送失败",
        onDecline,
        directorInstruction,
    }: ManagedGenerationOptions) => {
        if (isGeneratingRef.current) {
            if (activeGenerationRuns.has(session.id)) return;
            // 上一轮被外部取消/顶替后收尾提前返回过，标记已是陈旧状态：复位后继续本次请求
            isGeneratingRef.current = false;
            setIsGenerating(false);
            clearGenerationLock(session.id);
        }

        const generationRun = createGenerationRun(session.id);
        const generationRunId = generationRun.runId;
        const isCurrentGeneration = () => isGenerationRunActive(session.id, generationRunId);
        const generationGuard: GenerationRunGuard = { signal: generationRun.controller.signal, isActive: isCurrentGeneration };
        let shouldRunDeclineReply = false;

        isGeneratingRef.current = true;
        setIsGenerating(true);
        setGenerationLock(session.id);

        try {
            if (session.isGroup) {
                let roundReasoning: string | undefined;
                const results = await generateGroupChatCompletion(
                    session,
                    history,
                    {
                        onReasoning: (t) => { roundReasoning = t; },
                        onStreamPreviewReset: () => { if (isCurrentGeneration()) clearOnlineStreamPreview(); },
                        onStreamDelta: (delta) => {
                            if (!isCurrentGeneration() || (session.faceToFaceEnabled && session.faceToFaceActions && !session.isSpectator)) return;
                            streamAccumRef.current += delta;
                            // 群聊全文解析较重：合并到 rAF 下一帧执行，避免一帧多段增量重复解析
                            if (streamParseFrameRef.current) return;
                            streamParseFrameRef.current = window.requestAnimationFrame(() => {
                                streamParseFrameRef.current = 0;
                                if (!isCurrentGeneration()) return;
                                const nameToId = new Map(groupCharacters.map(item => [item.name, item.id]));
                                const rawParts = parseGroupChatResponse(streamAccumRef.current, nameToId);
                                const parts = rawParts
                                    .filter(item => item.responseText.trim())
                                    .map(item => ({
                                        characterId: item.characterId,
                                        characterName: item.characterName,
                                        texts: splitStreamPreviewSegments(cleanStreamText(item.responseText, { stripXmlTags: streamPreviewTagConfig.online, stripLiterals: streamPreviewTagConfig.stripTexts })),
                                    }));
                                setStreamPreview({ parts });
                            });
                        },
                        onTextPart: clearOnlineStreamPreview,
                    },
                    {
                        signal: generationRun.controller.signal,
                        appTags: theaterMode ? ["group_chat"] : undefined,
                        directorInstruction,
                        recoverOnlineDraft: true,
                        retry,
                    },
                );
                if (!isCurrentGeneration()) return;
                await processGroupParts(results, setMessages, generationGuard, roundReasoning, { retry, instantReveal: !!retry || isSessionStreamingEnabled(session, true) });
            } else {
                let capturedReasoning: string | undefined;
                let capturedDraft: string | undefined;
                const cr = await generateChatCompletion(
                    session,
                    history,
                    {
                        appTags: theaterMode ? ["chat"] : ["chat", "text"],
                        onlineStatusReminder: !theaterMode,
                        recoverOnlineDraft: true,
                        retry,
                        signal: generationRun.controller.signal,
                    },
                    {
                        onReasoning: (t) => { capturedReasoning = t; },
                        onStreamPreviewReset: () => { if (isCurrentGeneration()) clearOnlineStreamPreview(); },
                        onStreamDelta: (delta) => {
                            if (!isCurrentGeneration() || (session.faceToFaceEnabled && session.faceToFaceActions && !session.isSpectator)) return;
                            streamAccumRef.current += delta;
                            // 预览更新合并到 rAF 下一帧：每帧最多一次全文净化+setState，避免高频增量卡顿
                            if (streamParseFrameRef.current) return;
                            streamParseFrameRef.current = window.requestAnimationFrame(() => {
                                streamParseFrameRef.current = 0;
                                if (!isCurrentGeneration()) return;
                                setStreamPreview({ texts: splitStreamPreviewSegments(cleanStreamText(streamAccumRef.current, { stripXmlTags: streamPreviewTagConfig.online, stripLiterals: streamPreviewTagConfig.stripTexts })) });
                            });
                        },
                        onNativeToolAssistantTurn: ({ content, recoveredDraft }) => {
                            if (content.trim()) capturedDraft ??= recoveredDraft;
                        },
                        onTextPart: (text, _sender, metadata) => {
                            if (text.trim()) capturedDraft ??= metadata?.recoveredDraft;
                            clearOnlineStreamPreview();
                        },
                    },
                );
                if (!isCurrentGeneration()) return;
                const result = await splitAndSaveAIMessages(flattenCompletionResult(cr), { retry, ...generationGuard, reasoningText: capturedReasoning, recoveredDraftText: capturedDraft, instantReveal: isSessionStreamingEnabled(session, true) });
                if (!isCurrentGeneration() || retry?.historical) return;
                scheduleFollowUp(session.id, 0, result.stateValues);
                handleCallTrigger(result.triggerCall);
                shouldRunDeclineReply = Boolean(result.hasDecline);
            }
        } catch (error: any) {
            if (retry && error instanceof WalletRetryRecoveryRequiredError) {
                showChatToast("重回已写入，钱包结算待恢复。请重新打开应用，不要重复重回。", 5000);
                return;
            }
            if (!isCurrentGeneration() || isAbortLikeError(error)) return;
            if (retry) {
                if (error instanceof UnresolvedChatDraftError && mountedRef.current && isChatRoomElementVisible(wrapperRef.current)) {
                    setDraftRecovery({ sessionId: session.id, text: error.original });
                }
                const notice = retry.committed ? "重回已保存，附加操作失败" : "重回失败，原回复已保留";
                showChatToast(`${notice}：${error?.message || String(error)}`, 3000);
                return;
            }
            const errorMsg = pushChatMessage({
                sessionId: session.id,
                role: "system",
                content: `⚠️ ${errorPrefix}: ${error?.message || String(error)}`,
            });
            setMessages(prev => [...prev, errorMsg]);
        } finally {
            if (finishGenerationRun(session.id, generationRunId)) {
                clearOnlineStreamPreview();
                isGeneratingRef.current = false;
                setIsGenerating(false);
                clearGenerationLock(session.id);
                if (!mountedRef.current) {
                    window.dispatchEvent(new CustomEvent(CHAT_BG_COMPLETE, { detail: { sessionId: session.id } }));
                }
                if (pendingReplyRequestRef.current) {
                    const pending = pendingReplyRequestRef.current;
                    pendingReplyRequestRef.current = null;
                    void triggerAIResponse(pending.requestId);
                }
            } else if (!activeGenerationRuns.has(session.id)) {
                // 本轮被外部取消且没有新一轮接手：仍需复位，否则「生成中」标记永久卡死，
                // 后续联动/追问的回复请求会被静默吞掉
                isGeneratingRef.current = false;
                setIsGenerating(false);
                clearGenerationLock(session.id);
            }
        }

        if (shouldRunDeclineReply && onDecline) await onDecline();
    };

    // Helper: trigger one AI reply based on current chat history (for events like call connect/hangup, decline)
    const triggerReply = async () => {
        const latestMessages = loadChatMessages(session.id);
        applyStoredMessageWindow(latestMessages);
        if (await maybeHoldBusyReply(latestMessages)) return;
        await runManagedGeneration({ history: latestMessages });
    };

    const handleDirectorInstruction = (text: string): boolean => {
        if (!session.isGroup || !session.isSpectator) return false;
        if (isGeneratingRef.current) {
            showChatToast("请先等待这一轮生成完成");
            return false;
        }
        const instruction = text.trim();
        if (!instruction) return false;
        const latestMessages = loadChatMessages(session.id);
        applyStoredMessageWindow(latestMessages);
        void runManagedGeneration({
            history: latestMessages,
            directorInstruction: instruction,
            errorPrefix: "导演指令生成失败",
        });
        return true;
    };

    // ── Rich media send helpers ──
    const chatWalletIdentityId = () => resolveUserIdentity(session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat")?.id || undefined;
    const getMoneyMediaAmount = (mediaData: ChatMessage["mediaData"]): number => {
        const amount = Number(mediaData?.amount ?? 0);
        return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100) / 100) : 0;
    };

    const debitOutgoingMoneyMessage = (
        mediaType: ChatMessage["mediaType"],
        mediaData: ChatMessage["mediaData"],
    ): { ok: boolean; mediaData?: ChatMessage["mediaData"] } => {
        if (mediaType !== "red_packet" && mediaType !== "transfer") return { ok: true, mediaData };
        // Custom entries are debited with the actual message ID and parties in
        // pushChatMessage, after session and user identity have been resolved.
        if (isChatCustomMoneyData(mediaData)) return { ok: true, mediaData };
        const amount = getMoneyMediaAmount(mediaData);
        if (session.isGroup && mediaType === "red_packet" && amount * moneyUnits(walletCurrency(mediaData?.currency)) < (mediaData?.count || 1)) {
            showChatToast("总金额不足，每份至少需要一个最小货币单位"); return { ok: false };
        }
        if (amount <= 0) {
            showChatToast("金额无效");
            return { ok: false };
        }
        const isRedPacket = mediaType === "red_packet";
        const currency = walletCurrency(mediaData?.currency);
        const result = recordWalletPayment({
            userIdentityId: chatWalletIdentityId(), amount, currency,
            title: isRedPacket ? "发红包" : "发转账",
            detail: `${session.isGroup ? session.groupName || "群聊" : character?.name || "聊天"}：${isRedPacket ? "发红包" : "发转账"} ${formatCurrencyAmount(amount, currency)}`,
            category: isRedPacket ? "红包" : "转账",
        });
        if (!result.ok || !result.transaction) {
            showChatToast(result.error ?? "余额不足");
            return { ok: false };
        }
        return {
            ok: true,
            mediaData: {
                ...mediaData,
                walletTransactionId: result.transaction.id,
            },
        };
    };

    const refundOutgoingMoneyMessage = (msg: ChatMessage, reason: "红包退回" | "转账退回"): ChatMessage["mediaData"] => {
        const data = msg.mediaData;
        if(isChatCustomMoneyData(data))return data;
        if (!data?.walletTransactionId || data.walletRefundTransactionId) return data;
        const amount = getMoneyMediaAmount(data);
        if (amount <= 0) return data;
        loadWalletState(); // Migrate a pre-upgrade shared wallet before looking up its transaction.
        const payerUserIdentityId = findUserWalletIdentityByTransaction(data.walletTransactionId);
        if (!payerUserIdentityId && getActiveUserWalletIdentityId()) return data;
        const debit = loadWalletState(undefined, payerUserIdentityId || undefined).transactions.find(tx => tx.id === data.walletTransactionId);
        if (!debit) return data;
        const result = recordWalletCredit({ userIdentityId: payerUserIdentityId || undefined, amount: Math.abs(debit.amount), currency: debit.currency ?? walletCurrency(data.currency), sourceCurrency: debit.currency ?? walletCurrency(data.currency), title: reason, detail: `${reason}：${data.label || msg.content || "聊天款项"}`, category: "聊天退款", relatedMessageId: `${msg.id}:refund`, kind: "refund" });
        if (!result.ok || !result.transaction) return data;
        return {
            ...data,
            walletRefundTransactionId: result.transaction.id,
        };
    };

    const creditIncomingMoneyMessage = (msg: ChatMessage, actionType: string): ChatMessage => {
        if (actionType !== "accept_red_packet" && actionType !== "accept_transfer") return msg;
        if (isCanceledChatWalletCard(msg.senderCharacterId || session.contactId, msg.id, msg.mediaData?.walletTransactionId)) return msg;
        const data = msg.mediaData;
        if (isChatCustomMoneyData(data)) return msg;
        if (data?.walletDepositTransactionId) return msg;
        const userName = userIdentity?.name || "你";
        const amount = actionType === "accept_red_packet"
            ? Number(data?.claimedAmounts?.[userName] ?? data?.amount ?? 0)
            : Number(data?.amount ?? 0);
        const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100) / 100) : 0;
        if (safeAmount <= 0) return msg;
        const result = recordWalletCredit({ userIdentityId: chatWalletIdentityId(), amount: safeAmount, currency: walletCurrency(data?.currency),
            title: actionType === "accept_red_packet" ? "领取红包" : "收款",
            detail: `${actionType === "accept_red_packet" ? "领取红包" : "收款"}：${data?.label || msg.content || "聊天款项"}`,
            category: actionType === "accept_red_packet" ? "红包" : "转账", relatedMessageId: msg.id });
        if (!result.ok || !result.transaction) return msg;
        const updatedData = {
            ...data,
            walletDepositTransactionId: result.transaction.id,
        };
        updateMessageMediaData(msg.id, updatedData);
        return { ...msg, mediaData: updatedData };
    };

    const refundIncomingMoneyMessage = (msg: ChatMessage, actionType: string): ChatMessage => {
        if (actionType !== "decline_red_packet" && actionType !== "decline_transfer") return msg;
        if (isCanceledChatWalletCard(msg.senderCharacterId || session.contactId, msg.id, msg.mediaData?.walletTransactionId)) return msg;
        const data = msg.mediaData;
        if (isChatCustomMoneyData(data)) return msg;
        if (!data?.walletTransactionId || data.walletRefundTransactionId || (session.isGroup && (data.count || 1) > 1)) return msg;
        const ownerId = msg.senderCharacterId || session.contactId;
        if (!ownerId) return msg;
        const debit = loadWalletState(ownerId).transactions.find(tx => tx.id === data.walletTransactionId);
        if (!debit) return msg;
        const result = recordWalletCredit({ ownerId, amount: Math.abs(debit.amount), currency: debit.currency || "CNY", sourceCurrency: debit.currency || "CNY",
            title: actionType === "decline_red_packet" ? "红包退回" : "转账退回", category: "聊天退款", relatedMessageId: `${msg.id}:refund`, kind: "refund" });
        if (!result.ok || !result.transaction) return msg;
        const updatedData = { ...data, walletRefundTransactionId: result.transaction.id };
        updateMessageMediaData(msg.id, updatedData);
        return { ...msg, mediaData: updatedData };
    };

    const sendRichMessage = (mediaType: ChatMessage["mediaType"], mediaData: ChatMessage["mediaData"], content: string = "", mediaUrl?: string, onSent?: (message: ChatMessage) => void): boolean => {
        if (isChatWalletSessionCommitBusy(session.id)) { showChatToast("重回结算中，请稍后再试"); return false; }
        if (isReverseActive()&&!activeReverse()?.paused) { showChatToast("先点抢回来，再编辑或发送"); return false; }
        if (!ensureGroupSpeakPermission()) return false;
        if (isGenerating) {
            showChatToast("请先等待对方回复");
            return false;
        }
        cancelFollowUp(session.id);

        if (mediaType === "poke") {
            const pokeSender = userIdentity?.name || "你";
            const pokeTarget = mediaData?.pokeTarget || character?.name || "对方";
            const sysMsg = pushChatMessage({
                sessionId: session.id,
                role: "user",
                content: `${pokeSender} 拍了拍 ${pokeTarget}`,
                mediaType: "poke",
                mediaData: { pokeSender, pokeTarget },
            });
            setMessages(prev => [...prev, sysMsg]);
            setPendingGenerate(true);
            return true;
        }

        if(isChatCustomMoneyData(mediaData)){
            if(pendingCustomSendRef.current){showChatToast("正在发送这笔款项，请稍等");return false;}
            pendingCustomSendRef.current=true;
            const walletExpectedIdentity=chatWalletIdentityId()??null;
            void pushChatMessageWithCustomWallet({sessionId:session.id,role:"user",content,mediaType,mediaData:{...mediaData,walletExpectedIdentity}}).then(message=>{
                onSent?.(message);
                setMessages(prev=>[...prev,message]);
                setPendingGenerate(true);
            }).catch(error=>showChatToast(error instanceof Error?error.message:"款项未发送。")).finally(()=>{pendingCustomSendRef.current=false;});
            return true;
        }

        const walletDebit = debitOutgoingMoneyMessage(mediaType, mediaData);
        if (!walletDebit.ok) return false;

        let newMsg: ChatMessage;
        try {
            newMsg = pushChatMessage({sessionId:session.id,role:"user",content,mediaType,mediaData:walletDebit.mediaData,...(mediaUrl ? {mediaUrl} : {})});
        } catch(error) { showChatToast(error instanceof Error ? error.message : "发送失败"); return false; }
        onSent?.(newMsg);
        if (mediaType === "image") markMediaSent(newMsg.id);
        setMessages(prev => [...prev, newMsg]);
        setPendingGenerate(true);
        return true;
    };

    const sendSystemInstruction = (content: string): boolean => {
        if (isGenerating) {
            showChatToast("请先等待对方回复");
            return false;
        }
        const trimmed = content.trim();
        if (!trimmed) return false;

        cancelFollowUp(session.id);
        setQuotingMessage(null);

        const newMsg = pushChatMessage({
            sessionId: session.id,
            role: "system",
            content: trimmed,
            mediaType: "system_instruction",
        });
        setMessages(prev => [...prev, newMsg]);
        setPendingGenerate(true);
        return true;
    };

    const handleOpenCustomPlusAction = useCallback((action: RegisteredCustomAppChatPlusAction) => {
        setShowPlusMenu(false);
        setShowEmojiPanel(false);
        setShowStickerPanel(false);
        setRichModal(null);
        const app = getInstalledCustomApp(action.appId);
        if (!app) {
            showChatToast("这个自定义 APP 已不存在");
            setCustomPlusActions(loadCustomAppChatPlusActions());
            return;
        }
        const presentation = getCustomChatPlusPresentation(action);
        const launchContext = {
            source: "chat_plus_action",
            sessionId: session.id,
            characterId: session.contactId,
            characterName: character?.name,
            isGroup: Boolean(session.isGroup),
            groupName: session.groupName,
            participantIds: session.participantIds ?? [],
            participants: groupCharacters.map(item => ({ id: item.id, name: item.name })),
            actionId: action.id,
            actionLabel: action.label,
            entry: action.entry,
            directiveId: action.directiveId,
            sceneId: action.sceneId,
            sceneTag: action.sceneTag,
            appTags: action.tags,
            data: action.data,
            presentation,
            panelHeight: action.panelHeight,
            appId: action.appId,
            appName: action.appName,
        };
        if (presentation === "fullscreen") {
            window.dispatchEvent(new CustomEvent("open-app", {
                detail: {
                    appId: toCustomAppIconId(action.appId),
                    launchContext,
                },
            }));
            return;
        }
        setActiveCustomChatPlus({
            app,
            action,
            presentation,
            launchContext,
        });
    }, [character?.name, groupCharacters, session.contactId, session.groupName, session.id, session.isGroup, session.participantIds]);

    const sendShoppingGiftMessage = (gift: ShoppingGiftCandidate, recipient?: Character): boolean => {
        if (session.isGroup) {
            showChatToast("礼物请在单聊赠送");
            return false;
        }
        const sent = sendRichMessage("gift", {
            label: gift.productName,
            giftName: gift.productName,
            shoppingGiftId: gift.id,
            giftOrderId: gift.orderId,
            giftItemId: gift.itemId,
            giftMerchantLabel: gift.merchantLabel,
            giftPriceLabel: gift.priceLabel,
            giftPreviewIcon: gift.previewIcon,
            giftTone: gift.tone,
            giftDeliveredAt: gift.deliveredAt,
            giftSentAt: new Date().toISOString(),
            senderName: userIdentity?.name || "你",
            ...(recipient ? { recipientId: recipient.id, recipientName: recipient.name } : {}),
        });
        if (sent) showChatToast("礼物已送出");
        return sent;
    };

    async function maybeHoldBusyReply(latestMessages: ChatMessage[]): Promise<boolean> {
        if (session.isGroup) return false;
        if (isBackgroundReplyGenerating(session.id)) {
            return true;
        }
        if (!session.busyHoldEnabled) {
            clearBusyHoldPending(session.id);
            return false;
        }
        const now = Date.now();
        const activeBusy = getActiveCalendarBusy(session.contactId, new Date(now));
        let pending = loadBusyHoldPending(session.id);

        if (activeBusy?.level === 1 && pending) {
            clearBusyHoldPending(session.id);
            pending = null;
        }

        if (activeBusy && activeBusy.level > 1) {
            const dueAt = pending?.eventId === activeBusy.item.id ? pending.dueAt : chooseBusyResumeAt(activeBusy);
            if (pending || activeBusy.level !== 2) {
                saveBusyHoldPending({ sessionId: session.id, dueAt, queued: true, eventId: activeBusy.item.id, attempts: pending?.attempts || 0 });
                if (activeBusy.level === 3) {
                    const seen = seenKktMessageIdsRef.current;
                    if (seen) for (const message of latestMessages) if (message.role === "user") seen.add(message.id);
                    setUnreadKktBatches(previous => new Set([...previous].filter(key => !key.startsWith("user:"))));
                }
                setPendingGenerate(false);
                showChatToast(activeBusy.sleeping&&activeBusy.level>=3?"对方正在休息，醒来后再回复":"对方正在忙碌中");
                return true;
            }

            saveBusyHoldPending({ sessionId: session.id, dueAt, queued: false, eventId: activeBusy.item.id });
            setPendingGenerate(false);
            const briefInstruction: ChatMessage = {
                id: `busy-hold-instruction-${now}`,
                sessionId: session.id,
                role: "system",
                content: "你现在正处于一项忙碌日程中，只能快速看一眼手机。请结合人设和上下文，给用户一条自然、简短的即时回复，控制在一两句；是否顺口说一句要去忙了由性格和语境决定，也可以直接停下，不要每次套同一句告别。不要解释系统规则，也不要承诺具体回复时间。",
                status: "sent",
                createdAt: new Date(now).toISOString(),
            };
            await runManagedGeneration({ history: [...latestMessages, briefInstruction] });
            return true;
        }

        if (pending) {
            if (pending.dueAt > now) {
                saveBusyHoldPending({ ...pending, queued: true });
                setPendingGenerate(false);
                showChatToast("对方正在忙碌中");
                return true;
            }
            clearBusyHoldPending(session.id);
        }
        return false;
    }

    const triggerAIResponse = async (lettersRequestId?: string) => {
        if (!lettersRequestId && await maybeHoldBusyReply(loadChatMessages(session.id))) return;
        if (isGeneratingRef.current) {
            if (activeGenerationRuns.has(session.id)) return;
            // 上一轮被外部取消/顶替后收尾提前返回过，标记已是陈旧状态：复位后继续本次请求
            isGeneratingRef.current = false;
            setIsGenerating(false);
            clearGenerationLock(session.id);
        }
        const generationRun = createGenerationRun(session.id);
        const generationRunId = generationRun.runId;
        const isCurrentGeneration = () => isGenerationRunActive(session.id, generationRunId);
        const generationGuard: GenerationRunGuard = { signal: generationRun.controller.signal, isActive: isCurrentGeneration };
        let shouldRunDeclineReply = false;
        isGeneratingRef.current = true;
        setIsGenerating(true);
        setPendingGenerate(false);
        setGenerationLock(session.id);
        streamAccumRef.current = "";
        setStreamPreview(null);
        try {
            const latestMessages = loadChatMessages(session.id);
            if (session.isGroup) {
                const streamedImageReplacementTasks: Promise<unknown>[] = [];
                let streamedPhotoQueue: Promise<unknown> = Promise.resolve();
                // 每轮 LLM 调用的思维链：中间轮挂到该轮首条气泡，最终轮传给 processGroupParts
                let pendingGroupReasoning: string | undefined;
                const savedGroupDrafts = new Set<string>();
                const results = await generateGroupChatCompletion(session, latestMessages, {
                    onReasoning: (t) => { pendingGroupReasoning = t; },
                    onStreamPreviewReset: () => { if (isCurrentGeneration()) clearOnlineStreamPreview(); },
                    onStreamDelta: (delta) => {
                        if (!isCurrentGeneration()||session.faceToFaceEnabled) return;
                        streamAccumRef.current += delta;
                        // 群聊全文解析较重：合并到 rAF 下一帧执行，避免一帧多段增量重复解析
                        if (streamParseFrameRef.current) return;
                        streamParseFrameRef.current = window.requestAnimationFrame(() => {
                            streamParseFrameRef.current = 0;
                            if (!isCurrentGeneration()) return;
                            const nameToId = new Map(groupCharacters.map(item => [item.name, item.id]));
                            const rawParts = parseGroupChatResponse(streamAccumRef.current, nameToId);
                            const parts = rawParts
                                .filter(item => item.responseText.trim())
                                .map(item => ({
                                    characterId: item.characterId,
                                    characterName: item.characterName,
                                    texts: splitStreamPreviewSegments(cleanStreamText(item.responseText, { stripXmlTags: streamPreviewTagConfig.online, stripLiterals: streamPreviewTagConfig.stripTexts })),
                                }));
                            setStreamPreview({ parts });
                        });
                    },
                    onTextPart: async (text, senderInfo, options) => {
                        if (!isCurrentGeneration()) return;
                        // 本轮群聊内容经 onTextPart 落库后重置，供下一轮（工具轮）重新预览
                        clearOnlineStreamPreview();
                        if (!text.trim() || !senderInfo) return;
                        if(senderInfo.characterId===FACE_SCENE_ID){if(session.faceToFaceEnabled&&session.faceToFaceActions){const msg=pushChatMessage({sessionId:session.id,role:"assistant",content:text,faceToFaceMode:true,faceToFaceKind:"action",responseBatchId:options?.responseBatchId||createResponseBatchId(),responseRoundId:senderInfo.responseRoundId,editableResponseText:senderInfo.editableResponseText,rawResponseText:text});setMessages(prev=>[...prev,msg]);}return;}
                        const cleanedEditableText = cleanEditableAssistantText(text);
                        if (!cleanedEditableText) return;
                        const roundReasoning = pendingGroupReasoning;
                        pendingGroupReasoning = undefined;
                        const responseBatchId = options?.responseBatchId || createResponseBatchId();
                        const rawResponseText = options?.rawResponseText ?? text;
                        const responseRoundId = senderInfo.responseRoundId || createResponseRoundId();
                        const takeRoundDraft = () => {
                            if (!options?.recoveredDraft || savedGroupDrafts.has(responseRoundId)) return undefined;
                            savedGroupDrafts.add(responseRoundId);
                            return options.recoveredDraft;
                        };
                        const editableResponseText = senderInfo.editableResponseText || `[${senderInfo.characterName}]: ${cleanedEditableText}`;
                        const previousState = getLatestCharacterStateValues(senderInfo.characterId);
                        const groupText = applyGroupSelfNicknameTag(session, senderInfo.characterId, text);
                        const { parts: rawParts, stateValues, freshStateValues, statusPanel, innerMonologue } = parseAIResponse(groupText, previousState);
                        const parts = stripInvalidStickerParts(rawParts, senderInfo.characterId);
                        let attachedState = false;
                        let savedAnyPart = false;
                        for (const part of parts) {
                            throwIfGenerationStopped(generationGuard);
                            if (part.mediaType === "meeting_invite") continue;
                            if (part.mediaType === "gift") continue;
                            if (!part.content.trim() && !part.mediaType) continue;
                            const draft = buildAssistantMessageDraft(part, {
                                sessionId: session.id,
                                role: "assistant",
                                content: part.content,
                                faceToFaceMode:session.faceToFaceEnabled?true:undefined,
                                faceToFaceKind:session.faceToFaceEnabled?"speech":undefined,
                                mediaType: part.mediaType,
                                mediaData: part.mediaType === "quote" ? {...part.mediaData,...resolveGroupQuoteMetadata(part.mediaData?.quotePreview)} : part.mediaData,
                                responseBatchId,
                                rawResponseText,
                                responseRoundId,
                                editableResponseText,
                                statusPanel: !attachedState && statusPanel ? statusPanel : undefined,
                                statusRegionMode: customStatusActive && !attachedState && statusPanel ? "custom" as const : undefined,
                                innerMonologue: !attachedState && innerMonologue ? innerMonologue : undefined,
                                reasoningText: !attachedState ? roundReasoning : undefined,
                                recoveredDraftText: takeRoundDraft(),
                                stateValues: !attachedState && stateValues.length > 0 ? stateValues : undefined,
                                freshStateValues: !attachedState ? freshStateValues : undefined,
                                senderCharacterId: senderInfo.characterId,
                                senderName: senderInfo.characterName,
                            }, generationGuard);
                            throwIfGenerationStopped(generationGuard);
                            if(isChatCustomMoneyData(draft.mediaData))draft.mediaData={...draft.mediaData,walletExpectedIdentity:userIdentity?.id??null};
                            const msg = await pushChatMessageWithCustomWallet(draft,()=>!generationGuard.signal?.aborted&&(generationGuard.isActive?.()??true));
                            if (isPendingChatGeneratedImageMessage(msg)) {
                                streamedPhotoQueue = streamedPhotoQueue.then(() => scheduleGeneratedImageReplacement(msg, senderInfo.characterId, generationGuard));
                                streamedImageReplacementTasks.push(streamedPhotoQueue);
                            }
                            attachedState = true;
                            savedAnyPart = true;
                            setMessages(prev => [...prev, msg]);
                        }
                        if (!savedAnyPart && (statusPanel || innerMonologue || roundReasoning)) {
                            throwIfGenerationStopped(generationGuard);
                            const msg = pushChatMessage({
                                sessionId: session.id,
                                role: "assistant",
                                content: "",
                                mediaType: undefined,
                                responseBatchId,
                                rawResponseText,
                                responseRoundId,
                                editableResponseText,
                                statusPanel,
                                statusRegionMode: customStatusActive && statusPanel ? "custom" as const : undefined,
                                innerMonologue,
                                reasoningText: roundReasoning,
                                recoveredDraftText: takeRoundDraft(),
                                stateValues: stateValues.length > 0 ? stateValues : undefined,
                                freshStateValues,
                                senderCharacterId: senderInfo.characterId,
                                senderName: senderInfo.characterName,
                            });
                            setMessages(prev => [...prev, msg]);
                        }
                    },
                    onToolNotice: (notice) => {
                        if (!isCurrentGeneration()) return;
                        persistToolNotice(notice);
                    },
                    onToolResult: (content, options) => {
                        if (!isCurrentGeneration()) return;
                        pushChatMessage({
                            sessionId: session.id,
                            role: "tool",
                            content,
                            mediaType: "tool_result",
                            toolExecutionId: options?.toolExecutionId,
                        });
                    },
                    onToolAssistantTurn: (content, options) => {
                        if (!isCurrentGeneration()) return;
                        persistHiddenAssistantToolCall(content, options);
                    },
                    onToolExecution: (results, _historyContent, options) => {
                        if (!isCurrentGeneration()) return;
                        handleToolExecution(results, generationGuard, options?.toolExecutionId);
                    },
                    onNativeToolAssistantTurn: async ({ content, rawContent, reasoning, recoveredDraft, openRouterReasoningDetails, toolCalls }) => {
                        if (!isCurrentGeneration()) return;
                        pendingGroupReasoning = undefined;
                        const nameToId = new Map(groupCharacters.map(item => [item.name, item.id]));
                        const visibleResults = parseGroupChatResponse(content, nameToId,session.faceToFaceEnabled&&!session.isSpectator?{actions:!!session.faceToFaceActions}:undefined)
                            .filter(item => item.responseText.trim());
                        if (visibleResults.length > 0) {
                            await processGroupParts(visibleResults, setMessages, generationGuard, reasoning, { instantReveal: isSessionStreamingEnabled(session, true), recoveredDraft });
                        }

                        throwIfGenerationStopped(generationGuard);
                        const firstActorName = typeof toolCalls[0]?.args?.actorName === "string"
                            ? toolCalls[0].args.actorName.trim()
                            : "";
                        const firstActor = groupCharacters.find(item => item.name === firstActorName);
                        pushChatMessage({
                            sessionId: session.id,
                            role: "assistant",
                            content: "",
                            rawResponseText: rawContent,
                            nativeToolCalls: toolCalls,
                            nativeToolReasoning: reasoning,
                            nativeToolOpenRouterReasoningDetails: openRouterReasoningDetails,
                            senderCharacterId: firstActor?.id,
                            senderName: firstActorName || firstActor?.name,
                        });
                        trackNativeToolCalls(session.id, generationRunId, toolCalls.map(call => ({ id: call.id, name: call.name })));
                    },
                    onNativeToolResult: ({ toolCallId, name, content, toolExecutionId }) => {
                        if (!isCurrentGeneration()) return;
                        pushChatMessage({
                            sessionId: session.id,
                            role: "tool",
                            content,
                            mediaType: "tool_result",
                            toolExecutionId,
                            nativeToolResult: { toolCallId, name, content },
                        });
                        resolveNativeToolCall(session.id, generationRunId, toolCallId);
                    },
                }, {
                    signal: generationRun.controller.signal,
                    appTags: theaterMode ? ["group_chat"] : undefined,
                    recoverOnlineDraft: true,
                });
                if (!isCurrentGeneration()) return;
                if (streamedImageReplacementTasks.length > 0) {
                    await Promise.allSettled(streamedImageReplacementTasks);
                    throwIfGenerationStopped(generationGuard);
                }
                await processGroupParts(results, setMessages, generationGuard, pendingGroupReasoning, { instantReveal: isSessionStreamingEnabled(session, true) });
            } else {
                let lastSendResult: Awaited<ReturnType<typeof splitAndSaveAIMessages>> | undefined;
                // 每轮 LLM 调用的思维链，onReasoning 先于该轮 onTextPart 触发
                let pendingReasoning: string | undefined;

                await generateChatCompletion(session, latestMessages, {
                    // 时间来信始终按普通文字聊天生成，不继承用户手动的番外指令模式。
                    appTags: theaterMode && !lettersRequestId ? ["chat"] : ["chat", "text"],
                    onlineStatusReminder: !theaterMode && !lettersRequestId,
                    recoverOnlineDraft: true,
                    lettersRequestId,
                    signal: generationRun.controller.signal,
                }, {
                    onReasoning: (t) => { pendingReasoning = t; },
                    onStreamPreviewReset: () => { if (isCurrentGeneration()) clearOnlineStreamPreview(); },
                    onStreamDelta: (delta) => {
                        if (!isCurrentGeneration() || (session.faceToFaceEnabled && session.faceToFaceActions && !session.isSpectator)) return;
                        streamAccumRef.current += delta;
                        // 预览更新合并到 rAF 下一帧：每帧最多一次全文净化+setState，避免高频增量卡顿
                        if (streamParseFrameRef.current) return;
                        streamParseFrameRef.current = window.requestAnimationFrame(() => {
                            streamParseFrameRef.current = 0;
                            if (!isCurrentGeneration()) return;
                            setStreamPreview({ texts: splitStreamPreviewSegments(cleanStreamText(streamAccumRef.current, { stripXmlTags: streamPreviewTagConfig.online, stripLiterals: streamPreviewTagConfig.stripTexts })) });
                        });
                    },
                    onTextPart: async (text, _senderInfo, options) => {
                        if (!isCurrentGeneration()) return;
                        // 本轮流式已结束且内容经 splitAndSaveAIMessages 落库：清掉预览、重置累积，
                        // 供下一轮（工具轮）重新累积预览
                        clearOnlineStreamPreview();
                        if (text.trim()) {
                            const reasoningText = pendingReasoning;
                            pendingReasoning = undefined;
                            lastSendResult = await splitAndSaveAIMessages(text, {
                                responseBatchId: options?.responseBatchId, rawResponseText: options?.rawResponseText,
                                ...generationGuard, lettersRequestId, reasoningText, recoveredDraftText: options?.recoveredDraft,
                                instantReveal: isSessionStreamingEnabled(session, true),
                            });
                        }
                    },
                    onToolNotice: (notice) => {
                        if (!isCurrentGeneration()) return;
                        persistToolNotice(notice);
                    },
                    onToolResult: (content, options) => {
                        if (!isCurrentGeneration()) return;
                        // Persist to history for future LLM context, hidden from UI
                        persistHiddenToolResult(content, options?.toolExecutionId);
                    },
                    onToolAssistantTurn: (content, options) => {
                        if (!isCurrentGeneration()) return;
                        persistHiddenAssistantToolCall(content, options);
                    },
                    onNativeToolAssistantTurn: async ({ content, rawContent, reasoning, recoveredDraft, openRouterReasoningDetails, toolCalls }) => {
                        if (!isCurrentGeneration()) return;
                        // Publish the visible turn (text + stickers / images / red packets /
                        // etc.) through the same splitter as normal replies, so rich media
                        // isn't dropped and blank-line-separated text becomes separate
                        // bubbles. The native tool-call metadata then rides on a separate
                        // empty carrier message — mirroring the group-chat path above.
                        if (content.trim()) {
                            await splitAndSaveAIMessages(content, {
                                ...generationGuard, lettersRequestId, reasoningText: reasoning, recoveredDraftText: recoveredDraft,
                                instantReveal: isSessionStreamingEnabled(session, true),
                            });
                        }
                        if (!isCurrentGeneration()) return;
                        const carrier = pushChatMessage({
                            sessionId: session.id,
                            role: "assistant",
                            content: "",
                            rawResponseText: rawContent,
                            nativeToolCalls: toolCalls,
                            nativeToolReasoning: reasoning,
                            nativeToolOpenRouterReasoningDetails: openRouterReasoningDetails,
                        });
                        setMessages(prev => [...prev, carrier]);
                        trackNativeToolCalls(session.id, generationRunId, toolCalls.map(call => ({ id: call.id, name: call.name })));
                    },
                    onNativeToolResult: ({ toolCallId, name, content, toolExecutionId }) => {
                        if (!isCurrentGeneration()) return;
                        const msg = pushChatMessage({
                            sessionId: session.id,
                            role: "tool",
                            content,
                            mediaType: "tool_result",
                            toolExecutionId,
                            nativeToolResult: { toolCallId, name, content },
                        });
                        setMessages(prev => [...prev, msg]);
                        resolveNativeToolCall(session.id, generationRunId, toolCallId);
                    },
                    onToolExecution: (results, _historyContent, options) => {
                        if (!isCurrentGeneration()) return;
                        handleToolExecution(results, generationGuard, options?.toolExecutionId);
                    },
                });
                if (!isCurrentGeneration()) return;

                if (lastSendResult) {
                    scheduleFollowUp(session.id, 0, lastSendResult.stateValues);
                    const isHidden = !mountedRef.current || !isChatRoomElementVisible(wrapperRef.current);
                    if (isHidden && lastSendResult.triggerCall) {
                        window.dispatchEvent(new CustomEvent("ai-call-trigger", {
                            detail: { sessionId: session.id, type: lastSendResult.triggerCall },
                        }));
                    } else {
                        handleCallTrigger(lastSendResult.triggerCall);
                    }
                    shouldRunDeclineReply = Boolean(lastSendResult.hasDecline);
                }
            }
        } catch (error: any) {
            if (!isCurrentGeneration() || isAbortLikeError(error) || error instanceof TimeLettersReplyRejectedError) return;
            if (error instanceof UnresolvedChatDraftError) {
                if (!lettersRequestId && mountedRef.current && isChatRoomElementVisible(wrapperRef.current)) {
                    setDraftRecovery({ sessionId: session.id, text: error.original });
                }
                const notice = pushChatMessage({
                    sessionId: session.id,
                    role: "system",
                    mediaType: "tool_notice",
                    content: "未能安全分离模型草稿和正式回复。原文可在 API 日志查看。",
                });
                setMessages(prev => [...prev, notice]);
                return;
            }
            const errorMsg = pushChatMessage({
                sessionId: session.id,
                role: "system",
                content: `⚠️ 发送失败: ${error?.message || String(error)}`
            });
            if (lettersRequestId) currentLetters()?.replyFailed({ sessionId: session.id, requestId: lettersRequestId, errorMessageId: errorMsg.id });
            setMessages(prev => [...prev, errorMsg]);
        } finally {
            if (finishGenerationRun(session.id, generationRunId)) {
                isGeneratingRef.current = false;
                setIsGenerating(false);
                clearGenerationLock(session.id);
                if (!mountedRef.current) {
                    window.dispatchEvent(new CustomEvent(CHAT_BG_COMPLETE, { detail: { sessionId: session.id } }));
                }
                // 生成期间被丢弃的回复请求（拉黑/解除拉黑等系统事件）优先补跑一轮，
                // 保证角色不会对生成期间发生的事件浑然不知；这类请求不满足下面
                // 「最后一条是用户消息」的 pendingGenerate 兜底条件，必须单独处理
                if (pendingReplyRequestRef.current) {
                    const pending = pendingReplyRequestRef.current;
                    pendingReplyRequestRef.current = null;
                    void triggerAIResponse(pending.requestId);
                } else {
                    // If user sent more messages while AI was generating, show the generate button again
                    const latestMsgs = loadChatMessages(session.id);
                    const last = latestMsgs[latestMsgs.length - 1];
                    if (last && last.role === "user") {
                        setPendingGenerate(true);
                    }
                }
            } else if (!activeGenerationRuns.has(session.id)) {
                // 本轮被外部取消且没有新一轮接手：仍需复位，否则「生成中」标记永久卡死，
                // 后续联动/追问的回复请求会被静默吞掉
                isGeneratingRef.current = false;
                setIsGenerating(false);
                clearGenerationLock(session.id);
            }
        }
        if (shouldRunDeclineReply) await triggerReply();
    };

    // 收起键盘（或关掉表情/加号面板）并安静 N 秒后自动触发回复，
    // 等价于替用户点一次「触发回复」。判定全在 hook 内部，配置关掉后与手动模式一致。
    useKeyboardDismissAutoSend(wrapperRef, {
        active: !offlineMode && !isMultiSelectMode,
        pending: pendingGenerate,
        generating: isGenerating,
        panelOpen: showEmojiPanel || showStickerPanel || showPlusMenu,
        sessionId: session.id,
        onTrigger: () => { void triggerAIResponse(); },
    });

    useEffect(() => {
        const handleCustomAppReplyRequest = (event: Event) => {
            const detail = (event as CustomEvent<{
                sessionId?: string;
                characterId?: string;
                handled?: boolean;
                busy?: boolean;
                source?: string;
                requestId?: string;
            }>).detail;
            const requestSessionId = typeof detail?.sessionId === "string" ? detail.sessionId : "";
            const requestCharacterId = typeof detail?.characterId === "string" ? detail.characterId : "";
            const matches = requestSessionId
                ? requestSessionId === session.id
                : Boolean(requestCharacterId && !session.isGroup && requestCharacterId === session.contactId);
            if (!matches || detail?.handled) return;
            const requestId = detail?.source === "character_time_companion" ? detail.requestId : undefined;

            if (detail) detail.handled = true;
            syncMessagesFromStorage();
            // 真在生成中：如实告知调用方（避免记成「已生成回应」）。
            // 注意：pendingGenerate 兜底只在「最后一条是用户消息」时才会补触发（见 finally 块），
            // 拉黑/解除拉黑等系统事件触发的回复请求最后一条是 role:"system"，走不到那条兜底——
            // 若这里直接丢弃，角色就会对生成期间发生的拉黑事件浑然不知（旧回复照常送达，
            // 且不会再补一轮「知情反应」）。用 pendingReplyRequestRef 记一笔，本轮结束后强制补跑。
            if (isGeneratingRef.current && activeGenerationRuns.has(session.id)) {
                if (detail) detail.busy = true;
                pendingReplyRequestRef.current = { requestId: requestId ?? pendingReplyRequestRef.current?.requestId };
                return;
            }
            void triggerAIResponse(requestId);
        };

        window.addEventListener(CHAT_REQUEST_REPLY_EVENT, handleCustomAppReplyRequest);
        return () => window.removeEventListener(CHAT_REQUEST_REPLY_EVENT, handleCustomAppReplyRequest);
    }, [session.contactId, session.id, session.isGroup, syncMessagesFromStorage, triggerAIResponse]);

    // 围观群/被禁言时用户不能发言
    const ensureGroupSpeakPermission = (): boolean => {
        if (!session.isGroup) return true;
        if (session.isSpectator) {
            showChatToast("围观群不能发言，只能点生成");
            return false;
        }
        const muteMs = getGroupMuteRemainingMs(session, GROUP_SELF_KEY);
        if (muteMs > 0) {
            showChatToast(`你已被禁言，剩余${formatMuteRemainingLabel(muteMs)}`);
            return false;
        }
        return true;
    };

    const handleSendText = (text: string, options?: { autoReply?: boolean }): boolean => {
        if (isChatWalletSessionCommitBusy(session.id)) { showChatToast("重回结算中，请稍后再试"); return false; }
        if (!ensureGroupSpeakPermission()) return false;
        if (isGenerating) {
            showChatToast("请先等待对方回复");
            return false;
        }
        const trimmed = text.trim();
        if (!trimmed) return false;

        // Cancel any pending follow-up for this session
        cancelFollowUp(session.id);

        // If quoting a message, send as quote type
        const isQuoting = !!quotingMessage && canQuoteChatMessage(quotingMessage);
        const quoteData = isQuoting && quotingMessage ? {
            quoteMessageId: quotingMessage.id,
            quotePreview: chatQuotePreview(quotingMessage),
            quoteRole: quotingMessage.role,
            ...(session.isGroup && quotingMessage.role === "assistant" && quotingMessage.senderCharacterId
                ? { quoteSenderCharacterId: quotingMessage.senderCharacterId }
                : {}),
            quoteSenderName: session.isGroup
                ? (quotingMessage.role === "user"
                    ? groupMemberName(session, GROUP_SELF_KEY, null, userIdentity?.name || "我")
                    : groupMemberName(session, quotingMessage.senderCharacterId || "", quotingMessage.senderCharacterId ? groupCharMap.get(quotingMessage.senderCharacterId) || null : null, quotingMessage.senderName || "群成员"))
                : (quotingMessage.role === "user" ? quoteUserName : quoteCharacterName),
        } : undefined;
        setQuotingMessage(null);

        const commitSendText = (currentText: string) => {
            // 掷骰子：整条消息就是骰子图标时，发骰子气泡（内容仅图标），
            // 点数由系统旁白公布——避免结果挂在 user 消息上被角色模仿格式
            const faceMode=!session.isSpectator&&session.faceToFaceEnabled===true;
            const faceAction=faceMode?parseUserFaceAction(currentText):null;
            const quoteThisMessage = isQuoting && !faceAction;
            const diceOnly = !faceAction && !quoteThisMessage && isDiceOnlyMessage(currentText);
            const diceFace = diceOnly ? rollChatDiceFace() : 0;

            const newMsg = pushChatMessage({
                sessionId: session.id,
                role: "user",
                content: faceAction?`【现场动作】${faceAction}【/现场动作】`:currentText,
                faceToFaceMode:faceMode?true:undefined,
                faceToFaceKind:faceMode?(faceAction?"action":"speech"):undefined,
                mediaType: diceOnly ? "dice" : quoteThisMessage ? "quote" : undefined,
                mediaData: diceOnly ? { diceFace } : quoteThisMessage ? quoteData : undefined,
            });

            noteReverseUserMessage(newMsg);
            setMessages(prev => [...prev, newMsg]);
            if (diceOnly) {
                const diceAside = pushChatMessage({
                    sessionId: session.id,
                    role: "system",
                    content: formatChatDiceResultMessage(diceFace),
                });
                setMessages(prev => [...prev, diceAside]);
            }
            setPendingGenerate(true);
            // 按回复键发送：消息落库后立即触发模型回复（无论插件是否异步改写，
            // 都在消息真正写入后触发，避免回复基于旧上下文）
            if (options?.autoReply) void triggerAIResponse();
        };

        // 聊天插件织入点 user.beforeSend：无插件时走原同步路径，
        // 有插件时输入框先清空，改写/取消在异步续体里完成
        if (getChatPluginHookBus().hasHandlers("user.beforeSend")) {
            void runChatPluginTransform("user.beforeSend", {
                text: trimmed,
                sessionId: session.id,
                isGroup: !!session.isGroup,
                cancelled: false,
            }).then(payload => {
                if (payload.cancelled) return;
                const finalText = typeof payload.text === "string" ? payload.text.trim() : trimmed;
                if (finalText) commitSendText(finalText);
            });
        } else {
            commitSendText(trimmed);
        }
        return true;
    };

    const handleMeetingInviteAction = (invite: ChatMessage, action: "accept" | "decline") => {
        if (session.isGroup) return;
        const stored = loadChatMessages(session.id).find(message => message.id === invite.id);
        if (!stored || stored.mediaType !== "meeting_invite" || stored.isRetracted ||
            (stored.mediaData?.meetingInviteStatus && stored.mediaData.meetingInviteStatus !== "pending")) return;

        if (action === "accept" && !switchOfflineMode(true)) return;
        const nextMediaData: ChatMessage["mediaData"] = {
            ...stored.mediaData,
            meetingInviteStatus: action === "accept" ? "accepted" : "declined",
            meetingInviteResolvedAt: new Date().toISOString(),
        };
        updateMessageMediaData(stored.id, nextMediaData);
        setMessages(current => current.map(item => item.id === stored.id ? { ...item, mediaData: nextMediaData } : item));
        if (action === "decline") {
            // 拒绝仍发一条真实的普通聊天消息；接受只切换界面，不主动生成。
            handleSendText("不同意", { autoReply: true });
        }
    };

    // 线下 XML 构造与提示词查看器共用 lib/offline-prompt-builder（社区 #108），
    // 保证「预览 = 真实发出的提示词」；此处仅包一层稳定引用。
    // 自定义状态栏：custom 生效时新消息盖戳，折叠区改走用户渲染代码；旧消息按原生渲染
    const statusRegionCfg = useMemo(
        () => getStatusRegionConfig(session.id, !session.isGroup),
        [session.id, session.isGroup, chatAppSettingsRevision],
    );
    const customStatusActive = isCustomStatusRegionActive(statusRegionCfg);

    const formatOfflineTurnXml = useCallback((turn: ChatOfflineTurn): string => formatOfflineTurnXmlShared(turn), []);

    const buildOfflinePromptHistory = (turns: ChatOfflineTurn[], pendingUserContent: string, pendingImage?:ChatOfflineImage): ChatMessage[] =>
        buildOfflinePromptHistoryShared(session, turns, pendingUserContent, pendingImage);
    const getOfflineCopyText = (turn: ChatOfflineTurn, role: OfflineActionTarget["role"]): string => {
        if (role === "user") return turn.userContent;
        return formatOfflineTurnXml(turn);
    };

    const getOfflineDisplayText = useCallback((turn: ChatOfflineTurn) => {
        const rawSource = formatOfflineTurnXml(turn);
        const rawDisplay = renderDisplayText(rawSource, 2, true);
        const cardContent = offlineCardContent(turn);
        const parsed = rawDisplay !== rawSource
            ? parseOfflineResponse(rawDisplay, turn.summaryTag || "summary", turn.thinkingTag)
            : null;
        const hasParsedDisplay = Boolean(parsed?.content.trim() || parsed?.summary.trim());
        return {
            cardContent,
            userContent: renderDisplayText(turn.userContent, 1, true),
            assistantContent: hasParsedDisplay
                ? (parsed!.content.trim() || renderDisplayText(cardContent, 2, true))
                : renderDisplayText(cardContent, 2, true),
            summary: hasParsedDisplay
                ? (parsed!.summary.trim() || renderDisplayText(turn.summary, 2, true))
                : renderDisplayText(turn.summary, 2, true),
        };
    }, [formatOfflineTurnXml, renderDisplayText]);

    const visibleOfflineTurns = useMemo(() => {
        return offlineTurns.slice(-offlineVisibleCount);
    }, [offlineTurns, offlineVisibleCount]);

    const hasMoreOfflineTurns = visibleOfflineTurns.length < offlineTurns.length;

    const offlineDisplayByTurnId = useMemo(() => {
        const map = new Map<string, ReturnType<typeof getOfflineDisplayText>>();
        for (const turn of visibleOfflineTurns) {
            map.set(turn.id, getOfflineDisplayText(turn));
        }
        return map;
    }, [getOfflineDisplayText, visibleOfflineTurns]);

    const loadMoreOfflineTurns = useCallback(() => {
        if (!hasMoreOfflineTurns) return;
        const el = scrollRef.current;
        if (el) {
            offlineLoadMoreRestoreRef.current = {
                scrollHeight: el.scrollHeight,
                scrollTop: el.scrollTop,
            };
        }
        setOfflineVisibleCount(count => Math.min(count + OFFLINE_LOAD_MORE_COUNT, offlineTurns.length));
    }, [hasMoreOfflineTurns, offlineTurns.length]);

    useLayoutEffect(() => {
        const restore = offlineLoadMoreRestoreRef.current;
        const el = scrollRef.current;
        if (!restore || !el) return;
        el.scrollTop = restore.scrollTop + (el.scrollHeight - restore.scrollHeight);
        offlineLoadMoreRestoreRef.current = null;
    }, [visibleOfflineTurns.length]);

    useLayoutEffect(() => {
        if (!offlineHit) return;
        const target = scrollRef.current?.querySelector<HTMLElement>("[data-offline-hit]");
        target?.scrollIntoView({ block: "start" });
        target?.animate?.([{ opacity: 0.45 }, { opacity: 1 }], 450);
        setOfflineHit(null);
    }, [offlineHit]);

    const handleOfflinePointerDown = (e: React.PointerEvent, target: OfflineActionTarget) => {
        if ((e.target as HTMLElement).closest("button, a, input, textarea")) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        const anchor = bubbleContextAnchor(e.currentTarget as HTMLElement);
        startPosRef.current = { x: e.clientX, y: e.clientY };
        longPressTriggeredRef.current = false;
        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = setTimeout(() => {
            longPressTriggeredRef.current = true;
            openOfflineContextMenu(target, anchor);
            longPressTimerRef.current = null;
        }, 500);
    };

    const handleOfflineEditStart = (turn: ChatOfflineTurn, role: OfflineActionTarget["role"]) => {
        setActiveOfflineTarget(null);
        setEditingOfflineTarget({ turnId: turn.id, role });
        setEditingOfflineContent(role === "user" ? turn.userContent : formatOfflineTurnXml(turn));
    };

    const switchOfflineMode = (next: boolean): boolean => {
        if (offlineSceneBusy) return false;
        if (next === offlineMode) return true;
        if (next && isGenerating) {
            showChatToast("请先等待对方回复");
            return false;
        }
        if (!next && isOfflineGenerating) {
            showChatToast("线下回复生成中");
            return false;
        }
        if (next) {
            ensureChatOfflineScene(session.id, session.contactId);
            const el = scrollRef.current;
            onlineReturnRef.current = {
                sessionId: session.id,
                top: el && !isNearBottomRef.current ? el.scrollTop : null,
            };
        }
        cancelFollowUp(session.id);
        setShowPlusMenu(false);
        setShowEmojiPanel(false);
        setShowStickerPanel(false);
        setRichModal(null);
        setQuotingMessage(null);
        setActiveOfflineTarget(null);
        setOfflineTurns(loadChatOfflineTurns(session.id));
        setOfflineVisibleCount(OFFLINE_INITIAL_LOAD);
        kvSet(CHAT_OFFLINE_MODE_PREFIX + session.id, next ? "1" : "0");
        setOfflineMode(next);
        return true;
    };
    const toggleOfflineMode = () => { switchOfflineMode(!offlineMode); };

    const toggleTheaterMode = () => {
        setShowPlusMenu(false);
        setShowEmojiPanel(false);
        setShowStickerPanel(false);
        setTheaterMode(prev => {
            const next = !prev;
            if (next) kvSet(CHAT_THEATER_MODE_PREFIX + session.id, "1");
            else kvRemove(CHAT_THEATER_MODE_PREFIX + session.id);
            return next;
        });
    };

    const closeTheaterMode = () => {
        kvRemove(CHAT_THEATER_MODE_PREFIX + session.id);
        setTheaterMode(false);
    };

    const handleOfflineSend = (inputText: string): boolean => {
        if (offlineSceneBusy) return false;
        ensureChatOfflineScene(session.id, session.contactId);
        if (isOfflineGenerating) {
            showChatToast("线下回复生成中");
            return false;
        }
        const currentText = inputText.trim();
        if (!currentText && !pendingOfflineImage && !(session.isGroup && session.isSpectator)) return false;

        if(pendingOfflineImage?.usage!=="decoration"&&pendingOfflineImage?.ref&&pendingOfflineImage.recognition!=="manual"){
            const slot=resolveBinding(loadBindingConfig(),session.isGroup?undefined:session.contactId,session.isGroup?"group_chat":"chat");
            if(!loadApiConfigs().find(c=>c.id===slot.apiConfigId)?.enableImageRecognition){showChatToast("当前 API 未开启识图，请重新添加图片并选择手动识图");return false;}
        }
        const currentOfflineTurns=loadChatOfflineTurns(session.id);
        const offlineSendFingerprint=JSON.stringify(currentOfflineTurns);
        const offlineSendVersions=JSON.stringify(loadChatOfflineReplyVersionSets(session.id));
        if (!session.isGroup) noteLettersOfflineInteraction(session.id);
        cancelFollowUp(session.id);
        setShowPlusMenu(false);
        setShowEmojiPanel(false);
        setShowStickerPanel(false);
        setRichModal(null);
        setPendingOfflineUserText(currentText);
        offlineGenerationInputRef.current = currentText;
        setIsOfflineGenerating(true);
        offlineStreamAccumRef.current = "";
        setOfflineStreamPreview(null);
        const offlineRun = createOfflineGenerationRun(session.id);
        const offlineRunId = offlineRun.runId;
        const isCurrentOfflineRun = () => isOfflineGenerationRunActive(session.id, offlineRunId);

        void (async () => {
            try {
                const history = buildOfflinePromptHistory(currentOfflineTurns, currentText + offlineMusicContext(session.id), pendingOfflineImage||undefined);
                const onOfflineDelta = (delta: string) => {
                    if (!isCurrentOfflineRun()) return;
                    offlineStreamAccumRef.current += delta;
                    // 线下预览解析合并到 rAF 下一帧：每帧最多一次全文解析+setState
                    if (offlineStreamFrameRef.current) return;
                    offlineStreamFrameRef.current = window.requestAnimationFrame(() => {
                        offlineStreamFrameRef.current = 0;
                        if (!isCurrentOfflineRun()) return;
                        // 与引擎顺序一致：先按预设 strip_texts 清洗原文，再解析（避免剔除文本影响 XML 结构时预览与最终结果不一致）
                        const previewRaw = stripLiteralTexts(offlineStreamAccumRef.current, streamPreviewTagConfig.stripTexts);
                        // 先隐藏未闭合的思考块，防止其中的正文示例闪入预览。
                        const visible = stripXmlTagBlocks(previewRaw, streamPreviewTagConfig.offlineThinking);
                        const parsed = parseOfflineResponse(visible, streamPreviewTagConfig.summaryTag);
                        const previewContent = stripXmlTagBlocks(parsed.content, [streamPreviewTagConfig.summaryTag, "summary"])
                            .replace(/<[^>]*$/, "").trim();
                        setOfflineStreamPreview({ content: formatOfflineStreamParagraphDisplay(previewContent), summary: parsed.summary });
                    });
                };
                const result = session.isGroup
                    ? await generateGroupOfflineChatCompletion(session, history, { signal: offlineRun.controller.signal, onStreamDelta: onOfflineDelta })
                    : await generateOfflineChatCompletion(session, history, { signal: offlineRun.controller.signal, onStreamDelta: onOfflineDelta });
                if (!isCurrentOfflineRun()) return;
                const assistantContent = result.content.trim();
                if (!assistantContent) throw new Error("AI 没有返回线下正文");
                
                if(JSON.stringify(loadChatOfflineTurns(session.id))!==offlineSendFingerprint || JSON.stringify(loadChatOfflineReplyVersionSets(session.id))!==offlineSendVersions) throw new Error("线下记录已变化，未写入新剧情，请重试");
                appendChatOfflineTurn({
                    sessionId: session.id,
                    userContent: currentText,
                    assistantContent,
                    summary: result.summary.trim(),
                    summaryTag: result.summaryTag,
                    rawText: result.rawText,
                    reasoningText: result.reasoning,
                    thinkingText: result.thinking,
                    thinkingTag: result.thinkingTag,
                    userImage: pendingOfflineImage?.targetRole!=="assistant"?pendingOfflineImage||undefined:undefined,
                    assistantImage: pendingOfflineImage?.targetRole==="assistant"?pendingOfflineImage:undefined,
                });
                setPendingOfflineImage(null);
                setOfflineTurns(loadChatOfflineTurns(session.id));

            } catch (error: any) {
                if (!isCurrentOfflineRun() || isAbortLikeError(error)) return;
                offlineTextInputRef.current?.setText(currentText);
                showChatToast(`线下生成失败: ${error?.message || String(error)}`, 3000);
            } finally {
                if (!finishOfflineGenerationRun(session.id, offlineRunId)) return;
                setPendingOfflineUserText("");
                offlineGenerationInputRef.current = "";
                setIsOfflineGenerating(false);
                offlineStreamAccumRef.current = "";
                setOfflineStreamPreview(null);
            }
        })();
        return true;
    };

    const handleOfflineEditSave = () => {
        if (!editingOfflineTarget) return;
        const content = editingOfflineContent.trim();
        const turn = offlineTurns.find(item => item.id === editingOfflineTarget.turnId);
        if (!turn) {
            setEditingOfflineTarget(null);
            setEditingOfflineContent("");
            return;
        }
        if (!content) {
            showChatToast("编辑内容不能为空");
            return;
        }

        if (editingOfflineTarget.role === "user") {
            const nextContent = applyEditTextRegex(content, 1, true);
            const updated = updateChatOfflineTurn(session.id, turn.id, { userContent: nextContent });
            if (updated) setOfflineTurns(prev => prev.map(item => item.id === updated.id ? updated : item));
            setEditingOfflineTarget(null);
            setEditingOfflineContent("");
            return;
        }

        const nextContent = applyEditTextRegex(content, 2, true);
        const parsed = parseOfflineResponse(nextContent, turn.summaryTag || "summary", turn.thinkingTag);
        const assistantContent = parsed.content.trim() || parsed.rawText.trim();
        if (!assistantContent) {
            showChatToast("没有解析到线下正文");
            return;
        }
        
        // 若该条原本带标签思维链（预设开启线下标签解析），按原标签从编辑后的正文重新提取，否则保持无。
        const editedThinking = turn.thinkingText !== undefined
            ? (extractThinkingTag(nextContent, turn.thinkingTag) || undefined)
            : undefined;
        const updated = updateChatOfflineTurn(session.id, turn.id, {
            assistantContent,
            summary: parsed.summary.trim(),
            summaryTag: parsed.summaryTag,
            rawText: parsed.rawText,
            thinkingText: editedThinking,
            thinkingTag: editedThinking !== undefined ? turn.thinkingTag : undefined,
        });
        if (updated) setOfflineTurns(prev => prev.map(item => item.id === updated.id ? updated : item));
        setEditingOfflineTarget(null);
        setEditingOfflineContent("");
    };

    const handleOfflineDeleteTurn = (turnId: string) => {
        setOfflineTurns(deleteChatOfflineTurn(session.id, turnId));
        setActiveOfflineTarget(null);
    };

    const handleOfflineDeleteTurnsFrom = (turnId: string) => {
        setOfflineTurns(deleteChatOfflineTurnsFrom(session.id, turnId));
        setActiveOfflineTarget(null);
    };

    const handleOfflineRetryFrom = async (turnId: string) => {
        if (isOfflineGenerating || offlineSceneBusy) return;
        const turns = loadChatOfflineTurns(session.id);
        const index = turns.findIndex(turn => turn.id === turnId);
        if (index < 0) return;
        const target = turns[index];
        if (!target.userContent.trim() && !session.isSpectator && index === 0) { showChatToast("本轮没有输入或前文可供重回"); return; }
        ensureChatOfflineScene(session.id, session.contactId);
        const fingerprint = JSON.stringify(turns);
        const versionFingerprint = JSON.stringify(loadChatOfflineReplyVersionSets(session.id)[turnId] || null);
        cancelFollowUp(session.id); setActiveOfflineTarget(null); setIsOfflineGenerating(true);
        const run = createOfflineGenerationRun(session.id);
        try {
            const history = buildOfflinePromptHistory(turns.slice(0,index), target.userContent);
            if (turns.length > index + 1) history.push({id: 'offline_retry_fixed',sessionId:session.id,role:'system',status:'sent',createdAt:target.createdAt,content:'只重写指定的当前轮。后续已保留内容仅用于保持动作和结果衔接，不能泄露其他角色心理或秘密：'+JSON.stringify(turns.slice(index+1).map(t=>({user:t.userContent,assistant:t.assistantContent})))});
            const result = session.isGroup ? await generateGroupOfflineChatCompletion(session,history,{signal:run.controller.signal}) : await generateOfflineChatCompletion(session,history,{signal:run.controller.signal});
            if (!isOfflineGenerationRunActive(session.id,run.runId)) return;
            if (JSON.stringify(loadChatOfflineTurns(session.id)) !== fingerprint) throw new Error("记录已变化，未覆盖已有内容，请重试");
            const content = result.content.trim(); if (!content) throw new Error("未生成正文，原记录保留");
            commitChatOfflineReplyRetry(session.id,turnId,{assistantContent:content,rawText:result.rawText,summary:result.summary.trim(),summaryTag:result.summaryTag,reasoningText:result.reasoning,thinkingText:result.thinking,thinkingTag:result.thinkingTag},fingerprint,versionFingerprint);
            setOfflineTurns(loadChatOfflineTurns(session.id));
        } catch(error) { if (isOfflineGenerationRunActive(session.id,run.runId) && !isAbortLikeError(error)) showChatToast(`重回失败，原记录保留：${error instanceof Error ? error.message : String(error)}`,3000); }
        finally { if (finishOfflineGenerationRun(session.id,run.runId)) { setIsOfflineGenerating(false); setPendingOfflineUserText(''); setOfflineStreamPreview(null); offlineGenerationInputRef.current=''; } }
    };

    const handleRetry = async (msgId: string) => {
        setActiveMessageId(null);
        if (activeGenerationRuns.has(session.id) || isBackgroundReplyGenerating(session.id)) {
            showChatToast("正在生成回复，请稍后再试");
            return;
        }
        const retry = planChatRetry(loadChatMessages(session.id), msgId, !!session.isGroup);
        if (!retry) return;
        await runManagedGeneration({ history: retry.history, retry, onDecline: triggerReply });
    };

    const handleRetractMessage = (msgId: string) => {
        if (isChatWalletSessionCommitBusy(session.id)) { showChatToast("重回结算中，请稍后再试"); return; }
        try { retractChatMessage(msgId); }
        catch (error) { showChatToast(error instanceof Error ? error.message : "消息未撤回，请重试"); return; }
        setMessages(prev => prev.map(m => m.id === msgId ? { ...m, isRetracted: true } : m));
        setActiveMessageId(null);
    };

    const handleEditMessageStart = (msg: ChatMessage) => {
        setEditingResponseBatchId(null);
        setEditingResponseRoundId(null);
        setEditingResponseContent("");
        setEditingMessageId(msg.id);
        // 语音条的文字存在 mediaData.label 里，content 是空的
        setEditingContent(msg.mediaType === "audio" || msg.mediaType === "image" || (msg.mediaType === "media_file" && msg.mediaData?.fileType === "image") ? (msg.mediaData?.label || msg.content) : msg.content);
        setActiveMessageId(null);
    };

    const handleEditMessageSave = (generatePhoto = false) => {
        if (isChatWalletSessionCommitBusy(session.id)) { showChatToast("重回结算中，请稍后再试"); return; }
        if (!editingMessageId || !editingContent.trim()) {
            setEditingMessageId(null);
            setEditingContent("");
            return;
        }

        const originalMessage = messages.find(m => m.id === editingMessageId) || loadChatMessages(session.id).find(m => m.id === editingMessageId);
        if (originalMessage && isChatReplyPhoto(originalMessage)) {
            const description = editingContent.trim();
            const latest = loadChatMessages(session.id).find(m => m.id === originalMessage.id);
            if (!latest || !isChatReplyPhoto(latest)) {
                showChatToast("没有找到这张照片");
                return;
            }
            const updated = updateChatMessage(latest.id, { mediaData: { ...latest.mediaData, label: description } });
            if (!updated) return;
            const pictureState = findTextImage("chat", updated.id);
            if (pictureState) saveTextImage({ ...pictureState, editedPrompt: description });
            setMessages(prev => prev.map(m => m.id === updated.id ? updated : m));
            if (generatePhoto) void retryChatGeneratedImage(updated, updated.senderCharacterId || session.contactId, description).then(next => {
                const pictureState = findTextImage("chat", next.id);
                if (pictureState && next.mediaUrl) saveTextImage({
                    ...pictureState, adoptedRef: next.mediaUrl, previousRef: pictureState.adoptedRef,
                    previewRef: undefined, previewPrompt: undefined, textMode: false, status: "adopted",
                });
                setMessages(prev => prev.map(m => m.id === next.id ? next : m));
            }).catch(error => showChatToast(error instanceof Error ? error.message : String(error)));
            setEditingMessageId(null);
            setEditingContent("");
            return;
        }
        const isEditingSystemInstruction = originalMessage ? isSystemInstructionMessage(originalMessage) : false;
        const placement = originalMessage?.role === "user" ? 1 : 2;
        const editedContent = isEditingSystemInstruction
            ? editingContent.trim()
            : applyEditTextRegex(editingContent.trim(), placement, false);
        const nextContent = originalMessage?.faceToFaceKind === "action"
            ? `【现场动作】${parseUserFaceAction(editedContent) ?? faceActionText(editedContent)}【/现场动作】`
            : editedContent;
        if (originalMessage?.mediaType === "audio") {
            // 语音条的显示文字和 AI 上下文都读 mediaData.label，改 content 不生效；
            // synthesizedFromText 保留旧值，AI 语音会因文字不一致自动重新合成
            const latest = loadChatMessages(session.id).find(m => m.id === editingMessageId) || originalMessage;
            const nextMediaData = { ...latest.mediaData, label: nextContent, voiceTextEdited: true };
            updateMessageMediaData(editingMessageId, nextMediaData);
            setMessages(prev => prev.map(m => m.id === editingMessageId ? { ...m, mediaData: nextMediaData } : m));
        } else {
            editChatMessage(editingMessageId, nextContent);
            setMessages(prev => prev.map(m => m.id === editingMessageId ? { ...m, content: nextContent } : m));
        }
        setEditingMessageId(null);
        setEditingContent("");
        const ta = document.querySelector<HTMLTextAreaElement>(".chat-input-textarea");
        if (ta) ta.style.height = "auto";
    };

    const normalizeEditedAssistantParts = (
        parts: ReturnType<typeof parseAIResponse>["parts"],
        senderNameOverride?: string,
        options?: { omitHandledFinancialActions?: boolean },
    ) => {
        return parts.flatMap(part => {
            if (part.mediaType === "music") {
                const title = part.mediaData?.musicTitle || part.mediaData?.label || "未知歌曲";
                const artist = part.mediaData?.musicArtist ? `-${part.mediaData.musicArtist}` : "";
                return [{ content: `[音乐:${title}${artist}]` }];
            }
            if (part.mediaType === "voice_call") {
                return [{ content: "[我发起了语音通话]" }];
            }
            if (part.mediaType === "video_call") {
                return [{ content: "[我发起了视频通话]" }];
            }
            if (
                options?.omitHandledFinancialActions &&
                (
                    part.mediaType === "accept_red_packet" ||
                    part.mediaType === "decline_red_packet" ||
                    part.mediaType === "accept_transfer" ||
                    part.mediaType === "decline_transfer" ||
                    part.mediaType === "accept_payment_request" ||
                    part.mediaType === "decline_payment_request"
                )
            ) {
                return [];
            }
            if (part.mediaType === "accept_red_packet") {
                return [{ content: "[领取红包]" }];
            }
            if (part.mediaType === "decline_red_packet") {
                return [{ content: "[拒收红包]" }];
            }
            if (part.mediaType === "accept_transfer") {
                return [{ content: "[领取转账]" }];
            }
            if (part.mediaType === "decline_transfer") {
                return [{ content: "[拒收转账]" }];
            }
            if (part.mediaType === "accept_payment_request") {
                return [{ content: "[接受代付]" }];
            }
            if (part.mediaType === "decline_payment_request") {
                return [{ content: "[拒绝代付]" }];
            }
            if (part.mediaType === "poke") {
                const sender = (part.mediaData?.pokeSender === "我" ? senderNameOverride : part.mediaData?.pokeSender)
                    || senderNameOverride
                    || (character?.name || "对方");
                const target = part.mediaData?.pokeTarget || (userIdentity?.name || "你");
                return [{
                    content: `${sender} 拍了拍 ${target}`,
                    mediaType: "poke" as const,
                    mediaData: { pokeSender: sender, pokeTarget: target },
                }];
            }
            return [part];
        }).filter(part => part.mediaType || part.content.trim());
    };

    const handleEditResponseStart = (msg: ChatMessage) => {
        if (isChatReplyPhoto(msg)) {
            handleEditMessageStart(msg);
            return;
        }
        if (session.isGroup && msg.responseRoundId && msg.editableResponseText) {
            setEditingMessageId(null);
            setEditingContent("");
            setEditingResponseBatchId(null);
            setEditingResponseRoundId(msg.responseRoundId);
            const editable = replyTextWithoutPhotoDirectives(msg.editableResponseText);
            const round = loadChatMessages(session.id).filter(row => row.responseRoundId === msg.responseRoundId);
            const names = new Map(groupCharacters.map(character => [character.id, character.name]));
            // Saved names let older rows keep their sticker markers as well.
            for (const row of round) if (row.senderCharacterId && row.senderName && !names.has(row.senderCharacterId)) names.set(row.senderCharacterId, row.senderName);
            const nameToId = new Map(Array.from(names, ([id, name]) => [name, id]));
            const segments = parseGroupChatResponse(editable, nameToId);
            setEditingResponseContent(restoreMissingReplyQuoteDirectives(restoreMissingReplyStickerDirectives(editable, round, { segments, names }), round, names));
            setActiveMessageId(null);
            return;
        }
        if (!msg.responseBatchId || !msg.rawResponseText) {
            handleEditMessageStart(msg);
            return;
        }
        setEditingMessageId(null);
        setEditingContent("");
        setEditingResponseBatchId(msg.responseBatchId);
        setEditingResponseRoundId(null);
        const editable = replyTextWithoutPhotoDirectives(msg.rawResponseText);
        const batch = loadChatMessages(session.id).filter(row => row.responseBatchId === msg.responseBatchId);
        setEditingResponseContent(restoreMissingReplyQuoteDirectives(restoreMissingReplyStickerDirectives(editable, batch), batch));
        setActiveMessageId(null);
    };

    const closeReplyEditor = () => {
        if (savingEditedResponseRef.current) return;
        setEditingResponseBatchId(null);
        setEditingResponseRoundId(null);
        setEditingResponseContent("");
    };

    const saveEditedReply = async (commit: () => Promise<ChatMessage[]>) => {
        if (isChatWalletSessionCommitBusy(session.id)) { showChatToast("重回结算中，请稍后再试"); return; }
        if (savingEditedResponseRef.current) return;
        savingEditedResponseRef.current = true;
        setSavingEditedResponse(true);
        try {
            const saved = await commit();
            if (!saved.length) {
                showChatToast("没有找到原回复，编辑草稿已保留");
                return;
            }
        } catch {
            showChatToast("保存失败，编辑草稿已保留。请重试");
            return;
        } finally {
            savingEditedResponseRef.current = false;
            setSavingEditedResponse(false);
        }
        syncMessagesFromStorage();
        closeReplyEditor();
        setActiveMessageId(null);
    };

    const handleEditResponseSave = () => {
        if (savingEditedResponseRef.current) return;
        if (!editingResponseContent.trim()) return;

        const editedResponseContent = replyTextWithoutPhotoDirectives(applyEditTextRegex(editingResponseContent.trim(), 2, false));
        if (!editedResponseContent) {
            showChatToast("请填写回复文字，照片请单独编辑");
            return;
        }

        if (session.isGroup && editingResponseRoundId) {
            const storedMessages = loadChatMessages(session.id);
            const roundMessages = storedMessages.filter(msg => msg.responseRoundId === editingResponseRoundId);
            if (roundMessages.length === 0) {
                showChatToast("没有找到这轮群聊回复");
                return;
            }

            const firstRoundIndex = storedMessages.findIndex(msg => msg.id === roundMessages[0].id);
            const stateCutoff = storedMessages[firstRoundIndex];

            const nameToId = new Map<string, string>();
            groupCharacters.forEach((groupCharacter) => {
                nameToId.set(groupCharacter.name, groupCharacter.id);
            });
            for (const row of roundMessages) if (row.senderName && row.senderCharacterId && !nameToId.has(row.senderName)) nameToId.set(row.senderName, row.senderCharacterId);
            const historicalFace=roundMessages.some(m=>m.faceToFaceMode);
            const historicalActions=historicalFace&&(roundMessages.some(m=>m.faceToFaceKind==="action")||session.faceToFaceActions===true);
            if (!hasKnownGroupSenderPrefix(editedResponseContent)&&!(historicalFace&&editedResponseContent.includes("【"))) {
                showChatToast("群聊编辑内容需要保留 [角色名]: 前缀");
                return;
            }
            const segments = parseGroupChatResponse(editedResponseContent, nameToId,historicalFace?{actions:historicalActions}:undefined);
            if (segments.length === 0) {
                showChatToast("没有识别到可编辑的群聊成员前缀");
                return;
            }

            const replacementMessages: Array<{
                content: string;
                faceToFaceMode?: true;
                faceToFaceKind?: ChatMessage["faceToFaceKind"];
                mediaType?: ChatMessage["mediaType"];
                mediaData?: ChatMessage["mediaData"];
                rawResponseText?: string;
                responseBatchId?: string;
                statusPanel?: string;
                statusRegionMode?: "custom";
                innerMonologue?: string;
                stateValues?: StateValue[];
                freshStateValues?: StateValue[];
                senderCharacterId?: string;
                senderName?: string;
            }> = [];

            const currentStateByCharacter = new Map<string, StateValue[]>();
            const getCurrentStateForCharacter = (characterId: string): StateValue[] => {
                const cached = currentStateByCharacter.get(characterId);
                if (cached) return cached;
                const latest = getLatestCharacterStateValues(characterId, stateCutoff ? { before: stateCutoff } : undefined);
                currentStateByCharacter.set(characterId, latest);
                return latest;
            };
            const historicalModes = new Map<string, Map<string, ChatMessage["statusRegionMode"]>>();
            for (const row of roundMessages) {
                if (!row.senderCharacterId) continue;
                const batches = historicalModes.get(row.senderCharacterId) ?? new Map();
                const batchKey = row.responseBatchId || "";
                batches.set(batchKey, batches.get(batchKey) ?? row.statusRegionMode);
                historicalModes.set(row.senderCharacterId, batches);
            }
            const nextModeIndex = new Map<string, number>();
            for (const segment of segments) {
                const responseBatchId = createResponseBatchId();
                if(segment.characterId===FACE_SCENE_ID){replacementMessages.push({content:segment.responseText,faceToFaceMode:true,faceToFaceKind:"action",rawResponseText:segment.responseText,responseBatchId});continue;}
                const modeIndex = nextModeIndex.get(segment.characterId) ?? 0;
                const originalMode = Array.from(historicalModes.get(segment.characterId)?.values() ?? [])[modeIndex];
                nextModeIndex.set(segment.characterId, modeIndex + 1);
                const groupText = applyGroupSelfNicknameTag(session, segment.characterId, segment.responseText);
                const { parts: rawParts, stateValues, freshStateValues, statusPanel, innerMonologue } = parseAIResponse(groupText, getCurrentStateForCharacter(segment.characterId));
                const parts = stripInvalidStickerParts(rawParts, segment.characterId, roundMessages);
                const normalizedParts = normalizeEditedAssistantParts(parts, segment.characterName, {
                    omitHandledFinancialActions: true,
                });
                let attachedState = false;
                for (const part of normalizedParts) {
                    if (part.mediaType === "gift" || isChatReplyPhoto(part)) continue;
                    if (!part.content.trim() && !part.mediaType && (!(statusPanel || innerMonologue) || attachedState)) continue;
                    // 面板只挂到能显示它的正常气泡上（拍一拍/通话留痕是系统小字）
                    const attachHere = !attachedState && canCarryFoldedPanel(part);
                    replacementMessages.push({
                        content: part.content,
                        faceToFaceMode:historicalFace?true:undefined,
                        faceToFaceKind:historicalFace?"speech":undefined,
                        mediaType: part.mediaType,
                        mediaData: part.mediaType === "quote" ? {...part.mediaData,...resolveGroupQuoteMetadata(part.mediaData?.quotePreview)} : part.mediaData,
                        rawResponseText: segment.responseText,
                        responseBatchId,
                        statusPanel: attachHere && statusPanel ? statusPanel : undefined,
                        statusRegionMode: attachHere && statusPanel ? originalMode : undefined,
                        innerMonologue: attachHere && innerMonologue ? innerMonologue : undefined,
                        stateValues: attachHere && stateValues.length > 0 ? stateValues : undefined,
                        freshStateValues: attachHere ? freshStateValues : undefined,
                        senderCharacterId: segment.characterId,
                        senderName: segment.characterName,
                    });
                    if (attachHere) attachedState = true;
                }
                if (!attachedState && (statusPanel || innerMonologue || stateValues.length > 0)) {
                    replacementMessages.push({
                        content: "",
                        rawResponseText: segment.responseText,
                        responseBatchId,
                        statusPanel,
                        statusRegionMode: statusPanel ? originalMode : undefined,
                        innerMonologue,
                        stateValues: stateValues.length > 0 ? stateValues : undefined,
                        freshStateValues,
                        senderCharacterId: segment.characterId,
                        senderName: segment.characterName,
                    });
                    attachedState = true;
                }
                const toolCallContent = extractTextToolDirectiveText(segment.responseText);
                if (toolCallContent) {
                    replacementMessages.push({
                        content: toolCallContent,
                        mediaType: "tool_call",
                        responseBatchId,
                        senderCharacterId: segment.characterId,
                        senderName: segment.characterName,
                    });
                }
                if (stateValues.length > 0) {
                    currentStateByCharacter.set(segment.characterId, stateValues);
                }
            }

            if (replacementMessages.length === 0) {
                showChatToast("编辑后的群聊回复没有可显示内容");
                return;
            }

            void saveEditedReply(() => replaceGroupResponseRound(
                session.id,
                editingResponseRoundId,
                editedResponseContent,
                replacementMessages,
            ));
            return;
        }

        if (!editingResponseBatchId) return;

        const storedMessages = loadChatMessages(session.id);
        const batchMessages = storedMessages.filter(msg => msg.responseBatchId === editingResponseBatchId);
        if (batchMessages.length === 0) {
            showChatToast("没有找到这次回复的原始内容");
            setEditingResponseBatchId(null);
            setEditingResponseRoundId(null);
            setEditingResponseContent("");
            return;
        }

        const firstBatchIndex = storedMessages.findIndex(msg => msg.id === batchMessages[0].id);
        const stateCutoff = storedMessages[firstBatchIndex];
        const previousState = session.isGroup
            ? getLatestStateValues(session.id)
            : getLatestCharacterStateValues(session.contactId, stateCutoff ? { before: stateCutoff } : undefined);

        const editedVisibleContent = session.isGroup && batchMessages[0]?.senderCharacterId
            ? applyGroupSelfNicknameTag(session, batchMessages[0].senderCharacterId, editedResponseContent)
            : editedResponseContent;
        const { parts: rawParts, stateValues, freshStateValues, statusPanel, innerMonologue } = parseAIResponse(editedVisibleContent, previousState,batchMessages.some(m=>m.faceToFaceMode)?{actions:batchMessages.some(m=>m.faceToFaceKind==="action")||session.faceToFaceActions===true}:undefined);
        const parts = stripInvalidStickerParts(rawParts, batchMessages[0]?.senderCharacterId, batchMessages);
        const normalizedParts = normalizeEditedAssistantParts(parts).filter(part => !isChatReplyPhoto(part) && (!session.isGroup || part.mediaType !== "gift"));
        if (normalizedParts.length === 0 && (statusPanel || innerMonologue)) {
            normalizedParts.push({ content: "" });
        }
        if (normalizedParts.length === 0) {
            showChatToast("编辑后的回复没有可显示内容");
            return;
        }
        // 面板挂到第一条能显示它的消息上（编辑后第一条可能是拍一拍或通话留痕，
        // 那类系统小字不显示面板）；全是系统样式时补空消息驮面板
        let metaPartIndex = normalizedParts.findIndex(canCarryFoldedPanel);
        if (metaPartIndex === -1) {
            if (statusPanel || innerMonologue || stateValues.length > 0) {
                normalizedParts.push({ content: "" });
                metaPartIndex = normalizedParts.length - 1;
            } else {
                metaPartIndex = 0;
            }
        }

        // 已有面板保留原来的渲染方式；第一次补面板才采用当前会话的模板。
        const originalStatusRegionMode = batchMessages.find(m => m.statusRegionMode === "custom")?.statusRegionMode;
        const statusRegionMode = statusPanel && (
            originalStatusRegionMode || (!session.isGroup && customStatusActive && !batchMessages.some(m => m.statusPanel))
        ) ? "custom" as const : undefined;

        void saveEditedReply(() => replaceResponseBatchWithParts(
            session.id,
            editingResponseBatchId,
            editedResponseContent,
            normalizedParts,
            {
                statusPanel,
                statusRegionMode,
                innerMonologue,
                stateValues: stateValues.length > 0 ? stateValues : undefined,
                freshStateValues,
                metaPartIndex,
                toolCallContent: extractTextToolDirectiveText(editedResponseContent),
            },
        ));
    };

    const handleMessagePointerDown = (e: React.PointerEvent, msgId: string) => {
        if (isMultiSelectMode) return;
        // Prevent right click from triggering the timer, as it has its own context menu handler
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        // Prevent text selection on long press
        e.preventDefault();

        const anchor = bubbleContextAnchor(e.currentTarget as HTMLElement);
        startPosRef.current = { x: e.clientX, y: e.clientY };
        longPressTriggeredRef.current = false;

        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = setTimeout(() => {
            longPressTriggeredRef.current = true;
            openMessageContextMenu(msgId, anchor);
            longPressTimerRef.current = null;
        }, 500); // 500ms long press
    };

    const handleMessagePointerUp = (e: React.PointerEvent) => {
        startPosRef.current = null;
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
        // If a long press just triggered, stop the event from becoming a click
        if (longPressTriggeredRef.current) {
            e.stopPropagation();
            e.preventDefault();
            longPressTriggeredRef.current = false;
        }
    };

    const handleMessagePointerMove = (event: React.PointerEvent) => {
        const start = startPosRef.current;
        if (start && (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10)) {
            handleMessagePointerCancel();
        }
    };

    const handleMessagePointerCancel = () => {
        startPosRef.current = null;
        longPressTriggeredRef.current = false;
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    };

    const deleteLocalMessages = async (_messages:ChatMessage[], applyLocalDelete:()=>void, successText?:string) => {
        if (isChatWalletSessionCommitBusy(session.id)) { showChatToast("重回结算中，请稍后再试"); return; }
        try { assertChatMessagesCanRemovePendingPayments(_messages); applyLocalDelete(); }
        catch (error) { showChatToast(error instanceof Error ? error.message : "消息未删除，请重试"); return; }
        if(successText)showChatToast(successText);
    };

    const handleDeleteMessage = (msgId: string) => {
        if (isTransientMessage(msgId)) {
            removeTransientMessage(msgId);
            setActiveMessageId(null);
            return;
        }
        setActiveMessageId(null);
        const targetMsg = loadChatMessages(session.id).find(m => m.id === msgId);
        if (!targetMsg) return;
        void deleteLocalMessages([targetMsg], () => {
            deleteChatMessage(msgId);
            syncMessagesFromStorage();
        });
    };

    const handleDeleteMessagesFrom = (msgId: string) => {
        if (isTransientMessage(msgId)) {
            setTransientMessages(prev => {
                const idx = prev.findIndex(m => m.id === msgId);
                return idx >= 0 ? prev.slice(0, idx) : prev;
            });
            setActiveMessageId(null);
            return;
        }
        setActiveMessageId(null);
        const storedMessages = loadChatMessages(session.id);
        const targetMsg = storedMessages.find(m => m.id === msgId);
        if (!targetMsg) return;
        const targetMessages = storedMessages.filter(m => (
            m.sessionId === session.id && compareChatMessages(m, targetMsg) >= 0
        ));
        void deleteLocalMessages(targetMessages, () => {
            deleteChatMessagesFrom(msgId);
            syncMessagesFromStorage();
        });
    };

    const renderOfflineContextMenu = (turn: ChatOfflineTurn, role: OfflineActionTarget["role"]) => {
        const menu = (
            <div
                onPointerDown={e => e.stopPropagation()}
                ref={positionFloatingContextMenu}
                style={getContextMenuInitialStyle()}
                className="ctx-menu chat-floating-ctx-menu flex flex-col items-center gap-[6px] py-[4px] px-0"
                data-role={role}
            >
                <div className="flex">
                    <button onClick={() => { copyTextToClipboard(getOfflineCopyText(turn, role)); setActiveOfflineTarget(null); }} className="ctx-menu-btn">复制</button>
                    <button onClick={()=>{setOfflineImageTarget({turnId:turn.id,role});setOfflineImageDialog(true);setActiveOfflineTarget(null);}} className="ctx-menu-btn">为这一轮配图</button>
                    <button onClick={() => handleOfflineEditStart(turn, role)} className="ctx-menu-btn">编辑</button>
                    <button onClick={() => void handleOfflineRetryFrom(turn.id)} className="ctx-menu-btn">重回本段</button>
                </div>
                <div className="flex">
                    <button onClick={() => handleOfflineDeleteTurn(turn.id)} className="ctx-menu-btn ctx-menu-btn-danger">删除</button>
                    <button onClick={() => handleOfflineDeleteTurnsFrom(turn.id)} className="ctx-menu-btn ctx-menu-btn-danger">删除以下</button>
                </div>
                <div data-menu-triangle className="ctx-menu-triangle absolute -top-[6px] w-0 h-0" />
            </div>
        );
        return wrapperRef.current ? createPortal(menu, wrapperRef.current) : menu;
    };

    const getStoredActionMessageId = (msg: ChatMessage | RenderChatMessage): string => {
        return "displaySourceId" in msg && msg.displaySourceId ? msg.displaySourceId : msg.id;
    };

    const translatingMessageIds = useRef(new Set<string>());
    const retranslateChatMessage = async (id: string) => {
        setActiveMessageId(null);
        if (translatingMessageIds.current.has(id)) return;
        const stored = loadChatMessages(session.id).find(row => row.id === id);
        if (!stored || stored.isRetracted) return;
        const raw = stored.mediaType === "audio" ? stored.mediaData?.label || stored.content : stored.content;
        const original = splitBilingualText(raw)?.original || raw;
        const speech = stored.mediaType === "audio" ? originalCallSpeech(original) : original;
        if (!speech.trim()) return;
        translatingMessageIds.current.add(id);
        showChatToast("正在翻译…");
        try {
            const [translated] = await translateContentTexts([speech], session.isGroup ? "group_chat" : "chat", stored.senderCharacterId || (session.isGroup ? undefined : session.contactId));
            if (!translated?.trim()) throw Error("翻译结果为空");
            const changed = updateChatMessageTranslation(id, raw, translated);
            const byId = new Map(changed.map(row => [row.id, row]));
            setMessages(prev => prev.map(row => byId.get(row.id) || row));
            showChatToast("翻译完成");
        } catch (error) {
            showChatToast(`翻译失败：${error instanceof Error ? error.message : "请重试"}`);
        } finally { translatingMessageIds.current.delete(id); }
    };

    /** Reusable context menu for user/assistant bubbles */
    const renderBubbleContextMenu = (m: ChatMessage, options?: { allowMultiSelect?: boolean }) => {
        const storedMessageId = getStoredActionMessageId(m);
        const translationText = m.mediaType === "audio" ? m.mediaData?.label || m.content : m.content;
        const bilingual = splitBilingualText(translationText);
        const canTranslate = (!m.mediaType || m.mediaType === "audio") && !m.isRetracted && !!translationText.trim() && (!!bilingual || isForeignOriginal(translationText));
        const menu = (
            <ChatContextMenuSurface
                onPointerDown={e => e.stopPropagation()}
                ref={positionFloatingContextMenu}
                style={getContextMenuInitialStyle()}
                dataRole={m.role} className={m.mediaType === "audio" ? "chat-voice-action-menu" : undefined}>
                <div className="flex">
                    <button onClick={() => {
                        const text = m.content;
                        const fallbackCopy = () => {
                            const ta = document.createElement("textarea");
                            ta.value = text;
                            ta.style.cssText = "position:fixed;left:-9999px;top:-9999px;opacity:0";
                            document.body.appendChild(ta);
                            ta.focus();
                            ta.select();
                            try { document.execCommand("copy"); } catch {}
                            document.body.removeChild(ta);
                        };
                        if (navigator.clipboard?.writeText) {
                            navigator.clipboard.writeText(text).catch(fallbackCopy);
                        } else {
                            fallbackCopy();
                        }
                        setActiveMessageId(null);
                    }} className="ctx-menu-btn">复制</button>
                    <button onClick={() => (m.role === "assistant" ? handleEditResponseStart(m) : handleEditMessageStart(m))} className="ctx-menu-btn">
                        {isChatReplyPhoto(m) ? "编辑照片描述" : m.role === "assistant" && (m.mediaType === "audio" || m.rawResponseText || m.editableResponseText) ? "编辑回复" : "编辑"}
                    </button>
                    {m.mediaType === "audio" && <button className="ctx-menu-btn" onClick={()=>{const text=originalCallSpeech(m.mediaData?.label || m.content);setFavoriteVoice({kind:"message",sourceKey:`${session.id}:${storedMessageId}`,text,characterId:m.senderCharacterId || session.contactId,role:m.role === "user"?"user":"assistant",getAudio:()=>existingVoiceBlob(m.mediaData?.synthesizedFromText && m.mediaData.synthesizedFromText!==text ? undefined : m.mediaUrl)});setActiveMessageId(null);}}>收藏语音</button>}
                    {m.role === "assistant" && m.mediaType === "audio" && <button className="ctx-menu-btn" onClick={async()=>{setActiveMessageId(null);const stored=loadChatMessages(session.id).find(row=>row.id===storedMessageId);if(!stored)return;showChatToast("正在重新合成…");try{await regenerateChatVoice(stored,stored.senderCharacterId||session.contactId);const latest=loadChatMessages(session.id).find(row=>row.id===storedMessageId);if(latest){setMessages(prev=>prev.map(row=>row.id===storedMessageId?latest:row));showChatToast(latest.mediaData?.label===stored.mediaData?.label?"重新合成成功":"文字已修改，请按需重新合成");}}catch(error){showChatToast(`重新合成失败：${error instanceof Error?error.message:"请重试"}`);}}}>重新合成</button>}
                    {m.mediaType === "audio" && m.mediaData?.label && (
                        <button onClick={() => { const stored = loadChatMessages(session.id).find(row => row.id === storedMessageId); if (stored?.mediaType === "audio") { const mediaData = { ...stored.mediaData, voiceTextExpanded: !stored.mediaData?.voiceTextExpanded }; updateMessageMediaData(storedMessageId, mediaData); setMessages(prev => prev.map(row => row.id === storedMessageId ? { ...row, mediaData } : row)); } setActiveMessageId(null); }} className="ctx-menu-btn">转文字</button>
                    )}
                    {canTranslate && <button className="ctx-menu-btn" onClick={() => void retranslateChatMessage(storedMessageId)}>{bilingual ? "重新翻译" : "翻译"}</button>}
                    {m.role === "user" && (
                        <button onClick={() => handleRetractMessage(storedMessageId)} className="ctx-menu-btn">撤回消息</button>
                    )}
                    {m.role === "assistant" && m.mediaType !== "audio" && (
                        <button onClick={() => handleRetry(storedMessageId)} className="ctx-menu-btn">重回本段</button>
                    )}
                </div>
                <div className="flex">
                    {m.role === "assistant" && m.mediaType === "audio" && <button onClick={() => handleRetry(storedMessageId)} className="ctx-menu-btn">重回本段</button>}
                    {canQuoteChatMessage(m) && <button onClick={() => { setQuotingMessage(m); setActiveMessageId(null); }} className="ctx-menu-btn">引用</button>}
                    {options?.allowMultiSelect !== false && (
                        <button onClick={() => startMultiSelectFromMessage(m)} className="ctx-menu-btn">多选</button>
                    )}
                    <button onClick={() => handleDeleteMessage(storedMessageId)} className="ctx-menu-btn ctx-menu-btn-danger">删除</button>
                    <button onClick={() => handleDeleteMessagesFrom(storedMessageId)} className="ctx-menu-btn ctx-menu-btn-danger">删除以下</button>
                </div>
                {(() => {
                    // 聊天插件注册的消息操作菜单项
                    const pluginActions = getChatPluginRuntime().getMessageActions(m);
                    if (pluginActions.length === 0) return null;
                    return (
                        <div className="flex">
                            {pluginActions.map(action => (
                                <button
                                    key={`${action.pluginId}:${action.id}`}
                                    className="ctx-menu-btn"
                                    onClick={() => {
                                        getChatPluginRuntime().runMessageAction(action, m);
                                        setActiveMessageId(null);
                                    }}
                                >{action.label}</button>
                            ))}
                        </div>
                    );
                })()}
            </ChatContextMenuSurface>
        );
        return wrapperRef.current ? createPortal(menu, wrapperRef.current) : menu;
    };

    const renderDeleteOnlyContextMenu = (onDelete: () => void, onMultiSelect?: () => void, onArchive?: () => void) => {
        const menu = (
            <div
                onPointerDown={e => e.stopPropagation()}
                ref={positionFloatingContextMenu}
                style={getContextMenuInitialStyle()}
                className="ctx-menu chat-floating-ctx-menu flex py-[6px] px-0"
            >
                {onArchive && <button type="button" aria-label="归档通话" title="归档通话" className="ctx-menu-btn" onClick={e => { e.stopPropagation(); onArchive(); closeContextMenu(); }}><Archive size={17}/></button>}
                {onMultiSelect && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            onMultiSelect();
                        }}
                        className="ctx-menu-btn"
                    >多选</button>
                )}
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        onDelete();
                        closeContextMenu();
                    }}
                    className="ctx-menu-btn ctx-menu-btn-danger"
                >删除</button>
                <div data-menu-triangle className="ctx-menu-triangle absolute -top-[6px] w-0 h-0" />
            </div>
        );
        return wrapperRef.current ? createPortal(menu, wrapperRef.current) : menu;
    };

    const renderSystemContextMenu = (msg: ChatMessage) => {
        const storedMessageId = getStoredActionMessageId(msg);
        if (isSystemInstructionMessage(msg)) {
            const instructionMenu = (
                <div
                    onPointerDown={e => e.stopPropagation()}
                    ref={positionFloatingContextMenu}
                    style={getContextMenuInitialStyle()}
                    className="ctx-menu chat-floating-ctx-menu flex py-[6px] px-0"
                >
                    <button
                        onClick={() => {
                            copyTextToClipboard(msg.content);
                            closeContextMenu();
                        }}
                        className="ctx-menu-btn"
                    >复制</button>
                    <button
                        onClick={() => {
                            handleEditMessageStart(msg);
                        }}
                        className="ctx-menu-btn"
                    >编辑</button>
                    <button
                        onClick={() => {
                            handleDeleteMessage(storedMessageId);
                            closeContextMenu();
                        }}
                        className="ctx-menu-btn ctx-menu-btn-danger"
                    >删除</button>
                    <div data-menu-triangle className="ctx-menu-triangle absolute -top-[6px] w-0 h-0" />
                </div>
            );
            return wrapperRef.current ? createPortal(instructionMenu, wrapperRef.current) : instructionMenu;
        }

        const menu = (
            <div
                onPointerDown={e => e.stopPropagation()}
                ref={positionFloatingContextMenu}
                style={getContextMenuInitialStyle()}
                className="ctx-menu chat-floating-ctx-menu flex py-[6px] px-0"
            >
                <button
                    onClick={() => {
                        const text = msg.mediaType === "memory_write_request"
                            ? (msg.mediaData?.memoryContent || msg.content)
                            : msg.content;
                        copyTextToClipboard(text);
                        closeContextMenu();
                    }}
                    className="ctx-menu-btn"
                >复制</button>
                {(msg.rawResponseText || msg.responseBatchId || msg.editableResponseText) && (
                    <button
                        onClick={() => {
                            handleEditResponseStart(msg);
                        }}
                        className="ctx-menu-btn"
                    >编辑</button>
                )}
                <button
                    onClick={() => {
                        startMultiSelectFromMessage(msg);
                    }}
                    className="ctx-menu-btn"
                >多选</button>
                <button
                    onClick={() => {
                        handleDeleteMessage(storedMessageId);
                        closeContextMenu();
                    }}
                    className="ctx-menu-btn ctx-menu-btn-danger"
                >删除</button>
                <div data-menu-triangle className="ctx-menu-triangle absolute -top-[6px] w-0 h-0" />
            </div>
        );
        return wrapperRef.current ? createPortal(menu, wrapperRef.current) : menu;
    };

    // ── Voice call message grouping ──────────────────
    // Deduplicate messages (staggered timeouts + concurrent reloads can cause duplicates)
    const dedupedMessages = useMemo(() => {
        const seen = new Set<string>();
        return displayMessages.filter(m => {
            if (isReadingDiscussMessage(m)) return false;
            if (seen.has(m.id)) return false;
            seen.add(m.id);
            return true;
        });
    }, [displayMessages]);

    const projectedMessages = useMemo<RenderChatMessage[]>(() => {
        const batches = new Map<string, ChatMessage[]>();
        for (const msg of dedupedMessages) {
            if (msg.role !== "assistant" || !msg.responseBatchId || !msg.rawResponseText?.trim()) continue;
            const key = `${msg.responseRoundId || ""}\x1f${msg.responseBatchId}\x1f${msg.rawResponseText}`;
            const batch = batches.get(key) || [];
            batch.push(msg);
            batches.set(key, batch);
        }

        const projected: RenderChatMessage[] = [];
        const consumedBatchKeys = new Set<string>();
        for (const msg of dedupedMessages) {
            const batchKey = msg.role === "assistant" && msg.responseBatchId && msg.rawResponseText?.trim()
                ? `${msg.responseRoundId || ""}\x1f${msg.responseBatchId}\x1f${msg.rawResponseText}`
                : "";
            if (!batchKey) {
                projected.push(msg);
                continue;
            }
            if (consumedBatchKeys.has(batchKey)) continue;
            consumedBatchKeys.add(batchKey);

            const batch = batches.get(batchKey) || [msg];
            const raw = batch[0]?.rawResponseText?.trim();
            if (!raw) {
                projected.push(...batch);
                continue;
            }
            const displayRaw = renderDisplayText(raw, 2, false);
            if (displayRaw === raw) {
                projected.push(...batch);
                continue;
            }
            if(batch.some(m=>m.faceToFaceMode)){projected.push(...batch);continue;}
            const parsed = parseAIResponse(displayRaw, []);
            const parts = normalizeDisplayParts(parsed.parts);
            // 面板投影到第一条能显示它的消息上（拍一拍/通话留痕是系统小字，没有面板入口）
            const displayMetaIdx = parts.findIndex(canCarryFoldedPanel);
            const hasFoldedMetadata = (m: ChatMessage) => m.statusPanel || m.innerMonologue || m.reasoningText || m.stateValues?.length;
            const storedMeta = batch.find(hasFoldedMetadata);
            const storedDraftText = batch.find(m => m.recoveredDraftText)?.recoveredDraftText;
            let metaProjected = false;
            parts.forEach((part, index) => {
                const base = batch[Math.min(index, batch.length - 1)] || batch[0];
                if (!base) return;
                const sourceId = base.id;
                const id = index < batch.length ? sourceId : `${batch[0].id}__display_${index}`;
                const isMetaSlot = index === displayMetaIdx;
                const statusPanelHere = isMetaSlot ? (parsed.statusPanel || storedMeta?.statusPanel) : undefined;
                // 面板从 storedMeta 挪到了别的槽位，戳要跟着面板走：光靠 ...base 展开会取到
                // 槽位那条消息的戳（多半是空的），投影后状态栏就退回原生渲染了。
                const statusRegionModeHere = isMetaSlot && statusPanelHere
                    ? (storedMeta?.statusRegionMode ?? base.statusRegionMode)
                    : undefined;
                const innerMonologueHere = isMetaSlot ? (parsed.innerMonologue || storedMeta?.innerMonologue) : undefined;
                const reasoningTextHere = isMetaSlot ? storedMeta?.reasoningText : undefined;
                const isDraftSlot = isMetaSlot || (displayMetaIdx === -1 && !storedMeta && index === 0);
                const recoveredDraftTextHere = isDraftSlot ? storedDraftText : undefined;
                const stateValuesHere = isMetaSlot ? storedMeta?.stateValues : undefined;
                const freshStateValuesHere = isMetaSlot ? storedMeta?.freshStateValues : undefined;
                if (isMetaSlot && (statusPanelHere || innerMonologueHere || reasoningTextHere || recoveredDraftTextHere || stateValuesHere?.length)) {
                    metaProjected = true;
                }
                // 语音条的 mediaData 里存着播放必需的状态（synthesizedFromText/voiceDuration），
                // 直接用重解析结果整体替换会把它们丢掉，导致气泡永远判定"待重合成"而点不响。
                // 双方都是语音条时按存储值打底、重解析字段覆盖。
                const mediaData = part.mediaType === "audio" && base.mediaType === "audio" && base.mediaData
                    ? { ...base.mediaData, ...part.mediaData, ...(base.mediaData.voiceTextEdited ? { label: base.mediaData.label } : {}) }
                    : part.mediaType === "quote" && base.mediaType === "quote" ? {...part.mediaData,...base.mediaData} : part.mediaData;
                projected.push({
                    ...base,
                    id,
                    content: part.content,
                    mediaType: part.mediaType,
                    mediaData,
                    statusPanel: statusPanelHere,
                    statusRegionMode: statusRegionModeHere,
                    innerMonologue: innerMonologueHere,
                    reasoningText: reasoningTextHere,
                    recoveredDraftText: recoveredDraftTextHere,
                    stateValues: stateValuesHere,
                    freshStateValues: freshStateValuesHere,
                    displayProjected: true,
                    displaySourceId: sourceId,
                });
            });
            // 投影后没有任何消息驮面板（比如整段只剩拍一拍/通话留痕）→ 补一条空投影消息
            if (!metaProjected && storedMeta) {
                projected.push({
                    ...storedMeta,
                    id: `${batch[0].id}__display_meta`,
                    content: "",
                    mediaType: undefined,
                    mediaData: undefined,
                    recoveredDraftText: storedDraftText,
                    displayProjected: true,
                    displaySourceId: storedMeta.id,
                });
            }
        }
        return projected;
    }, [dedupedMessages, normalizeDisplayParts, renderDisplayText]);

    // Build a map: startMsgId → { startIdx, endIdx, duration }
    // and a set of all message indices that belong to a voice call group
    const voiceCallGroups = useMemo(() => {
        const groups: { startId: string; startIdx: number; endIdx: number; duration: string; callType: "voice" | "video"; callId?: string; manualId?: string; messageIds?: string[] }[] = [];
        const memberSet = new Set<number>();

        let i = 0;
        while (i < projectedMessages.length) {
            const msg = projectedMessages[i];
            if (msg.mediaData?.callEvent === "start" && msg.mediaData.callId) {
                const callId=msg.mediaData.callId;
                const endIdx=projectedMessages.findIndex((item,index)=>index>i && item.mediaData?.callId===callId && item.mediaData.callEvent==="end");
                if(endIdx>i){groups.push({startId:msg.id,startIdx:i,endIdx,duration:projectedMessages[endIdx].mediaData?.callDuration || "",callType:msg.mediaData.callType || "voice",callId});for(let k=i;k<=endIdx;k++){if(projectedMessages[k].mediaData?.callId===callId)memberSet.add(k);}i++;continue;}
            }
            if (uiRole(msg) !== "system") { i++; continue; }
            // Detect call START precisely: "发起了语音通话" / "发起了视频通话"
            const isVoiceStart = /发起了群?语音通话/.test(msg.content);
            const isVideoStart = /发起了群?视频通话/.test(msg.content);
            if (isVoiceStart || isVideoStart) {
                const callType = isVideoStart ? "video" : "voice";
                const kw = isVideoStart ? "视频通话" : "语音通话";
                let endIdx = -1;
                let duration = "";
                for (let j = i + 1; j < projectedMessages.length; j++) {
                    if (uiRole(projectedMessages[j]) !== "system") continue;
                    const c = projectedMessages[j].content;
                    // Another call start → separate call, stop
                    if (/发起了群?(?:语音|视频)通话/.test(c)) break;
                    // Call end: 挂断/拒绝/取消（兼容"群语音通话"/"群视频通话"）
                    if (c.includes(`${kw}已结束`) || c.includes(`挂断了${kw}`) || c.includes(`挂断了群${kw}`) || c.includes(`拒绝了${kw}`) || c.includes(`拒绝了群${kw}`) || c.includes(`取消了${kw}`) || c.includes(`取消了群${kw}`)) {
                        endIdx = j;
                        const match = c.match(/时长\s*(\d+:\d+)/);
                        duration = projectedMessages[j].mediaData?.callDuration || (match ? match[1] : "");
                        break;
                    }
                }
                if (endIdx > i) {
                    groups.push({ startId: msg.id, startIdx: i, endIdx, duration, callType });
                    for (let k = i; k <= endIdx; k++) memberSet.add(k);
                    i = endIdx + 1;
                    continue;
                }
            }
            i++;
        }
        for(const manual of manualGroups.filter(g=>g.sessionId===session.id)){
            const ids=new Set(manual.messageIds);
            const indices=projectedMessages.flatMap((m,index)=>ids.has(m.displaySourceId || m.id)?[index]:[]);
            if(!indices.length)continue;
            for(let g=groups.length-1;g>=0;g--)if(projectedMessages.slice(groups[g].startIdx,groups[g].endIdx+1).some(m=>ids.has(m.displaySourceId||m.id)))groups.splice(g,1);
            groups.push({startId:manual.id,startIdx:indices[0],endIdx:indices[indices.length-1],duration:manual.duration,callType:manual.callType,manualId:manual.id,messageIds:manual.messageIds});
        }
        memberSet.clear();
        for(const group of groups)for(let k=group.startIdx;k<=group.endIdx;k++){
            const item=projectedMessages[k];
            if(group.messageIds ? group.messageIds.includes(item.displaySourceId||item.id) : !group.callId || item.mediaData?.callId===group.callId)memberSet.add(k);
        }
        return { groups, memberSet };
    }, [projectedMessages,manualGroups,session.id]);

    useLayoutEffect(() => {
        const pendingJump = pendingSearchJumpRef.current;
        const container = scrollRef.current;
        if (!pendingJump || !container || offlineMode) return;

        const jumpIds = [pendingJump.messageId, pendingJump.fallbackMessageId].filter((id): id is string => !!id);
        for (const id of jumpIds) {
            const exactIndex = projectedMessages.findIndex(message => message.id === id);
            const index = exactIndex >= 0 ? exactIndex : projectedMessages.findIndex(message => message.displaySourceId === id);
            const row = projectedMessages[index];
            const callGroup = voiceCallGroups.memberSet.has(index)
                ? voiceCallGroups.groups.find(group => group.startIdx <= index && index <= group.endIdx &&
                    (group.messageIds ? group.messageIds.includes(row.displaySourceId || row.id) : !group.callId || row.mediaData?.callId === group.callId))
                : undefined;

            const targetId = row?.id ?? id;
            if (callGroup && !expandedVoiceCallIds.has(callGroup.startId)) {
                if (searchCallPreview?.callStartId !== callGroup.startId || searchCallPreview.messageId !== targetId) {
                    // Mount only a small slice around a search result, even for very long calls.
                    // Keep the request pending so centering runs after the slice is rendered.
                    setSearchCallPreview({ callStartId: callGroup.startId, messageId: targetId });
                    return;
                }
            } else if (searchCallPreview) {
                // Discard the old temporary slice before measuring unrelated targets.
                setSearchCallPreview(null);
                return;
            }

            const target = document.getElementById(`message-${targetId}`);
            if (target instanceof HTMLElement && container.contains(target)) {
                pendingSearchJumpRef.current = null;
                scrollElementWithinContainer(container, target, { behavior: callGroup ? "instant" : "smooth", block: "center" });
                return;
            }
        }
        pendingSearchJumpRef.current = null;
    }, [projectedMessages, voiceCallGroups, expandedVoiceCallIds, searchCallPreview, offlineMode]);

    // Reuse date and batch grouping in single and group chat. A photo deck has
    // one visible representative even though its pictures are stored separately.
    const displayGroups = useMemo(() => {
        const visible: ChatMessage[] = [];
        let previousPhoto: ChatMessage | null = null;
        projectedMessages.forEach((message, index) => {
            if (voiceCallGroups.memberSet.has(index) &&
                !voiceCallGroups.groups.some(group => group.startIdx === index)) return;
            if (isHiddenChatFlowMessage(message, getMessageDisplayContent(message))) return;
            const isPhoto = message.mediaType === "image" ||
                (message.mediaType === "media_file" && message.mediaData?.fileType === "image");
            const photoKey = isPhoto && (message.mediaData?.photoBatchId ||
                (message.role === "assistant" ? message.responseBatchId : undefined));
            const previousPhotoKey = previousPhoto && (previousPhoto.mediaData?.photoBatchId ||
                (previousPhoto.role === "assistant" ? previousPhoto.responseBatchId : undefined));
            if (photoKey && previousPhotoKey === photoKey && previousPhoto?.role === message.role &&
                previousPhoto.senderCharacterId === message.senderCharacterId) return;
            visible.push(message);
            previousPhoto = isPhoto ? message : null;
        });
        // Both layouts use the same day dividers and batch clocks. Only the
        // skin uses batch boundaries to determine consecutive row styling.
        const timing = buildKktDisplayGroups(visible, !!session.isGroup);
        const assistantTurns = new Set<string>();
        const consecutive = new Set<string>();
        const spaced = new Set<string>();
        for (let i = 1; i < visible.length; i++) {
            const previous = visible[i - 1];
            const current = visible[i];
            const role = uiRole(current);
            const sameRole = uiRole(previous) === role;
            const previousGroup = timing.byId.get(previous.id);
            // Match the visible clock boundary even for replies less than a minute apart.
            if (!session.isGroup && sameRole && role === "assistant" && !timing.dateStarts.has(current.id)
                && previousGroup?.lastId === previous.id && timing.byId.get(current.id)?.firstId === current.id) {
                assistantTurns.add(current.id);
            }
            if (kakao) continue;
            if (sameRole && role !== "system"
                && (!session.isGroup || previous.senderCharacterId === current.senderCharacterId)
                && new Date(current.createdAt).getTime() - new Date(previous.createdAt).getTime() <= 60_000) {
                consecutive.add(current.id);
            }
            if (!consecutive.has(current.id) || previousGroup?.lastId === previous.id) {
                spaced.add(current.id);
            }
        }
        return { ...timing, consecutive, spaced, assistantTurns };
    }, [getMessageDisplayContent, projectedMessages, session.isGroup, voiceCallGroups, kakao]);

    const getSelectableStoredMessageId = useCallback((msg: RenderChatMessage): string | null => {
        const id = msg.displaySourceId || msg.id;
        if (!id || id.startsWith("vc-") || isTransientMessage(id)) return null;
        return id;
    }, []);

    const visibleSelectableMessageIds = useMemo(() => {
        const ids: string[] = [];
        const seen = new Set<string>();
        projectedMessages.forEach((msg, idx) => {
            if (voiceCallGroups.memberSet.has(idx)) return;
            const storedId = getSelectableStoredMessageId(msg);
            if (!storedId || seen.has(storedId)) return;
            const displayContent = getMessageDisplayContent(msg);
            if (isHiddenChatFlowMessage(msg, displayContent)) return;
            seen.add(storedId);
            ids.push(storedId);
        });
        return ids;
    }, [getMessageDisplayContent, getSelectableStoredMessageId, projectedMessages, voiceCallGroups.memberSet]);

    const openForwardPicker = () => {
        try {
            const pickedPhotos=projectedMessages.filter(msg=>selectedMessageIds.has(msg.displaySourceId||msg.id)&&(msg.mediaType==="image"||msg.mediaType==="media_file"&&msg.mediaData?.fileType==="image"));
            const rows = projectedMessages.filter(msg=>selectedMessageIds.has(msg.displaySourceId || msg.id)||pickedPhotos.some(photo=>msg.role===photo.role&&msg.senderCharacterId===photo.senderCharacterId&&(msg.mediaType==="image"||msg.mediaType==="media_file"&&msg.mediaData?.fileType==="image")&&Boolean(photo.mediaData?.photoBatchId&&photo.mediaData.photoBatchId===msg.mediaData?.photoBatchId || photo.responseBatchId&&photo.responseBatchId===msg.responseBatchId)))
                .filter(msg=>!isHiddenChatFlowMessage(msg,getMessageDisplayContent(msg)))
                .map(msg=>{
                    if(msg.mediaType!=="sticker"||msg.mediaData?.stickerUrl)return {...msg,content:getMessageDisplayContent(msg)};
                    const label=msg.mediaData?.label||"";
                    const custom=findCustomStickerByName(msg.senderCharacterId||session.contactId,label);
                    const stickerUrl=custom?.externalUrl||custom?.assetId||findStickerByName(label)?.stickerUrl;
                    return {...msg,content:getMessageDisplayContent(msg),mediaData:{...msg.mediaData,stickerUrl}};
                });
            const record=createForwardedChatRecord(rows, session.isGroup ? session.groupName || "群聊" : character?resolveChatCharacterDisplayName(character):quoteCharacterName, msg=>{
                const user=msg.role==="user";
                const char=msg.senderCharacterId ? groupCharMap.get(msg.senderCharacterId) : character;
                const name=user?getSavedMomentsScreenName()||userIdentity?.name||"我":char?resolveChatCharacterDisplayName(char):msg.senderName||"群成员";
                return {name,avatar:user?effectiveUserAvatar:char?resolveChatCharacterAvatar(char):chatAvatar};
            });
            setForwardSearch("");setForwardDraft(record);
        } catch(error) { showChatToast(error instanceof Error ? error.message : "暂时无法转发"); }
    };
    const forwardToSession = (target: ChatSession) => {
        if(!forwardDraft||forwardSending)return;
        const current=loadChatSessions().find(row=>row.id===target.id);
        if(!current||current.isSpectator)return showChatToast("无法向该会话发送消息");
        const muteUntil=current.groupMutes?.[GROUP_SELF_KEY];
        if(muteUntil&&new Date(muteUntil).getTime()>Date.now())return showChatToast("你在该群中暂时被禁言");
        setForwardSending(true);
        try {
            pushChatMessage({sessionId:current.id,role:"user",mediaType:"chat_record",content:forwardedChatPrompt(forwardDraft),mediaData:{forwardRecord:JSON.parse(JSON.stringify(forwardDraft))}});
            setForwardDraft(null);cancelMultiSelect();showChatToast("聊天记录已转发");
            if(current.id===session.id){syncMessagesFromStorage();setPendingGenerate(true);}
        } catch(error){showChatToast(error instanceof Error?error.message:"转发失败，请重试");}
        finally {setForwardSending(false);}
    };

    const multiDeleteTargetIds = useMemo(() => {
        if (selectedMessageIds.size === 0) return [];
        const storedMessages = loadChatMessages(session.id);
        const storedIndexById = new Map(storedMessages.map((msg, index) => [msg.id, index]));
        const targets = new Set<string>();

        selectedMessageIds.forEach(id => {
            if (storedIndexById.has(id)) targets.add(id);
        });

        for (let i = 0; i < visibleSelectableMessageIds.length - 1; i += 1) {
            const leftId = visibleSelectableMessageIds[i];
            const rightId = visibleSelectableMessageIds[i + 1];
            if (!selectedMessageIds.has(leftId) || !selectedMessageIds.has(rightId)) continue;

            const leftIndex = storedIndexById.get(leftId);
            const rightIndex = storedIndexById.get(rightId);
            if (leftIndex === undefined || rightIndex === undefined || rightIndex <= leftIndex) continue;

            for (let storedIndex = leftIndex + 1; storedIndex < rightIndex; storedIndex += 1) {
                targets.add(storedMessages[storedIndex].id);
            }
        }

        return [...targets];
    }, [selectedMessageIds, session.id, visibleSelectableMessageIds]);

    const cancelMultiSelect = useCallback(() => {
        setIsMultiSelectMode(false);
        setSelectedMessageIds(new Set());
        setShowConfirmMultiDelete(false);
    }, []);

    const toggleMultiSelectedMessage = useCallback((messageId: string) => {
        setSelectedMessageIds(prev => {
            const next = new Set(prev);
            if (next.has(messageId)) next.delete(messageId);
            else next.add(messageId);
            return next;
        });
    }, []);

    const startMultiSelectFromMessage = useCallback((msg: RenderChatMessage) => {
        const storedId = getSelectableStoredMessageId(msg);
        if (!storedId) return;
        closeContextMenu();
        setShowEmojiPanel(false);
        setShowStickerPanel(false);
        setShowPlusMenu(false);
        setIsMultiSelectMode(true);
        setSelectedMessageIds(new Set([storedId]));
    }, [getSelectableStoredMessageId]);

    const confirmMultiDelete = useCallback(() => {
        if (multiDeleteTargetIds.length === 0) {
            showChatToast("请选择要删除的消息");
            return;
        }
        setShowConfirmMultiDelete(true);
    }, [multiDeleteTargetIds.length]);

    const handleMultiDeleteConfirmed = () => {
        const targetIds = new Set(multiDeleteTargetIds);
        const targetMessages = loadChatMessages(session.id).filter(msg => targetIds.has(msg.id));
        setShowConfirmMultiDelete(false);
        void deleteLocalMessages(targetMessages, () => {
            const deletedCount = deleteChatMessagesByIds(session.id, multiDeleteTargetIds);
            syncMessagesFromStorage();
            cancelMultiSelect();
            if (deletedCount > 0) showChatToast(`已删除 ${deletedCount} 条历史`);
        });
    };

    /* Settings panel is rendered as an overlay (not early return) to preserve chat scroll position */

    const jumpToStoredMessage = useCallback((messageId: string) => {
        const allMsgs = loadChatMessages(session.id);
        const targetIndex = allMsgs.findIndex(msg => msg.id === messageId);
        if (targetIndex < 0) return;

        let nextCount = Math.min(INITIAL_LOAD, allMsgs.length);
        while (allMsgs.length - nextCount > targetIndex) {
            nextCount = Math.min(allMsgs.length, nextCount + LOAD_MORE_COUNT);
        }
        const computedStartIndex = Math.max(0, allMsgs.length - nextCount);
        const currentFirstVisibleId = visibleMessagesRef.current.find(msg => !isTransientMessage(msg))?.id;
        const currentStartIndex = currentFirstVisibleId
            ? allMsgs.findIndex(msg => msg.id === currentFirstVisibleId)
            : -1;
        const startIndex = callSafeWindowStart(allMsgs,currentStartIndex >= 0
            ? Math.min(computedStartIndex, currentStartIndex)
            : computedStartIndex);
        const nextMessages = allMsgs.slice(startIndex);
        const targetMsg = allMsgs[targetIndex];
        const batchKey = targetMsg?.role === "assistant" && targetMsg.responseBatchId && targetMsg.rawResponseText?.trim()
            ? `${targetMsg.responseRoundId || ""}\x1f${targetMsg.responseBatchId}\x1f${targetMsg.rawResponseText}`
            : "";
        const fallbackMessageId = batchKey
            ? nextMessages.find(msg => (
                msg.role === "assistant" &&
                msg.responseBatchId &&
                msg.rawResponseText?.trim() &&
                `${msg.responseRoundId || ""}\x1f${msg.responseBatchId}\x1f${msg.rawResponseText}` === batchKey
            ))?.id
            : undefined;

        stopLoadMoreAnchorTracking();
        loadMoreScrollRestoreRef.current = null;
        loadingMoreRef.current = false;
        initialScrollVersionRef.current += 1;
        needsInitialScrollRef.current = false;
        scrollToLatestAfterSearchRef.current = false;
        searchBrowsingSessionRef.current = session.id;
        searchNavigationStartedAtRef.current = performance.now();
        pendingSearchJumpRef.current = {
            messageId,
            ...(fallbackMessageId && fallbackMessageId !== messageId ? { fallbackMessageId } : {}),
        };

        const nextHasMore = startIndex > 0;
        visibleMessagesRef.current = nextMessages;
        hasMoreRef.current = nextHasMore;
        setHasMore(nextHasMore);
        setMessages(nextMessages);
    }, [session.id, stopLoadMoreAnchorTracking]);

    // Shared handler: reload messages + re-trigger scroll-to-bottom after call ends
    const returnFromCall = (hide: () => void) => {
        if(!session.isGroup)finishOpenCall(session.id,showVideoCall?"video":"voice","");
        hide();
        setCallMinimized(false);
        needsInitialScrollRef.current = true;
        prevMsgCountRef.current = 0;
        syncMessagesFromStorage();
    };

    const editingPhotoDescription = editingMessage?.mediaType === "image" || editingMessage?.mediaType === "media_file" && editingMessage.mediaData?.fileType === "image";
    const editingSystemInstruction = editingMessage ? isSystemInstructionMessage(editingMessage) : false;

    // 单聊语音/视频通话改为在下方主返回内联渲染（而非提前 return），
    // 这样缩小为悬浮窗时聊天页与通话组件可以同时挂载，通话状态（计时/字幕）不会丢失。

    const OfflineComposer = OfflineTextInputBar;
    const offlineImageRecent=offlineTurns.flatMap((turn,index)=>[
      ...(turn.userContent.trim()?[{turnId:turn.id,role:"user" as const,label:`#${index*2+1} · 我的内容${turn.userImage?"（替换图片）":""}`}]:[]),
      ...(turn.assistantContent.trim()?[{turnId:turn.id,role:"assistant" as const,label:`#${index*2+2} · 角色内容${turn.assistantImage?"（替换图片）":""}`}]:[])
    ]).slice(-30).reverse();
    const setOfflineImage=(target:{turnId:string;role:"user"|"assistant"},image:ChatOfflineImage)=>{
      if(target.turnId==="__next__") {setPendingOfflineImage({...image,targetRole:target.role});return;}
      const field=target.role==="user"?"userImage":"assistantImage";
      const updated=updateChatOfflineTurn(session.id,target.turnId,{[field]:image});
      if(updated){setOfflineTurns(previous=>previous.map(turn=>turn.id===target.turnId?updated:turn));}
    };
    const offlineFooter = (turn: ChatOfflineTurn, role: "user" | "assistant", index: number, text: string) => <div className="offline-card-footer" style={{flexWrap:"wrap"}} onPointerDown={e => e.stopPropagation()}>
        <span title="记录时间；故事时间可通过时钟单独调整">#{index} · {offlineTextCount(text)}字 · {formatChatUiTime(turn.createdAt)}</span>
        <div style={{flexWrap:"wrap",justifyContent:"flex-end"}}>{role === "assistant" ? <OfflineSceneClock sessionId={session.id} disabled={isOfflineGenerating || offlineSceneBusy} /> : null}
        <button type="button" aria-label="为此条线下内容配图" title="配图" disabled={isOfflineGenerating || offlineSceneBusy} onClick={()=>{setOfflineImageTarget({turnId:turn.id,role});setOfflineImageDialog(true);}}><ImagePlus size={15}/></button>
        <button type="button" aria-label={role === "user" ? "编辑我的线下内容" : "编辑角色线下内容"} disabled={isOfflineGenerating || offlineSceneBusy} onClick={() => handleOfflineEditStart(turn, role)}><Pencil size={15} /></button>
        {(role === "assistant" || !turn.assistantContent.trim()) ? <button type="button" aria-label="重回线下回复" title="重回整段回复" disabled={isOfflineGenerating || offlineSceneBusy} onClick={() => void handleOfflineRetryFrom(turn.id)}><RotateCcw size={15}/></button> : null}
        {role === "assistant" && (offlineReplyVersions[turn.id]?.versions.length || 0)>1 ? <button type="button" aria-label="选择线下回复版本" title="回复版本" disabled={isOfflineGenerating || offlineSceneBusy} onClick={()=>setOfflineVersionTarget(turn.id)}><History size={15}/></button> : null}
        <button type="button" aria-label={role === "user" ? "删除我的线下内容" : "删除角色线下内容"} disabled={isOfflineGenerating || offlineSceneBusy} onClick={() => {
            if (!window.confirm("删除这条线下内容？")) return;
            const next = offlineTurns.map(item => item.id === turn.id ? { ...item, ...(role === "user" ? { userContent: "" } : { assistantContent: "", rawText: "", reasoningText: "", thinkingText: "" }), summary: "" } : item).filter(item => item.userContent.trim() || item.assistantContent.trim());
            saveChatOfflineTurns(session.id, next); setOfflineTurns(next);
        }}><Trash2 size={15} /></button></div>
    </div>;

    // Replacing a card creates a fresh image revision. Edits of an existing card preserve its original prompt.
    const createOfflineImage=(target:{turnId:string;role:"user"|"assistant"},image:ChatOfflineImage)=>{
      setOfflineImage(target,{...image,id:`image_${Date.now()}_${Math.random().toString(36).slice(2,7)}`});
    };
    const chatRoomBackgroundStyle = bgImageResolved ? {
        backgroundColor: "#fff",
        backgroundImage: `url(${bgImageResolved})`,
        backgroundPosition: "center",
        backgroundSize: "cover",
        backgroundRepeat: "no-repeat",
    } : undefined;

    return (
        <div ref={wrapperRef} className={`session-${session.id} chat-room-wrapper page-shell inset-0 flex flex-col z-20`} data-chat-kakao-skin={kakaoQuoteSkin || undefined} data-chat-default-spacing={defaultChatSpacing && !kakaoQuoteSkin || undefined} style={chatRoomBackgroundStyle} data-reply-editor-open={replyEditorOpen ? "" : undefined} data-offline-mode={offlineMode ? "true" : "false"} data-offline-notes={offlineMode ? "true" : undefined} {...(bgLoading ? { "data-loading": "" } : {})} {...(bgImageResolved ? { "data-has-bg-image": "" } : {})} {...(showSettings ? { "data-settings-open": "" } : {})}>
            {/* Use exactly one room stylesheet. Homepage appearance remains separate. */}
            {effectiveChatCSS && (
                <SessionCustomCSS css={effectiveChatCSS} scope={`.session-${session.id}`} transientImports importsEnabled={isActive} />
            )}

            {/* 全屏特效层（表情雨/礼花），不拦截任何触摸操作 */}
            {/* Fullscreen emoji effects retired; chat text and stickers remain. */}
            {/* Header */}
            <header className="page-header chat-room-main-pane" data-ui="header">
                <div className="page-header-safe-area" />
                <div className="page-header-content">
                    <button className="page-back-btn" type="button" onClick={onBack} aria-label="返回">
                        <ChevronLeft size={24} strokeWidth={1.5} />
                    </button>
                    <span className="page-title" style={{ position: 'relative' }}>
                        {offlineMode ? "线下 · " : ""}
                        {session.isGroup
                            ? `${session.groupName || "群聊"}(${(session.participantIds?.length || 0) + (session.isSpectator ? 0 : 1)})`
                            : (chatContactDisplayName(session.contactId, session) || chatDisplayName)}
                        {(isGenerating || isOfflineGenerating) && (
                            <span className="chat-typing-indicator">
                                {offlineMode ? "线下生成中" : "对方正在输入"}<span className="chat-typing-dots"><i/><i/><i/></span>
                            </span>
                        )}
                    </span>
                    <span className="page-header-right">
                        {offlineMode ? <>
                            <button className="page-back-btn" type="button" aria-label="归档本次" disabled={isOfflineGenerating || offlineSceneBusy} onClick={e => requestOfflineSceneAction(e.currentTarget, "archive")}><Share size={21} /></button>
                            <button className="page-back-btn" type="button" aria-label="往期归档" disabled={isOfflineGenerating || offlineSceneBusy} onClick={e => requestOfflineSceneAction(e.currentTarget, "history")}><List size={21} /></button>
                        </> : null}
                        <button className="page-back-btn" type="button" onClick={() => setShowSettings(true)} aria-label="更多">
                            <MoreHorizontal size={22} strokeWidth={1.5} />
                        </button>
                    </span>
                </div>
            </header>
            <ChatPluginSlot
                name="chat.header"
                slotProps={{ sessionId: session.id, isGroup: !!session.isGroup }}
                className="chat-plugin-header chat-room-main-pane"
            />

            {/* Message List */}
            <div
                ref={scrollRef}
                className="page-body chat-room-main-pane flex flex-col gap-4 chat-scroll-anchored"
                onScroll={(e) => {
                    if (activeMessageId || activeOfflineTarget) closeContextMenu();
                }}
                onPointerDown={(e) => {
                    if (activeMessageId || activeOfflineTarget) closeContextMenu();
                    if (showEmojiPanel) setShowEmojiPanel(false);
                    if (showStickerPanel) setShowStickerPanel(false);
                    if (showPlusMenu) setShowPlusMenu(false);
                }}
            >
                {offlineMode && (
                    <div className="chat-offline-body">
                        {<OfflineSceneControls key={session.id} session={session} turnCount={offlineTurns.length} generating={isOfflineGenerating}
                            getContainer={() => wrapperRef.current} onBusyChange={setOfflineSceneBusy} userName={quoteUserName} characterName={session.isGroup ? session.groupName || "群聊" : chatContactDisplayName(session.contactId, session) || chatDisplayName}
                            onArchived={() => { setOfflineTurns(loadChatOfflineTurns(session.id)); setOfflineVisibleCount(OFFLINE_INITIAL_LOAD); offlineTextInputRef.current?.clear(); setOfflineMode(false); kvSet(CHAT_OFFLINE_MODE_PREFIX + session.id, "0"); showChatToast("已归档并加入短期记忆，可在记忆中提炼为长期；下次线下开启新一场。"); }} />}
                        {offlineTurns.length === 0 && !pendingOfflineUserText ? (
                            <div className="chat-offline-empty">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0Z" /><circle cx="12" cy="10" r="3" /></svg>
                                线下模式
                            </div>
                        ) : null}
                        {hasMoreOfflineTurns && (
                            <button
                                type="button"
                                className="chat-sys-msg chat-load-more-button"
                                onClick={loadMoreOfflineTurns}
                            >
                                <span>查看更多线下记录</span>
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="18 15 12 9 6 15" />
                                </svg>
                            </button>
                        )}
                        {visibleOfflineTurns.map((turn) => {
                            const offlineDisplay = offlineDisplayByTurnId.get(turn.id) ?? getOfflineDisplayText(turn);
                            const assistantHasHtmlPreview = hasOfflineHtmlPreview(offlineDisplay.assistantContent);
                            return (
                            <Fragment key={turn.id}>
                            
                            <div className="chat-offline-turn">
                                <div className="chat-offline-entry" data-role="user" data-offline-hit={offlineHit?.turnId === turn.id && offlineHit?.role === "user" || undefined} style={offlineDisplay.userContent.trim() ? undefined : { display: "none" }}>
                                    {/* 头像占位：默认 display:none（见 chat.css），供自定义 CSS 显示 */}
                                    <div className="chat-offline-avatar" aria-hidden="true">
                                        {effectiveUserAvatar ? <img src={effectiveUserAvatar} alt="" /> : <User size={18} color="var(--c-text)" />}
                                    </div>
                                    <div className="chat-offline-label">{quoteUserName}</div>
                                    <div
                                        className="chat-offline-text"
                                        onPointerDown={(e) => { e.stopPropagation(); handleOfflinePointerDown(e, { turnId: turn.id, role: "user" }); }}
                                        onPointerUp={(e) => handleMessagePointerUp(e)}
                                        onPointerCancel={handleMessagePointerCancel}
                                        onPointerLeave={handleMessagePointerCancel}
                                        onPointerMove={handleMessagePointerMove}
                                        onContextMenu={(e) => { e.preventDefault(); openOfflineContextMenu({ turnId: turn.id, role: "user" }, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                        {...(activeOfflineTarget?.turnId === turn.id && activeOfflineTarget.role === "user" ? { "data-active": "" } : {})}
                                    >
                                        {activeOfflineTarget?.turnId === turn.id && activeOfflineTarget.role === "user" && renderOfflineContextMenu(turn, "user")}
                                        <OfflineDialogueText text={offlineDisplay.userContent} role="user" characterId={session.contactId} speakers={offlineSpeakers} defaultExpanded={session.collapseBilingualTranslation === false} />
                                    </div>
                                    {turn.userImage&&<OfflineImageAttachment image={turn.userImage} turnId={turn.id} role="user" characterId={session.contactId} onChange={image=>setOfflineImage({turnId:turn.id,role:"user"},image)}/>}
                                    {offlineFooter(turn, "user", (offlineTurns.indexOf(turn) * 2) + 1, turn.userContent)}
                                </div>
                                <div className="chat-offline-entry" data-role="assistant" data-offline-hit={offlineHit?.turnId === turn.id && offlineHit?.role === "assistant" || undefined} style={offlineDisplay.assistantContent.trim() ? undefined : { display: "none" }}>
                                    {/* 头像占位：默认 display:none（见 chat.css），供自定义 CSS 显示 */}
                                    <div className="chat-offline-avatar" aria-hidden="true">
                                        {chatAvatar ? <img src={chatAvatar} alt="" /> : <ChatFallbackAvatar />}
                                    </div>
                                    <div className="chat-offline-label-row">
                                        <div className="chat-offline-label">{session.isGroup ? (session.groupName || "群聊") : (chatContactDisplayName(session.contactId, session) || chatDisplayName || "对方")}</div>
                                        {assistantHasHtmlPreview ? (
                                            <button
                                                type="button"
                                                className="chat-offline-menu-trigger"
                                                aria-label="线下回复操作"
                                                title="线下回复操作"
                                                onPointerDown={(e) => {
                                                    e.stopPropagation();
                                                    handleMessagePointerCancel();
                                                }}
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    openOfflineContextMenu({ turnId: turn.id, role: "assistant" }, bubbleContextAnchor(e.currentTarget as HTMLElement));
                                                }}
                                            >
                                                <MoreHorizontal size={16} strokeWidth={2} />
                                            </button>
                                        ) : null}
                                    </div>
                                    {/* 思维链触发条（线下模式，Claude app 风格）：优先展示预设格式 <thinking> 解析结果，缺省回退模型 API 原生思考 */}
                                    {(turn.thinkingText || turn.reasoningText) && (
                                        <button
                                            type="button"
                                            className="chat-reasoning-trigger"
                                            onClick={(e) => { e.stopPropagation(); setReasoningSheet({ reasoningText: turn.thinkingText || turn.reasoningText }); }}
                                            aria-label="查看思考过程"
                                        >
                                            <Clock size={13} strokeWidth={1.8} className="chat-reasoning-trigger-icon" />
                                            <span className="chat-reasoning-trigger-text">{reasoningPreviewLine(turn.thinkingText || turn.reasoningText || "")}</span>
                                            <ChevronRight size={14} strokeWidth={1.8} className="chat-reasoning-trigger-icon" />
                                        </button>
                                    )}
                                    <div
                                        className="chat-offline-text"
                                        onPointerDown={(e) => { e.stopPropagation(); handleOfflinePointerDown(e, { turnId: turn.id, role: "assistant" }); }}
                                        onPointerUp={(e) => handleMessagePointerUp(e)}
                                        onPointerCancel={handleMessagePointerCancel}
                                        onPointerLeave={handleMessagePointerCancel}
                                        onPointerMove={handleMessagePointerMove}
                                        onContextMenu={(e) => { e.preventDefault(); openOfflineContextMenu({ turnId: turn.id, role: "assistant" }, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                        {...(activeOfflineTarget?.turnId === turn.id && activeOfflineTarget.role === "assistant" ? { "data-active": "" } : {})}
                                    >
                                        {activeOfflineTarget?.turnId === turn.id && activeOfflineTarget.role === "assistant" && renderOfflineContextMenu(turn, "assistant")}
                                        <OfflineDialogueText text={offlineDisplay.assistantContent} role="assistant" characterId={session.contactId} speakers={offlineSpeakers} defaultExpanded={session.collapseBilingualTranslation === false} />
                                    </div>
                                    {turn.assistantImage&&<OfflineImageAttachment image={turn.assistantImage} turnId={turn.id} role="assistant" characterId={session.contactId} onChange={image=>setOfflineImage({turnId:turn.id,role:"assistant"},image)}/>}
                                    {offlineFooter(turn, "assistant", (offlineTurns.indexOf(turn) * 2) + 2, offlineDisplay.cardContent)}
                                </div>
                            </div>
                            </Fragment>
                            );
                        })}
                        {(pendingOfflineUserText || isOfflineGenerating) && (
                            <div className="chat-offline-turn">
                                <div className="chat-offline-entry" data-role="user" style={pendingOfflineUserText ? undefined : { display: "none" }}>
                                    {/* 头像占位：默认 display:none（见 chat.css），供自定义 CSS 显示 */}
                                    <div className="chat-offline-avatar" aria-hidden="true">
                                        {effectiveUserAvatar ? <img src={effectiveUserAvatar} alt="" /> : <User size={18} color="var(--c-text)" />}
                                    </div>
                                    <div className="chat-offline-label">{quoteUserName}</div>
                                    <div className="chat-offline-text">
                                        <BilingualTextBlock
                                            text={renderDisplayText(pendingOfflineUserText, 1, true)}
                                            mode="markdown"
                                            defaultExpanded={session.collapseBilingualTranslation !== false ? false : true}
                                        />
                                    </div>
                                </div>
                                {offlineStreamPreview?.content ? (
                                    /* 流式预览原地长出：与正式剧情正文同结构（头像/角色名/正文区），
                                       正文用轻量 pre-wrap 渲染（避免每帧 markdown/双语解析），落库时原地换成正式排版 */
                                    <div className="chat-offline-entry" data-role="assistant">
                                        <div className="chat-offline-avatar" aria-hidden="true">
                                            {chatAvatar ? <img src={chatAvatar} alt="" /> : <ChatFallbackAvatar />}
                                        </div>
                                        <div className="chat-offline-label-row">
                                            <div className="chat-offline-label">{session.isGroup ? (session.groupName || "群聊") : (chatContactDisplayName(session.contactId, session) || chatDisplayName || "对方")}</div>
                                        </div>
                                        <div className="chat-offline-text">
                                            <div className="chat-stream-text whitespace-pre-wrap break-words">{offlineStreamPreview.content}</div>
                                            <span className="chat-stream-cursor" aria-hidden="true" />
                                        </div>
                                    </div>
                                ) : (
                                    <div className="chat-offline-generating">
                                        <span>线下回复生成中</span>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
                {!offlineMode && hasMore && !reverseControl && (
                    <button
                        type="button"
                        className="chat-sys-msg chat-load-more-button"
                        onClick={loadMore}
                    >
                        <span>查看更多消息</span>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="18 15 12 9 6 15" />
                        </svg>
                    </button>
                )}
                {!offlineMode && projectedMessages.map((msg, idx) => {
                    // ── Voice call group: collapsed widget ──
                    const vcGroup = voiceCallGroups.groups.find(g => g.startIdx === idx);
                    if (vcGroup) {
                        const isExpanded = expandedVoiceCallIds.has(vcGroup.startId);
                        const groupMessages = projectedMessages.slice(vcGroup.startIdx, vcGroup.endIdx + 1).filter(item => vcGroup.messageIds ? vcGroup.messageIds.includes(item.displaySourceId || item.id) : !vcGroup.callId || item.mediaData?.callId === vcGroup.callId);
                        const chatCount = groupMessages.filter(m => uiRole(m) !== "system").length;
                        const previewIndex = searchCallPreview?.callStartId === vcGroup.startId
                            ? groupMessages.findIndex(item => item.id === searchCallPreview.messageId)
                            : -1;
                        const visibleCallMessages = isExpanded ? groupMessages : previewIndex >= 0
                            ? groupMessages.slice(Math.max(0, previewIndex - 2), previewIndex + 3)
                            : [];
                        return (
                            <div key={`vc-${vcGroup.startId}`} className="flex flex-col gap-2">
                                {displayGroups.dateStarts.has(msg.id) && <KktDateDivider dateTime={msg.createdAt} />}
                                <div
                                    onPointerDown={(e) => { e.stopPropagation(); handleMessagePointerDown(e, `vc-${vcGroup.startId}`); }}
                                    onPointerUp={(e) => handleMessagePointerUp(e)}
                                    onPointerCancel={handleMessagePointerCancel}
                                    onPointerLeave={handleMessagePointerCancel}
                                    onPointerMove={handleMessagePointerMove}
                                    onContextMenu={(e) => { e.preventDefault(); openMessageContextMenu(`vc-${vcGroup.startId}`, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                    onClick={() => {
                                        if (activeMessageId === `vc-${vcGroup.startId}`) return;
                                        if (searchCallPreview?.callStartId === vcGroup.startId) setSearchCallPreview(null);
                                        setExpandedVoiceCallIds(prev => {
                                            const next = new Set(prev);
                                            if (next.has(vcGroup.startId)) next.delete(vcGroup.startId);
                                            else next.add(vcGroup.startId);
                                            return next;
                                        });
                                    }}
                                    className="chat-sys-msg chat-vc-group-toggle flex items-center justify-center gap-[6px] py-[6px] px-[14px] mx-auto rounded-2xl cursor-pointer relative"
                                    {...(activeMessageId === `vc-${vcGroup.startId}` ? { "data-active": "" } : {})}
                                >
                                    {vcGroup.callType === "video" ? (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M23 7l-7 5 7 5V7z" /><rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                                        </svg>
                                    ) : (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                                        </svg>
                                    )}
                                    <span>{vcGroup.callType === "video" ? "视频通话" : "语音通话"}{vcGroup.duration ? ` ${vcGroup.duration}` : ""}{chatCount > 0 ? ` · ${chatCount}条消息` : ""}</span>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                                        className="ui-chevron-down-flip" {...(isExpanded ? { "data-open": "" } : {})}>
                                        <polyline points="6 9 12 15 18 9" />
                                    </svg>
                                    {activeMessageId === `vc-${vcGroup.startId}` && renderDeleteOnlyContextMenu(() => {
                                        const groupMsgIds = groupMessages.map(m => m.id);
                                        void deleteLocalMessages(groupMessages, () => {
                                            deleteChatMessagesByIds(session.id,groupMsgIds);
                                            setMessages(prev => prev.filter(m => !groupMsgIds.includes(m.id)));
                                        });
                                    }, undefined, () => {
                                        const saved = archiveCallSnapshot({
                                            sessionId: session.id,
                                            sourceId: vcGroup.callId || vcGroup.manualId || vcGroup.startId,
                                            kind: vcGroup.callType,
                                            date: Date.parse(groupMessages[0]?.createdAt || "") || Date.now(),
                                            duration: vcGroup.duration,
                                            messages: groupMessages,
                                            mode: "manual",
                                        });
                                        showChatToast(saved ? "已归档本次通话文字" : "没有可归档的通话内容");
                                    })}
                                </div>
                                {vcGroup.manualId && <button className="chat-multi-select-forward-btn" type="button" onClick={()=>{removeManualCallGroup(vcGroup.manualId!);setManualGroups(loadManualCallGroups());}}>取消整理，恢复消息</button>}
                                {visibleCallMessages.length > 0 && (
                                    <div className="chat-vc-group-border">
                                        {visibleCallMessages.map((gMsg) => (
                                            uiRole(gMsg) === "system" ? (
                                                <div key={gMsg.id} id={`message-${gMsg.id}`} className="chat-msg-wrapper flex justify-center" data-role="system">
                                                    <div
                                                        onPointerDown={(e) => { e.stopPropagation(); handleMessagePointerDown(e, gMsg.id); }}
                                                        onPointerUp={(e) => handleMessagePointerUp(e)}
                                                        onPointerCancel={handleMessagePointerCancel}
                                                        onPointerLeave={handleMessagePointerCancel}
                                                        onPointerMove={handleMessagePointerMove}
                                                        onContextMenu={(e) => { e.preventDefault(); openMessageContextMenu(gMsg.id, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                                        className="chat-sys-msg relative cursor-pointer"
                                                        {...(activeMessageId === gMsg.id ? { "data-active": "" } : {})}
                                                    >
                                                        {formatSysMsgForUI(gMsg.content, gMsg)}
                                                        {activeMessageId === gMsg.id && renderDeleteOnlyContextMenu(() => handleDeleteMessage(getStoredActionMessageId(gMsg)))}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div key={gMsg.id} id={`message-${gMsg.id}`} className={`chat-folded-call-row chat-msg-wrapper flex ${gMsg.role === "user" ? "justify-end" : "justify-start"}`} data-role={gMsg.role} data-consecutive="">
                                                    <div className="chat-folded-call-content flex flex-col min-w-0 max-w-[75%]">
                                                        {session.isGroup && gMsg.role !== "user" && (
                                                            <span className="chat-group-sender-name">{groupMemberName(session, gMsg.senderCharacterId || "", gMsg.senderCharacterId ? groupCharMap.get(gMsg.senderCharacterId) : null, gMsg.senderName || "群成员")}{renderGroupRoleBadge(gMsg.senderCharacterId)}</span>
                                                        )}
                                                        <div
                                                            onPointerDown={(e) => { e.stopPropagation(); handleMessagePointerDown(e, gMsg.id); }}
                                                            onPointerUp={(e) => handleMessagePointerUp(e)}
                                                            onPointerCancel={handleMessagePointerCancel}
                                                            onPointerLeave={handleMessagePointerCancel}
                                                            onPointerMove={handleMessagePointerMove}
                                                            onContextMenu={(e) => { e.preventDefault(); openMessageContextMenu(gMsg.id, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                                            className={vcGroup.callType === "video" && (gMsg.mediaData?.callLineKind === "action" || /^【动作】/.test(gMsg.content)) ? "chat-folded-call-action relative cursor-pointer" : `chat-bubble-role-${gMsg.role} py-2 px-3 rounded-md break-words relative cursor-pointer`}
                                                            data-ui={vcGroup.callType === "video" && (gMsg.mediaData?.callLineKind === "action" || /^【动作】/.test(gMsg.content)) ? undefined : gMsg.role === "user" ? "bubble-user" : "bubble-bot"}
                                                            {...(activeMessageId === gMsg.id ? { "data-context-menu-open": "" } : {})}
                                                        >
                                                            {vcGroup.callType === "video" && (gMsg.mediaData?.callLineKind === "action" || /^【动作】/.test(gMsg.content))
                                                                ? displayCallAction((gMsg.displayProjected ? gMsg.content : renderDisplayText(gMsg.content, gMsg.role === "user" ? 1 : 2, false)).replace(/^【动作】\s*/, ""))
                                                                : <BilingualTextBlock text={gMsg.displayProjected ? gMsg.content : renderDisplayText(gMsg.content, gMsg.role === "user" ? 1 : 2, false)} mode="markdown" defaultExpanded={session.collapseBilingualTranslation === false}/>}
                                                            {activeMessageId === gMsg.id && renderBubbleContextMenu(gMsg, { allowMultiSelect: false })}
                                                        </div>
                                                    </div>
                                                </div>
                                            )
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    }

                    // Skip messages that belong to a voice call group (rendered above)
                    if (voiceCallGroups.memberSet.has(idx)) return null;

                    // A selection of photos is stored as independent messages, but appears as one deck.
                    // Assistant pictures from the same generated reply use their response batch id.
                    const photoKey = (item: ChatMessage) => (item.mediaType === "image" || (item.mediaType === "media_file" && item.mediaData?.fileType === "image"))
                        ? (item.mediaData?.photoBatchId || (item.role === "assistant" ? item.responseBatchId : undefined))
                        : undefined;
                    const thisPhotoKey = photoKey(msg);
                    const samePhotoBatch = (item: ChatMessage | undefined) => Boolean(item && thisPhotoKey && photoKey(item) === thisPhotoKey
                        && item.role === msg.role && item.senderCharacterId === msg.senderCharacterId);
                    if (samePhotoBatch(projectedMessages[idx - 1])) return null;
                    const photoGroup: ChatMessage[] = [msg];
                    if (thisPhotoKey) {
                        for (let next = idx + 1; next < projectedMessages.length && samePhotoBatch(projectedMessages[next]); next++) {
                            photoGroup.push(projectedMessages[next]);
                        }
                    }

                    const renderMsg = msg;
                    const isSystemInstruction = isSystemInstructionMessage(renderMsg);
                    const bubbleDisplayContent = getMessageDisplayContent(renderMsg);
                    const displayGroup = displayGroups.byId.get(msg.id);
                    const showTime = displayGroups.dateStarts.has(msg.id);
                    const isConsecutive = !kakao ? displayGroups.consecutive.has(msg.id)
                        : !!displayGroup && displayGroup.firstId !== msg.id;
                    // Hide bubbles with no visible content (empty text, stripped music tags, etc.)
                    const visibleContent = getChatFlowVisibleContent(renderMsg, bubbleDisplayContent);
                    const isVisualMedia = isChatVisualMedia(renderMsg);
                    const hiddenEmpty = isHiddenChatFlowMessage(renderMsg, bubbleDisplayContent);
                    const hasFoldedPanel = !(session.isGroup && statusRegionCfg.mode === "off") && !!(renderMsg.statusPanel || renderMsg.innerMonologue);
                    const renderStateCard = () => (
                        <>
                            {/* 状态栏：一律裸渲染，不套便利贴外框（自定义模式下交给用户的渲染代码，
                                否则 [状态栏] 原文直接走 markdown/内联 HTML，让 AI 直出的卡片自己当外框）。
                                状态值跟内心独白走（留在便利贴里）；这轮没有内心独白时便利贴不出现，
                                数值裸放在状态栏上方。 */}
                            { (renderMsg.statusPanel || (!renderMsg.innerMonologue && cardStateValues && cardStateValues.length > 0)) && (
                                <div className="chat-status-bare">
                                    {!renderMsg.innerMonologue && cardStateValues && cardStateValues.length > 0 && (
                                        <StateValuesPanel stateValues={cardStateValues} />
                                    )}
                                    {renderMsg.statusPanel && (
                                        msg.statusRegionMode === "custom" && statusRegionCfg.renderHtml.trim() ? (
                                            <CustomStatusFrame html={statusRegionCfg.renderHtml} raw={renderMsg.statusPanel} />
                                        ) : (
                                            <BilingualTextBlock text={msg.displayProjected ? renderMsg.statusPanel : renderDisplayText(renderMsg.statusPanel, 6, false)} mode="markdown" defaultExpanded={session.collapseBilingualTranslation !== false ? false : true} />
                                        )
                                    )}
                                </div>
                            )}
                            {/* Inner monologue card (sticky note / journal style) */}
                            {renderMsg.innerMonologue && (
                                <div className="chat-thought-card">
                                    {/* Decorative washi tape */}
                                    <div className="chat-thought-tape-left" />
                                    <div className="chat-thought-tape-right" />
                                    {/* Title */}
                                    <div className="chat-thought-title">
                                        💭 内心独白
                                    </div>
                                    {/* State values panel */}
                                    {cardStateValues && cardStateValues.length > 0 && (
                                        <StateValuesPanel stateValues={cardStateValues} />
                                    )}
                                    <div className="chat-thought-body">
                                        <BilingualTextBlock text={msg.displayProjected ? renderMsg.innerMonologue : renderDisplayText(renderMsg.innerMonologue, 6, false)} mode="markdown" defaultExpanded={session.collapseBilingualTranslation !== false ? false : true} />
                                    </div>
                                    {/* Signature */}
                                    <div className="chat-thought-sig">
                                        — {session.isGroup ? groupMemberName(session, msg.senderCharacterId || "", msg.senderCharacterId ? groupCharMap.get(msg.senderCharacterId) : null, msg.senderName || "群成员") : (character?.name || "TA")}
                                    </div>
                                </div>
                            )}
                        </>
                    );
                    // 内心卡片只展示本轮实际输出的状态值；旧数据没有 freshStateValues 时回退到合并快照
                    const cardStateValues = msg.freshStateValues ?? msg.stateValues;
                    const isSilentThought = !visibleContent && !renderMsg.mediaType && hasFoldedPanel && msg.role !== "user";
                    const isStandaloneHtmlPreview = !renderMsg.mediaType && isStandaloneHtmlPreviewContent(bubbleDisplayContent);
                    const isMediaBubble = (renderMsg.mediaType && CHAT_MEDIA_BUBBLE_TYPES.has(renderMsg.mediaType)) || isStandaloneHtmlPreview;
                    // Empty bubble: no visible content AND no visual media AND no folded panel.
                    const isEmptyBubble = !isVisualMedia && !visibleContent && uiRole(msg) !== "system" && !hasFoldedPanel;
                    const isBatchEnd = !!displayGroup && displayGroup.lastId === msg.id
                        && uiRole(msg) !== "system" && !msg.isRetracted
                        && !hiddenEmpty && !isEmptyBubble && !isSilentThought;
                    const batchTimeMessage = photoGroup[photoGroup.length - 1];
                    const batchMeta = isBatchEnd ? (
                        <div className="chat-kkt-batch-meta" data-role={msg.role}>
                            {!session.isGroup && displayGroup && unreadKktBatches.has(displayGroup.key) && <span className="chat-kkt-batch-unread">1</span>}
                            <time dateTime={batchTimeMessage.createdAt}>{formatKktChatClock(batchTimeMessage.createdAt)}</time>
                        </div>
                    ) : null;
                    const floatLayout = !kakao && renderMsg.mediaType !== "quote";
                    const transcript = renderMsg.mediaType === "audio" && renderMsg.mediaData?.voiceTextExpanded === true && renderMsg.mediaData?.label ? (
                        <div className="voice-msg-text-bubble">
                            <BilingualTextBlock
                                text={msg.displayProjected ? (renderMsg.mediaData?.label || "") : renderDisplayText(renderMsg.mediaData?.label || "", msg.role === "user" ? 1 : 2, false)}
                                mode="markdown"
                                defaultExpanded={session.collapseBilingualTranslation !== false ? false : true}
                            />
                        </div>
                    ) : null;
                    const inlineKktMeta = !floatLayout && msg.role === "assistant" && (!renderMsg.mediaType || renderMsg.mediaType === "quote")
                        && batchMeta && splitBilingualText(msg.displayProjected ? renderMsg.content : bubbleDisplayContent)
                        ? batchMeta : null;
                    const selectableStoredId = getSelectableStoredMessageId(msg);
                    const isMultiSelectable = isMultiSelectMode && !!selectableStoredId && !hiddenEmpty;
                    const isMultiSelected = !!selectableStoredId && selectedMessageIds.has(selectableStoredId);
                    if(msg.faceToFaceKind==="action"&&!msg.isRetracted){return <div key={msg.id} data-chat-message-batch="">{showTime&&<KktDateDivider dateTime={msg.createdAt}/>}<div id={`message-${msg.id}`} className="chat-face-to-face-action" style={{color:session.faceToFaceActionColor||undefined,fontSize:`${Math.max(70,Math.min(150,session.faceToFaceActionSize??100))}%`}} onClick={()=>{if(isMultiSelectMode&&selectableStoredId)toggleMultiSelectedMessage(selectableStoredId);}} data-selected={isMultiSelected||undefined} onPointerDown={e=>handleMessagePointerDown(e,msg.id)} onPointerUp={handleMessagePointerUp} onPointerCancel={handleMessagePointerCancel} onPointerLeave={handleMessagePointerCancel} onContextMenu={e=>{e.preventDefault();openMessageContextMenu(msg.id,bubbleContextAnchor(e.currentTarget));}}>{faceActionText(msg.content)}</div></div>;}
                    const blacklistEvent = msg.mediaData?.blacklistEvent;
                    const isBlacklistEventExpanded = Boolean(blacklistEvent && expandedBlacklistEventIds.has(msg.id));
                    const multiSelectWrapperProps = isMultiSelectable ? {
                        onClickCapture: (e: React.MouseEvent) => {
                            e.preventDefault();
                            e.stopPropagation();
                            toggleMultiSelectedMessage(selectableStoredId!);
                        },
                        "data-multi-select": "",
                        ...(isMultiSelected ? { "data-selected": "" } : {}),
                    } : {};

                    return (
                        <div key={msg.id} data-chat-message-batch="" data-assistant-turn={displayGroups.assistantTurns.has(msg.id) || undefined} data-speaker-change={displayGroups.speakerChanges.has(msg.id) || undefined} data-reply-change={displayGroups.replyChanges.has(msg.id) || undefined} data-default-adjacent={defaultChatSpacing && !kakaoQuoteSkin ? displayGroups.continuousMessages.has(msg.id) ? "continuous" : displayGroups.speakerChanges.has(msg.id) || displayGroups.replyChanges.has(msg.id) ? "boundary" : undefined : undefined} className="flex flex-col gap-4" {...(hiddenEmpty ? { style: { display: "none" } } : {})} {...(isEmptyBubble && (renderMsg.reasoningText || renderMsg.recoveredDraftText) && !showTime ? { "data-reasoning-only": "" } : {})}>
                            {showTime && <KktDateDivider dateTime={msg.createdAt} />}
                            {/* 思维链触发条（Claude app 风格）：点击打开底部弹窗 */}
                            {(renderMsg.reasoningText && msg.role !== "user" && uiRole(msg) !== "system" || renderMsg.recoveredDraftText && msg.role === "assistant") && (
                                <div className="chat-msg-wrapper" data-role={msg.role} data-reasoning-row="" style={{ marginBottom: -8 }}>
                                    <div className="w-[40px] shrink-0" />
                                    <button
                                        type="button"
                                        className="chat-reasoning-trigger"
                                        onClick={(e) => { e.stopPropagation(); setReasoningSheet({ reasoningText: renderMsg.reasoningText, recoveredDraftText: renderMsg.recoveredDraftText }); }}
                                        aria-label="查看思考过程"
                                    >
                                        <Clock size={13} strokeWidth={1.8} className="chat-reasoning-trigger-icon" />
                                        <span className="chat-reasoning-trigger-text">{session.isGroup && !renderMsg.reasoningText ? "本轮群聊草稿" : reasoningPreviewLine(renderMsg.reasoningText || renderMsg.recoveredDraftText || "")}</span>
                                        <ChevronRight size={14} strokeWidth={1.8} className="chat-reasoning-trigger-icon" />
                                    </button>
                                </div>
                            )}
                            <div
                                id={`message-${msg.id}`}
                                className="chat-msg-wrapper"
                                data-role={uiRole(msg)}
                                {...(isEmptyBubble && (renderMsg.reasoningText || renderMsg.recoveredDraftText) ? { "data-reasoning-empty": "" } : {})}
                                data-spaced-turn={displayGroups.spaced.has(msg.id) || undefined}
                                {...(isConsecutive ? { "data-consecutive": "" } : {})}
                                {...(activeMessageId === msg.id ? { "data-context-menu-open": "" } : {})}
                                {...multiSelectWrapperProps}
                            >
                                {isMultiSelectable && (
                                    <span className="chat-multi-select-check" aria-hidden="true">
                                        {isMultiSelected && <Check size={14} strokeWidth={2.5} />}
                                    </span>
                                )}
                                {uiRole(msg) === "system" ? (
                                    <div
                                        onPointerDown={(e) => { e.stopPropagation(); handleMessagePointerDown(e, msg.id); }}
                                        onPointerUp={(e) => {
                                            const wasLongPress = longPressTriggeredRef.current;
                                            handleMessagePointerUp(e);
                                            if (blacklistEvent && !wasLongPress) {
                                                setExpandedBlacklistEventIds(prev => {
                                                    const next = new Set(prev);
                                                    if (next.has(msg.id)) next.delete(msg.id);
                                                    else next.add(msg.id);
                                                    return next;
                                                });
                                            }
                                        }}
                                        onPointerCancel={handleMessagePointerCancel}
                                        onPointerLeave={handleMessagePointerCancel}
                                        onPointerMove={handleMessagePointerMove}
                                        onContextMenu={(e) => { e.preventDefault(); openMessageContextMenu(msg.id, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                        className={isSystemInstruction
                                            ? "chat-system-instruction-card relative cursor-pointer"
                                            : `chat-sys-msg break-all max-w-[90%] relative cursor-pointer${blacklistEvent ? " chat-blacklist-event" : ""}${
                                                // 骰子旁白：等骰子落定再淡入，避免剧透点数
                                                msg.content.startsWith("🎲 掷出了") && Date.now() - new Date(msg.createdAt).getTime() < 6000
                                                    ? " dice-aside-reveal"
                                                    : ""
                                            }`}
                                        {...(activeMessageId === msg.id ? { "data-active": "" } : {})}
                                    >
                                        {msg.mediaData?.appName==="phone_reconcile" ? <ReconciliationRecord id={msg.mediaData.label||""}/> : msg.mediaData?.appName==="reverse_phone" ? <ReversePhoneRecord id={msg.mediaData.label||""}/> : isSystemInstruction ? (
                                            <SystemInstructionCard content={msg.content} />
                                        ) : msg.mediaType === "memory_write_request" ? (
                                            <MemoryWriteRequestCard
                                                msg={msg}
                                                onApprove={handleApproveMemoryWrite}
                                                onIgnore={handleIgnoreMemoryWrite}
                                            />
                                        ) : blacklistEvent ? (
                                            <div className="chat-blacklist-event-content">
                                                <span className="chat-blacklist-event-summary">
                                                    {blacklistEvent === "block"
                                                        ? `${msg.mediaData?.blacklistCharacterName || character?.name || "对方"}被你拉黑了`
                                                        : `你解除了对${msg.mediaData?.blacklistCharacterName || character?.name || "对方"}的拉黑`}
                                                </span>
                                                {isBlacklistEventExpanded && (
                                                    <span className="chat-blacklist-event-detail">
                                                        <span>时间：{formatChatUiTime(msg.createdAt)}</span>
                                                        <span>{blacklistEvent === "block"
                                                            ? `${msg.mediaData?.blacklistUserName || userIdentity?.name || "用户"}把${msg.mediaData?.blacklistCharacterName || character?.name || "对方"}私聊拉黑了，${msg.mediaData?.blacklistCharacterName || character?.name || "对方"}发出的消息会被拒收`
                                                            : `${msg.mediaData?.blacklistUserName || userIdentity?.name || "用户"}解除了对${msg.mediaData?.blacklistCharacterName || character?.name || "对方"}的私聊拉黑，${msg.mediaData?.blacklistCharacterName || character?.name || "对方"}发出的消息恢复正常接收`}</span>
                                                    </span>
                                                )}
                                            </div>
                                        ) : (
                                            <>
                                                {msg.mediaType === "poke"
                                                    ? (() => {
                                                        const sender = msg.mediaData?.pokeSender || (msg.role === "user" ? "你" : (character?.name || "对方"));
                                                        const target = msg.mediaData?.pokeTarget || (msg.role === "user" ? (character?.name || "对方") : "你");
                                                        const displaySender = chatPokeDisplayName(sender, userIdentity?.name);
                                                        const displayTarget = chatPokeDisplayName(target, userIdentity?.name);
                                                        return `${displaySender} 拍了拍 ${displayTarget}`;
                                                    })()
                                                    : formatSysMsgForUI(msg.content, msg)}
                                            </>
                                        )}
                                        {activeMessageId === msg.id && renderSystemContextMenu(msg)}
                                    </div>
                                ) : msg.isRetracted ? (
                                    <div
                                        onPointerDown={(e) => { e.stopPropagation(); handleMessagePointerDown(e, msg.id); }}
                                        onPointerUp={(e) => handleMessagePointerUp(e)}
                                        onPointerCancel={handleMessagePointerCancel}
                                        onPointerLeave={handleMessagePointerCancel}
                                        onPointerMove={handleMessagePointerMove}
                                        onContextMenu={(e) => { e.preventDefault(); openMessageContextMenu(msg.id, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                        className="chat-sys-msg mx-auto relative cursor-pointer"
                                        {...(activeMessageId === msg.id ? { "data-active": "" } : {})}
                                    >
                                        {msg.role === "user" ? "你" : (character?.name || "对方")}撤回了一条消息
                                        {activeMessageId === msg.id && renderDeleteOnlyContextMenu(() => handleDeleteMessage(getStoredActionMessageId(msg)), () => startMultiSelectFromMessage(msg))}
                                    </div>
                                ) : (
                                    <>
                                        {msg.role !== "user" && !isEmptyBubble && (
                                            isSilentThought ? (
                                                /* Silent + inner monologue: no avatar, just heart */
                                                <ChatStateTrigger container={wrapperRef} renderCard={renderStateCard}>
                                                    {(open, expanded) => (
                                                        <div
                                                            onPointerDown={(e) => { e.stopPropagation(); handleMessagePointerDown(e, msg.id); }}
                                                            onPointerUp={(e) => handleMessagePointerUp(e)}
                                                            onPointerCancel={handleMessagePointerCancel}
                                                            onPointerLeave={handleMessagePointerCancel}
                                                            onPointerMove={handleMessagePointerMove}
                                                            onContextMenu={(e) => { e.preventDefault(); openMessageContextMenu(msg.id, bubbleContextAnchor(e.currentTarget as HTMLElement)); }}
                                                            onClick={(e) => {
                                                                if (activeMessageId === msg.id) return;
                                                                e.stopPropagation();
                                                                open();
                                                            }}
                                                            className="chat-monologue-heart flex items-center justify-center shrink-0 w-[40px] h-[24px] relative cursor-pointer"
                                                            title={session.isGroup ? `${msg.senderName || "群成员"}的折叠状态` : "查看折叠状态"}
                                                            aria-label={session.isGroup ? `${msg.senderName || "群成员"}的折叠状态` : "查看折叠状态"}
                                                            {...(activeMessageId === msg.id ? { "data-active": "" } : {})}
                                                        >
                                                            <span className="chat-monologue-heart ts-18 leading-none inline-block" {...(expanded ? { "data-active": "" } : {})}><svg viewBox="0 0 16 16" width="18" height="18" style={{display:"block"}}><path d="M8 14s-6-4-6-8c0-2.5 1.5-4 3.5-4 1 0 2 .5 2.5 1.5C8.5 2.5 9.5 2 10.5 2 12.5 2 14 3.5 14 6c0 4-6 8-6 8z" fill="currentColor"/></svg></span>
                                                            {activeMessageId === msg.id && renderDeleteOnlyContextMenu(() => handleDeleteMessage(getStoredActionMessageId(msg)), () => startMultiSelectFromMessage(msg))}
                                                        </div>
                                                    )}
                                                </ChatStateTrigger>
                                            ) : (
                                                <div className="chat-msg-avatar flex flex-col items-center gap-1 shrink-0">
                                                    {(() => {
                                                        const senderChar = session.isGroup && msg.senderCharacterId
                                                            ? groupCharMap.get(msg.senderCharacterId) || character
                                                            : character;
                                                        return (
                                                            <>
                                                    <div onDoubleClick={() => {
                                                        const targetChar = session.isGroup && msg.senderCharacterId
                                                            ? groupCharMap.get(msg.senderCharacterId) || character
                                                            : character;
                                                        if (targetChar) sendRichMessage("poke", { pokeTarget: targetChar.name });
                                                    }} className={`${avatarImageClass} cursor-pointer`}>
                                                        {(() => {
                                                            const senderAvatar = senderChar ? resolveChatCharacterAvatar(senderChar) : null;
                                                            return senderAvatar ? (
                                                                <img src={senderAvatar} className="w-full h-full object-cover" alt="" />
                                                            ) : (
                                                                <ChatFallbackAvatar />
                                                            );
                                                        })()}
                                                    </div>
                                                            </>
                                                        );
                                                    })()}
                                                </div>
                                            )
                                        )}
                                        {!isSilentThought && !isEmptyBubble && <div
                                            className={`chat-msg-content-wrap flex flex-col min-w-0 max-w-[70%] ${isStandaloneHtmlPreview ? "chat-msg-content-wrap-html" : ""}`}
                                            {...(floatLayout && batchMeta ? { "data-side-clock": "" } : {})}
                                            {...(isStandaloneHtmlPreview ? { "data-html": "true" } : {})}
                                        >
                                            {session.isGroup && (kakao || msg.role !== "user") && (
                                                <span className={`chat-group-sender-name${msg.role === "user" ? " chat-self-sender-name" : ""}`}>{msg.role === "user"
                                                    ? groupMemberName(session, "self", null, userIdentity?.name || "我")
                                                    : groupMemberName(session, msg.senderCharacterId || "", msg.senderCharacterId ? groupCharMap.get(msg.senderCharacterId) : null, msg.senderName || "未知成员")}
                                                    {msg.role !== "user" && renderGroupRoleBadge(msg.senderCharacterId)}</span>
                                            )}
                                            {kakao && !session.isGroup && msg.role === "user" && !isConsecutive && (
                                                <span className="chat-self-sender-name">{quoteUserName}</span>
                                            )}
                                            {kakao && !session.isGroup && msg.role === "assistant" && !isConsecutive && (
                                                <span className="chat-kkt-sender-name">{quoteCharacterName}</span>
                                            )}
                                            {renderMsg.mediaType === "quote" && !kakaoQuoteSkin && (
                                                <QuoteReference msg={renderMsg} characterId={msg.senderCharacterId || session.contactId}
                                                    quoteCharacterName={quoteCharacterName} quoteUserName={quoteUserName}
                                                    charName={character?.name} userName={userIdentity?.name || "你"} isGroup={!!session.isGroup} />
                                            )}
                                            <ChatBubbleLine wrap={!floatLayout} className="chat-kkt-bubble-line" data-role={msg.role} data-chat-media-type={renderMsg.mediaType === "quote" ? "text" : renderMsg.mediaType || "text"} {...(batchMeta ? { "data-has-batch-meta": "" } : {})}>
                                            {msg.role === "user" && batchMeta}
                                            <div
                                            {...(editingMessageId !== msg.id ? {
                                                onPointerDown: (e: React.PointerEvent) => { e.stopPropagation(); handleMessagePointerDown(e, msg.id); },
                                                onPointerUp: (e: React.PointerEvent) => handleMessagePointerUp(e),
                                                onPointerCancel: handleMessagePointerCancel,
                                                onPointerLeave: handleMessagePointerCancel,
                                                onPointerMove: handleMessagePointerMove,
                                                onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); openMessageContextMenu(msg.id, bubbleContextAnchor(e.currentTarget as HTMLElement)); },
                                            } : {})}
                                            className={`chat-bubble-role-${msg.role} ${isMediaBubble ? "chat-bubble-media" : ""} ${isStandaloneHtmlPreview ? "chat-bubble-html-preview" : ""} ${renderMsg.mediaType === "music_share" ? "chat-bubble-music-share" : ""} ${renderMsg.mediaType === "gift" || renderMsg.mediaType === "image" || isStandaloneHtmlPreview ? "rounded-none" : "rounded-md"} break-words relative cursor-pointer select-none`}
                                            style={isStandaloneHtmlPreview ? STANDALONE_CARD_BUBBLE_STYLE : undefined}
                                            data-ui={msg.role === "user" ? "bubble-user" : "bubble-bot"}
                                            data-msg-id={msg.id}
                                            {...(activeMessageId === msg.id ? { "data-context-menu-open": "" } : {})}
                                            >
                                            {/* Message Actions Popup */}
                                            {activeMessageId === msg.id && renderBubbleContextMenu(msg)}

                                            <MessageBubble separateQuote={!kakaoQuoteSkin} kakaoQuoteSkin={kakaoQuoteSkin} floatLayout={floatLayout}
                                                msg={renderMsg}
                                                photoGroup={photoGroup.length > 1 ? photoGroup : undefined}
                                                displayContent={msg.displayProjected ? undefined : bubbleDisplayContent}
                                                charName={character?.name}
                                                userName={userIdentity?.name || "你"}
                                                quoteCharacterName={quoteCharacterName}
                                                quoteUserName={quoteUserName}
                                                isGroup={!!session.isGroup}
                                                groupSize={session.isGroup ? (session.participantIds?.length || 0) + (session.isSpectator ? 0 : 1) : undefined}
                                                onShowDetail={setMediaDetailMsg}
                                                characterId={msg.senderCharacterId || session.contactId}
                                                onUpdate={(updated) => setMessages(prev => prev.map(m => m.id === updated.id ? updated : m))}
                                                onSystemMessage={(text) => {
                                                    const sysMsg = pushChatMessage({
                                                        sessionId: session.id,
                                                        role: "system",
                                                        content: text,
                                                    });
                                                    setMessages(prev => [...prev, sysMsg]);
                                                }}
                                                onMusicPlay={handleMusicCardPlay}
                                                onActionSelect={(text) => chatTextInputRef.current?.appendText(text)}
                                                onMeetingInviteAction={handleMeetingInviteAction}
                                                defaultTranslationExpanded={session.collapseBilingualTranslation !== false ? false : true}
                                                inlineKktMeta={inlineKktMeta}
                                            />
                                        </div>
                                        {msg.role === "assistant" && !inlineKktMeta && batchMeta}
                                        </ChatBubbleLine>
                                        {kakao && transcript}
                                        </div>}
                                        {msg.role !== "user" && !isSilentThought && !isEmptyBubble && hasFoldedPanel && (
                                            <ChatStateTrigger container={wrapperRef} renderCard={renderStateCard}>
                                                {(open, expanded) => (
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); open(); }}
                                                        className="chat-monologue-heart bg-none border-none cursor-pointer p-1 ts-14 leading-none self-end shrink-0 -ml-2"
                                                        {...(expanded ? { "data-active": "" } : {})}
                                                        title="查看折叠状态"
                                                        aria-label="查看折叠状态"
                                                    >
                                                        <svg viewBox="0 0 16 16" width="14" height="14" style={{display:"block"}}>
                                                            <path d="M8 14s-6-4-6-8c0-2.5 1.5-4 3.5-4 1 0 2 .5 2.5 1.5C8.5 2.5 9.5 2 10.5 2 12.5 2 14 3.5 14 6c0 4-6 8-6 8z" fill="currentColor"/>
                                                        </svg>
                                                    </button>
                                                )}
                                            </ChatStateTrigger>
                                        )}
                                        {/* 仿真拉黑：角色消息被用户拒收的仿微信红色感叹号（角色气泡右侧） */}
                                        {msg.role === "assistant" && !isSilentThought && !isEmptyBubble && msg.status === "rejected" && (
                                            <span
                                                className="chat-msg-rejected-mark"
                                                role="img"
                                                aria-label="消息已发出，但被对方拒收了"
                                                title="消息已发出，但被对方拒收了"
                                            >
                                                <svg viewBox="0 0 20 20" width="18" height="18" style={{ display: "block" }}>
                                                    <circle cx="10" cy="10" r="9" fill="#fa5151" />
                                                    <rect x="9" y="4.6" width="2" height="7.4" rx="1" fill="#fff" />
                                                    <circle cx="10" cy="14.9" r="1.15" fill="#fff" />
                                                </svg>
                                            </span>
                                        )}
                                        {msg.role === "user" && !isEmptyBubble && (
                                            <div className={kakao ? "chat-msg-avatar chat-self-avatar shrink-0 flex items-center justify-center" : "chat-msg-avatar w-[40px] h-[40px] rounded-[20px] bg-[var(--c-page-body-bg)] shrink-0 flex items-center justify-center overflow-hidden"}>
                                                {effectiveUserAvatar ? (
                                                    <img src={effectiveUserAvatar} alt="Me" className="w-full h-full object-cover" />
                                                ) : (
                                                    <User size={20} color="var(--c-text)" />
                                                )}
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                            {floatLayout && transcript && (
                                <div className="chat-msg-wrapper chat-transcript-row" data-role={uiRole(msg)} style={{ marginTop: -12 }}>
                                    {msg.role !== "user" && <div className="w-[40px] shrink-0" />}
                                    {transcript}
                                    {msg.role === "user" && <div className="w-[40px] shrink-0" />}
                                </div>
                            )}
                            {/* 仿真拉黑：拒收提示（仿微信灰字，靠角色一侧） */}
                            {msg.role === "assistant" && msg.status === "rejected" && (
                                <div className="chat-msg-rejected-note">消息已发出，但被对方拒收了</div>
                            )}


                        </div>
                    );
                })}
                {/* 流式生成预览：生成中实时显示原文增量，结束后由正式消息替换 */}
                {!offlineMode && streamPreview && (
                    <div className="chat-stream-preview" data-ui="stream-preview">
                        {session.isGroup && streamPreview.parts && streamPreview.parts.length > 0 ? (
                            /* 按空行定型：写完的段落立即成为独立气泡（与最终拆条同规则），只有最后一段带光标打字 */
                            streamPreview.parts.map((part, i) => {
                                const senderChar = groupCharMap.get(part.characterId) || character;
                                const isLastPart = i === (streamPreview.parts?.length ?? 0) - 1;
                                return part.texts.map((segText, j) => {
                                    const isTyping = isLastPart && j === part.texts.length - 1;
                                    return (
                                        <div key={`stream-${part.characterId}-${i}-${j}`} className="chat-msg-wrapper" data-role="assistant">
                                            <div className="chat-msg-avatar flex flex-col items-center gap-1 shrink-0">
                                                <div className={avatarImageClass}>
                                                    {senderChar && resolveChatCharacterAvatar(senderChar) ? <img src={resolveChatCharacterAvatar(senderChar) || ""} className="w-full h-full object-cover" alt="" /> : <ChatFallbackAvatar />}
                                                </div>
                                            </div>
                                            <div className="chat-msg-content-wrap flex flex-col min-w-0 max-w-[70%]">
                                                <span className="chat-group-sender-name">{groupMemberName(session, part.characterId, senderChar, part.characterName)}</span>
                                                <div className="chat-bubble-role-assistant chat-stream-bubble break-words rounded-md px-3 py-2">
                                                    {/* 流式预览用轻量 pre-wrap 渲染：避免每帧跑 markdown/双语解析导致闪烁卡顿 */}
                                                    <div className="chat-stream-text whitespace-pre-wrap break-words">{segText}</div>
                                                    {isTyping && <span className="chat-stream-cursor" aria-hidden="true" />}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                });
                            })
                        ) : streamPreview.texts && streamPreview.texts.length > 0 ? (
                            streamPreview.texts.map((segText, j) => {
                                const isTyping = j === (streamPreview.texts?.length ?? 0) - 1;
                                return (
                                    <div key={`stream-seg-${j}`} className="chat-msg-wrapper" data-role="assistant">
                                        <div className="chat-msg-avatar flex flex-col items-center gap-1 shrink-0">
                                            <div className={avatarImageClass}>
                                                {chatAvatar ? <img src={chatAvatar} className="w-full h-full object-cover" alt="" /> : <ChatFallbackAvatar />}
                                            </div>
                                        </div>
                                        <div className="chat-msg-content-wrap flex flex-col min-w-0 max-w-[70%]">
                                            <div className="chat-bubble-role-assistant chat-stream-bubble break-words rounded-md px-3 py-2">
                                                {/* 流式预览用轻量 pre-wrap 渲染：避免每帧跑 markdown/双语解析导致闪烁卡顿 */}
                                                <div className="chat-stream-text whitespace-pre-wrap break-words">{segText}</div>
                                                {isTyping && <span className="chat-stream-cursor" aria-hidden="true" />}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        ) : null}
                    </div>
                )}
                {/* Scroll anchor: browser keeps this in view when content above changes height */}
                <div className="chat-end-anchor" aria-hidden="true" />
            </div>

            {forwardDraft && createPortal(<div className="chat-forward-mask" data-theme={wrapperRef.current?.closest(".chat-app")?.getAttribute("data-chat-theme")==="dark"?"dark":"light"} onClick={event=>{if(event.target===event.currentTarget&&!forwardSending)setForwardDraft(null);}}>
                <section className="chat-forward-dialog chat-forward-picker" role="dialog" aria-modal="true" aria-label="选择转发会话">
                    <header className="chat-forward-heading"><div><strong>合并转发 · {forwardDraft.entries.length} 条</strong><small>选择接收的单聊或群聊</small></div><button type="button" aria-label="取消转发" disabled={forwardSending} onClick={()=>setForwardDraft(null)}><X size={22}/></button></header>
                    <input autoFocus className="chat-forward-search" placeholder="搜索会话" aria-label="搜索转发会话" value={forwardSearch} onChange={event=>setForwardSearch(event.target.value)}/>
                    <div className="chat-forward-scroll">{loadChatSessions().filter(row=>!row.isSpectator).map(row=>{
                        const char=loadCharacters().find(item=>item.id===row.contactId);
                        const name=row.isGroup?row.groupName||"群聊":chatContactDisplayName(row.contactId,row)||char?.name||"联系人";
                        if(!name.toLowerCase().includes(forwardSearch.toLowerCase()))return null;
                        return <button key={row.id} className="chat-forward-recipient" type="button" disabled={forwardSending} onClick={()=>forwardToSession(row)}><ForwardAvatar image={row.isGroup?row.groupAvatar:char?resolveChatCharacterAvatar(char):null} name={name}/><span>{name}<small>{row.isGroup?"群聊":"单聊"}</small></span><span>发送</span></button>;
                    })}</div>
                </section>
            </div>,document.body)}
            {/* Input Bar — absolute at bottom, same layer as header */}
            {isMultiSelectMode && !offlineMode && (
                <div className="chat-multi-select-bar chat-room-main-pane" data-ui="multi-select">
                    <button
                        type="button"
                        className="chat-multi-select-icon-btn"
                        onClick={cancelMultiSelect}
                        aria-label="退出多选"
                        title="退出多选"
                    >
                        <X size={20} strokeWidth={1.8} />
                    </button>
                    <div className="chat-multi-select-summary">
                        <strong>已选 {selectedMessageIds.size} 条</strong>
                        <span>
                            {multiDeleteTargetIds.length > selectedMessageIds.size
                                ? `实际删除 ${multiDeleteTargetIds.length} 条，含隐藏历史`
                                : `实际删除 ${multiDeleteTargetIds.length} 条`}
                        </span>
                    </div>
                    <button type="button" className="chat-multi-select-forward-btn" disabled={!selectedMessageIds.size} onClick={openForwardPicker} aria-label="合并转发" title="合并转发"><Share2 size={22} strokeWidth={1.8}/></button>
                    <button type="button" className="chat-multi-select-forward-btn" disabled={!selectedMessageIds.size} onClick={()=>setManualDialog(true)} aria-label="整理成通话" title="整理成通话"><PhoneCall size={22} strokeWidth={1.8}/></button>
                    <button type="button" className="chat-multi-select-icon-btn" aria-label="多选截图" title="多选截图" disabled={screenshotBusy||!selectedMessageIds.size} onClick={async()=>{setScreenshotBusy(true);try{if(!wrapperRef.current)throw Error('聊天尚未打开');setScreenshot(await captureSelectedChat(wrapperRef.current,selectedMessageIds));}catch(e){showChatToast(String(e));}finally{setScreenshotBusy(false);}}}><ScanLine size={22} strokeWidth={1.8}/></button>
                    <button
                        type="button"
                        className="chat-multi-select-delete-btn" aria-label="删除所选消息" title="删除"
                        disabled={selectedMessageIds.size === 0 || multiDeleteTargetIds.length === 0}
                        onClick={confirmMultiDelete}
                    >
                        <Trash2 size={18} strokeWidth={1.8} />
                    </button>
                </div>
            )}
            {offlineMode&&!isMultiSelectMode&&<OfflineMusicFloat key={`offline-music:${session.id}`} sessionId={session.id} roomRef={wrapperRef} isActive={isActive}/>}
            {offlineImageDialog&&<OfflineImageComposeDialog allowNext={!offlineImageTarget} key={`${session.id}:${offlineImageTarget?.turnId||"new"}:${offlineImageTarget?.role||"user"}`} target={offlineImageTarget} recent={offlineImageRecent} session={session} characterId={session.contactId} onClose={()=>setOfflineImageDialog(false)} onCreate={createOfflineImage}/>}
            {screenshot&&<ChatScreenshotPreview blob={screenshot} onClose={()=>setScreenshot(null)}/>}
            {favoriteVoice && <VoiceFavoriteDialog key={favoriteVoice.sourceKey} draft={favoriteVoice} onClose={()=>setFavoriteVoice(null)} onSaved={()=>showChatToast("已保存到设置 → 语音收藏")}/>}
            {manualDialog && <ManualCallDialog count={selectedMessageIds.size} onClose={()=>setManualDialog(false)} onSave={(callType,duration)=>{
                const ids=Array.from(selectedMessageIds);saveManualCallGroup({id:`manual_call_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,sessionId:session.id,messageIds:ids,callType,duration});setManualGroups(loadManualCallGroups());setManualDialog(false);setIsMultiSelectMode(false);setSelectedMessageIds(new Set());
            }}/>}
            {offlineMode&&pendingOfflineImage&&!isMultiSelectMode&&<OfflinePendingImage disabled={isOfflineGenerating} image={pendingOfflineImage} onRemove={()=>setPendingOfflineImage(null)} onTargetChange={role=>setPendingOfflineImage({...pendingOfflineImage,targetRole:role})}/>}
            {!isMultiSelectMode && (offlineMode ? (
                <OfflineComposer
                    hasPendingImage={!!pendingOfflineImage}
                    sceneBusy={offlineSceneBusy}
                    key={session.id}
                    ref={offlineTextInputRef}
                    isOfflineGenerating={isOfflineGenerating}
                    isSpectator={!!session.isGroup && !!session.isSpectator}
                    showEmojiPanel={showEmojiPanel}
                    enterToSendEnabled={enterToSendEnabled}
                    onToggleOfflineMode={toggleOfflineMode}
                    onCloseEmojiPanel={() => setShowEmojiPanel(false)}
                    onToggleEmojiPanel={() => { setShowEmojiPanel(!showEmojiPanel); setShowStickerPanel(false); setShowPlusMenu(false); }}
                    onSendText={handleOfflineSend}
                    onInsertImage={()=>{setOfflineImageTarget(null);setOfflineImageDialog(true);}}
                    onStopGeneration={clearOfflineGeneration}
                />
            ) : (
            <ChatTextInputBar
                ref={chatTextInputRef}
                characterName={session.isGroup && quotingMessage ? groupMemberName(session, quotingMessage.role === "user" ? GROUP_SELF_KEY : quotingMessage.senderCharacterId || "", quotingMessage.senderCharacterId ? groupCharMap.get(quotingMessage.senderCharacterId) || null : null, quotingMessage.senderName || "群成员") : quoteCharacterName}
                characterId={session.contactId}
	                stickerUserIdentityId={userIdentity?.id}
                stickerCharacterIds={session.isGroup ? session.participantIds : undefined}
	                isGroup={!!session.isGroup}
	                isSpectator={!!session.isGroup && !!session.isSpectator}
	                muteUntilMs={session.isGroup && session.groupMutes?.[GROUP_SELF_KEY] ? new Date(session.groupMutes[GROUP_SELF_KEY]).getTime() : 0}
	                isGenerating={isGenerating}
	                theaterMode={theaterMode}
	                enterToSendEnabled={enterToSendEnabled}
	                quotingMessage={quotingMessage && canQuoteChatMessage(quotingMessage) ? quotingMessage : null}
                showEmojiPanel={showEmojiPanel}
                showStickerPanel={showStickerPanel}
                showPlusMenu={showPlusMenu}
                customPlusActions={customPlusActions}
                faceToFaceEnabled={session.faceToFaceEnabled}
                onToggleFaceToFace={session.isSpectator?undefined:()=>{if(isGenerating)return;const sessions=loadChatSessions();const latest=sessions.find(item=>item.id===session.id)??session;const next=!latest.faceToFaceEnabled;saveChatSessions(sessions.map(item=>item.id===session.id?{...item,faceToFaceEnabled:next}:item));session.faceToFaceEnabled=next;refreshFaceMode(value=>value+1);}}
                onClearQuote={() => setQuotingMessage(null)}
                onToggleOfflineMode={toggleOfflineMode}
                onClosePanels={() => { setShowEmojiPanel(false); setShowStickerPanel(false); setShowPlusMenu(false); }}
	                onToggleEmojiPanel={() => { setShowEmojiPanel(!showEmojiPanel); setShowStickerPanel(false); setShowPlusMenu(false); }}
	                onToggleStickerPanel={() => { setShowStickerPanel(!showStickerPanel); setShowEmojiPanel(false); setShowPlusMenu(false); }}
	                onTogglePlusMenu={() => { setShowPlusMenu(!showPlusMenu); setShowEmojiPanel(false); setShowStickerPanel(false); }}
	                onToggleTheaterMode={toggleTheaterMode}
	                onCloseTheaterMode={closeTheaterMode}
	                onOpenRichModal={(modal) => { setShowPlusMenu(false); if(modal === "live_photo")setShowLivePhoto(true);else setRichModal(modal); }}
                onOpenCustomPlusAction={handleOpenCustomPlusAction}
                onStartVideoCall={() => { cancelFollowUp(session.id); setShowPlusMenu(false); setCallAcceptedOnIsland(false); setCallInitiator("user"); setShowVideoCall(true); }}
                onStartVoiceCall={() => { cancelFollowUp(session.id); setShowPlusMenu(false); setCallAcceptedOnIsland(false); setCallInitiator("user"); setShowVoiceCall(true); }}
                onSendText={handleSendText}
                onSendDirectorInstruction={handleDirectorInstruction}
                onStopGeneration={clearStuckGeneration}
                onTriggerAIResponse={() => void triggerAIResponse()}
                onSendSticker={(name, url) => { setShowStickerPanel(false); sendRichMessage("sticker", { label: name, stickerUrl: url }); }}
            />
            ))}

            {showConfirmMultiDelete && (
                <ConfirmDialog
                    title="删除选中消息？"
                    message={
                        multiDeleteTargetIds.length > selectedMessageIds.size
                            ? `将删除已选消息，并一并删除相邻已选消息之间的隐藏历史。实际删除 ${multiDeleteTargetIds.length} 条，删除后无法恢复。`
                            : `将删除已选的 ${multiDeleteTargetIds.length} 条消息，删除后无法恢复。`
                    }
                    icon={AlertCircle}
                    variant="danger"
                    confirmLabel="删除"
                    cancelLabel="取消"
                    onConfirm={handleMultiDeleteConfirmed}
                    onCancel={() => setShowConfirmMultiDelete(false)}
                />
            )}

            {/* Settings Panel — portaled outside session-scoped CSS, preserves chat room mount */}
            {showSettings && wrapperRef.current?.parentElement && createPortal(
                <div className="chat-settings-layer absolute inset-0 z-50">
                    <ChatSettingsPanel
                        session={session}
                        onClose={() => {
                            setShowSettings(false);
                            // Reload messages in case history was cleared
                            syncMessagesFromStorage();
                        }}
                        onOfflineJump={offlineMode ? hit => {
                            if (hit.archiveId) {
                                if (isOfflineGenerating || offlineSceneBusy || !wrapperRef.current) {
                                    showChatToast("请等待本场生成结束后再查看归档");
                                    return;
                                }
                                requestOfflineSceneAction(wrapperRef.current, hit);
                            } else {
                                const index = offlineTurns.findIndex(turn => turn.id === hit.turnId);
                                if (index < 0) { showChatToast("这条记录已变更"); return; }
                                setOfflineVisibleCount(count => Math.max(count, offlineTurns.length - index));
                                setOfflineHit(hit);
                            }
                            setShowSettings(false);
                        } : undefined}
                        onJumpToMessage={(messageId) => {
                            if (offlineMode) {
                                if (isOfflineGenerating || offlineSceneBusy) {
                                    showChatToast("请等待线下操作完成后再跳转");
                                    return;
                                }
                                toggleOfflineMode();
                            }
                            setShowSettings(false);
                            jumpToStoredMessage(messageId);
                        }}
                        onToolHistoryCleared={syncMessagesFromStorage}
                        offlineHistoryBusy={isOfflineGenerating}
                        onOfflineHistoryCleared={() => {
                            setOfflineTurns([]);
                            setOfflineVisibleCount(OFFLINE_INITIAL_LOAD);
                            setPendingOfflineUserText("");
                            offlineGenerationInputRef.current = "";
                            setActiveOfflineTarget(null);
                            setContextMenuAnchor(null);
                            setEditingOfflineTarget(null);
                            setEditingOfflineContent("");
                            showChatToast("已清空线下聊天记录");
                        }}
                        onDeleteFriend={() => onBack()}
                        onSessionDeleted={() => {
                            setShowSettings(false);
                            (onDeleted ?? onBack)();
                        }}
                    />
                </div>,
                wrapperRef.current.parentElement
            )}

            {activeCustomChatPlus && activeCustomChatPlus.presentation === "none" && (
                <div className="chat-custom-app-headless" aria-hidden="true">
                    <CustomAppRunner
                        app={activeCustomChatPlus.app}
                        launchContext={activeCustomChatPlus.launchContext}
                        embedded
                        onClose={() => setActiveCustomChatPlus(null)}
                        onNotice={showChatToast}
                    />
                </div>
            )}

            {activeCustomChatPlus && activeCustomChatPlus.presentation !== "none" && (
                <div
                    className={`chat-custom-app-layer is-${activeCustomChatPlus.presentation}`}
                    role="presentation"
                    onClick={() => setActiveCustomChatPlus(null)}
                >
                    <div
                        className="chat-custom-app-shell"
                        role="dialog"
                        aria-modal="true"
                        aria-label={activeCustomChatPlus.action.label}
                        style={{
                            "--chat-custom-app-panel-height": normalizeCustomPanelHeight(activeCustomChatPlus.action.panelHeight) ?? undefined,
                        } as React.CSSProperties}
                        onClick={event => event.stopPropagation()}
                    >
                        <div className="chat-custom-app-head">
                            <div className="chat-custom-app-title">
                                <span className="chat-custom-app-icon" aria-hidden="true">
                                    {activeCustomChatPlus.app.iconDataUrl ? <img src={activeCustomChatPlus.app.iconDataUrl} alt="" /> : <Blocks size={18} />}
                                </span>
                                <span>{activeCustomChatPlus.action.label}</span>
                            </div>
                            <button
                                type="button"
                                className="chat-custom-app-close"
                                onClick={() => setActiveCustomChatPlus(null)}
                                aria-label="关闭"
                            >
                                <X size={18} strokeWidth={2} />
                            </button>
                        </div>
                        <div className="chat-custom-app-body">
                            <CustomAppForegroundBoundary
                                key={activeCustomChatPlus.app.id}
                                appName={activeCustomChatPlus.app.name}
                                appId={activeCustomChatPlus.app.id}
                                appVersion={activeCustomChatPlus.app.version}
                                manifestId={activeCustomChatPlus.app.manifest?.id}
                                closeLabel="返回聊天"
                                onClose={() => setActiveCustomChatPlus(null)}
                            >
                                <CustomAppRunner
                                    app={activeCustomChatPlus.app}
                                    launchContext={activeCustomChatPlus.launchContext}
                                    embedded
                                    onClose={() => setActiveCustomChatPlus(null)}
                                    onNotice={showChatToast}
                                />
                            </CustomAppForegroundBoundary>
                        </div>
                    </div>
                </div>
            )}

            {/* Rich Media Input Modals */}
            {richModal === "recommend_contact" && !session.isGroup && <RecommendContactModal receiverId={session.contactId} onClose={() => setRichModal(null)} onSend={(id,note) => {
                if (isGenerating) { showChatToast("请先等待对方回复"); return; }
                const target = loadCharacters().find(c => c.id === id);
                if (!target) return;
                // Validate again at send time; another tab may have linked them meanwhile.
                if (!introductionCandidates(session.contactId).some(c => c.id === id)) { showChatToast("对方已经认识此人，或联系人范围已改变"); return; }
                if (!sendRichMessage("contact_card", { contactCardName: target.name, contactCardCharacterId: id, contactIntroduction: true, contactIntroductionNote: note.trim().slice(0,200) }, "", undefined,
                    message => introduceContact(session.contactId, id, note, message.id))) return;
                setRichModal(null);
            }}/>}
            {richModal === "voice_msg" && (
                <VoiceRecordModal
                    characterId={session.contactId}
                    onSend={(text, audioDataUrl) => {
                        setRichModal(null);
                        sendRichMessage("audio", { label: text }, "", audioDataUrl);
                    }}
                    onClose={() => setRichModal(null)}
                />
            )}
            {richModal === "text_photo" && (
                <TextPhotoModal
                    onSend={(text) => { setRichModal(null); sendRichMessage("image", { label: text }); }}
                    onClose={() => setRichModal(null)}
                />
            )}
            {showLivePhoto && <LivePhotoInput onClose={() => setShowLivePhoto(false)} onSend={live => {if(sendRichMessage("image",{label:`实况视频（${live.duration.toFixed(1)}秒），图片是按时间顺序排列的8帧，请按左到右、上到下查看。`,liveVideoId:live.videoId,liveCover:live.cover,liveDuration:live.duration,liveAudio:live.audio,liveMuted:!live.audio},"",live.sheet))setShowLivePhoto(false)}} />}
            {richModal === "photo" && (
                <PhotoInputModal
                    onSend={async (desc, imageDataUrls) => {
                        setRichModal(null);
                        const photoBatchId = imageDataUrls.length > 1 ? `photo-${Date.now()}-${Math.random().toString(36).slice(2)}` : undefined;
                        for(const imageDataUrl of imageDataUrls){
 if(imageDataUrl.startsWith('data:image/gif')){try{const blob=await(await fetch(imageDataUrl)).blob();const media=await prepareSocialMedia(new File([blob],'image.gif',{type:'image/gif'}));sendRichMessage('image',{label:desc||'GIF：按时间顺序的8帧',socialMedia:media,photoBatchId},'',media.sheet);}catch(e){showChatToast(e instanceof Error?e.message:'GIF处理失败');}}
 else sendRichMessage("image", { label: desc, photoBatchId }, "", imageDataUrl);
}
                    }}
                    onClose={() => setRichModal(null)}
                />
            )}
            {richModal === "gift" && !session.isGroup && (
                <GiftPickerModal
                    gifts={availableShoppingGifts}
                    isGroup={session.isGroup}
                    recipients={groupCharacters}
                    onSend={(gift, recipient) => {
                        const sent = sendShoppingGiftMessage(gift, recipient);
                        if (sent) setRichModal(null);
                    }}
                    onClose={() => setRichModal(null)}
                />
            )}
            {richModal === "red_packet" && (
                <RedPacketModal
                    key={`packet-${session.id}-${chatWalletIdentityId() || "default"}`}
                    mode="red_packet"
                    isGroup={session.isGroup}
                    allowCustomCurrency
                    userIdentityId={chatWalletIdentityId()}
                    onSend={(amount, label, count, currency, customCurrencyId) => {
                        const sent = sendRichMessage("red_packet", { amount, label, currency, customCurrencyId, status: "pending", count: count || 1 },"",undefined,
                            customCurrencyId?()=>setRichModal(null):undefined);
                        if (sent&&!customCurrencyId) setRichModal(null);
                    }}
                    onClose={() => setRichModal(null)}
                />
            )}
            {richModal === "transfer_target" && session.isGroup && (
                <TransferTargetModal
                    participants={groupCharacters}
                    onSelect={(char) => {
                        setTransferTarget(char);
                        setRichModal("transfer");
                    }}
                    onClose={() => setRichModal(null)}
                />
            )}
            {richModal === "transfer" && (
                <RedPacketModal
                    key={`transfer-${session.id}-${chatWalletIdentityId() || "default"}`}
                    mode="transfer"
                    allowCustomCurrency
                    userIdentityId={chatWalletIdentityId()}
                    onSend={(amount, label, _count, currency, customCurrencyId) => {
                        if (session.isGroup && transferTarget) {
                            const closeTransfer=()=>{setRichModal(null);setTransferTarget(null);};
                            const sent = sendRichMessage("transfer", {
                                amount, label, currency, customCurrencyId, status: "pending",
                                senderName: userIdentity?.name || "你",
                                recipientId: transferTarget.id,
                                recipientName: transferTarget.name,
                            },"",undefined,customCurrencyId?closeTransfer:undefined);
                            if (sent&&!customCurrencyId) closeTransfer();
                        } else {
                            const sent = sendRichMessage("transfer", { amount, label, currency, customCurrencyId, status: "pending" },"",undefined,
                                customCurrencyId?()=>setRichModal(null):undefined);
                            if (sent&&!customCurrencyId) setRichModal(null);
                        }
                    }}
                    onClose={() => { setRichModal(null); setTransferTarget(null); }}
                />
            )}
            {richModal === "location" && (
                <LocationInputModal
                    onSend={(loc) => { setRichModal(null); sendRichMessage("location", { label: loc }); }}
                    onClose={() => setRichModal(null)}
                />
            )}
            {richModal === "system_instruction" && (
                <SystemInstructionModal
                    onSend={(text) => {
                        const sent = sendSystemInstruction(text);
                        if (sent) setRichModal(null);
                    }}
                    onClose={() => setRichModal(null)}
                />
            )}

            {/* 思维链底部弹窗（Claude app 风格） */}
            {reasoningSheet && (
                <div
                    className="modal-overlay modal-overlay-bottom"
                    data-ui="modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label="思考过程"
                    onClick={() => setReasoningSheet(null)}
                >
                    <div className="modal-sheet chat-reasoning-sheet" onClick={(e) => e.stopPropagation()}>
                        <div className="chat-reasoning-sheet-handle" />
                        <div className="chat-reasoning-sheet-header">
                            <button
                                type="button"
                                className="chat-reasoning-sheet-close"
                                onClick={handleTranslateReasoning}
                                aria-label={reasoningTranslation ? "隐藏译文" : reasoningSheet.reasoningText ? "翻译思考过程" : "翻译草稿"}
                                title={reasoningTranslation ? "隐藏译文" : reasoningSheet.reasoningText ? "翻译思考过程" : "翻译草稿"}
                            >
                                {reasoningTranslating
                                    ? <Loader2 size={18} strokeWidth={2} className="animate-spin" />
                                    : <Languages size={18} strokeWidth={2} {...(reasoningTranslation ? { color: "var(--c-icon-active)" } : {})} />}
                            </button>
                            <span className="chat-reasoning-sheet-title">思考过程</span>
                            <button
                                type="button"
                                className="chat-reasoning-sheet-close"
                                onClick={() => setReasoningSheet(null)}
                                aria-label="关闭"
                            >
                                <X size={18} strokeWidth={2} />
                            </button>
                        </div>
                        <div className="chat-reasoning-sheet-body">
                            {reasoningTranslateError && (
                                <div className="chat-reasoning-translate-error">{reasoningTranslateError}</div>
                            )}
                            {reasoningTranslation && (
                                <div className="chat-reasoning-view-switch">
                                    {([["zh", "中文"], ["orig", "原文"], ["both", "对照"]] as const).map(([mode, text]) => (
                                        <button
                                            key={mode}
                                            type="button"
                                            className="chat-reasoning-view-btn"
                                            {...(reasoningViewMode === mode ? { "data-active": "" } : {})}
                                            onClick={() => setReasoningViewMode(mode)}
                                        >{text}</button>
                                    ))}
                                </div>
                            )}
                            {reasoningTranslation && reasoningViewMode !== "orig" && (
                                <div className={reasoningViewMode === "both" ? "chat-reasoning-translation" : undefined}>
                                    <BilingualTextBlock text={reasoningTranslation} mode="markdown" defaultExpanded />
                                </div>
                            )}
                            {reasoningSheet.reasoningText && (reasoningViewMode !== "zh" || !reasoningTranslation) && (
                                <BilingualTextBlock text={reasoningSheet.reasoningText} mode="markdown" defaultExpanded />
                            )}
                            {reasoningSheet.recoveredDraftText && (
                                <div className={reasoningSheet.reasoningText ? "mt-3 border-t border-dashed border-[var(--c-border)] pt-3" : undefined}>
                                    <div className="mb-2 text-xs opacity-60">{session.isGroup ? "从正文分离的本轮群聊草稿" : "从正文分离的草稿"}</div>
                                    {(reasoningSheet.reasoningText || reasoningViewMode !== "zh" || !reasoningTranslation) && (
                                        <div className="whitespace-pre-wrap break-words">{reasoningSheet.recoveredDraftText}</div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Red Packet / Transfer Detail Modal */}
            {mediaDetailMsg && (
                <MediaDetailModal
                    characterId={session.contactId}
                    msg={mediaDetailMsg}
                    userName={userIdentity?.name || "你"}
                    groupSize={session.isGroup ? (session.participantIds?.length || 0) + (session.isSpectator ? 0 : 1) : undefined}
                    onAccept={(updatedMsg, sysText, actionType) => {
                        const walletUpdatedMsg = updatedMsg.role === "assistant"
                            ? refundIncomingMoneyMessage(creditIncomingMoneyMessage(updatedMsg, actionType), actionType)
                            : updatedMsg;
                        setMessages(prev => prev.map(m => m.id === walletUpdatedMsg.id ? walletUpdatedMsg : m));
                        setMediaDetailMsg(null);
                        const claimerN = userIdentity?.name || "你";
                        const ownerN = walletUpdatedMsg.senderName || (walletUpdatedMsg.role === "assistant" ? (character?.name || "对方") : claimerN);
                        const sysMsg = pushChatMessage({
                            sessionId: session.id, role: "user", content: sysText,
                            mediaType: actionType as ChatMessage["mediaType"],
                            ...(session.isGroup ? { mediaData: { claimer: claimerN, owner: ownerN }, senderName: claimerN } : {}),
                        });
                        setMessages(prev => [...prev, sysMsg]);
                    }}
                    onClose={() => setMediaDetailMsg(null)}
                />
            )}

            {offlineMode && offlineVersionTarget && <OfflineReplyVersionDialog key={`${session.id}:${offlineVersionTarget}`} sessionId={session.id} turnId={offlineVersionTarget} busy={isOfflineGenerating||offlineSceneBusy} onClose={()=>setOfflineVersionTarget(null)} onUse={(id,fingerprint,versionsFingerprint)=>{if(isOfflineGenerating||offlineSceneBusy)return;selectChatOfflineReplyVersion(session.id,offlineVersionTarget,id,fingerprint,versionsFingerprint);setOfflineTurns(loadChatOfflineTurns(session.id));setOfflineVersionTarget(null);}}/>}

            {editingOfflineTarget && (
                <div className="chat-html-overlay" onClick={() => { setEditingOfflineTarget(null); setEditingOfflineContent(""); }}>
                    <div
                        className="g-card w-[min(84vw,420px)] max-h-[78vh] p-4 flex flex-col gap-3"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex flex-col gap-1">
                                <span className="menu-label">
                                    {editingOfflineTarget.role === "user" ? "编辑线下输入" : "编辑线下回复"}
                                </span>
                                <span className="menu-desc !mt-0">
                                    {editingOfflineTarget.role === "user"
                                        ? "保存后会更新这一轮线下历史"
                                        : "保存后更新本次线下正文；结束并归档时再统一总结"}
                                </span>
                            </div>
                            <button
                                onClick={() => { setEditingOfflineTarget(null); setEditingOfflineContent(""); }}
                                className="ui-bare-btn text-[var(--c-icon)] ts-18 leading-none"
                                type="button"
                            >✕</button>
                        </div>
                        <textarea
                            autoFocus
                            value={editingOfflineContent}
                            onChange={(e) => setEditingOfflineContent(e.target.value)}
                            className="w-full min-h-[220px] max-h-[52vh] resize-none rounded-2xl border border-[var(--c-border)] bg-[var(--c-input)] px-4 py-3 ts-14 text-[var(--c-text)] outline-none"
                        />
                        <div className="flex justify-end gap-2">
                            <button
                                onClick={() => { setEditingOfflineTarget(null); setEditingOfflineContent(""); }}
                                className="ui-btn ui-btn-outline"
                                type="button"
                            >取消</button>
                            <button
                                onClick={handleOfflineEditSave}
                                disabled={!editingOfflineContent.trim()}
                                className="ui-btn ui-btn-primary"
                                type="button"
                            >保存</button>
                        </div>
                    </div>
                </div>
            )}

            {activeDraftRecovery && mountReplyEditor(
                <ChatTextEditor layerRef={editorViewport} mode="recovery" nativeSurface={!!replyEditorHost}
                    title="恢复回复原文"
                    description="未识别到可靠的正式回复。可编辑、复制；不会写入聊天，也不会触发动作。原文仍可在 API 日志查看。"
                    value={activeDraftRecovery.text}
                    onChange={text => setDraftRecovery({ sessionId: session.id, text })}
                    onClose={() => setDraftRecovery(null)}
                    textareaLabel="模型原文"
                    onKeyDown={event => { if (event.key === "Escape") setDraftRecovery(null); }}>
                    <button type="button" className="ui-btn ui-btn-outline" onClick={() => setDraftRecovery(null)}>关闭</button>
                    <button type="button" className="ui-btn ui-btn-primary" onClick={() => copyTextToClipboard(activeDraftRecovery.text)}>复制</button>
                </ChatTextEditor>
            )}

            {!activeDraftRecovery && editingMessageId && mountReplyEditor(
                <ChatTextEditor layerRef={editorViewport} mode="message" nativeSurface={!!replyEditorHost}
                    title={editingSystemInstruction ? "编辑系统指令" : editingPhotoDescription ? "编辑照片描述" : editingMessage?.mediaType === "audio" ? "编辑语音文字" : "编辑消息"}
                    description={editingSystemInstruction ? "保存后会按当前位置更新后续上下文" : "保存后会同步更新聊天记录和后续上下文"}
                    value={editingContent} onChange={setEditingContent}
                    onClose={() => { setEditingMessageId(null); setEditingContent(""); }}>
                    <button onClick={() => { setEditingMessageId(null); setEditingContent(""); }} className="ui-btn ui-btn-outline" type="button">取消</button>
                    <button onClick={() => handleEditMessageSave(false)} disabled={!editingContent.trim()} className="ui-btn ui-btn-primary" type="button">{editingPhotoDescription ? "保存描述" : "保存"}</button>
                    {editingPhotoDescription && <button onClick={() => handleEditMessageSave(true)} disabled={!editingContent.trim()} className="ui-btn ui-btn-primary" type="button">开始生图</button>}
                </ChatTextEditor>
            )}

            {!activeDraftRecovery && (editingResponseBatchId || editingResponseRoundId) && mountReplyEditor(
                <ChatTextEditor layerRef={editorViewport} mode="reply" nativeSurface={!!replyEditorHost}
                    title="编辑本次回复" description="保存只更新回复文字，照片保留"
                    value={editingResponseContent} readOnly={savingEditedResponse} closeDisabled={savingEditedResponse}
                    onChange={setEditingResponseContent} onClose={closeReplyEditor}>
                    <button onClick={closeReplyEditor} disabled={savingEditedResponse} className="ui-btn ui-btn-outline" type="button">取消</button>
                    <button onClick={handleEditResponseSave} disabled={savingEditedResponse || !editingResponseContent.trim()} className="ui-btn ui-btn-primary" type="button">{savingEditedResponse ? "保存中…" : "保存"}</button>
                </ChatTextEditor>
            )}

            {imageGenerationFailure && (
                <GeneratedImageErrorDialog
                    message={imageGenerationFailure}
                    onClose={() => setImageGenerationFailure(null)}
                />
            )}

            {/* Chat toast notification (overlay, does not affect layout) */}
            {chatToast && (() => {
                const toast = <div className="operation-feedback-toast chat-operation-feedback" role="status" onClick={clearChatToast}>
                    {chatToast === "加载音乐中..." ? <span className="ui-loading-toast-content"><span className="ui-loading-spinner"/><span>{chatToast}</span></span> : chatToast}
                </div>;
                const host = document.getElementById("operation-feedback-host");
                return host ? createPortal(toast,host) : toast;
            })()}

            {/* 单聊语音/视频通话：内联挂载（而非提前 return），使缩小为悬浮窗时通话组件
                不被卸载，计时/字幕等状态得以保留；组件内部依据 minimized 决定渲染
                全屏界面还是左侧悬浮窗 */}
            {(showVoiceCall || showVideoCall) && session.isGroup && groupCharacters.length > 0 && <GroupCallScreen
                type={showVideoCall ? "video" : "voice"} session={session} characters={groupCharacters}
                initiator={callInitiator} initiatorName={callInitiatorName} answered={callAcceptedOnIsland}
                minimized={callMinimized} onMinimize={() => setCallMinimized(true)} onRestore={restoreFloatingCall}
                onEnd={completed => { if(completed === false){setShowVoiceCall(false);setShowVideoCall(false);setCallMinimized(false);}else returnFromCall(() => {setShowVoiceCall(false);setShowVideoCall(false);});}} />}
            {showVoiceCall && !session.isGroup && character && (
                <VoiceCallScreen
                    session={session}
                    character={character}
                    initiator={callInitiator}
                    answered={callAcceptedOnIsland}
                    minimized={callMinimized}
                    onMinimize={() => setCallMinimized(true)}
                    onRestore={restoreFloatingCall}
                    onEnd={() => returnFromCall(() => setShowVoiceCall(false))}
                />
            )}
            {showVideoCall && !session.isGroup && character && (
                <VideoCallScreen
                    session={session}
                    character={character}
                    initiator={callInitiator}
                    answered={callAcceptedOnIsland}
                    minimized={callMinimized}
                    onMinimize={() => setCallMinimized(true)}
                    onRestore={restoreFloatingCall}
                    onEnd={() => returnFromCall(() => setShowVideoCall(false))}
                />
            )}

        </div >
    );
}



