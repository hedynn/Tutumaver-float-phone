import {dialogueUnits,type RawDialogueRow,type RawMemoryProjection} from './raw-memory-dialogue';
import { chatMemoryRawVersion, memoryRawVersion, memoryEventVersion, timelineEntryKey, isAutomaticMemoryEvent } from "./memory-classification";
import { loadNetflixProjectionEntries, netflixPausedContext } from './netflix-storage';
import { chatGiftSourceLabel } from "./chat-gift-label";
import { contactIntroductionEntries } from "./contact-introduction";
import {loadCity,cityEntries} from './icity-store';
import { forwardedChatPrompt } from "./chat-forward";
import {worldlineTimeLabel} from "./worldline-event-time";
import { canHearCallMessage } from "./call-participation";
// lib/short-term-assembler.ts
// Reads native app data (chat messages, moments posts/comments) and provides
// a unified timeline. Replaces the old ShortTermEvent IndexedDB approach.
// Used by: memory-bank-page (UI display), memory-summarizer (summarization input).

import { isReadingDiscussMessage, isSystemInstructionMessage, loadChatSessions, loadChatMessages, type ChatMessage } from "./chat-storage";
import { buildGroupAdminBracketText } from "./group-admin";
import { loadMomentPosts, loadMomentComments } from "./moments-storage";
import { loadCharacters } from "./character-storage";
import { isSharedWorldlineEvent, worldlineEventsForCharacter, activeWorldline, worldlineEnabledForApp } from "./worldline-storage";
import { loadPhoneState } from "./phone-storage";
import { resolveUserIdentity } from "./settings-storage";
import { loadMemoryConfig } from "./memory-storage";
import type { MemoryConfig } from "./memory-types";
import { estimateTokens } from "./token-counter";
import { loadStoryProjectionEntries } from "./story-storage";
import { buildTwoLevelMomentThreads } from "./moments-comment-threading";
import { loadGameProjectionEntries } from "./game-storage";
import { loadDiaryEntries } from "./diary-entry-storage";
import type { DiaryEntry, DiaryEntryBlock } from "./diary-entry-types";

import { loadXiaohongshuProjectionEntries } from "./xiaohongshu-memory";
import { loadYtbProjectionEntries } from "./ytb-memory";
import { loadWeverseProjectionEntries } from "./weverse-memory";
import { getTwitterPrivateAccountContext, loadTwitterProjectionEntries } from "./twitter-storage";
import { formatXiaohongshuShareForPrompt } from "./chat-share";
import { loadInterviewMagazineProjectionEntries } from "./interview-magazine-memory";
import { stripStateAndInnerForPrompt } from "./prompt-sanitizer";
import { renderUserNameMacro } from "./user-macro";
import { loadChatOfflineProjectionEntries } from "./chat-offline-storage";
import { loadCheckPhoneProjectionEntries } from "./checkphone-storage";
import { formatShoppingPaymentRequestHistory } from "./shopping-payment-request";
import { loadCustomAppTimelineEntries } from "./custom-app-storage";
import { loadLysn } from "./lysn-storage";
import { loadQuestionBoxProjectionEntries } from "./question-box-memory";
import * as smsStorage from "./sms-storage";
import {
    canCharacterSeeMomentPost,
    getVisibleMomentCommentsForCharacter,
    getVisibleMomentLikesForCharacter,
} from "./character-world-storage";
import {
    formatPromptEventLabel,
    formatPromptTimestamp,
    formatStoredPromptEventContent,
    resolvePromptTimeAware,
    type PromptTimestampOptions,
} from "./prompt-time";

function formatPhotoDirectiveForPrompt(msg: ChatMessage): string {
    const description = msg.mediaData?.label?.trim() || "图片";
    const mode = msg.mediaData?.useReferenceImage === true ? "使用参考图" : "不使用参考图";
    return `[照片:${mode}:${description}]`;
}

function formatMoneyDirectiveAmount(msg: ChatMessage): string {
    const currency = msg.mediaData?.currency;
    return `${currency && currency !== "CNY" ? `${currency} ` : ""}${msg.mediaData?.amount ?? 0}`;
}

function giftWasDeliveredWhenSent(msg: ChatMessage): boolean {
    const deliveredAt = msg.mediaData?.giftDeliveredAt;
    return Boolean(deliveredAt && Date.parse(deliveredAt) <= Date.parse(msg.createdAt));
}

/** Bound one oversized native record without changing or deleting the stored original. */
export function fitContextText(text: string, budget: number): string {
    if (budget <= 0 || estimateTokens(text) <= budget) return text;
    const notice = "\n[本条过长，仅展示首尾；中间内容未进入本轮上下文，完整原文仍在来源记录中]\n";
    let low = 0, high = text.length;
    while (low < high) {
        const size = Math.ceil((low + high) / 2);
        const candidate = text.slice(0, Math.ceil(size / 2)) + notice + text.slice(text.length - Math.floor(size / 2));
        if (estimateTokens(candidate) <= budget) low = size; else high = size - 1;
    }
    return low ? text.slice(0, Math.ceil(low / 2)) + notice + text.slice(text.length - Math.floor(low / 2)) : "[内容超出本轮预算]";
}

// Coordinates in the exact rendered event. Ephemeral, only requested by Moments;
// no item contents are copied into provenance or saved in the memory store.
type MomentBodySpan = {start:number; end:number; commentId?:string};

export type NativeTimelineEntry = {
    /** Only requested by the memory view. The prompt and source keys use content. */
    displaySummary?: string;
    transient?: boolean;
    memoryEventGroup?: string;
    memoryCountGroup?: string;
    dialogue?: RawDialogueRow;
    dialogueRows?: RawDialogueRow[];
    id: string;
    sourceApp: "netflix" | "chat" | "sms" | "moments" | "story" | "vn" | "map" | "game" | "diary" | "xiaohongshu" | "weverse" | "ytb" | "twitter" | "interview_magazine" | "cocreate" | "checkphone" | "custom_app" | "worldline" | "phone";
    sourceDetail?: "netflix" | "direct" | "sms" | "group" | "system" | "story" | "chat_offline" | "game" | "diary_entry" | "notewall" | "xiaohongshu" | "weverse" | "ytb" | "twitter" | "interview_issue" | "interview_shared_issue" | "cocreate_project" | "checkphone" | "custom_app_event" | "worldline_event" | "worldline_shared_event" | "phone_call"; // chat sub-type: 1:1 vs group chat vs system note
    authorType?: "user" | "character" | "npc"; // who authored this entry
    postAuthorType?: "user" | "character"; // for moments: who owns the parent post
    sessionId?: string;
    groupSessionId?: string; // for group chat: which group session
    groupName?: string;      // for group chat: display name of the group
    recordedAt?: string; // Ingestion clock, separate from story occurrence.
    occurredTo?: string; // Optional story end, never inferred from archive time.
    timestamp: string; // ISO date
    content: string;   // formatted content for display / summarization
    momentsMeta?: NativeMomentMeta;
    momentBodySpans?: MomentBodySpan[];
    shared?: boolean;
    sourceKeys?: string[];
    knownByCharacterIds?: string[];
    rawVersion?: string;
    memoryStream?: string;
    memorySide?: string;
    memoryUnits?: number;
    customAppId?: string;
    customAppName?: string;
    customAppLabel?: string;
};

export type NativeMomentComment = {
    id: string;
    author: string;
    content: string;
    createdAt: string;
    time: string;
    replyToCommentId?: string;
    replyToAuthorName?: string;
};

export type NativeMomentMeta = {
    author: string;
    content: string;
    location?: string;
    photoUrl?: string;
    photoDescription?: string;
    comments: NativeMomentComment[];
};

/** A single feature's recent data block for prompt injection. */
export type RecentBlock = {
    retentionEntries?: NativeTimelineEntry[];
    tag: string;     // XML tag name, e.g. "recent_chat"
    content: string; // formatted text (empty string = this block wraps the actual history)
};

export type UnifiedRecentItem =
    | {
        kind: "event";
        entryId?: string;
        rawKey?: string;
        rawVersion?: string;
        memoryEventGroup?: string;
        memoryCountGroup?: string;
        memoryStream?: string;
        memorySide?: string;
        memoryUnits?: number;
        daily?: boolean;
        sourceKeys?: string[];
        knownByCharacterIds?: string[];
        timestamp: string;
        sourceApp: NativeTimelineEntry["sourceApp"];
        sourceTag: string;
        text: string;
        momentBodySpans?: MomentBodySpan[];
    }
    | {
        kind: "history";
        timestamp: string;
        historyIndex: number;
    };

function isPromptHiddenChatMessage(
    msg: Pick<ChatMessage, "mediaType" | "mediaData" | "nativeToolResult" | "nativeToolCalls">,
    options?: { includeNativeToolHistory?: boolean },
): boolean {
    // 文本协议的 tool_call / tool_result 是正常上下文。只有原生工具轮的
    // 结构化残留按 includeNativeToolHistory 开关控制。
    return (msg.mediaType === "app_card" && msg.mediaData?.appName === "reverse_phone")
        || (msg.nativeToolCalls?.length && !options?.includeNativeToolHistory)
        || (msg.mediaType === "tool_result" && !!msg.nativeToolResult && !options?.includeNativeToolHistory)
        || msg.mediaType === "tool_notice"
        || msg.mediaType === "memory_write_request";
}

function renderCharacterMacro(text: string, charName?: string | null): string {
    const resolvedName = charName?.trim() || "角色";
    return String(text ?? "").replace(/\{\{\s*char\s*\}\}/gi, resolvedName);
}

function clipTimelineText(value: string, maxLength: number): string {
    const normalized = value.replace(/\s+/g, " ").trim();
    return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}...` : normalized;
}

function formatDiaryBlockForTimeline(block: DiaryEntryBlock): string {
    if (block.type === "paragraph" || block.type === "quote") return block.text;
    if (block.type === "correction") return block.replacement || block.text;
    if (block.type === "image") return block.caption || block.description;
    if (block.type === "todo") return [
        block.title,
        block.items.map(item => `${item.done ? "完成" : "待办"}:${item.text}`).join(" / "),
    ].filter(Boolean).join(" ");
    return "";
}

function formatDiaryEntryForTimeline(entry: DiaryEntry, timeAware: boolean, timestampOptions?: PromptTimestampOptions): string {
    const body = entry.blocks.map(formatDiaryBlockForTimeline).filter(Boolean).join(" ") || entry.body;
    const markers = Array.from(new Set([
        entry.mood,
        entry.weather,
        ...entry.tags,
    ].map(item => item.trim()).filter(Boolean))).slice(0, 4);
    const markerText = markers.length > 0 ? `（${markers.join(" / ")}）` : "";
    const title = entry.title.trim() || "未命名日记";
    const text = clipTimelineText(body || title, 900);
    return `${formatPromptEventLabel("日记", entry.createdAt, timeAware, timestampOptions)} ${entry.characterName}写了一篇日记《${title}》${markerText}：${text}`;
}

/**
 * Load a unified timeline of native app data for a character.
 * Aggregates chat messages and moments interactions into a single sorted list.
 *
 * @param characterId - The character to load data for
 * @param options.afterTimestamp - Only include entries after this ISO timestamp
 */
export function loadNativeTimeline(
    characterId: string,
    options?: {
        afterTimestamp?: string;
        summaryWatermark?: boolean;
        trackMomentBodySpans?: boolean;
        includeDisplaySummaries?: boolean;
        beforeTimestamp?: string;
        userName?: string;
        appId?: import("./settings-types").ContentAppId;
        excludeOfflineSessionId?: string;
        excludeSmsThreadId?: string;
        timeAware?: boolean;
        promptTimestampOptions?: PromptTimestampOptions;
    }
): NativeTimelineEntry[] {
    const entries: NativeTimelineEntry[] = [];
    const chars = loadCharacters();
    const userName = options?.userName ?? resolveUserIdentity(characterId, options?.appId)?.name ?? "用户";
    const charName = chars.find(c => c.id === characterId)?.name ?? "角色";
    const timeAware = resolvePromptTimeAware(options?.timeAware);
    const timestampOptions = options?.promptTimestampOptions;

    // ── Chat messages ──
    const sessions = loadChatSessions();
    // Include direct chat session AND group sessions where this character participates
    const session = sessions.find(s => !s.isGroup && s.contactId === characterId);
    const groupSessions = sessions.filter(s => s.isGroup && s.participantIds?.includes(characterId));

    // Process group sessions
    for (const gs of groupSessions) {
        const messages = loadChatMessages(gs.id).filter(message => canHearCallMessage(message, characterId));
        for (const msg of messages) {
            if (msg.isRetracted) continue;
            if (isPromptHiddenChatMessage(msg)) continue;
            if (options?.afterTimestamp && msg.createdAt <= options.afterTimestamp) continue;

            let sender: string;
            if (msg.role === "user") sender = userName;
            else if (msg.role === "tool") sender = "工具";
            else if (isSystemInstructionMessage(msg)) sender = "系统指令";
            else if (msg.role === "system") continue; // skip system messages in group timeline
            else sender = msg.faceToFaceKind==="action"&&!msg.senderCharacterId?"现场动作":msg.senderName || "未知";

            const msgLabel = formatPromptEventLabel(`${msg.faceToFaceMode?"面对面·":""}群聊「${gs.groupName || "群聊"}」`, msg.createdAt, timeAware, timestampOptions);
            let content = stripStateAndInnerForPrompt(msg.content || "");
            if (msg.mediaData?.callAudienceIds) { const audience = msg.mediaData.callAudienceIds.map(id => chars.find(char => char.id === id)?.name || "参与者").join("、"); content = `【通话台词，仅${audience}听到】${content}`; }

            // Action notifications: group format with names
            if (msg.mediaType === "chat_record" && msg.mediaData?.forwardRecord) content = forwardedChatPrompt(msg.mediaData.forwardRecord);
            else if (msg.mediaType === "accept_red_packet") content = `[${msg.mediaData?.claimer || ""}领取了${msg.mediaData?.owner || ""}的红包]`;
            else if (msg.mediaType === "decline_red_packet") content = `[${msg.mediaData?.claimer || ""}退回了${msg.mediaData?.owner || ""}的红包]`;
            else if (msg.mediaType === "accept_transfer") content = `[${msg.mediaData?.claimer || ""}领取了${msg.mediaData?.owner || ""}的转账]`;
            else if (msg.mediaType === "decline_transfer") content = `[${msg.mediaData?.claimer || ""}退回了${msg.mediaData?.owner || ""}的转账]`;
            else if (msg.mediaType === "accept_payment_request") content = `[${msg.mediaData?.claimer || ""}接受了${msg.mediaData?.owner || ""}的代付]`;
            else if (msg.mediaType === "decline_payment_request") content = `[${msg.mediaData?.claimer || ""}拒绝了${msg.mediaData?.owner || ""}的代付]`;
            else if (msg.mediaType === "poke") content = `[${msg.mediaData?.pokeSender || ""}拍了拍${msg.mediaData?.pokeTarget || ""}]`;
            else if (msg.mediaType === "group_admin_notice" && msg.mediaData?.adminAction) {
                content = buildGroupAdminBracketText(
                    msg.mediaData.adminAction,
                    msg.mediaData.adminActorName || "",
                    msg.mediaData.adminTargetName || "",
                    msg.mediaData.adminMuteMinutes,
                );
            }
            else if (msg.mediaType === "app_card" && msg.mediaData?.appHistoryText) content = msg.mediaData.appHistoryText;
            // Represent rich media as text when content is empty
            else if (!content && msg.mediaType) {
                if (msg.mediaType === "sticker") content = `[表情包:${msg.mediaData?.label || "贴纸"}]`;
                else if (msg.mediaType === "audio") content = `[语音条:${msg.mediaData?.label || "语音消息"}]`;
                else if (msg.mediaType === "image") content = formatPhotoDirectiveForPrompt(msg);
                else if (msg.mediaType === "red_packet") {
                    const cnt = msg.mediaData?.count;
                    content = cnt && cnt > 1
                        ? `[红包:${formatMoneyDirectiveAmount(msg)}:${cnt}:${msg.mediaData?.label || "恭喜发财"}]`
                        : `[红包:${formatMoneyDirectiveAmount(msg)}:${msg.mediaData?.label || "恭喜发财"}]`;
                }
                else if (msg.mediaType === "transfer") {
                    const sn = msg.mediaData?.senderName;
                    const rn = msg.mediaData?.recipientName;
                    content = sn && rn
                        ? `[转账:${formatMoneyDirectiveAmount(msg)}:${msg.mediaData?.label || "转账"}:${sn}:${rn}]`
                        : `[转账:${formatMoneyDirectiveAmount(msg)}:${msg.mediaData?.label || "转账"}]`;
                }
                else if (msg.mediaType === "contact_card") {
                    content = `[名片:${msg.mediaData?.contactCardName || msg.mediaData?.label || "联系人"}]`;
                }
                else if (msg.mediaType === "gift") {
                    const giftName = msg.mediaData?.giftName || msg.mediaData?.label || "礼物";
                    if (msg.mediaData?.takeoutOrderId) {
                        content = `[外卖${giftWasDeliveredWhenSent(msg) ? "已送达" : "正在配送"}:${msg.mediaData.takeoutShop || "店铺"}:${msg.mediaData.takeoutItems || giftName}:${msg.mediaData.takeoutDestination || "用户所在地"}:${msg.mediaData.giftPriceLabel || ""}]`;
                    } else {
                    const shopping = Boolean(msg.mediaData?.shoppingGiftId || msg.mediaData?.shoppingOrderId);
                    const food = msg.mediaData?.label === "外卖卡";
                    content = shopping
                        ? `[${chatGiftSourceLabel(msg.mediaData)}${giftWasDeliveredWhenSent(msg) ? "已送达" : food ? "正在配送" : "尚未送达"}:${giftName}:${msg.mediaData?.recipientName || "对方"}]`
                        : msg.mediaData?.recipientName
                            ? `[${chatGiftSourceLabel(msg.mediaData)}:${giftName}:${msg.mediaData.recipientName}]`
                            : `[${chatGiftSourceLabel(msg.mediaData)}:${giftName}]`;
                    }
                }
                else if (msg.mediaType === "payment_request") content = formatShoppingPaymentRequestHistory({
                    amount: msg.mediaData?.amount,
                    amountLabel: msg.mediaData?.paymentRequestAmountLabel,
                    items: msg.mediaData?.paymentRequestItems,
                    itemsText: msg.mediaData?.paymentRequestItemsText,
                });
                else if (msg.mediaType === "music_share") content = `[音乐分享:${msg.mediaData?.musicTitle || ""}]`;
                else if (msg.mediaType === "xiaohongshu_note_share") content = formatXiaohongshuShareForPrompt({
                    author: msg.mediaData?.xiaohongshuAuthor,
                    title: msg.mediaData?.xiaohongshuTitle,
                    body: msg.mediaData?.xiaohongshuBody,
                    description: msg.mediaData?.xiaohongshuDescription,
                    comments: msg.mediaData?.xiaohongshuComments,
                });
                else if (msg.mediaType === "location") content = `[位置:${msg.mediaData?.label || ""}]`;
            }

            if (msg.role === "assistant" && msg.status === "rejected") content += " [这条消息已发出但被对方拒收]";
            if (!content.trim()) continue;

            entries.push({
                id: msg.id,
                sourceApp: "chat",
                sourceDetail: "group",
                rawVersion: chatMemoryRawVersion(msg), memoryStream: `chat:${gs.id}`, memorySide: msg.role,
                groupSessionId: gs.id,
                groupName: gs.groupName || "群聊",
                timestamp: msg.createdAt,
                content: `${msgLabel} ${sender}: ${content}`,
            });
        }
    }

    if (session) {
        const messages = loadChatMessages(session.id);
        for (const msg of messages) {
            if (msg.isRetracted) continue;
            if (isPromptHiddenChatMessage(msg)) continue;
            if (options?.afterTimestamp && msg.createdAt <= options.afterTimestamp) continue;

            const msgLabel = formatPromptEventLabel(msg.faceToFaceMode?"面对面·私聊":"私聊", msg.createdAt, timeAware, timestampOptions);

            if (msg.role === "system") {
                // UI-only notification — skip from prompt
                if (msg.mediaType === "music_notify") continue;
                if (msg.mediaType === "tool_notice") continue;
                if (msg.mediaType === "memory_write_request") continue;
                if (isSystemInstructionMessage(msg)) {
                    entries.push({
                        id: msg.id,
                        sourceApp: "chat",
                        sourceDetail: "system",
                        timestamp: msg.createdAt,
                        content: `${msgLabel} [系统指令] ${msg.content || ""}`,
                    });
                    continue;
                }
                // Music not found — reformat for prompt
                if (msg.mediaType === "music_not_found") {
                    const mTitle = msg.mediaData?.musicTitle || "未知歌曲";
                    entries.push({
                        id: msg.id,
                        sourceApp: "chat",
                        sourceDetail: "system",
                        timestamp: msg.createdAt,
                        content: `${msgLabel} ${mTitle}未被检索到，播放失败`,
                    });
                    continue;
                }
                entries.push({
                    id: msg.id,
                    sourceApp: "chat",
                    sourceDetail: "system",
                    timestamp: msg.createdAt,
                    content: `${msgLabel} ${msg.content || ""}`,
                });
                continue;
            }

            const sender = msg.role === "user" ? userName : msg.role === "tool" ? "工具" : charName;
            let content = stripStateAndInnerForPrompt(msg.content || "");

            // Action notifications: always override content to bracket format (stored content is natural language for UI)
            if (msg.mediaType === "chat_record" && msg.mediaData?.forwardRecord) content = forwardedChatPrompt(msg.mediaData.forwardRecord);
            else if (msg.mediaType === "accept_red_packet") content = "[领取红包]";
            else if (msg.mediaType === "decline_red_packet") content = "[拒收红包]";
            else if (msg.mediaType === "accept_transfer") content = "[领取转账]";
            else if (msg.mediaType === "decline_transfer") content = "[拒收转账]";
            else if (msg.mediaType === "accept_payment_request") content = "[接受代付]";
            else if (msg.mediaType === "decline_payment_request") content = "[拒绝代付]";
            else if (msg.mediaType === "poke") content = `[我拍了拍${msg.mediaData?.pokeTarget || ""}]`;
            // Represent rich media as text when content is empty
            else if (!content && msg.mediaType) {
                if (msg.mediaType === "sticker") content = `[表情包:${msg.mediaData?.label || "贴纸"}]`;
                else if (msg.mediaType === "audio") content = `[语音条:${msg.mediaData?.label || "语音消息"}]`;
                else if (msg.mediaType === "image") content = formatPhotoDirectiveForPrompt(msg);
                else if (msg.mediaType === "red_packet") content = `[红包:${formatMoneyDirectiveAmount(msg)}:${msg.mediaData?.label || "恭喜发财"}]`;
                else if (msg.mediaType === "transfer") content = `[转账:${formatMoneyDirectiveAmount(msg)}:${msg.mediaData?.label || "转账"}]`;
                else if (msg.mediaType === "contact_card") {
                    content = `[名片:${msg.mediaData?.contactCardName || msg.mediaData?.label || "联系人"}]`;
                }
                else if (msg.mediaType === "gift") {
                    const giftName = msg.mediaData?.giftName || msg.mediaData?.label || "礼物";
                    if (msg.mediaData?.takeoutOrderId) {
                        content = `[外卖${giftWasDeliveredWhenSent(msg) ? "已送达" : "正在配送"}:${msg.mediaData.takeoutShop || "店铺"}:${msg.mediaData.takeoutItems || giftName}:${msg.mediaData.takeoutDestination || "用户所在地"}:${msg.mediaData.giftPriceLabel || ""}]`;
                    } else {
                    const shopping = Boolean(msg.mediaData?.shoppingGiftId || msg.mediaData?.shoppingOrderId);
                    const food = msg.mediaData?.label === "外卖卡";
                    content = shopping
                        ? `[${chatGiftSourceLabel(msg.mediaData)}${giftWasDeliveredWhenSent(msg) ? "已送达" : food ? "正在配送" : "尚未送达"}:${giftName}:${msg.mediaData?.recipientName || "对方"}]`
                        : msg.mediaData?.recipientName
                            ? `[${chatGiftSourceLabel(msg.mediaData)}:${giftName}:${msg.mediaData.recipientName}]`
                            : `[${chatGiftSourceLabel(msg.mediaData)}:${giftName}]`;
                    }
                }
                else if (msg.mediaType === "payment_request") content = formatShoppingPaymentRequestHistory({
                    amount: msg.mediaData?.amount,
                    amountLabel: msg.mediaData?.paymentRequestAmountLabel,
                    items: msg.mediaData?.paymentRequestItems,
                    itemsText: msg.mediaData?.paymentRequestItemsText,
                });
                else if (msg.mediaType === "app_card") {
                    if (msg.mediaData?.appHistoryText) {
                        content = msg.mediaData.appHistoryText;
                    } else {
                    const appName = msg.mediaData?.appName || "APP";
                    const title = msg.mediaData?.appCardTitle || msg.mediaData?.label || "应用卡片";
                    const body = msg.mediaData?.appCardBody || msg.mediaData?.appCardSummary || msg.content;
                    content = body ? `[${appName}卡片:${title}]${body}` : `[${appName}卡片:${title}]`;
                    }
                }
                else if (msg.mediaType === "voice_call" || msg.mediaType === "video_call") content = `[我发起了${msg.mediaType === "voice_call" ? "语音" : "视频"}通话]`;
                else if (msg.mediaType === "location") content = `[位置:${msg.mediaData?.label || ""}]`;
                else if (msg.mediaType === "music_share") content = `[音乐分享:${msg.mediaData?.musicTitle || ""}]`;
                else if (msg.mediaType === "xiaohongshu_note_share") content = formatXiaohongshuShareForPrompt({
                    author: msg.mediaData?.xiaohongshuAuthor,
                    title: msg.mediaData?.xiaohongshuTitle,
                    body: msg.mediaData?.xiaohongshuBody,
                    description: msg.mediaData?.xiaohongshuDescription,
                    comments: msg.mediaData?.xiaohongshuComments,
                });
                else if (msg.mediaType === "media_file") {
                    const ft = msg.mediaData?.fileType;
                    const label = msg.mediaData?.fileName || "文件";
                    if (ft === "image") content = `[工具生成的图片:${label}]`;
                    else if (ft === "audio") content = `[工具生成的音频:${label}]`;
                    else if (ft === "video") content = `[工具生成的视频:${label}]`;
                    else content = `[工具生成的文件:${label}]`;
                }
            }

            if (msg.role === "assistant" && msg.status === "rejected") content += " [这条消息已发出但被对方拒收]";
            if (!content.trim()) continue;

            entries.push({
                id: msg.id,
                sourceApp: "chat",
                sourceDetail: "direct",
                rawVersion: chatMemoryRawVersion(msg), memoryStream: `chat:${session.id}`, memorySide: msg.role,
                timestamp: msg.createdAt,
                content: `${msgLabel} ${sender}: ${content}`,
            });
        }
    }

    // ── SMS projections ──
    // Full SMS messages stay in sms-storage; only a compact, role-knowledge-safe
    // projection joins shared memory so Chat ↔ SMS can continue naturally without
    // multiplying tokens for every short text / virtual number.
    // Older SMS overwrite packs may not export the projection helper yet.
    // Keep character generation working while an earlier SMS bundle is installed.
    const smsLoader = (smsStorage as unknown as Record<string, unknown>).loadSmsProjectionEntries as undefined | ((id: string, options: { afterTimestamp?: string; userName?: string; charName?: string; excludeThreadId?: string }) => RawMemoryProjection[]);
    const smsEntries = typeof smsLoader === "function" ? smsLoader(characterId, {
        afterTimestamp: options?.afterTimestamp,
        userName,
        charName,
        excludeThreadId: options?.excludeSmsThreadId,
    }) : [];
    for (const smsEntry of smsEntries) {
        entries.push({ ...smsEntry,
            id: smsEntry.id,
            sourceApp: "sms",
            sourceDetail: "sms",
            timestamp: smsEntry.timestamp,
            content: smsEntry.content,
        });
    }

    // ── Moments posts & comments (grouped by post) ──
    // Each post + its comments become ONE timeline entry.
    const posts = loadMomentPosts();
    const after = options?.afterTimestamp;
    const before = options?.beforeTimestamp;
    const interactionInRange = (date: string) => (!after || date > after) && (!before || date <= before);
    for (const post of posts) {
        if (before && post.createdAt > before) continue;
        if (!canCharacterSeeMomentPost(post, characterId)) continue;
        const isCharPost = post.authorId === characterId;
        const isUserPost = post.authorType === "user";
        const comments = getVisibleMomentCommentsForCharacter(post, characterId, loadMomentComments(post.id));
        const likes = getVisibleMomentLikesForCharacter(post, characterId, post.likes);
        const filteredComments = after || before ? comments.filter(c => interactionInRange(c.createdAt)) : comments;
        const filteredLikes = after || before ? likes.filter(like => interactionInRange(like.createdAt)) : likes;
        const didCharacterLike = filteredLikes.some(like => like.authorType === "character" && like.authorId === characterId);
        const didCharacterComment = filteredComments.some(comment => comment.authorType === "character" && comment.authorId === characterId);
        const wasCharacterRepliedTo = filteredComments.some(comment => comment.replyToAuthorType === "character" && comment.replyToAuthorId === characterId);
        if (!isCharPost && !isUserPost && !didCharacterLike && !didCharacterComment && !wasCharacterRepliedTo) continue;

        const postAuthor = post.authorType === "character"
            ? chars.find(ch => ch.id === post.authorId)
            : undefined;
        const authorName = isUserPost ? userName : (post.authorId === characterId ? charName : (postAuthor?.name ?? "某人"));
        const postAuthorType = isUserPost ? "user" as const : "character" as const;

        // Skip entire post if both post and all comments are before afterTimestamp
        if (options?.afterTimestamp && post.createdAt <= options.afterTimestamp && filteredComments.length === 0 && filteredLikes.length === 0) continue;
        const eventTimestamps = [post.createdAt, ...filteredComments.map(c => c.createdAt), ...filteredLikes.map(like => like.createdAt)]
            .filter(Boolean)
            .sort();
        const eventTimestamp = eventTimestamps[eventTimestamps.length - 1] || post.createdAt;

        // Build post line
        const postLabel = formatPromptEventLabel("朋友圈", post.createdAt, timeAware, timestampOptions);
        const locationPart = post.location ? ` 📍${post.location}` : "";
        const photoMode = post.photoUseReferenceImage === true ? "使用参考图" : "不使用参考图";
        const photoPart = post.photoDescription ? `，[照片:${photoMode}:${post.photoDescription}]` : "";
        const lines: string[] = [];
        const spans: MomentBodySpan[] | undefined = options?.trackMomentBodySpans ? [] : undefined;
        let offset=0;
        const line=(prefix:string,body?:string,suffix="",commentId?:string)=>{
            if (spans && body) spans.push({ start:offset+prefix.length,end:offset+prefix.length+body.length,commentId });
            const value=prefix+(body??"")+suffix;
            lines.push(value); offset+=value.length+1;
        };
        line(`${postLabel} ${authorName}发了一条动态："`,post.content,`"${photoPart}${locationPart}`);
        const structuredComments: NativeMomentComment[] = [];

        const resolveLikeName = (like: typeof filteredLikes[number]): string => {
            if (like.authorType === "user") return userName;
            if (like.authorId === characterId) return charName;
            if (like.authorType === "npc") return like.authorName || "未知";
            return chars.find(ch => ch.id === like.authorId)?.name ?? "未知";
        };

        const likeNames = filteredLikes.map(resolveLikeName).filter(Boolean);
        if (likeNames.length > 0) {
            line(`♡ 点赞：${likeNames.join("，")}`);
        }

        // Resolve comment author name
        const resolveCommentName = (c: typeof filteredComments[number]): string => {
            if (c.authorType === "user") return userName;
            if (c.authorId === characterId) return charName;
            if (c.authorType === "npc") return c.authorName!;
            return chars.find(ch => ch.id === c.authorId)?.name ?? "未知";
        };
        // Resolve reply target name
        const resolveReplyTarget = (c: typeof filteredComments[number]): string | undefined => {
            if (!c.replyToAuthorId) return undefined;
            if (c.replyToAuthorName) return c.replyToAuthorName;
            if (c.replyToAuthorType === "user") return userName;
            if (c.replyToAuthorId === characterId) return charName;
            if (c.replyToAuthorType === "npc") {
                // Look up NPC name from the comment being replied to
                const targetComment = filteredComments.find(fc => fc.id === c.replyToCommentId);
                return targetComment?.authorName ?? c.replyToAuthorId;
            }
            return chars.find(ch => ch.id === c.replyToAuthorId)?.name ?? "未知";
        };

        // Build two-level threaded comment lines
        const threads = buildTwoLevelMomentThreads(filteredComments);
        for (const thread of threads) {
            const rootName = resolveCommentName(thread.root);
            const rootTs = timeAware ? formatPromptTimestamp(thread.root.createdAt, timestampOptions) : "";
            line(`💬 ${rootTs ? `${rootTs} ` : ""}${rootName}评论："`,thread.root.content,'"',thread.root.id);
            for (const reply of thread.replies) {
                const replyName = resolveCommentName(reply);
                const replyTarget = resolveReplyTarget(reply);
                const replyTs = timeAware ? formatPromptTimestamp(reply.createdAt, timestampOptions) : "";
                line(`  ↳ ${replyTs ? `${replyTs} ` : ""}${replyName}→${replyTarget || rootName}："`,reply.content,'"',reply.id);
            }
        }

        // Build structured comments for momentsMeta
        for (const comment of filteredComments) {
            const cName = resolveCommentName(comment);
            const replyToAuthorName = resolveReplyTarget(comment);
            structuredComments.push({
                id: comment.id,
                author: cName,
                content: comment.content,
                createdAt: comment.createdAt,
                time: formatPromptTimestamp(comment.createdAt, timestampOptions),
                replyToCommentId: comment.replyToCommentId,
                replyToAuthorName,
            });
        }

        entries.push({
            id: post.id,
            memoryEventGroup: `moments:${post.id}`,
            memoryUnits:Math.max(1,(post.memoryCountedBatches?.[characterId]||[]).length+(post.memoryCountedBy?.includes(characterId)&&!post.memoryCountedBatches?.[characterId]?.includes('initial')?1:0)),
            sourceApp: "moments",
            authorType: postAuthorType,
            postAuthorType,
            timestamp: eventTimestamp,
            content: lines.join("\n"),
            ...(spans && {momentBodySpans:spans}),
            momentsMeta: {
                author: authorName,
                content: post.content,
                location: post.location,
                photoUrl: post.photoUrl,
                photoDescription: post.photoDescription,
                comments: structuredComments,
            },
        });
    }

    for (const event of contactIntroductionEntries(characterId)) {
        if (options?.afterTimestamp && event.timestamp <= options.afterTimestamp) continue;
        entries.push({ ...event, sourceApp: "chat", sourceDetail: "system" });
    }
    // ── Story projections ──
    const storyEntries = loadStoryProjectionEntries(characterId, {
        includeDisplaySummaries: options?.includeDisplaySummaries,
        afterTimestamp: options?.afterTimestamp,
        userName,
        charName,
    });
    for (const storyEntry of storyEntries) {
        entries.push({
            id: storyEntry.id,
            ...(storyEntry.displaySummary && { displaySummary: storyEntry.displaySummary }),
            shared: (storyEntry.participantIds?.filter(id => loadCharacters().some(c => c.id === id)).length || 0) > 1,
            sourceApp: "story",
            sourceDetail: "story",
            timestamp: storyEntry.timestamp,
            content: formatStoredPromptEventContent(storyEntry.content, {
                label: "事件",
                timestamp: storyEntry.timestamp,
                timeAware,
                timestampOptions,
            }),
        });
    }

    // ── Offline chat projections ──
    const offlineEntries = loadChatOfflineProjectionEntries(characterId, {
        includeDisplaySummaries: options?.includeDisplaySummaries,
        afterTimestamp: options?.afterTimestamp,
        excludeSessionId: options?.excludeOfflineSessionId,
        summaryWatermark: options?.summaryWatermark,
    });
    for (const offlineEntry of offlineEntries) {
        entries.push({
            id: offlineEntry.id,
            ...(offlineEntry.displaySummary && { displaySummary: offlineEntry.displaySummary }),
            sourceApp: "chat",
            sourceDetail: "chat_offline",
            sessionId: offlineEntry.sessionId,
            groupSessionId: offlineEntry.groupSessionId,
            timestamp: offlineEntry.timestamp,
            recordedAt: offlineEntry.recordedAt,
            occurredTo: offlineEntry.occurredTo,
            content: formatStoredPromptEventContent(offlineEntry.content, {
                label: "事件",
                timestamp: offlineEntry.timestamp,
                timeAware,
                timestampOptions,
            }),
        });
    }

    // Retired VN/theater apps retain legacy data, but no longer project new raw memory.

    // Adventure is an isolated instance: its summaries never enter main-world memory.

    // ── Game hall projections ──
    const gameEntries = loadGameProjectionEntries(characterId, {
        afterTimestamp: options?.afterTimestamp,
    });
    for (const gameEntry of gameEntries) {
        entries.push({
            id: gameEntry.id,
            sourceApp: "game",
            sourceDetail: "game",
            shared: (gameEntry.participantIds?.filter(id => loadCharacters().some(c => c.id === id)).length || 0) > 1,
            authorType: "character",
            timestamp: gameEntry.timestamp,
            content: `${formatPromptEventLabel("小游戏", gameEntry.timestamp, timeAware, timestampOptions)} ${gameEntry.summary}`,
        });
    }

    // ── Diary entries ──
    const diaryEntries = loadDiaryEntries().filter(entry =>
        entry.characterId === characterId
        && (!options?.afterTimestamp || entry.createdAt > options.afterTimestamp)
    );
    for (const diaryEntry of diaryEntries) {
        entries.push({
            id: diaryEntry.id,
            sourceApp: "diary",
            sourceDetail: "diary_entry",
            sourceKeys:[`diary:${diaryEntry.id}`],
            authorType: "character",
            timestamp: diaryEntry.createdAt,
            content: formatDiaryEntryForTimeline(diaryEntry, timeAware, timestampOptions),
        });
    }

    // Native iCity entries include historical backfill and exchange replies from user.
    const city=loadCity();
    for(const e of cityEntries(city).filter(e=>!e.legacy&&(e.author===characterId||city.books.some(b=>b.id===e.book&&(b.kind==='exchange'||b.kind==='joint')&&b.members.includes(characterId)))&&(!options?.afterTimestamp||e.createdAt>options.afterTimestamp))){
      entries.push({shared:(city.books.find(b=>b.id===e.book)?.members.filter(id=>loadCharacters().some(c=>c.id===id)).length||0)>1,id:e.id,sourceApp:'diary',sourceDetail:'diary_entry',sourceKeys:[`diary:${e.id}`],authorType:e.author==='user'?'user':'character',timestamp:e.createdAt,content:`[iCity日记 · ${e.createdAt}] ${city.accounts.find(a=>a.id===e.author)?.name||'作者'}：${e.title}\n${e.text}`});
    }

    // ── Xiaohongshu projections ──
    const xiaohongshuEntries = loadXiaohongshuProjectionEntries(characterId, {
        afterTimestamp: options?.afterTimestamp,
    });
    for (const xiaohongshuEntry of xiaohongshuEntries) {
        entries.push({
            id: xiaohongshuEntry.id,
            memoryEventGroup: xiaohongshuEntry.noteId?`xiaohongshu:post:${xiaohongshuEntry.noteId}`:undefined,
            memoryCountGroup:xiaohongshuEntry.memoryBatchId?`xiaohongshu:batch:${xiaohongshuEntry.noteId||''}:${xiaohongshuEntry.memoryBatchId}`:undefined,
            sourceKeys: xiaohongshuEntry.sourceKeys,
            sourceApp: "xiaohongshu",
            sourceDetail: "xiaohongshu",
            authorType: "character",
            timestamp: xiaohongshuEntry.timestamp,
            content: formatStoredPromptEventContent(xiaohongshuEntry.content, {
                label: "小红书",
                timestamp: xiaohongshuEntry.timestamp,
                timeAware,
                timestampOptions,
            }),
        });
    }

    for (const item of loadNetflixProjectionEntries(characterId, options?.afterTimestamp)) {
        entries.push({ ...item, sourceApp: "netflix", sourceDetail: "netflix", authorType: "character" });
    }

    for (const item of loadYtbProjectionEntries(characterId, options?.afterTimestamp)) {
        entries.push({ ...item, id: item.id, sourceApp: "ytb", sourceDetail: "ytb", shared: item.shared, sourceKeys: item.sourceKeys, authorType: "character", timestamp: item.timestamp,
            content: formatStoredPromptEventContent(item.content, { label: "Youtube", timestamp: item.timestamp, timeAware, timestampOptions }) });
    }

    // ── Weverse projections ──
    const weverseEntries = loadWeverseProjectionEntries(characterId, {
        afterTimestamp: options?.afterTimestamp,
    });
    for (const weverseEntry of weverseEntries) {
        entries.push({
            id: weverseEntry.id,
            memoryEventGroup:weverseEntry.postId?`weverse:post:${weverseEntry.postId}`:undefined,
            memoryCountGroup:weverseEntry.memoryBatchId?`weverse:batch:${weverseEntry.postId||''}:${weverseEntry.memoryBatchId}`:undefined,
            sourceApp: "weverse",
            sourceDetail: "weverse",
            shared: weverseEntry.shared,
            sourceKeys: weverseEntry.sourceKeys,
            authorType: "character",
            timestamp: weverseEntry.timestamp,
            content: formatStoredPromptEventContent(weverseEntry.content, {
                label: "Weverse",
                timestamp: weverseEntry.timestamp,
                timeAware,
                timestampOptions,
            }),
        });
    }

    const twitterEntries = loadTwitterProjectionEntries(characterId, options?.afterTimestamp);
    for (const twitterEntry of twitterEntries) {
        entries.push({
            ...twitterEntry,
            id: twitterEntry.id,
            shared: twitterEntry.shared,
            sourceKeys:twitterEntry.sourceKeys,
            sourceApp: "twitter",
            sourceDetail: "twitter",
            authorType: "character",
            timestamp: twitterEntry.timestamp,
            content: formatStoredPromptEventContent(twitterEntry.content, {
                label: "X", timestamp: twitterEntry.timestamp,
                timeAware, timestampOptions,
            }),
        });
    }

    // ── Check phone projections ──
    const checkPhoneEntries = loadCheckPhoneProjectionEntries(characterId, {
        afterTimestamp: options?.afterTimestamp,
    });
    for (const checkPhoneEntry of checkPhoneEntries) {
        const rendered = renderCharacterMacro(renderUserNameMacro(checkPhoneEntry.content, userName), charName);
        entries.push({
            id: checkPhoneEntry.id,
            sourceApp: "checkphone",
            sourceDetail: "checkphone",
            authorType: "user",
            timestamp: checkPhoneEntry.timestamp,
            content: formatStoredPromptEventContent(rendered, {
                label: "查手机",
                timestamp: checkPhoneEntry.timestamp,
                timeAware,
                timestampOptions,
            }),
        });
    }

    // ── Interview magazine projections ──
    const interviewEntries = loadInterviewMagazineProjectionEntries(characterId, {
        afterTimestamp: options?.afterTimestamp,
    });
    for (const interviewEntry of interviewEntries) {
        entries.push({
            id: interviewEntry.id,
            sourceApp: "interview_magazine",
            shared: interviewEntry.shared,
            sourceKeys: [`interview:${interviewEntry.issueId}`],
            sourceDetail: interviewEntry.shared ? "interview_shared_issue" : "interview_issue",
            authorType: "character",
            timestamp: interviewEntry.timestamp,
            content: formatStoredPromptEventContent(renderUserNameMacro(interviewEntry.content, userName), {
                label: "访谈",
                timestamp: interviewEntry.timestamp,
                timeAware,
                timestampOptions,
            }),
        });
    }

    // Retired co-create app: preserve legacy records without injecting them.

    // ── Custom app timeline events ──
    for (const message of loadLysn().messages.filter(message => message.characterId === characterId && message.sender === "artist" && message.kind !== "notice" && !message.opener && Number.isFinite(message.createdAt)).slice(-40)) {
        const timestamp = new Date(message.createdAt).toISOString();
        if (options?.afterTimestamp && timestamp <= options.afterTimestamp) continue;
        const mediaLabel: Partial<Record<typeof message.kind, string>> = { photo: "照片", voice: "语音", sticker: "贴纸" };
        const body = message.original?.trim() || message.photoDescription?.trim() || mediaLabel[message.kind];
        if (!body) continue;
        entries.push({
            id: `lysn_post_${message.id}`,
            sourceApp: "custom_app",
            sourceDetail: "custom_app_event",
            authorType: "character",
            timestamp,
            customAppId: "lysn",
            customAppName: "LYSN",
            customAppLabel: "LYSN",
            content: formatStoredPromptEventContent(`你在 LYSN 给订阅者发了消息：“${body.slice(0, 500)}”。`, {
                label: "LYSN", timestamp, timeAware, timestampOptions,
            }),
        });
    }
    for (const event of loadQuestionBoxProjectionEntries(characterId, { afterTimestamp: options?.afterTimestamp, beforeTimestamp: options?.beforeTimestamp })) {
        entries.push({
            id: event.id,
            sourceApp: "custom_app",
            sourceDetail: "custom_app_event",
            authorType: event.authorType,
            shared: event.shared,
            timestamp: event.timestamp,
            customAppId: "question_box",
            customAppName: "提问箱",
            customAppLabel: "提问箱",
            content: formatStoredPromptEventContent(event.content, {
                label: "提问箱", timestamp: event.timestamp, timeAware, timestampOptions,
            }),
        });
    }
    const customAppEntries = loadCustomAppTimelineEntries(characterId, {
        afterTimestamp: options?.afterTimestamp,
    });
    for (const customEntry of customAppEntries) {
        const label = customEntry.appLabel || customEntry.appName || "APP";
        entries.push({
            id: customEntry.id,
            sourceApp: "custom_app",
            sourceDetail: "custom_app_event",
            authorType: "user",
            timestamp: customEntry.createdAt,
            customAppId: customEntry.appId,
            customAppName: customEntry.appName,
            customAppLabel: label,
            content: formatStoredPromptEventContent(customEntry.summary, {
                label,
                timestamp: customEntry.createdAt,
                timeAware,
                timestampOptions,
            }),
        });
    }

    // Phone transcripts live in Phone storage, never in Chat messages.
    for (const call of loadPhoneState().calls) {
        if (call.characterId !== characterId) continue;
        const timestamp = new Date(call.endedAt).toISOString();
        if (options?.afterTimestamp && timestamp <= options.afterTimestamp) continue;
        const dialogueRows=call.transcript.map(line=>({id:line.id,timestamp:new Date(line.createdAt||call.endedAt).toISOString(),sender:line.role==='assistant'?charName:userName,isUser:line.role==='user',original:line.original,translated:line.translated}));
        const conversation = call.transcript.map(line => `${line.role === "assistant" ? charName : userName}：${line.original}${line.translated ? `（译：${line.translated}）` : ""}`).join(" / ");
        entries.push({ id: call.id, sourceApp: "phone", sourceDetail: "phone_call", dialogueRows, memoryUnits:dialogueUnits(dialogueRows), sourceKeys: [`phone:${call.id}`], timestamp,
            content: `${formatPromptEventLabel("电话", timestamp, timeAware, timestampOptions)} ${call.direction === "outgoing" ? `${userName}拨给${charName}` : `${charName}拨给${userName}`}：${({ completed: "已接通", missed: "未接", declined: "拒接", canceled: "已取消", busy: "忙线" } as const)[call.status]}。${conversation ? conversation : "没有通话内容记录；不要推断原因"}` });
    }

    // One Worldline event is stored once. Each character sees only their explicit projection.
    for (const { world, event, access, perspective } of worldlineEventsForCharacter(characterId)) {
        if (options?.appId && activeWorldline() && !worldlineEnabledForApp(world, options.appId)) continue;
        if (options?.afterTimestamp && event.occurredAt <= options.afterTimestamp) continue;
        const scope = access === "witnessed" ? "亲历" : access === "heard" ? "后来得知" : "仅知公开消息";
        const visibleDetail = [event.detail.trim(), perspective.trim() ? `个人视角：${perspective.trim()}` : ""].filter(Boolean).join("；");
        entries.push({
            id: event.id, sourceApp: "worldline", sourceDetail: isSharedWorldlineEvent(event) ? "worldline_shared_event" : "worldline_event",
            timestamp: event.occurredAt,
            content: `${formatPromptEventLabel(`世界线「${world.name}」`, event.occurredAt, timeAware, timestampOptions)} ${charName}${scope}：${event.title}（事件时间：${worldlineTimeLabel(event,true)}）${visibleDetail ? `。${visibleDetail}` : ""}`,
        });
    }

    // Sort by timestamp ascending
    entries.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return entries;
}

// Fixed order — lower = further from LLM output (appears higher in prompt)
const FEATURE_ORDER: Record<string, number> = { map: 0, game: 0.5, moments: 1, xiaohongshu: 1.5, weverse: 1.6, netflix: 1.605, ytb: 1.61, twitter: 1.65, checkphone: 1.7, story: 2, vn: 2, interview: 2.35, cocreate: 2.4, diary_entry: 2.45, notewall: 2.5, custom_app: 2.6, worldline: 2.7, phone: 2.8, group_chat: 3, sms: 3.7, chat: 4 };
// Map appId → XML tag name for the "current feature" wrapper
const FEATURE_TAG: Record<string, string> = {
    chat: "recent_chat",
    sms: "recent_sms",
    group_chat: "recent_group_chat",
    moments: "recent_moments",
    story: "recent_events",
    vn: "recent_events",
    adventure: "recent_game",
    game: "recent_game",
    diary: "recent_notewall",
    xiaohongshu: "recent_xiaohongshu",
    weverse: "recent_weverse",
    netflix: "recent_netflix",
    ytb: "recent_youtube",
    twitter: "recent_twitter",
    checkphone: "recent_checkphone",
    interview_magazine: "recent_interview",
    cocreate: "recent_cocreate",
};

function getFeatureTag(appId: string): string {
    return appId === "custom_app" || appId.startsWith("custom_app:") ? "recent_custom_app" : FEATURE_TAG[appId] ?? FEATURE_TAG.chat;
}

function isChatOfflineEntry(entry: NativeTimelineEntry): boolean {
    return entry.sourceDetail === "chat_offline";
}

function formatCoReadingTimestamp(isoStr: string, timeAware: boolean, timestampOptions?: PromptTimestampOptions): string {
    if (!timeAware) return "";
    const ts = formatPromptTimestamp(isoStr, timestampOptions);
    return ts ? ts.replace("(", "（").replace(")", "）") : "";
}

function getReadingBookTitle(msg: ChatMessage, fallback = "当前书籍"): string {
    return msg.mediaData?.readingBookTitle?.trim() || fallback;
}

function buildCoReadingBoundaryEntries(
    history: ChatMessage[],
    params: { characterName: string; userName: string; timeAware: boolean; timestampOptions?: PromptTimestampOptions },
): NativeTimelineEntry[] {
    const entries: NativeTimelineEntry[] = [];
    let lastMode: "chat" | "reading" | null = null;
    let activeBookTitle = "";

    for (const msg of history) {
        if (msg.isRetracted) continue;
        if (isPromptHiddenChatMessage(msg)) continue;
        const mode = isReadingDiscussMessage(msg) ? "reading" : "chat";
        const bookTitle = mode === "reading" ? getReadingBookTitle(msg, activeBookTitle || "当前书籍") : activeBookTitle || "当前书籍";

        if (mode !== lastMode) {
            if (mode === "reading") {
                activeBookTitle = bookTitle;
                entries.push({
                    id: `coreading_start_${msg.id}`,
                    sourceApp: "chat",
                    sourceDetail: "direct",
                    sessionId: msg.sessionId,
                    timestamp: msg.createdAt,
                    content: `[共读${formatCoReadingTimestamp(msg.createdAt, params.timeAware, params.timestampOptions)}]${params.userName}和${params.characterName}开始了共读《${activeBookTitle}》`,
                });
            } else if (lastMode === "reading") {
                entries.push({
                    id: `coreading_end_${msg.id}`,
                    sourceApp: "chat",
                    sourceDetail: "direct",
                    sessionId: msg.sessionId,
                    timestamp: msg.createdAt,
                    content: `[共读${formatCoReadingTimestamp(msg.createdAt, params.timeAware, params.timestampOptions)}]${params.userName}和${params.characterName}结束了共读《${activeBookTitle || "当前书籍"}》`,
                });
            }
            lastMode = mode;
        }

        if (mode === "reading") activeBookTitle = bookTitle;
    }

    return entries;
}

/**
 * Drop timeline entries whose source app the user has switched off in
 * 记忆来源 settings. Applies to every consumer of the timeline — the
 * short-term context assembler as well as long-term summarization.
 */
export function filterTimelineByAllowedSources(
    entries: NativeTimelineEntry[],
    allowed?: MemoryConfig["shortTermAllowedSources"],
): NativeTimelineEntry[] {
    const rules = allowed ?? loadMemoryConfig().shortTermAllowedSources ?? {};
    return entries.filter(entry => {
        const source = entry.sourceApp;
        if (entry.customAppId === "lysn") return rules.lysn !== false && rules.custom_app !== false;
        if (source === "chat") {
            if (entry.sourceDetail === "group") return rules.group_chat !== false;
            return rules.chat !== false;
        }
        if (source === "story") return rules.story !== false;
        if (source === "vn") return rules.vn !== false;
        if (source === "map") return rules.adventure !== false;
        return (rules as Record<string, boolean | undefined>)[source] !== false;
    });
}

/**
 * Unified interface for all modules to get short-term memory context.
 *
 * Returns `RecentBlock[]` + `truncatedHistory`.
 * All short-term content (timeline entries + history messages) is merged into one
 * timestamped pool and truncated from the oldest until total tokens ≤ shortTermTokenBudget.
 *
 * For history-style appIds, the current feature's block has empty content because
 * the actual content is the history turns (wrapped by the assembler).
 */
function collectSharedAppBlocks(timeline: NativeTimelineEntry[]) {
    const grouped = new Map<string, NativeTimelineEntry[]>();
    for (const entry of timeline) {
        if (entry.sourceApp === "diary" && entry.sourceDetail !== "diary_entry") continue;
        if (entry.sourceApp === "chat" && entry.sourceDetail !== "system") continue;
        const entries = grouped.get(entry.sourceApp);
        if (entries) entries.push(entry);
        else grouped.set(entry.sourceApp, [entry]);
    }
    const sources = [
        ["diary", "diary_entry", "diary"], ["xiaohongshu"], ["ytb", "ytb", "youtube"],
        ["netflix"], ["weverse"], ["twitter"], ["checkphone"],
        ["interview_magazine", "interview", "interview"], ["cocreate"], ["phone"],
        ["worldline"], ["custom_app"], ["sms"], ["chat"],
    ] as const;
    const blocks: { tag: string; order: number; entries: NativeTimelineEntry[] }[] = [];
    for (const [source, order = source, tag = source] of sources) {
        const entries = grouped.get(source);
        if (entries) blocks.push({ tag: "recent_" + tag, order: FEATURE_ORDER[order], entries });
    }
    return blocks;
}

export function prepareShortTermContext(
    characterId: string,
    appId: string,
    options?: {
        userName?: string;
        history?: ChatMessage[];
        excludeGroupSessionId?: string;
        excludeOfflineSessionId?: string;
        excludeSmsThreadId?: string;
        excludeEntryIds?: string[];
        includeNativeToolHistory?: boolean;
        includeDirectChatEntries?: boolean;
        additionalTimelineEntries?: NativeTimelineEntry[];
        /** Freeze cross-app knowledge for an unfinished offline scene. */
        beforeTimestamp?: string;
        /** 只读取该时间之后的跨应用最近事件；剧情分线用它隔离创建前的短期记忆。 */
        afterTimestamp?: string;
        /** Historical views must not read live activity state. */
        excludeTransient?: boolean;
        timeAware?: boolean;
        promptTimestampOptions?: PromptTimestampOptions;
        /** Optional per-call cap. SMS uses this to keep short-message history lean even when global memory budgets are very large. */
        tokenBudgetOverride?: number;
        /** Only for grouped text consumers that apply recall coverage after retrieval. */
        retainBlockSources?: boolean;
    },
): {
    recentBlocks: RecentBlock[];
    truncatedHistory: ChatMessage[];
    wbActivationContext: string;
    unifiedRecentItems: UnifiedRecentItem[];
} {
    const timeAware = resolvePromptTimeAware(options?.timeAware);
    let timeline = loadNativeTimeline(characterId, {
        userName: options?.userName,
        appId: appId as import("./settings-types").ContentAppId,
        trackMomentBodySpans: appId === "moments",
        excludeOfflineSessionId: options?.excludeOfflineSessionId,
        excludeSmsThreadId: options?.excludeSmsThreadId,
        afterTimestamp: options?.afterTimestamp,
        beforeTimestamp: options?.beforeTimestamp,
        timeAware,
        promptTimestampOptions: options?.promptTimestampOptions,
    });

    const memConfig = loadMemoryConfig();
    const paused=appId!=='netflix' && !options?.excludeTransient ? netflixPausedContext(characterId):null;
    if(paused?.id)timeline.push({...paused,sourceApp:'netflix',sourceDetail:'netflix',transient:true});
    if (options?.additionalTimelineEntries?.length) {
        timeline.push(...options.additionalTimelineEntries);
        timeline.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    }
    timeline = filterTimelineByAllowedSources(timeline, memConfig.shortTermAllowedSources);
    if (options?.excludeTransient) timeline = timeline.filter(entry => !entry.transient && (!options.afterTimestamp || entry.timestamp > options.afterTimestamp));
    if (options?.beforeTimestamp) timeline = timeline.filter(entry => (entry.recordedAt || entry.timestamp) <= options.beforeTimestamp!);

    // A turn being regenerated is still in storage until its replacement succeeds.
    // Omit it from world-book activation as well as from visible recent history.
    if (options?.excludeEntryIds?.length) {
        const excluded = new Set(options.excludeEntryIds);
        timeline = timeline.filter(entry => !excluded.has(entry.id));
    }
    // Activation context: full timeline for keyword matching (not truncated)
    const wbActivationContext = timeline.slice(-10).map(e => e.content).join("\n");
    const budget = options?.tokenBudgetOverride ?? memConfig.shortTermTokenBudget;
    const currentTag = getFeatureTag(appId);
    const history = (options?.history ?? []).filter(m => !options?.beforeTimestamp || m.createdAt <= options.beforeTimestamp).map(m => ({...m, content: fitContextText(m.content, budget > 0 ? Math.max(1,budget - 4) : 0)}));
    const suppliedIds = new Set(history.map(m => m.id));
    timeline = timeline.filter(e => !suppliedIds.has(e.id));
    const characterName = loadCharacters().find(c => c.id === characterId)?.name ?? "角色";
    const wrapsCurrentHistory = appId === "netflix" || appId === "chat" || appId === "sms" || appId === "group_chat" || appId === "story" || appId === "vn" || appId === "adventure";
    const skipDirectChatEntries = appId === "chat" && history.length > 0 && !options?.includeDirectChatEntries;

    // ── Collect non-history entries per block ──
    const raw: { tag: string; order: number; entries: NativeTimelineEntry[] }[] = [];

    // All moments-related entries now participate in the unified recent timeline.
    const momentsEntries = timeline.filter(e => e.sourceApp === "moments");
    if (momentsEntries.length > 0) {
        raw.push({ tag: "recent_moments", order: FEATURE_ORDER.moments, entries: momentsEntries });
    }

    if (appId !== "story") {
        const storyEntries = timeline.filter(e =>
            e.sourceApp === "story"
            && !isChatOfflineEntry(e)
        );
        if (storyEntries.length > 0) {
            raw.push({ tag: "recent_events", order: FEATURE_ORDER.story, entries: storyEntries });
        }
    }

    if (appId !== "vn") {
        const vnEntries = timeline.filter(e => e.sourceApp === "vn");
        if (vnEntries.length > 0) {
            raw.push({ tag: "recent_events", order: FEATURE_ORDER.vn, entries: vnEntries });
        }
    }

    // Map adventure projections — skip in adventure mode (already has full journal/stream context)
    if (appId !== "adventure") {
        const mapEventEntries = timeline.filter(e => e.sourceApp === "map");
        if (mapEventEntries.length > 0) {
            raw.push({ tag: "recent_game", order: FEATURE_ORDER.map, entries: mapEventEntries });
        }
    }

    const gameEventEntries = timeline.filter(e => e.sourceApp === "game");
    if (gameEventEntries.length > 0) {
        raw.push({ tag: "recent_game", order: FEATURE_ORDER.game, entries: gameEventEntries });
    }

    raw.push(...collectSharedAppBlocks(timeline));
    const groupChatEntries = timeline.filter(e =>
        e.sourceApp === "chat"
        && e.sourceDetail === "group"
        && e.groupSessionId !== options?.excludeGroupSessionId
    );
    if (groupChatEntries.length > 0) {
        raw.push({ tag: "recent_group_chat", order: FEATURE_ORDER.group_chat, entries: groupChatEntries });
    }

    // Direct chat from timeline — skipped only when the current history already comes from chat/group_chat.
    if (!skipDirectChatEntries) {
        const chatEntries = timeline.filter(e => e.sourceApp === "chat" && e.sourceDetail === "direct");
        if (chatEntries.length > 0) {
            raw.push({ tag: "recent_chat", order: FEATURE_ORDER.chat, entries: chatEntries });
        }
    }

    const offlineGroupChatEntries = timeline.filter(e => isChatOfflineEntry(e) && e.groupSessionId);
    if (offlineGroupChatEntries.length > 0) {
        raw.push({ tag: "recent_group_chat", order: FEATURE_ORDER.group_chat, entries: offlineGroupChatEntries });
    }

    const offlineDirectChatEntries = timeline.filter(e => isChatOfflineEntry(e) && !e.groupSessionId);
    if (offlineDirectChatEntries.length > 0) {
        raw.push({ tag: "recent_chat", order: FEATURE_ORDER.chat, entries: offlineDirectChatEntries });
    }

    const coReadingEntries = buildCoReadingBoundaryEntries(history, {
        characterName,
        userName: options?.userName ?? "用户",
        timeAware,
        timestampOptions: options?.promptTimestampOptions,
    });
    if (coReadingEntries.length > 0) {
        raw.push({ tag: "recent_chat", order: FEATURE_ORDER.chat, entries: coReadingEntries });
    }

    // Sort blocks: by order ascending, current feature always last
    raw.sort((a, b) => {
        const aCur = a.tag === currentTag ? 1 : 0;
        const bCur = b.tag === currentTag ? 1 : 0;
        if (aCur !== bCur) return aCur - bCur;
        return a.order - b.order;
    });

    // ── Unified truncation: merge entries + history by timestamp, truncate from oldest ──
    type PoolItem =
        | { kind: "entry"; timestamp: string; tokens: number; entryId: string; sourceTag: string }
        | { kind: "history"; timestamp: string; tokens: number; msgIdx: number };

    for (const block of raw) block.entries = block.entries.map(e => {
        const content=fitContextText(e.content, budget > 0 ? Math.max(1,budget - 4) : 0);
        return {...e, rawVersion:memoryEventVersion(e),content,...(e.momentBodySpans && content!==e.content && {momentBodySpans:undefined})};
    });
    const pool: PoolItem[] = [];
    const entryMeta = new Map<string, { entry: NativeTimelineEntry; sourceTag: string }>();
    for (const r of raw) {
        for (const e of r.entries) {
            entryMeta.set(e.id, { entry: e, sourceTag: r.tag });
            pool.push({ kind: "entry", timestamp: e.timestamp, tokens: estimateTokens(e.content) + 4, entryId: e.id, sourceTag: r.tag });
        }
    }
    for (let i = 0; i < history.length; i++) {
        if (isPromptHiddenChatMessage(history[i], { includeNativeToolHistory: options?.includeNativeToolHistory })) continue;
        pool.push({ kind: "history", timestamp: history[i].createdAt, tokens: estimateTokens(history[i].content) + 4, msgIdx: i });
    }

    pool.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    // Truncate from oldest until within budget
    let total = pool.reduce((sum, p) => sum + p.tokens, 0);
    let startIdx = 0;
    if (budget > 0) {
        while (total > budget && startIdx < pool.length) {
            total -= pool[startIdx].tokens;
            startIdx++;
        }
    }

    // Determine survivors
    const survivingEntryIds = new Set<string>();
    const survivingMsgIndices = new Set<number>();
    for (let i = startIdx; i < pool.length; i++) {
        const p = pool[i];
        if (p.kind === "entry") survivingEntryIds.add(p.entryId);
        else survivingMsgIndices.add(p.msgIdx);
    }

    // Build truncated history (preserve original order)
    const truncatedHistoryWithOrigIdx = history
        .map((msg, idx) => ({ msg, idx }))
        .filter(item => survivingMsgIndices.has(item.idx));
    const truncatedHistory = truncatedHistoryWithOrigIdx.map(item => item.msg);
    const historyIndexMap = new Map<number, number>();
    truncatedHistoryWithOrigIdx.forEach((item, idx) => {
        historyIndexMap.set(item.idx, idx);
    });

    // Build recentBlocks from surviving entries
    const recentBlocks: RecentBlock[] = [];
    for (const r of raw) {
        const surviving = r.entries.filter(e => survivingEntryIds.has(e.id));
        if (surviving.length === 0) continue;
        recentBlocks.push({ tag: r.tag, content: surviving.map(e => e.content).join("\n\n"),
            ...(options?.retainBlockSources ? { retentionEntries: surviving } : {}),
        });
    }

    if (appId === "chat") {
        const privateTwitterAccount = getTwitterPrivateAccountContext(characterId);
        if (privateTwitterAccount) recentBlocks.push({ tag: "private_twitter_account", content: privateTwitterAccount });
    }

    // History-style apps use an empty wrapper block around the real history turns.
    if (wrapsCurrentHistory && truncatedHistory.length > 0) {
        recentBlocks.push({ tag: currentTag, content: "" });
    }

    const unifiedRecentItems: UnifiedRecentItem[] = [];
    for (let i = startIdx; i < pool.length; i++) {
        const item = pool[i];
        if (item.kind === "entry") {
            const meta = entryMeta.get(item.entryId);
            if (!meta) continue;
            unifiedRecentItems.push({
                kind: "event",
                timestamp: item.timestamp,
                sourceApp: meta.entry.sourceApp,
                sourceTag: meta.sourceTag,
                text: meta.entry.content,
                ...(meta.entry.momentBodySpans && {momentBodySpans:meta.entry.momentBodySpans}),
                entryId: meta.entry.id,
                rawKey: timelineEntryKey(meta.entry), rawVersion: memoryEventVersion(meta.entry), daily: isAutomaticMemoryEvent(meta.entry),
                memoryEventGroup:meta.entry.memoryEventGroup,memoryCountGroup:meta.entry.memoryCountGroup,memoryStream: meta.entry.memoryStream, memorySide: meta.entry.memorySide, memoryUnits: meta.entry.memoryUnits,
                sourceKeys: meta.entry.sourceKeys || [buildNativeTimelineKey(meta.entry)],
                knownByCharacterIds: meta.entry.knownByCharacterIds,
            });
            continue;
        }

        const historyIndex = historyIndexMap.get(item.msgIdx);
        if (historyIndex === undefined) continue;
        unifiedRecentItems.push({
            kind: "history",
            timestamp: item.timestamp,
            historyIndex,
        });
    }

    return { recentBlocks, truncatedHistory, wbActivationContext, unifiedRecentItems };
}

function buildNativeTimelineKey(entry: NativeTimelineEntry): string {
    return [entry.sourceApp, entry.sourceDetail ?? "", entry.groupSessionId ?? "", entry.id].join(":");
}

export function prepareGroupShortTermContext(
    characterIds: string[],
    history: ChatMessage[],
    options?: {
        userName?: string;
        excludeGroupSessionId?: string;
        excludeOfflineSessionId?: string;
        includeNativeToolHistory?: boolean;
        excludeEntryIds?:string[];
        timeAware?: boolean;
        promptTimestampOptions?: PromptTimestampOptions;
    },
): {
    truncatedHistory: ChatMessage[];
    wbActivationContext: string;
    unifiedRecentItems: UnifiedRecentItem[];
} {
    const uniqueCharacterIds = [...new Set(characterIds)];
    const timelineByKey = new Map<string, NativeTimelineEntry>();
    const timeAware = resolvePromptTimeAware(options?.timeAware);
    const memConfig = loadMemoryConfig();
    const allowed = memConfig.shortTermAllowedSources ?? {};

    for (const characterId of uniqueCharacterIds) {
        let timeline = loadNativeTimeline(characterId, {
            userName: options?.userName,
            appId: "group_chat",
            excludeOfflineSessionId: options?.excludeOfflineSessionId,
            timeAware,
            promptTimestampOptions: options?.promptTimestampOptions,
        });
        const paused=netflixPausedContext(characterId);if(paused?.id)timeline.push({...paused,sourceApp:'netflix',sourceDetail:'netflix',transient:true});
        timeline = filterTimelineByAllowedSources(timeline, allowed);
        for (const entry of timeline) {
            if(options?.excludeEntryIds?.includes(entry.id))continue;
            if (entry.sourceApp === "chat" && entry.sourceDetail === "group" && entry.groupSessionId === options?.excludeGroupSessionId) {
                continue;
            }
            const key = buildNativeTimelineKey(entry)+':'+memoryRawVersion(entry.content);
            const prior = timelineByKey.get(key);
            timelineByKey.set(key, { ...entry, rawVersion:memoryEventVersion(entry), knownByCharacterIds: [...new Set([...(prior?.knownByCharacterIds || []), characterId])] });
        }
    }

    const timeline = [...timelineByKey.values()].map(entry => {
        const names = (entry.knownByCharacterIds || []).map(id => loadCharacters().find(c => c.id === id)?.name || "该成员");
        return { ...entry, content: `[知情范围：仅${names.join("、")}知道；其他成员不能当作自己的已知经历，除非已在群里被告知]\n${entry.content}` };
    }).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    const activationPool = [
        ...timeline.map(entry => ({ timestamp: entry.timestamp, content: entry.content })),
        ...history.filter(msg => msg.mediaType !== "tool_notice").map(msg => ({ timestamp: msg.createdAt, content: msg.content })),
    ].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    const wbActivationContext = activationPool.slice(-10).map(item => item.content).join("\n");

    const budget = memConfig.shortTermTokenBudget;

    const raw: { tag: string; order: number; entries: NativeTimelineEntry[] }[] = [];

    const momentsEntries = timeline.filter(e => e.sourceApp === "moments");
    if (momentsEntries.length > 0) {
        raw.push({ tag: "recent_moments", order: FEATURE_ORDER.moments, entries: momentsEntries });
    }

    const storyEntries = timeline.filter(e =>
        e.sourceApp === "story"
        && !isChatOfflineEntry(e)
    );
    if (storyEntries.length > 0) {
        raw.push({ tag: "recent_events", order: FEATURE_ORDER.story, entries: storyEntries });
    }

    const vnEntries = timeline.filter(e => e.sourceApp === "vn");
    if (vnEntries.length > 0) {
        raw.push({ tag: "recent_events", order: FEATURE_ORDER.vn, entries: vnEntries });
    }

    const mapEntries = timeline.filter(e => e.sourceApp === "map");
    if (mapEntries.length > 0) {
        raw.push({ tag: "recent_game", order: FEATURE_ORDER.map, entries: mapEntries });
    }

    const gameEntries = timeline.filter(e => e.sourceApp === "game");
    if (gameEntries.length > 0) {
        raw.push({ tag: "recent_game", order: FEATURE_ORDER.game, entries: gameEntries });
    }

    raw.push(...collectSharedAppBlocks(timeline));
    const groupChatEntries = timeline.filter(e => e.sourceApp === "chat" && e.sourceDetail === "group");
    if (groupChatEntries.length > 0) {
        raw.push({ tag: "recent_group_chat", order: FEATURE_ORDER.group_chat, entries: groupChatEntries });
    }

    const directChatEntries = timeline.filter(e => e.sourceApp === "chat" && e.sourceDetail === "direct");
    if (directChatEntries.length > 0) {
        raw.push({ tag: "recent_chat", order: FEATURE_ORDER.chat, entries: directChatEntries });
    }

    const offlineGroupChatEntries = timeline.filter(e => isChatOfflineEntry(e) && e.groupSessionId);
    if (offlineGroupChatEntries.length > 0) {
        raw.push({ tag: "recent_group_chat", order: FEATURE_ORDER.group_chat, entries: offlineGroupChatEntries });
    }

    const offlineDirectChatEntries = timeline.filter(e => isChatOfflineEntry(e) && !e.groupSessionId);
    if (offlineDirectChatEntries.length > 0) {
        raw.push({ tag: "recent_chat", order: FEATURE_ORDER.chat, entries: offlineDirectChatEntries });
    }

    type PoolItem =
        | { kind: "entry"; timestamp: string; tokens: number; entryId: string }
        | { kind: "history"; timestamp: string; tokens: number; msgIdx: number };

    for (const block of raw) block.entries = block.entries.map(e => ({...e, rawVersion: memoryEventVersion(e), content: fitContextText(e.content, budget > 0 ? Math.max(1,budget - 4) : 0)}));
    const pool: PoolItem[] = [];
    const entryMeta = new Map<string, NativeTimelineEntry>();
    for (const block of raw) {
        for (const entry of block.entries) {
            const key = buildNativeTimelineKey(entry)+':'+memoryRawVersion(entry.content);
            entryMeta.set(key, entry);
            pool.push({
                kind: "entry",
                timestamp: entry.timestamp,
                tokens: estimateTokens(entry.content) + 4,
                entryId: key,
            });
        }
    }
    for (let i = 0; i < history.length; i++) {
        if (isPromptHiddenChatMessage(history[i], { includeNativeToolHistory: options?.includeNativeToolHistory })) continue;
        pool.push({
            kind: "history",
            timestamp: history[i].createdAt,
            tokens: estimateTokens(history[i].content) + 4,
            msgIdx: i,
        });
    }

    pool.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    let total = pool.reduce((sum, item) => sum + item.tokens, 0);
    let startIdx = 0;
    if (budget > 0) {
        while (total > budget && startIdx < pool.length) {
            total -= pool[startIdx].tokens;
            startIdx++;
        }
    }

    const survivingMsgIndices = new Set<number>();
    for (let i = startIdx; i < pool.length; i++) {
        const item = pool[i];
        if (item.kind === "history") {
            survivingMsgIndices.add(item.msgIdx);
        }
    }
    const truncatedHistoryWithOrigIdx = history
        .map((msg, idx) => ({ msg, idx }))
        .filter((item) => survivingMsgIndices.has(item.idx));
    const truncatedHistory = truncatedHistoryWithOrigIdx.map(item => item.msg);
    const historyIndexMap = new Map<number, number>();
    truncatedHistoryWithOrigIdx.forEach((item, idx) => {
        historyIndexMap.set(item.idx, idx);
    });

    const unifiedRecentItems: UnifiedRecentItem[] = [];
    for (let i = startIdx; i < pool.length; i++) {
        const item = pool[i];
        if (item.kind === "entry") {
            const entry = entryMeta.get(item.entryId);
            if (!entry) continue;
            unifiedRecentItems.push({
                kind: "event",
                timestamp: item.timestamp,
                sourceApp: entry.sourceApp,
                sourceTag: entry.sourceDetail === "group" ? "recent_group_chat" : (
                    entry.sourceApp === "moments" ? "recent_moments" :
                        entry.sourceApp === "map" ? "recent_game" :
                            entry.sourceApp === "game" ? "recent_game" :
                                entry.sourceApp === "xiaohongshu" ? "recent_xiaohongshu" :
                                    entry.sourceApp === "weverse" ? "recent_weverse" :
                                    entry.sourceApp === "netflix" ? "recent_netflix" :
                                    entry.sourceApp === "ytb" ? "recent_youtube" :
                                    entry.sourceApp === "twitter" ? "recent_twitter" :
                                    entry.sourceApp === "checkphone" ? "recent_checkphone" :
                                        entry.sourceApp === "sms" ? "recent_sms" :
                                            entry.sourceApp === "interview_magazine" ? "recent_interview" :
                                                entry.sourceApp === "cocreate" ? "recent_cocreate" :
                                                    entry.sourceApp === "custom_app" ? "recent_custom_app" :
                                                    entry.sourceApp === "worldline" ? "recent_worldline" :
                                                    entry.sourceApp === "phone" ? "recent_phone" :
                                                            entry.sourceApp === "diary" && entry.sourceDetail === "diary_entry" ? "recent_diary" :
                                                                entry.sourceApp === "diary" && entry.sourceDetail === "notewall" ? "recent_notewall" :
                                                                    entry.sourceApp === "chat" ? "recent_chat" : "recent_events"
                ),
                text: entry.content,
                entryId: entry.id,
                rawKey: timelineEntryKey(entry), rawVersion: memoryEventVersion(entry), daily: isAutomaticMemoryEvent(entry),
                memoryEventGroup:entry.memoryEventGroup,memoryCountGroup:entry.memoryCountGroup,memoryStream: entry.memoryStream, memorySide: entry.memorySide, memoryUnits: entry.memoryUnits,
                sourceKeys: entry.sourceKeys || [buildNativeTimelineKey(entry)],
                knownByCharacterIds: entry.knownByCharacterIds,
            });
            continue;
        }

        const historyIndex = historyIndexMap.get(item.msgIdx);
        if (historyIndex === undefined) continue;
        unifiedRecentItems.push({
            kind: "history",
            timestamp: item.timestamp,
            historyIndex,
        });
    }

    return { truncatedHistory, wbActivationContext, unifiedRecentItems };
}

/**
 * Format timeline entries for the summarization pipeline.
 * Returns the formatted event text and time range.
 */
export function formatTimelineForSummarization(
    entries: NativeTimelineEntry[],
    options?: { timeAware?: boolean },
): { eventsText: string; earliest: string; latest: string; count: number } | null {
    if (entries.length === 0) return null;

    const timeAware = resolvePromptTimeAware(options?.timeAware);
    const eventsText = entries
        .map(e => `- ${timeAware ? e.content : formatStoredPromptEventContent(e.content, {
            label: "事件",
            timestamp: e.timestamp,
            timeAware,
        })}`)
        .join("\n");
    return {
        eventsText,
        earliest: entries[0].timestamp,
        latest: entries[entries.length - 1].timestamp,
        count: entries.length,
    };
}


