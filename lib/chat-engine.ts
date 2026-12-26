import { afterChatCommit, type ChatRetry } from "./chat-retry";
import {readOnlineThinkingEnvelope, replaceChatProtocol} from "./chat-literal-regions";
import { createChatReplyFilter } from "./chat-reply-filter";
import { statusFieldsFromContract } from "./chat-reply-structure";
import { recordErrorDiagnostic } from "./error-diagnostics";
import {nativeOnlineVoice} from './native-online-voice';
import {imagePromptLanguageInstruction} from './image-prompt-language';
import { MUSIC_SHARE_FORMAT_INSTRUCTION } from "./music-share-format";
import {inspectionIntentInstruction,extractInspectionIntent,inspectionStreamFilter} from './phone-inspection-settings';
import {phoneKnowledge,applyPhoneControl,phoneTextStream} from "./checkphone-access";
import { offlineSpeechInstruction } from "./offline-dialogue";
import {followUpIntentInstruction,extractFollowUpIntent} from "./follow-up-intent";
import { CHARACTER_REMARK_LANGUAGE_INSTRUCTION } from "./social-language-instructions";
import { loadChatOfflineSceneState } from "./chat-offline-storage";
import { buildCharacterOutputLanguageInstruction } from "./character-language";
import { worldlineContextForApp } from "./worldline-storage";
import { recordMediaDecision } from "./media-preferences";
import { translateGeneratedContent } from "./content-translation";
// lib/chat-engine.ts

import { createSseJsonParser } from "./sse-json";
import { loadCharacters } from "./character-storage";
import { loadWalletState, formatCurrencyAmount, getWalletCurrencyBalance, getWalletVisibleCurrencies } from "./wallet-storage";
import { chatCustomMoneyPrompt } from "./chat-custom-money";
import { loadSms } from "./sms-storage";
import { buildScreenEffectPromptHint } from "./chat-screen-effects";
import { emitChatPluginEvent, runChatPluginTransform } from "./chat-plugin-hooks";
import { lettersEnabled } from "./time-letters-storage";
import { currentLetters, TimeLettersReplyRejectedError } from "./time-letters-events";
import { buildChatPluginPromptFragments } from "./chat-plugin-storage";
import type { LlmRequestPayload } from "./chat-plugin-types";
import type { Character } from "./character-types";
import {
    ChatSession,
    ChatMessage,
    loadFollowUpSchedule,
    loadChatAppSettings,
    resolveMeetingInviteCardConfig,
    getMaxToolRounds,
    loadChatSessions,
    saveChatSessions,
    getLatestCharacterStateValues,
    normalizeVisionImagePromptLimit,
    resolveVisionImagePromptLimit,
    createResponseBatchId,
    createToolExecutionId,
    isSessionStreamingEnabled,
} from "./chat-storage";
import { extractTextToolDirectiveText, stripTextToolDirectives } from "./text-tool-protocol";
import { applyWithProtectedAvatarDecisionMarkers, findUserAvatarChangeIntent, inferAvatarRecommendationPlatform } from "./chat-avatar-intent";
import { buildChatProfileAutonomyPrompt, isExplicitChatProfileRequestTurn } from "./chat-profile-autonomy";
import { buildWeverseProfileAutonomyPrompt, isExplicitWeverseProfileRequestTurn } from "./weverse-profile-autonomy";
import { lysnProfilePrompt, explicitLysnProfileRequest } from "./lysn-profile-autonomy";
import { lysnPrivateChatPrompt } from "./lysn-identity";
import type { ApiConfig, PresetConfig, Prompt, PromptOrderEntry, RegexConfig } from "./settings-types";
import type { CustomAppPromptProfile } from "./custom-app-types";
import {
    resolveBinding,
    loadBindingConfig,
    loadApiConfigs,
    loadPresets,
    loadWorldBooks,
    loadRegexes,
    resolveUserIdentity,
} from "./settings-storage";
import {faceToFaceInstruction} from "./chat-face-to-face";
import { assemblePromptPayload, applyOutputRegex, type LLMMessage, type LLMContentPart } from "./llm-prompt-assembler";
import { MacroEngine, postProcessTrim } from "./macro-engine";
import { getStatusRegionConfig, isCustomStatusRegionActive, addOnlineTurnReminder, ONLINE_STATUS_MARKER, resolveStatusRegionSection, resolveStatusRegionExampleLine, resolveStatusRegionComposition, resolveStatusRegionFullExample } from "./chat-status-region";
import {
    buildProviderDebugMessages,
    buildProviderRequest,
    debugMessagesFromRequest,
    nativeToolProtocolForConfig,
    parseProviderResponse,
    parseProviderStreamDelta,
    stripHallucinatedTimestamps,
    toLlmRequestMessages,
    type LlmProviderKind,
    type LlmRequestMessage,
    type LlmToolCall,
    type LlmToolCallDelta,
    type LlmToolDefinition,
} from "./llm-provider-adapter";

import { setDebugPromptSnapshot, beginDebugTokenRound, finishDebugTokenRound, failDebugTokenRound, mergeDebugStreamUsage, type DebugTokenUsage, type DebugPromptSnapshot } from "./debug-store";
import { extractFinishReason } from "./api-helpers";
import { fetchLlmPayload } from "./llm-http";
import { loadMemoryConfig } from "./memory-storage";
import { retrieveCoreMemoriesForPrompt, retrieveMemoriesForPrompt } from "./memory-service";
import { formatCoreMemories, formatLongTermMemories } from "./memory-injector";
import { prepareShortTermContext } from "./short-term-assembler";
import { parseActionTags, dispatchActions } from "./action-parser";
import { findEnabledToolForSchema, getEnabledTools, type EnabledTool } from "./tool-storage";
import { formatToolsForPrompt, formatToolSchema } from "./tool-prompt";
import { parseToolCalls, parseToolFetches, executeToolCalls, formatToolResults } from "./tool-executor";
import type { ToolCall, ToolResult } from "./tool-executor";
import { getCustomStickerNames, getCustomStickerExample } from "./custom-sticker-storage";
import { formatCustomAppChatDirectivesForPrompt } from "./custom-app-chat-directives";
import { loadAllTracks } from "./music-storage";
import { getActiveAppTags } from "./content-tag-utils";
import { isNeteaseConfigured, getUserPlaylists, getPlaylistTracks, checkLoginStatus, loadMusicApiConfig } from "./music-service";
import { activeListenSession } from "./together-listening";
import { buildListeningLyricContext } from "./music-lyric-context";
import { buildUserPublicCalendarContext, buildCalendarScheduleMarker, getCurrentCalendarScheduleForPrompt } from "./calendar-storage";
import { getWeekStartIso } from "./calendar-utils";
import { routineConversationPrompt } from "./character-routine";
import { buildCharacterTimeContext } from "./character-time";
import { getPromptTimestampOptionsForTimeContext, resolvePromptTimeAware } from "./prompt-time";
import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { pushApiLog } from "./api-log-store";
export { getApiLogs, clearApiLogs, type DebugInfo } from "./api-log-store";
import { stripStateAndInnerForPrompt } from "./prompt-sanitizer";
import { getInternalCapability, getInternalCapabilitySubToolDefinitions } from "./internal-capability-storage";
import { isMediaStoreRef, loadMediaBlob } from "./media-cache-storage";
import {
    DEFAULT_CHAT_BILINGUAL_PROMPT,
    DEFAULT_GROUP_CHAT_BILINGUAL_PROMPT,
    DEFAULT_GROUP_OFFLINE_CHAT_BILINGUAL_PROMPT,
    DEFAULT_OFFLINE_CHAT_BILINGUAL_PROMPT,
    resolveBilingualPrompt,
} from "./bilingual-prompt-defaults";
import { parseOfflineResponse, extractThinkingTag, type ParsedOfflineResponse } from "./chat-offline-storage";
import { throwIfAborted } from "./abort-utils";
import { armShortcutContinuation, SHORTCUT_VISION_OFF_NOTE, type ShortcutContinuationHandle, type ShortcutContinuationStyle } from "./shortcut-continuation-client";



export class ChatEngineError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ChatEngineError";
    }
}

export class UnresolvedChatDraftError extends ChatEngineError {
    constructor(readonly original: string) {
        super("未能安全分离模型草稿和正式回复；原文已保留，未作为聊天发送。");
        this.name = "UnresolvedChatDraftError";
    }
}

type ChatReplyFilterScope = { appTags?: string[]; debugSessionId?: string; recoverLocalDraft?: boolean; groupMemberNames?: readonly string[]; lettersRequestId?: string };

function makeChatReplyFilter(purpose: string, options?: ChatReplyFilterScope, meta?: { characterName?: string; userName?: string }) {
    const groupNames = purpose === "group_chat" && options?.recoverLocalDraft && options.groupMemberNames?.length
        ? options.groupMemberNames : undefined;
    const enabled = (purpose === "chat" || !!groupNames) && !options?.appTags?.includes("offline");
    const config = enabled && options?.debugSessionId ? getStatusRegionConfig(options.debugSessionId, !groupNames) : undefined;
    const mode = config ? (config.mode === "off" ? "off" : isCustomStatusRegionActive(config) ? "custom" : "native") : undefined;
    return createChatReplyFilter(enabled, mode, enabled && options?.recoverLocalDraft === true, groupNames, Boolean(options?.lettersRequestId), mode === "custom" && config ? statusFieldsFromContract(config.contract) : undefined, meta);
}

function checkUnresolvedChatDraft(
    reply: ReturnType<typeof createChatReplyFilter>,
    config: ApiConfig,
    characterName: string | undefined,
    options: Parameters<typeof apiLogChannelFor>[0],
    reasoning?: string,
): void {
    const text = reply.unresolvedDraft;
    if (!text) return;
    // Never round-trip unresolved text through a response plugin, formatter,
    // renderer, or tool parser. Keep the exact bytes in the existing raw log.
    pushApiLog({ ...apiLogChannelFor(options), model: config.defaultModel, characterName, messages: [], rawResponse: text, reasoning });
    throw new UnresolvedChatDraftError(text);
}

export { TimeLettersReplyRejectedError } from "./time-letters-events";

function requireDeliverableLettersReply(sessionId: string, requestId: string | undefined, text: string, characterId: string): string {
    if (!requestId) return text;
    const verdict = currentLetters()?.validateGeneratedReply({ sessionId, requestId, text });
    if (verdict?.allowed === true) return applyPhoneControl(characterId, verdict.text);
    throw new TimeLettersReplyRejectedError();
}

const LLM_IMAGE_MAX_SIDE = 512;
const LLM_IMAGE_JPEG_QUALITY = 0.72;

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("图片读取失败"));
        reader.readAsDataURL(blob);
    });
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(url);
            resolve(image);
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error("图片解码失败"));
        };
        image.src = url;
    });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob | null> {
    return new Promise((resolve) => {
        canvas.toBlob(resolve, mimeType, quality);
    });
}

function dataUrlToBlob(dataUrl: string): Blob | null {
    const match = dataUrl.match(/^data:([^;,]+)(;base64)?,(.*)$/);
    if (!match) return null;
    const mimeType = match[1] || "application/octet-stream";
    const isBase64 = Boolean(match[2]);
    try {
        const raw = isBase64 ? atob(match[3]) : decodeURIComponent(match[3]);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
        return new Blob([bytes], { type: mimeType });
    } catch {
        return null;
    }
}

export async function readCompressedImageDataUrl(blob: Blob): Promise<string> {
    return (await rasterizeImageBlobToJpegDataUrl(blob)) ?? blobToDataUrl(blob);
}

async function rasterizeImageBlobToJpegDataUrl(blob: Blob): Promise<string | null> {
    if (typeof document === "undefined" || typeof Image === "undefined") {
        return null;
    }

    try {
        const image = await loadImageFromBlob(blob);
        const sourceWidth = image.naturalWidth || image.width;
        const sourceHeight = image.naturalHeight || image.height;
        if (!sourceWidth || !sourceHeight) return null;

        const scale = Math.min(1, LLM_IMAGE_MAX_SIDE / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return null;

        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);

        const compressed = await canvasToBlob(canvas, "image/jpeg", LLM_IMAGE_JPEG_QUALITY);
        return compressed ? blobToDataUrl(compressed) : null;
    } catch {
        return null;
    }
}

function getImageRefMimeType(imageRef: string): string {
    const match = imageRef.match(/^data:([^;,]+)/i);
    return match?.[1]?.toLowerCase() ?? "";
}

function isGifMimeType(mimeType: string | undefined): boolean {
    return (mimeType || "").toLowerCase().includes("image/gif");
}

function isLikelyGifImageRef(imageRef: string): boolean {
    if (/^data:image\/gif[;,]/i.test(imageRef)) return true;
    try {
        const parsed = new URL(imageRef);
        return parsed.pathname.toLowerCase().endsWith(".gif");
    } catch {
        return /\.gif(?:$|[?#])/i.test(imageRef);
    }
}

async function fetchRemoteImageBlob(url: string): Promise<Blob | null> {
    if (typeof fetch === "undefined") return null;
    try {
        const response = await fetch(url);
        if (!response.ok) return null;
        return response.blob();
    } catch {
        return null;
    }
}

export async function resolveCompressedImageDataUrl(imageRef: string): Promise<string | null> {
    if (isMediaStoreRef(imageRef)) {
        const result = await loadMediaBlob(imageRef);
        return result ? readCompressedImageDataUrl(result.blob) : null;
    }
    if (imageRef.startsWith("data:image/")) {
        const blob = dataUrlToBlob(imageRef);
        return blob ? readCompressedImageDataUrl(blob) : imageRef;
    }
    return imageRef;
}

type VisionImageResolveResult =
    | { url: string }
    | { drop: true }
    | { keep: true };

async function resolveVisionImageRefForApi(imageRef: string): Promise<VisionImageResolveResult> {
    if (isMediaStoreRef(imageRef)) {
        const result = await loadMediaBlob(imageRef);
        if (!result) return { keep: true };
        if (isGifMimeType(result.mimeType) || isGifMimeType(result.blob.type)) {
            const staticDataUrl = await rasterizeImageBlobToJpegDataUrl(result.blob);
            return staticDataUrl ? { url: staticDataUrl } : { drop: true };
        }
        return { url: await readCompressedImageDataUrl(result.blob) };
    }

    if (imageRef.startsWith("data:image/")) {
        const blob = dataUrlToBlob(imageRef);
        if (!blob) return { keep: true };
        if (isGifMimeType(getImageRefMimeType(imageRef)) || isGifMimeType(blob.type)) {
            const staticDataUrl = await rasterizeImageBlobToJpegDataUrl(blob);
            return staticDataUrl ? { url: staticDataUrl } : { drop: true };
        }
        return { url: await readCompressedImageDataUrl(blob) };
    }

    try {
        const parsed = new URL(imageRef);
        const isLegacyShortcutMedia = parsed.pathname === "/api/push/shortcut-commands/media";
        const isShortcutResultMedia = parsed.pathname.endsWith("/functions/v1/push-shortcut-result")
            && parsed.searchParams.get("download") === "1";
        if (isLegacyShortcutMedia || isShortcutResultMedia) return { drop: true };
    } catch {
        // 非 URL 引用继续交给下方的常规判断。
    }

    if (isLikelyGifImageRef(imageRef)) {
        const blob = await fetchRemoteImageBlob(imageRef);
        if (!blob) return { drop: true };
        const staticDataUrl = await rasterizeImageBlobToJpegDataUrl(blob);
        return staticDataUrl ? { url: staticDataUrl } : { drop: true };
    }

    return { url: imageRef };
}

export async function prepareVisionPromptImageMessage(msg: ChatMessage): Promise<void> {
    const diary=msg.mediaData?.cityDiarySnapshot;
    if(diary && !msg.mediaData?.snapshotVisionOmitted){
        const urls:string[]=[];
        for(const ref of diary.photos||[]){
            const index=diary.photos!.indexOf(ref);
            if(ref.startsWith('text://') || diary.photoDescriptions?.[index])continue;
            try{
                const raw=ref.startsWith('asset://')?await (await import('./chat-asset-storage')).getChatImageFromIndexedDB(ref.slice(8)):ref;
                if(!raw)continue;
                const result=await resolveVisionImageRefForApi(raw);
                if('url' in result && /^(data:image\/|https?:)/.test(result.url))urls.push(result.url);
            }catch{ /* A missing photo never prevents sending the rest of the snapshot. */ }
        }
        msg.mediaData={...msg.mediaData,snapshotImageUrls:urls};
        return;
    }
    if (msg.mediaType === "sticker") {
        if (msg.role !== "user") return;
        const stickerUrl = msg.mediaData?.stickerUrl?.trim();
        if (!stickerUrl) return;
        const result = await resolveVisionImageRefForApi(stickerUrl);
        if ("url" in result) {
            msg.mediaData = { ...(msg.mediaData ?? {}), stickerUrl: result.url };
        } else if ("drop" in result) {
            msg.mediaData = { ...(msg.mediaData ?? {}), stickerUrl: undefined };
        }
        return;
    }

    if (!isVisionPromptImageMessage(msg) || !msg.mediaUrl) return;
    // Offline Chat cards and manual uploads use asset:// IDs in the local image DB.
    // Resolve them before invoking the regular vision compression pipeline.
    if (msg.mediaUrl.startsWith("asset://")) {
        const raw=await (await import("./chat-asset-storage")).getChatImageFromIndexedDB(msg.mediaUrl.slice(8));
        if (!raw) { msg.mediaUrl=undefined; return; }
        msg.mediaUrl=raw;
    }
    const result = await resolveVisionImageRefForApi(msg.mediaUrl);
    if ("url" in result) {
        msg.mediaUrl = result.url;
    } else if ("drop" in result) {
        msg.mediaUrl = undefined;
    }
}

function isVisionPromptImageMessage(msg: ChatMessage): boolean {
    return Boolean(msg.mediaData?.cityDiarySnapshot?.photos?.some((ref,index)=>!ref.startsWith("text://")&&!msg.mediaData?.cityDiarySnapshot?.photoDescriptions?.[index])&&!msg.mediaData?.snapshotVisionOmitted)
        || msg.mediaType === "image"
        || (msg.role === "user" && msg.mediaType === "sticker" && Boolean(msg.mediaData?.stickerUrl))
        || (msg.mediaType === "media_file" && msg.mediaData?.fileType === "image");
}

function hasVisionPromptImageData(msg: ChatMessage): boolean {
    if(msg.mediaData?.cityDiarySnapshot)return !msg.mediaData.snapshotVisionOmitted;
    return msg.mediaType === "sticker"
        ? Boolean(msg.mediaData?.stickerUrl)
        : Boolean(msg.mediaUrl);
}

function stripVisionPromptImageData(msg: ChatMessage): ChatMessage {
    if(msg.mediaData?.cityDiarySnapshot)return {...msg,mediaData:{...msg.mediaData,snapshotVisionOmitted:true,snapshotImageUrls:undefined}};
    if (msg.mediaType === "sticker") {
        return {
            ...msg,
            mediaData: {
                ...(msg.mediaData ?? {}),
                stickerUrl: undefined,
            },
        };
    }
    return { ...msg, mediaUrl: undefined };
}

export function applyVisionImagePromptLimit(history: ChatMessage[], limitValue: unknown): ChatMessage[] {
    const limit = normalizeVisionImagePromptLimit(limitValue);
    let remaining = limit;

    for (let index = history.length - 1; index >= 0; index -= 1) {
        const msg = history[index];
        if (!isVisionPromptImageMessage(msg) || !hasVisionPromptImageData(msg)) continue;
        if (remaining > 0) {
            remaining -= 1;
            continue;
        }
        history[index] = stripVisionPromptImageData(msg);
    }

    return history;
}

// API 调用日志存储已抽到 ./api-log-store（聊天引擎与 simpleLLMCall 通用），
// 本文件通过上方 re-export 保持 getApiLogs/clearApiLogs/DebugInfo 的对外路径不变。

export type DebugPromptRequestOptions = {
    appId?: string;
    operation?: string;
    appTags?: string[];
    debugSessionId?: string;
};

type ChatPromptBuildOptions = {
    retry?: ChatRetry;
    /** Only for the main online chat's local message delivery. Never added to the prompt. */
    recoverOnlineDraft?: boolean;
    onlineStatusReminder?: boolean;
    lettersRequestId?: string;
    /** Per-call output contract; appended only to this request, never persisted as conversation history. */
    callFormatInstruction?: string;
    followUpCount?: number;
    followUpDelay?: number;
    timedWakeElapsedMinutes?: number;
    timedWakeIntent?: string;
    periodCareContext?: string;
    appId?: string;
    operation?: string;
    appTags?: string[];
    attachedImages?: string[];
    excludeOfflineSessionId?: string;
    excludeRecentEntryIds?: string[];
    promptProfile?: CustomAppPromptProfile;
    extraWorldBookIds?: string[];
    worldBookActivationContext?: string;
    activateAllWorldBooks?: boolean;
    toolsAllowed?: boolean;
    forceEnableTools?: boolean;
};

function matchesPromptProfileRef(prompt: { identifier: string; name?: string }, refs: Set<string>): boolean {
    return refs.has(prompt.identifier) || Boolean(prompt.name && refs.has(prompt.name));
}

export function applyCustomPromptProfileToPreset(preset: PresetConfig, profile: CustomAppPromptProfile): PresetConfig {
    const include = new Set((profile.include ?? []).map(item => item.trim()).filter(Boolean));
    const exclude = new Set((profile.exclude ?? []).map(item => item.trim()).filter(Boolean));
    const includeEnabled = include.size > 0;
    const allowedPrompts = preset.prompts.filter(prompt => {
        if (prompt.forbid_overrides) return true;
        if (exclude.size > 0 && matchesPromptProfileRef(prompt, exclude)) return false;
        if (includeEnabled && !matchesPromptProfileRef(prompt, include)) return false;
        return true;
    });
    const allowedIdentifiers = new Set(allowedPrompts.map(prompt => prompt.identifier));
    const promptOrder = preset.prompt_order
        ?.filter(entry => {
            if (exclude.has(entry.identifier)) return false;
            if (includeEnabled) return include.has(entry.identifier) || allowedIdentifiers.has(entry.identifier);
            return allowedIdentifiers.has(entry.identifier) || !preset.prompts.some(prompt => prompt.identifier === entry.identifier);
        })
        .map(entry => ({ ...entry }));
    return {
        ...preset,
        prompts: allowedPrompts.map(prompt => ({ ...prompt })),
        prompt_order: promptOrder,
    };
}

function mergeAppTags(base: string[] | undefined, extra: string[] | undefined, fallbackAppId: string): string[] | undefined {
    const baseTags = (base ?? []).map(tag => tag.trim()).filter(Boolean);
    const extraTags = (extra ?? []).map(tag => tag.trim()).filter(Boolean);
    const hasExplicitBase = Array.isArray(base);
    const isCustomApp = fallbackAppId.startsWith("custom_app:");
    if (baseTags.length === 0 && extraTags.length === 0) {
        if (hasExplicitBase && isCustomApp) return [];
        return undefined;
    }
    const tags = new Set<string>(baseTags.length > 0 ? baseTags : (isCustomApp ? [] : [fallbackAppId]));
    for (const tag of extraTags) {
        const trimmed = tag.trim();
        if (trimmed) tags.add(trimmed);
    }
    return Array.from(tags);
}

/** 从输出正文中剥离思维链标签块（仅标签解析开启时用于清洗展示文本）。 */
export function stripOnlineThinkingTag(rawOutput: string, tag: string): string {
    return readOnlineThinkingEnvelope(rawOutput,tag).text;
}
export function extractOnlineThinkingTag(rawOutput:string,tag:string):string {
    return readOnlineThinkingEnvelope(rawOutput,tag).thinking;
}

/** 剔除预设配置的文本片段（如 <思考结束> 残留标签）。字面量删除，不走正则，避免编译/回溯开销。 */
export function stripPresetTexts(text: string, preset: PresetConfig | null | undefined): string {
    const list = preset?.strip_texts;
    if (!list || list.length === 0 || !text) return text;
    let result = text;
    for (const s of list) {
        if (s) result = result.split(s).join("");
    }
    return result;
}



function getPromptFilterTags(prompt: Prompt): string[] | null {
    if (prompt.tags && prompt.tags.length > 0) return prompt.tags;
    const legacy: string[] = [];
    if (prompt.featureTag) legacy.push(prompt.featureTag);
    if (prompt.followUpOnly) legacy.push("followup");
    return legacy.length > 0 ? legacy : null;
}

function isPresetPromptEnabled(prompt: Prompt, promptOrder?: PromptOrderEntry[]): boolean {
    const orderEntry = promptOrder?.find(entry => entry.identifier === prompt.identifier);
    return orderEntry ? orderEntry.enabled : prompt.enabled;
}

function presetIncludesToolsMacro(preset: PresetConfig | null, appId: string, appTags: string[] | undefined): boolean {
    if (!preset) return false;
    const activeTags = appTags ? [...appTags] : [appId];
    return preset.prompts.some(prompt => {
        if (!isPresetPromptEnabled(prompt, preset.prompt_order)) return false;
        if (!/\{\{\s*tools\s*\}\}/.test(prompt.content)) return false;
        if (prompt.marker) return true;
        const promptTags = getPromptFilterTags(prompt);
        return !promptTags || promptTags.every(tag => activeTags.includes(tag));
    });
}

const EMPTY_GENERATE_CONTINUATION_PROMPT = "用户没有发送新消息，本次请求由你主动联系用户。没有聊天记录时，结合人设、既有关系和记忆自然开口，不默认双方初次认识。有聊天记录时，结合上文、间隔时间和当前状态，自行选择延续话题、分享新事情或开启新话题。可以按性格询问用户为什么没回复，但不要默认用户故意冷落你。不要编造用户刚说过的话，也不要回应触发指令本身。系统提示、工具结果和内部规则不是用户的话，不要复述。";

function shouldApplyEmptyGenerateGuard(config: ApiConfig): boolean {
    return config.preventEmptyGenerateRambling === true;
}

// 表情包通常只有 mediaData。检索时保留同一轮的文字，遇到上轮回复即停止。
function getStickerTurn(history: ChatMessage[]) {
    const last = history.at(-1);
    if (!last || last.mediaType !== "sticker" || !isRealUserHistoryMessage(last)) return;

    const describe = (msg: ChatMessage) => `[表情包:${msg.mediaData?.label?.trim() || "表情"}]`;
    // 限制长串连发对记忆检索的开销，优先保留最近的内容。
    let query = "";
    const limit = 1024;
    for (let i = history.length - 1; i >= 0 && query.length < limit; i--) {
        const msg = history[i];
        if (msg.role !== "user") break;
        if (!isRealUserHistoryMessage(msg)) continue;
        const body = msg.content.trim();
        const label = msg.mediaType === "sticker" ? describe(msg) : "";
        const part = body && body !== label ? `${body} ${label}`.trim() : label;
        if (part) query = `${part} ${query}`.trim().slice(-limit);
    }
    return { id: last.id, description: describe(last), query };
}

function isRealUserHistoryMessage(message: ChatMessage): boolean {
    if (message.role !== "user") return false;
    if (message.isRetracted) return false;
    if (message.mediaType === "tool_result"
        || message.mediaType === "tool_notice"
        || message.mediaType === "memory_write_request") return false;
    return Boolean(
        message.content.trim()
            || message.mediaType
            || message.mediaUrl
            || message.mediaData,
    );
}

/** history 末尾是工具流程消息（工具结果/工具通知/记忆写入请求）→ 当前处于同一次生成的工具循环中段。 */
function isToolFlowHistoryMessage(message: ChatMessage): boolean {
    return message.mediaType === "tool_result"
        || message.mediaType === "tool_notice"
        || message.mediaType === "memory_write_request";
}

/** history 末尾是拉黑/解除拉黑短期记忆事件 → 允许角色基于该事件作出反应。 */
function isBlacklistEventHistoryMessage(message: ChatMessage): boolean {
    return message.role === "system"
        && (message.mediaData?.blacklistEvent === "block" || message.mediaData?.blacklistEvent === "unblock");
}

/** 日志分流：工坊（appId === "qa"）经聊天引擎发出的调用（答疑 Agent 原生工具循环）归工坊环，
 *  其余归底层调用日志环。channel 不能硬编码——工坊的 Agent 循环复用 sendLLMToolStreamRequest，
 *  旧逻辑靠 characterName === "工坊" 分流，改成显式字段后必须从 appId 派生，否则工坊记录漏进主环。 */
function apiLogChannelFor(options?: { logAppId?: string; appId?: string; appTags?: string[] }) {
    const appId = options?.appId || options?.appTags?.find(tag => tag === "chat" || tag === "group_chat");
    const channel = appId === "qa" ? "qa" as const : "chat" as const;
    const momentAction = appId === "moments"
        ? options?.appTags?.find(tag => ["post", "comment", "reply", "npc", "npc_reply"].includes(tag))
        : undefined;
    return { source: channel, channel, appId: options?.logAppId ?? appId, momentAction, offline: options?.appTags?.includes("offline") ?? false };
}

export function appendEmptyGenerateGuardMessage(
    messages: LLMMessage[],
    config: ApiConfig,
    history: ChatMessage[],
): void {
    if (!shouldApplyEmptyGenerateGuard(config)) return;

    // 判定用户这次是否真的输入了新消息：看原始对话 history 的末尾，而不是组装后的 messages。
    // 原因：预设里 role=assistant 的条目（例如「模型输出格式」放在 chatHistory 标记之后）会以
    // assistant 角色注入到 messages 末尾，旧逻辑「最后一条 assistant 之后没有 user」就会把
    // 「用户已输入」误判成「未输入」，错误追加续写提示（EMPTY_GENERATE_CONTINUATION_PROMPT）。
    // history 末尾是真实用户消息（含图片/红包等媒体输入）→ 本次是正常回复，不追加续写提示；
    // 末尾是 assistant / system（如 follow-up 静默提示）→ 用户未输入新消息，照常追加；
    // 末尾是工具流程消息（tool_result / tool_notice / memory_write_request）→ 本次请求是
    // 同一次生成在工具循环中的延续，续写提示反而会干扰模型基于工具结果作答（提示词里
    // 明确禁止引用工具结果），同样不追加。
    const lastHistoryMessage = history[history.length - 1];
    if (lastHistoryMessage && (isRealUserHistoryMessage(lastHistoryMessage) || isToolFlowHistoryMessage(lastHistoryMessage))) {
        return;
    }
    // 仿真拉黑事件豁免：末尾是拉黑/解除拉黑事件时，角色必须对此作出反应——
    // 续写压制提示里的「禁止引用或复述系统消息」会把这次知情反应整个压掉
    if (lastHistoryMessage && isBlacklistEventHistoryMessage(lastHistoryMessage)) {
        return;
    }

    messages.push({ role: "user", content: EMPTY_GENERATE_CONTINUATION_PROMPT });
}

export function publishDebugPromptSnapshot(params: {
    request: ReturnType<typeof buildProviderRequest>;
    config: ApiConfig;
    preset: PresetConfig | null;
    meta?: { characterName?: string; userName?: string };
    options?: DebugPromptRequestOptions;
    requestKind: "completion" | "native-tools" | "native-tools-stream";
    tools?: LlmToolDefinition[];
    actualRequest?: boolean;
    
}): DebugPromptSnapshot {
    const { request, config, preset, meta, options, requestKind, tools } = params;
    const snapshot: DebugPromptSnapshot = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: new Date().toISOString(),
        requestKind,
        provider: config.provider,
        providerKind: request.providerKind,
        model: config.defaultModel,
        appId: options?.appId ?? "chat",
        operation: options?.operation,
        appTags: options?.appTags,
        sessionId: options?.debugSessionId,
        characterName: meta?.characterName,
        presetName: preset?.name || "默认预设",
        messages: debugMessagesFromRequest(request),
        
        tools: tools?.map(tool => ({ name: tool.name, description: tool.description })),
        toolPayload: request.body.tools ? JSON.stringify(request.body.tools, null, 2) : undefined,
    };
    if (typeof window !== "undefined") {
        setDebugPromptSnapshot(snapshot);
        if (params.actualRequest) beginDebugTokenRound(snapshot, tools, request.messagesForLog);
    }
    return snapshot;
}

// Re-export for backward compatibility — canonical source is api-helpers.ts
export { determineBaseUrl } from "./api-helpers";

type PreparedApiMessage = {
    role: string;
    content: string | LLMContentPart[];
    marker?: string;
};

/**
 * 聊天插件 llm.request 织入：让插件在请求发出前改写 messages / 采样参数。
 * 四个 sendLLM*Request 入口统一走这里；无插件时零开销直通。
 */
async function prepareChatLlmRequest<T extends { role: string }>(
    preset: PresetConfig | null,
    messages: T[],
    purpose: string,
    sessionId?: string,
    lettersRequestId?: string,
): Promise<{ messages: T[]; preset: PresetConfig | null }> {
    messages=[{role:"system",content:nativeOnlineVoice(purpose)+"\n"+imagePromptLanguageInstruction()} as unknown as T,...messages];
    if (typeof window === "undefined") return { messages, preset };
    const request = {
        messages: messages as unknown as LlmRequestPayload["messages"],
        purpose,
        sessionId,
        lettersRequestId,
    };
    const prepared = currentLetters()?.beforeRequest(request) ?? request;
    const payload = await runChatPluginTransform("llm.request", {
        messages: prepared.messages, sessionId, purpose, pluginRequestId: lettersRequestId,
    });
    if (sessionId && lettersRequestId && purpose === "chat" &&
        !currentLetters()?.canGenerateReply({ sessionId, requestId: lettersRequestId })) {
        throw new TimeLettersReplyRejectedError();
    }
    let nextPreset = preset;
    if (preset && (payload.temperature !== undefined || payload.maxTokens !== undefined)) {
        nextPreset = { ...preset };
        if (payload.temperature !== undefined) nextPreset.temperature = payload.temperature;
        if (payload.maxTokens !== undefined) nextPreset.openai_max_tokens = payload.maxTokens;
    }
    const nextMessages = Array.isArray(payload.messages)
        ? payload.messages as unknown as T[]
        : messages;
    // 手机和插件会追加规则。只移动普通私聊的格式提醒，不拆散工具调用与结果。
    if (purpose === "chat" && !lettersRequestId) {
        const index = nextMessages.findIndex(message => {
            const rule = message as { marker?: string; _debugMeta?: { marker?: string } };
            return message.role === "system" && (rule.marker ?? rule._debugMeta?.marker) === ONLINE_STATUS_MARKER;
        });
        if (index >= 0 && index < nextMessages.length - 1 && nextMessages.slice(index + 1).every(m => m.role === "system")) {
            const ordered = nextMessages.slice();
            ordered.push(...ordered.splice(index, 1));
            return { messages: ordered, preset: nextPreset };
        }
    }
    return { messages: nextMessages, preset: nextPreset };
}

/** 聊天插件 llm.response 织入：模型原始回复在内置正则处理前交给插件改写 */
async function applyChatPluginLlmResponse(text: string, purpose: string, sessionId?: string): Promise<string> {
    if (typeof window === "undefined") return text;
    const payload = await runChatPluginTransform("llm.response", { text, sessionId, purpose });
    return typeof payload.text === "string" ? payload.text : text;
}

export function prepareMessagesForApi(
    provider: string,
    messages: LLMMessage[],
): {
    apiMessages: PreparedApiMessage[];
    extractedSystemPrompt?: string;
} {
    void provider;
    const apiMessages: PreparedApiMessage[] = [];
    for (const message of toLlmRequestMessages(messages)) {
        if (message.role === "tool") {
            apiMessages.push({
                role: "tool",
                content: `[tool_result name="${message.name}" tool_call_id="${message.toolCallId}"]\n${message.content}`,
                marker: message.marker,
            });
            continue;
        }
        if (message.role === "assistant" && message.toolCalls?.length) {
            const toolCallText = message.toolCalls
                .map(call => `[tool_call id="${call.id}" name="${call.name}"] ${JSON.stringify(call.args)}`)
                .join("\n");
            apiMessages.push({
                role: "assistant",
                content: [message.content, toolCallText].filter(Boolean).join("\n"),
                marker: message.marker,
            });
            continue;
        }
        apiMessages.push({
            role: message.role,
            content: message.content,
            marker: message.marker,
        });
    }
    return { apiMessages };
}

export function previewMessagesForApi(
    config: ApiConfig,
    preset: PresetConfig | null,
    messages: LLMMessage[],
): LLMMessage[] {
    return buildProviderDebugMessages(config, preset, messages).map(message => ({
        role: message.role as LLMMessage["role"],
        content: message.content,
        _debugMeta: { marker: message.marker },
    }));
}

export type ChatCompletionStreamResult = {
    content: string;
    recoveredDraft?: string;
    rawResponse: string;
    providerKind: LlmProviderKind;
};

export type ChatCompletionStreamCallbacks = {
    onDelta?: (text: string) => void | Promise<void>;
    onPreviewReset?: () => void;
    onReasoningDelta?: (text: string) => void | Promise<void>;
    onToolCallStart?: (info: { id: string; name: string; index: number }) => void | Promise<void>;
};

function attachExternalAbort(internal: AbortController, external?: AbortSignal): () => void {
    if (!external) return () => {};
    if (external.aborted) {
        internal.abort();
        return () => {};
    }
    const handler = () => internal.abort();
    external.addEventListener("abort", handler);
    return () => external.removeEventListener("abort", handler);
}

function parseSseEvents(buffer: string): { events: string[]; rest: string } {
    const normalized = buffer.replace(/\r\n/g, "\n");
    const parts = normalized.split("\n\n");
    return {
        events: parts.slice(0, -1),
        rest: parts[parts.length - 1] || "",
    };
}

function createStreamingTimestampStripper() {
    const tailLength = 64;
    let pending = "";
    return {
        push(text: string): string {
            pending += text;
            if (pending.length <= tailLength) return "";
            let emitEnd = pending.length - tailLength;
            const nearbyParen = pending.lastIndexOf("(", emitEnd);
            if (nearbyParen >= Math.max(0, emitEnd - tailLength)) {
                emitEnd = nearbyParen;
            }
            if (emitEnd <= 0) return "";
            const emit = pending.slice(0, emitEnd);
            pending = pending.slice(emitEnd);
            return stripHallucinatedTimestamps(emit);
        },
        flush(): string {
            const emit = stripHallucinatedTimestamps(pending);
            pending = "";
            return emit;
        },
    };
}

function cleanPreservedProviderText(text: string, providerKind: LlmProviderKind): string {
    return stripHallucinatedTimestamps(providerKind === "openai-compatible" ? text.trim() : text);
}

function readCompleteReplyText(reply: ReturnType<typeof createChatReplyFilter>, text: string, preservedSourceKind?: LlmProviderKind): string {
    const start = reply.push(text);
    const tail = reply.flush();
    const accepted = reply.replacement ?? (start + tail);
    // The filter sees exact provider text. Only the accepted chat is subject
    // to the same timestamp cleanup, not the local draft or its raw API log.
    return preservedSourceKind ? cleanPreservedProviderText(accepted, preservedSourceKind) : accepted;
}

function createStreamingReplyText(
    reply: ReturnType<typeof createChatReplyFilter>,
    onDelta: (text: string, final: boolean) => void | Promise<void>,
    stripTimestamps = true,
    onPreviewReset?: () => void,
) {
    const stripper = stripTimestamps ? createStreamingTimestampStripper() : { push: (text: string) => text, flush: () => "" };
    let content = "";
    async function append(text: string, final: boolean) {
        if (!text) return;
        content += text;
        await onDelta(text, final);
    }
    return {
        push: (text: string) => append(stripper.push(reply.push(text)), false),
        async finish() {
            const tail = reply.flush();
            if (reply.replacement !== undefined) {
                // Provider deltas are only a provisional preview. If the complete
                // turn supplies a trustworthy boundary, replace the accumulator
                // before any plugin transform, action parser or message saving.
                if (content) {
                    try { onPreviewReset?.(); } catch { /* Display cleanup must not affect delivery. */ }
                }
                return stripTimestamps ? stripHallucinatedTimestamps(reply.replacement) : reply.replacement;
            }
            await append(stripper.push(tail) + stripper.flush(), true);
            return content;
        },
    };
}

function emptyResponseDetails(data: unknown): {
    finishReason?: string;
    blockReason?: string;
    safetyRatings?: unknown;
    message: string;
} {
    const d = data && typeof data === "object" ? data as Record<string, unknown> : {};
    const finishReason = extractFinishReason(d);
    const candidates = Array.isArray(d.candidates) ? d.candidates : [];
    const firstCandidate = candidates[0] && typeof candidates[0] === "object" ? candidates[0] as Record<string, unknown> : {};
    const promptFeedback = d.promptFeedback && typeof d.promptFeedback === "object" ? d.promptFeedback as Record<string, unknown> : {};
    const blockReason = typeof promptFeedback.blockReason === "string" ? promptFeedback.blockReason : undefined;
    const safetyRatings = firstCandidate.safetyRatings;
    const message = `LLM returned empty content${finishReason ? ` (finishReason: ${finishReason})` : ""}${blockReason ? ` (blockReason: ${blockReason})` : ""}.`;
    return { finishReason, blockReason, safetyRatings, message };
}

type ChatStreamScope = { debugSessionId?: string; lettersRequestId?: string };

function emitChatStreamDelta(chunk: string, purpose: string, options?: ChatStreamScope) {
    const sessionId = options?.debugSessionId;
    currentLetters()?.stream({ sessionId, purpose, requestId: options?.lettersRequestId });
    emitChatPluginEvent("llm.streamChunk", { chunk, sessionId, purpose });
}

// Draft separation can hold the UI output even while the provider is working.
// Record the first real delta for Time Letters without sending provider text or tool arguments.
function observeLettersProviderStream(purpose: string, options?: ChatStreamScope) {
    if (!options?.debugSessionId || !options.lettersRequestId || purpose !== "chat") return undefined;
    const { debugSessionId: sessionId, lettersRequestId: requestId } = options;
    let seen = false;
    return () => {
        if (seen) return;
        seen = true;
        currentLetters()?.stream({ sessionId, purpose, requestId });
    };
}

async function readSseStream(
    reply: ReturnType<typeof createChatReplyFilter>,
    response: Response,
    providerKind: ChatCompletionStreamResult["providerKind"],
    callbacks?: ChatCompletionStreamCallbacks,
    stripTimestamps = true,
    onUsage?: (usage: unknown) => void,
    onProviderActivity?: () => void,
): Promise<{ content: string; rawResponse: string }> {
    if (!response.body) throw new ChatEngineError("流式响应没有 body。");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let rawResponse = "";
    // 时间戳剥离器会一直扣住流尾巴的 64 个字符等括号闭合，流结束才吐出来。
    // 要求“所见即模型所写”的调用方可把它整个关掉：增量来一个字出一个字，
    // 否则模型在末尾写机括标记行（〔记〕这类）时，整行都压在扣留窗里，看起来像卡死。
    const replyText = createStreamingReplyText(reply, cleanDelta => callbacks?.onDelta?.(cleanDelta), stripTimestamps, callbacks?.onPreviewReset);

    // 容错解析：中转把长 JSON 行切开时做碎片重组，不再静默丢增量（见 sse-json.ts）
    const sseParser = createSseJsonParser();
    const handleParsed = async (parsed: unknown) => {
        onUsage?.(parsed);
        const parts = parseProviderStreamDelta(providerKind, parsed);
        if (parts.reasoning || parts.content) onProviderActivity?.();
        if (parts.reasoning) {
            await callbacks?.onReasoningDelta?.(parts.reasoning);
        }
        if (parts.content) await replyText.push(parts.content);
    };
    const handleEvent = async (eventText: string) => {
        // 原始流只为调试快照保留头部：长输出整条累积会把低内存设备的 WebView 顶爆
        if (rawResponse.length < 65_536) rawResponse += `${eventText}\n`;
        for (const parsed of sseParser.pushEvent(eventText)) {
            await handleParsed(parsed);
        }
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseSseEvents(buffer);
        buffer = parsed.rest;
        for (const eventText of parsed.events) {
            await handleEvent(eventText);
        }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
        await handleEvent(buffer);
    }
    for (const parsed of sseParser.flush()) {
        await handleParsed(parsed);
    }
    return { content: await replyText.finish(), rawResponse };
}

export async function sendLLMStreamRequest(
    config: ApiConfig,
    preset: PresetConfig | null,
    messages: LLMMessage[],
    regexes: RegexConfig[],
    meta?: { characterName?: string; userName?: string },
    options?: {
        skipOutputRegex?: boolean;
        skipWorldline?: boolean;
        beforeTimestamp?: string;
        /** 不剥幻觉时间戳：流式增量原样直出（不扣尾巴），落库文本与流出的一字不差 */
        skipTimestampStrip?: boolean;
        includeReasoning?: boolean;
        appId?: string;
    operation?: string;
        translationCharacterId?: string;
        appTags?: string[];
        recoverLocalDraft?: boolean;
        groupMemberNames?: readonly string[];
        followUpCount?: number;
        debugSessionId?: string;
        lettersRequestId?: string;
        deferPhoneControl?: boolean;
        signal?: AbortSignal;
        
    },
    callbacks?: ChatCompletionStreamCallbacks,
): Promise<ChatCompletionStreamResult> {
    const pluginPurpose = options?.appId ?? "chat";
    const reply = makeChatReplyFilter(pluginPurpose, options, meta);

    const phoneOwner = pluginPurpose === "chat" ? (options?.debugSessionId ? loadChatSessions().find(x=>x.id===options.debugSessionId&&!x.isGroup)?.contactId : loadCharacters().find(x=>x.name===meta?.characterName)?.id) : undefined;
    if(phoneOwner) messages=[...messages,{role:"system",content:phoneKnowledge(phoneOwner),systemPlacement:"top-level"}];

    if(phoneOwner&&callbacks?.onDelta){const emit=callbacks.onDelta;callbacks={...callbacks,onDelta:phoneTextStream(emit)};}
    const afterPlugins = await prepareChatLlmRequest(preset, messages, pluginPurpose, options?.debugSessionId, options?.lettersRequestId);
    const effectivePreset = afterPlugins.preset;
    const worldlineContext = ("skipWorldline" in (options||{}) && (options as {skipWorldline?:boolean})?.skipWorldline) ? "" : worldlineContextForApp(pluginPurpose, { beforeTimestamp: (options as {beforeTimestamp?: string})?.beforeTimestamp, publicEvents: true, focusText: afterPlugins.messages.map(m => typeof m.content === "string" ? m.content : "").join("\n").slice(-3000) });
    const worldlineMessages = worldlineContext ? [{ role: "system" as const, content: worldlineContext }, ...afterPlugins.messages] : afterPlugins.messages;
    const originalOnDelta = callbacks?.onDelta;
    const pluginCallbacks: ChatCompletionStreamCallbacks | undefined = callbacks ? {
        ...callbacks,
        onDelta: (text: string) => {
            emitChatStreamDelta(text, pluginPurpose, options);
            return originalOnDelta?.(text);
        },
    } : undefined;
    const requestMessages = toLlmRequestMessages(worldlineMessages);
    const request = buildProviderRequest(config, effectivePreset, requestMessages, { stream: true });
    const tokenSnapshot = publishDebugPromptSnapshot({ request, config, preset: effectivePreset, meta, options, requestKind: "completion", actualRequest: true });
    const llmAbort = new AbortController();
    const llmTimeout = setTimeout(() => llmAbort.abort(), 500_000);
    const detachExternalAbort = attachExternalAbort(llmAbort, options?.signal);

    try {
        const response = await fetchLlmPayload(request, { signal: llmAbort.signal });
        if (!response.ok) {
            const errorText = await response.text();
            throw new ChatEngineError(`API Stream Error ${response.status}: ${errorText}`);
        }
        // 流式路径收集思维链原文：readSseStream 只通过 onReasoningDelta 回调透传，
        // 不额外包一层的话日志里就只有清洗后的回复正文，思维链被吞。
        // 注意：必须无条件创建回调对象（不能 callbacks 为空就不传），否则思维链收集不到。
        let streamedReasoning = "";
        const streamLogCallbacks: ChatCompletionStreamCallbacks = {
            ...(pluginCallbacks ?? callbacks),
            onReasoningDelta: async (text: string) => {
                streamedReasoning += text;
                await (pluginCallbacks ?? callbacks)?.onReasoningDelta?.(text);
            },
        };
        let streamUsage: DebugTokenUsage = {};
        const { content: streamedContent, rawResponse } = await readSseStream(reply, response, request.providerKind, streamLogCallbacks, !options?.skipTimestampStrip, value => { streamUsage = mergeDebugStreamUsage(streamUsage, value); }, observeLettersProviderStream(pluginPurpose, options));
        finishDebugTokenRound(tokenSnapshot.id, streamUsage, (reply.original ?? streamedContent) + streamedReasoning);
        checkUnresolvedChatDraft(reply, config, meta?.characterName, options, streamedReasoning);
        if (!streamedContent.trim()) {
            throw new ChatEngineError("流式响应没有解析到文本增量。");
        }
        let rawOutput = options?.skipTimestampStrip ? streamedContent.trim() : stripHallucinatedTimestamps(streamedContent.trim());
        rawOutput = await applyChatPluginLlmResponse(rawOutput, pluginPurpose, options?.debugSessionId);
        if(phoneOwner&&!options?.lettersRequestId&&!options?.deferPhoneControl)rawOutput=applyPhoneControl(phoneOwner,rawOutput,true,effectivePreset?.online_thinking_enabled ? effectivePreset.online_thinking_tag?.trim() || "thinking" : undefined);
        const matchingCharacters = loadCharacters().filter(character => meta?.characterName === character.name || meta?.characterName === `Weverse:${character.name}` || meta?.characterName === `Weverse LIVE:${character.name}`);
        rawOutput = await translateGeneratedContent(rawOutput, pluginPurpose, options?.translationCharacterId || (options?.debugSessionId ? loadChatSessions().find(session => session.id === options.debugSessionId)?.contactId : undefined) || (matchingCharacters.length === 1 ? matchingCharacters[0].id : undefined), config, options?.signal);

        // Store API log entry — mirror sendLLMRequest so streaming calls also show up
        // in the "底层调用大模型日志" panel. reasoning 单独存思维链原文，供「查看原始」直接展示。
        const sanitizedMessages = request.messagesForLog.map(m => ({
            ...m,
            content: typeof m.content === "string" ? m.content : "[vision: 含图片的多模态消息]",
        }));
        pushApiLog({
            characterName: meta?.characterName,
            ...apiLogChannelFor(options),
            model: config.defaultModel,
            messages: sanitizedMessages,
            rawResponse: reply.original ?? rawOutput,
            reasoning: streamedReasoning || undefined,
        });

        if (!options?.skipOutputRegex) {
            const macroEngine = new MacroEngine(meta?.characterName ?? "", meta?.userName ?? "用户");
            const activeTags = getActiveAppTags(options?.appId ?? "chat", {
                appTags: options?.appTags,
                followUpCount: options?.followUpCount,
            });
            rawOutput = applyWithProtectedAvatarDecisionMarkers(
                rawOutput,
                protectedText => applyOutputRegex(protectedText, regexes, { macroEngine, activeTags }),
            );
        }
        return { content: rawOutput, recoveredDraft: reply.recoveredDraft, rawResponse, providerKind: request.providerKind };
    } catch (error: unknown) {
        failDebugTokenRound(tokenSnapshot.id, options?.signal?.aborted);
        if (error instanceof DOMException && (error as DOMException).name === "AbortError") {
            if (options?.signal?.aborted) throw error;
            throw new ChatEngineError("AI 流式回复超时（500秒），请重试。");
        }
        if (error instanceof ChatEngineError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new ChatEngineError(`Stream Network Error connecting to AI Provider: ${detail}`);
    } finally {
        clearTimeout(llmTimeout);
        detachExternalAbort();
    }
}

/**
 * Shared LLM HTTP request: provider normalization → consecutive same-role merge → API call → log → output regex.
 * Used by both generateChatCompletion (1:1 chat) and generateGroupChatCompletion (group chat).
 */
export async function sendLLMRequest(
    config: ApiConfig,
    preset: PresetConfig | null,
    messages: LLMMessage[],
    regexes: RegexConfig[],
    meta?: { characterName?: string; userName?: string },
    options?: {
        skipOutputRegex?: boolean;
        skipWorldline?: boolean;
        beforeTimestamp?: string;
        includeReasoning?: boolean;
        /** 供调用方捕获模型思维链（reasoning）内容，不影响返回文本 */
        onReasoning?: (text: string) => void;
        /** 已从供应商正文分离的草稿；仅用于本地显示，不是原生 reasoning。 */
        onRecoveredDraft?: (text: string) => void;
        recoverLocalDraft?: boolean;
        groupMemberNames?: readonly string[];
        /** Optional metadata for structured-output diagnostics; no raw content is exposed. */
        onResponseMeta?: (meta: { finishReason?: string; blockReason?: string; refusal?: boolean }) => void;
        /** Origin for shared generators. Does not change routing or prompt selection. */
        logAppId?: string;
        appId?: string;
    operation?: string;
        translationCharacterId?: string;
        appTags?: string[];
        followUpCount?: number;
        debugSessionId?: string;
        lettersRequestId?: string;
        deferPhoneControl?: boolean;
        signal?: AbortSignal;
        
    },
): Promise<string> {
    const pluginPurpose = options?.appId ?? "chat";
    const reply = makeChatReplyFilter(pluginPurpose, options, meta);

    const phoneOwner = pluginPurpose === "chat" ? (options?.debugSessionId ? loadChatSessions().find(x=>x.id===options.debugSessionId&&!x.isGroup)?.contactId : loadCharacters().find(x=>x.name===meta?.characterName)?.id) : undefined;
    if(phoneOwner) messages=[...messages,{role:"system",content:phoneKnowledge(phoneOwner),systemPlacement:"top-level"}];

    const afterPlugins = await prepareChatLlmRequest(preset, messages, pluginPurpose, options?.debugSessionId, options?.lettersRequestId);
    const effectivePreset = afterPlugins.preset;
    const worldlineContext = ("skipWorldline" in (options||{}) && (options as {skipWorldline?:boolean})?.skipWorldline) ? "" : worldlineContextForApp(pluginPurpose, { beforeTimestamp: (options as {beforeTimestamp?: string})?.beforeTimestamp, publicEvents: true, focusText: afterPlugins.messages.map(m => typeof m.content === "string" ? m.content : "").join("\n").slice(-3000) });
    const worldlineMessages = worldlineContext ? [{ role: "system" as const, content: worldlineContext }, ...afterPlugins.messages] : afterPlugins.messages;
    const requestMessages = toLlmRequestMessages(worldlineMessages);
    const request = buildProviderRequest(config, effectivePreset, requestMessages);
    const tokenSnapshot = publishDebugPromptSnapshot({ request, config, preset: effectivePreset, meta, options, requestKind: "completion", actualRequest: true });
    const requestBodyJson = JSON.stringify(request.body);
    const requestBodySize = requestBodyJson.length;
    const requestTokenEstimate = Math.ceil(requestBodySize / 3);
    const messageSizes = request.messagesForLog.map((message) => (
        typeof message.content === "string" ? message.content.length : JSON.stringify(message.content).length
    ));
    const largestMessage = messageSizes.reduce(
        (largest, size, index) => (size > largest.size ? { index, size, role: request.messagesForLog[index]?.role ?? "" } : largest),
        { index: -1, size: 0, role: "" },
    );
    const requestDebugInfo = {
        provider: config.provider,
        model: config.defaultModel,
        appId: options?.appId ?? "chat",
        messageCount: request.messagesForLog.length,
        bodySize: requestBodySize,
        bodyTokenEstimate: requestTokenEstimate,
        largestMessageIndex: largestMessage.index,
        largestMessageRole: largestMessage.role,
        largestMessageSize: largestMessage.size,
    };

    console.log("[ChatEngine] Message roles:", request.messagesForLog.map((m, i) => `${i}:${m.role}`).join(" → "));
    console.log("[ChatEngine] Request:", requestDebugInfo);

    const llmAbort = new AbortController();
    const llmTimeout = setTimeout(() => llmAbort.abort(), 500_000);
    const detachExternalAbort = attachExternalAbort(llmAbort, options?.signal);
    const diagnosticOperation = `API · ${options?.appId || "chat"}`;
    let diagnosticFailureRecorded = false;

    try {
        const response = await fetchLlmPayload(request, { signal: llmAbort.signal });

        if (!response.ok) {
            const errorText = await response.text();
            recordErrorDiagnostic({operation:diagnosticOperation,error:`API Error ${response.status}`,status:response.status,actualReturn:errorText});
            diagnosticFailureRecorded = true;
            throw new ChatEngineError(`API Error ${response.status}: ${errorText}`);
        }

        const responseText = await response.text();
        let data: unknown;
        try { data = JSON.parse(responseText); }
        catch (error) {
            recordErrorDiagnostic({operation:diagnosticOperation,category:"parse",error:"模型接口返回不是合法 JSON",
                expectedFormat:"API 标准 JSON 对象",actualReturn:responseText,
                parseFailure:error instanceof Error ? error.message : String(error)});
            diagnosticFailureRecorded = true;
            throw new ChatEngineError("API 返回格式不正确：无法解析 JSON");
        }
        const preserveSource = options?.recoverLocalDraft === true;
        const parsed = parseProviderResponse(request.providerKind, data, { preserveSourceText: preserveSource });
        finishDebugTokenRound(tokenSnapshot.id, parsed.usage, (parsed.content || "") + (parsed.reasoning || "") + (parsed.toolCalls.length ? JSON.stringify(parsed.toolCalls) : ""));
        if (options?.onResponseMeta) {
            const detail = emptyResponseDetails(parsed.raw);
            const response = data && typeof data === "object" ? data as Record<string, unknown> : {};
            const choices = Array.isArray(response.choices) ? response.choices : [];
            const first = choices[0] && typeof choices[0] === "object" ? choices[0] as Record<string, unknown> : {};
            const message = first.message && typeof first.message === "object" ? first.message as Record<string, unknown> : {};
            try {
                options.onResponseMeta({ finishReason: detail.finishReason, blockReason: detail.blockReason, refusal: Boolean(message.refusal) });
            } catch { /* Diagnostics must not interrupt generation. */ }
        }
        let rawOutput = readCompleteReplyText(reply, parsed.content || "", preserveSource ? request.providerKind : undefined);
        checkUnresolvedChatDraft(reply, config, meta?.characterName, options, parsed.reasoning);

        if (parsed.reasoning) {
            try { options?.onReasoning?.(parsed.reasoning); } catch { /* 捕获回调异常，不影响主流程 */ }
        }
        if (reply.recoveredDraft) {
            try { options?.onRecoveredDraft?.(reply.recoveredDraft); } catch { /* Display metadata must not affect delivery. */ }
        }

        // Prepend reasoning content as <think> block (only when caller requests it, e.g. story mode)
        if (options?.includeReasoning) {
            const reasoning = parsed.reasoning || "";
            if (reasoning) {
                rawOutput = `<think>\n${reasoning}\n</think>\n\n${rawOutput}`;
            }
        }

        rawOutput = await applyChatPluginLlmResponse(rawOutput, pluginPurpose, options?.debugSessionId);
        if(phoneOwner&&!options?.lettersRequestId&&!options?.deferPhoneControl)rawOutput=applyPhoneControl(phoneOwner,rawOutput,true,effectivePreset?.online_thinking_enabled ? effectivePreset.online_thinking_tag?.trim() || "thinking" : undefined);
        const matchingCharacters = loadCharacters().filter(character => meta?.characterName === character.name || meta?.characterName === `Weverse:${character.name}` || meta?.characterName === `Weverse LIVE:${character.name}`);
        rawOutput = await translateGeneratedContent(rawOutput, pluginPurpose, options?.translationCharacterId || (options?.debugSessionId ? loadChatSessions().find(session => session.id === options.debugSessionId)?.contactId : undefined) || (matchingCharacters.length === 1 ? matchingCharacters[0].id : undefined), config, options?.signal);

        if (!rawOutput && parsed.toolCalls.length === 0) {
            const emptyDetails = emptyResponseDetails(parsed.raw);
            console.warn("[ChatEngine] Empty response from API!", {
                provider: config.provider,
                model: config.defaultModel,
                finishReason: emptyDetails.finishReason,
                blockReason: emptyDetails.blockReason,
                safetyRatings: emptyDetails.safetyRatings,
                fullData: JSON.stringify(data).slice(0, 1000),
            });
            recordErrorDiagnostic({operation:diagnosticOperation,category:"parse",error:emptyDetails.message,
                expectedFormat:"包含非空文字或工具调用的模型响应",actualReturn:responseText,
                parseFailure:"未提取到有效模型输出"});
            diagnosticFailureRecorded = true;
            throw new ChatEngineError(emptyDetails.message);
        }

        // Store API log entry (strip base64 image data to avoid bloating localStorage)
        const sanitizedMessages = request.messagesForLog.map(m => ({
            ...m,
            content: typeof m.content === "string" ? m.content : "[vision: 含图片的多模态消息]",
        }));
        pushApiLog({
            characterName: meta?.characterName,
            ...apiLogChannelFor(options),
            model: config.defaultModel,
            messages: sanitizedMessages,
            rawResponse: reply.original ?? rawOutput,
            usage: parsed.usage,
            // 思维链只经 onReasoning 回调透传，之前没进日志；这里单独存一份原文
            reasoning: parsed.reasoning || undefined,
        });

        if (options?.skipOutputRegex) {
            if (pluginPurpose !== "browser" && pluginPurpose !== "checkphone_browser") recordErrorDiagnostic({operation:diagnosticOperation,succeeded:true});
            return rawOutput;
        }
        // Apply Output Regex Filters
        const macroEngine = new MacroEngine(meta?.characterName ?? "", meta?.userName ?? "用户");
        const activeTags = getActiveAppTags(options?.appId ?? "chat", {
            appTags: options?.appTags,
            followUpCount: options?.followUpCount,
        });
        if (pluginPurpose !== "browser" && pluginPurpose !== "checkphone_browser") recordErrorDiagnostic({operation:diagnosticOperation,succeeded:true});
        return applyWithProtectedAvatarDecisionMarkers(
            rawOutput,
            protectedText => applyOutputRegex(protectedText, regexes, { macroEngine, activeTags }),
        );
    } catch (error: unknown) {
        failDebugTokenRound(tokenSnapshot.id, options?.signal?.aborted);
        if (error instanceof DOMException && (error as DOMException).name === "AbortError") {
            recordErrorDiagnostic({operation:diagnosticOperation,error:"AI 回复超时（500秒）"});
            throw new ChatEngineError("AI 回复超时（500秒），请重试。");
        }
        if (!diagnosticFailureRecorded) {
            recordErrorDiagnostic({operation:diagnosticOperation,error});
        }
        if (error instanceof ChatEngineError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new ChatEngineError(
            `Network Error connecting to AI Provider: ${detail}\n请求诊断：provider=${requestDebugInfo.provider}, model=${requestDebugInfo.model}, app=${requestDebugInfo.appId}, messages=${requestDebugInfo.messageCount}, bodySize=${requestDebugInfo.bodySize}, estimatedTokens=${requestDebugInfo.bodyTokenEstimate}, largestMessage=${requestDebugInfo.largestMessageSize}, largestRole=${requestDebugInfo.largestMessageRole}, largestIndex=${requestDebugInfo.largestMessageIndex}`,
        );
    } finally {
        clearTimeout(llmTimeout);
        detachExternalAbort();
    }
}

export type LLMToolRequestResult = {
    content: string;
    reasoning?: string;
    recoveredDraft?: string;
    openRouterReasoningDetails?: unknown[];
    toolCalls: LlmToolCall[];
    /** 参数 JSON 被截断（输出上限/连接中断）而丢弃的调用名——调用方据此提示重试/分段 */
    truncatedToolCalls?: string[];
    rawResponse: string;
    providerKind: LlmProviderKind;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
};

type StreamToolCallDraft = {
    id?: string;
    name?: string;
    argsText: string;
    args?: Record<string, unknown>;
    thoughtSignature?: string;
};

function mergeToolCallDelta(drafts: Map<number, StreamToolCallDraft>, delta: LlmToolCallDelta): void {
    const current = drafts.get(delta.index) || { argsText: "" };
    drafts.set(delta.index, {
        id: delta.id ?? current.id,
        name: delta.name ?? current.name,
        argsText: current.argsText + (delta.argsText ?? ""),
        args: delta.args ?? (delta.argsText ? undefined : current.args),
        thoughtSignature: delta.thoughtSignature ?? current.thoughtSignature,
    });
}

function finalizeStreamToolCalls(drafts: Map<number, StreamToolCallDraft>): { calls: LlmToolCall[]; truncatedNames: string[] } {
    const calls: LlmToolCall[] = [];
    const truncatedNames: string[] = [];
    for (const [index, draft] of [...drafts.entries()].sort(([a], [b]) => a - b)) {
        if (!draft.name) continue;
        let args: unknown = draft.args;
        if (args == null) {
            try {
                args = JSON.parse(draft.argsText || "{}") as unknown;
            } catch {
                // 参数 JSON 残缺：模型被输出上限/连接中断掐断在调用中途。
                // 不再抛错杀掉整轮（症状：Unterminated string）——丢弃该调用并记录，交调用方提示重试/分段
                truncatedNames.push(draft.name);
                continue;
            }
        }
        if (!args || typeof args !== "object" || Array.isArray(args)) {
            truncatedNames.push(draft.name);
            continue;
        }
        const call: LlmToolCall = {
            id: draft.id || `tool_${Date.now()}_${index}`,
            name: draft.name,
            args: args as Record<string, unknown>,
        };
        if (draft.thoughtSignature) call.thoughtSignature = draft.thoughtSignature;
        calls.push(call);
    }
    return { calls, truncatedNames };
}

export async function sendLLMToolStreamRequest(
    config: ApiConfig,
    preset: PresetConfig | null,
    messages: LlmRequestMessage[],
    tools: LlmToolDefinition[],
    regexes: RegexConfig[],
    meta?: { characterName?: string; userName?: string },
    options?: {
        appId?: string;
    operation?: string;
        appTags?: string[];
        recoverLocalDraft?: boolean;
        groupMemberNames?: readonly string[];
        followUpCount?: number;
        debugSessionId?: string;
        lettersRequestId?: string;
        signal?: AbortSignal;
        /** 单次最大输出 token：按调用覆盖预设值（工坊输出护栏用） */
        maxTokens?: number;
    },
    callbacks?: ChatCompletionStreamCallbacks,
): Promise<LLMToolRequestResult> {
    void regexes;
    const pluginPurpose = options?.appId ?? "chat";
    const reply = makeChatReplyFilter(pluginPurpose, options, meta);

    const phoneOwner = pluginPurpose === "chat" ? (options?.debugSessionId ? loadChatSessions().find(x=>x.id===options.debugSessionId&&!x.isGroup)?.contactId : loadCharacters().find(x=>x.name===meta?.characterName)?.id) : undefined;
    if(phoneOwner)messages=[...messages,{role:"system",content:phoneKnowledge(phoneOwner),systemPlacement:"top-level"}];
    if(phoneOwner&&callbacks?.onDelta){const emit=callbacks.onDelta;callbacks={...callbacks,onDelta:phoneTextStream(emit)};}

    const afterPlugins = await prepareChatLlmRequest(preset, messages, pluginPurpose, options?.debugSessionId, options?.lettersRequestId);
    const effectivePreset = afterPlugins.preset;
    const worldlineContext = ("skipWorldline" in (options||{}) && (options as {skipWorldline?:boolean})?.skipWorldline) ? "" : worldlineContextForApp(pluginPurpose, { beforeTimestamp: (options as {beforeTimestamp?: string})?.beforeTimestamp, publicEvents: true, focusText: afterPlugins.messages.map(m => typeof m.content === "string" ? m.content : "").join("\n").slice(-3000) });
    const worldlineMessages = worldlineContext ? [{ role: "system" as const, content: worldlineContext }, ...afterPlugins.messages] : afterPlugins.messages;
    const request = buildProviderRequest(config, effectivePreset, worldlineMessages, { tools, stream: true, maxTokens: options?.maxTokens });
    const tokenSnapshot = publishDebugPromptSnapshot({ request, config, preset: effectivePreset, meta, options, requestKind: "native-tools-stream", tools, actualRequest: true });
    const llmAbort = new AbortController();
    const llmTimeout = setTimeout(() => llmAbort.abort(), 500_000);
    const detachExternalAbort = attachExternalAbort(llmAbort, options?.signal);
    let rawResponse = "";
    let reasoning = "";
    const replyText = createStreamingReplyText(reply, async (cleanDelta, final) => {
        if (!final || reply.original) emitChatStreamDelta(cleanDelta, pluginPurpose, options);
        await callbacks?.onDelta?.(cleanDelta);
    }, true, callbacks?.onPreviewReset);
    const toolDrafts = new Map<number, StreamToolCallDraft>();
    const firedToolCallStarts = new Set<number>();
    let streamUsage: DebugTokenUsage = {};

    try {
        const response = await fetchLlmPayload(request, { signal: llmAbort.signal });

        if (!response.ok) {
            const errorText = await response.text();
            throw new ChatEngineError(`API Tool Stream Error ${response.status}: ${errorText}`);
        }
        if (!response.body) throw new ChatEngineError("原生动作流式响应没有 body。");

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        // 容错解析：中转把超长工具参数 JSON 行切开时做碎片重组，
        // 不再因单行 JSON Parse error 杀掉整条流（写 APP 大参数时高发）
        const sseParser = createSseJsonParser();
        const onProviderActivity = observeLettersProviderStream(pluginPurpose, options);
        const handleParsedDelta = async (data: unknown) => {
            streamUsage = mergeDebugStreamUsage(streamUsage, data);
            {
                    const delta = parseProviderStreamDelta(request.providerKind, data);
                    if (delta.reasoning || delta.content || delta.toolCallDeltas?.length) onProviderActivity?.();
                    if (delta.reasoning) {
                        reasoning += delta.reasoning;
                        await callbacks?.onReasoningDelta?.(delta.reasoning);
                    }
                    if (delta.content) await replyText.push(delta.content);
                    for (const toolDelta of delta.toolCallDeltas || []) {
                        mergeToolCallDelta(toolDrafts, toolDelta);
                        if (!firedToolCallStarts.has(toolDelta.index)) {
                            const draft = toolDrafts.get(toolDelta.index);
                            if (draft?.name) {
                                firedToolCallStarts.add(toolDelta.index);
                                if (!draft.id) {
                                    draft.id = `tool_${Date.now()}_${toolDelta.index}`;
                                    toolDrafts.set(toolDelta.index, draft);
                                }
                                await callbacks?.onToolCallStart?.({
                                    id: draft.id,
                                    name: draft.name,
                                    index: toolDelta.index,
                                });
                            }
                        }
                    }
            }
        };
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parsed = parseSseEvents(buffer);
            buffer = parsed.rest;
            for (const event of parsed.events) {
                if (rawResponse.length < 65_536) rawResponse += `${event}\n`;
                for (const data of sseParser.pushEvent(event)) {
                    await handleParsedDelta(data);
                }
            }
        }

        if (buffer.trim()) {
            if (rawResponse.length < 65_536) rawResponse += buffer.trim();
            for (const data of sseParser.pushEvent(buffer)) {
                await handleParsedDelta(data);
            }
        }
        for (const data of sseParser.flush()) {
            await handleParsedDelta(data);
        }
        let content = await replyText.finish();
        const { calls: toolCalls, truncatedNames } = finalizeStreamToolCalls(toolDrafts);
        finishDebugTokenRound(tokenSnapshot.id, streamUsage, (reply.original ?? content) + reasoning + (toolCalls.length ? JSON.stringify(toolCalls) : ""));
        if (reply.unresolvedDraft && (!toolCalls.length || options?.lettersRequestId)) {
            checkUnresolvedChatDraft(reply, config, meta?.characterName, options, reasoning);
        }
        if (!reply.unresolvedDraft) {
            content = await applyChatPluginLlmResponse(content, pluginPurpose, options?.debugSessionId);
            if(phoneOwner&&!options?.lettersRequestId)content=applyPhoneControl(phoneOwner,content,true,effectivePreset?.online_thinking_enabled ? effectivePreset.online_thinking_tag?.trim() || "thinking" : undefined);
        }

        const sanitizedMessages = request.messagesForLog.map(m => ({
            ...m,
            content: typeof m.content === "string" ? m.content : "[vision: 含图片的多模态消息]",
        }));
        const logEntryRaw = JSON.stringify({ content: reply.original ?? content, reasoning, toolCalls, raw: rawResponse });
        pushApiLog({
            characterName: meta?.characterName,
            ...apiLogChannelFor(options),
            model: config.defaultModel,
            messages: sanitizedMessages,
            rawResponse: logEntryRaw,
            reasoning: reasoning || undefined,
        });

        if (!content && toolCalls.length === 0 && truncatedNames.length === 0) {
            throw new ChatEngineError("原生动作流式响应没有解析到文本或动作。");
        }

        return {
            content,
            reasoning,
            recoveredDraft: reply.recoveredDraft,
            openRouterReasoningDetails: undefined,
            toolCalls,
            truncatedToolCalls: truncatedNames.length ? truncatedNames : undefined,
            rawResponse: logEntryRaw,
            providerKind: request.providerKind,
        };
    } catch (error: unknown) {
        failDebugTokenRound(tokenSnapshot.id, options?.signal?.aborted);
        if (error instanceof DOMException && error.name === "AbortError") {
            if (options?.signal?.aborted) throw error;
            throw new ChatEngineError("AI 原生动作流式回复超时（500秒），请重试。");
        }
        if (error instanceof ChatEngineError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new ChatEngineError(`Tool Stream Network Error connecting to AI Provider: ${detail}`);
    } finally {
        clearTimeout(llmTimeout);
        detachExternalAbort();
    }
}

export async function sendLLMToolRequest(
    config: ApiConfig,
    preset: PresetConfig | null,
    messages: LlmRequestMessage[],
    tools: LlmToolDefinition[],
    regexes: RegexConfig[],
    meta?: { characterName?: string; userName?: string },
    options?: {
        skipOutputRegex?: boolean;
        skipWorldline?: boolean;
        beforeTimestamp?: string;
        includeReasoning?: boolean;
        appId?: string;
    operation?: string;
        appTags?: string[];
        recoverLocalDraft?: boolean;
        groupMemberNames?: readonly string[];
        followUpCount?: number;
        debugSessionId?: string;
        lettersRequestId?: string;
        signal?: AbortSignal;
    },
): Promise<LLMToolRequestResult> {
    const pluginPurpose = options?.appId ?? "chat";
    const reply = makeChatReplyFilter(pluginPurpose, options, meta);

    const phoneOwner = pluginPurpose === "chat" ? (options?.debugSessionId ? loadChatSessions().find(x=>x.id===options.debugSessionId&&!x.isGroup)?.contactId : loadCharacters().find(x=>x.name===meta?.characterName)?.id) : undefined;
    if(phoneOwner)messages=[...messages,{role:"system",content:phoneKnowledge(phoneOwner),systemPlacement:"top-level"}];

    const afterPlugins = await prepareChatLlmRequest(preset, messages, pluginPurpose, options?.debugSessionId, options?.lettersRequestId);
    const effectivePreset = afterPlugins.preset;
    const worldlineContext = ("skipWorldline" in (options||{}) && (options as {skipWorldline?:boolean})?.skipWorldline) ? "" : worldlineContextForApp(pluginPurpose, { beforeTimestamp: (options as {beforeTimestamp?: string})?.beforeTimestamp, publicEvents: true, focusText: afterPlugins.messages.map(m => typeof m.content === "string" ? m.content : "").join("\n").slice(-3000) });
    const worldlineMessages = worldlineContext ? [{ role: "system" as const, content: worldlineContext }, ...afterPlugins.messages] : afterPlugins.messages;
    const request = buildProviderRequest(config, effectivePreset, worldlineMessages, { tools });
    const tokenSnapshot = publishDebugPromptSnapshot({ request, config, preset: effectivePreset, meta, options, requestKind: "native-tools", tools, actualRequest: true });
    const llmAbort = new AbortController();
    const llmTimeout = setTimeout(() => llmAbort.abort(), 500_000);
    const detachExternalAbort = attachExternalAbort(llmAbort, options?.signal);

    try {
        const response = await fetchLlmPayload(request, { signal: llmAbort.signal });

        if (!response.ok) {
            const errorText = await response.text();
            throw new ChatEngineError(`API Tool Error ${response.status}: ${errorText}`);
        }

        const data = await response.json();
        const preserveSource = options?.recoverLocalDraft === true;
        const parsed = parseProviderResponse(request.providerKind, data, { preserveSourceText: preserveSource });
        finishDebugTokenRound(tokenSnapshot.id, parsed.usage, (parsed.content || "") + (parsed.reasoning || "") + (parsed.toolCalls.length ? JSON.stringify(parsed.toolCalls) : ""));
        let rawOutput = readCompleteReplyText(reply, parsed.content || "", preserveSource ? request.providerKind : undefined);
        if (reply.unresolvedDraft && (!parsed.toolCalls.length || options?.lettersRequestId)) {
            checkUnresolvedChatDraft(reply, config, meta?.characterName, options, parsed.reasoning);
        }
        if (!reply.unresolvedDraft) {
            if (options?.includeReasoning && parsed.reasoning) {
                rawOutput = `<think>\n${parsed.reasoning}\n</think>\n\n${rawOutput}`;
            }
            rawOutput = await applyChatPluginLlmResponse(rawOutput, pluginPurpose, options?.debugSessionId);
            if(phoneOwner&&!options?.lettersRequestId)rawOutput=applyPhoneControl(phoneOwner,rawOutput,true,effectivePreset?.online_thinking_enabled ? effectivePreset.online_thinking_tag?.trim() || "thinking" : undefined);
        }

        if (!rawOutput && parsed.toolCalls.length === 0) {
            const emptyDetails = emptyResponseDetails(parsed.raw);
            console.warn("[ChatEngine] Empty native tool response from API!", {
                provider: config.provider,
                model: config.defaultModel,
                finishReason: emptyDetails.finishReason,
                blockReason: emptyDetails.blockReason,
                safetyRatings: emptyDetails.safetyRatings,
                fullData: JSON.stringify(data).slice(0, 1000),
            });
            throw new ChatEngineError(emptyDetails.message);
        }

        const sanitizedMessages = request.messagesForLog.map(m => ({
            ...m,
            content: typeof m.content === "string" ? m.content : "[vision: 含图片的多模态消息]",
        }));
        const rawResponse = JSON.stringify({
            content: reply.original ?? (preserveSource ? cleanPreservedProviderText(parsed.content, request.providerKind) : parsed.content),
            reasoning: parsed.reasoning,
            openRouterReasoningDetails: parsed.openRouterReasoningDetails,
            toolCalls: parsed.toolCalls,
            raw: parsed.raw,
        });
        pushApiLog({
            characterName: meta?.characterName,
            ...apiLogChannelFor(options),
            model: config.defaultModel,
            messages: sanitizedMessages,
            rawResponse,
            usage: parsed.usage,
        });

        if (!options?.skipOutputRegex && rawOutput) {
            const macroEngine = new MacroEngine(meta?.characterName ?? "", meta?.userName ?? "用户");
            const activeTags = getActiveAppTags(options?.appId ?? "chat", {
                appTags: options?.appTags,
                followUpCount: options?.followUpCount,
            });
            rawOutput = applyWithProtectedAvatarDecisionMarkers(
                rawOutput,
                protectedText => applyOutputRegex(protectedText, regexes, { macroEngine, activeTags }),
            );
        }

        return {
            content: rawOutput,
            reasoning: parsed.reasoning,
            recoveredDraft: reply.recoveredDraft,
            openRouterReasoningDetails: parsed.openRouterReasoningDetails,
            toolCalls: parsed.toolCalls,
            rawResponse,
            providerKind: request.providerKind,
            usage: parsed.usage,
        };
    } catch (error: unknown) {
        failDebugTokenRound(tokenSnapshot.id, options?.signal?.aborted);
        if (error instanceof DOMException && error.name === "AbortError") {
            if (options?.signal?.aborted) throw error;
            throw new ChatEngineError("AI 原生动作回复超时（500秒），请重试。");
        }
        if (error instanceof ChatEngineError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new ChatEngineError(`Tool Network Error connecting to AI Provider: ${detail}`);
    } finally {
        clearTimeout(llmTimeout);
        detachExternalAbort();
    }
}

// ── Persisted music sync data (localStorage, updated by user via sync button) ──
const MUSIC_SYNC_KEY = "ai_phone_music_sync_v1";
registerKvMigration(MUSIC_SYNC_KEY);

type MusicSyncData = {
    loggedIn: boolean;
    playlistSummary: string;
    localSummary: string;
    syncedAt: string; // ISO date
};

function loadMusicSyncData(): MusicSyncData | null {
    try {
        const raw = typeof window !== "undefined" ? kvGet(MUSIC_SYNC_KEY) : null;
        return raw ? JSON.parse(raw) : null;
    } catch { return null; }
}

function saveMusicSyncData(data: MusicSyncData): void {
    try { kvSet(MUSIC_SYNC_KEY, JSON.stringify(data)); } catch { }
}

export function clearMusicCloudSyncData(): void {
    const prev = loadMusicSyncData();
    saveMusicSyncData({
        loggedIn: false,
        playlistSummary: "",
        localSummary: prev?.localSummary ?? "",
        syncedAt: new Date().toISOString(),
    });
}

/** Read-only: check persisted login status (no network) */
export async function isNeteaseLoggedIn(): Promise<boolean> {
    if (!isNeteaseConfigured()) return false;
    return loadMusicSyncData()?.loggedIn ?? false;
}

/** Read-only: build local music list from persisted sync data (no network/IndexedDB) */
export async function buildMusicLocalMacro(): Promise<string> {
    return loadMusicSyncData()?.localSummary ?? "";
}

/** Read-only: build netease playlist summary from persisted sync data (no network) */
export async function buildMusicCloudMacro(): Promise<string> {
    return loadMusicSyncData()?.playlistSummary ?? "";
}

/**
 * Sync music data from all sources (local IndexedDB + Netease API).
 * Called by user via sync button. Persists results to localStorage.
 */
export async function syncMusicData(): Promise<MusicSyncData> {
    // 1. Check login status
    let loggedIn = false;
    if (isNeteaseConfigured()) {
        try {
            const cfg = loadMusicApiConfig();
            const status = await checkLoginStatus(cfg.baseUrl);
            loggedIn = status.loggedIn;
        } catch { }
    }

    // 2. Build playlist summary (only if logged in)
    let playlistSummary = "";
    if (loggedIn) {
        try {
            const playlists = await getUserPlaylists();
            const lines: string[] = [];
            const top = playlists.slice(0, 2);
            const trackResults = await Promise.all(top.map(pl => getPlaylistTracks(pl.id)));
            for (let i = 0; i < top.length; i++) {
                const songs = trackResults[i];
                if (songs.length > 0) {
                    lines.push(`歌单「${top[i].name}」：${songs.slice(0, 10).map(s => s.name).join("、")}`);
                }
            }
            playlistSummary = lines.join("\n");
        } catch { }
    }

    // 3. Build local music summary
    let localSummary = "";
    try {
        const tracks = await loadAllTracks();
        if (tracks.length > 0) {
            localSummary = tracks.slice(0, 30).map(t => t.title).join("、");
        }
    } catch { }

    const data: MusicSyncData = {
        loggedIn,
        playlistSummary,
        localSummary,
        syncedAt: new Date().toISOString(),
    };
    saveMusicSyncData(data);
    return data;
}

export type ChatCompletionPart = {
    text: string;
    toolNotice?: string;
};

export type ChatCompletionResult = {
    parts: ChatCompletionPart[];
};

/** Extract combined clean text from a ChatCompletionResult (for callers that need a plain string). */
export function flattenCompletionResult(result: ChatCompletionResult): string {
    return result.parts.map(p => stripTextToolDirectives(p.text)).filter(Boolean).join("\n\n");
}

// 单条消息工具循环轮数上限：设置项（聊天工具箱），默认 5
const MAX_NATIVE_EXPANDED_TOOL_PACKAGES = 2;

export function buildChatBilingualInstruction(
    enabled: boolean | undefined,
    mode: "single" | "group" = "single",
    customPrompt?: string,
): string {
    return resolveBilingualPrompt(
        enabled === true,
        customPrompt,
        mode === "group" ? DEFAULT_GROUP_CHAT_BILINGUAL_PROMPT : DEFAULT_CHAT_BILINGUAL_PROMPT,
    );
}

export function buildOfflineBilingualInstruction(
    enabled: boolean | undefined,
    mode: "single" | "group" = "single",
    customPrompt?: string,
): string {
    return resolveBilingualPrompt(
        enabled === true,
        customPrompt,
        mode === "group" ? DEFAULT_GROUP_OFFLINE_CHAT_BILINGUAL_PROMPT : DEFAULT_OFFLINE_CHAT_BILINGUAL_PROMPT,
    );
}

export type NativeChatToolBundle = {
    definitions: LlmToolDefinition[];
    nameMap: Map<string, string>;
    displayNameMap: Map<string, string>;
    loaderMap: Map<string, { sourceKey: string; label: string }>;
    realToolSourceMap: Map<string, string>;
};

type NativeChatToolBuildOptions = {
    actorNames?: string[];
    characterName?: string;
    userName?: string;
};

function stableToolHash(value: string): string {
    let hash = 0;
    for (const char of value) {
        hash = ((hash * 31) + char.charCodeAt(0)) >>> 0;
    }
    return hash.toString(36).slice(0, 6);
}

function makeNativeToolName(displayName: string, used: Set<string>): string {
    const base = displayName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40);
    const prefix = base && /^[a-zA-Z_]/.test(base) ? base : "action";
    let name = `${prefix}_${stableToolHash(displayName)}`.slice(0, 64);
    let index = 2;
    while (used.has(name)) {
        name = `${prefix}_${stableToolHash(displayName)}_${index}`.slice(0, 64);
        index += 1;
    }
    used.add(name);
    return name;
}

export function nativeToolSourceKey(tool: EnabledTool): string {
    return `${tool.source}:${tool.sourceId}`;
}

export function isNativeSingleTool(tool: EnabledTool): boolean {
    if (tool.source === "rest") return true;
    if (tool.source === "composite") return true;
    if (tool.source === "custom_app") return true;
    if (tool.source === "internal") {
        const capability = getInternalCapability(tool.sourceId);
        const subTools = capability ? getInternalCapabilitySubToolDefinitions(capability) : [];
        return subTools.length === 0;
    }
    return false;
}

export function normalizeNativeExpandedToolSourceIds(sourceIds: string[] | undefined, enabledTools: EnabledTool[]): string[] {
    const allowed = new Set(enabledTools.filter(tool => !isNativeSingleTool(tool)).map(nativeToolSourceKey));
    const normalized: string[] = [];
    for (const sourceId of sourceIds || []) {
        if (!allowed.has(sourceId) || normalized.includes(sourceId)) continue;
        normalized.push(sourceId);
    }
    return normalized.slice(-MAX_NATIVE_EXPANDED_TOOL_PACKAGES);
}

export function touchNativeExpandedToolSource(sourceIds: string[], sourceId: string): string[] {
    const next = sourceIds.filter(id => id !== sourceId);
    next.push(sourceId);
    return next.slice(-MAX_NATIVE_EXPANDED_TOOL_PACKAGES);
}

export function persistNativeExpandedToolSourceIds(sessionId: string, sourceIds: string[]): void {
    const sessions = loadChatSessions();
    const index = sessions.findIndex(session => session.id === sessionId);
    if (index < 0) return;
    const next = [...sessions];
    next[index] = { ...next[index], nativeExpandedToolSourceIds: sourceIds };
    saveChatSessions(next);
}

function parseNativeToolSchema(displayName: string, schemaSource: unknown): Record<string, unknown> {
    const parsed = typeof schemaSource === "string"
        ? JSON.parse(schemaSource || "{}") as unknown
        : schemaSource;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new ChatEngineError(`动作「${displayName}」的参数 schema 必须是 JSON object。`);
    }
    const schema = parsed as Record<string, unknown>;
    return schema.type ? schema : { type: "object", ...schema };
}

function formatNativeUsageGuide(usageGuide?: string): string {
    if (!usageGuide) return "";
    const withoutHeader = usageGuide.replace(/^以下是你获取指令的返回结果：\s*/u, "").trim();
    const exampleStart = withoutHeader.search(/\n(?:正确)?示例：/u);
    const core = exampleStart >= 0 ? withoutHeader.slice(0, exampleStart).trim() : withoutHeader;
    return core
        .replace(/获取指令/g, "动作说明")
        .replace(/执行动作指令/g, "调用当前动作");
}

function formatNativeToolDescription(displayName: string, description: string, usageGuide?: string): string {
    const nativeUsageGuide = formatNativeUsageGuide(usageGuide);
    return [
        `动作：${displayName}`,
        description,
        nativeUsageGuide ? `使用规则：\n${nativeUsageGuide}` : "",
    ].filter(Boolean).join("\n\n");
}

function expandNativeToolText(text: string, options?: NativeChatToolBuildOptions): string {
    if (!text.includes("{{")) return text;
    const engine = new MacroEngine(options?.characterName || "", options?.userName || "用户");
    return postProcessTrim(engine.expand(text));
}

function wrapNativeGroupToolParameters(parameters: Record<string, unknown>, actorNames: string[], includeArgs: boolean): Record<string, unknown> {
    const actorField: Record<string, unknown> = {
        type: "string",
        description: actorNames.length > 0
            ? `执行该动作的群成员名，必须是以下之一：${actorNames.join("、")}`
            : "执行该动作的群成员名",
    };
    if (actorNames.length > 0) actorField.enum = actorNames;
    if (!includeArgs) {
        return {
            type: "object",
            additionalProperties: false,
            properties: { actorName: actorField },
            required: ["actorName"],
        };
    }
    return {
        type: "object",
        additionalProperties: false,
        properties: {
            actorName: actorField,
            args: parameters,
        },
        required: ["actorName", "args"],
    };
}

export function buildNativeChatTools(enabledTools: EnabledTool[], expandedSourceIds: string[] = [], options?: NativeChatToolBuildOptions): NativeChatToolBundle {
    const definitions: LlmToolDefinition[] = [];
    const nameMap = new Map<string, string>();
    const displayNameMap = new Map<string, string>();
    const loaderMap = new Map<string, { sourceKey: string; label: string }>();
    const realToolSourceMap = new Map<string, string>();
    const usedNames = new Set<string>();
    const expanded = new Set(expandedSourceIds);

    const registerLoader = (tool: EnabledTool) => {
        const sourceKey = nativeToolSourceKey(tool);
        const displayName = expandNativeToolText(tool.name, options);
        const displayDescription = expandNativeToolText(tool.description, options);
        const nativeName = makeNativeToolName(`load_${sourceKey}_${displayName}_tools`, usedNames);
        definitions.push({
            name: nativeName,
            description: [`展开「${displayName}」动作说明。`, displayDescription].filter(Boolean).join(""),
            parameters: options?.actorNames
                ? wrapNativeGroupToolParameters({ type: "object", additionalProperties: false, properties: {} }, options.actorNames, false)
                : {
                type: "object",
                additionalProperties: false,
                properties: {},
            },
        });
        nameMap.set(nativeName, `展开「${tool.name}」动作说明`);
        displayNameMap.set(nativeName, `展开「${displayName}」动作说明`);
        loaderMap.set(nativeName, { sourceKey, label: displayName });
    };

    const registerTool = (displayName: string, description: string, schemaSource: unknown, sourceKey: string, usageGuide?: string) => {
        const expandedDisplayName = expandNativeToolText(displayName, options);
        const expandedDescription = expandNativeToolText(description, options);
        const expandedUsageGuide = usageGuide ? expandNativeToolText(usageGuide, options) : usageGuide;
        const nativeName = makeNativeToolName(expandedDisplayName, usedNames);
        definitions.push({
            name: nativeName,
            description: formatNativeToolDescription(expandedDisplayName, expandedDescription, expandedUsageGuide),
            parameters: options?.actorNames
                ? wrapNativeGroupToolParameters(parseNativeToolSchema(displayName, schemaSource || "{}"), options.actorNames, true)
                : parseNativeToolSchema(displayName, schemaSource || "{}"),
        });
        nameMap.set(nativeName, displayName);
        displayNameMap.set(nativeName, expandedDisplayName);
        realToolSourceMap.set(nativeName, sourceKey);
    };

    for (const tool of enabledTools) {
        if (isNativeSingleTool(tool)) {
            const sourceKey = nativeToolSourceKey(tool);
            registerTool(tool.name, tool.description, tool.parameterSchema || "{}", sourceKey, tool.usageGuide);
        } else {
            registerLoader(tool);
        }
    }

    for (const tool of enabledTools) {
        const sourceKey = nativeToolSourceKey(tool);
        if (isNativeSingleTool(tool) || !expanded.has(sourceKey)) continue;

        if (tool.source === "rest_package") {
            for (const restTool of tool.restTools || []) {
                registerTool(restTool.name, restTool.description || tool.description, restTool.parameterSchema || "{}", sourceKey);
            }
            continue;
        }

        if (tool.source === "composite_package") {
            for (const compositeTool of tool.compositeTools || []) {
                registerTool(compositeTool.name, compositeTool.description || tool.description, compositeTool.parameterSchema || "{}", sourceKey);
            }
            continue;
        }

        if (tool.source === "mcp_server") {
            for (const mcpTool of tool.mcpTools || []) {
                registerTool(mcpTool.name, mcpTool.description || tool.description, mcpTool.inputSchema || {}, sourceKey);
            }
            continue;
        }

        if (tool.source === "custom_app_package") {
            for (const customAppTool of tool.customAppTools || []) {
                registerTool(
                    customAppTool.name,
                    customAppTool.description || `来自「${customAppTool.appName}」的自定义 APP 工具`,
                    JSON.stringify(customAppTool.parameterSchema || { type: "object", properties: {} }),
                    sourceKey,
                    customAppTool.usageGuide,
                );
            }
            continue;
        }

        if (tool.source === "internal") {
            const capability = getInternalCapability(tool.sourceId);
            const subTools = capability ? getInternalCapabilitySubToolDefinitions(capability) : [];
            if (subTools.length > 0) {
                for (const subTool of subTools) {
                    registerTool(subTool.name, subTool.description, subTool.parameterSchema, sourceKey);
                }
            }
        }
    }

    return { definitions, nameMap, displayNameMap, loaderMap, realToolSourceMap };
}

export function formatNativeChatToolResult(result: ToolResult): string {
    return [
        `<action_result name="${result.name}" success="${result.success ? "true" : "false"}">`,
        result.success ? result.data || result.userNotice || "执行成功。" : result.error || result.userNotice || "执行失败。",
        "</action_result>",
        "工具结果已经返回给你，不要重复你之前已经说过的内容，不要再次执行相同的动作。",
    ].join("\n");
}

export function formatNativeLoaderToolResult(label: string): string {
    return `已展开「${label}」动作说明。`;
}

export function nativeChatToolCallToTextCall(call: LlmToolCall, bundle: NativeChatToolBundle): ToolCall {
    return {
        name: bundle.nameMap.get(call.name) || call.name,
        args: call.args,
    };
}

/**
 * Executes a single AI generation turn for a chat session.
 * Supports multi-round tool calling loop.
 */
/**
 * Shared prompt builder — used by both generateChatCompletion and previewPromptRequestSnapshot.
 * Single source of truth for chat prompt assembly.
 */
export async function buildChatPromptMessages(
    session: ChatSession,
    history: ChatMessage[],
    options?: ChatPromptBuildOptions,
): Promise<{
    llmMessages: LLMMessage[];
    character: Character;
    config: ApiConfig;
    preset: PresetConfig | null;
    regexes: RegexConfig[];
    userIdentity: ReturnType<typeof resolveUserIdentity>;
    toolsEnabled: boolean;
    refreshLettersPrompt?: () => LLMMessage[];
}> {
    // 设置页可能在聊天室仍挂载时更新会话对象。每次组装提示词都重新读取落库状态，
    // 避免拉黑/解除拉黑刚切换后仍使用进入聊天室时的旧 session 快照。
    session = loadChatSessions().find(item => item.id === session.id) ?? session;
    const chars = loadCharacters();
    const character = chars.find(c => c.id === session.contactId);
    if (!character) throw new ChatEngineError(`Character not found: ${session.contactId}`);

    const resolvedAppId = options?.appId ?? "chat";
    const bindings = loadBindingConfig();
    const activeSlot = resolveBinding(bindings, character.id, resolvedAppId);

    if (!activeSlot.apiConfigId) {
        throw new ChatEngineError(`No API Configuration bound for ${character.name}. Please go to Settings -> Chat to assign one.`);
    }

    const apiConfigs = loadApiConfigs();
    const config = apiConfigs.find(c => c.id === activeSlot.apiConfigId);
    if (!config) throw new ChatEngineError(`API Configuration not found for ${character.name}.`);

    const presets = loadPresets(character.id);
    let preset = activeSlot.presetId ? presets.find(p => p.id === activeSlot.presetId) || null : null;
    if (!preset) preset = presets.find(p => p.builtIn) ?? null;
    const promptProfile = options?.promptProfile;
    if (preset && promptProfile) {
        preset = applyCustomPromptProfileToPreset(preset, promptProfile);
    }

    const allWorldBooks = loadWorldBooks();
    const extraWorldBookIds = options?.extraWorldBookIds ?? [];
    const worldBookIds = [...new Set([...(activeSlot.worldBookIds || []), ...extraWorldBookIds])];
    const worldBooks = promptProfile?.enableWorldBooks === false
        ? []
        : worldBookIds.map(id => allWorldBooks.find(w => w.id === id)).filter(Boolean) as typeof allWorldBooks;

    const allRegexes = loadRegexes();
    const regexes = promptProfile?.enableRegexes === false
        ? []
        : (activeSlot.regexIds || []).map(id => allRegexes.find(r => r.id === id)).filter(Boolean) as typeof allRegexes;

    const userIdentity = resolveUserIdentity(character.id, resolvedAppId);
    const attachedImages = config.enableImageRecognition === true ? options?.attachedImages : undefined;
    const historyForPrompt: ChatMessage[] = attachedImages?.length
        ? [
            ...history,
            ...attachedImages.map((imageUrl, index): ChatMessage => ({
                id: `video-frame-${Date.now()}-${index}`,
                sessionId: session.id,
                role: "user",
                content: "",
                status: "sent",
                createdAt: new Date().toISOString(),
                mediaType: "image",
                mediaUrl: imageUrl,
                mediaData: { label: "视频通话当前画面" },
            })),
        ]
        : history;

    const readLettersPlan = () => options?.lettersRequestId
        ? currentLetters()?.replyPromptPlan({ sessionId: session.id, requestId: options.lettersRequestId })
        : null;
    const initialPlan = readLettersPlan();
    const plannedAt = initialPlan?.scheduledAt ?? null;
    const now = plannedAt ? new Date(plannedAt) : new Date();
    const promptTimeContext = buildCharacterTimeContext(character.timeZone, now);
    promptTimeContext.timeContext += routineConversationPrompt(character.id);
    const promptTimestampOptions = getPromptTimestampOptionsForTimeContext(promptTimeContext);
    const memConfig = loadMemoryConfig();
    const isOfflineMode = options?.appTags?.includes("offline") === true;
    const effectiveAppTags = mergeAppTags(options?.appTags, promptProfile?.appTags, resolvedAppId);
    const recommendationTurnForTools = resolvedAppId === "chat" && !session.isGroup
        ? findUserAvatarChangeIntent(historyForPrompt, session.id, character.id)
        : null;
    const explicitChatProfileRequest = resolvedAppId === "chat"
        && !session.isGroup
        && !recommendationTurnForTools
        && isExplicitChatProfileRequestTurn(historyForPrompt, session.id);
    const explicitWeverseProfileRequest = resolvedAppId === "chat"
        && !session.isGroup
        && !recommendationTurnForTools
        && isExplicitWeverseProfileRequestTurn(historyForPrompt, session.id);
    const explicitLysnRequest = resolvedAppId === "chat" && !session.isGroup && !recommendationTurnForTools && explicitLysnProfileRequest(historyForPrompt, session.id);
    // 角色资料更新是本地动作；明确要求改 Chat/WVS 资料时不暴露外部工具，避免被误判成生图/搜索。
    // 用户直接发图推荐头像继续沿用原有推荐链，不改它已经稳定的执行方式。
    // A manual rewrite must not re-execute a previous external tool or remote delivery.
    const toolsAllowed = !options?.retry && options?.toolsAllowed !== false && !isOfflineMode && !explicitChatProfileRequest && !explicitWeverseProfileRequest && !explicitLysnRequest;
    const enabledTools = toolsAllowed ? getEnabledTools(resolvedAppId) : [];
    const toolsEnabled = enabledTools.length > 0
        && (options?.forceEnableTools === true || presetIncludesToolsMacro(preset, resolvedAppId, effectiveAppTags));
    const usesNativeActions = Boolean(toolsEnabled && nativeToolProtocolForConfig(config));
    const { recentBlocks, truncatedHistory, wbActivationContext, unifiedRecentItems } = prepareShortTermContext(character.id, resolvedAppId, {
        history: historyForPrompt,
        includeDirectChatEntries: isOfflineMode,
        includeNativeToolHistory: usesNativeActions,
        excludeOfflineSessionId: options?.excludeOfflineSessionId,
        excludeEntryIds: options?.retry?.excludedIds ?? options?.excludeRecentEntryIds,
        promptTimestampOptions,
    });
    const promptHistory = applyVisionImagePromptLimit(
        truncatedHistory.map(msg => ({ ...msg })),
        resolveVisionImagePromptLimit(session),
    );

    if (config.enableImageRecognition) {
        for (const msg of promptHistory) {
            await prepareVisionPromptImageMessage(msg);
        }
    }

    const ordinaryTextChat = options?.onlineStatusReminder && !options.lettersRequestId && resolvedAppId === "chat" && !session.isGroup && !isOfflineMode
        && !options.callFormatInstruction && !promptProfile && effectiveAppTags?.includes("text");
    const stickerTurn = ordinaryTextChat ? getStickerTurn(historyForPrompt) : undefined;
    const lastPrompt = promptHistory.at(-1);
    // 只补齐宏读取的正文，保留原始记录和视觉识别使用的图片。
    if (stickerTurn && lastPrompt && lastPrompt.id === stickerTurn.id && !lastPrompt.content.trim()) {
        lastPrompt.content = stickerTurn.description;
    }
    const userQuery = stickerTurn?.query || [...historyForPrompt].reverse().find(m => m.role === "user")?.content || "";
    const [memResults, coreResults, musicLocal, musicCloud] = await Promise.all([
        retrieveMemoriesForPrompt(character.id, `本轮用户问题：${userQuery}\n近期背景：${wbActivationContext}`, memConfig).catch(() => null),
        retrieveCoreMemoriesForPrompt(character.id, memConfig).catch(() => null),
        buildMusicLocalMacro(),
        buildMusicCloudMacro(),
    ]);

    const longTermMemories = memResults ? formatLongTermMemories(memResults) : "";
    const coreMemories = coreResults ? formatCoreMemories(coreResults) : "";
    const musicOnlineHint = isNeteaseConfigured() ? "- 你可以推荐任何歌曲，系统会在线搜索并播放。不局限于用户本地音乐库。\n" : "\n";
    const pluginPrompt = await runChatPluginTransform("prompt.system", {
        sessionId: session.id,
        isGroup: !!session.isGroup,
        characterId: character.id,
        hint: buildChatPluginPromptFragments(session.id),
    });
    const pluginPromptHint = pluginPrompt.hint?.trim() ? `\n\n### 扩展插件\n${pluginPrompt.hint.trim()}\n` : "";
    const customAppRichMediaDirectives = formatCustomAppChatDirectivesForPrompt() + buildScreenEffectPromptHint() + pluginPromptHint;
    const toolsPrompt = toolsEnabled && !usesNativeActions ? formatToolsForPrompt(enabledTools) : "";
    const chatBilingualInstruction = !session.isGroup
        ? buildChatBilingualInstruction(session.bilingualTranslationEnabled !== false, "single", session.bilingualTranslationPrompt)
        : "";
    // 状态区宏：按会话配置解析（native=原文/off=空/custom=契约）；群聊条目不含宏，不受影响
    const statusRegionCfg = getStatusRegionConfig(session.id);
    const offlineBilingualInstruction = !session.isGroup
        ? buildOfflineBilingualInstruction(
            session.bilingualTranslationEnabled !== false,
            "single",
            session.offlineBilingualTranslationPrompt,
        )
        : "";

    // The asynchronous memory, images and plugins above are reused if a queued
    // request is promoted to a different planned time while this prompt is being prepared.
    const assembleBase = (referenceAt: number | null) => {
        const referenceDate = referenceAt ? new Date(referenceAt) : now;
        const timeContext = referenceAt === plannedAt ? promptTimeContext : buildCharacterTimeContext(character.timeZone, referenceDate);
        if (timeContext !== promptTimeContext) timeContext.timeContext += routineConversationPrompt(character.id);
        const scheduleSummary = [buildCalendarScheduleMarker("character", character.id, getWeekStartIso(referenceDate), referenceAt ?? undefined),buildUserPublicCalendarContext(referenceAt ?? undefined)].filter(Boolean).join("\n");
        const currentSchedule = getCurrentCalendarScheduleForPrompt("character", character.id, referenceDate);
        return assemblePromptPayload({
        
        character,
        history: promptHistory,
        separateReplyHistory: ordinaryTextChat || Boolean(plannedAt && !session.isGroup && !isOfflineMode && resolvedAppId === "chat"),
        preset,
        worldBooks,
        regexes,
        userIdentity,
        appId: resolvedAppId,
        appTags: effectiveAppTags,
        initialStateValues: getLatestCharacterStateValues(character.id, { before: options?.retry?.first }),
        followUpCount: options?.followUpCount,
        followUpDelay: options?.followUpDelay,
        timedWakeElapsedMinutes: options?.timedWakeElapsedMinutes,
        timedWakeIntent: options?.timedWakeIntent,
        periodCareContext: options?.periodCareContext,
        scheduleSummary,
        currentSchedule,
        coreMemories,
        longTermMemories,
        memoryRecallEntries: memResults || [],
        worldBookActivationContext: options?.worldBookActivationContext || wbActivationContext,
        activateAllWorldBooks: options?.activateAllWorldBooks,
        recentBlocks,
        unifiedRecentItems,
        customStickerNames: getCustomStickerNames(character.id),
        customStickerExample: getCustomStickerExample(character.id),
        musicLocal,
        musicCloud,
        musicOnlineHint,
        timeContext,
        referenceTime: referenceAt ?? undefined,
        promptTimestampOptions: getPromptTimestampOptionsForTimeContext(timeContext),
        enableVision: config.enableImageRecognition,
        timeAware: loadChatAppSettings().timeAware,
        tools: toolsPrompt,
        customAppRichMediaDirectives,
        chatBilingualInstruction,
        statusRegionSection: resolveStatusRegionSection(statusRegionCfg),
        statusRegionExampleLine: resolveStatusRegionExampleLine(statusRegionCfg),
        statusRegionComposition: resolveStatusRegionComposition(statusRegionCfg),
        statusRegionFullExample: resolveStatusRegionFullExample(statusRegionCfg),
        offlineBilingualInstruction,
        offlineSummaryTag: preset?.story_summary_tag?.trim() || "summary",
        nativeToolHistory: usesNativeActions,
        });
    };
    const llmMessages = assembleBase(plannedAt);
    const baseLength = llmMessages.length;
    if (resolvedAppId === "chat") llmMessages.push({role:"system",content:MUSIC_SHARE_FORMAT_INSTRUCTION});
    if (!session.isGroup && (resolvedAppId === "chat" || resolvedAppId === "phone")) {
        llmMessages.push({ role: "system", content: buildCharacterOutputLanguageInstruction(character, session) });
    }

    const listening = activeListenSession();
    if (resolvedAppId === "chat" && listening?.characterId === character.id) {
        llmMessages.push({
            role: "system",
            content: [
                `你正在与用户一起听歌，已开始 ${Math.floor((Date.now() - listening.startedAt) / 60000)} 分钟。音乐播放以小手机现有 Music 播放器为准。`,
                `最近一起听记录：${listening.entries.slice(-12).map(entry => `${entry.by === "user" ? "用户" : "你"}：${entry.text}`).join("；") || "暂无"}。`,
                buildListeningLyricContext(),
                "你和用户都可以点歌、换歌。自然地回应当前聊天；主动换歌至少间隔 3 分钟，用户明确要求则不受此限制。不要声称与现实中的另一台设备同步播放。",
                "歌词只是当前对话的实时背景。用户聊到正在唱的句子时可以接住；是否主动聊歌词按人设和语境决定，不必每轮引用，也不要编造片段之外的歌词。",
            ].join("\n"),
        });
    }
    const senderWallet = loadWalletState(character.id);
    llmMessages.push({ role: "system", content: `如果自然聊天中发送法币转账或红包，钱包的法币默认是 ${senderWallet.primaryCurrency}，其他常用币种 ${(senderWallet.commonCurrencies || []).join("、") || "无"}。使用法币时务必在富媒体金额中写出实际币种 ISO（例如 [转账:KRW 1000:留言]）；若下方已设定默认自定义货币，遵守该设定，不把这里的法币默认当成允许替换的备选。金额与币种必须对应实际扣款，绝不省略币种或默认假定人民币。角色当前可用法币：${getWalletVisibleCurrencies(senderWallet).map(currency => `${currency} ${formatCurrencyAmount(getWalletCurrencyBalance(senderWallet, currency), currency)}`).join("；")}。币种随人物所在地和场景选择，不得超过可用余额。` });
    if (!session.isGroup && resolvedAppId === "chat" && !(effectiveAppTags ?? []).includes("voice") && !(effectiveAppTags ?? []).includes("video")) {
        const customCurrencyPrompt = chatCustomMoneyPrompt(senderWallet);
        if (customCurrencyPrompt) llmMessages.push({role:"system",content:customCurrencyPrompt});
        llmMessages.push({ role: "system", content: [
            "若确实自发给用户送礼，必须输出 [礼物:具体商品名:ISO 币种金额]，例如 [礼物:Samsung 笔记本电脑:KRW 1300000]。收到即送达；价格应符合人物消费能力且会从角色钱包实际扣款。品牌可用当地名称，商品描述用中文。不要输出没有价格的旧礼物格式。",
            session.allowCharacterTakeout && session.userTakeoutLocation?.trim() && session.characterTakeoutLocation?.trim()
                ? `此私聊允许你为用户点外卖。你的位置：${session.characterTakeoutLocation.trim()}；用户收餐位置：${session.userTakeoutLocation.trim()}。只有在情境合适时输出 [外卖:店铺名:中文餐品描述:ISO 币种金额:预计送达分钟数]，例如 [外卖:BBQ Chicken:原味炸鸡双拼:KRW 18000:35]。店铺及结算货币按用户收餐地点确定；异地时按用户所在地选择外卖，不把这单写成你自己手机的外卖订单。价格符合当地购买力并从你的钱包扣款；送达由系统通知。` 
                : "此私聊未开启角色给用户点外卖。不要输出 [外卖:...] 订单卡片。",
        ].join("\n") });
    }
    if (!session.isGroup && resolvedAppId === "chat" && !(effectiveAppTags ?? []).includes("voice") && !(effectiveAppTags ?? []).includes("video")) {
        const userNumber = loadSms().realNumber.trim();
        llmMessages.push({ role: "system", content: [
            "这里是封闭的虚构小手机。普通电话走 Phone App，Chat 语音和视频走 Chat 内通话，不会拨现实号码。根据上下文和你自己的意愿选择，不要仅凭‘打电话’三个字固定选某个渠道。",
            userNumber
                ? `用户在本机登记的可联系号码是 ${userNumber}。你可以根据关系及已知信息决定是否通过小手机 Phone 给用户拨打电话，或改用 Chat 语音/视频；号码不需要另外存进通讯录。`
                : "用户尚未在小手机登记可联系号码。现在不能拨 Phone 电话或向用户真实号码发 SMS；如果你想用电话或短信联系，先在对话里自然问用户手机号。Chat 内语音/视频不需要手机号。",
            "只有确实决定拨 Phone 电话时才输出 [我向用户称呼拨打了电话]；Chat 语音和视频继续使用已有的各自标记。标记里的用户称呼必须替换为当前用户名字。",
        ].join("\n") });
    }
    if (options?.callFormatInstruction) {
        llmMessages.push({ role: "system", content: options.callFormatInstruction });
    }
    if(resolvedAppId==='chat'&&!session.isGroup){
        const lastUser=historyForPrompt.filter(m=>m.role==='user').at(-1)?.content||'';
        { // Reuse only actual recent browsing; never discover new posts on each chat turn.
            const {localYtbVideoContext}=await import('./ytb-video-context');
            const videoContext=localYtbVideoContext(character.id,lastUser);
            if(videoContext)llmMessages.push({role:'system',content:videoContext});
            const {cityRecallForChat}=await import('./icity-store');
            const recall=cityRecallForChat(character.id,lastUser);
            if(recall)llmMessages.push({role:'system',content:recall});
        }
    }
    const avatarChangeIntent = !session.isGroup
        ? findUserAvatarChangeIntent(historyForPrompt, session.id, character.id)
        : null;
    // 当前状态用一条直白提示兜底；具体拉黑/解除事件已写入私聊短期记忆。
    if (!session.isGroup && session.isBlacklisted) {
        llmMessages.push({
            role: "system",
            content: `当前会话状态：${character.name}已被${userIdentity?.name || "用户"}拉黑，${character.name}知道自己发出的消息会被拒收。`,
        });
    }
    if (!session.isGroup && !isOfflineMode && resolvedAppId === "chat") {
        const chatSettings = loadChatAppSettings();
        if (chatSettings.allowCharacterMeetingInvites === true) {
            const meetingInviteConfig = resolveMeetingInviteCardConfig(chatSettings);
            llmMessages.push({
                role: "system",
                content: [
                    meetingInviteConfig.contract.trim() || "你可以根据当前对话语境，自主决定是否邀请用户线下见面。不要频繁邀请。",
                    "只有确实想见面时，才按契约填写字段，并用 [邀请见面] 与 [/邀请见面] 包住字段区块；每轮最多一张。",
                    "普通回复按角色平时的聊天方式和当前预设写，不因为附卡改变正文长度。看上下文判断现在是否就能见面，不靠某个关键词。已经可以从线上接到当面时，正常回复后在同一轮附卡，不用等用户另外要求发卡。",
                    "卡片是继续见面的入口。用户点同意后才会切到当前私聊的线下模式；发出时不要当成用户已经答应或已经见面。",
                    "包裹标签和字段不会作为普通文字展示给用户。",
                ].join("\n"),
            });
        } else {
            llmMessages.push({ role: "system", content: "用户目前没有开启角色主动见面邀请。禁止主动发起线下见面邀请或输出 [邀请见面] 卡片；普通聊天中讨论见面话题不受限制。" });
        }
        llmMessages.push({
            role: "system",
            content: [
                `你给用户的私聊备注是“${session.characterRemarkForUser?.trim() || "尚未设置"}”。`,
                "用户询问你给TA的备注时，请按当前信息自然回答。如果你决定修改自己给用户的备注，在自然回复末尾另起一行输出：[给用户备注:新备注]。",
                "新备注不超过20个字；控制标记不会展示给用户，也不能用于修改用户给你的备注。",
                CHARACTER_REMARK_LANGUAGE_INSTRUCTION,
            ].join("\n"),
        });
    }
    if (avatarChangeIntent) {
        const recommendationPlatform = inferAvatarRecommendationPlatform(avatarChangeIntent.intentText);
        const targetLabel = recommendationPlatform === "wvs" ? "WVS" : "Chat";
        llmMessages.push({
            role: "system",
            content: [
                `用户在本轮发送了图片，并表达或暗示希望你把它换成自己的 ${targetLabel} 头像。`,
                `这次推荐只针对 ${targetLabel} 平台；不要顺手修改另一个平台的资料。`,
                "请结合你的人设与关系自主决定是否更换，不要机械接受。",
                "如果愿意采用，必须在本次自然回复的末尾输出且只输出一次控制标记：[接受头像推荐]。",
                "如果不愿采用，必须在回复末尾输出：[拒绝头像推荐]。",
                "控制标记不会展示给用户；不要解释标记，也不要把它写进代码块。",
            ].join("\n"),
        });
    } else if (!session.isGroup && resolvedAppId === "chat" && !(options?.appTags || []).includes("offline")) {
        if (!explicitWeverseProfileRequest) {
            const chatProfileAutonomyPrompt = buildChatProfileAutonomyPrompt(character);
            if (chatProfileAutonomyPrompt) {
                llmMessages.push({ role: "system", content: chatProfileAutonomyPrompt });
            }
        }
        if (!explicitChatProfileRequest) {
            const weverseProfileAutonomyPrompt = buildWeverseProfileAutonomyPrompt(character, { explicitRequest: explicitWeverseProfileRequest });
            if (weverseProfileAutonomyPrompt) {
                llmMessages.push({ role: "system", content: weverseProfileAutonomyPrompt });
            }
        }
        const lysnAutonomy = lysnProfilePrompt(character, explicitLysnRequest);
        if (lysnAutonomy) llmMessages.push({ role: "system", content: lysnAutonomy });
        const lysnIdentity = lysnPrivateChatPrompt(character.id);
        if (lysnIdentity) llmMessages.push({ role: "system", content: lysnIdentity });
    }
    if (promptProfile?.output === "plain_text") {
        llmMessages.push({
            role: "system",
            content: "本次自定义 APP AI 任务只输出纯文本结果。不要输出聊天富媒体指令、状态面板、内心想法、XML 包裹或 Markdown 代码块。",
        });
    } else if (promptProfile?.output === "json") {
        llmMessages.push({
            role: "system",
            content: "本次自定义 APP AI 任务只输出严格 JSON。不要输出 Markdown 代码块、解释文字或聊天富媒体指令。",
        });
    }
    if(!session.isGroup && (options?.appId??"chat")==="chat"&&!options?.callFormatInstruction && !lettersEnabled()){const instruction=followUpIntentInstruction();if(instruction)llmMessages.push({role:"system",content:instruction});}
    if(!options?.retry&&(!options?.appId||options.appId==="chat")&&!options?.callFormatInstruction&&!options?.appTags?.some(tag=>["followup","idle_wake","timed_wake","user_timed_wake","busy_resume","voice","video"].includes(tag)))appendEmptyGenerateGuardMessage(llmMessages, config, historyForPrompt);

    if(!session.isGroup&&(options?.appId??'chat')==='chat'){
        if(!options?.callFormatInstruction){const check=inspectionIntentInstruction(character.id);if(check)llmMessages.push({role:'system',content:check});}
    }
    if(resolvedAppId==="chat"&&!isOfflineMode&&!options?.callFormatInstruction&&!promptProfile&&!(effectiveAppTags??[]).some(tag=>tag==="voice"||tag==="video")){const face=faceToFaceInstruction(session);if(face)llmMessages.push({role:"system",content:face});}
    if (ordinaryTextChat) {
        const localTime = resolvePromptTimeAware()
            ? promptTimeContext.characterTime || promptTimeContext.systemTime
            : "";
        addOnlineTurnReminder(llmMessages, statusRegionCfg, Boolean(stickerTurn), localTime);
    }
    const refreshLettersPrompt = plannedAt !== null ? () => {
        const latest = readLettersPlan();
        // Only the correlated planned request can be promoted in place; preserve
        // the task ID, host acceptance, and async retrieval results. No extra model call.
        if (!latest || latest.scheduledAt === plannedAt) return llmMessages;
        return [...assembleBase(latest.scheduledAt), ...llmMessages.slice(baseLength)];
    } : undefined;
    return { llmMessages, character, config, preset, regexes, userIdentity, toolsEnabled, refreshLettersPrompt };
}

export type ChatCompletionCallbacks = {
    onTextPart?: (text: string, senderInfo?: {
        characterId: string;
        characterName: string;
        responseRoundId?: string;
        editableResponseText?: string;
    }, options?: {
        responseBatchId?: string;
        rawResponseText?: string;
        recoveredDraft?: string;
    }) => void | Promise<void>;
    /** 流式生成增量回调（仅在开启流式生成时触发）：每到达一段原文增量就调用一次，
     *  由 UI 层累积后做预览净化显示。delta 为原始增量（可能含未闭合的富媒体/工具标签）。 */
    onStreamDelta?: (delta: string) => void | Promise<void>;
    /** 收齐原文后更正临时预览；最终正文走既有 onTextPart 落库。 */
    onStreamPreviewReset?: () => void;
    onToolNotice?: (notice: string) => void;
    onToolResult?: (content: string, options?: { toolExecutionId?: string }) => void;
    /** 每轮 LLM 调用解析出思维链（reasoning）时触发，先于该轮 onTextPart */
    onReasoning?: (text: string) => void;
    onToolAssistantTurn?: (content: string, options?: {
        responseBatchId?: string;
        responseRoundId?: string;
        senderCharacterId?: string;
        senderName?: string;
    }) => void;
    onToolExecution?: (results: ToolResult[], historyContent?: string, options?: { toolExecutionId?: string }) => void;
    onNativeToolAssistantTurn?: (turn: {
        content: string;
        rawContent: string;
        reasoning?: string;
        recoveredDraft?: string;
        openRouterReasoningDetails?: unknown[];
        toolCalls: LlmToolCall[];
    }) => void | Promise<void>;
    onNativeToolResult?: (entry: {
        toolCallId: string;
        name: string;
        content: string;
        toolExecutionId?: string;
    }) => void;
};

function canRecoverLocalDraft(session: ChatSession, options: ChatPromptBuildOptions | undefined, tags: string[] | undefined): boolean {
    return options?.recoverOnlineDraft === true && !session.isGroup && (options.appId ?? "chat") === "chat"
        && !options.callFormatInstruction && !options.promptProfile
        && !tags?.some(tag => tag === "voice" || tag === "video" || tag === "offline");
}

export type OfflineChatCompletionResult = ParsedOfflineResponse & {
    model: string;
    presetName: string;
    /** 模型思维链（reasoning）内容，供线下记录展示 */
    reasoning?: string;
};

export async function generateOfflineChatCompletion(
    session: ChatSession,
    history: ChatMessage[],
    options?: { signal?: AbortSignal; onStreamDelta?: (delta: string) => void },
): Promise<OfflineChatCompletionResult> {
    const { llmMessages, character, config, preset, regexes, userIdentity } = await buildChatPromptMessages(
        session,
        history,
        {
            appTags: ["chat", "offline"],
            excludeOfflineSessionId: session.id,
        },
    );
    const sceneMode = Boolean(loadChatOfflineSceneState(session.id));
    llmMessages.push({ role: "system", content: offlineSpeechInstruction([{id: character.id, name: character.name}], session.bilingualTranslationEnabled !== false) });
    if (sceneMode) llmMessages.push({ role: "system", content: "本会话采用按场归档：本轮只输出 <content> 包裹的连续线下正文，不要输出 summary 或任何事件摘要。整场结束后另行总结。保留角色对白双语规则。" });
    const summaryTag = preset?.story_summary_tag?.trim() || "summary";
    const thinkingTag = preset?.thinking_tag?.trim() || "thinking";
    const offlineTagEnabled = preset?.offline_thinking_enabled === true;
    let reasoning = "";
    const meta = { characterName: character.name, userName: userIdentity?.name };
    const requestOptions = {
        appTags: ["chat", "offline"],
        debugSessionId: session.id,
        signal: options?.signal,
        onReasoning: (t: string) => { reasoning = t; },
    };
    let rawOutput: string;
    if (isSessionStreamingEnabled(session, false) && options?.onStreamDelta) {
        // 线下流式：正文边生成边通过 onStreamDelta 交给 UI 做实时预览；
        // 摘要补提仍走整段请求（输出短，无需流式）。
        const streamResult = await sendLLMStreamRequest(config, preset, llmMessages, regexes, meta, {
            appId: "chat",
            appTags: ["chat", "offline"],
            debugSessionId: session.id,
            signal: options?.signal,
        }, {
            onDelta: (text) => options.onStreamDelta?.(text),
            onReasoningDelta: (t) => { reasoning += t; },
        });
        rawOutput = streamResult.content;
    } else {
        rawOutput = await sendLLMRequest(config, preset, llmMessages, regexes, meta, requestOptions);
    }
    rawOutput=rawOutput.replace(/<followup\b[^>]*\/?\s*>/gi,"");
    // 剔除预设配置的文本片段（<思考结束> 等残留标签），不进入记录/提示词
    rawOutput = stripPresetTexts(rawOutput, preset);
    const activeThinkingTag = offlineTagEnabled ? thinkingTag : undefined;
    let parsed = parseOfflineResponse(rawOutput, summaryTag, activeThinkingTag);
    const tagThinking = offlineTagEnabled ? extractThinkingTag(rawOutput, thinkingTag) : undefined;
    if (tagThinking) reasoning = tagThinking;

    // 摘要缺失时自动补提：只带最后一轮上下文（系统提示 + 最后一条用户消息 + 本次输出），
    // 要求模型补一段摘要，避免「静默结束」导致该轮线下记录没有摘要、进不了短期记忆事件流。
    // 不重发完整 llmMessages：长对话下 token/延迟成本高，且摘要本来就只针对本轮关键事件。
    // 会话里关了「摘要自动补提」就不再多发这一次请求：漏了就漏了，只调一次 API
    const MAX_SUMMARY_RETRY = sceneMode || session.offlineSummaryRetry === false ? 0 : 2;
    const lastUserMessage = [...llmMessages].reverse().find(m => m.role === "user");
    for (let attempt = 0; attempt < MAX_SUMMARY_RETRY; attempt += 1) {
        if (parsed.summary.trim()) break;
        if (!parsed.content.trim() && !rawOutput.trim()) break; // 连正文都没有，补提没有意义
        const retryMessages: LLMMessage[] = [
            ...(llmMessages[0]?.role === "system" ? [llmMessages[0]] : []),
            ...(lastUserMessage ? [lastUserMessage] : []),
            { role: "assistant", content: rawOutput },
            {
                role: "user",
                content: `刚才的回复里没有输出 <${summaryTag}> 摘要。请只针对上面这段对话的关键事件补一段第三人称摘要，严格按以下格式输出，不要输出任何其他内容：\n<${summaryTag}>一句话摘要</${summaryTag}>`,
            },
        ];
        throwIfAborted(options?.signal);
        // 补提请求不带 onReasoning：避免用补提请求的思维链覆盖主请求已累积的完整思维链
        const retryRaw = stripPresetTexts(await sendLLMRequest(config, preset, retryMessages, regexes, meta, { ...requestOptions, onReasoning: undefined }), preset);
        const retried = parseOfflineResponse(retryRaw, summaryTag, activeThinkingTag);
        if (retried.summary.trim()) {
            parsed = { ...parsed, summary: retried.summary.trim() };
            break;
        }
    }

    return {
        ...parsed,
        ...(sceneMode ? { summary: "" } : {}),
        // 标签解析开启时补 thinking/thinkingTag（供离线记录展示）；关闭时保持 undefined，思维链走 reasoning（模型原生）
        ...(offlineTagEnabled ? {
            thinking: tagThinking || undefined,
            thinkingTag,
        } : {}),
        model: config.defaultModel,
        presetName: preset?.name || "默认预设",
        reasoning: reasoning || undefined,
    };
}

async function generateNativeChatCompletion(
    params: {
        session: ChatSession;
        llmMessages: LLMMessage[];
        character: Character;
        config: ApiConfig;
        preset: PresetConfig | null;
        regexes: RegexConfig[];
        userIdentity: ReturnType<typeof resolveUserIdentity>;
        options?: ChatPromptBuildOptions & { signal?: AbortSignal };
        callbacks?: ChatCompletionCallbacks;
        bailoutRef: ReplyBailoutRef;
    },
): Promise<ChatCompletionResult> {
    const { session, llmMessages, character, config, preset, regexes, userIdentity, options, callbacks, bailoutRef } = params;
    const enabledTools = getEnabledTools(options?.appId ?? "chat");
    const requestAppTags = mergeAppTags(options?.appTags, options?.promptProfile?.appTags, options?.appId ?? "chat");
    const recoverLocalDraft = canRecoverLocalDraft(session, options, requestAppTags);
    const persistedSession = loadChatSessions().find(item => item.id === session.id);
    let expandedSourceIds = normalizeNativeExpandedToolSourceIds(
        persistedSession?.nativeExpandedToolSourceIds || session.nativeExpandedToolSourceIds,
        enabledTools,
    );
    const nativeToolBuildOptions = {
        characterName: character.name,
        userName: userIdentity?.name ?? "用户",
    };
    let nativeBundle = buildNativeChatTools(enabledTools, expandedSourceIds, nativeToolBuildOptions);
    const requestMessages: LlmRequestMessage[] = toLlmRequestMessages(llmMessages);
    const parts: ChatCompletionPart[] = [];
    const meta = { characterName: character.name, userName: userIdentity?.name };
    const actionContext = { characterId: session.contactId, sessionId: session.id, sourceEngine: "chat" as const, signal: options?.signal };
    const expandableSourceKeys = new Set(enabledTools.filter(tool => !isNativeSingleTool(tool)).map(nativeToolSourceKey));

    const maxToolRounds = getMaxToolRounds();
    const onlineThinkingEnabled = preset?.online_thinking_enabled === true;
    const onlineThinkingTag = preset?.online_thinking_tag?.trim() || "thinking";
    for (let round = 0; round < maxToolRounds; round += 1) {
        let result: LLMToolRequestResult;
        try {
            if (isSessionStreamingEnabled(session, true)) {
                let streamReasoning = "";
                result = await sendLLMToolStreamRequest(
                    config,
                    preset,
                    requestMessages,
                    nativeBundle.definitions,
                    regexes,
                    meta,
                    {
                        appId: options?.appId ?? "chat",
                        appTags: requestAppTags,
                        recoverLocalDraft,
                        followUpCount: options?.followUpCount,
                        debugSessionId: session.id,
                        lettersRequestId: options?.lettersRequestId,
                        signal: options?.signal,
                    },
                    {
                        onDelta: inspectionStreamFilter(text => {
                        if (text.trim()) bailoutRef.progressed = true;
                        return callbacks?.onStreamDelta?.(text);
                    }),
                        // 流式下 onReasoningDelta 收到的是单段增量：本地累积后再喂 onReasoning，
                        // 保证下游拿到的是完整思维链（与整段请求的 onReasoning 语义一致）。
                        // 线上聊天保留接口返回的思考，解析到预设标签时以标签为准。
                        onReasoningDelta: onlineThinkingEnabled && !recoverLocalDraft ? undefined : (text) => { streamReasoning += text; callbacks?.onReasoning?.(streamReasoning); },
                        onPreviewReset: callbacks?.onStreamPreviewReset,
                    },
                );
            } else {
                result = await sendLLMToolRequest(
                    config,
                    preset,
                    requestMessages,
                    nativeBundle.definitions,
                    regexes,
                    meta,
                    {
                        appId: options?.appId ?? "chat",
                        appTags: requestAppTags,
                        recoverLocalDraft,
                        followUpCount: options?.followUpCount,
                        debugSessionId: session.id,
                        lettersRequestId: options?.lettersRequestId,
                        signal: options?.signal,
                    },
                );
            }
        } catch (err) {
            if (err instanceof TimeLettersReplyRejectedError || err instanceof UnresolvedChatDraftError) throw err;
            const errMsg = `⚠️ 回复生成失败: ${err instanceof Error ? err.message : String(err)}`;
            if (parts.length > 0) {
                throwIfAborted(options?.signal);
                callbacks?.onToolNotice?.(errMsg);
                parts.push({ text: "", toolNotice: errMsg });
                break;
            }
            throw err;
        }
        throwIfAborted(options?.signal);

        // 线上思维链标签解析：开启时从正文提取 <tag> 思维链（覆盖原生），并剥离标签后再做后续解析
        const envelope = onlineThinkingEnabled ? readOnlineThinkingEnvelope(result.content, onlineThinkingTag) : undefined;
        const reasoning = envelope?.thinking || (recoverLocalDraft || !onlineThinkingEnabled ? result.reasoning : undefined);
        let displayContent = envelope?.text ?? result.content;
        // 剔除预设配置的文本片段（<思考结束> 等残留标签）
        displayContent = stripPresetTexts(displayContent, preset);
        displayContent = requireDeliverableLettersReply(session.id, options?.lettersRequestId, displayContent, character.id);
        displayContent = extractInspectionIntent(character.id,session.id,extractFollowUpIntent(session.id,displayContent));
        displayContent = await translateGeneratedContent(displayContent, options?.appId || "chat", character.id, config, options?.signal);

        const { cleanText: afterActionStrip, actions } = parseActionTags(displayContent);
        if (actions.length > 0) {
            throwIfAborted(options?.signal);
            dispatchActions(actions, actionContext).catch(err => console.warn("[ChatEngine] Action dispatch failed:", err));
        }
        const assistantForToolContext = stripStateAndInnerForPrompt(displayContent);
        const recoveredDraft = result.recoveredDraft;

        if (result.toolCalls.length === 0) {
            throwIfAborted(options?.signal);
            // 无工具调用的最终轮：把解析到的思维链先交给回调（先于 onTextPart，与非原生路径一致）
            if (reasoning) callbacks?.onReasoning?.(reasoning);
            await callbacks?.onTextPart?.(afterActionStrip, undefined, recoveredDraft ? { recoveredDraft } : undefined);
            parts.push({ text: afterActionStrip });
            if (bailoutRef.shortcutHandles.length > 0) bailoutRef.shortcutCompleted = true;
            break;
        }

        throwIfAborted(options?.signal);
        bailoutRef.progressed = true;
        await callbacks?.onNativeToolAssistantTurn?.({
            content: afterActionStrip,
            rawContent: displayContent,
            reasoning,
            recoveredDraft,
            openRouterReasoningDetails: onlineThinkingEnabled ? undefined : result.openRouterReasoningDetails,
            toolCalls: result.toolCalls,
        });
        if (afterActionStrip) {
            parts.push({ text: afterActionStrip });
        }

        const loaderCalls = result.toolCalls
            .map(call => ({ call, loader: nativeBundle.loaderMap.get(call.name) }))
            .filter((item): item is { call: LlmToolCall; loader: { sourceKey: string; label: string } } => Boolean(item.loader));
        const realNativeCalls = result.toolCalls.filter(call => !nativeBundle.loaderMap.has(call.name));
        const textCalls = realNativeCalls.map((call) => nativeChatToolCallToTextCall(call, nativeBundle));
        const displayedActionNames = [
            ...loaderCalls.map(item => `展开「${item.loader.label}」动作说明`),
            ...realNativeCalls.map(call => nativeBundle.displayNameMap.get(call.name) || nativeBundle.nameMap.get(call.name) || call.name),
        ];
        const actorName = character.name;
        callbacks?.onToolNotice?.(`${actorName}正在${displayedActionNames.join("、")}...`);

        let realResults: Awaited<ReturnType<typeof executeToolCalls>> = [];
        try {
            if (textCalls.length > 0) {
                const onlyNativeCall = result.toolCalls.length === 1 && textCalls.length === 1
                    ? result.toolCalls[0]
                    : undefined;
                realResults = await executeToolCalls(textCalls, {
                    appId: options?.appId ?? "chat",
                    sessionId: session.id,
                    characterId: session.contactId,
                    sourceEngine: "chat",
                    signal: options?.signal,
                    onShortcutCommandCreated: onlyNativeCall ? async command => {
                        const resultMarker = `__FLOAT_SHORTCUT_RESULT_${command.id}__`;
                        const wantsImage = command.resultMode === "image";
                        const imageMarker = wantsImage && config.enableImageRecognition
                            ? `__FLOAT_SHORTCUT_IMAGE_${command.id}__`
                            : undefined;
                        const snapshotMessages: LlmRequestMessage[] = [
                            ...requestMessages,
                            {
                                role: "assistant",
                                content: assistantForToolContext,
                                reasoning: result.reasoning,
                                openRouterReasoningDetails: result.openRouterReasoningDetails,
                                toolCalls: result.toolCalls,
                            },
                            {
                                role: "tool",
                                name: onlyNativeCall.name,
                                toolCallId: onlyNativeCall.id,
                                content: resultMarker,
                            },
                            ...(imageMarker
                                ? [{ role: "user" as const, content: imageMarker }]
                                : wantsImage ? [{ role: "user" as const, content: SHORTCUT_VISION_OFF_NOTE }] : []),
                        ];
                        return registerShortcutContinuation(bailoutRef, {
                            command,
                            style: "native",
                            resultMarker,
                            imageMarker,
                            request: buildProviderRequest(config, preset, snapshotMessages),
                            session,
                            character,
                            userName: userIdentity?.name,
                            regexes,
                            appId: options?.appId,
                            appTags: requestAppTags,
                        });
                    } : undefined,
                });
            }
            throwIfAborted(options?.signal);
        } catch (err) {
            throwIfAborted(options?.signal);
            const errMsg = `⚠️ 动作执行失败: ${err instanceof Error ? err.message : String(err)}`;
            callbacks?.onToolNotice?.(errMsg);
            parts.push({ text: "", toolNotice: errMsg });
            break;
        }

        const outcomes: Array<{
            nativeCall: LlmToolCall;
            result: ToolResult;
            formattedContent: string;
            realResult?: ToolResult;
        }> = [];
        let realResultIndex = 0;
        let expandedChanged = false;

        for (const nativeCall of result.toolCalls) {
            const loader = nativeBundle.loaderMap.get(nativeCall.name);
            if (loader) {
                expandedSourceIds = touchNativeExpandedToolSource(expandedSourceIds, loader.sourceKey);
                expandedChanged = true;
                const content = formatNativeLoaderToolResult(loader.label);
                outcomes.push({
                    nativeCall,
                    result: {
                        name: loader.label,
                        success: true,
                        data: content,
                        userNotice: content,
                        continueConversation: true,
                    },
                    formattedContent: content,
                });
                continue;
            }

            const realResult = realResults[realResultIndex] || {
                name: nativeBundle.nameMap.get(nativeCall.name) || nativeCall.name,
                success: false,
                error: "动作结果缺失。",
                userNotice: `✗ ${nativeBundle.nameMap.get(nativeCall.name) || nativeCall.name}: 动作结果缺失。`,
            };
            realResultIndex += 1;
            const sourceKey = nativeBundle.realToolSourceMap.get(nativeCall.name);
            if (sourceKey && expandableSourceKeys.has(sourceKey)) {
                expandedSourceIds = touchNativeExpandedToolSource(expandedSourceIds, sourceKey);
                expandedChanged = true;
            }
            outcomes.push({
                nativeCall,
                result: realResult,
                realResult,
                formattedContent: formatNativeChatToolResult(realResult),
            });
        }

        if (expandedChanged) {
            expandedSourceIds = normalizeNativeExpandedToolSourceIds(expandedSourceIds, enabledTools);
            persistNativeExpandedToolSourceIds(session.id, expandedSourceIds);
            nativeBundle = buildNativeChatTools(enabledTools, expandedSourceIds, nativeToolBuildOptions);
        }

        const notices = outcomes.map(item => (
            item.result.userNotice || (item.result.success ? `✓ ${item.result.name} 执行成功` : `✗ ${item.result.name}: ${item.result.error}`)
        )).filter(Boolean).join("；");
        throwIfAborted(options?.signal);
        if (notices) callbacks?.onToolNotice?.(notices);

        throwIfAborted(options?.signal);
        requestMessages.push({
            role: "assistant",
            content: assistantForToolContext,
            reasoning: result.reasoning,
            openRouterReasoningDetails: result.openRouterReasoningDetails,
            toolCalls: result.toolCalls,
        });
        const toolExecutionId = createToolExecutionId();
        for (const outcome of outcomes) {
            throwIfAborted(options?.signal);
            const nativeCall = outcome.nativeCall;
            callbacks?.onNativeToolResult?.({
                toolCallId: nativeCall.id,
                name: nativeCall.name,
                content: outcome.formattedContent,
                toolExecutionId,
            });
            requestMessages.push({
                role: "tool",
                name: nativeCall.name,
                toolCallId: nativeCall.id,
                content: outcome.formattedContent,
            });
        }

        const resultsForHistory = realResults.filter(r => r.persistToHistory !== false);
        const toolResultContent = resultsForHistory.length > 0 ? formatToolResults(resultsForHistory) : "";
        throwIfAborted(options?.signal);
        if (realResults.length > 0) {
            callbacks?.onToolExecution?.(realResults, toolResultContent || undefined, { toolExecutionId });
        }

        for (const r of realResults) {
            for (const att of r.mediaAttachments || []) {
                throwIfAborted(options?.signal);
                if (config.enableImageRecognition && att.type === "image" && att.url) {
                    const ref = att.url;
                    try {
                        const dataUrl = await resolveCompressedImageDataUrl(ref);
                        if (dataUrl) {
                            if (dataUrl.startsWith("data:image/")) {
                                requestMessages.push({
                                    role: "user",
                                    content: [
                                        { type: "text", text: "系统记录：这是你刚才生成的图片。" },
                                        { type: "image_url", image_url: { url: dataUrl, detail: "low" } },
                                    ],
                                });
                            }
                        }
                    } catch { /* skip if resolution fails */ }
                }
            }
        }

        if (outcomes.filter(item => item.result.continueConversation !== false).length === 0) {
            break;
        }
    }

    return { parts };
}

type ReplyBailoutRef = {
    current: import("./push-bailout-client").ReplyBailoutHandle | null;
    recover?: boolean;
    progressed?: boolean;
    closed: boolean;
    superseded: boolean;
    shortcutHandles: ShortcutContinuationHandle[];
    shortcutCompleted: boolean;
    shortcutCancelled: boolean;
};

async function registerShortcutContinuation(
    bailoutRef: ReplyBailoutRef,
    input: {
        command: { id: string; actionName: string; resultMode: "none" | "text" | "image" };
        style: ShortcutContinuationStyle;
        resultMarker: string;
        imageMarker?: string;
        request: ReturnType<typeof buildProviderRequest>;
        session: ChatSession;
        character: Character;
        userName?: string;
        regexes: RegexConfig[];
        appId?: string;
    operation?: string;
        appTags?: string[];
    },
): Promise<boolean> {
    const handle = await armShortcutContinuation({
        commandId: input.command.id,
        actionName: input.command.actionName,
        resultMode: input.command.resultMode,
        resultMarker: input.resultMarker,
        imageMarker: input.imageMarker,
        style: input.style,
        request: input.request,
        sessionId: input.session.id,
        characterName: input.character.name,
        userName: input.userName,
        regexes: input.regexes,
        appId: input.appId,
        appTags: input.appTags,
    });
    if (!handle) return false;

    bailoutRef.superseded = true;
    bailoutRef.current?.settle();
    bailoutRef.current = null;
    bailoutRef.shortcutHandles.push(handle);
    return true;
}

export async function generateChatCompletion(
    session: ChatSession,
    history: ChatMessage[],
    options?: ChatPromptBuildOptions & { signal?: AbortSignal },
    callbacks?: ChatCompletionCallbacks,
): Promise<ChatCompletionResult> {
    // 发送兜底（离线推送）：生成期间在服务端挂一张带心跳租约的保险单，
    // 本地完成即撤销；App 被杀则心跳停跳，服务端接管生成并推送。
    const bailoutRef: ReplyBailoutRef = {
        current: null,
        closed: false,
        superseded: false,
        shortcutHandles: [],
        shortcutCompleted: false,
        shortcutCancelled: false,
    };
    try {
        // Hold scheduled preview until the request still owns this delivery.
        const deliveryCallbacks = options?.lettersRequestId && callbacks
            ? { ...callbacks, onStreamDelta: undefined }
            : callbacks;
        const result = await generateChatCompletionCore(session, history, options, deliveryCallbacks, bailoutRef);
        if ((options?.appId || "chat") === "chat" && !options?.callFormatInstruction && !session.isGroup) {
            const text = result.parts.map(part => part.text).join("\n");
            if (text.trim()) afterChatCommit(options?.retry, () => recordMediaDecision("chat", session.contactId, /\[(?:照片|图片)[:：]/.test(text), text));
        }
        return result;
    } catch (err) {
        if (options?.signal?.aborted) bailoutRef.shortcutCancelled = true;
        else if (err instanceof UnresolvedChatDraftError) {
            // The provider already answered: do not pay for a fallback/reroll
            // or classify the quarantined draft as a delivered assistant turn.
            bailoutRef.shortcutCancelled = true;
            if (options?.lettersRequestId) currentLetters()?.replyBlocked?.({ sessionId: session.id, requestId: options.lettersRequestId });
        }
        else if (!bailoutRef.progressed && !bailoutRef.superseded && err instanceof Error) {
            bailoutRef.recover = /failed to fetch|load failed|network|fetch failed|断网|网络连接中断/i.test(err.message);
        }
        throw err;
    } finally {
        bailoutRef.closed = true;
        if (bailoutRef.recover) bailoutRef.current?.release();
        else bailoutRef.current?.settle();
        for (const handle of bailoutRef.shortcutHandles) {
            if (bailoutRef.shortcutCompleted || bailoutRef.shortcutCancelled) handle.settle();
            else handle.release();
        }
    }
}

async function generateChatCompletionCore(
    session: ChatSession,
    history: ChatMessage[],
    options: (ChatPromptBuildOptions & { signal?: AbortSignal }) | undefined,
    callbacks: ChatCompletionCallbacks | undefined,
    bailoutRef: ReplyBailoutRef,
): Promise<ChatCompletionResult> {
    const built = await buildChatPromptMessages(session, history, options);
    const { character, config, preset, regexes, userIdentity, toolsEnabled } = built;
    // The next provider handoff is synchronous until beforeRequest verifies ownership.
    const llmMessages = built.refreshLettersPrompt?.() ?? built.llmMessages;
    const requestAppTags = mergeAppTags(options?.appTags, options?.promptProfile?.appTags, options?.appId ?? "chat");
    const recoverLocalDraft = canRecoverLocalDraft(session, options, requestAppTags);

    // 追问有自己的排期时兜底（followup:key），这里只为普通回复生成挂单。
    // 不 await：挂单失败或慢都不拖累本地生成；生成先结束则通过 closed 标记补撤销。
    // Time Letters has its own retry queue. The ordinary cloud fallback does
    // not run the scheduler's request validation or record its planned time.
    if (!options?.retry && !options?.lettersRequestId && !session.isGroup && (options?.appId ?? "chat") === "chat" && !(requestAppTags ?? []).includes("followup")) {
        // 云端兜底可能在另一台机器上生成并经真实微信发送。把本轮最后一条
        // 用户输入/系统指令作为因果锚点带过去，避免回复拉回本地后因手机与
        // 云服务器存在亚秒级时钟偏差，被按 createdAt 重排到触发消息前面。
        const replyAfterMessage = [...history].reverse().find(message =>
            message.sessionId === session.id
            && (message.role === "user" || message.mediaType === "system_instruction")
            && Boolean(message.id)
            && Boolean(message.createdAt),
        );
        // 消息数组必须同步定格：下面的工具循环会往 llmMessages 里 splice 中间轮次，
        // 等动态 import 的微任务跑到时数组早就不是这一轮的原样了。组装请求本身
        // 留在微任务里，别把这条热路径上的回复往后拖。
        // 顺带注入快捷动作目录——服务端接管生成时执行不了本地工具循环，但
        // 标记式【快捷动作：名称】push-generate 是认的，不注入角色就只会说"我没有工具"。
        //
        // 这里刻意不挂「结果续跑」快照：普通回复兜底是每条消息都要挂一次的，
        // 续跑快照会把上传体积翻倍（两份完整提示词），提示词大时会撞上服务端
        // 900KB 上限（app/api/push/jobs/route.ts），一撞就是整条兜底挂不上、
        // 静默丢掉离线回复——为了第二轮续跑赔掉第一轮，不划算。冷场重连与定时
        // 唤醒是低频任务，那两条照常挂续跑。
        const bailoutMessages = [...llmMessages];
        void import("./push-bailout-client").then(async mod => {
            const handle = await mod.armReplyBailout({
                sessionId: session.id,
                characterName: character.name,
                userName: userIdentity?.name,
                regexes,
                request: buildProviderRequest(config, preset, toLlmRequestMessages(bailoutMessages)),
                replyThinkingTag: preset?.online_thinking_enabled ? preset.online_thinking_tag?.trim() || "thinking" : undefined,
                replyAfter: replyAfterMessage
                    ? { localMessageId: replyAfterMessage.id, createdAt: replyAfterMessage.createdAt }
                    : undefined,
                signal: options?.signal,
            });
            if (!handle) return;
            if (bailoutRef.recover) handle.release();
            else if (bailoutRef.closed || bailoutRef.superseded) handle.settle();
            else bailoutRef.current = handle;
        }).catch(() => undefined);
    }

    if (toolsEnabled && nativeToolProtocolForConfig(config) && getEnabledTools(options?.appId ?? "chat").length > 0) {
        return generateNativeChatCompletion({
            session,
            llmMessages,
            character,
            config,
            preset,
            regexes,
            userIdentity,
            options,
            callbacks,
            bailoutRef,
        });
    }

    // ── Tool calling loop with real-time callbacks ──
    const parts: ChatCompletionPart[] = [];
    const meta = { characterName: character.name, userName: userIdentity?.name };
    const actionContext = { characterId: session.contactId, sessionId: session.id, sourceEngine: "chat" as const, signal: options?.signal };

    const maxToolRounds = getMaxToolRounds();
    const onlineThinking = {
        enabled: preset?.online_thinking_enabled === true,
        tag: preset?.online_thinking_tag?.trim() || "thinking",
    };
    for (let round = 0; round < maxToolRounds; round++) {
        let filteredOutput: string;
        let recoveredDraft: string | undefined;
        try {
            if (isSessionStreamingEnabled(session, true)) {
                // 流式分支：与 sendLLMRequest 走同一套请求构造/日志/正则，仅把「整段等待」换成
                // SSE 增量，并通过 onStreamDelta 把原文增量实时交给 UI 层做预览显示。
                let streamReasoning = "";
                const streamResult = await sendLLMStreamRequest(config, preset, llmMessages, regexes, meta, {
                    appId: options?.appId ?? "chat",
                    appTags: requestAppTags,
                    recoverLocalDraft,
                    followUpCount: options?.followUpCount,
                    debugSessionId: session.id,
                    lettersRequestId: options?.lettersRequestId,
                    deferPhoneControl: !!options?.retry,
                    signal: options?.signal,
                }, {
                    onDelta: inspectionStreamFilter(text => {
                        if (text.trim()) bailoutRef.progressed = true;
                        return callbacks?.onStreamDelta?.(text);
                    }),
                    // 流式下 onReasoningDelta 是单段增量：累积后再喂 onReasoning（保持整段请求语义）
                    // 线上聊天保留接口返回的思考，解析到预设标签时以标签为准。
                    onReasoningDelta: onlineThinking.enabled && !recoverLocalDraft ? undefined : (text) => { streamReasoning += text; callbacks?.onReasoning?.(streamReasoning); },
                    onPreviewReset: callbacks?.onStreamPreviewReset,
                });
                filteredOutput = streamResult.content;
                recoveredDraft = streamResult.recoveredDraft;
            } else {
                filteredOutput = await sendLLMRequest(config, preset, llmMessages, regexes, meta, {
                    appId: options?.appId ?? "chat",
                    appTags: requestAppTags,
                    recoverLocalDraft,
                    followUpCount: options?.followUpCount,
                    debugSessionId: session.id,
                    lettersRequestId: options?.lettersRequestId,
                    deferPhoneControl: !!options?.retry,
                    signal: options?.signal,
                    // 线上聊天保留接口返回的思考，解析到预设标签时以标签为准。
                    onReasoning: onlineThinking.enabled && !recoverLocalDraft ? undefined : callbacks?.onReasoning,
                    onRecoveredDraft: (draft) => { recoveredDraft = draft; },
                });
            }
        } catch (err) {
            if (err instanceof TimeLettersReplyRejectedError || err instanceof UnresolvedChatDraftError) throw err;
            const errMsg = `⚠️ 回复生成失败: ${err instanceof Error ? err.message : String(err)}`;
            if (parts.length > 0) {
                throwIfAborted(options?.signal);
                callbacks?.onToolNotice?.(errMsg);
                parts.push({ text: "", toolNotice: errMsg });
                break;
            }
            throw err;
        }
        throwIfAborted(options?.signal);

        // 线上思维链标签解析：开启时每轮从正文提取 <tag> 思维链（覆盖原生），并剥离标签后再做后续解析
        if (onlineThinking.enabled) {
            const envelope = readOnlineThinkingEnvelope(filteredOutput, onlineThinking.tag);
            if (envelope.thinking) callbacks?.onReasoning?.(envelope.thinking);
            filteredOutput = envelope.text;
        }
        // 剔除预设配置的文本片段（<思考结束> 等残留标签），不进入消息/提示词
        filteredOutput = stripPresetTexts(filteredOutput, preset);
        filteredOutput = requireDeliverableLettersReply(session.id, options?.lettersRequestId, filteredOutput, character.id);
        if (options?.retry) {
            const pending = filteredOutput;
            afterChatCommit(options.retry, () => {
                const cleaned = applyPhoneControl(character.id, pending);
                extractInspectionIntent(character.id, session.id, extractFollowUpIntent(session.id, cleaned));
            });
            filteredOutput = replaceChatProtocol(pending, /<(?:phone-access|phone-reconcile|icity-access|phone_check|followup)\b[^>]*>/gi, () => "");
        } else {
            filteredOutput = extractFollowUpIntent(session.id, filteredOutput);
            filteredOutput = extractInspectionIntent(character.id, session.id, filteredOutput);
        }

        // Parse actions (朋友圈 etc) — strip from display text but keep tool tags
        const { cleanText: afterActionStrip, actions } = parseActionTags(filteredOutput);
        if (actions.length > 0) {
            throwIfAborted(options?.signal);
            afterChatCommit(options?.retry, () => {
                void dispatchActions(actions, actionContext).catch(err => console.warn("[ChatEngine] Action dispatch failed:", err));
            });
        }

        // Check for [获取指令:xxx] and [执行动作:xxx({...})]
        const toolFetches = toolsEnabled ? parseToolFetches(afterActionStrip) : [];
        const { toolCalls } = toolsEnabled ? parseToolCalls(afterActionStrip) : { toolCalls: [] };
        const assistantForToolContext = stripStateAndInnerForPrompt(filteredOutput);

        // No tool activity — final round
        if (toolFetches.length === 0 && toolCalls.length === 0) {
            throwIfAborted(options?.signal);
            await callbacks?.onTextPart?.(afterActionStrip, undefined, recoveredDraft ? { recoveredDraft } : undefined);
            parts.push({ text: afterActionStrip });
            if (bailoutRef.shortcutHandles.length > 0) bailoutRef.shortcutCompleted = true;
            break;
        }

        // Store ordinary prose as normal assistant messages. The directive itself is a
        // separate hidden tool_call record in the same response batch.
        throwIfAborted(options?.signal);
        const responseBatchId = createResponseBatchId();
        const toolDirectiveText = extractTextToolDirectiveText(afterActionStrip);
        bailoutRef.progressed = true;
        await callbacks?.onTextPart?.(afterActionStrip, undefined, {
            responseBatchId,
            rawResponseText: afterActionStrip,
            recoveredDraft,
        });
        if (toolDirectiveText) {
            callbacks?.onToolAssistantTurn?.(toolDirectiveText, { responseBatchId });
        }
        parts.push({ text: filteredOutput });

        // Helper: find insert index for injecting after history
        const findInsertIdx = () => {
            for (let i = llmMessages.length - 1; i >= 0; i--) {
                if (llmMessages[i]._debugMeta?._fromHistory) return i + 1;
            }
            return llmMessages.length;
        };

        // Handle [获取指令:xxx] — local parameter schema lookup
        if (toolFetches.length > 0) {
            for (const fetch of toolFetches) {
                throwIfAborted(options?.signal);
                const actorName = fetch.actor || character.name;
                const toolNotice = `${actorName}正在获取「${fetch.name}」指令...`;
                callbacks?.onToolNotice?.(toolNotice);

                const tool = findEnabledToolForSchema(fetch.name, options?.appId ?? "chat", {
                    characterName: character.name,
                    userName: userIdentity?.name ?? "用户",
                });
                const schemaContent = tool
                    ? formatToolSchema(tool, {
                        characterName: character.name,
                        userName: userIdentity?.name ?? "用户",
                    })
                    : `以下是你获取指令的返回结果：\n动作类别「${fetch.name}」未找到，请检查名称。`;

                // Persist to history + inject into messages
                throwIfAborted(options?.signal);
                callbacks?.onToolResult?.(schemaContent);
                const idx = findInsertIdx();
                llmMessages.splice(idx, 0,
                    { role: "assistant", content: assistantForToolContext, _debugMeta: { _fromHistory: true } },
                    { role: "user", content: schemaContent, _debugMeta: { _fromHistory: true } },
                );
            }
            continue; // Next round — LLM will now call the tool with params
        }

        // Handle [执行动作:xxx({...})] — execute calls
        if (toolCalls.length > 0) {
            const actorName = toolCalls[0]?.actor || character.name;
            const toolNotice = `${actorName}正在${toolCalls.map(t => t.name).join("、")}...`;
            callbacks?.onToolNotice?.(toolNotice);

            let results: Awaited<ReturnType<typeof executeToolCalls>>;
            try {
                const onlyToolCall = toolCalls.length === 1 ? toolCalls[0] : undefined;
                results = await executeToolCalls(toolCalls, {
                    appId: options?.appId ?? "chat",
                    sessionId: session.id,
                    characterId: session.contactId,
                    sourceEngine: "chat",
                    signal: options?.signal,
                    onShortcutCommandCreated: onlyToolCall ? async command => {
                        const resultMarker = `__FLOAT_SHORTCUT_RESULT_${command.id}__`;
                        const wantsImage = command.resultMode === "image";
                        const imageMarker = wantsImage && config.enableImageRecognition
                            ? `__FLOAT_SHORTCUT_IMAGE_${command.id}__`
                            : undefined;
                        const snapshotMessages = [...llmMessages];
                        const insertions: LLMMessage[] = [
                            { role: "assistant", content: assistantForToolContext, _debugMeta: { _fromHistory: true } },
                            { role: "user", content: resultMarker, _debugMeta: { _fromHistory: true } },
                            ...(imageMarker
                                ? [{ role: "user" as const, content: imageMarker, _debugMeta: { _fromHistory: true } }]
                                : wantsImage ? [{ role: "user" as const, content: SHORTCUT_VISION_OFF_NOTE, _debugMeta: { _fromHistory: true } }] : []),
                        ];
                        snapshotMessages.splice(findInsertIdx(), 0, ...insertions);
                        return registerShortcutContinuation(bailoutRef, {
                            command,
                            style: "text",
                            resultMarker,
                            imageMarker,
                            request: buildProviderRequest(config, preset, toLlmRequestMessages(snapshotMessages)),
                            session,
                            character,
                            userName: userIdentity?.name,
                            regexes,
                            appId: options?.appId,
                            appTags: requestAppTags,
                        });
                    } : undefined,
                });
                throwIfAborted(options?.signal);
                const resultNotices = results.map(r => r.userNotice || (r.success ? `✓ ${r.name} 执行成功` : `✗ ${r.name}: ${r.error}`)).join("；");
                callbacks?.onToolNotice?.(resultNotices);
            } catch (err) {
                throwIfAborted(options?.signal);
                const errMsg = `⚠️ 动作执行失败: ${err instanceof Error ? err.message : String(err)}`;
                callbacks?.onToolNotice?.(errMsg);
                parts.push({ text: "", toolNotice: errMsg });
                break;
            }

            const resultsForHistory = results.filter(r => r.persistToHistory !== false);
            const resultsForContinuation = results.filter(r => r.continueConversation !== false);
            const toolResultContent = resultsForHistory.length > 0 ? formatToolResults(resultsForHistory) : "";
            throwIfAborted(options?.signal);
            const toolExecutionId = createToolExecutionId();
            callbacks?.onToolExecution?.(results, toolResultContent || undefined, { toolExecutionId });

            if (toolResultContent && resultsForContinuation.length > 0) {
                throwIfAborted(options?.signal);
                callbacks?.onToolResult?.(toolResultContent, { toolExecutionId });
                const idx = findInsertIdx();
                const insertions: LLMMessage[] = [
                    { role: "assistant", content: assistantForToolContext, _debugMeta: { _fromHistory: true } },
                    { role: "user", content: toolResultContent, _debugMeta: { _fromHistory: true } },
                ];
                if (config.enableImageRecognition) {
                    for (const r of results) {
                        for (const att of r.mediaAttachments || []) {
                            throwIfAborted(options?.signal);
                            if (att.type !== "image" || !att.url) continue;
                            try {
                                const dataUrl = await resolveCompressedImageDataUrl(att.url);
                                if (!dataUrl) continue;
                                if (dataUrl.startsWith("data:image/")) {
                                    insertions.push({
                                        role: "user",
                                        content: [
                                            { type: "text", text: "系统记录：这是你刚才生成的图片。" },
                                            { type: "image_url", image_url: { url: dataUrl, detail: "low" } },
                                        ],
                                    });
                                }
                            } catch { /* skip */ }
                        }
                    }
                }
                llmMessages.splice(idx, 0, ...insertions);
            }

            if (resultsForContinuation.length === 0) {
                break;
            }

            // Last round — one final call
            if (round === maxToolRounds - 1) {
                try {
                    let finalOutput: string;
                    let finalRecoveredDraft: string | undefined;
                    if (isSessionStreamingEnabled(session, true)) {
                        let streamReasoning = "";
                        const streamFinal = await sendLLMStreamRequest(config, preset, llmMessages, regexes, meta, {
                            appId: options?.appId ?? "chat",
                            appTags: requestAppTags,
                            recoverLocalDraft,
                            followUpCount: options?.followUpCount,
                            debugSessionId: session.id,
                            lettersRequestId: options?.lettersRequestId,
                            signal: options?.signal,
                        }, {
                            onDelta: inspectionStreamFilter(text => {
                        if (text.trim()) bailoutRef.progressed = true;
                        return callbacks?.onStreamDelta?.(text);
                    }),
                            // 流式下 onReasoningDelta 是单段增量：累积后再喂 onReasoning（保持整段请求语义）。
                            // 线上聊天保留接口返回的思考，解析到预设标签时以标签为准。
                            onReasoningDelta: onlineThinking.enabled && !recoverLocalDraft ? undefined : (text) => { streamReasoning += text; callbacks?.onReasoning?.(streamReasoning); },
                            onPreviewReset: callbacks?.onStreamPreviewReset,
                        });
                        finalOutput = streamFinal.content;
                        finalRecoveredDraft = streamFinal.recoveredDraft;
                    } else {
                        finalOutput = await sendLLMRequest(config, preset, llmMessages, regexes, meta, {
                            appId: options?.appId ?? "chat",
                            appTags: requestAppTags,
                            recoverLocalDraft,
                            followUpCount: options?.followUpCount,
                            debugSessionId: session.id,
                            lettersRequestId: options?.lettersRequestId,
                            signal: options?.signal,
                            onReasoning: onlineThinking.enabled && !recoverLocalDraft ? undefined : callbacks?.onReasoning,
                            onRecoveredDraft: (draft) => { finalRecoveredDraft = draft; },
                        });
                    }
                    throwIfAborted(options?.signal);
                    // 线上思维链标签解析：开启时从正文提取 <tag> 思维链并剥离标签
                    if (onlineThinking.enabled) {
                        const envelope = readOnlineThinkingEnvelope(finalOutput, onlineThinking.tag);
                        if (envelope.thinking) callbacks?.onReasoning?.(envelope.thinking);
                        finalOutput = envelope.text;
                    }
                    // 剔除预设配置的文本片段（<思考结束> 等残留标签）
                    finalOutput = requireDeliverableLettersReply(session.id, options?.lettersRequestId, stripPresetTexts(finalOutput, preset), character.id);
                    finalOutput = extractInspectionIntent(character.id,session.id,finalOutput);
                    await callbacks?.onTextPart?.(finalOutput, undefined, finalRecoveredDraft ? { recoveredDraft: finalRecoveredDraft } : undefined);
                    parts.push({ text: finalOutput });
                    if (bailoutRef.shortcutHandles.length > 0) bailoutRef.shortcutCompleted = true;
                } catch (err) {
                    if (err instanceof TimeLettersReplyRejectedError || err instanceof UnresolvedChatDraftError) throw err;
                    throwIfAborted(options?.signal);
                    const errMsg = `⚠️ 回复生成失败: ${err instanceof Error ? err.message : String(err)}`;
                    callbacks?.onToolNotice?.(errMsg);
                    parts.push({ text: "", toolNotice: errMsg });
                }
            }
        }
    }

    // Memory counts are acknowledged after committed new messages, not model attempts.
    return { parts };
}

export async function previewPromptRequestSnapshot(
    session: ChatSession,
    history: ChatMessage[],
    options?: ChatPromptBuildOptions & { followUpAuto?: boolean },
): Promise<DebugPromptSnapshot> {
    if (options?.followUpAuto) {
        const sched = loadFollowUpSchedule(session.id);
        options = {
            ...options,
            followUpCount: (sched?.count ?? 0) + 1,
            followUpDelay: sched?.delaySec ?? 60,
        };
    }

    let effectiveHistory = history;
    if (options?.followUpCount && options.followUpCount > 0) {
        const lastUserMsg = [...history].reverse().find(m => m.role === "user");
        const lastUserTime = lastUserMsg ? new Date(lastUserMsg.createdAt).getTime() : Date.now();
        const annotated: ChatMessage[] = [];
        let currentRound = 0;
        for (const msg of history) {
            if (msg.role === "assistant" && msg.followUpIndex && msg.followUpIndex > currentRound) {
                currentRound = msg.followUpIndex;
                const markerTime = new Date(msg.createdAt).getTime();
                const silenceSec = Math.round((markerTime - lastUserTime) / 1000);
                annotated.push({
                    id: `_marker_${currentRound}_${Date.now()}`,
                    sessionId: session.id,
                    role: "user",
                    content: `[对方没有回复你的消息，距上次回复已过约${silenceSec}秒]`,
                    status: "sent",
                    createdAt: msg.createdAt,
                });
            }
            annotated.push(msg);
        }
        const nowMs = Date.now();
        const finalSilenceSec = Math.round((nowMs - lastUserTime) / 1000);
        annotated.push({
            id: `_silence_${nowMs}`,
            sessionId: session.id,
            role: "system",
            content: `[对方没有回复你的消息，距上次回复已过约${finalSilenceSec}秒]`,
            status: "sent",
            createdAt: new Date().toISOString(),
        });
        effectiveHistory = annotated;
    }

    const { llmMessages, character, config, preset, userIdentity, toolsEnabled } = await buildChatPromptMessages(session, effectiveHistory, options);
    const requestMessages = toLlmRequestMessages(llmMessages);
    const enabledTools = toolsEnabled ? getEnabledTools(options?.appId ?? "chat") : [];
    const meta = { characterName: character.name, userName: userIdentity?.name };

    if (nativeToolProtocolForConfig(config) && enabledTools.length > 0) {
        const persistedSession = loadChatSessions().find(item => item.id === session.id);
        const expandedSourceIds = normalizeNativeExpandedToolSourceIds(
            persistedSession?.nativeExpandedToolSourceIds || session.nativeExpandedToolSourceIds,
            enabledTools,
        );
        const nativeBundle = buildNativeChatTools(enabledTools, expandedSourceIds, {
            characterName: character.name,
            userName: userIdentity?.name ?? "用户",
        });
        const request = buildProviderRequest(config, preset, requestMessages, { tools: nativeBundle.definitions });
        return publishDebugPromptSnapshot({
            request,
            config,
            preset,
            meta,
            options: {
                appId: options?.appId ?? "chat",
                appTags: options?.appTags,
                debugSessionId: session.id,
            },
            requestKind: "native-tools",
            tools: nativeBundle.definitions,
        });
    }

    const request = buildProviderRequest(config, preset, requestMessages);
    return publishDebugPromptSnapshot({
        request,
        config,
        preset,
        meta,
        options: {
            appId: options?.appId ?? "chat",
            appTags: options?.appTags,
            debugSessionId: session.id,
        },
        requestKind: "completion",
    });
}




