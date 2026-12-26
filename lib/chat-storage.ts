import { isHistoricalChatRetry, trailingRetryToolMessages } from "./chat-retry";
import { removeDeletedGroupQuote, replyQuoteDirective, reuseEditedQuoteMetadata } from "./chat-reply-quote";
import { makeEditedStickerReuse, replyStickerDirective } from "./chat-reply-sticker";
import { isChatReplyPhoto, restoreReplyPhotos } from "./chat-reply-photo";
import {loadChatNightMode} from "./chat-appearance";
import {commitChatMemory} from "./chat-memory-commit";
import { rememberReceivedSticker } from "./custom-sticker-storage";
import { splitBilingualText } from "./bilingual-text";
import { autoArchiveEndedCall } from './chat-call-archives';
import { withoutFaceActionQuote } from './chat-face-to-face';
import { chatGiftSourceLabel } from './chat-gift-label';
import type { SocialMedia } from './social-media';
import {restoreChatListEntry} from './chat-list-entry';
import type { ForwardedChatRecord } from "./chat-forward";
import type { WalletCurrency, WalletTransaction } from "./wallet-types";
// lib/chat-storage.ts

import {
    chatDb,
    initChatDb,
    dbPutMessage, dbDeleteMessage, dbDeleteMessagesBySession, dbDeleteMessagesByIds,
    dbPutMessages, dbPutSessions, dbPutContacts, dbDeleteSession,
    dbReplaceContacts, dbReplaceSessions, dbBulkPutMessages, dbCommitReplyEdit, dbCommitCustomWalletCard, flushPendingChatMessages, StaleChatRetryError, sameChatValue, isChatWalletRecoveryRequired, waitForChatWalletRetry,
} from "./chat-db";
import { loadUserIdentities, resolveUserIdentity } from "./settings-storage";
import { loadCharacters } from "./character-storage";
import { updateChatCharacterProfile } from "./chat-profile-storage";
import { kvGet, kvSet, registerKvMigration, WalletRetryRecoveryRequiredError } from "./kv-db";
import { assertRetryCardsUnsettled, createChatRetryWalletPlan, isCanceledChatWalletCard, loadWalletState, recordWalletPayment, stageChatCustomPayment, planCustomCardSettlement, walletCurrency, formatCurrencyAmount, WALLET_CURRENCIES, type ChatCustomDebitInput } from "./wallet-storage";
import { chatWalletPartyKey, isChatCustomMoneyData, type ChatWalletParty } from "./chat-custom-money";
import { chatWalletPartyFromKey, normalizeWalletCustomMoney, type WalletCustomMoney } from "./wallet-custom-currency";
import { currentLetters, TimeLettersReplyRejectedError } from "./time-letters-events";
import { emitChatPluginEvent, runChatPluginTransformSync } from "./chat-plugin-hooks";
import { parseAIResponse } from "./rich-message-parser";
import { extractTextToolDirectiveText } from "./text-tool-protocol";
import { findUserAvatarChangeIntent, inferAvatarDecisionFromReply, inferAvatarRecommendationPlatform, readAvatarDecisionMarkers } from "./chat-avatar-intent";
import { setWeverseMemberAvatarFromRecommendation } from "./weverse-profile-autonomy";
import { setLysnAvatarFromRecommendation } from "./lysn-profile-autonomy";

export const DEFAULT_VISION_IMAGE_PROMPT_LIMIT = 1;
export const MAX_VISION_IMAGE_PROMPT_LIMIT = 20;
export const CHAT_INITIAL_VISIBLE_MESSAGE_COUNT = 50;
export const CHAT_LOAD_MORE_MESSAGE_COUNT = 30;

export function normalizeVisionImagePromptLimit(value: unknown): number {
    if (value === undefined || value === null || value === "") return DEFAULT_VISION_IMAGE_PROMPT_LIMIT;
    const parsed = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(parsed)) return DEFAULT_VISION_IMAGE_PROMPT_LIMIT;
    return Math.max(0, Math.min(MAX_VISION_IMAGE_PROMPT_LIMIT, Math.floor(parsed)));
}

export type ChatContact = {
    id: string; // unique contact id
    characterId: string; // links to global character in character-storage.ts
    nickname?: string;
    addedAt: string; // ISO date
};

export type ChatCharacterOutputLanguage = "persona" | "zh" | "ko" | "ja" | "en";

export type ChatSession = {
    faceToFaceEnabled?: boolean;
    faceToFaceActions?: boolean;
    faceToFaceActionPrompt?: string;
    faceToFaceActionColor?: string;
    faceToFaceActionSize?: number;
    id: string;
    contactId: string;
    lastMessageId?: string;
    lastMessagePreview?: string;
    unreadCount: number;
    updatedAt: string; // ISO date
    isPinned: boolean;
    backgroundImage?: string; // Add support for custom background
    /** 仅当前私聊里展示的用户头像；不修改用户身份、主页或其他会话 */
    userAvatarOverride?: string;
    /** 角色在自己的手机里给用户保存的私聊备注。 */
    characterRemarkForUser?: string;
    characterRemarkForUserUpdatedAt?: string;
    /** 用户更换当前会话头像后是否通知角色。未设置时默认开启 */
    notifyCharacterOnUserAvatarChange?: boolean;
    autoReplied?: boolean; // Whether the initial greeting auto-reply has been triggered
    alias?: string;
    videoBackground?: string;
    /** 此会话视频通话右上角的静态形象；未设置时沿用我的 Chat 头像。 */
    callAppearance?: string;
    voiceBackground?: string;
    /** 当前私聊按日历忙碌程度挂起回复，默认关闭。 */
    busyHoldEnabled?: boolean;
    isBlacklisted?: boolean;
    customCSS?: string;
    isMuted?: boolean;
    bilingualTranslationEnabled?: boolean;
    characterOutputLanguage?: ChatCharacterOutputLanguage;
    collapseBilingualTranslation?: boolean;
    /** 丢弃角色输出的无效表情包（名称不在角色表情包与内置表情中时直接滤除该消息） */
    discardInvalidStickers?: boolean;
    bilingualTranslationPrompt?: string;
    offlineBilingualTranslationPrompt?: string;
    nativeExpandedToolSourceIds?: string[];
    visionImagePromptLimit?: number;
    /** false 表示当前私聊明确覆盖全局最近图片数量；旧会话默认跟随已设置的全局值 */
    visionImagePromptLimitUsesGlobal?: boolean;
    /** 流式生成（线上）：开启后该会话的线上 AI 回复边生成边显示（默认关，保持原整段请求行为） */
    streamOnline?: boolean;
    /** 流式生成（线下）：开启后该会话的线下 AI 回复边生成边显示（默认关，保持原整段请求行为） */
    streamOffline?: boolean;
    /**
     * 线下摘要自动补提：模型没写 <summary> 时再发一次小请求让它补。默认开；
     * 关掉就只调一次 API，那一轮没摘要（不进短期记忆的事件流）。按次计费的接口想省一半调用时关它。
     */
    offlineSummaryRetry?: boolean;
    /**
     * 角色专属提示音（私聊聊天信息里设置）。按种类覆盖全局聊天信息里的同名配置：
     * 会话里显式设置的字段优先，其余（音频来源、子开关等）继承全局；群聊暂无设置入口。
     */
    sounds?: ChatSoundsConfig;
    // Group chat fields
    isGroup?: boolean;
    groupName?: string;
    /** 群头像覆盖图；不改变成员各自的 Chat 头像。 */
    groupAvatar?: string;
    /** 群内显示昵称；self 为用户，其余键为角色 id。 */
    groupNicknames?: Record<string, string>;
    /** 群聊隐藏介绍：仅作为长期生成补充指令，不作为任何成员发言，也不写入消息历史。 */
    groupIntroduction?: string;
    participantIds?: string[]; // characterId array
    groupVideoBackgrounds?: Record<string, string>; // characterId|"self" → image ID
    /** 是否允许当前私聊的角色给用户点外卖；默认关闭。 */
    allowCharacterTakeout?: boolean;
    userTakeoutLocation?: string;
    characterTakeoutLocation?: string;
    // Group admin fields ("self" = the user)
    groupOwnerId?: string; // "self" | characterId; legacy groups default to "self", spectator groups to first member
    groupAdminIds?: string[]; // characterId | "self"
    groupMutes?: Record<string, string>; // (characterId | "self") → mute expiry ISO
    allowAdminActionsOnUser?: boolean; // characters may kick/mute the user (default off)
    isSpectator?: boolean; // 围观群：用户不在群内，只能生成/线下
};

export type ChatMessageStatus = "sending" | "sent" | "read" | "failed" | "rejected";
export type ChatMessageRole = "user" | "assistant" | "system" | "tool";

export type StateValue = { name: string; value: number };
export type NativeToolCallRecord = { id: string; name: string; args: Record<string, unknown>; thoughtSignature?: string };
export type NativeToolResultRecord = { toolCallId: string; name: string; content: string };

export type ChatMessage = {
    fromMoment?: boolean;
    lettersRequestId?: string;
    /** Legacy correlation on messages saved before native scheduling. */
    pluginRequestId?: string;
    faceToFaceMode?: true;
    faceToFaceKind?: "speech" | "action";
    id: string;
    sessionId: string;
    role: ChatMessageRole;
    content: string;
    status: ChatMessageStatus;
    createdAt: string; // ISO date
    order?: number; // Stable per-session display order
    responseBatchId?: string; // Assistant raw-response batch id
    rawResponseText?: string; // Assistant raw response before parsing/splitting
    responseRoundId?: string; // Group-chat whole-round id shared across all bubbles in one assistant turn
    toolExecutionId?: string; // Links visible tool attachments to their persisted tool result
    editableResponseText?: string; // Processed text shown in the reply editor
    isRetracted?: boolean;
    mediaType?: "image" | "audio" | "video"
        | "red_packet" | "transfer" | "location"
        | "poke" | "sticker" | "quote" | "dice"
        | "voice_call" | "video_call"
        | "meeting_invite"
        | "accept_red_packet" | "decline_red_packet" | "accept_transfer" | "decline_transfer"
        | "payment_request" | "accept_payment_request" | "decline_payment_request"
        | "music" | "music_share" | "music_notify" | "music_not_found"
        | "xiaohongshu_note_share"
        | "weverse_live_invite"
        | "gift"
        | "chat_record"
        | "contact_card"
        | "app_card"
        | "tool_notice"
        | "tool_call"
        | "tool_result"
        | "memory_write_request"
        | "reading_discuss"
        | "system_instruction"
        | "group_admin_notice"
        | "media_file"
        | `plugin:${string}`; // 聊天插件自定义消息类型（由注册该 kind 的插件渲染气泡）
    origin?: "chat" | "reading_discuss" | "custom_app" | "custom_app_background" | "story_floating_phone";
    mediaUrl?: string;
    mediaData?: {
        socialMedia?: SocialMedia;
        forwardRecord?: ForwardedChatRecord;
        amount?: number;          // 红包/转账金额
        count?: number;           // 红包个数
        label?: string;           // 红包留言/转账备注/照片描述/位置名/表情名
        liveVideoId?: string;
        weverseLiveInvite?: import("./weverse-live-collaboration").WeverseLiveInvite;
        liveCover?: string;
        liveDuration?: number;
        liveAudio?: string;
        liveMuted?: boolean;
        photoBatchId?: string;    // 一次选中的多张照片，独立消息共用此 id
        callId?: string; // One call instance, independent of the group roster
        callType?: "voice" | "video";
        recommendationTarget?: string;
        contactCardRelationship?: "stranger" | "known";
        userIdentityId?: string;
        callAudienceIds?: string[]; // Snapshot of characters actually present for this line
        callEvent?: "start" | "join" | "leave" | "end";
        callParticipantIds?: string[]; // Public participant snapshot on call events
        callLineKind?: "speech" | "action"; // 通话台词和动作独立记录
        status?: "pending" | "opened" | "received" | "declined" | "paid" | "canceled";  // 红包/转账/代付状态
        quoteMessageId?: string;  // 引用消息 ID
        quotePreview?: string;    // 引用消息预览文本
        quoteRole?: ChatMessageRole; // 引用消息的 role
        /** 群聊引用目标角色；user 引用不填写。用于避免把角色引用误显示成用户 ID。 */
        quoteSenderCharacterId?: string;
        /** 引用目标显示名快照。群聊优先使用这一字段渲染。 */
        quoteSenderName?: string;
        stickerUrl?: string;      // 表情包图片路径
        diceFace?: number;        // 骰子点数（1-6），气泡翻滚后定格并与全屏动效一致
        pokeSender?: string;      // 拍一拍发起人名字
        pokeTarget?: string;      // 拍一拍目标名字
        contactCardCharacterId?: string;
        contactIntroduction?: boolean;
        contactIntroductionNote?: string;
        contactCardName?: string; // 名片被推荐人名字（渲染时按推荐人同世界实时解析，未建档也可成卡）
        senderName?: string;      // 转账发起人显示名（群聊）
        recipientId?: string;     // 转账收款人角色 ID
        recipientName?: string;   // 转账收款人显示名
        snapshotSource?: { app: string; id: string; chapterId?: string };
        packetClaims?: { recipientId: string; name: string; amount: number; transactionId: string }[];
        claimedBy?: string[];     // 群红包已领取人名列表
        claimedAmounts?: Record<string, number>; // 拼手气红包：每人领取金额
        /** Event-time names bound by Chat (not the model's free-form card text). */
        paymentParties?: { senderId?: string; senderName?: string; recipientId?: string; recipientName?: string; groupName?: string };
        walletTransactionId?: string; // 发送红包/转账时扣款流水
        walletRefundTransactionId?: string; // 被拒收/退回时退款流水
        walletDepositTransactionId?: string; // 领取红包/转账时入账流水
        currency?: WalletCurrency;
        walletExpectedIdentity?: string | null; // In-flight requesting persona, not a model-supplied field.
        currencyUnspecified?: true; // Historical bare-number marker; never default to fiat over an explicit custom preference.
        customCurrencyId?: string; // Untrusted choice; resolved against sender wallet before debit.
        walletCustomMoney?: WalletCustomMoney; // Frozen minor units and bound wallet parties.
        giftSource?: "shopping" | "takeout" | "warehouse";
        shoppingGiftId?: string; // 购物订单中的可送礼物实例 ID
        giftOrderId?: string;    // 礼物来源订单 ID
        giftItemId?: string;     // 礼物来源商品 ID
        giftName?: string;       // 礼物商品名
        giftMerchantLabel?: string; // 礼物来源商家
        giftPriceLabel?: string; // 礼物商品价格
        giftPreviewIcon?: string;// 礼物展示图标
        giftTone?: "ivory" | "mist" | "blush" | "graphite";
        giftDeliveredAt?: string;// 到货时间
        giftSentAt?: string;     // 送出时间
        takeoutOrderId?: string; // 角色在当前单聊为用户下的外卖订单
        takeoutShop?: string;
        takeoutItems?: string;
        takeoutDeliverAt?: string;
        takeoutDestination?: string;
        paymentRequestId?: string; // 代付请求 ID
        shoppingOrderId?: string;  // 代付关联购物订单 ID
        paymentRequestAmountLabel?: string; // 代付金额展示
        paymentRequestItemsText?: string;   // AI 输出的代付商品文本
        paymentRequestItems?: Array<{
            title: string;
            detail: string;
            priceLabel: string;
            quantityLabel: string;
        }>;
        paymentRequestSummary?: string;
        paymentRequesterId?: string;
        paymentRequesterName?: string;
        paymentPayerId?: string;
        paymentPayerName?: string;
        paymentRequestedAt?: string;
        paymentResolvedAt?: string;
        paymentWalletTransactionId?: string;
        claimer?: string;         // 领取/接受动作的执行人名
        owner?: string;           // 领取/接受动作的目标人名（谁发的红包/转账）
        adminAction?: "transfer_owner" | "set_admin" | "unset_admin" | "kick" | "invite" | "mute" | "unmute"; // 群管理操作类型
        adminActorName?: string;  // 群管理操作执行人显示名
        adminTargetName?: string; // 群管理操作目标显示名
        adminMuteMinutes?: number;// 禁言时长（分钟）
        blacklistEvent?: "block" | "unblock"; // 仿真拉黑系统事件类型（私聊：用户拉黑/解除拉黑角色）
        blacklistCharacterName?: string; // 拉黑事件发生时的角色名（用于事件详情与上下文）
        blacklistUserName?: string;      // 拉黑事件发生时的用户名（用于事件详情与上下文）
        receiptAnimationPlayed?: boolean;
        musicTrackId?: string;
        musicDuration?: number;
        musicLastPosition?: number;
        musicTitle?: string;      // 音乐标题
        musicArtist?: string;     // 音乐歌手
        xiaohongshuNoteId?: string;
        xiaohongshuComments?: import("./xiaohongshu-types").XiaohongshuComment[];
        musicCoverUrl?: string;   // 分享时歌曲在 Music App 中的封面
        xiaohongshuAuthor?: string;       // 小红书分享作者
        xiaohongshuTitle?: string;        // 小红书分享标题
        xiaohongshuBody?: string;         // 小红书分享正文
        xiaohongshuDescription?: string;  // 小红书分享图片/视频描述
        xiaohongshuNoteType?: "post" | "video";
        xiaohongshuTags?: string[];
        xiaohongshuImageAssetId?: string;
        xiaohongshuCoverIcon?: string;
        xiaohongshuTone?: string;
        callDuration?: string;    // 通话时长（如 05:23）
        voiceTextExpanded?: boolean; // 本地语音原文展开状态，随消息删除
        voiceTextEdited?: boolean; // 保留单条语音文字的手动修改，不被原始回复投影覆盖
        voiceDuration?: number;   // 语音条时长（秒）
        synthesizedFromText?: string; // 语音条当前音频对应的合成文本
        memoryContent?: string;   // 记忆写入内容
        memoryReason?: string;    // 记忆写入原因
        memoryImportance?: number;// 记忆写入重要性
        memoryRequestStatus?: "pending" | "approved" | "ignored";
        /** 角色发起的线下见面邀请。 */
        meetingInviteStatus?: "pending" | "accepted" | "declined";
        meetingInviteCharacterId?: string;
        meetingInviteCharacterName?: string;
        /** 角色本轮输出的邀请卡片原始字段，交给自定义 HTML 灵活渲染。 */
        meetingInviteRaw?: string;
        meetingInviteTitle?: string;
        meetingInviteDescription?: string;
        meetingInviteAcceptResponse?: string;
        meetingInviteDeclineResponse?: string;
        meetingInviteResolvedAt?: string;
        /** 旧版邀约留下的剧情分线 ID，仅保留存档兼容。 */
        meetingInviteStorySessionId?: string;
        fileType?: "audio" | "image" | "video" | "file";
        fileName?: string;
        fileDuration?: number;
        useReferenceImage?: boolean; // AI photo tag: whether to send the character reference image to the generator
        imageGenerationMediaRef?: string;
        imageGenerationPrompt?: string;
        imageGenerationUsedReference?: boolean;
        imageSource?: "album" | "generated";
        photoLibraryId?: string;
        imageGenerationStatus?: "pending" | "failed" | "generated" | "text";
        imageGenerationError?: string;
        mediaCompressedAt?: string;
        mediaCleanedAt?: string;
        readingChapterTitle?: string;
        readingChapterContent?: string;
        readingBookTitle?: string; // 阅读讨论所属书名，用于 prompt 短期记忆边界
        appId?: string;
        appName?: string;
        appCardTitle?: string;
        twitterPostSnapshot?:import("./twitter-storage").TwitterSnapshot;
        browserVideoSnapshot?:import("./browser-video-share").BrowserVideoSnapshot;
        browserShareOperationId?:string;
        browserShareFollowupId?:string;
        ytbVideoId?:string;
        ytbVideoSnapshot?:import("./ytb-video-storage").VideoSnapshot;
        cityDiarySnapshot?: {id?:string;createdAt?:string;translation?:string;title:string;text:string;handle:string;photos?:string[];photoDescriptions?:string[]};
        snapshotImageUrls?: string[]; // Resolved only on the model-request copy.
        snapshotVisionOmitted?: boolean;
        novelChapterSnapshot?: import("./shared-snapshot").NovelChapterSnapshot;
        weverseReplaySnapshot?: import("./shared-snapshot").WeverseReplaySnapshot;
        appCardBody?: string;
        appCardSummary?: string;
        appCardTone?: string;
        appCardLayout?: Record<string, unknown>;
        appDirectiveId?: string;
        appDirectiveLabel?: string;
        appDirectiveArgs?: string[];
        appDirectiveRaw?: string;
        appSceneId?: string;
        appSceneTag?: string;
        appTags?: string[];
        appHistoryText?: string;
        appHistoryRole?: ChatMessageRole;
        questionBoxSnapshot?: import("./question-box-chat").QuestionBoxSnapshot;
        theqooSnapshot?: import("./theqoo-storage").TheqooPost & { translationMode: import("./theqoo-storage").TheqooTranslationMode };
        avatarRecommendationForCharacterId?: string;
        avatarRecommendationStatus?: "pending" | "accepted" | "declined";
        avatarRecommendationTargetPlatform?: "chat" | "wvs" | "lysn";
    };
    isTyping?: boolean; // temporary flag for UI rendering
    statusPanel?: string; // AI display-only status content from [状态栏] tags
    statusRegionMode?: "custom"; // 该消息生成时会话处于自定义状态栏模式（缺省=原生渲染）
    innerMonologue?: string; // AI inner monologue content from [内心] tags
    reasoningText?: string; // 模型思维链（reasoning/CoT）内容，挂在回复批次的第一条气泡上
    recoveredDraftText?: string; // 已从正文分离的草稿，只在本地思考弹窗展示，不用于提示词或工具协议
    stateValues?: StateValue[]; // parsed character state values from inner monologue
    // 本轮回复实际输出的状态值（未合并历史）。undefined = 旧数据（渲染时回退到 stateValues）；
    // [] = 本轮明确没输出（内心卡片不显示状态面板）。stateValues 仍存合并快照供状态链读取。
    freshStateValues?: StateValue[];
    followUpIndex?: number; // which follow-up round produced this message (1 = first follow-up)
    nativeToolCalls?: NativeToolCallRecord[]; // assistant native function/tool calls for prompt replay
    nativeToolResult?: NativeToolResultRecord; // tool result paired with an assistant native tool call
    nativeToolReasoning?: string; // provider reasoning content required by some tool APIs
    nativeToolOpenRouterReasoningDetails?: unknown[]; // OpenRouter provider-private reasoning state for tool replay
    cloudSync?: {
        source: "weixin-cloud";
        botId?: string;
        externalId?: string;
        direction?: "inbound" | "outbound" | "local";
        syncedAt?: string;
        /** 云端主动回复对应的本地触发消息，用于跨时钟因果排序。 */
        replyAfterLocalMessageId?: string;
    };
    // Group chat fields
    senderCharacterId?: string; // which character sent this assistant message in a group chat
    senderName?: string; // cached display name to avoid repeated lookups
};

export type MeetingInviteCardConfig = {
    mode: "native" | "custom";
    /** 附加到私聊提示词中的邀请输出约定；固定控制标记仍由系统兜底。 */
    contract: string;
    /** 沙盒中运行的 HTML/CSS/JS；可用 window.STATUS_RAW / {{RAW}} 读取卡片数据。 */
    renderHtml: string;
    previewRaw: string;
};

export const DEFAULT_MEETING_INVITE_CONTRACT = [
    "按当前聊天的上下文判断：如果这会儿就能见面，比如角色已经到楼下或在门外等，用户过来就能见到，就在正常回复后顺势附上邀约卡。不需要双方事先约好。只是聊改天见、还在路上，或当下还见不了面时，照常聊，不发卡。",
    "卡片内容必须结合当前语境与人设填写，按下面格式逐行输出：",
    "邀请人=<你的名字>",
    "标题=<你给用户的邀请标题>",
    "说明=<用你的口吻简短写明这次怎么见；只用聊过或已知的时间地点，不重复刚才的聊天正文，也不替用户答应>",
    "同意反应=<用户同意后你会说的话>",
    "拒绝反应=<用户拒绝后你会说的话>",
].join("\n");

export const DEFAULT_MEETING_INVITE_PREVIEW = "邀请人=角色\n标题=想请你见个面\n说明=如果你愿意，我们可以找个合适的时间聊聊\n同意反应=好，我来安排\n拒绝反应=没关系，下次再说\n状态=pending";

export const DEFAULT_MEETING_INVITE_RENDER = `<style>
*{box-sizing:border-box}body{margin:0;background:transparent;color:#47382d;font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}.card{padding:16px;border-radius:16px;background:linear-gradient(145deg,#fffaf2,#fff);border:1px solid rgba(160,120,76,.18);box-shadow:0 8px 24px rgba(82,58,34,.10)}.eyebrow{font-size:10px;letter-spacing:.16em;opacity:.56;margin-bottom:8px}.title{display:block;font-size:15px;line-height:1.45}.desc{margin:7px 0 14px;font-size:12px;opacity:.65}.actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}.actions button{border-radius:10px;padding:9px 8px;font:inherit}.decline{border:1px solid rgba(71,56,45,.16);background:rgba(255,255,255,.72);color:inherit}.accept{border:0;background:#4b4038;color:#fff}.result{font-size:12px;opacity:.72}
</style>
<section class="card"><div class="eyebrow">OFFLINE INVITATION</div><strong id="title" class="title"></strong><p id="desc" class="desc"></p><div id="actions" class="actions"><button class="decline" data-meeting-action="decline">不同意（不要见面）</button><button class="accept" data-meeting-action="accept">同意</button></div><div id="result" class="result" hidden></div></section>
<script>
const data={};for(const line of (window.STATUS_RAW||'').split(/\\n+/)){const i=line.indexOf('=');if(i>0)data[line.slice(0,i).trim()]=line.slice(i+1).trim()}
document.getElementById('title').textContent=data['标题']||((data['邀请人']||'他')+'想邀请你见面，是否同意？');document.getElementById('desc').textContent=data['说明']||'';const status=data['状态']||'pending';if(status!=='pending'){document.getElementById('actions').hidden=true;const result=document.getElementById('result');result.hidden=false;result.textContent=status==='accepted'?(data['同意反应']||'已同意，已切换到聊天线下'):(data['拒绝反应']||'已选择不见面')}
</script>`;

export function resolveMeetingInviteCardConfig(settings?: ChatAppSettings): MeetingInviteCardConfig {
    const raw = settings?.meetingInviteCard;
    return {
        mode: raw?.mode === "custom" ? "custom" : "native",
        contract: typeof raw?.contract === "string" ? raw.contract : DEFAULT_MEETING_INVITE_CONTRACT,
        renderHtml: typeof raw?.renderHtml === "string" ? raw.renderHtml : DEFAULT_MEETING_INVITE_RENDER,
        previewRaw: typeof raw?.previewRaw === "string" ? raw.previewRaw : DEFAULT_MEETING_INVITE_PREVIEW,
    };
}

export type ChatAppSettings = {
    callVisualAppearance?: import('./chat-call-appearance').CallVisualSettings;
    globalAppBackground?: string; // base64 or URL
    /** 私聊内“我的头像”默认值；单独会话头像优先 */
    globalChatUserAvatar?: string;
    globalUserCallAppearance?: string;
    globalUserVoiceConfigId?: string;
    /** 私聊背景默认值；单独会话背景优先 */
    globalChatBackgroundImage?: string;
    globalChatNightBackgroundImage?: string;
    /** 聊天室 CSS 默认值；单独会话 CSS 优先，主页外观 CSS 优先级最低 */
    globalChatCustomCSS?: string;
    /** 全局私聊的邀请见面卡片输出契约与沙盒渲染。 */
    meetingInviteCard?: MeetingInviteCardConfig;
    /** 用户主动开启后，角色才可主动邀请线下见面；默认关闭。 */
    allowCharacterMeetingInvites?: boolean;
    /** 私聊默认传入的最近图片数量；单独会话设置优先 */
    globalVisionImagePromptLimit?: number;
    timeAware?: boolean; // When true, inject timestamps into prompt so AI knows message timing (default: true)
    promptViewerEnabled?: boolean; // When true, show the floating prompt viewer entry
    quickActionEnabled?: boolean;
    errorDiagnosticsEnabled?: boolean; // Opt-in error diagnostics // When true, show the floating quick action entry
    browserNotificationsEnabled?: boolean; // When true, send browser Notification API alerts when page is hidden
    enterToSendEnabled?: boolean; // When true, Enter sends chat input and Shift+Enter inserts a newline
    callVibrationEnabled?: boolean; // 语音/视频来电等待接听时循环振动（默认开；iOS 网页不支持振动则无效果）
    maxToolRounds?: number; // 单条消息的工具循环轮数上限（默认 5；每轮=一次模型请求，轮内调用条数不限）
    /** 全局聊天提示音配置（新消息/发送消息/来电/致电/挂断），在“全局聊天信息”里设置 */
    globalChatSounds?: ChatSoundsConfig;
    floatingDockEnabled?: boolean; // 悬浮球贴边半隐藏收拢模式（默认关）
};

// ── 聊天提示音配置 ────────────────────────────────────────────────

export type ChatSoundKind = "newMessage" | "sendMessage" | "incomingCall" | "outgoingCall" | "hangup";

export type ChatSoundConfig = {
    /** 是否开启该提示音 */
    enabled?: boolean;
    /** 音频来源："file"=用户上传的音频文件（IndexedDB 资产 id）；"url"=音频 URL */
    sourceType?: "file" | "url";
    /** sourceType="file" 时为资产 id；sourceType="url" 时为音频地址 */
    value?: string;
    /** （仅新消息音效）开启后当前正打开该聊天时，角色新消息不播放音效 */
    muteActiveChat?: boolean;
    /** （仅新消息音效）开启后同一角色连续多条消息只播一次音效 */
    notifyOncePerBurst?: boolean;
};

export type ChatSoundsConfig = {
    newMessage?: ChatSoundConfig;
    sendMessage?: ChatSoundConfig;
    incomingCall?: ChatSoundConfig;
    outgoingCall?: ChatSoundConfig;
    hangup?: ChatSoundConfig;
};

/**
 * 提示音配置解析：私聊角色专属（单独会话 sounds）＞ 全局聊天信息（globalChatSounds）。
 * 会话里显式设置的字段（开关 / 音频来源 / 子开关）覆盖全局，其余字段继承全局；
 * “专属开启但没配音频”时沿用全局音频，“专属关闭”则该角色不播这个音。
 */
export function resolveChatSoundConfig(
    kind: ChatSoundKind,
    session: Pick<ChatSession, "sounds"> | null | undefined,
): ChatSoundConfig {
    const merged: ChatSoundConfig = { ...(loadChatAppSettings().globalChatSounds?.[kind] ?? {}) };
    const own = session?.sounds?.[kind];
    if (own) {
        // 只覆盖会话里显式设置的字段；undefined（如“清除音频”后的残留键）不参与覆盖
        for (const [key, value] of Object.entries(own)) {
            if (value !== undefined) (merged as Record<string, unknown>)[key] = value;
        }
    }
    return merged;
}

/** 按 id 从会话缓存取会话（提示音等同步读取路径用；找不到时返回 null）。 */
export function findChatSessionById(sessionId: string): ChatSession | null {
    return loadChatSessions().find(s => s.id === sessionId) ?? null;
}

/** 单条消息工具循环轮数上限（默认 5，夹在 1–20 之间） */
export function getMaxToolRounds(): number {
    const raw = loadChatAppSettings().maxToolRounds;
    if (typeof raw !== "number" || !Number.isFinite(raw)) return 5;
    return Math.max(1, Math.min(20, Math.round(raw)));
}

/** 视觉上下文数量：单独会话 > 全局聊天信息 > 内置默认值，私聊与群聊通用。 */
export function resolveVisionImagePromptLimit(session: Pick<ChatSession, "visionImagePromptLimit" | "visionImagePromptLimitUsesGlobal" | "isGroup"> | null | undefined): number {
    const globalValue = loadChatAppSettings().globalVisionImagePromptLimit;
    if (session?.visionImagePromptLimitUsesGlobal === false) {
        return normalizeVisionImagePromptLimit(session.visionImagePromptLimit);
    }
    return normalizeVisionImagePromptLimit(globalValue ?? (session?.visionImagePromptLimitUsesGlobal === true ? undefined : session?.visionImagePromptLimit));
}

/** 聊天内用户头像：单独会话 > 全局聊天信息 > 用户资料头像，私聊与群聊通用。 */
export function resolveChatUserAvatar(
    session: Pick<ChatSession, "userAvatarOverride" | "isGroup"> | null | undefined,
    identityAvatar?: string | null,
    settings?: ChatAppSettings,
): string {
    return session?.userAvatarOverride || (settings ?? loadChatAppSettings()).globalChatUserAvatar || identityAvatar || "";
}

/** 聊天背景：单独会话 > 全局聊天信息，私聊与群聊通用。 */
export function resolveChatBackgroundImage(session: Pick<ChatSession, "backgroundImage" | "isGroup"> | null | undefined, night = loadChatNightMode(), snapshot?: ChatAppSettings): string {
    if (session?.backgroundImage) return session.backgroundImage;
    const settings = snapshot ?? loadChatAppSettings();
    return (night && settings.globalChatNightBackgroundImage) || settings.globalChatBackgroundImage || "";
}

/** 会话是否开启线上流式生成（默认关；按会话独立控制，单聊/群聊都生效） */
export function isSessionStreamingEnabled(session: Pick<ChatSession, "streamOnline" | "streamOffline"> | null | undefined, online: boolean): boolean {
    if (!session) return false;
    return online ? session.streamOnline === true : session.streamOffline === true;
}

export const CHAT_APP_SETTINGS_UPDATED_EVENT = "chat-app-settings-updated";
export const CHAT_MESSAGE_PUSHED_EVENT = "chat-message-pushed";
export const CHAT_MESSAGES_DELETED_EVENT = "chat-messages-deleted";
export const CHAT_REQUEST_REPLY_EVENT = "chat-request-reply";
/** 长按编辑整批回复后重建消息：携带新消息与编辑后的原文，供云同步回写。 */
export const CHAT_RESPONSE_BATCH_REPLACED_EVENT = "chat-response-batch-replaced";

let _activeChatSessionId: string | null = null;

/** 告诉共享消息层当前真正显示在前台的聊天室，供未读计数统一判断。 */
export function setActiveChatSessionId(sessionId: string | null): void {
    _activeChatSessionId = sessionId;
}

/** 当前显示在前台的聊天室 id（没有打开任何聊天室时为 null）。 */
export function getActiveChatSessionId(): string | null {
    return _activeChatSessionId;
}

export function markChatSessionRead(sessionId: string): void {
    if (isChatWalletSessionCommitBusy(sessionId) || isChatWalletRecoveryRequired()) return;
    const session = _sessionsCache.find(item => item.id === sessionId);
    if (!session || session.unreadCount === 0) return;
    session.unreadCount = 0;
    dbPutSessions([session]);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
    }
}

function resolvePendingAvatarRecommendation(message: ChatMessage): void {
    if (message.role !== "assistant" || !message.rawResponseText) return;

    const session = _sessionsCache.find(item => item.id === message.sessionId);
    if (!session || session.isGroup) return;
    const legacyRecommendation = [..._messagesCache].reverse().find(item =>
        item.sessionId === message.sessionId
        && item.role === "user"
        && item.mediaType === "image"
        && item.mediaData?.avatarRecommendationForCharacterId === session.contactId
        && item.mediaData?.avatarRecommendationStatus === "pending"
        && Boolean(item.mediaUrl),
    );
    const detectedIntent = findUserAvatarChangeIntent(_messagesCache, message.sessionId, session.contactId);
    const recommendation = legacyRecommendation || detectedIntent?.image;
    if (!recommendation) return;
    const targetPlatform = recommendation.mediaData?.avatarRecommendationTargetPlatform
        || inferAvatarRecommendationPlatform(detectedIntent?.intentText || "");

    const { accepted:explicitAccepted,declined:explicitDeclined }=readAvatarDecisionMarkers(message.rawResponseText);
    const inferredDecision = !explicitAccepted && !explicitDeclined
        ? inferAvatarDecisionFromReply(`${message.rawResponseText}\n${message.content}`)
        : null;
    const accepted = explicitAccepted || inferredDecision === "accepted";
    const declined = explicitDeclined || inferredDecision === "declined";
    if (!accepted && !declined) return;

    recommendation.mediaData = {
        ...recommendation.mediaData,
        avatarRecommendationForCharacterId: session.contactId,
        avatarRecommendationStatus: accepted ? "accepted" : "declined",
        avatarRecommendationTargetPlatform: targetPlatform,
    };
    dbPutMessage(recommendation);

    if (accepted && recommendation.mediaUrl) {
        if (targetPlatform === "wvs") {
            // 沿用原本“推荐图 -> 接受 -> 真换头像”的执行链，只把目标平台切到 WVS。
            setWeverseMemberAvatarFromRecommendation(session.contactId, recommendation.mediaUrl, detectedIntent?.intentText);
        } else if (targetPlatform === "lysn") {
            void setLysnAvatarFromRecommendation(session.contactId, recommendation.mediaUrl);
        } else {
            updateChatCharacterProfile(session.contactId, { avatarUrl: recommendation.mediaUrl });
        }
    }

    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("chat-avatar-recommendation-resolved", {
            detail: { sessionId: message.sessionId, accepted },
        }));
    }
}

// ── Media Preview Map ─────────────────────────
const MEDIA_PREVIEW_MAP: Record<string, string> = {
    image: "[图片]", audio: "[语音]", video: "[视频]",
    red_packet: "[红包]", transfer: "[转账]", location: "[位置]",
    poke: "[拍了拍你]", sticker: "[表情]", quote: "[引用]", dice: "[掷骰子]",
    gift: "[礼物]",
    contact_card: "[名片]",
    payment_request: "[代付请求]",
    music: "[音乐]",
    music_share: "[音乐分享]",
    xiaohongshu_note_share: "[小红书分享]",
    app_card: "[应用卡片]",
    tool_notice: "[执行动作]",
    system_instruction: "[系统指令]",
    media_file: "[文件]",
};

export function isReadingDiscussMessage(msg: Pick<ChatMessage, "origin" | "mediaType">): boolean {
    return msg.origin === "reading_discuss" || msg.mediaType === "reading_discuss";
}

export function isSystemInstructionMessage(msg: Pick<ChatMessage, "role" | "mediaType">): boolean {
    return msg.role === "system" && msg.mediaType === "system_instruction";
}

export function getChatMessagePreview(msg: ChatMessage): string {
    if (isReadingDiscussMessage(msg)) return "";
    if (msg.mediaType === "chat_record") return `[聊天记录] ${msg.mediaData?.forwardRecord?.sourceName || "合并转发"}`;

    const userName = (() => { try { return resolveUserIdentity()?.name; } catch { return undefined; } })();
    const toYou = (text: string) => userName ? text.replace(new RegExp(userName, "g"), "你") : text;

    // Retracted: "你/对方撤回了一条消息"
    if (msg.isRetracted) return (msg.role === "user" ? "你" : "对方") + "撤回了一条消息";

    if (msg.mediaType === "tool_result" || msg.mediaType === "tool_call") return "";
    if (msg.mediaType === "quote" && msg.content) return msg.content;
    if (msg.mediaType === "music_notify") return msg.content;
    if (msg.mediaType === "memory_write_request") {
        const status = msg.mediaData?.memoryRequestStatus;
        if (status === "approved") return "[已写入长期记忆]";
        if (status === "ignored") return "[已忽略记忆写入]";
        return "[记忆写入申请]";
    }
    if (isSystemInstructionMessage(msg)) {
        const content = msg.content.trim();
        return content ? `[系统指令] ${content}` : "[系统指令]";
    }

    // Action notifications: show natural language with user name → "你"
    if (msg.mediaType === "accept_red_packet" || msg.mediaType === "decline_red_packet"
        || msg.mediaType === "accept_transfer" || msg.mediaType === "decline_transfer"
        || msg.mediaType === "accept_payment_request" || msg.mediaType === "decline_payment_request"
        || msg.mediaType === "group_admin_notice") {
        return toYou(msg.content);
    }

    // Call messages: stored as assistant/user role, detect by content
    const callInit = msg.content?.match(/\[我向(.+?)发起了((?:语音|视频)通话)\]/);
    if (callInit) {
        if (msg.role === "user") return `你向${callInit[1]}发起了${callInit[2]}`;
        const sess = _sessionsCache.find(s => s.id === msg.sessionId);
        const charName = msg.senderName || (!sess?.isGroup
            ? loadCharacters().find(c => c.id === sess?.contactId)?.name
            : undefined);
        if (sess?.isGroup || callInit[1] === "群聊") {
            return `${charName || "对方"}向群聊发起了${callInit[2]}`;
        }
        return `${charName || "对方"}向你发起了${callInit[2]}`;
    }
    const callHangup = msg.content?.match(/\[我挂断了((?:群?(?:语音|视频))通话)\]/);
    if (callHangup) {
        const dur = msg.mediaData?.callDuration;
        return dur ? `${callHangup[1]} ${dur}` : callHangup[1];
    }
    const callReject = msg.content?.match(/\[我拒绝了((?:群?(?:语音|视频))通话)\]/);
    if (callReject) return `你拒绝了${callReject[1]}`;
    const callCancel = msg.content?.match(/\[我取消了((?:群?(?:语音|视频))通话)\]/);
    if (callCancel) return `你取消了${callCancel[1]}`;

    // Poke: "你 拍了拍 XX" / "XX 拍了拍 你" (no brackets, user name → "你")
    if (msg.mediaType === "poke") {
        const sender = msg.mediaData?.pokeSender || (msg.role === "user" ? "你" : "对方");
        const target = msg.mediaData?.pokeTarget || (msg.role === "user" ? "对方" : "你");
        const dSender = (userName && sender === userName) ? "你" : sender;
        const dTarget = (userName && target === userName) ? "你" : target;
        return `${dSender} 拍了拍 ${dTarget}`;
    }
    if (msg.mediaType === "media_file" && msg.mediaData?.fileType === "image") {
        return msg.mediaData.label ? `[图片] ${msg.mediaData.label}` : "[图片]";
    }
    if (msg.mediaType === "image") {
        const label = msg.mediaData?.label?.trim();
        return label ? `[图片] ${label}` : "[图片]";
    }
    if (msg.mediaType === "app_card") {
        const appName = msg.mediaData?.appName || "APP";
        const title = msg.mediaData?.appCardTitle || msg.mediaData?.appCardSummary || msg.content;
        return title ? `[${appName}] ${title}` : `[${appName}]`;
    }

    if (msg.mediaType === "gift") return `[${chatGiftSourceLabel(msg.mediaData)}]`;
    if (msg.mediaType) return MEDIA_PREVIEW_MAP[msg.mediaType] || `[${msg.mediaType}]`;

    // Silent thought/status: empty content + folded panel → "♥"
    if (!msg.content.trim() && (msg.innerMonologue || msg.statusPanel || msg.reasoningText) && msg.role === "assistant") return "♥";

    // System messages: call messages → clean format, others → user name → "你"
    if (msg.role === "system") {
        const c = msg.content;
        // Call initiation: [我向XX发起了语音通话] → 你/对方发起了语音通话
        const initiate = c.match(/\[我向(.+?)发起了((?:语音|视频)通话)\]/);
        if (initiate) {
            const target = initiate[1];
            if (userName && target === userName) return `对方发起了${initiate[2]}`;
            return `你发起了${initiate[2]}`;
        }
        // Follow-up AI initiated: [我发起了语音通话] → 对方发起了语音通话
        const initNoTarget = c.match(/\[我发起了((?:语音|视频)通话)\]/);
        if (initNoTarget) return `对方发起了${initNoTarget[1]}`;
        // Hangup: [我挂断了语音通话] → 语音通话 05:23 (duration from mediaData or legacy content)
        const hangup = c.match(/\[我挂断了(群?(?:语音|视频)通话)\](?:\(时长\s*(\d+:\d+)\))?/);
        if (hangup) {
            const dur = msg.mediaData?.callDuration || hangup[2];
            return dur ? `${hangup[1]} ${dur}` : hangup[1];
        }
        // Reject: [我拒绝了语音通话] → 你拒绝了语音通话
        const reject = c.match(/\[我拒绝了(群?(?:语音|视频)通话)\]/);
        if (reject) return `你拒绝了${reject[1]}`;
        // Cancel: [我取消了语音通话] → 你取消了语音通话
        const cancel = c.match(/\[我取消了(群?(?:语音|视频)通话)\]/);
        if (cancel) return `你取消了${cancel[1]}`;
        // Other system messages: user name → "你"
        return toYou(c);
    }

    return msg.content;
}

function hasPreviewText(text: string | undefined): boolean {
    return !!text?.trim();
}

function isSessionPreviewCandidate(msg: ChatMessage): boolean {
    if (isReadingDiscussMessage(msg)) return false;
    if (msg.mediaType === "tool_result" || msg.mediaType === "tool_call") return false;
    if (msg.mediaType === "tool_notice") return false;
    if (msg.mediaType === "memory_write_request") return false;
    if (msg.role === "tool") return false;
    if (msg.nativeToolCalls?.length && !hasPreviewText(msg.content)) return false;

    if (msg.isRetracted) return true;
    if (msg.mediaType) return true;
    if (hasPreviewText(msg.content)) return true;
    if (hasPreviewText(msg.statusPanel) || hasPreviewText(msg.innerMonologue) || hasPreviewText(msg.reasoningText)) return true;

    return false;
}

function getStableMessageOrder(msg: ChatMessage): number | null {
    return typeof msg.order === "number" && Number.isFinite(msg.order) ? msg.order : null;
}

function getMessageTimeValue(msg: Pick<ChatMessage, "createdAt">): number {
    const value = new Date(msg.createdAt).getTime();
    return Number.isFinite(value) ? value : 0;
}

export function compareChatMessages(a: ChatMessage, b: ChatMessage): number {
    const aOrder = getStableMessageOrder(a);
    const bOrder = getStableMessageOrder(b);
    if (aOrder !== null && bOrder !== null && aOrder !== bOrder) {
        return aOrder - bOrder;
    }

    const timeDiff = getMessageTimeValue(a) - getMessageTimeValue(b);
    if (timeDiff !== 0) return timeDiff;

    if (aOrder !== null && bOrder === null) return -1;
    if (aOrder === null && bOrder !== null) return 1;
    return a.id.localeCompare(b.id);
}

// The flat array retains storage order. Bulk writes replace it; in-place writes
// below update the index or discard it before the next read.
let indexedMessages: ChatMessage[] | undefined;
type MessageBucket = { rows: ChatMessage[]; sorted?: ChatMessage[] };
const messagesBySession = new Map<string, MessageBucket>();
const paymentDebitsById = new Map<string, Set<ChatMessage>>();

function paymentDebitId(message: ChatMessage): string | undefined {
    return message.mediaType === "transfer" || message.mediaType === "red_packet" ? message.mediaData?.walletTransactionId : undefined;
}

function indexPaymentDebit(message: ChatMessage) {
    const id = paymentDebitId(message);
    if (!id) return;
    const bucket = paymentDebitsById.get(id) || new Set<ChatMessage>();
    bucket.add(message);
    paymentDebitsById.set(id, bucket);
}

function indexMessage(message: ChatMessage) {
    indexPaymentDebit(message);
    const bucket = messagesBySession.get(message.sessionId);
    if (!bucket) {
        messagesBySession.set(message.sessionId, { rows: [message] });
        return;
    }
    bucket.rows.push(message);
    bucket.sorted = undefined;
}

function appendCachedMessage(message: ChatMessage) {
    _messagesCache.push(message);
    if (indexedMessages === _messagesCache) indexMessage(message);
}

function replaceCachedMessage(index: number, message: ChatMessage) {
    const previous = _messagesCache[index];
    _messagesCache[index] = message;
    if (indexedMessages !== _messagesCache) return;
    const bucket = messagesBySession.get(previous.sessionId);
    const offset = bucket?.rows.indexOf(previous) ?? -1;
    if (bucket && offset >= 0 && previous.sessionId === message.sessionId) {
        const oldDebit = paymentDebitId(previous);
        if (oldDebit) {
            const oldBucket = paymentDebitsById.get(oldDebit);
            oldBucket?.delete(previous);
            if (!oldBucket?.size) paymentDebitsById.delete(oldDebit);
        }
        indexPaymentDebit(message);
        bucket.rows[offset] = message;
        bucket.sorted = undefined;
    } else {
        indexedMessages = undefined;
    }
}

function ensureChatMessageIndex() {
    if (indexedMessages !== _messagesCache) {
        messagesBySession.clear();
        paymentDebitsById.clear();
        for (const message of _messagesCache) indexMessage(message);
        indexedMessages = _messagesCache;
    }
}

function sessionMessageBucket(sessionId: string): MessageBucket | undefined {
    ensureChatMessageIndex();
    return messagesBySession.get(sessionId);
}

function getSortedSessionMessages(sessionId: string): readonly ChatMessage[] {
    const bucket = sessionMessageBucket(sessionId);
    if (!bucket) return [];
    // Always start from storage order, including old saves with mixed/missing order fields.
    return bucket.sorted ??= bucket.rows.slice().sort(compareChatMessages);
}

function getNextMessageOrder(sessionId: string): number {
    let maxOrder = -1;
    for (const msg of sessionMessageBucket(sessionId)?.rows ?? []) {
        const order = getStableMessageOrder(msg);
        if (order !== null && order > maxOrder) maxOrder = order;
    }
    return maxOrder + 1;
}

function reindexSessionMessageOrders(sessionId: string): void {
    const ordered = getSortedSessionMessages(sessionId);
    const changed = new Map<string, ChatMessage>();

    ordered.forEach((msg, index) => {
        if (msg.order === index) return;
        changed.set(msg.id, { ...msg, order: index });
    });

    if (changed.size === 0) return;
    _messagesCache = _messagesCache.map(msg => changed.get(msg.id) || msg);
    dbPutMessages([...changed.values()]);
}

export function reindexSessionMessageOrdersByTime(sessionId: string): void {
    assertChatWalletSessionWritable(sessionId);
    const ordered = _loadAllMessages()
        .filter(m => m.sessionId === sessionId)
        .sort((a, b) => {
            const timeDiff = getMessageTimeValue(a) - getMessageTimeValue(b);
            if (timeDiff !== 0) return timeDiff;
            return a.id.localeCompare(b.id);
        });
    const changed = new Map<string, ChatMessage>();

    ordered.forEach((msg, index) => {
        if (msg.order === index) return;
        changed.set(msg.id, { ...msg, order: index });
    });

    if (changed.size > 0) {
        _messagesCache = _messagesCache.map(msg => changed.get(msg.id) || msg);
        dbPutMessages([...changed.values()]);
    }

    const lastMsg = getLastVisibleSessionMessage(sessionId);
    const sessions = loadChatSessions();
    const sessIdx = sessions.findIndex(s => s.id === sessionId);
    if (sessIdx !== -1 && lastMsg) {
        sessions[sessIdx].lastMessageId = lastMsg.id;
        sessions[sessIdx].lastMessagePreview = getChatMessagePreview(lastMsg);
        sessions[sessIdx].updatedAt = lastMsg.createdAt;
        saveChatSessions(sessions);
    }
}

export function getLastVisibleSessionMessage(sessionId: string): ChatMessage | null {
    const messages = getSortedSessionMessages(sessionId);
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        const msg = messages[i];
        if (!isSessionPreviewCandidate(msg)) continue;
        return msg;
    }
    return null;
}

// ── Storage Keys (settings & follow-up stay in localStorage) ──
const SETTINGS_KEY = "ai_phone_chat_settings_v1";
const DEFAULT_CHAT_APP_SETTINGS: ChatAppSettings = {
    timeAware: true,
    promptViewerEnabled: false,
    quickActionEnabled: false,
    enterToSendEnabled: false,
    floatingDockEnabled: false,
    allowCharacterMeetingInvites: false,
};

// ── In-Memory Caches (hydrated from IndexedDB on startup) ──────────
let _contactsCache: ChatContact[] = [];
let _sessionsCache: ChatSession[] = [];
let _messagesCache: ChatMessage[] = [];
let _hydrated = false;
let _hydratePromise: Promise<void> | null = null;

type NormalizedList<T> = { items: T[]; changed: boolean };
type NormalizedSessionList = NormalizedList<ChatSession> & { redirects: Map<string, string> };

function parseIsoTime(value: string | undefined): number {
    if (!value) return 0;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
}

function isPreferredContact(candidate: ChatContact, current: ChatContact): boolean {
    const candidateTime = parseIsoTime(candidate.addedAt);
    const currentTime = parseIsoTime(current.addedAt);
    if (candidateTime !== currentTime) return candidateTime > currentTime;
    return candidate.id.localeCompare(current.id) > 0;
}

function normalizeChatContacts(contacts: ChatContact[]): NormalizedList<ChatContact> {
    const normalized: ChatContact[] = [];
    const indexByCharacter = new Map<string, number>();
    let changed = false;

    for (const contact of contacts) {
        const characterId = contact.characterId?.trim();
        if (!contact.id || !characterId) {
            changed = true;
            continue;
        }
        const item = characterId === contact.characterId ? contact : { ...contact, characterId };
        const existingIndex = indexByCharacter.get(characterId);
        if (existingIndex === undefined) {
            indexByCharacter.set(characterId, normalized.length);
            normalized.push(item);
            if (item !== contact) changed = true;
            continue;
        }

        changed = true;
        if (isPreferredContact(item, normalized[existingIndex])) {
            normalized[existingIndex] = item;
        }
    }

    return { items: normalized, changed };
}

function getSessionActivityTime(session: ChatSession): number {
    const lastVisible = getLastVisibleSessionMessage(session.id);
    return Math.max(parseIsoTime(lastVisible?.createdAt), parseIsoTime(session.updatedAt));
}

function isPreferredSession(candidate: ChatSession, current: ChatSession): boolean {
    const candidateActivity = getSessionActivityTime(candidate);
    const currentActivity = getSessionActivityTime(current);
    if (candidateActivity !== currentActivity) return candidateActivity > currentActivity;

    const candidateUpdated = parseIsoTime(candidate.updatedAt);
    const currentUpdated = parseIsoTime(current.updatedAt);
    if (candidateUpdated !== currentUpdated) return candidateUpdated > currentUpdated;

    return candidate.id.localeCompare(current.id) > 0;
}

function normalizeChatSessions(sessions: ChatSession[]): NormalizedSessionList {
    const byId = new Map<string, ChatSession>();
    const idOrder: string[] = [];
    const redirects = new Map<string, string>();
    let changed = false;

    for (const session of sessions) {
        const id = session.id?.trim();
        const contactId = session.contactId?.trim();
        if (!id || !contactId) {
            changed = true;
            continue;
        }
        const item = id === session.id && contactId === session.contactId
            ? session
            : { ...session, id, contactId };
        const existing = byId.get(id);
        if (!existing) {
            byId.set(id, item);
            idOrder.push(id);
            if (item !== session) changed = true;
            continue;
        }

        changed = true;
        if (isPreferredSession(item, existing)) {
            byId.set(id, item);
        }
    }

    const normalized: ChatSession[] = [];
    const privateIndexByContact = new Map<string, number>();

    for (const id of idOrder) {
        const session = byId.get(id);
        if (!session) continue;
        if (session.isGroup) {
            normalized.push(session);
            continue;
        }

        const existingIndex = privateIndexByContact.get(session.contactId);
        if (existingIndex === undefined) {
            privateIndexByContact.set(session.contactId, normalized.length);
            normalized.push(session);
            continue;
        }

        changed = true;
        if (isPreferredSession(session, normalized[existingIndex])) {
            const previous = normalized[existingIndex];
            if (previous.id !== session.id) redirects.set(previous.id, session.id);
            normalized[existingIndex] = session;
        } else if (session.id !== normalized[existingIndex].id) {
            redirects.set(session.id, normalized[existingIndex].id);
        }
    }

    return { items: normalized, changed, redirects };
}

// ── 用户主动删除的好友（墓碑）────────────────────────
// 删好友是「删联系人、留会话」——会话留着，重新加回来才能接上历史记录。
// 但下面的 restoreContactsForPrivateSessions 是条数据抢救逻辑：它看到
// 「有会话却没联系人」就认定联系人表丢了，照着会话把联系人重建回来，
// 于是刚删掉的好友立刻复活。这里把用户的主动删除记一笔，让抢救逻辑跳过
// 它们；重新加好友时 addChatContact 会自动销掉墓碑。
const REMOVED_CONTACTS_KEY = "ai_phone_removed_contacts_v1";
registerKvMigration(REMOVED_CONTACTS_KEY);

function loadRemovedContactIds(): Set<string> {
    if (typeof window === "undefined") return new Set<string>();
    try {
        const raw = kvGet(REMOVED_CONTACTS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        const ids: string[] = Array.isArray(parsed) ? parsed.filter((id: unknown): id is string => typeof id === "string" && !!id) : [];
        return new Set<string>(ids);
    } catch {
        return new Set<string>();
    }
}

function saveRemovedContactIds(ids: Set<string>): void {
    if (typeof window === "undefined") return;
    kvSet(REMOVED_CONTACTS_KEY, JSON.stringify([...ids]));
}

function markContactRemoved(characterId: string): void {
    if (!characterId) return;
    const ids = loadRemovedContactIds();
    if (ids.has(characterId)) return;
    ids.add(characterId);
    saveRemovedContactIds(ids);
}

function unmarkContactRemoved(characterId: string): void {
    if (!characterId) return;
    const ids = loadRemovedContactIds();
    if (!ids.delete(characterId)) return;
    saveRemovedContactIds(ids);
}

function restoreContactsForPrivateSessions(contacts: ChatContact[], sessions: ChatSession[]): NormalizedList<ChatContact> {
    if (contacts.length >= sessions.length) return { items: contacts, changed: false };
    const characterIds = new Set(loadCharacters().map(character => character.id));
    const removedByUser = loadRemovedContactIds();
    const privateSessionsWithMessages = sessions.filter(session =>
        !session.isGroup
        && session.contactId
        && characterIds.has(session.contactId)
        && !removedByUser.has(session.contactId)
        && Boolean(getLastVisibleSessionMessage(session.id))
    );
    if (privateSessionsWithMessages.length === 0 || contacts.length >= privateSessionsWithMessages.length) {
        return { items: contacts, changed: false };
    }
    if (contacts.length > 0 && contacts.length > Math.floor(privateSessionsWithMessages.length / 2)) {
        return { items: contacts, changed: false };
    }

    const contactIds = new Set(contacts.map(contact => contact.characterId));
    const restored: ChatContact[] = [...contacts];
    let changed = false;

    for (const session of privateSessionsWithMessages) {
        if (contactIds.has(session.contactId)) continue;
        const safeId = session.contactId.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 80) || Date.now().toString(36);
        restored.push({
            id: `contact_recovered_${safeId}`,
            characterId: session.contactId,
            addedAt: session.updatedAt || new Date().toISOString(),
        });
        contactIds.add(session.contactId);
        changed = true;
    }

    const normalized = normalizeChatContacts(restored);
    return { items: normalized.items, changed: changed || normalized.changed };
}

function redirectMessagesToPreferredSessions(redirects: Map<string, string>): number {
    if (redirects.size === 0) return 0;
    const affectedSessionIds = new Set<string>();
    const changedMessages: ChatMessage[] = [];

    _messagesCache = _messagesCache.map(message => {
        const nextSessionId = redirects.get(message.sessionId);
        if (!nextSessionId || nextSessionId === message.sessionId) return message;
        affectedSessionIds.add(nextSessionId);
        const updated = { ...message, sessionId: nextSessionId };
        changedMessages.push(updated);
        return updated;
    });

    if (changedMessages.length === 0) return 0;
    dbPutMessages(changedMessages);
    affectedSessionIds.forEach(reindexSessionMessageOrders);
    return changedMessages.length;
}

function normalizeLegacyTextToolHistory(messages: ChatMessage[]): {
    items: ChatMessage[];
    changedMessages: ChatMessage[];
} {
    const byId = new Map(messages.map(message => [message.id, message]));
    const changed = new Map<string, ChatMessage>();
    const added: ChatMessage[] = [];
    const sorted = [...messages].sort(compareChatMessages);

    for (const original of sorted) {
        const current = byId.get(original.id) || original;

        if (current.role === "user" && current.mediaType === "tool_result" && !current.nativeToolResult) {
            const normalized = { ...current, role: "tool" as const };
            byId.set(current.id, normalized);
            changed.set(current.id, normalized);
            continue;
        }

        if (current.role !== "assistant" || current.mediaType !== "tool_result" || current.nativeToolResult) continue;
        const directiveText = extractTextToolDirectiveText(current.content);
        if (!directiveText) continue;

        const currentTime = parseIsoTime(current.createdAt);
        const candidateCopies = sorted
            .map(message => byId.get(message.id) || message)
            .filter(message => {
                if (
                    message.sessionId !== current.sessionId
                    || message.role !== "assistant"
                    || message.mediaType !== "tool_notice"
                    || !message.rawResponseText
                ) return false;
                if (message.rawResponseText === current.content) return true;
                const copyTime = parseIsoTime(message.createdAt);
                return Math.abs(copyTime - currentTime) < 60_000
                    && extractTextToolDirectiveText(message.rawResponseText) === directiveText;
            });
        const copyGroups = new Map<string, ChatMessage[]>();
        for (const copy of candidateCopies) {
            if (!copy.responseBatchId) continue;
            const group = copyGroups.get(copy.responseBatchId) || [];
            group.push(copy);
            copyGroups.set(copy.responseBatchId, group);
        }
        const currentOrder = getStableMessageOrder(current);
        const matchingCopies = [...copyGroups.values()].sort((left, right) => {
            const score = (group: ChatMessage[]) => Math.min(...group.map(copy => {
                const copyOrder = getStableMessageOrder(copy);
                if (currentOrder !== null && copyOrder !== null) {
                    return copyOrder >= currentOrder
                        ? copyOrder - currentOrder
                        : 1_000_000 + currentOrder - copyOrder;
                }
                return Math.abs(parseIsoTime(copy.createdAt) - currentTime);
            }));
            return score(left) - score(right);
        })[0] || [];

        const responseBatchId = matchingCopies[0]?.responseBatchId || current.responseBatchId || createResponseBatchId();
        const copyOrders = matchingCopies
            .map(message => getStableMessageOrder(message))
            .filter((order): order is number => order !== null);
        const nextOrder = copyOrders.length > 0
            ? Math.max(...copyOrders) + 0.0001
            : current.order;
        const normalizedCall: ChatMessage = {
            ...current,
            content: directiveText,
            mediaType: "tool_call",
            responseBatchId,
            rawResponseText: undefined,
            order: nextOrder,
        };
        byId.set(current.id, normalizedCall);
        changed.set(current.id, normalizedCall);

        for (const copy of matchingCopies) {
            const normalizedCopy: ChatMessage = {
                ...copy,
                mediaType: undefined,
                responseBatchId,
            };
            byId.set(copy.id, normalizedCopy);
            changed.set(copy.id, normalizedCopy);
        }
    }

    for (const original of sorted) {
        const current = byId.get(original.id) || original;
        if (
            current.role !== "assistant"
            || current.mediaType !== "tool_notice"
            || !current.rawResponseText
            || !current.responseBatchId
        ) continue;
        const directiveText = extractTextToolDirectiveText(current.rawResponseText);
        if (!directiveText) continue;

        const batchCopies = sorted
            .map(message => byId.get(message.id) || message)
            .filter(message =>
                message.sessionId === current.sessionId
                && message.responseBatchId === current.responseBatchId
                && message.role === "assistant"
                && message.mediaType === "tool_notice"
            );
        for (const copy of batchCopies) {
            const normalizedCopy: ChatMessage = { ...copy, mediaType: undefined };
            byId.set(copy.id, normalizedCopy);
            changed.set(copy.id, normalizedCopy);
        }

        const copyOrders = batchCopies
            .map(message => getStableMessageOrder(message))
            .filter((order): order is number => order !== null);
        const toolCall: ChatMessage = {
            id: createMessageId(),
            sessionId: current.sessionId,
            role: "assistant",
            content: directiveText,
            status: current.status,
            createdAt: current.createdAt,
            order: copyOrders.length > 0 ? Math.max(...copyOrders) + 0.0001 : current.order,
            responseBatchId: current.responseBatchId,
            responseRoundId: current.responseRoundId,
            editableResponseText: current.editableResponseText,
            mediaType: "tool_call",
            senderCharacterId: current.senderCharacterId,
            senderName: current.senderName,
        };
        added.push(toolCall);
        byId.set(toolCall.id, toolCall);
        changed.set(toolCall.id, toolCall);
    }

    return {
        items: [...messages.map(message => byId.get(message.id) || message), ...added],
        changedMessages: [...changed.values()],
    };
}

function refreshSessionPreviewMetadata(sessions: ChatSession[]): NormalizedList<ChatSession> {
    let changed = false;
    const items = sessions.map(session => {
        const lastMsg = getLastVisibleSessionMessage(session.id);
        const nextLastMessageId = lastMsg?.id;
        const nextPreview = lastMsg ? getChatMessagePreview(lastMsg) : "";
        const nextUpdatedAt = lastMsg?.createdAt || session.updatedAt;
        if (
            session.lastMessageId === nextLastMessageId
            && (session.lastMessagePreview || "") === nextPreview
            && session.updatedAt === nextUpdatedAt
        ) {
            return session;
        }
        changed = true;
        return {
            ...session,
            lastMessageId: nextLastMessageId,
            lastMessagePreview: nextPreview,
            updatedAt: nextUpdatedAt,
        };
    });
    return { items, changed };
}

/**
 * Hydrate in-memory caches from IndexedDB. Must be awaited once at app startup
 * before any chat data is accessed. Concurrent calls share the same promise;
 * a failed attempt allows the next call to retry.
 */
export function hydrateChatStorage(): Promise<void> {
    if (_hydrated || typeof window === "undefined") return Promise.resolve();
    if (_hydratePromise) return _hydratePromise;
    _hydratePromise = initChatDb().then(data => {
        const normalizedToolHistory = normalizeLegacyTextToolHistory(data.messages);
        _messagesCache = normalizedToolHistory.items;
        if (normalizedToolHistory.changedMessages.length > 0) {
            dbPutMessages(normalizedToolHistory.changedMessages);
        }
        let normalizedContacts = normalizeChatContacts(data.contacts);
        const normalizedSessions = normalizeChatSessions(data.sessions);
        const redirectedMessages = redirectMessagesToPreferredSessions(normalizedSessions.redirects);
        const refreshedSessions = refreshSessionPreviewMetadata(normalizedSessions.items);
        normalizedContacts = restoreContactsForPrivateSessions(normalizedContacts.items, normalizedSessions.items);
        _contactsCache = normalizedContacts.items;
        _sessionsCache = refreshedSessions.items;
        if (normalizedContacts.changed) dbReplaceContacts(normalizedContacts.items);
        if (normalizedSessions.changed || redirectedMessages > 0 || refreshedSessions.changed) dbReplaceSessions(refreshedSessions.items);
        _hydrated = true;
    }).catch(err => {
        console.warn("[ChatStorage] hydration failed, will retry on next call:", err);
        _hydratePromise = null;
    });
    return _hydratePromise;
}

export function isChatStorageHydrated(): boolean {
    return _hydrated;
}

function _loadAllMessages(): ChatMessage[] {
    return _messagesCache;
}

// ── CRUD for Contacts ─────────────────────────
export function loadChatContacts(): ChatContact[] {
    let normalized = normalizeChatContacts(_contactsCache);
    normalized = restoreContactsForPrivateSessions(normalized.items, _sessionsCache);
    if (normalized.changed) {
        _contactsCache = normalized.items;
        if (_hydrated && typeof window !== "undefined") dbReplaceContacts(normalized.items);
    }
    return _contactsCache;
}

export function saveChatContacts(contacts: ChatContact[]) {
    const normalized = normalizeChatContacts(contacts);
    _contactsCache = normalized.items;
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("chat-contacts-updated"));
    if (!_hydrated && typeof window !== "undefined") {
        console.warn("[ChatStorage] saveChatContacts before hydration; using additive write to avoid replacing existing contacts.");
        dbPutContacts(normalized.items);
        return;
    }
    dbReplaceContacts(normalized.items);
}

export function addChatContact(characterId: string): ChatContact | null {
    // 任何一条"重新加上好友"的路径都会走到这里（通过好友申请、搜索添加、
    // 后台引擎重新建联系），统一在这里解除删除状态，不会漏。
    unmarkContactRemoved(characterId);
    const contacts = loadChatContacts();
    if (contacts.find(c => c.characterId === characterId)) return null; // already exists

    const newContact: ChatContact = {
        id: `contact_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        characterId,
        addedAt: new Date().toISOString()
    };
    saveChatContacts([...contacts, newContact]);
    return newContact;
}

export function removeChatContact(characterId: string) {
    const contacts = loadChatContacts();
    saveChatContacts(contacts.filter(c => c.characterId !== characterId));
    markContactRemoved(characterId);
}

// ── CRUD for Sessions ─────────────────────────
// Hydration and saves already normalize these lists. Background lookups need
// identities only, never refreshed previews (which sort the message history).
export function getChatDirectory() {
    return { sessions: _sessionsCache, contacts: _contactsCache };
}

export function loadChatSessions(): ChatSession[] {
    // Cache still contains the original reply until wallet settlement completes.
    // Do not refresh/persist preview metadata from that transitional snapshot.
    if (committingWalletSessions.size || isChatWalletRecoveryRequired()) return _sessionsCache;
    const normalized = normalizeChatSessions(_sessionsCache);
    const redirectedMessages = redirectMessagesToPreferredSessions(normalized.redirects);
    const refreshed = refreshSessionPreviewMetadata(normalized.items);
    if (normalized.changed || redirectedMessages > 0 || refreshed.changed) {
        _sessionsCache = refreshed.items;
        if (_hydrated && typeof window !== "undefined") dbReplaceSessions(refreshed.items);
    }
    return _sessionsCache;
}

export function saveChatSessions(sessions: ChatSession[]) {
    assertChatWalletRecoverySafe();
    if (committingWalletSessions.size) {
        for (const [id, locked] of committingWalletSessions) {
            if (!sameChatValue(sessions.find(row => row.id === id), locked)) {
                _sessionsCache = _sessionsCache.map(row => row.id === id ? locked : row);
                throw new Error("正在保存重回和钱包流水，请稍后修改会话。");
            }
        }
    }
    const normalized = normalizeChatSessions(sessions);
    for (const [from, to] of normalized.redirects) {
        assertChatWalletSessionWritable(from); assertChatWalletSessionWritable(to);
    }
    const redirectedMessages = redirectMessagesToPreferredSessions(normalized.redirects);
    const refreshed = refreshSessionPreviewMetadata(normalized.items);
    const protectedIds = [...committingWalletSessions.keys()];
    const writable = refreshed.items.filter(row => !committingWalletSessions.has(row.id));
    _sessionsCache = refreshed.items.map(row => committingWalletSessions.get(row.id) || row);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("chat-sessions-updated"));
    if (!_hydrated && typeof window !== "undefined") {
        console.warn("[ChatStorage] saveChatSessions before hydration; using additive write to avoid replacing existing sessions.");
        dbPutSessions(writable);
        return;
    }
    if (normalized.changed || redirectedMessages > 0 || refreshed.changed) dbReplaceSessions(writable, protectedIds);
    else dbPutSessions(writable);
}

export function createOrGetSession(contactId: string): ChatSession {
    const sessions = loadChatSessions();
    const existing = sessions.find(s => s.contactId === contactId);
    if (existing) return existing;

    const newSession: ChatSession = {
        id: `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        contactId,
        unreadCount: 0,
        updatedAt: new Date().toISOString(),
        isPinned: false,
        bilingualTranslationEnabled: true,
        collapseBilingualTranslation: true,
    };
    saveChatSessions([newSession, ...sessions]); // Prepend new session
    return newSession;
}

export function createGroupSession(groupName: string, participantIds: string[], options?: { isSpectator?: boolean }): ChatSession {
    const sessions = loadChatSessions();
    const isSpectator = options?.isSpectator === true;
    const newSession: ChatSession = {
        id: `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        contactId: `group_${Date.now()}`, // synthetic contactId for group
        unreadCount: 0,
        updatedAt: new Date().toISOString(),
        isPinned: false,
        bilingualTranslationEnabled: true,
        collapseBilingualTranslation: true,
        visionImagePromptLimit: DEFAULT_VISION_IMAGE_PROMPT_LIMIT,
        isGroup: true,
        groupName,
        participantIds,
        // 围观群用户不在群内，群主落在第一位成员头上
        groupOwnerId: isSpectator ? participantIds[0] : "self",
        ...(isSpectator ? { isSpectator: true } : {}),
    };
    saveChatSessions([newSession, ...sessions]);
    return newSession;
}

export function deleteChatSession(sessionId: string) {
    assertChatWalletSessionWritable(sessionId);
    assertChatSessionCanRemovePendingPayments(sessionId);
    const sessions = loadChatSessions();
    const filtered = sessions.filter(s => s.id !== sessionId);
    saveChatSessions(filtered);
    dbDeleteSession(sessionId);
    clearChatSessionMessages(sessionId); // Cleanup associated messages
}

// 把一个会话的全部消息挪到另一个会话名下（重复会话合并用）。
// 两边的 order 序号各自从 0 起，直接混排会串位，挪完后按时间重排目标会话。
export function reassignChatSessionMessages(fromSessionId: string, toSessionId: string): number {
    assertChatWalletSessionWritable(fromSessionId);
    assertChatWalletSessionWritable(toSessionId);
    if (fromSessionId === toSessionId) return 0;
    const changed: ChatMessage[] = [];
    _messagesCache = _messagesCache.map(message => {
        if (message.sessionId !== fromSessionId) return message;
        const updated = { ...message, sessionId: toSessionId };
        changed.push(updated);
        return updated;
    });
    if (changed.length === 0) return 0;
    dbPutMessages(changed);
    reindexSessionMessageOrdersByTime(toSessionId);
    return changed.length;
}

// ── CRUD for Messages ─────────────────────────
// The idle scheduler only needs the anchor, not a sorted copy of the conversation.
export function latestUserMessageAt(sessionId: string): number | undefined {
    let latest: ChatMessage | undefined;
    for (const message of _messagesCache) {
        if (message.sessionId !== sessionId || message.role !== "user") continue;
        if (!latest || compareChatMessages(latest, message) < 0) latest = message;
    }
    const at = latest && Date.parse(latest.createdAt);
    return Number.isFinite(at) ? at : undefined;
}

export function loadChatMessages(sessionId: string, limit?: number): ChatMessage[] {
    const all = getSortedSessionMessages(sessionId);
    if (limit && limit < all.length) return all.slice(-limit);
    // Callers may sort, reverse or splice the result.
    return all.slice();
}

function createMessageId(): string {
    return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Check the destination currency when the location clearly names a country or city. */
function takeoutCurrencyForLocation(location: string): string | undefined {
    const value = location.toLowerCase();
    const regions: Array<[RegExp, string]> = [
        [/香港|hong kong/, "HKD"], [/台湾|台北|taiwan|taipei/, "TWD"],
        [/中国|大陆|北京|上海|广州|深圳|成都|杭州|china|beijing|shanghai/, "CNY"],
        [/韩国|首尔|釜山|仁川|korea|seoul|busan/, "KRW"],
        [/日本|东京|大阪|京都|japan|tokyo|osaka/, "JPY"],
        [/美国|纽约|洛杉矶|旧金山|usa|united states|new york|los angeles/, "USD"],
        [/澳大利亚|悉尼|墨尔本|australia|sydney|melbourne/, "AUD"],
        [/法国|德国|意大利|西班牙|巴黎|柏林|euro|france|germany|paris|berlin/, "EUR"],
    ];
    return regions.find(([pattern]) => pattern.test(value))?.[1];
}

export function createResponseBatchId(): string {
    return `resp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createResponseRoundId(): string {
    return `round_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createToolExecutionId(): string {
    return `toolrun_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

type ChatMessageDraft = Omit<ChatMessage, "id" | "createdAt" | "status"> & {
    status?: ChatMessageStatus;
    createdAt?: string;
};

function prepareChatMessage(msg: ChatMessageDraft, order: number, history?: readonly ChatMessage[], historical = false): { message: ChatMessage; discard?: true } {
    let newMsg: ChatMessage = {
        ...(msg.mediaType === "quote" ? withoutFaceActionQuote(msg, history ?? getSortedSessionMessages(msg.sessionId)) : msg),
        id: createMessageId(),
        createdAt: msg.createdAt || new Date().toISOString(),
        order,
        status: msg.status || "sent"
    };

    if (newMsg.role === "user" && !newMsg.mediaData?.userIdentityId) {
        const session = loadChatSessions().find(s => s.id === newMsg.sessionId);
        const identity = session ? resolveUserIdentity(session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat") : null;
        if (identity) newMsg.mediaData = {...newMsg.mediaData, userIdentityId: identity.id};
    }
    if (!historical) {
        const lettersResult = currentLetters()?.beforePersist({ message: newMsg });
        if (lettersResult?.lettersSuperseded) throw new TimeLettersReplyRejectedError();
        newMsg = lettersResult?.message ?? newMsg;
        // 聊天插件织入点：消息落库前同步改写（全部消息路径都会经过这里）
        const pluginResult = runChatPluginTransformSync("message.beforePersist", { message: newMsg });
        if (pluginResult.message && typeof pluginResult.message === "object" && pluginResult.message.id === newMsg.id) {
            newMsg = pluginResult.message;
        }
    }

    // 仿真拉黑（私聊）：用户把角色拉黑后，角色发出去的消息会被用户拒收——
    // 角色消息标记 rejected（界面上显示仿微信红色感叹号 + 拒收提示）；
    // 用户自己发的消息正常送达，不带任何标记。统一在这里处理，
    // 聊天页生成、后台兜底回复、follow-up 等所有落库路径全覆盖。
    if (!historical && newMsg.role === "assistant") {
        const sessionForBlock = _sessionsCache.find(s => s.id === newMsg.sessionId);
        if (sessionForBlock && !sessionForBlock.isGroup && sessionForBlock.isBlacklisted) {
            newMsg.status = "rejected";
        }
    }

    // A character may order food only in an enabled private chat with both locations set.
    const paymentSession = _sessionsCache.find(item => item.id === newMsg.sessionId);
    if (newMsg.role === "assistant" && newMsg.mediaType === "gift" && newMsg.mediaData?.takeoutOrderId
        && (paymentSession?.isGroup || !paymentSession?.allowCharacterTakeout
            || !paymentSession?.userTakeoutLocation?.trim() || !paymentSession?.characterTakeoutLocation?.trim())) {
        newMsg.content = "外卖订单未生成：此聊天尚未开启角色点外卖并设置双方位置。";
        newMsg.mediaType = undefined;
        newMsg.mediaData = undefined;
    }
    if (newMsg.role === "assistant" && newMsg.mediaType === "gift" && newMsg.mediaData?.takeoutOrderId) {
        const destinationCurrency = takeoutCurrencyForLocation(paymentSession?.userTakeoutLocation || "");
        if (destinationCurrency && newMsg.mediaData.currency !== destinationCurrency) {
            newMsg.content = `外卖订单未生成：收餐地点应使用 ${destinationCurrency} 计价。`;
            newMsg.mediaType = undefined;
            newMsg.mediaData = undefined;
        }
    }
    if (newMsg.role === "assistant" && newMsg.mediaType === "gift" && paymentSession?.isGroup) {
        newMsg.mediaType = undefined;
        newMsg.mediaData = undefined;
        newMsg.content = "";
    }
    if (newMsg.role === "assistant" && newMsg.mediaType === "gift" && newMsg.mediaData?.takeoutOrderId) {
        newMsg.mediaData = { ...newMsg.mediaData, takeoutDestination: paymentSession?.userTakeoutLocation?.trim(), recipientName: "我" };
    }

    if (paymentSession?.isGroup && (newMsg.mediaType === "payment_request" || newMsg.mediaType === "accept_payment_request" || newMsg.mediaType === "decline_payment_request")) {
        return { message: { ...newMsg, content: "", mediaType: undefined, mediaData: undefined, status: "rejected" }, discard: true };
    }

    if (paymentSession?.isGroup && newMsg.mediaType === "transfer" && newMsg.role === "assistant") {
        const identity = resolveUserIdentity(undefined, "group_chat");
        const name = newMsg.mediaData?.recipientName;
        const matching = loadCharacters().filter(c => paymentSession.participantIds?.includes(c.id) && c.name === name);
        const recipient = matching[0];
        const toUser = !paymentSession.isSpectator && !!name && [identity?.name, "你", "用户", "{{user}}"].includes(name);
        if (isChatCustomMoneyData(newMsg.mediaData) && matching.length + Number(toUser) !== 1)
            return { message: { ...newMsg, content: "转账未成功：请明确唯一的群收款人。", mediaType: undefined, mediaData: undefined } };
        if (!recipient && !toUser) return { message: { ...newMsg, content: "", mediaType: undefined, mediaData: undefined, status: "rejected" }, discard: true };
        newMsg.mediaData = { ...newMsg.mediaData, senderName: newMsg.senderName,
            recipientId: recipient?.id || `user:${identity?.id || "default"}`, recipientName: recipient?.name || identity?.name || "你" };
    }

    if (paymentSession?.isGroup && newMsg.mediaType === "red_packet") {
        const d = newMsg.mediaData || {};
        const units = d.currency === "JPY" || d.currency === "KRW" ? 1 : 100;
        const count = Number(d.count || 1), total = Number(d.amount || 0);
        if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(total) || Math.round(total * units) < count) {
            return { message: { ...newMsg, content: "", mediaType: undefined, mediaData: undefined, status: "rejected" }, discard: true };
        }
    }

    // Store the actual bound chat identities at card creation, separately from
    // model-provided names used by existing card rendering. No additional write.
    if (!historical && paymentSession && (newMsg.mediaType === "transfer" || newMsg.mediaType === "red_packet")
        && (newMsg.role === "assistant" || newMsg.role === "user")) {
        const user = newMsg.role === "user";
        const identity = resolveUserIdentity(paymentSession.isGroup ? undefined : paymentSession.contactId,
            paymentSession.isGroup ? "group_chat" : "chat");
        const senderId = user ? identity?.id && `user:${identity.id}`
            : newMsg.senderCharacterId || (!paymentSession.isGroup ? paymentSession.contactId : undefined);
        const senderName = user ? identity?.name : loadCharacters().find(character => character.id === senderId)?.name;
        let recipientId: string | undefined, recipientName: string | undefined;
        if (!(paymentSession.isGroup && newMsg.mediaType === "red_packet")) {
            recipientId = paymentSession.isGroup ? newMsg.mediaData?.recipientId
                : user ? paymentSession.contactId : identity?.id && `user:${identity.id}`;
            if (recipientId && recipientId === (identity?.id && `user:${identity.id}`)) recipientName = identity?.name;
            else if (recipientId && (!paymentSession.isGroup || paymentSession.participantIds?.includes(recipientId))) {
                recipientName = loadCharacters().find(character => character.id === recipientId)?.name;
            } else recipientId = undefined;
        }
        newMsg.mediaData = { ...newMsg.mediaData, paymentParties: {
            senderId, senderName, recipientId, recipientName,
            groupName: paymentSession.isGroup ? paymentSession.groupName : undefined,
        } };
    }
    return { message: newMsg };
}

function memoryContext(sessionId: string, history: readonly ChatMessage[]) {
    let memoryPrevious: ChatMessage | undefined;
    let memoryUser: ChatMessage | undefined;
    for (let i = history.length - 1; i >= 0; i--) {
        const candidate = history[i];
        if (candidate.sessionId !== sessionId || candidate.isRetracted) continue;
        if (!memoryUser && candidate.role === "user") memoryUser = candidate;
        if (!memoryPrevious && (candidate.role === "user" || candidate.role === "assistant")
            && candidate.status !== "failed" && candidate.status !== "sending" && candidate.status !== "rejected") {
            memoryPrevious = candidate;
        }
        if (memoryPrevious && memoryUser) break;
    }
    return { memoryPrevious, memoryUser };
}

function applyCommittedMessageEffects(newMsg: ChatMessage) {
    // Automatic call archiving saves a separate text-only snapshot, not a chat or memory event.
    if (newMsg.mediaData?.callEvent === "end" || /(?:挂断了|拒绝了|取消了)(?:群)?(?:语音|视频)通话|(?:语音|视频)通话已结束/.test(newMsg.content)) {
        autoArchiveEndedCall(newMsg, _messagesCache);
    }
    resolvePendingAvatarRecommendation(newMsg);

    if (newMsg.mediaType === "music_share" && !newMsg.mediaData?.musicTrackId) {
        void import("./music-card-data").then(module => module.bindMusicCard(newMsg));
    }
}

function dispatchPersistedMessage(newMsg: ChatMessage) {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(CHAT_MESSAGE_PUSHED_EVENT, { detail: { message: newMsg } }));
    }
    if (newMsg.role === "user") restoreChatListEntry(newMsg.sessionId);
    currentLetters()?.persisted({ message: newMsg });
    emitChatPluginEvent("message.persisted", { message: newMsg });
}

/** Ledger description follows the actual bound participants, not prompt names. */
function assistantCardPaymentDetail(message: ChatMessage, session: ChatSession | undefined, senderId: string, amount: number, currency: WalletCurrency, recipientOverride?: string): string {
    const sender = loadCharacters().find(character => character.id === senderId)?.name?.trim()
        || message.senderName?.trim() || "角色";
    const amountLabel = formatCurrencyAmount(amount, currency);
    if (session?.isGroup && message.mediaType === "red_packet") {
        return `${sender}在${session.groupName?.trim() || "群聊"}发送红包（${amountLabel}）`;
    }
    // Group transfer recipients were already validated/resolved by
    // prepareChatMessage; private cards use the same identity as Chat.
    const recipient = recipientOverride || (session?.isGroup
        ? message.mediaData?.recipientName?.trim() || "群成员"
        : resolveUserIdentity(session?.contactId || senderId, "chat")?.name?.trim() || "对方");
    const action = message.mediaType === "red_packet" ? "发送红包" : message.mediaType === "transfer" ? "转账" : "送出礼物";
    return `${sender}向${recipient}${action}（${amountLabel}）`;
}

/** Display-only receipt lookup. Never migrate a wallet or scan unrelated chats. */
export async function projectChatPaymentReceipt(transaction: WalletTransaction, ownerId?: string, userIdentityId?: string): Promise<import("./chat-payment-receipt").ChatPaymentReceiptProjection | undefined> {
    const { chatPaymentReceiptKind, buildChatPaymentReceipt } = await import("./chat-payment-receipt");
    const type = chatPaymentReceiptKind(transaction);
    if (!type) return;
    const fallback = { type };
    if (isChatWalletRecoveryRequired()) return fallback;
    const messageId = transaction.relatedMessageId?.split(":claim:")[0];
    try {
        let message: ChatMessage | undefined;
        if (messageId) message = _hydrated ? _messagesCache.find(row => row.id === messageId) : await chatDb.messages.get(messageId);
        else if (_hydrated && !ownerId && transaction.amount < 0) {
            // User sends historically debit before allocating the message ID.
            // Reuse the normal cache index, never hydrate/scan disk on receipt open.
            ensureChatMessageIndex();
            const candidates = paymentDebitsById.get(transaction.id);
            if (candidates?.size === 1) message = [...candidates][0];
        }
        if (!message) return fallback;
        const session = _hydrated ? _sessionsCache.find(row => row.id === message.sessionId) : await chatDb.sessions.get(message.sessionId);
        const { readChatReceiptWalletTransactions } = await import("./wallet-storage");
        return buildChatPaymentReceipt(transaction, { ownerId, userIdentityId }, message, session, readChatReceiptWalletTransactions);
    } catch { return fallback; }
}

/** Display-only upgrade for old Chat ledger details; never saves history. */
export async function projectLegacyChatPaymentDetail(transaction: WalletTransaction, ownerId?: string): Promise<string> {
    const generic = /^Chat 发给用户 -?\d+(?:\.\d+)?$/.test(transaction.detail);
    if (!ownerId || !generic || transaction.kind !== "payment" || transaction.amount >= 0) return transaction.detail;
    const categoryAction: Record<string, string> = { "红包": "发送红包", "转账": "转账", "礼物": "送出礼物" };
    const action = categoryAction[transaction.category];
    if (!action) return transaction.detail;
    const amount = transaction.originalAmount ?? Math.abs(transaction.amount);
    const currency = transaction.originalCurrency ?? transaction.currency ?? "CNY";
    const fallback = `${action}（${formatCurrencyAmount(amount, currency)}）`;
    const messageId = transaction.relatedMessageId;
    if (!messageId || isChatWalletRecoveryRequired()) return fallback;
    try {
        // No full-chat hydration or scan for each bill. Only this opened
        // receipt resolves its exact linked row and session.
        const message = _hydrated ? _messagesCache.find(row => row.id === messageId) : await chatDb.messages.get(messageId);
        if (!message || message.role !== "assistant" || message.mediaData?.walletTransactionId !== transaction.id
            || !["transfer", "red_packet", "gift"].includes(message.mediaType || "") || message.mediaData.takeoutOrderId) return fallback;
        const session = _hydrated ? _sessionsCache.find(row => row.id === message.sessionId) : await chatDb.sessions.get(message.sessionId);
        if (!session || (message.senderCharacterId || session.contactId) !== ownerId) return fallback;
        if (!loadCharacters().some(character => character.id === ownerId && character.name?.trim()) && !message.senderName?.trim()) return fallback;
        let recipient: string | undefined;
        if (!session.isGroup) {
            const prior = (_hydrated ? getSortedSessionMessages(session.id) : (await chatDb.messages.where("sessionId").equals(session.id).toArray()).sort(compareChatMessages))
                .filter(row => row.role === "user" && !row.isRetracted && compareChatMessages(row, message) < 0).at(-1);
            // Prefer the identity saved with the actual preceding message,
            // rather than silently using a different current persona.
            const priorIdentityId = prior?.mediaData?.userIdentityId;
            recipient = priorIdentityId
                ? loadUserIdentities().find(identity => identity.id === priorIdentityId)?.name?.trim()
                : undefined;
            if (!recipient) return fallback;
        } else if (message.mediaType !== "red_packet" && !message.mediaData.recipientName?.trim()) return fallback;
        return assistantCardPaymentDetail(message, session, ownerId, amount, currency, recipient);
    } catch { return fallback; }
}

type CustomChatCharge=(input:ChatCustomDebitInput)=>Pick<ReturnType<typeof stageChatCustomPayment>,"ok"|"error"|"debitId"|"money">;

function chargeCustomChatCard(message: ChatMessage, session: ChatSession | undefined, pay: CustomChatCharge): boolean {
    const d = message.mediaData;
    if (!d || !isChatCustomMoneyData(d)) return false;
    const userSends = message.role === "user";
    const packet = message.mediaType === "red_packet";
    const cardName = packet ? "红包" : "转账";
    const fail = (error: string) => {
        if (userSends) throw new Error(error);
        message.content = `${message.content ? message.content + "\n" : ""}${cardName}未成功：${error}`;
        message.mediaType = undefined;
        message.mediaData = undefined;
        return true;
    };
    if (!session || (message.role !== "user" && message.role !== "assistant") || (message.mediaType !== "transfer" && !packet) || (packet && !session.isGroup && (d.count ?? 1) !== 1))
        return fail("无法核对这张自定义货币聊天卡片。");
    if (message.status === "rejected") return true;
    const roleId = userSends ? session.contactId : message.senderCharacterId || session.contactId;
    if (session.isGroup ? (!userSends && !session.participantIds?.includes(roleId)) || (userSends && session.isSpectator) : roleId !== session.contactId)
        return fail("无法核对付款身份。");
    const identity = resolveUserIdentity(session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat");
    if(d.walletExpectedIdentity!==undefined&&d.walletExpectedIdentity!==(identity?.id??null))return fail("聊天身份已切换，款项未发送。");
    const user = {userIdentityId: userSends ? d.userIdentityId || identity?.id : identity?.id};
    if (userSends && user.userIdentityId !== identity?.id) return fail("聊天身份已变化，请重新打开聊天。");
    const role = {ownerId: roleId};
    const payer = userSends ? user : role;
    const receiver = userSends ? role : user;
    const characters = loadCharacters();
    const roleName = characters.find(c => c.id === roleId)?.name || "角色";
    const userName = identity?.name || "用户";
    if (d.walletTransactionId || d.walletCustomMoney || !d.customCurrencyId) return fail("不能重放自定义货币卡片。");
    const userKey=chatWalletPartyKey(user);
    let recipient=chatWalletPartyKey(receiver);
    let recipientName=userSends ? roleName : userName;
    let group:Pick<WalletCustomMoney,"groupId"|"groupRecipients"|"groupCount">|undefined;
    if (session.isGroup) {
        const members=[...new Set(session.participantIds || [])];
        if (packet) {
            group={groupId:session.id,groupCount:d.count??1,groupRecipients:[...members.map(ownerId=>chatWalletPartyKey({ownerId})),...(session.isSpectator?[]:[userKey])]};
            recipient="";
            recipientName=session.groupName || "群聊";
        } else {
            group={groupId:session.id};
            const target=d.recipientId;
            if (!target) return fail("请指定实际的群收款人。");
            if (target===userKey&&!session.isSpectator) { recipient=userKey;recipientName=userName; }
            else if(members.includes(target)) { recipient=chatWalletPartyKey({ownerId:target});recipientName=characters.find(c=>c.id===target)?.name||d.recipientName||"群成员"; }
            else return fail("收款人不属于这个群聊。");
        }
    }
    const payerName=userSends ? userName : roleName;
    const result = pay({...payer, accountId:d.customCurrencyId, amount:Number(d.amount), messageId:message.id,
        recipient:recipient||undefined, note:`${payerName}向${recipientName}${packet ? "发红包" : "转账"}`, createdAt:message.createdAt,
        mediaType:packet?"red_packet":"transfer",payerName,recipientName,cardNote:d.label,group});
    if (!result.ok || !result.debitId || !result.money) return fail(result.error || "自定义货币扣款失败。");
    const {walletExpectedIdentity: _identityGuard,...boundData}=d;
    message.mediaData = {...boundData, currency:undefined, walletCustomMoney:result.money, walletTransactionId:result.debitId};
    return true;
}

function chargeAssistantCard(newMsg: ChatMessage, paymentSession: ChatSession | undefined, pay: typeof recordWalletPayment, payCustom: CustomChatCharge): void {
    const moneyCard = newMsg.role === "assistant" && ["transfer", "red_packet", "gift"].includes(newMsg.mediaType || "");
    if (moneyCard && isCanceledChatWalletCard(newMsg.senderCharacterId || paymentSession?.contactId, newMsg.id, newMsg.mediaData?.walletTransactionId)) {
        newMsg.content = "这张聊天卡片已经重回撤销。";
        newMsg.mediaType = undefined;
        newMsg.mediaData = undefined;
        return;
    }
    if (chargeCustomChatCard(newMsg, paymentSession, payCustom)) return;
    if (newMsg.role === "assistant" && paymentSession && newMsg.status !== "rejected"
        && (newMsg.mediaType === "transfer" || newMsg.mediaType === "red_packet") && newMsg.mediaData?.currencyUnspecified
        && loadWalletState(newMsg.senderCharacterId || paymentSession.contactId).preferredCustomAccountId) {
        newMsg.content = `${newMsg.mediaType === "red_packet" ? "红包" : "转账"}未成功：已设置自定义货币，请明确币种。`;
        newMsg.mediaType = undefined;
        newMsg.mediaData = undefined;
        return;
    }
    // AI-created money cards and priced gifts/food use the same character ledger.
    if (typeof window !== "undefined" && newMsg.role === "assistant" && newMsg.status !== "rejected"
        && (newMsg.mediaType === "red_packet" || newMsg.mediaType === "transfer" || newMsg.mediaType === "gift") && !newMsg.mediaData?.walletTransactionId) {
        const senderId = newMsg.senderCharacterId || paymentSession?.contactId;
        const amount = Number(newMsg.mediaData?.amount);
        const pricedGift = newMsg.mediaType === "gift";
        if (pricedGift && (!Number.isFinite(amount) || amount <= 0 || !WALLET_CURRENCIES.includes(newMsg.mediaData?.currency as typeof WALLET_CURRENCIES[number]))) {
            newMsg.content = "礼物未送出：缺少真实价格或币种。";
            newMsg.mediaType = undefined;
            newMsg.mediaData = undefined;
        } else if (senderId && Number.isFinite(amount) && amount > 0) {
            const isTakeout = Boolean(newMsg.mediaData?.takeoutOrderId);
            const currency = walletCurrency(newMsg.mediaData?.currency);
            const result = pay({ ownerId: senderId, amount, currency,
                title: isTakeout ? `为用户点外卖 · ${newMsg.mediaData?.takeoutShop || "外卖"}` : newMsg.mediaType === "gift" ? `送礼 · ${newMsg.mediaData?.giftName || "礼物"}` : newMsg.mediaType === "red_packet" ? "发红包" : "发转账",
                category: isTakeout ? "外卖" : newMsg.mediaType === "gift" ? "礼物" : newMsg.mediaType === "red_packet" ? "红包" : "转账",
                detail: isTakeout ? `送到 ${newMsg.mediaData?.takeoutDestination || "用户所在地"} ${amount}`
                    : assistantCardPaymentDetail(newMsg, paymentSession, senderId, amount, currency), relatedMessageId: newMsg.id });
            if (result.ok && result.transaction) {
                newMsg.mediaData = { ...newMsg.mediaData, walletTransactionId: result.transaction.id };
            } else {
                newMsg.content = `${newMsg.content ? `${newMsg.content}\n` : ""}${isTakeout ? "外卖" : newMsg.mediaType === "gift" ? "礼物" : newMsg.mediaType === "red_packet" ? "红包" : "转账"}未成功：${result.error || "钱包余额不足"}`;
                newMsg.mediaType = undefined;
                newMsg.mediaData = undefined;
            }
        }
    }

}

const committingWalletSessions = new Map<string, ChatSession>();
export function isChatWalletSessionCommitBusy(sessionId: string): boolean {
    return committingWalletSessions.has(sessionId);
}
function assertChatWalletSessionWritable(sessionId: string | undefined): void {
    assertChatWalletRecoverySafe();
    if (sessionId && isChatWalletSessionCommitBusy(sessionId)) throw new Error("正在保存重回和钱包流水，请稍后再操作。");
}
function assertChatWalletMessageWritable(messageId: string): void {
    assertChatWalletSessionWritable(_messagesCache.find(row => row.id === messageId)?.sessionId);
}

function assertChatWalletRecoverySafe(): void {
    if (isChatWalletRecoveryRequired()) throw new WalletRetryRecoveryRequiredError();
}

export function pushChatMessage(msg: ChatMessageDraft): ChatMessage {
    assertChatWalletSessionWritable(msg.sessionId);
    const { message: newMsg, discard } = prepareChatMessage(msg, getNextMessageOrder(msg.sessionId));
    if (discard) return newMsg;
    const paymentSession = _sessionsCache.find(item => item.id === newMsg.sessionId);
    chargeAssistantCard(newMsg, paymentSession, recordWalletPayment, () => ({ok:false,error:"此入口不能安全结算自定义货币。"}));
    return publishPreparedMessage(newMsg, paymentSession);
}

function publishPreparedMessage(newMsg:ChatMessage,paymentSession?:ChatSession,alreadyCommitted=false):ChatMessage {
    if (newMsg.role === "user" && newMsg.mediaType === "sticker" && newMsg.status !== "rejected" && paymentSession) {
        const recipients = paymentSession.isGroup ? paymentSession.participantIds || [] : [paymentSession.contactId];
        rememberReceivedSticker(recipients, newMsg.mediaData?.label || newMsg.content, newMsg.mediaData?.stickerUrl);
    }
    const { memoryPrevious, memoryUser } = memoryContext(newMsg.sessionId, _messagesCache);
    appendCachedMessage(newMsg);
    const commitMemory=()=>commitChatMemory(newMsg,_sessionsCache.find(s=>s.id===newMsg.sessionId),memoryPrevious,memoryUser?.id);
    if(alreadyCommitted)commitMemory();
    else dbPutMessage(newMsg,commitMemory);
    applyCommittedMessageEffects(newMsg);
    // Auto update session last message only for records that can produce a list preview.
    // 优化：直接增量更新内存会话缓存并异步写单条，避免每次发送都走 loadChatSessions +
    // saveChatSessions 触发全量会话预览重算（会话/消息多了以后会明显卡顿）。
    const preview = getChatMessagePreview(newMsg);
    const sessIdx = _sessionsCache.findIndex(s => s.id === newMsg.sessionId);
    if (sessIdx !== -1 && isSessionPreviewCandidate(newMsg)) {
        const target = _sessionsCache[sessIdx];
        target.lastMessageId = newMsg.id;
        if (preview) target.lastMessagePreview = preview;
        target.updatedAt = newMsg.createdAt;
        if (
            newMsg.role === "assistant"
            && (_activeChatSessionId !== newMsg.sessionId
                || (typeof document !== "undefined" && document.visibilityState !== "visible"))
        ) {
            target.unreadCount = Math.max(0, target.unreadCount || 0) + 1;
        }
        dbPutSessions([target]);
    } else if (sessIdx === -1) {
        // 缓存未命中（极端情况）：回退全量路径，保证列表预览仍会刷新
        const sessions = loadChatSessions();
        const idx2 = sessions.findIndex(s => s.id === newMsg.sessionId);
        if (idx2 !== -1 && isSessionPreviewCandidate(newMsg)) {
            sessions[idx2].lastMessageId = newMsg.id;
            if (preview) sessions[idx2].lastMessagePreview = preview;
            sessions[idx2].updatedAt = newMsg.createdAt;
            if (
                newMsg.role === "assistant"
                && (_activeChatSessionId !== newMsg.sessionId
                    || (typeof document !== "undefined" && document.visibilityState !== "visible"))
            ) {
                sessions[idx2].unreadCount = Math.max(0, sessions[idx2].unreadCount || 0) + 1;
            }
            saveChatSessions(sessions);
        }
    }

    dispatchPersistedMessage(newMsg);
    return newMsg;
}

let customWalletQueue:Promise<unknown>=Promise.resolve();

/** Only these custom money cards use the durable chat/ledger insert path. */
export async function pushChatMessageWithCustomWallet(draft:ChatMessageDraft,isActive:()=>boolean=()=>true):Promise<ChatMessage> {
    if(!isChatCustomMoneyData(draft.mediaData))return pushChatMessage(draft);
    const next=customWalletQueue.then(async()=>{
        if(!isActive())throw new Error("本轮生成已停止，款项未发送。");
        assertChatWalletSessionWritable(draft.sessionId);
        const order=getNextMessageOrder(draft.sessionId);
        const {message,discard}=prepareChatMessage(draft,order);
        if(discard)return message;
        const session=_sessionsCache.find(row=>row.id===draft.sessionId);
        const resolveIdentity=()=>resolveUserIdentity(session?.isGroup?undefined:session?.contactId,session?.isGroup?"group_chat":"chat")?.id;
        const identity=resolveIdentity();
        const boundIdentity=draft.mediaData?.walletExpectedIdentity;
        if(boundIdentity!==undefined&&boundIdentity!==(identity??null))throw new Error("聊天身份已切换，款项未发送。");
        let staged:ReturnType<typeof stageChatCustomPayment>|undefined;
        // A preset or plugin may rewrite a draft during preparation. A request
        // to send custom money must never fall through to fiat settlement.
        if(draft.mediaData?.customCurrencyId!==message.mediaData?.customCurrencyId ||
            !chargeCustomChatCard(message,session,input=>{staged=stageChatCustomPayment(input);return staged;})){
            const error="自定义货币标识已变化，款项未发送。";
            if(message.role==="user")throw new Error(error);
            if(message.mediaType||!message.content.trim())message.content=error;
            message.mediaType=undefined;message.mediaData=undefined;
        }
        if(!staged?.edit || !session)return publishPreparedMessage(message,session);
        const planned=staged;
        committingWalletSessions.set(session.id,structuredClone(session));
        try {
            const assertCurrent=()=>{
                const current=_sessionsCache.find(row=>row.id===session.id);
                if(!isActive()||!current||current.contactId!==session.contactId||current.isGroup!==session.isGroup||current.isSpectator!==session.isSpectator||
                    !sameChatValue(current.participantIds,session.participantIds)||getNextMessageOrder(session.id)!==order||resolveIdentity()!==identity)
                    throw new Error("聊天或身份已变化，款项未发送。");
            };
            await dbCommitCustomWalletCard(null,message,[planned.edit!],assertCurrent,()=>{
                try{publishPreparedMessage(message,session,true);}catch(error){console.warn("[Chat] custom card post-commit notification failed",error);}
                planned.notify?.();
            });
            return message;
        } finally {committingWalletSessions.delete(session.id);}
    });
    customWalletQueue=next.catch(()=>{});
    return next;
}

/** Re-read in each queued operation; browser-wide exclusivity and exact disk
 * revisions ensure no partial award, stale refund, or repeated claim. */
export function settleCustomMoneyCard(message:ChatMessage,actor:ChatWalletParty,action:"claim"|"refund",actorName:string):Promise<{message?:ChatMessage;error?:string;amount?:number}> {
    const next=customWalletQueue.then(async()=>{
        let locked=false;
        try {
            assertChatWalletSessionWritable(message.sessionId);
            const session=_sessionsCache.find(row=>row.id===message.sessionId);
            const latest=_messagesCache.find(row=>row.id===message.id&&row.sessionId===message.sessionId);
            const data=latest?.mediaData, money=data?.walletCustomMoney;
            if(!session||!latest||!data||!money||(session.isGroup?money.groupId!==session.id:!!money.groupId)||!data.walletTransactionId||
                latest.status==="rejected"||latest.isRetracted||data.status!=="pending"||
                (latest.mediaType!=="red_packet"&&latest.mediaType!=="transfer")) return {error:"这笔群款项不存在或已经处理。"};
            const canAct=(scope:ChatSession)=>scope.isGroup
                ? (actor.ownerId ? scope.participantIds?.includes(actor.ownerId) : !scope.isSpectator&&actor.userIdentityId===resolveUserIdentity(undefined,"group_chat")?.id)
                : (latest.role==="user" ? actor.ownerId===scope.contactId : latest.role==="assistant"&&!actor.ownerId&&actor.userIdentityId===resolveUserIdentity(scope.contactId,"chat")?.id);
            if(!canAct(session))return {error:"当前身份不能处理这笔款项。"};
            const expected=structuredClone(latest);
            committingWalletSessions.set(session.id,structuredClone(session));locked=true;
            const assertCurrent=()=>{
                const fresh=_messagesCache.find(row=>row.id===expected.id);
                const currentSession=_sessionsCache.find(row=>row.id===session.id);
                if(!sameChatValue(fresh,expected)||!currentSession||currentSession.isGroup!==session.isGroup||!canAct(currentSession))
                    throw new Error("聊天或收款身份已变化，请重新打开卡片。");
            };
            await flushPendingChatMessages();
            assertCurrent();
            const staged=planCustomCardSettlement({...actor,money,action,actorName,createdAt:latest.createdAt,messageId:latest.id,debitId:data.walletTransactionId,mediaType:latest.mediaType});
            const packet=latest.mediaType==="red_packet", units=10**money.digits;
            const partyId=(key:string)=>key.startsWith("role:")?key.slice(5):key;
            const amount=staged.amountMinor/units;
            const updated:ChatMessage={...expected,mediaData:{...data,
                status:action==="refund"?"declined":packet?(staged.awards.length>=(money.groupCount||1)?"opened":"pending"):"received",
                ...(action==="refund"?{walletRefundTransactionId:staged.entryId}:packet?{
                    packetClaims:staged.awards.map(a=>({recipientId:partyId(a.party),name:a.name,amount:a.amountMinor/units,transactionId:a.entryId})),
                    claimedBy:staged.awards.map(a=>a.name),claimedAmounts:Object.fromEntries(staged.awards.map(a=>[a.name,a.amountMinor/units])),
                }:{walletDepositTransactionId:staged.entryId}),
            }};
            await dbCommitCustomWalletCard(expected,updated,staged.edits,assertCurrent,()=>{
                const idx=_messagesCache.findIndex(row=>row.id===expected.id);
                if(idx!==-1)replaceCachedMessage(idx,updated);
                staged.notify();
            });
            return {message:updated,amount};
        } catch(error) { return {error:error instanceof Error?error.message:"无法保存群钱包。"}; }
        finally { if(locked)committingWalletSessions.delete(message.sessionId); }
    });
    customWalletQueue=next;
    return next;
}

export const settleGroupCustomMoneyCard=settleCustomMoneyCard;

export function upsertImportedChatMessage(msg: ChatMessage): { message: ChatMessage; inserted: boolean } {
    assertChatWalletSessionWritable(msg.sessionId);
    const existing = _messagesCache.find(item => item.id === msg.id);
    if (existing) return { message: existing, inserted: false };

    const newMsg: ChatMessage = {
        ...msg,
        status: msg.status || "sent",
        createdAt: msg.createdAt || new Date().toISOString(),
        order: typeof msg.order === "number" ? msg.order : getNextMessageOrder(msg.sessionId),
    };

    appendCachedMessage(newMsg);
    dbPutMessage(newMsg);

    // 仅可见消息需要刷新会话预览。
    if (isSessionPreviewCandidate(newMsg)) {
        const preview = getChatMessagePreview(newMsg);
        const sessions = loadChatSessions();
        const sessIdx = sessions.findIndex(s => s.id === newMsg.sessionId);
        if (sessIdx !== -1) {
            const currentLast = getLastVisibleSessionMessage(newMsg.sessionId);
            if (!currentLast || currentLast.id === newMsg.id) {
                sessions[sessIdx].lastMessageId = newMsg.id;
                if (preview) sessions[sessIdx].lastMessagePreview = preview;
                sessions[sessIdx].updatedAt = newMsg.createdAt;
                saveChatSessions(sessions);
            }
        }
    }

    return { message: newMsg, inserted: true };
}

// 批量导入时，逐条刷新会话预览和排队写入整张会话表容易造成卡顿。
// 这里改为：一次性去重、一次分块等待落库（失败上抛）、最后只刷新一次
// 受影响会话的预览，不再触碰其余会话。
export async function bulkUpsertImportedMessages(
    messages: ChatMessage[],
): Promise<{ insertedCount: number; skippedCount: number }> {
    assertChatWalletRecoverySafe();
    for (const message of messages) assertChatWalletSessionWritable(message.sessionId);
    if (messages.length === 0) return { insertedCount: 0, skippedCount: 0 };

    const existingIds = new Set(_messagesCache.map(item => item.id));
    const nextOrderBySession = new Map<string, number>();
    const inserted: ChatMessage[] = [];
    let skippedCount = 0;

    for (const source of messages) {
        if (existingIds.has(source.id)) {
            skippedCount += 1;
            continue;
        }
        let order = getStableMessageOrder(source);
        if (order === null) {
            const sessionId = source.sessionId || "";
            const next = nextOrderBySession.get(sessionId) ?? getNextMessageOrder(sessionId);
            nextOrderBySession.set(sessionId, next + 1);
            order = next;
        }
        const newMsg: ChatMessage = {
            ...source,
            status: source.status || "sent",
            createdAt: source.createdAt || new Date().toISOString(),
            order,
        };
        existingIds.add(newMsg.id);
        inserted.push(newMsg);
    }

    if (inserted.length === 0) return { insertedCount: 0, skippedCount };

    // concat 而不是 push(...arr)：超大数组（数万条）展开会触发 RangeError。
    _messagesCache = _messagesCache.concat(inserted);
    // 可等待、分块、错误上抛的真实落库；失败时调用方能感知并提示用户，
    // 而不是内存里「导入成功」、重启后数据消失。
    await dbBulkPutMessages(inserted);

    // 会话预览 / updatedAt 只在全部落库后统一刷新一次。
    const affectedSessionIds = new Set(inserted.map(msg => msg.sessionId));
    const sessions = loadChatSessions();
    let sessionsChanged = false;
    for (const sessionId of affectedSessionIds) {
        const sessIdx = sessions.findIndex(s => s.id === sessionId);
        if (sessIdx === -1) continue;
        const currentLast = getLastVisibleSessionMessage(sessionId);
        if (!currentLast) continue;
        const preview = getChatMessagePreview(currentLast);
        if (
            sessions[sessIdx].lastMessageId === currentLast.id
            && (sessions[sessIdx].lastMessagePreview || "") === preview
            && sessions[sessIdx].updatedAt === currentLast.createdAt
        ) continue;
        sessions[sessIdx].lastMessageId = currentLast.id;
        if (preview) sessions[sessIdx].lastMessagePreview = preview;
        sessions[sessIdx].updatedAt = currentLast.createdAt;
        sessionsChanged = true;
    }
    if (sessionsChanged) saveChatSessions(sessions);

    return { insertedCount: inserted.length, skippedCount };
}

function removeFirstExactResponsePart(rawResponseText: string, content: string): string {
    const part = content.trim();
    if (!part) return rawResponseText;
    const index = rawResponseText.indexOf(part);
    if (index === -1) return rawResponseText;
    return `${rawResponseText.slice(0, index)}${rawResponseText.slice(index + part.length)}`
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

function formatStateValuesForRaw(stateValues?: StateValue[]): string {
    if (!stateValues || stateValues.length === 0) return "";
    return stateValues.map(item => `[${item.name}:${item.value}]`).join("");
}

function messageToEditableRawPart(message: ChatMessage): string {
    if (message.mediaType === "tool_notice" || message.mediaType === "tool_result") return "";
    if (message.mediaType === "poke") {
        const sender = message.mediaData?.pokeSender?.trim();
        const target = message.mediaData?.pokeTarget?.trim();
        if (sender && target) return `[${sender}拍了拍${target}]`;
    }
    if (isChatReplyPhoto(message)) return "";
    if (message.mediaType === "sticker") return replyStickerDirective(message) || message.content.trim();
    if (message.mediaType === "quote") return replyQuoteDirective(message) || message.content.trim();
    return message.content.trim();
}

function rebuildEditableRawFromRemainingBatch(messages: ChatMessage[]): string {
    const sorted = [...messages]
        .filter(message => message.role === "assistant")
        .sort(compareChatMessages);
    if (sorted.length === 0) return "";

    const metaCarrier = sorted.find(message =>
        (message.stateValues && message.stateValues.length > 0)
        || message.statusPanel
        || message.innerMonologue
    );
    const headerParts = [
        formatStateValuesForRaw(metaCarrier?.stateValues),
        metaCarrier?.statusPanel ? `[状态栏]${metaCarrier.statusPanel}[/状态栏]` : "",
        metaCarrier?.innerMonologue ? `[内心]${metaCarrier.innerMonologue}[/内心]` : "",
    ].filter(Boolean);
    const bodyParts = sorted
        .map(messageToEditableRawPart)
        .filter(part => part.length > 0);

    return [...headerParts, ...bodyParts].join("\n\n").trim();
}

function normalizeParsedRawPartForCompare(part: ReturnType<typeof parseAIResponse>["parts"][number]): string {
    if (part.mediaType === "poke") {
        const sender = part.mediaData?.pokeSender?.trim();
        const target = part.mediaData?.pokeTarget?.trim();
        return sender && target ? `${sender} 拍了拍 ${target}` : "";
    }
    if (part.mediaType === "image") {
        return part.mediaData?.label?.trim() || part.content.trim();
    }
    return part.content.trim();
}

function rawTextStillContainsDeletedPart(rawText: string, deleted: ChatMessage): boolean {
    const deletedText = deleted.content.trim();
    if (deletedText && rawText.includes(deletedText)) return true;
    try {
        return parseAIResponse(rawText, []).parts.some(part => {
            if (deleted.mediaType === "poke" && part.mediaType === "poke") return true;
            const normalized = normalizeParsedRawPartForCompare(part);
            if (!normalized) return false;
            return normalized === deletedText
                || (!!deletedText && normalized.includes(deletedText))
                || (!!deleted.mediaData?.label && normalized.includes(String(deleted.mediaData.label)));
        });
    } catch {
        return false;
    }
}

function deletedResponseMetadataChanges(deletedMessages: ChatMessage[], kept: readonly ChatMessage[]): Map<string, ChatMessage> {
    const deletedByBatch = new Map<string, ChatMessage[]>();
    const deletedByRound = new Map<string, ChatMessage[]>();
    for (const message of deletedMessages) {
        if (message.responseBatchId) {
            const key = `${message.sessionId}\u0000${message.responseBatchId}`;
            const batch = deletedByBatch.get(key) || [];
            batch.push(message);
            deletedByBatch.set(key, batch);
        }
        if (message.responseRoundId) {
            const key = `${message.sessionId}\u0000${message.responseRoundId}`;
            const round = deletedByRound.get(key) || [];
            round.push(message);
            deletedByRound.set(key, round);
        }
    }

    const changed = new Map<string, ChatMessage>();
    for (const [key, deletedBatch] of deletedByBatch) {
        const separatorIndex = key.indexOf("\u0000");
        const sessionId = key.slice(0, separatorIndex);
        const responseBatchId = key.slice(separatorIndex + 1);
        const remainingBatch = kept.filter(message =>
            message.sessionId === sessionId && message.responseBatchId === responseBatchId
        );
        if (!remainingBatch.length) continue;
        const rawCarrier = remainingBatch.find(message => message.rawResponseText !== undefined)
            || deletedBatch.find(message => message.rawResponseText !== undefined);
        if (rawCarrier?.rawResponseText === undefined) continue;

        const assistantDeleted = [...deletedBatch].sort(compareChatMessages).filter(deleted =>
            deleted.role === "assistant"
            && deleted.mediaType !== "tool_notice"
            && deleted.mediaType !== "tool_result"
        );
        let nextRaw = rawCarrier.rawResponseText;
        let needsRebuild = remainingBatch.some(message => message.role === "assistant") && assistantDeleted.length > 0;
        for (const deleted of assistantDeleted) {
            const before = nextRaw;
            nextRaw = removeFirstExactResponsePart(nextRaw, deleted.content);
            if (nextRaw === before && rawTextStillContainsDeletedPart(nextRaw, deleted)) {
                needsRebuild = true;
            }
        }
        if (needsRebuild) {
            const rebuilt = rebuildEditableRawFromRemainingBatch(remainingBatch);
            if (rebuilt) nextRaw = rebuilt;
        }
        if (nextRaw === rawCarrier.rawResponseText) continue;

        for (const message of remainingBatch) {
            if (message.rawResponseText === undefined || message.rawResponseText === nextRaw) continue;
            changed.set(message.id, { ...message, rawResponseText: nextRaw });
        }
    }

    for (const [key, deletedRound] of deletedByRound) {
        const separatorIndex = key.indexOf("\u0000");
        const sessionId = key.slice(0, separatorIndex);
        const responseRoundId = key.slice(separatorIndex + 1);
        const remainingRound = kept.filter(message =>
            message.sessionId === sessionId && message.responseRoundId === responseRoundId
        );
        if (!remainingRound.length) continue;
        const editableCarrier = remainingRound.find(message => message.editableResponseText !== undefined)
            || deletedRound.find(message => message.editableResponseText !== undefined);
        if (editableCarrier?.editableResponseText === undefined) continue;

        let nextEditable = editableCarrier.editableResponseText;
        const quoteNames = new Map([...remainingRound, ...deletedRound].flatMap(row =>
            row.senderCharacterId && row.senderName ? [[row.senderCharacterId, row.senderName] as const] : []));
        for (const deleted of [...deletedRound].sort(compareChatMessages)) {
            if (
                deleted.role !== "assistant"
                || deleted.mediaType === "tool_notice"
                || deleted.mediaType === "tool_result"
            ) continue;
            nextEditable = deleted.mediaType === "quote"
                ? removeDeletedGroupQuote(nextEditable, deleted, quoteNames)
                : removeFirstExactResponsePart(nextEditable, deleted.content);
        }
        if (nextEditable === editableCarrier.editableResponseText) continue;

        for (const message of remainingRound) {
            if (message.editableResponseText === undefined || message.editableResponseText === nextEditable) continue;
            const current = changed.get(message.id) || message;
            changed.set(message.id, { ...current, editableResponseText: nextEditable });
        }
    }

    return changed;
}

function syncDeletedResponseBatchMetadata(deletedMessages: ChatMessage[]): void {
    const changed = deletedResponseMetadataChanges(deletedMessages, _messagesCache);
    if (changed.size === 0) return;
    _messagesCache = _messagesCache.map(message => changed.get(message.id) || message);
    dbPutMessages([...changed.values()]);
}

function expandToolExecutionDeleteSet(messages: ChatMessage[]): ChatMessage[] {
    const toolExecutionIds = new Set(
        messages
            .map(message => message.toolExecutionId)
            .filter((id): id is string => !!id),
    );
    if (toolExecutionIds.size === 0) return messages;

    const messageIds = new Set(messages.map(message => message.id));
    const sessionIds = new Set(messages.map(message => message.sessionId));
    const expanded = [...messages];
    for (const message of _messagesCache) {
        if (
            messageIds.has(message.id)
            || !sessionIds.has(message.sessionId)
            || !message.toolExecutionId
            || !toolExecutionIds.has(message.toolExecutionId)
        ) continue;
        messageIds.add(message.id);
        expanded.push(message);
    }
    return expanded;
}

export function deleteChatMessage(messageId: string) {
    assertChatWalletMessageWritable(messageId);
    const targetMsg = _messagesCache.find(m => m.id === messageId);
    if (!targetMsg) return;
    const sessionId = targetMsg.sessionId;

    const deletedMessages = expandToolExecutionDeleteSet([targetMsg]);
    assertChatMessagesCanRemovePendingPayments(deletedMessages);
    const deletedIds = new Set(deletedMessages.map(message => message.id));
    _messagesCache = _messagesCache.filter(message => !deletedIds.has(message.id));
    syncDeletedResponseBatchMetadata(deletedMessages);
    dbDeleteMessagesByIds([...deletedIds]);

    // Recalculate the last message for the session to update the preview
    const lastMsg = getLastVisibleSessionMessage(sessionId);

    const sessions = loadChatSessions();
    const sessIdx = sessions.findIndex(s => s.id === sessionId);
    if (sessIdx !== -1) {
        if (lastMsg) {
            sessions[sessIdx].lastMessageId = lastMsg.id;
            sessions[sessIdx].lastMessagePreview = getChatMessagePreview(lastMsg);
            sessions[sessIdx].updatedAt = lastMsg.createdAt;
        } else {
            sessions[sessIdx].lastMessageId = undefined;
            sessions[sessIdx].lastMessagePreview = "";
        }
        saveChatSessions(sessions);
    }

    dispatchDeletedMessages(deletedMessages);
}

/** Delete a message and all messages after it in the same session. */
export function deleteChatMessagesFrom(messageId: string, options?: { suppressLettersReplay?: boolean }) {
    assertChatWalletMessageWritable(messageId);
    const targetMsg = _messagesCache.find(m => m.id === messageId);
    if (!targetMsg) return;
    const sessionId = targetMsg.sessionId;

    const deletedMessages = expandToolExecutionDeleteSet(
        _messagesCache.filter(m => m.sessionId === sessionId && compareChatMessages(m, targetMsg) >= 0),
    );
    assertChatMessagesCanRemovePendingPayments(deletedMessages);
    const deletedIds = deletedMessages.map(m => m.id);
    const deletedIdSet = new Set(deletedIds);

    _messagesCache = _messagesCache.filter(m => !deletedIdSet.has(m.id));
    syncDeletedResponseBatchMetadata(deletedMessages);
    dbDeleteMessagesByIds(deletedIds);

    const lastMsg = getLastVisibleSessionMessage(sessionId);

    const sessions = loadChatSessions();
    const sessIdx = sessions.findIndex(s => s.id === sessionId);
    if (sessIdx !== -1) {
        if (lastMsg) {
            sessions[sessIdx].lastMessageId = lastMsg.id;
            sessions[sessIdx].lastMessagePreview = getChatMessagePreview(lastMsg);
            sessions[sessIdx].updatedAt = lastMsg.createdAt;
        } else {
            sessions[sessIdx].lastMessageId = undefined;
            sessions[sessIdx].lastMessagePreview = "";
        }
        saveChatSessions(sessions);
    }

    dispatchDeletedMessages(deletedMessages, options?.suppressLettersReplay);
}

export function deleteChatMessagesByIds(sessionId: string, messageIds: string[]): number {
    assertChatWalletSessionWritable(sessionId);
    const targetIds = new Set(messageIds);
    if (targetIds.size === 0) return 0;

    const deletedMessages = expandToolExecutionDeleteSet(
        _messagesCache.filter(m => m.sessionId === sessionId && targetIds.has(m.id)),
    );
    assertChatMessagesCanRemovePendingPayments(deletedMessages);
    const deletedIds = deletedMessages.map(m => m.id);
    if (deletedIds.length === 0) return 0;

    const deletedIdSet = new Set(deletedIds);
    _messagesCache = _messagesCache.filter(m => m.sessionId !== sessionId || !deletedIdSet.has(m.id));
    syncDeletedResponseBatchMetadata(deletedMessages);
    dbDeleteMessagesByIds(deletedIds);
    reindexSessionMessageOrders(sessionId);

    const lastMsg = getLastVisibleSessionMessage(sessionId);
    const sessions = loadChatSessions();
    const sessIdx = sessions.findIndex(s => s.id === sessionId);
    if (sessIdx !== -1) {
        if (lastMsg) {
            sessions[sessIdx].lastMessageId = lastMsg.id;
            sessions[sessIdx].lastMessagePreview = getChatMessagePreview(lastMsg);
            sessions[sessIdx].updatedAt = lastMsg.createdAt;
        } else {
            sessions[sessIdx].lastMessageId = undefined;
            sessions[sessIdx].lastMessagePreview = "";
        }
        saveChatSessions(sessions);
    }

    dispatchDeletedMessages(deletedMessages);
    return deletedIds.length;
}

export function editChatMessage(messageId: string, newContent: string) {
    assertChatWalletMessageWritable(messageId);
    const msgIdx = _messagesCache.findIndex(m => m.id === messageId);
    if (msgIdx !== -1) {
        replaceCachedMessage(msgIdx, { ..._messagesCache[msgIdx], content: newContent });
        dbPutMessage(_messagesCache[msgIdx]);

        const sessionId = _messagesCache[msgIdx].sessionId;
        const lastMsg = getLastVisibleSessionMessage(sessionId);

        const sessions = loadChatSessions();
        const sessIdx = sessions.findIndex(s => s.id === sessionId);
        if (sessIdx !== -1 && lastMsg && sessions[sessIdx].lastMessageId === lastMsg.id) {
            sessions[sessIdx].lastMessagePreview = getChatMessagePreview(lastMsg);
            saveChatSessions(sessions);
        }
    }
}

export function retractChatMessage(messageId: string) {
    assertChatWalletMessageWritable(messageId);
    const msgIdx = _messagesCache.findIndex(m => m.id === messageId);
    if (msgIdx !== -1) {
        assertChatMessagesCanRemovePendingPayments([_messagesCache[msgIdx]]);
        replaceCachedMessage(msgIdx, { ..._messagesCache[msgIdx], isRetracted: true });
        dbPutMessage(_messagesCache[msgIdx]);

        const sessionId = _messagesCache[msgIdx].sessionId;
        const lastMsg = getLastVisibleSessionMessage(sessionId);

        const sessions = loadChatSessions();
        const sessIdx = sessions.findIndex(s => s.id === sessionId);
        if (sessIdx !== -1 && lastMsg && sessions[sessIdx].lastMessageId === lastMsg.id) {
            sessions[sessIdx].lastMessagePreview = "撤回了一条消息";
            saveChatSessions(sessions);
        }
    }
}

export function clearChatSessionMessages(sessionId: string) {
    assertChatWalletSessionWritable(sessionId);
    const deletedMessages = _messagesCache.filter(m => m.sessionId === sessionId);
    assertChatMessagesCanRemovePendingPayments(deletedMessages);
    _messagesCache = _messagesCache.filter(m => m.sessionId !== sessionId);
    dbDeleteMessagesBySession(sessionId);

    // Update session to remove last message preview
    const sessions = loadChatSessions();
    const sessIdx = sessions.findIndex(s => s.id === sessionId);
    if (sessIdx !== -1) {
        sessions[sessIdx].lastMessageId = undefined;
        sessions[sessIdx].lastMessagePreview = "";
        saveChatSessions(sessions);
    }

    dispatchDeletedMessages(deletedMessages);
}

function dispatchDeletedMessages(messages: ChatMessage[], suppressLettersReplay = false): void {
    if (typeof window === "undefined" || messages.length === 0) return;
    window.dispatchEvent(new CustomEvent(CHAT_MESSAGES_DELETED_EVENT, { detail: { messages } }));
    // Run after deletion using a dynamic import to avoid a chat-storage circular dependency.
    // Only card-created world relations are removed; independent links are untouched.
    if (messages.some(m => m.mediaType === "contact_card" && m.mediaData?.contactIntroduction)) {
        void import("./contact-introduction").then(module => module.unlinkDeletedIntroductionCards(messages));
    }
    for (const message of messages) {
        currentLetters()?.deleted({
            id: message.id, sessionId: message.sessionId, role: message.role,
            createdAt: message.createdAt,
            responseBatchId: message.responseBatchId,
            lettersRequestId: message.lettersRequestId ?? message.pluginRequestId,
            suppressReplay: suppressLettersReplay,
        });
        emitChatPluginEvent("message.deleted", { id: message.id, sessionId: message.sessionId });
    }
}

export type ClearChatSessionToolHistoryResult = {
    deletedMessages: number;
    cleanedMessages: number;
};

function isToolHistoryMessage(msg: ChatMessage): boolean {
    return msg.role === "tool"
        || msg.mediaType === "tool_call"
        || msg.mediaType === "tool_result"
        || msg.mediaType === "tool_notice"
        || !!msg.nativeToolResult;
}

function hasNativeToolReplayMetadata(msg: ChatMessage): boolean {
    return msg.nativeToolCalls !== undefined
        || msg.nativeToolReasoning !== undefined
        || msg.nativeToolOpenRouterReasoningDetails !== undefined;
}

function hasVisibleMessagePayload(msg: ChatMessage): boolean {
    return !!msg.content.trim()
        || !!msg.mediaUrl
        || (!!msg.mediaType && msg.mediaType !== "tool_call" && msg.mediaType !== "tool_result" && msg.mediaType !== "tool_notice")
        || !!msg.statusPanel?.trim()
        || !!msg.innerMonologue?.trim()
        || !!msg.reasoningText?.trim()
        || !!msg.stateValues?.length;
}

export function clearChatSessionToolHistory(sessionId: string): ClearChatSessionToolHistoryResult {
    assertChatWalletSessionWritable(sessionId);
    const sessionMessages = getSortedSessionMessages(sessionId);
    const deletedIds = new Set<string>();
    const cleanedMessages: ChatMessage[] = [];

    for (const msg of sessionMessages) {
        if (isToolHistoryMessage(msg)) {
            deletedIds.add(msg.id);
            continue;
        }

        if (!hasNativeToolReplayMetadata(msg)) continue;

        const cleaned: ChatMessage = { ...msg };
        delete cleaned.nativeToolCalls;
        delete cleaned.nativeToolReasoning;
        delete cleaned.nativeToolOpenRouterReasoningDetails;

        if (msg.role === "assistant" && !hasVisibleMessagePayload(cleaned)) {
            deletedIds.add(msg.id);
            continue;
        }

        cleanedMessages.push(cleaned);
    }

    if (deletedIds.size === 0 && cleanedMessages.length === 0) {
        return { deletedMessages: 0, cleanedMessages: 0 };
    }

    const cleanedById = new Map(cleanedMessages.map(msg => [msg.id, msg]));
    _messagesCache = _messagesCache
        .filter(msg => msg.sessionId !== sessionId || !deletedIds.has(msg.id))
        .map(msg => cleanedById.get(msg.id) || msg);

    if (deletedIds.size > 0) {
        syncDeletedResponseBatchMetadata(sessionMessages.filter(message => deletedIds.has(message.id)));
    }

    if (deletedIds.size > 0) dbDeleteMessagesByIds([...deletedIds]);
    if (cleanedMessages.length > 0) dbPutMessages(cleanedMessages);
    if (deletedIds.size > 0) reindexSessionMessageOrders(sessionId);

    const lastMsg = getLastVisibleSessionMessage(sessionId);
    const sessions = loadChatSessions();
    const sessIdx = sessions.findIndex(s => s.id === sessionId);
    if (sessIdx !== -1) {
        if (lastMsg) {
            sessions[sessIdx].lastMessageId = lastMsg.id;
            sessions[sessIdx].lastMessagePreview = getChatMessagePreview(lastMsg);
            sessions[sessIdx].updatedAt = lastMsg.createdAt;
        } else {
            sessions[sessIdx].lastMessageId = undefined;
            sessions[sessIdx].lastMessagePreview = "";
        }
        saveChatSessions(sessions);
    }

    return { deletedMessages: deletedIds.size, cleanedMessages: cleanedMessages.length };
}

// ── CRUD for App Settings ─────────────────────
export function loadChatAppSettings(): ChatAppSettings {
    if (typeof window === "undefined") return DEFAULT_CHAT_APP_SETTINGS;
    try {
        const raw = kvGet(SETTINGS_KEY);
        return raw ? { ...DEFAULT_CHAT_APP_SETTINGS, ...JSON.parse(raw) } : DEFAULT_CHAT_APP_SETTINGS;
    } catch {
        return DEFAULT_CHAT_APP_SETTINGS;
    }
}

export function saveChatAppSettings(settings: ChatAppSettings) {
    if (typeof window === "undefined") return;
    kvSet(SETTINGS_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent(CHAT_APP_SETTINGS_UPDATED_EVENT, { detail: settings }));
}

// --- Follow-up schedule persistence (supports multiple sessions) ---

const FOLLOW_UP_SCHEDULES_KEY = "ai_phone_followup_schedules_v1";
registerKvMigration(SETTINGS_KEY);
registerKvMigration(FOLLOW_UP_SCHEDULES_KEY);

export type FollowUpSchedule = {
    sessionId: string;
    fireAt: number;   // timestamp (ms) when next follow-up should fire
    count: number;     // how many follow-ups already sent
    delaySec?: number; // actual computed delay (for {{delay}} prompt template)
};

export function loadAllFollowUpSchedules(): FollowUpSchedule[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = kvGet(FOLLOW_UP_SCHEDULES_KEY);
        return raw ? JSON.parse(raw) as FollowUpSchedule[] : [];
    } catch { return []; }
}

function saveAllFollowUpSchedules(schedules: FollowUpSchedule[]): void {
    if (typeof window === "undefined") return;
    kvSet(FOLLOW_UP_SCHEDULES_KEY, JSON.stringify(schedules));
}

export function saveFollowUpSchedule(schedule: FollowUpSchedule): void {
    const all = loadAllFollowUpSchedules();
    const idx = all.findIndex(s => s.sessionId === schedule.sessionId);
    if (idx >= 0) all[idx] = schedule; else all.push(schedule);
    saveAllFollowUpSchedules(all);
}

export function loadFollowUpSchedule(sessionId: string): FollowUpSchedule | null {
    return loadAllFollowUpSchedules().find(s => s.sessionId === sessionId) || null;
}

export function clearFollowUpSchedule(sessionId: string): void {
    saveAllFollowUpSchedules(loadAllFollowUpSchedules().filter(s => s.sessionId !== sessionId));
}

// A custom payment is a transaction-linked message, not an editable sticker.
// Keep even incomplete/imported proofs protected. Only the wallet journal may
// change its financial media data; ordinary text edits and legacy cards retain
// their existing behavior.
function hasCustomMoneyProof(row: {mediaData?: ChatMessage["mediaData"]}): boolean {
    const d = row.mediaData;
    return isChatCustomMoneyData(d) || (typeof d?.walletTransactionId === "string" && d.walletTransactionId.startsWith("custom_chat_"));
}

/** A pending custom debit still needs its actual card for receipt/refund.
 * Preflight the whole deletion set before changing any message, session or
 * metadata. Completed custom payments and legacy fiat remain deletable. */
export function assertChatMessagesCanRemovePendingPayments(rows: readonly ChatMessage[]): void {
    const customId = (value: unknown) => typeof value === "string" && value.startsWith("custom_chat_");
    if (rows.some(row => {
        const d = row.mediaData;
        if (!d || !hasCustomMoneyProof(row) || (!d.walletCustomMoney && !customId(d.walletTransactionId))) return false;
        if (d.status === "received" && customId(d.walletDepositTransactionId)) return false;
        if (d.status === "declined" && customId(d.walletRefundTransactionId)) return false;
        if (d.status === "opened" && (customId(d.walletDepositTransactionId) ||
            (d.packetClaims?.length && d.packetClaims.length >= (d.count || 1) && d.packetClaims.every(claim => customId(claim.transactionId))))) return false;
        // An explicit reset or a successful retry can permanently invalidate an
        // old restored card. Permit its removal only with the exact original
        // payer/debit technical proof and no live debit; never infer from a
        // missing or malformed wallet, or the currently selected user persona.
        const money = normalizeWalletCustomMoney(d.walletCustomMoney);
        const payer = money && chatWalletPartyFromKey(money.payer);
        if (payer && customId(d.walletTransactionId)) {
            const key = payer.ownerId ? `ai_phone_character_wallet_v1_${payer.ownerId}` : payer.userIdentityId
                ? `ai_phone_user_wallet_v1_${encodeURIComponent(payer.userIdentityId)}` : "ai_phone_wallet_state_v1";
            try {
                const wallet = JSON.parse(kvGet(key) || "null");
                const ledgers = wallet?.customAccounts ?? [];
                if (wallet && Array.isArray(ledgers) && ledgers.every(account => Array.isArray(account?.entries)) &&
                    !ledgers.some(account => account.entries.some((entry: { id?: unknown } | null) => entry?.id === d.walletTransactionId))) {
                    const canceled = wallet.processedReferences?.[`canceled:message:${row.id}`];
                    const reset = wallet.processedReferences?.[`custom-send:message:${row.id}`];
                    if ((canceled?.id === d.walletTransactionId && canceled.cardId === money.accountId) ||
                        (reset?.id === d.walletTransactionId && reset.cardId === money.accountId && Array.isArray(wallet.blockedMessageIds) &&
                            wallet.blockedMessageIds.includes(row.id) && Date.parse(wallet.resetAt) >= Date.parse(row.createdAt))) return false;
                }
            } catch { /* unverified/corrupt proof: retain the card */ }
        }
        return true;
    })) throw new Error("还有未结算的自定义货币款项，请先领取、退回或通过重回撤销原款项，再删除或撤回消息。");
}
export function assertChatSessionCanRemovePendingPayments(sessionId: string): void {
    assertChatMessagesCanRemovePendingPayments(_messagesCache.filter(row => row.sessionId === sessionId));
}
function assertCustomMoneyMediaUnchanged(previous: ChatMessage, next: ChatMessage): void {
    if ((hasCustomMoneyProof(previous) || hasCustomMoneyProof(next)) &&
        (previous.mediaType !== next.mediaType || !sameChatValue(previous.mediaData, next.mediaData)))
        throw new Error("自定义货币卡片的交易内容不能通过编辑修改，请使用原卡片的领取或退回操作。");
}
function assertNoCustomMoneyReplacement(previous: readonly {mediaData?: ChatMessage["mediaData"]}[], replacement: readonly {mediaData?: ChatMessage["mediaData"]}[]): void {
    if (previous.some(hasCustomMoneyProof) || replacement.some(hasCustomMoneyProof))
        throw new Error("含自定义货币卡片的回复不能通过编辑重新生成，原消息和钱包流水已保留。");
}

/** Update the mediaData.status of a message (for red packet / transfer interactions). */
export function updateMessageMediaStatus(messageId: string, newStatus: "pending" | "opened" | "received" | "declined") {
    assertChatWalletMessageWritable(messageId);
    const idx = _messagesCache.findIndex(m => m.id === messageId);
    if (idx !== -1) {
        const previous = _messagesCache[idx];
        const next = { ...previous, mediaData: { ...previous.mediaData, status: newStatus } };
        assertCustomMoneyMediaUnchanged(previous, next);
        replaceCachedMessage(idx, next);
        dbPutMessage(_messagesCache[idx]);
    }
}

/** Persist the last valid position on each fixed-song message, including unmounted cards. */
export function syncSharedMusicPosition(trackId: string, position: number, duration: number) {
    if (!trackId || !Number.isFinite(position) || position < 0 || isChatWalletRecoveryRequired()) return;
    for (const message of _messagesCache) {
        if (message.mediaType !== "music_share" || message.mediaData?.musicTrackId !== trackId || isChatWalletSessionCommitBusy(message.sessionId)) continue;
        message.mediaData = { ...message.mediaData, musicLastPosition: position,
            ...(Number.isFinite(duration) && duration > 0 ? { musicDuration: duration } : {}) };
        dbPutMessage(message);
    }
}

/** Update the full mediaData of a message (for group red packet claims, etc.). */
export function updateMessageMediaData(messageId: string, data: ChatMessage["mediaData"]) {
    assertChatWalletMessageWritable(messageId);
    const idx = _messagesCache.findIndex(m => m.id === messageId);
    if (idx !== -1) {
        const updated = { ..._messagesCache[idx], mediaData: data };
        assertCustomMoneyMediaUnchanged(_messagesCache[idx], updated);
        replaceCachedMessage(idx, updated);
        dbPutMessage(_messagesCache[idx]);
    }
}

export function updateMessageMediaUrl(messageId: string, mediaUrl: string) {
    assertChatWalletMessageWritable(messageId);
    const idx = _messagesCache.findIndex(m => m.id === messageId);
    if (idx !== -1) {
        replaceCachedMessage(idx, { ..._messagesCache[idx], mediaUrl });
        dbPutMessage(_messagesCache[idx]);
    }
}

/**
 * 语音合成结果落库：优先走内存缓存（当前会话可见时同步生效）；缓存里没有
 * （合成期间用户已切走会话）就直接读库改库——合成一次的音频绝不能丢，
 * 丢了就是下一次白花钱的重新合成。
 */
export async function persistMessageVoiceAudio(
    messageId: string,
    mediaUrl: string,
    synthesizedFromText: string,
    voiceDuration?: number,
): Promise<void> {
    // All hydrated messages are cached across sessions. Never recreate a deleted message.
    assertChatWalletMessageWritable(messageId);
    const original = _messagesCache.find(m => m.id === messageId);
    if (!original || original.mediaType !== "audio" || original.isRetracted) throw new Error("语音消息已不存在");
    const withAudio = (m: ChatMessage): ChatMessage => ({
        ...m, mediaUrl, mediaData: { ...m.mediaData, synthesizedFromText, voiceDuration },
    });
    // Await the actual write before replacing the old audio in memory.
    const next = withAudio(original);
    await chatDb.messages.put(next);
    if (isChatWalletSessionCommitBusy(original.sessionId)) await waitForChatWalletRetry();
    assertChatWalletRecoverySafe();
    const idx = _messagesCache.findIndex(m => m.id === messageId);
    if (idx < 0 || _messagesCache[idx].isRetracted || _messagesCache[idx].mediaType !== "audio") throw new Error("语音消息已不存在");
    const current = _messagesCache[idx];
    const merged = current === original ? next : withAudio(current);
    if (current !== original) dbPutMessage(merged);
    replaceCachedMessage(idx, merged);
}

export function updateChatMessage(
    messageId: string,
    patch: Partial<Pick<ChatMessage, "content" | "mediaType" | "mediaUrl" | "mediaData">>,
): ChatMessage | null {
    assertChatWalletMessageWritable(messageId);
    const idx = _messagesCache.findIndex(m => m.id === messageId);
    if (idx === -1) return null;

    const merged = { ..._messagesCache[idx], ...patch };
    assertCustomMoneyMediaUnchanged(_messagesCache[idx], merged);
    replaceCachedMessage(idx, merged);
    const updated = _messagesCache[idx];
    dbPutMessage(updated);

    const sessions = loadChatSessions();
    const sessIdx = sessions.findIndex(s => s.id === updated.sessionId);
    if (sessIdx !== -1 && sessions[sessIdx].lastMessageId === updated.id) {
        sessions[sessIdx].lastMessagePreview = getChatMessagePreview(updated);
        sessions[sessIdx].updatedAt = updated.createdAt;
        saveChatSessions(sessions);
    }

    currentLetters()?.updated({ id: messageId, patch });
    emitChatPluginEvent("message.updated", { id: messageId, patch });

    return updated;
}

function replacePhotoDirectiveDescription(
    text: string | undefined,
    oldDescription: string,
    nextDescription: string,
    nextUseReferenceImage?: boolean,
): string | undefined {
    const oldDesc = oldDescription.trim();
    const nextDesc = nextDescription.trim();
    // 原描述必须匹配到具体那一条照片标签才改：一条回复里可能有多张照片，
    // 放宽成"原描述为空也改"会把其它照片的描述一并覆盖。
    if (!text || !oldDesc || !nextDesc) return text;

    let changed = false;
    const withExplicitMode = text.replace(/\[照片[:：]\s*(使用参考图|不使用参考图)\s*[:：]\s*([^\]]+?)\]/g, (full, mode: string, desc: string) => {
        if (desc.trim() !== oldDesc) return full;
        const targetMode = nextUseReferenceImage !== undefined
            ? (nextUseReferenceImage ? "使用参考图" : "不使用参考图")
            : mode;
        if (targetMode === mode && desc.trim() === nextDesc) return full;
        changed = true;
        return `[照片:${targetMode}:${nextDesc}]`;
    });
    if (changed) return withExplicitMode;

    return text.replace(/\[照片[:：]\s*([^\]]+?)\]/g, (full, desc: string) => {
        if (desc.trim() !== oldDesc) return full;
        const targetMode = nextUseReferenceImage !== undefined
            ? (nextUseReferenceImage ? "使用参考图" : "不使用参考图")
            : undefined;
        const replacement = targetMode ? `[照片:${targetMode}:${nextDesc}]` : `[照片:${nextDesc}]`;
        if (replacement === full) return full;
        changed = true;
        return replacement;
    });
}

export function syncChatGeneratedImagePromptText(
    messageId: string,
    oldDescription: string,
    nextDescription: string,
    nextUseReferenceImage?: boolean,
): ChatMessage[] {
    assertChatWalletMessageWritable(messageId);
    const target = _messagesCache.find(m => m.id === messageId);
    if (!target) return [];

    const changed = new Map<string, ChatMessage>();
    const targetNextRaw = replacePhotoDirectiveDescription(target.rawResponseText, oldDescription, nextDescription, nextUseReferenceImage);
    const targetNextEditable = replacePhotoDirectiveDescription(target.editableResponseText, oldDescription, nextDescription, nextUseReferenceImage);

    if (target.rawResponseText && targetNextRaw && targetNextRaw !== target.rawResponseText && target.responseBatchId) {
        for (const msg of _messagesCache) {
            if (
                msg.sessionId === target.sessionId
                && msg.responseBatchId === target.responseBatchId
                && msg.rawResponseText === target.rawResponseText
            ) {
                changed.set(msg.id, { ...(changed.get(msg.id) || msg), rawResponseText: targetNextRaw });
            }
        }
    }

    if (target.editableResponseText && targetNextEditable && targetNextEditable !== target.editableResponseText && target.responseRoundId) {
        for (const msg of _messagesCache) {
            if (
                msg.sessionId === target.sessionId
                && msg.responseRoundId === target.responseRoundId
                && msg.editableResponseText === target.editableResponseText
            ) {
                changed.set(msg.id, { ...(changed.get(msg.id) || msg), editableResponseText: targetNextEditable });
            }
        }
    }

    if (changed.size === 0) return [];
    _messagesCache = _messagesCache.map(msg => changed.get(msg.id) || msg);
    const updatedMessages = [...changed.values()];
    dbPutMessages(updatedMessages);
    return updatedMessages;
}

/**
 * Replace a single message with multiple parsed parts (for rich media reprocessing).
 * Preserves the original timestamp and metadata; returns the new messages.
 */
export function replaceMessageWithParts(
    originalId: string,
    parts: { content: string; mediaType?: ChatMessage["mediaType"]; mediaData?: ChatMessage["mediaData"] }[],
): ChatMessage[] {
    assertChatWalletMessageWritable(originalId);
    const idx = _messagesCache.findIndex(m => m.id === originalId);
    if (idx === -1 || parts.length === 0) return [];

    const original = _messagesCache[idx];
    assertNoCustomMoneyReplacement([original], parts);
    const baseOrder = getStableMessageOrder(original) ?? getNextMessageOrder(original.sessionId);

    // Remove original
    indexedMessages = undefined;
    _messagesCache.splice(idx, 1);
    dbDeleteMessage(originalId);

    // Insert parsed parts at the same position, preserving timestamp
    const newMsgs: ChatMessage[] = [];
    for (let i = 0; i < parts.length; i++) {
        const newMsg: ChatMessage = {
            id: `${originalId}_p${i}`,
            sessionId: original.sessionId,
            role: original.role,
            content: parts[i].content,
            faceToFaceMode: original.faceToFaceMode,
            faceToFaceKind: original.faceToFaceKind,
            mediaType: parts[i].mediaType,
            origin: original.origin,
            mediaData: parts[i].mediaData,
            status: original.status,
            createdAt: original.createdAt,
            order: baseOrder + i * 0.001,
            responseBatchId: original.responseBatchId,
            rawResponseText: original.rawResponseText,
            responseRoundId: original.responseRoundId,
            editableResponseText: original.editableResponseText,
            statusPanel: i === 0 ? original.statusPanel : undefined,
            innerMonologue: i === 0 ? original.innerMonologue : undefined,
            reasoningText: i === 0 ? original.reasoningText : undefined,
            recoveredDraftText: i === 0 ? original.recoveredDraftText : undefined,
            stateValues: i === 0 ? original.stateValues : undefined,
            freshStateValues: i === 0 ? original.freshStateValues : undefined,
            followUpIndex: original.followUpIndex,
            senderCharacterId: original.senderCharacterId,
            senderName: original.senderName,
        };
        _messagesCache.splice(idx + i, 0, newMsg);
        dbPutMessage(newMsg);
        newMsgs.push(newMsg);
    }

    reindexSessionMessageOrders(original.sessionId);
    const newIds = new Set(newMsgs.map(msg => msg.id));
    return getSortedSessionMessages(original.sessionId).filter(msg => newIds.has(msg.id));
}

// Reuse a saved voice only when its actual spoken original and speaker still match.
function makeEditedVoiceReuse(previous: ChatMessage[]) {
    const used = new Set<string>();
    return (part: Pick<ChatMessage, "content" | "mediaType" | "mediaData" | "senderCharacterId">): Partial<ChatMessage> => {
        if (part.mediaType !== "audio") return {};
        const label = part.mediaData?.label || part.content;
        const speech = splitBilingualText(label)?.original || label;
        const old = previous.find(row => row.mediaType === "audio" && !!row.mediaUrl && !used.has(row.id)
            && row.senderCharacterId === part.senderCharacterId
            && (splitBilingualText(row.mediaData?.label || row.content)?.original || row.mediaData?.label || row.content) === speech
            && (!row.mediaData?.synthesizedFromText || row.mediaData.synthesizedFromText === speech));
        if (!old) return {};
        used.add(old.id);
        return { mediaUrl: old.mediaUrl, mediaData: { ...part.mediaData, synthesizedFromText: speech,
            voiceDuration: old.mediaData?.voiceDuration, voiceTextExpanded: old.mediaData?.voiceTextExpanded } };
    };
}

/** Update only the selected bilingual message and its corresponding editable source.
 * Reject ambiguous repeated text rather than replacing another bubble.
 */
export function updateChatMessageTranslation(messageId: string, expected: string, translated: string): ChatMessage[] {
    assertChatWalletMessageWritable(messageId);
    const target = _messagesCache.find(m => m.id === messageId);
    if (!target || target.isRetracted) throw new Error("消息已不存在");
    const current = target.mediaType === "audio" ? target.mediaData?.label || target.content : target.content;
    if (current !== expected) throw new Error("消息已修改，请重新翻译");
    const original = splitBilingualText(current)?.original || current;
    const next = original + " | " + translated;
    const replaceSource = (source: string | undefined) => {
        if (!source) return source;
        const at = source.indexOf(current);
        if (at < 0 || source.indexOf(current, at + current.length) >= 0)
            throw new Error("无法唯一定位原始回复，请使用编辑回复修改译文");
        return source.slice(0, at) + next + source.slice(at + current.length);
    };
    const raw = replaceSource(target.rawResponseText);
    const round = replaceSource(target.editableResponseText);
    const changed: ChatMessage[] = [];
    for (const row of _messagesCache) {
        if (row.sessionId !== target.sessionId) continue;
        let updated = row;
        if (target.responseBatchId && row.responseBatchId === target.responseBatchId && row.rawResponseText === target.rawResponseText && raw !== row.rawResponseText)
            updated = {...updated, rawResponseText: raw};
        if (target.responseRoundId && row.responseRoundId === target.responseRoundId && row.editableResponseText === target.editableResponseText && round !== row.editableResponseText)
            updated = {...updated, editableResponseText: round};
        if (row.id === target.id) updated = target.mediaType === "audio"
            ? {...updated, mediaData: {...updated.mediaData, label: next}}
            : {...updated, content: next};
        if (updated !== row) changed.push(updated);
    }
    const byId = new Map(changed.map(row => [row.id,row]));
    _messagesCache = _messagesCache.map(row => byId.get(row.id) || row);
    dbPutMessages(changed);
    const sessions = loadChatSessions();
    const session = sessions.find(row => row.id === target.sessionId);
    if (session?.lastMessageId === target.id) {
        session.lastMessagePreview = getChatMessagePreview(byId.get(target.id)!);
        saveChatSessions(sessions);
    }
    return changed;
}

const editingReplySessions = new Set<string>();

/** Publish a complete manual retry. The prompt and selected batch must describe the same history. */
export async function commitChatRetry(
    sessionId: string,
    snapshot: ChatMessage[],
    startMessageId: string,
    drafts: ChatMessageDraft[],
    isActive: () => boolean,
    lastMessageId: string,
): Promise<ChatMessage[]> {
    assertChatWalletRecoverySafe();
    const session = _sessionsCache.find(row => row.id === sessionId);
    const start = snapshot.findIndex(row => row.id === startMessageId);
    const end = snapshot.findIndex(row => row.id === lastMessageId);
    if (!_hydrated || !session || editingReplySessions.has(sessionId) || start < 0 || end < start || !isActive()) {
        throw new StaleChatRetryError();
    }
    if (!drafts.some(draft => draft.role === "assistant") || drafts.some(draft =>
        draft.sessionId !== sessionId || draft.role === "user")) throw new Error("没有可保存的重回回复。");

    const baseline = getSortedSessionMessages(sessionId);
    if (baseline.length !== snapshot.length || baseline.some((row, index) =>
        !sameChatValue(row, snapshot[index]))) throw new StaleChatRetryError();

    const assertCurrent = () => {
        const current = getSortedSessionMessages(sessionId);
        if (!isActive() || current.length !== baseline.length || current.some((row, index) => row !== baseline[index] || !sameChatValue(row, snapshot[index]))
            || !_sessionsCache.some(row => row.id === sessionId)) throw new StaleChatRetryError();
        const guardedCustom=drafts.filter(d=>isChatCustomMoneyData(d.mediaData)&&d.mediaData?.walletExpectedIdentity!==undefined);
        if(guardedCustom.length){
            const identity=resolveUserIdentity(session.isGroup?undefined:session.contactId,session.isGroup?"group_chat":"chat")?.id??null;
            if(guardedCustom.some(d=>d.mediaData?.walletExpectedIdentity!==identity))throw new Error("聊天身份已切换，已保留原回复和钱包流水。");
        }
    };

    editingReplySessions.add(sessionId);
    try {
        const anchor = snapshot[start];
        const selected = snapshot.slice(start, end + 1).filter(row => {
            if (row.role === "user") return false;
            if (session.isGroup && anchor.responseRoundId) return row.responseRoundId === anchor.responseRoundId;
            return anchor.responseBatchId ? row.responseBatchId === anchor.responseBatchId : row.id === startMessageId;
        });
        if (!selected.length || selected.at(-1)?.id !== lastMessageId) throw new StaleChatRetryError();
        const deleted = expandToolExecutionDeleteSet([...selected, ...trailingRetryToolMessages(snapshot, end, selected)]);
        const removed = new Set(deleted.map(row => row.id));
        const before = baseline.slice(0, start).filter(row => !removed.has(row.id));
        const after = baseline.slice(start).filter(row => !removed.has(row.id));
        const historical = isHistoricalChatRetry(baseline, end);
        const wallet = createChatRetryWalletPlan();
        const cardsToCheck: ChatMessage[] = [];
        for (const row of deleted) {
            const data = row.mediaData;
            if (!data || !["transfer", "red_packet", "gift", "payment_request"].includes(row.mediaType || "")) continue;
            cardsToCheck.push(row);
            if (row.role !== "assistant" || data.takeoutOrderId || data.shoppingGiftId || data.giftOrderId
                || data.shoppingOrderId || data.paymentResolvedAt || data.paymentWalletTransactionId
                || data.walletDepositTransactionId || data.walletRefundTransactionId || data.packetClaims?.length
                || data.claimedBy?.length || Object.keys(data.claimedAmounts ?? {}).length
                || (data.status && data.status !== "pending"))
                throw new Error("原回复包含已处理的交易或关联订单，已保留原回复和流水。");
            if (session.isGroup && data.walletTransactionId && !row.senderCharacterId) throw new Error("无法核对群聊付款人，原回复已保留。");
            if (isChatCustomMoneyData(data) && !data.walletCustomMoney && row.status !== "rejected") throw new Error("无法核对自定义货币原扣款，原回复已保留。");
            if (data.walletTransactionId) wallet.refund(row.senderCharacterId || session.contactId, row.id, data.walletTransactionId, data.walletCustomMoney);
            else if (row.status !== "rejected" && row.mediaType !== "payment_request" && Number(data.amount) > 0)
                throw new Error("未找到原扣款凭据，为保护账本已保留原回复。");
        }
        const metadata = deletedResponseMetadataChanges(deleted, [...before, ...after]);
        const history = before.map(row => metadata.get(row.id) ?? row);
        const startOrder = getStableMessageOrder(anchor);
        const nextOrder = after.length ? getStableMessageOrder(after[0]) : null;
        // Preserve existing orders wherever the saved history has usable slots.
        const useSlots = startOrder !== null && (!after.length || (nextOrder !== null && nextOrder > startOrder));
        const step = useSlots && nextOrder !== null ? Math.min(1, (nextOrder - startOrder!) / drafts.length) : 1;
        const usedIds = new Set(baseline.map(row => row.id));
        const replacement: ChatMessage[] = [];
        for (const draft of drafts) {
            const order = useSlots ? startOrder! + step * replacement.length : history.length;

            const { message, discard } = prepareChatMessage(draft, order, history, historical);
            if (["transfer", "red_packet", "gift", "payment_request"].includes(draft.mediaType || "") && draft.mediaType !== message.mediaType)
                throw new Error("新卡片无法生成，原回复已保留。");
            if(isChatCustomMoneyData(draft.mediaData)&&(!isChatCustomMoneyData(message.mediaData)||draft.mediaData?.customCurrencyId!==message.mediaData?.customCurrencyId))
                throw new Error("新卡片的自定义货币已变化，原回复已保留。");
            const card = message.mediaData;
            if (card?.walletTransactionId || card?.takeoutOrderId || card?.shoppingGiftId || card?.giftOrderId || card?.shoppingOrderId
                || card?.walletRefundTransactionId || card?.walletDepositTransactionId || card?.paymentWalletTransactionId
                || card?.paymentResolvedAt || card?.packetClaims?.length || card?.claimedBy?.length || Object.keys(card?.claimedAmounts ?? {}).length
                || (["transfer", "red_packet", "gift", "payment_request"].includes(message.mediaType || "") && card?.status && card.status !== "pending"))
                throw new Error("重回不能重放关联订单或已结算的交易。");
            if (usedIds.has(message.id)) throw new Error("消息标识已被使用，请重试。");
            usedIds.add(message.id);
            if (discard) throw new Error("重回回复包含无效消息。");
            if (historical) {
                const original = selected[Math.min(replacement.length, selected.length - 1)];
                message.createdAt = original.createdAt;
                message.status = original.status;
                message.cloudSync = original.cloudSync;
                message.lettersRequestId = original.lettersRequestId;
                message.pluginRequestId = original.pluginRequestId;
            }
            if (["transfer", "red_packet", "gift"].includes(message.mediaType || "") && message.status !== "rejected"
                && (!Number.isFinite(Number(card?.amount)) || Number(card?.amount) <= 0))
                throw new Error("新卡片缺少有效金额，原回复已保留。");
            const paidCard = ["transfer", "red_packet", "gift"].includes(message.mediaType || "") && message.status !== "rejected";
            if (paidCard && !(session.isGroup ? message.senderCharacterId : message.senderCharacterId || session.contactId))
                throw new Error("无法核对付款人，原回复已保留。");
            chargeAssistantCard(message, session, wallet.pay, wallet.payCustom);
            if (paidCard && !message.mediaData?.walletTransactionId)
                throw new Error("新卡片扣款信息无效，原回复已保留。");
            history.push(message);
            replacement.push(message);
        }
        const ordered = history.concat(after.map(row => metadata.get(row.id) ?? row));
        const changes = new Map(metadata);
        for (const row of replacement) changes.set(row.id, row);
        if (!useSlots) ordered.forEach((row, order) => {
            if (row.order !== order) changes.set(row.id, { ...row, order });
        });
        const last = [...ordered].reverse().find(isSessionPreviewCandidate);
        const preview = {
            lastMessageId: last?.id, lastMessagePreview: last ? getChatMessagePreview(last) : "",
            updatedAt: last?.createdAt ?? session.updatedAt,
            ...(!historical && (_activeChatSessionId !== sessionId || document.visibilityState !== "visible") && {
                unreadCount: Math.max(0, session.unreadCount || 0) + replacement.filter(row =>
                    row.role === "assistant" && isSessionPreviewCandidate(row)).length,
            }),
        };
        assertCurrent();
        const walletCards = [...deleted, ...replacement].some(row =>
            ["transfer", "red_packet", "gift", "payment_request"].includes(row.mediaType || ""));
        if (walletCards) committingWalletSessions.set(sessionId, structuredClone(_sessionsCache.find(row => row.id === sessionId)!));
        try {
            await dbCommitReplyEdit(sessionId, [...removed], [...changes.values()], preview, {
                snapshot, assertCurrent, walletCards,
                release: () => { committingWalletSessions.delete(sessionId); },
                assertWalletCurrent: () => assertRetryCardsUnsettled(cardsToCheck),
                publish: () => {
                    _messagesCache = _messagesCache.flatMap(row => {
                        if (row.id === startMessageId) return replacement;
                        return removed.has(row.id) ? [] : [changes.get(row.id) ?? row];
                    });
                    _sessionsCache = _sessionsCache.map(row => row.id === sessionId ? { ...row, ...preview } : row);
                    committingWalletSessions.delete(sessionId);
                },
            }, wallet.edits());
        } finally {
            committingWalletSessions.delete(sessionId);
        }

        try { wallet.notify(); } catch (error) { console.warn("[Wallet] retry notification failed", error); }
        if (historical) {
            dispatchResponseBatchReplaced(sessionId, replacement, replacement[0].editableResponseText ?? replacement[0].rawResponseText ?? "");
            window.dispatchEvent(new CustomEvent("chat-sessions-updated"));
            return replacement;
        }

        // A subscriber error after a durable commit cannot turn it back into a failed retry.
        try { dispatchDeletedMessages(deleted, true); }
        catch (error) { console.warn("[Chat] retry deletion notification failed", error); }
        let { memoryPrevious, memoryUser } = memoryContext(sessionId, before);
        for (const row of replacement) {
            try {
                commitChatMemory(row, session, memoryPrevious, memoryUser?.id);
                applyCommittedMessageEffects(row);
                dispatchPersistedMessage(row);
            } catch (error) { console.warn("[Chat] retry message notification failed", error); }
            if (row.role === "assistant" && !row.isRetracted && !["failed", "sending", "rejected"].includes(row.status)) memoryPrevious = row;
        }
        window.dispatchEvent(new CustomEvent("chat-sessions-updated"));
        return replacement;
    } finally {
        editingReplySessions.delete(sessionId);
    }
}

async function commitReplyEdit(
    sessionId: string,
    previous: ChatMessage[],
    replacement: ChatMessage[],
): Promise<ChatMessage[]> {
    assertNoCustomMoneyReplacement(previous, replacement);
    // Rebuild sequence and preview without exposing an uncommitted edit in the memory cache.
    const session = _sessionsCache.find(row => row.id === sessionId);
    if (!_hydrated || !session || editingReplySessions.has(sessionId)) throw new Error("暂时无法保存这次编辑");

    const previousIds = new Set(previous.map(row => row.id));
    const replacementIds = new Set(replacement.map(row => row.id));
    const deletedIds = previous.filter(row => !replacementIds.has(row.id)).map(row => row.id);
    const kept = new Map(_messagesCache
        .filter(row => row.sessionId === sessionId && !previousIds.has(row.id)).map(row => [row.id, row]));
    const ordered = [...kept.values(), ...replacement].sort(compareChatMessages);
    const changed = new Map<string, ChatMessage>();
    ordered.forEach((row, order) => {
        if (row.order === order && kept.has(row.id)) return;
        const updated = row.order === order ? row : { ...row, order };
        ordered[order] = updated;
        changed.set(row.id, updated);
    });
    let last: ChatMessage | undefined;
    for (let i = ordered.length - 1; i >= 0; i--) {
        if (isSessionPreviewCandidate(ordered[i])) { last = ordered[i]; break; }
    }
    const preview = {
        lastMessageId: last?.id,
        lastMessagePreview: last ? getChatMessagePreview(last) : "",
        updatedAt: last?.createdAt || session.updatedAt,
    };
    // Keep the cache in sync only after the IndexedDB transaction commits.
    editingReplySessions.add(sessionId);
    try {
        await dbCommitReplyEdit(sessionId, deletedIds, [...changed.values()], preview);
        const committed = ordered.filter(row => replacementIds.has(row.id));
        const firstIndex = _messagesCache.findIndex(row => row.id === previous[0].id);
        const next: ChatMessage[] = [];
        for (const [index, row] of _messagesCache.entries()) {
            if (index === firstIndex) next.push(...committed);
            if (previousIds.has(row.id)) continue;
            const planned = changed.get(row.id);
            // Concurrent updates to unrelated rows (e.g. a new incoming bubble) take precedence.
            next.push(planned && kept.get(row.id) === row ? planned : row);
        }
        _messagesCache = firstIndex < 0 ? [...next, ...committed] : next;
        // Don't overwrite unrelated in-memory session fields, or a preview updated by a newer message.
        const latest = getLastVisibleSessionMessage(sessionId);
        const actualPreview = latest?.id === preview.lastMessageId ? preview : {
            lastMessageId: latest?.id,
            lastMessagePreview: latest ? getChatMessagePreview(latest) : "",
            updatedAt: latest?.createdAt || session.updatedAt,
        };
        const latestSession = _sessionsCache.find(row => row.id === sessionId);
        if (latestSession) {
            _sessionsCache = _sessionsCache.map(row => row.id === sessionId ? { ...row, ...actualPreview } : row);
            if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("chat-sessions-updated"));
        }
        return committed;
    } finally {
        editingReplySessions.delete(sessionId);
    }
}

export async function replaceResponseBatchWithParts(
    sessionId: string,
    responseBatchId: string,
    rawResponseText: string,
    parts: { content: string; mediaType?: ChatMessage["mediaType"]; mediaData?: ChatMessage["mediaData"] }[],
    options?: {
        statusPanel?: string;
        statusRegionMode?: "custom";
        innerMonologue?: string;
        reasoningText?: string;
        stateValues?: StateValue[];
        freshStateValues?: StateValue[];
        /** 面板挂在第几条（缺省第 0 条；调用方跳过拍一拍/通话留痕这类不显示面板的消息） */
        metaPartIndex?: number;
        toolCallContent?: string;
    },
): Promise<ChatMessage[]> {
    assertChatWalletSessionWritable(sessionId);
    parts = parts.filter(part => !isChatReplyPhoto(part));
    if (parts.length === 0) return [];
    const batchMessages = _loadAllMessages()
        .filter(m => m.sessionId === sessionId && m.responseBatchId === responseBatchId)
        .sort(compareChatMessages);
    if (batchMessages.length === 0) return [];

    const firstMessage = batchMessages[0];
    if (parts.some(part => part.mediaType === "quote")) {
        const history = _messagesCache.filter(message => message.sessionId === sessionId);
        parts = reuseEditedQuoteMetadata(parts.map(part => ({ ...part, senderCharacterId: firstMessage.senderCharacterId })), batchMessages)
            .map(part => withoutFaceActionQuote(part, history));
    }
    const baseOrder = getStableMessageOrder(firstMessage) ?? getNextMessageOrder(sessionId);

    const baseTime = new Date(firstMessage.createdAt).getTime();
    const reuseEditedVoice = makeEditedVoiceReuse(batchMessages);
    const reuseEditedSticker = makeEditedStickerReuse(batchMessages);
    const reasoningText = options?.reasoningText ?? batchMessages.find(message => message.reasoningText)?.reasoningText;
    const recoveredDraftText = batchMessages.find(message => message.recoveredDraftText)?.recoveredDraftText;
    const visibleMessages: ChatMessage[] = parts.map((part, index) => ({
        id: createMessageId(),
        sessionId,
        role: firstMessage.role,
        content: part.content,
        faceToFaceMode: firstMessage.faceToFaceMode,
        faceToFaceKind: firstMessage.faceToFaceMode ? (part.content.startsWith("【现场动作】") && part.content.endsWith("【/现场动作】") ? "action" : "speech") : undefined,
        mediaType: part.mediaType,
        origin: firstMessage.origin,
        mediaData: part.mediaData,
        ...reuseEditedVoice({ ...part, senderCharacterId: firstMessage.senderCharacterId }),
        ...reuseEditedSticker({ ...part, senderCharacterId: firstMessage.senderCharacterId }),
        status: firstMessage.status,
        createdAt: new Date(baseTime + index).toISOString(),
        order: baseOrder + index * 0.001,
        responseBatchId,
        rawResponseText,
        responseRoundId: firstMessage.responseRoundId,
        editableResponseText: firstMessage.editableResponseText,
        // 云消息身份必须跟着走：丢了它，微信云同步下一轮会把原文当成「还没导入过」
        // 再导一遍，编辑后的版本和原文并存（编辑一次多一条）。
        cloudSync: firstMessage.cloudSync,
        statusPanel: index === (options?.metaPartIndex ?? 0) ? options?.statusPanel : undefined,
        statusRegionMode: index === (options?.metaPartIndex ?? 0) && options?.statusPanel ? options?.statusRegionMode : undefined,
        innerMonologue: index === (options?.metaPartIndex ?? 0) ? options?.innerMonologue : undefined,
        reasoningText: index === (options?.metaPartIndex ?? 0) ? reasoningText : undefined,
        recoveredDraftText: index === (options?.metaPartIndex ?? 0) ? recoveredDraftText : undefined,
        stateValues: index === (options?.metaPartIndex ?? 0) ? options?.stateValues : undefined,
        freshStateValues: index === (options?.metaPartIndex ?? 0) ? options?.freshStateValues : undefined,
        followUpIndex: firstMessage.followUpIndex,
        lettersRequestId: firstMessage.lettersRequestId,
        pluginRequestId: firstMessage.pluginRequestId,
        senderCharacterId: firstMessage.senderCharacterId,
        senderName: firstMessage.senderName,
    }));
    const toolCallContent = options?.toolCallContent?.trim();
    const toolCallMessage: ChatMessage | undefined = toolCallContent
        ? {
            id: createMessageId(),
            sessionId,
            role: "assistant",
            content: toolCallContent,
            mediaType: "tool_call",
            status: firstMessage.status,
            createdAt: new Date(baseTime + parts.length).toISOString(),
            order: baseOrder + parts.length * 0.001,
            responseBatchId,
            responseRoundId: firstMessage.responseRoundId,
            editableResponseText: firstMessage.editableResponseText,
            cloudSync: firstMessage.cloudSync,
            followUpIndex: firstMessage.followUpIndex,
            senderCharacterId: firstMessage.senderCharacterId,
            senderName: firstMessage.senderName,
        }
        : undefined;
    const restored = restoreReplyPhotos(batchMessages, visibleMessages, baseOrder, { rawResponseText });
    const newMessages = toolCallMessage
        ? [...restored, { ...toolCallMessage, order: baseOrder + restored.length * 0.001 }]
        : restored;

    const committed = await commitReplyEdit(sessionId, batchMessages, newMessages);
    dispatchResponseBatchReplaced(sessionId, committed, rawResponseText);
    return committed;
}

/**
 * 整批回复被编辑重建：这里不能走 CHAT_MESSAGE_PUSHED / CHAT_MESSAGES_DELETED
 * （前者会被当成新消息新建云端对象，后者会把云端原件删掉），所以单独发一个事件，
 * 由云同步侧「就地覆盖同一条云消息」。
 */
function dispatchResponseBatchReplaced(sessionId: string, messages: ChatMessage[], rawResponseText: string): void {
    if (typeof window === "undefined" || messages.length === 0) return;
    window.dispatchEvent(new CustomEvent(CHAT_RESPONSE_BATCH_REPLACED_EVENT, {
        detail: { sessionId, messages, rawResponseText },
    }));
}

export async function replaceGroupResponseRound(
    sessionId: string,
    responseRoundId: string,
    editableResponseText: string,
    messages: Array<{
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
        reasoningText?: string;
        stateValues?: StateValue[];
        freshStateValues?: StateValue[];
        senderCharacterId?: string;
        senderName?: string;
    }>,
): Promise<ChatMessage[]> {
    assertChatWalletSessionWritable(sessionId);
    messages = messages.filter(message => !isChatReplyPhoto(message));
    if (messages.length === 0) return [];
    const roundMessages = _loadAllMessages()
        .filter(m => m.sessionId === sessionId && m.responseRoundId === responseRoundId)
        .sort(compareChatMessages);
    if (roundMessages.length === 0) return [];

    const firstMessage = roundMessages[0];
    if (messages.some(message => message.mediaType === "quote")) {
        const history = _messagesCache.filter(message => message.sessionId === sessionId);
        messages = reuseEditedQuoteMetadata(messages, roundMessages).map(part => withoutFaceActionQuote(part, history));
    }
    const baseOrder = getStableMessageOrder(firstMessage) ?? getNextMessageOrder(sessionId);

    const baseTime = new Date(firstMessage.createdAt).getTime();
    const reuseEditedVoice = makeEditedVoiceReuse(roundMessages);
    const reuseEditedSticker = makeEditedStickerReuse(roundMessages);
    const storedReasoning = messages.some(message => message.reasoningText !== undefined) ? undefined
        : roundMessages.find(message => message.reasoningText)?.reasoningText;
    const recoveredDraftText = roundMessages.find(message => message.recoveredDraftText)?.recoveredDraftText;
    const draftIndex = Math.max(0, messages.findIndex(message => message.faceToFaceKind !== "action"
        && message.mediaType !== "poke" && message.mediaType !== "group_admin_notice"));
    const textMessages: ChatMessage[] = messages.map((msg, index) => ({
        id: createMessageId(),
        sessionId,
        role: firstMessage.role,
        content: msg.content,
        faceToFaceMode: firstMessage.faceToFaceMode ?? messages.find(m=>m.faceToFaceMode)?.faceToFaceMode,
        faceToFaceKind: msg.faceToFaceKind,
        mediaType: msg.mediaType,
        origin: firstMessage.origin,
        mediaData: msg.mediaData,
        ...reuseEditedVoice(msg),
        ...reuseEditedSticker(msg),
        status: firstMessage.status,
        createdAt: new Date(baseTime + index).toISOString(),
        order: baseOrder + index * 0.001,
        responseBatchId: msg.responseBatchId,
        rawResponseText: msg.rawResponseText,
        responseRoundId,
        editableResponseText,
        cloudSync: firstMessage.cloudSync,
        statusPanel: msg.statusPanel,
        statusRegionMode: msg.statusRegionMode,
        innerMonologue: msg.innerMonologue,
        reasoningText: msg.reasoningText ?? (index === draftIndex ? storedReasoning : undefined),
        recoveredDraftText: index === draftIndex ? recoveredDraftText : undefined,
        stateValues: msg.stateValues,
        freshStateValues: msg.freshStateValues,
        followUpIndex: firstMessage.followUpIndex,
        senderCharacterId: msg.senderCharacterId,
        senderName: msg.senderName,
    }));

    const newMessages = restoreReplyPhotos(roundMessages, textMessages, baseOrder, { editableResponseText });
    return commitReplyEdit(sessionId, roundMessages, newMessages);
}

/** Scan messages in reverse to find the most recent stateValues. */
export function getLatestStateValues(sessionId: string): StateValue[] {
    const msgs = loadChatMessages(sessionId);
    for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].stateValues && msgs[i].stateValues!.length > 0) {
            return msgs[i].stateValues!;
        }
    }
    return [];
}

function getStateOwnerCharacterId(
    msg: Pick<ChatMessage, "sessionId" | "senderCharacterId" | "stateValues">,
    sessionsById: Map<string, ChatSession>,
): string | null {
    if (!msg.stateValues || msg.stateValues.length === 0) return null;
    if (msg.senderCharacterId) return msg.senderCharacterId;

    const session = sessionsById.get(msg.sessionId);
    if (!session || session.isGroup) return null;
    return session.contactId || null;
}

function isBeforeStateCutoff(
    msg: Pick<ChatMessage, "createdAt" | "id">,
    before?: Pick<ChatMessage, "createdAt" | "id">,
): boolean {
    if (!before) return true;
    const msgTime = getMessageTimeValue(msg);
    const beforeTime = getMessageTimeValue(before);
    if (msgTime !== beforeTime) return msgTime < beforeTime;
    return msg.id < before.id;
}

/** Scan all direct and group chat messages for a character's latest stateValues. */
export function getLatestCharacterStateValues(
    characterId: string,
    options?: { before?: Pick<ChatMessage, "createdAt" | "id"> },
): StateValue[] {
    if (!characterId) return [];
    const sessionsById = new Map(loadChatSessions().map(session => [session.id, session]));
    const candidates = _loadAllMessages()
        .filter(msg => {
            if (!isBeforeStateCutoff(msg, options?.before)) return false;
            return getStateOwnerCharacterId(msg, sessionsById) === characterId;
        })
        .sort((a, b) => {
            const timeDiff = getMessageTimeValue(b) - getMessageTimeValue(a);
            if (timeDiff !== 0) return timeDiff;
            return b.id.localeCompare(a.id);
        });

    return candidates[0]?.stateValues || [];
}



