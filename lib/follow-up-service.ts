import { isChatCustomMoneyData } from "./chat-custom-money";
import { waitForChatWalletRetry, isChatWalletRetryBusy } from "./chat-db";
import { currentLetters } from "./time-letters-events";
import { lettersEnabled, LETTERS_CHANGED_EVENT } from "./time-letters-storage";
import {takeFollowUpIntent} from "./follow-up-intent";
import {getCharacterSleep} from "./character-routine";
import {ensureIdleDue,deferIdleCheck} from "./idle-reconnect-storage";
/**
 * Background follow-up service.
 * Runs independently of any React component — fires follow-ups
 * even when the user is not inside the chat room.
 * Messages are saved to storage; UI is notified via CustomEvent.
 */

import {
    getChatDirectory,
    loadChatSessions,
    saveChatSessions,
    loadChatAppSettings,
    loadChatMessages,
    latestUserMessageAt,
    pushChatMessage,
    loadAllFollowUpSchedules,
    saveFollowUpSchedule,
    clearFollowUpSchedule,
    updateMessageMediaStatus,
    updateMessageMediaData,
    settleCustomMoneyCard,
    pushChatMessageWithCustomWallet,
    createResponseBatchId,
    getLatestCharacterStateValues,
} from "./chat-storage";
import type { ChatMessage, StateValue } from "./chat-storage";
import { generateChatCompletion, flattenCompletionResult, TimeLettersReplyRejectedError, UnresolvedChatDraftError } from "./chat-engine";
import { armFollowUpBailout, armIdleReconnectBailout, cancelBailoutKey, cancelBailoutPrefix, cancelFollowUpBailout, startBailoutHeartbeat } from "./push-bailout-client";
import { isWithinPushQuietHours } from "./push-client";
import {
    IDLE_RECONNECT_MAX_CONSECUTIVE,
    loadIdleReconnectRules,
    markIdleReconnectFired,
    resetIdleReconnectForSession,
    suppressIdleReconnectUntil,
    type IdleReconnectRule,
} from "./idle-reconnect-storage";
import { loadFollowUpConfig, resolveUserIdentity } from "./settings-storage";
import { parseAIResponse } from "./rich-message-parser";
import type { ParsedMessagePart } from "./rich-message-parser";
import { getStatusRegionConfig, isCustomStatusRegionActive } from "./chat-status-region";
import { isKnownStickerLabel } from "./sticker-data";
import { loadCharacters } from "./character-storage";
import { bgSetInterval, bgSetTimeout } from "./bg-timer";
import { dispatchChatMessageNotice } from "./chat-notification-events";
import { settleShoppingPaymentRequest } from "./shopping-payment-request";
import { recordWalletCredit, walletCurrency } from "./wallet-storage";
import {
    createPendingChatGeneratedImageData,
    generateAndApplyChatGeneratedImage,
    isPendingChatGeneratedImageMessage,
} from "./generated-image-retry";
import {
    loadTimedWakeSchedules,
    removeTimedWakeSchedule,
    type TimedWakeSchedule,
} from "./timed-wake-storage";
import {
    getMenstrualPeriodCareEvent,
    hasMenstrualPeriodCareTriggered,
    loadMenstrualConfig,
    loadMenstrualRecords,
    saveMenstrualPeriodCareTrigger,
    type MenstrualPeriodCareEvent,
} from "./menstrual-storage";
import {acquireContact,releaseContact,noteContact,latestContactAt,loadContactRuntime} from "./communication-policy";
import { chooseBusyResumeAt, clearBusyHoldPending, getActiveCalendarBusy, loadBusyHoldPending, saveBusyHoldPending } from "./chat-busy-hold";

// ── Constants ──────────────────────────────────────────────
const MAX_FOLLOW_UPS = 10;
const POLL_INTERVAL_MS = 3000; // check every 3 s
const PERIOD_CARE_POLL_INTERVAL_MS = 60_000;
const BACKGROUND_MESSAGE_STAGGER_MS = 800;
const SCHEDULED_OUTBOX_GRACE_MS = 8000;

function resolveFollowUpSenderName(sessionId: string): string {
    const sess = loadChatSessions().find(s => s.id === sessionId);
    if (!sess) return "角色";
    if (sess.isGroup) return sess.groupName?.trim() || "群聊";
    const alias = sess.alias?.trim();
    if (alias) return alias;
    return loadCharacters().find(character => character.id === sess.contactId)?.name?.trim() || "角色";
}

function resolveTimedWakeElapsedMinutes(sched: TimedWakeSchedule, history: ChatMessage[], atMs: number): number {
    if (sched.source === "user") {
        const lastUser = [...history].reverse().find(message => message.role === "user");
        const lastUserAt = lastUser ? Date.parse(lastUser.createdAt) : sched.createdAt;
        return Math.max(1, Math.round((atMs - lastUserAt) / 60000));
    }
    return Math.max(1, Math.round((atMs - sched.createdAt) / 60000));
}

// ── Module state ───────────────────────────────────────────
let stopInterval: (() => void) | null = null;
let periodCareUpdateHandler: (() => void) | null = null;
const activeCallSessions=new Set<string>();
const callStateHandler=(event:Event)=>{const d=(event as CustomEvent).detail;if(d?.sessionId){if(d.active)activeCallSessions.add(d.sessionId);else activeCallSessions.delete(d.sessionId);}};
const firingSet = new Set<string>(); // sessions currently mid-API-call
const cancelledWhileFiring = new Set<string>(); // cancelled during in-flight API call
const timedWakeFiringSet = new Set<string>();
const periodCareFiringSet = new Set<string>();
const backgroundReplyFiringSet = new Set<string>();
const busyHoldFiringSet = new Set<string>();
// 正在后台生成回复的会话（追问/定时唤醒/经期关心/统一后台回复）。
// 聊天室挂载时查询它：中途进入也能立刻显示「正在输入」，补上事件错过的缝
const backgroundGeneratingSessions = new Set<string>();
const cancelledBackgroundSessions = new Set<string>();

/** 该会话是否正有后台回复在生成（聊天室中途挂载时用来恢复输入中状态）。 */
export function isBackgroundReplyGenerating(sessionId: string): boolean {
    return backgroundGeneratingSessions.has(sessionId);
}

export function cancelBackgroundGeneration(sessionId: string): void {
    if (!backgroundGeneratingSessions.has(sessionId) && !firingSet.has(sessionId)) return;
    cancelledBackgroundSessions.add(sessionId);
    if (firingSet.has(sessionId)) cancelledWhileFiring.add(sessionId);
    cancelFollowUpBailout(sessionId);
}

function isBackgroundGenerationCancelled(sessionId: string): boolean {
    return cancelledBackgroundSessions.has(sessionId);
}
let lastPeriodCarePollAt = 0;
let scheduledOutboxGraceUntil = 0;
let scheduledOutboxVisibilityHandler: (() => void) | null = null;
let scheduledOutboxFocusHandler: (() => void) | null = null;
let scheduledOutboxPageShowHandler: (() => void) | null = null;

function extendScheduledOutboxGrace(): void {
    scheduledOutboxGraceUntil = Math.max(scheduledOutboxGraceUntil, Date.now() + SCHEDULED_OUTBOX_GRACE_MS);
}

// ── Public API ─────────────────────────────────────────────

export function clearSupersededFollowUps() {
    if (!lettersEnabled()) return;
    for (const { sessionId } of loadAllFollowUpSchedules()) {
        clearFollowUpSchedule(sessionId);
        cancelFollowUpBailout(sessionId);
    }
    for (const id of firingSet) cancelledWhileFiring.add(id);
}

export function startFollowUpService() {
    if (stopInterval) return; // already running
    console.log("[FollowUp] Service started, polling every", POLL_INTERVAL_MS, "ms");
    clearSupersededFollowUps();
    if (typeof window !== "undefined") window.addEventListener(LETTERS_CHANGED_EVENT, clearSupersededFollowUps);
    extendScheduledOutboxGrace();
    stopInterval = bgSetInterval(pollSchedules, POLL_INTERVAL_MS);
    if (typeof window !== "undefined") {
        periodCareUpdateHandler = () => {
            lastPeriodCarePollAt = 0;
            pollMenstrualPeriodCare(Date.now());
        };
        window.addEventListener("chat-call-state",callStateHandler);
        window.addEventListener("menstrual-period-care-updated", periodCareUpdateHandler);
        scheduledOutboxVisibilityHandler = () => {
            if (!document.hidden) extendScheduledOutboxGrace();
        };
        scheduledOutboxFocusHandler = extendScheduledOutboxGrace;
        scheduledOutboxPageShowHandler = extendScheduledOutboxGrace;
        document.addEventListener("visibilitychange", scheduledOutboxVisibilityHandler);
        window.addEventListener("focus", scheduledOutboxFocusHandler);
        window.addEventListener("pageshow", scheduledOutboxPageShowHandler);
    }
}

export function stopFollowUpService() {
    if (typeof window !== "undefined") window.removeEventListener(LETTERS_CHANGED_EVENT, clearSupersededFollowUps);
    if(typeof window!=="undefined")window.removeEventListener("chat-call-state",callStateHandler);
    activeCallSessions.clear();
    if (stopInterval) { stopInterval(); stopInterval = null; }
    if (typeof window !== "undefined" && periodCareUpdateHandler) {
        window.removeEventListener("menstrual-period-care-updated", periodCareUpdateHandler);
        periodCareUpdateHandler = null;
    }
    if (typeof window !== "undefined") {
        if (scheduledOutboxVisibilityHandler) {
            document.removeEventListener("visibilitychange", scheduledOutboxVisibilityHandler);
            scheduledOutboxVisibilityHandler = null;
        }
        if (scheduledOutboxFocusHandler) {
            window.removeEventListener("focus", scheduledOutboxFocusHandler);
            scheduledOutboxFocusHandler = null;
        }
        if (scheduledOutboxPageShowHandler) {
            window.removeEventListener("pageshow", scheduledOutboxPageShowHandler);
            scheduledOutboxPageShowHandler = null;
        }
    }
}

/** Schedule a follow-up for a session (called by ChatRoom after AI replies).
 *  Random opportunity; independent of optional status generation. */
export function scheduleFollowUp(sessionId: string, count: number, stateValues?: StateValue[]) {
    if (lettersEnabled()) { takeFollowUpIntent(sessionId); return; }
    const config = loadFollowUpConfig();

    const session=loadChatSessions().find(s=>s.id===sessionId);
    if(!session || session.isGroup || config.enabled===false || count>=(config.maxConsecutive??3)) {clearFollowUpSchedule(sessionId);cancelFollowUpBailout(sessionId);return;}
    const intended=takeFollowUpIntent(sessionId);
    if(intended===undefined){clearFollowUpSchedule(sessionId);cancelFollowUpBailout(sessionId);return;}
    const delaySec=Math.round(intended);
    const fireAt=Date.now()+delaySec*1000;
    saveFollowUpSchedule({ sessionId, fireAt, count, delaySec });
    // 离线推送兜底：把本轮追问的完整请求快照预约到服务端，App 被杀时由服务端接管
    void armFollowUpBailout(sessionId, count, delaySec, fireAt);
}

export async function requestBackgroundChatReply(sessionId: string, lettersRequestId?: string): Promise<{ ok: boolean; skipped?: string }> {
    if (backgroundReplyFiringSet.has(sessionId)) return { ok: false, skipped: "already_running" };
    const session = loadChatSessions().find(s => s.id === sessionId);
    if (!session) return { ok: false, skipped: "missing_session" };

    backgroundReplyFiringSet.add(sessionId);
    try {
        const latestMessages = loadChatMessages(session.id);
        backgroundGeneratingSessions.add(session.id);
        window.dispatchEvent(new CustomEvent("followup-started", { detail: { sessionId: session.id } }));
        const rounds = await generateBackgroundCompletionRounds(
            session,
            latestMessages,
            { lettersRequestId, appTags: session.isGroup ? undefined : ["chat", "text"] },
        );
        if (isBackgroundGenerationCancelled(session.id)) return { ok: false, skipped: "cancelled" };
        const { hasVisible, stateValues } = await saveBackgroundCompletionRounds(
            rounds,
            session.id,
            0,
            undefined,
            latestMessages,
            { lettersRequestId },
        );
        if (hasVisible) scheduleFollowUp(session.id, 0, stateValues);
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
        return { ok: true };
    } catch (error: any) {
        if (error instanceof TimeLettersReplyRejectedError) {
            window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
            return { ok: false, skipped: "letters_reply_rejected" };
        }
        if (error instanceof UnresolvedChatDraftError) {
            pushChatMessage({ sessionId, role: "system", mediaType: "tool_notice", content: "未能安全分离模型草稿和正式回复。原文可在 API 日志查看。" });
            window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
            return { ok: false, skipped: "unresolved_draft" };
        }
        console.error("[BackgroundReply] Error:", error);
        const errorMsg = pushChatMessage({
            sessionId,
            role: "system",
            content: `⚠️ 后台回复失败: ${error?.message || String(error)}`,
        });
        if (lettersRequestId) currentLetters()?.replyFailed({ sessionId, requestId: lettersRequestId, errorMessageId: errorMsg.id });
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId } }));
        return { ok: false };
    } finally {
        backgroundGeneratingSessions.delete(sessionId);
        cancelledBackgroundSessions.delete(sessionId);
        backgroundReplyFiringSet.delete(sessionId);
    }
}

/** Resume a user-requested reply after calendar busy time; independent of anxiety follow-up scheduling. */
async function requestBusyHoldReply(sessionId: string): Promise<void> {
    if (busyHoldFiringSet.has(sessionId)) return;
    const pending = loadBusyHoldPending(sessionId);
    if (!pending?.queued) {
        clearBusyHoldPending(sessionId);
        return;
    }
    const session = loadChatSessions().find(item => item.id === sessionId);
    if (!session) { clearBusyHoldPending(sessionId); return; }
    busyHoldFiringSet.add(sessionId);
    try {
        const latestMessages = loadChatMessages(sessionId);
        backgroundGeneratingSessions.add(sessionId);
        window.dispatchEvent(new CustomEvent("followup-started", { detail: { sessionId } }));
        const wake=getCharacterSleep(session.contactId);
        const history=wake?.briefAwake?[...latestMessages,{id:`night-wake-${Date.now()}`,sessionId:session.id,role:"system" as const,status:"sent" as const,createdAt:new Date().toISOString(),content:"你在睡眠中短暂醒来，只快速看一下待回复消息。按性格简短回应一两句，随后继续休息。"}]:latestMessages;
        const rounds = await generateBackgroundCompletionRounds(session, history, {
            appTags: session.isGroup ? undefined : ["chat", "text", "busy_resume"],
        });
        const newestUser=(items:ChatMessage[])=>[...items].reverse().find(m=>m.role==="user")?.id;
        if(newestUser(loadChatMessages(sessionId))!==newestUser(latestMessages)){const current=loadBusyHoldPending(sessionId);if(current)saveBusyHoldPending({...current,dueAt:Date.now()+15000});return;}
        if (busyHoldFiringSet.has(sessionId) && !isBackgroundGenerationCancelled(sessionId)) {
            const { hasVisible, stateValues } = await saveBackgroundCompletionRounds(rounds, sessionId, 0, undefined, latestMessages);
            if (hasVisible) scheduleFollowUp(sessionId, 0, stateValues);
        }
        clearBusyHoldPending(sessionId);
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId } }));
    } catch (error: any) {
        const current = loadBusyHoldPending(sessionId);
        if (current?.queued) saveBusyHoldPending({ ...current, dueAt: Date.now() + 60_000, attempts: (current.attempts || 0) + 1 });
        console.error("[BusyHold] Background reply failed:", error);
        pushChatMessage({ sessionId, role: "system", content: `⚠️ 延迟回复失败: ${error?.message || String(error)}` });
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId } }));
    } finally {
        backgroundGeneratingSessions.delete(sessionId);
        busyHoldFiringSet.delete(sessionId);
        cancelledBackgroundSessions.delete(sessionId);
    }
}

/** Cancel any pending follow-up for a session (called when user sends a message). */
export function cancelFollowUp(sessionId: string) {
    clearFollowUpSchedule(sessionId);
    cancelFollowUpBailout(sessionId);
    // 用户发了消息：冷场重连计数清零，按新周期重挂服务端预约
    const idleRule = resetIdleReconnectForSession(sessionId);
    if (idleRule) void armIdleReconnectBailout({ ...idleRule, consecutiveCount: 0 });
    if(backgroundGeneratingSessions.has(sessionId))cancelledBackgroundSessions.add(sessionId);
    // If an API call is already in-flight, mark it for cancellation
    if (firingSet.has(sessionId)) {
        cancelledWhileFiring.add(sessionId);
    }
}

// ── Internals ──────────────────────────────────────────────

function delay(ms: number): Promise<void> {
    // Worker 定时器：iOS 后台会冻结主线程 setTimeout，逐条弹出的间隔若用它，
    // 多气泡回复的保存流程会卡在后台直到回前台
    return new Promise<void>(resolve => { bgSetTimeout(resolve, ms); });
}

async function dispatchBackgroundMessagesOneByOne(sessionId: string, messages: ChatMessage[], immediate = false) {
    for (let index = 0; index < messages.length; index += 1) {
        if (index > 0 && !immediate) await delay(BACKGROUND_MESSAGE_STAGGER_MS);
        window.dispatchEvent(new CustomEvent("followup-message-saved", {
            detail: { sessionId, message: messages[index] },
        }));
    }
}

type BackgroundCompletionRound = {
    walletExpectedIdentity?: string | null;
    faceToFace?: { actions: boolean };
    text: string;
    responseBatchId?: string;
    rawResponseText?: string;
    reasoningText?: string;
    recoveredDraftText?: string;
};

async function generateBackgroundCompletionRounds(
    session: Parameters<typeof generateChatCompletion>[0],
    messages: Parameters<typeof generateChatCompletion>[1],
    options: Parameters<typeof generateChatCompletion>[2],
): Promise<BackgroundCompletionRound[]> {
    const rounds: BackgroundCompletionRound[] = [];
    const walletExpectedIdentity=resolveUserIdentity(session.isGroup?undefined:session.contactId,session.isGroup?"group_chat":"chat")?.id??null;
    // Capture the generation scene before awaiting the model; other APP actions
    // and offline/call output must not inherit the current chat switch on save.
    const faceToFace = !session.isGroup && !session.isSpectator && session.faceToFaceEnabled
        && (!options?.appId || options.appId === "chat") && !options?.callFormatInstruction
        && !options?.appTags?.some(tag => ["offline", "voice", "video"].includes(tag))
        ? { actions: !!session.faceToFaceActions } : undefined;
    // 每轮 LLM 调用的思维链：onReasoning 先于该轮 onTextPart 触发，挂到该轮文本上
    let pendingReasoning: string | undefined;
    let nativeFallbackDraft: string | undefined;
    const result = await generateChatCompletion(session, messages, { ...options, recoverOnlineDraft: true }, {
        onReasoning: (t) => { pendingReasoning = t; },
        onNativeToolAssistantTurn: ({ content, recoveredDraft }) => {
            if (content.trim()) nativeFallbackDraft ??= recoveredDraft;
        },
        onTextPart: (text, _senderInfo, meta) => {
            if (!text.trim()) return;
            const reasoningText = pendingReasoning;
            pendingReasoning = undefined;
            rounds.push({
                faceToFace,
                walletExpectedIdentity,
                text,
                responseBatchId: meta?.responseBatchId,
                rawResponseText: meta?.rawResponseText ?? text,
                reasoningText,
                recoveredDraftText: meta?.recoveredDraft,
            });
        },
    });
    if (rounds.length === 0) {
        const fallback = flattenCompletionResult(result);
        if (fallback.trim()) rounds.push({ faceToFace, walletExpectedIdentity, text: fallback, rawResponseText: fallback, reasoningText: pendingReasoning, recoveredDraftText: nativeFallbackDraft });
    }
    return rounds;
}

async function saveBackgroundCompletionRounds(
    rounds: BackgroundCompletionRound[],
    sessionId: string,
    currentCount: number,
    followUpIndex: number | undefined,
    contextMessages: ChatMessage[],
    options?: { senderCharacterId?: string; senderName?: string; silent?: boolean; lettersRequestId?: string },
): Promise<{ hasVisible: boolean; newCount: number; stateValues: StateValue[] }> {
    let hasVisible = false;
    let newCount = currentCount;
    let stateValues: StateValue[] = [];
    for (const round of rounds) {
        const result = await parseAndSaveResponse(
            round.text,
            sessionId,
            currentCount,
            followUpIndex,
            contextMessages,
            {
                ...options,
                walletExpectedIdentity:round.walletExpectedIdentity,
                faceToFace: round.faceToFace,
                responseBatchId: round.responseBatchId,
                rawResponseText: round.rawResponseText,
                reasoningText: round.reasoningText,
                recoveredDraftText: round.recoveredDraftText,
            },
        );
        if (result.hasVisible) {
            hasVisible = true;
            newCount = result.newCount;
        } else if (!hasVisible) {
            newCount = result.newCount;
        }
        if (result.stateValues.length > 0) {
            stateValues = result.stateValues;
        }
    }
    return { hasVisible, newCount, stateValues };
}

function pollSchedules() {
    try {
        const schedules = loadAllFollowUpSchedules();
        const now = Date.now();
        for (const sched of schedules) {
            if (sched.fireAt > now) {
                const remainSec = Math.round((sched.fireAt - now) / 1000);
                if (remainSec % 10 === 0) console.log(`[FollowUp] Waiting: session=${sched.sessionId}, ${remainSec}s remaining`);
                continue;
            }
            if (now < scheduledOutboxGraceUntil || activeCallSessions.has(sched.sessionId)) continue;
            if (firingSet.has(sched.sessionId)) continue; // already in-flight
            console.log(`[FollowUp] Firing now for session=${sched.sessionId}, count=${sched.count}`);
            fireFollowUp(sched); // intentionally not awaited — fire & forget
        }
        pollTimedWakeSchedules(now);
        pollMenstrualPeriodCare(now);
        pollBusyHoldReplies(now);
        pollIdleReconnect(now);
    } catch (e) {
        console.error("[FollowUp] pollSchedules error:", e);
    }
}

function pollBusyHoldReplies(now: number): void {
    for (const session of getChatDirectory().sessions) {
        if (session.isGroup || activeCallSessions.has(session.id)) continue;
        const pending = loadBusyHoldPending(session.id);
        if (!pending) continue;
        if (!session.busyHoldEnabled) {
            if (!pending.queued) { clearBusyHoldPending(session.id); continue; }
        if (busyHoldFiringSet.has(session.id) || firingSet.has(session.id) || backgroundReplyFiringSet.has(session.id)) continue;
            void requestBusyHoldReply(session.id);
            continue;
        }
        const sleep=session.busyHoldEnabled?getCharacterSleep(session.contactId,new Date(now)):null;
        if(sleep?.briefAwake&&pending.queued&&pending.wakeCheckedId!==sleep.cycleId){
            saveBusyHoldPending({...pending,wakeCheckedId:sleep.cycleId});
            if(Math.random()<.4&&!busyHoldFiringSet.has(session.id)&&!backgroundReplyFiringSet.has(session.id)&&!firingSet.has(session.id)&&getActiveCalendarBusy(session.contactId)?.item.title==="夜间短暂醒来"){void requestBusyHoldReply(session.id);}
            continue;
        }
        if (pending.dueAt > now) continue;
        if (!pending.queued) { clearBusyHoldPending(session.id); continue; }
        if (busyHoldFiringSet.has(session.id) || firingSet.has(session.id) || backgroundReplyFiringSet.has(session.id)) continue;
        const active = getActiveCalendarBusy(session.contactId, new Date(now));
        if (active && active.level > 1) {
            saveBusyHoldPending({ ...pending, dueAt: chooseBusyResumeAt(active), eventId: active.item.id });
            continue;
        }
        void requestBusyHoldReply(session.id);
    }
}

function pollTimedWakeSchedules(now: number) {
    const schedules = loadTimedWakeSchedules();
    for (const sched of schedules) {
        if (sched.fireAt > now) continue;
        if (timedWakeFiringSet.has(sched.id)) continue;
        if (now < scheduledOutboxGraceUntil) continue;
        console.log(`[TimedWake] Firing now for session=${sched.sessionId}`);
        fireTimedWake(sched);
    }
}

function pollMenstrualPeriodCare(now: number) {
    if (now - lastPeriodCarePollAt < PERIOD_CARE_POLL_INTERVAL_MS) return;
    lastPeriodCarePollAt = now;

    const config = loadMenstrualConfig();
    if (!config.periodCareEnabled || config.periodCareCharacterIds.length === 0) return;

    const records = loadMenstrualRecords();
    const event = getMenstrualPeriodCareEvent(records, config);
    if (!event) return;

    const selectedIds = new Set(config.periodCareCharacterIds);
    const sessions = loadChatSessions()
        .filter(session => !session.isGroup && selectedIds.has(session.contactId))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const latestSessionByCharacter = new Map<string, (typeof sessions)[number]>();
    for (const session of sessions) {
        if (!latestSessionByCharacter.has(session.contactId)) {
            latestSessionByCharacter.set(session.contactId, session);
        }
    }

    for (const characterId of selectedIds) {
        if (hasMenstrualPeriodCareTriggered(characterId, event.cycleKey)) continue;
        const session = latestSessionByCharacter.get(characterId);
        if (!session) continue;
        const firingKey = `${characterId}:${event.cycleKey}`;
        if (periodCareFiringSet.has(firingKey)) continue;
        console.log(`[PeriodCare] Firing now for session=${session.id}, cycle=${event.cycleKey}`);
        fireMenstrualPeriodCare({
            sessionId: session.id,
            characterId,
            event,
        });
    }
}

async function fireFollowUp(sched: { sessionId: string; count: number; delaySec?: number }) {
    if (lettersEnabled() || sched.count >= MAX_FOLLOW_UPS) {
        clearFollowUpSchedule(sched.sessionId);
        return;
    }

    const contactSession=loadChatSessions().find(s=>s.id===sched.sessionId);
    if(!contactSession||!acquireContact(contactSession.contactId))return;
    firingSet.add(sched.sessionId);
    clearFollowUpSchedule(sched.sessionId); // clear before firing

    try {
        const sessions = loadChatSessions();
        const session = sessions.find(s => s.id === sched.sessionId);
        if (!session) return;

        const busy=getActiveCalendarBusy(session.contactId);
        if (isWithinPushQuietHours(Date.now()) || (busy && busy.level >= 3) || loadBusyHoldPending(session.id)?.queued) {
            cancelFollowUpBailout(session.id, sched.count + 1);
            return;
        }
        const latestMessages = loadChatMessages(session.id);

        const count = sched.count + 1;

        // Find the last user message timestamp to calculate silence duration
        const lastUserMsg = [...latestMessages].reverse().find(m => m.role === "user");
        const lastUserTime = lastUserMsg ? new Date(lastUserMsg.createdAt).getTime() : Date.now();

        // Build message list with follow-up round markers so AI knows its history
        const annotatedMessages: ChatMessage[] = [];
        let currentRound = 0;
        for (const msg of latestMessages) {
            // When we encounter a new follow-up round, insert a marker
            if (msg.role === "assistant" && msg.followUpIndex && msg.followUpIndex > currentRound) {
                currentRound = msg.followUpIndex;
                const markerTime = new Date(msg.createdAt).getTime();
                const silenceSec = Math.round((markerTime - lastUserTime) / 1000);
                annotatedMessages.push({
                    id: `_marker_${currentRound}_${Date.now()}`,
                    sessionId: session.id,
                    role: "user",
                    content: `[对方没有回复你的消息，距上次回复已过约${silenceSec}秒]`,
                    status: "sent",
                    createdAt: msg.createdAt,
                });
            }
            annotatedMessages.push(msg);
        }

        const nowMs = Date.now();
        const finalSilenceSec = Math.round((nowMs - lastUserTime) / 1000);
        const messagesWithHint: ChatMessage[] = [
            ...annotatedMessages,
            {
                id: `_silence_${nowMs}`,
                sessionId: session.id,
                role: "system",
                content: `[对方没有回复你的消息，距上次回复已过约${finalSilenceSec}秒]`,
                status: "sent",
                createdAt: new Date().toISOString(),
            },
        ];

        // Notify UI that follow-up generation is starting (typing indicator)
        console.log("[FollowUp] Dispatching followup-started for session:", session.id);
        backgroundGeneratingSessions.add(session.id);
        window.dispatchEvent(new CustomEvent("followup-started", { detail: { sessionId: session.id } }));

        // 本地生成期间给本轮兜底预约续命：慢生成不会被服务端误判为"客户端已死"
        const stopBailoutHeartbeat = startBailoutHeartbeat(`followup:${session.id}:${count}`);
        let rounds: BackgroundCompletionRound[];
        try {
            rounds = await generateBackgroundCompletionRounds(
                session,
                messagesWithHint,
                { followUpCount: count, followUpDelay: sched.delaySec ?? 60, appTags: ["chat", "text", "followup"] },
            );
        } finally {
            stopBailoutHeartbeat();
        }

        // User sent a message while we were waiting for the API — discard result
        if (cancelledWhileFiring.has(sched.sessionId) || isBackgroundGenerationCancelled(sched.sessionId)) {
            console.log(`[FollowUp] Cancelled during API call, discarding result for session=${sched.sessionId}`);
            cancelledWhileFiring.delete(sched.sessionId);
            return;
        }

        const { hasVisible, newCount, stateValues } = await saveBackgroundCompletionRounds(rounds, session.id, sched.count, count, latestMessages);
        console.log(`[FollowUp] Result: hasVisible=${hasVisible}, newCount=${newCount}`);

        // 本地已完成这一轮，撤销服务端对应的兜底预约（只撤本轮的精确键，
        // 不用前缀删，避免误删 scheduleFollowUp 马上要挂的下一轮）
        cancelFollowUpBailout(session.id, count);

        if (hasVisible && newCount < MAX_FOLLOW_UPS) {
            scheduleFollowUp(session.id, newCount, stateValues);
        }

        // Notify any mounted UI
        noteContact(session.contactId,"chat","接续当前聊天");
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));

    } catch (error: any) {
        if (!/failed to fetch|load failed|network|fetch failed|断网|网络连接中断/i.test(error?.message ?? "")) {
            cancelFollowUpBailout(sched.sessionId, sched.count + 1);
        }
        console.error(`[FollowUp] Error:`, error);
        pushChatMessage({
            sessionId: sched.sessionId,
            role: "system",
            content: `⚠️ 追发失败: ${error?.message || String(error)}`,
        });
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: sched.sessionId } }));
    } finally {
        backgroundGeneratingSessions.delete(sched.sessionId);
        cancelledBackgroundSessions.delete(sched.sessionId);
        releaseContact(contactSession.contactId);
        firingSet.delete(sched.sessionId);
        cancelledWhileFiring.delete(sched.sessionId);
    }
}

// ── 冷场重连：用户长时间没消息 → 角色主动发一次（连发上限内可重复） ──

const idleReconnectFiringSet = new Set<string>();
let lastIdleReconnectPollAt = 0;
const IDLE_RECONNECT_POLL_INTERVAL_MS = 60_000;

function pollIdleReconnect(now: number) {
    if (now - lastIdleReconnectPollAt < IDLE_RECONNECT_POLL_INTERVAL_MS) return;
    lastIdleReconnectPollAt = now;

    for (const rule of loadIdleReconnectRules()) {
        if (activeCallSessions.has(rule.sessionId))continue;
        if (idleReconnectFiringSet.has(rule.id)) continue;
        if ((loadContactRuntime().checked[rule.characterId]||0)>now || now-latestContactAt(rule.characterId)<5*60000) continue;
        if (firingSet.has(rule.sessionId)) continue;
        // 追问链正在管这个会话时不叠加打扰
        if (loadAllFollowUpSchedules().some(sched => sched.sessionId === rule.sessionId)) continue;

        const lastUserAt = latestUserMessageAt(rule.sessionId);
        if (lastUserAt === undefined) continue;

        const effectiveConsecutive = rule.lastFiredAt && rule.lastFiredAt > lastUserAt ? rule.consecutiveCount : 0;
        if (effectiveConsecutive >= IDLE_RECONNECT_MAX_CONSECUTIVE) continue;

        const nextDueAt=ensureIdleDue(rule,lastUserAt);
        if (now < nextDueAt) continue;
        if (now < scheduledOutboxGraceUntil) continue;
        if (isWithinPushQuietHours(now)) {deferIdleCheck(rule);continue;}
        const active=getActiveCalendarBusy(rule.characterId);
        if(loadBusyHoldPending(rule.sessionId)?.queued || backgroundReplyFiringSet.has(rule.sessionId) || busyHoldFiringSet.has(rule.sessionId))continue;
        if(active&&active.level>=3){deferIdleCheck(rule,active.endsAt);continue;}

        console.log(`[IdleReconnect] Firing for session=${rule.sessionId}, idle=${Math.round((now - lastUserAt) / 60000)}min`);
        void fireIdleReconnect(rule, lastUserAt);
    }
}

async function fireIdleReconnect(rule: IdleReconnectRule, lastUserAt: number) {
    if(!acquireContact(rule.characterId))return;
    idleReconnectFiringSet.add(rule.id);
    try {
        const session = loadChatSessions().find(s => s.id === rule.sessionId);
        if (!session || session.isGroup || session.contactId !== rule.characterId) return;

        // 本地接手当前这次生成，先撤销服务端同规则排队任务；生成成功后才记连发次数。
        void cancelBailoutPrefix(`idle:${rule.id}:`);

        deferIdleCheck(rule);
        const latestMessages = loadChatMessages(session.id);
        const elapsedMinutes = Math.max(1, Math.round((Date.now() - lastUserAt) / 60000));

        backgroundGeneratingSessions.add(session.id);
        window.dispatchEvent(new CustomEvent("followup-started", { detail: { sessionId: session.id } }));

        const rounds = await generateBackgroundCompletionRounds(
            session,
            [...latestMessages,{id:`idle-opportunity-${Date.now()}`,sessionId:session.id,role:"system",status:"sent",createdAt:new Date().toISOString(),content:"这是一次可选的主动联系机会。结合当前生活、关系、上文和间隔时间，自行选择分享新事情、开启话题、接着聊或保持沉默。未回复不等于故意冷落。没有自然内容可以不输出聊天消息；不必生成状态栏。"}],
            {
                appTags: ["chat", "text", "idle_wake"],
                timedWakeElapsedMinutes: elapsedMinutes,
            },
        );

        if (isBackgroundGenerationCancelled(session.id)) {
            const intervalMs = Math.max(1, rule.intervalMinutes) * 60_000;
            const suppressed = suppressIdleReconnectUntil(rule.id, Date.now() + intervalMs);
            if (suppressed) void armIdleReconnectBailout(suppressed);
            window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
            return;
        }

        const { hasVisible, stateValues } = await saveBackgroundCompletionRounds(
            rounds,
            session.id,
            0,
            undefined,
            latestMessages,
        );
        markIdleReconnectFired(rule.id, Date.now());
        if(hasVisible)noteContact(rule.characterId,"chat","随机主动联系");
        if (hasVisible) scheduleFollowUp(session.id, 0, stateValues);
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));

        // 下一发（连发上限内）重新挂到服务端
        const refreshed = loadIdleReconnectRules().find(item => item.id === rule.id);
        if (refreshed) void armIdleReconnectBailout(refreshed);
    } catch (error: unknown) {
        console.error("[IdleReconnect] Error:", error);
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: rule.sessionId } }));
    } finally {
        backgroundGeneratingSessions.delete(rule.sessionId);
        cancelledBackgroundSessions.delete(rule.sessionId);
        releaseContact(rule.characterId);
        idleReconnectFiringSet.delete(rule.id);
    }
}

async function fireTimedWake(sched: TimedWakeSchedule) {
    timedWakeFiringSet.add(sched.id);
    removeTimedWakeSchedule(sched.id);
    // 本地接手触发：撤销服务端兜底预约（生成中被杀由发送保险单接管）
    cancelBailoutKey(`timedwake:${sched.id}`);

    try {
        const sessions = loadChatSessions();
        const session = sessions.find(s => s.id === sched.sessionId);
        if (!session || session.contactId !== sched.characterId) return;

        const latestMessages = loadChatMessages(session.id);
        const elapsedMinutes = resolveTimedWakeElapsedMinutes(sched, latestMessages, Date.now());

        console.log("[TimedWake] Dispatching followup-started for session:", session.id);
        backgroundGeneratingSessions.add(session.id);
        window.dispatchEvent(new CustomEvent("followup-started", { detail: { sessionId: session.id } }));

        // 用户创建的定时只提供沉默时长语境；角色工具约的保留"你当时想着"视角。
        const wakeTag = sched.source === "user" ? "user_timed_wake" : "timed_wake";
        const rounds = await generateBackgroundCompletionRounds(
            session,
            latestMessages,
            {
                appTags: ["chat", "text", wakeTag],
                timedWakeElapsedMinutes: elapsedMinutes,
                timedWakeIntent: sched.intent,
            },
        );

        if (isBackgroundGenerationCancelled(session.id)) {
            window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
            return;
        }

        const { hasVisible, stateValues } = await saveBackgroundCompletionRounds(
            rounds,
            session.id,
            0,
            undefined,
            latestMessages,
        );
        console.log(`[TimedWake] Result: hasVisible=${hasVisible}`);

        if (hasVisible) {
            scheduleFollowUp(session.id, 0, stateValues);
        }

        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
    } catch (error: any) {
        console.error("[TimedWake] Error:", error);
        const failureLabel = sched.source === "user" ? "定时主动消息" : "稍后主动联系";
        pushChatMessage({
            sessionId: sched.sessionId,
            role: "system",
            content: `⚠️ ${failureLabel}失败: ${error?.message || String(error)}`,
        });
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: sched.sessionId } }));
    } finally {
        backgroundGeneratingSessions.delete(sched.sessionId);
        cancelledBackgroundSessions.delete(sched.sessionId);
        timedWakeFiringSet.delete(sched.id);
    }
}

async function fireMenstrualPeriodCare(input: {
    sessionId: string;
    characterId: string;
    event: MenstrualPeriodCareEvent;
}) {
    const firingKey = `${input.characterId}:${input.event.cycleKey}`;
    periodCareFiringSet.add(firingKey);

    try {
        const sessions = loadChatSessions();
        const session = sessions.find(s => s.id === input.sessionId);
        if (!session || session.isGroup || session.contactId !== input.characterId) return;
        if (hasMenstrualPeriodCareTriggered(input.characterId, input.event.cycleKey)) return;

        const latestMessages = loadChatMessages(session.id);

        console.log("[PeriodCare] Dispatching followup-started for session:", session.id);
        backgroundGeneratingSessions.add(session.id);
        window.dispatchEvent(new CustomEvent("followup-started", { detail: { sessionId: session.id } }));

        const rounds = await generateBackgroundCompletionRounds(
            session,
            latestMessages,
            {
                appTags: ["chat", "text", "period_care"],
                periodCareContext: input.event.context,
            },
        );

        if (isBackgroundGenerationCancelled(session.id)) {
            window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
            return;
        }

        const { hasVisible, stateValues } = await saveBackgroundCompletionRounds(
            rounds,
            session.id,
            0,
            undefined,
            latestMessages,
        );
        saveMenstrualPeriodCareTrigger({
            characterId: input.characterId,
            sessionId: session.id,
            cycleKey: input.event.cycleKey,
        });
        cancelBailoutKey(`periodcare:${input.characterId}:${input.event.cycleKey}`);
        console.log(`[PeriodCare] Result: hasVisible=${hasVisible}`);

        if (hasVisible) {
            scheduleFollowUp(session.id, 0, stateValues);
        }

        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
    } catch (error: any) {
        console.error("[PeriodCare] Error:", error);
        pushChatMessage({
            sessionId: input.sessionId,
            role: "system",
            content: `⚠️ 经期关心失败: ${error?.message || String(error)}`,
        });
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: input.sessionId } }));
    } finally {
        backgroundGeneratingSessions.delete(input.sessionId);
        cancelledBackgroundSessions.delete(input.sessionId);
        periodCareFiringSet.delete(firingKey);
    }
}

// ── AI media action handler for follow-up context ──
// （现实桥的后台生成也复用它：收红包/收转账/收代付在后台同样真执行）

export async function handleFollowUpMediaAction(
    actionType: string,
    sessionId: string,
    contextMessages: ChatMessage[],
    walletOptions?:{actorId?:string;expectedIdentity?:string|null;rejectUnbound?:boolean;ownerName?:string},
) {
    const targetMediaType = actionType.includes("payment_request")
        ? "payment_request"
        : actionType.includes("red_packet") ? "red_packet" : "transfer";
    const session=loadChatSessions().find(s=>s.id===sessionId);
    if(session?.isGroup&&walletOptions?.actorId&&session.participantIds?.includes(walletOptions.actorId)){
        const character=loadCharacters().find(c=>c.id===walletOptions.actorId);
        const userName=resolveUserIdentity(undefined,"group_chat")?.name||"用户";
        const target=[...loadChatMessages(sessionId)].reverse().find(m=>m.mediaType===targetMediaType&&m.mediaData?.status==="pending"&&
            (!walletOptions.ownerName||(m.role==="user"?userName:m.senderName)===walletOptions.ownerName));
        if(target&&isChatCustomMoneyData(target.mediaData)){
            if(!character||walletOptions.rejectUnbound||(target.mediaType==="red_packet"&&actionType.startsWith("decline")))return;
            const action=actionType.startsWith("decline")?"refund":"claim";
            const result=await settleCustomMoneyCard(target,{ownerId:character.id},action,character.name);
            if(result.message)pushChatMessage({sessionId,role:"assistant",senderCharacterId:character.id,senderName:character.name,
                content:`${character.name}${action==="claim"?"领取了":"退回了"}${target.role==="user"?userName:target.senderName||"群成员"}的${target.mediaType==="red_packet"?"红包":"转账"}`,mediaType:actionType as ChatMessage["mediaType"]});
            return;
        }
    }
    const target = [...contextMessages].reverse().find(
        m => m.role === "user" && m.mediaType === targetMediaType && m.mediaData?.status === "pending"
    );
    if (!target || isChatWalletRetryBusy()) return;
    const targetMsg = loadChatMessages(sessionId).find(m => m.id === target.id && m.role === "user" && m.mediaType === targetMediaType && m.mediaData?.status === "pending");
    if (!targetMsg) return;

    const charName = resolveFollowUpSenderName(sessionId);
    const userName = "你";
    const responseBatchId = createResponseBatchId();

    let newStatus: "opened" | "received" | "declined" | "paid";
    let sysText: string;
    let rawResponseText: string;
    if (actionType === "accept_red_packet") {
        newStatus = "opened";
        sysText = `${charName}领取了${userName}的红包`;
        rawResponseText = `[${charName}领取了${userName}的红包]`;
    } else if (actionType === "decline_red_packet") {
        newStatus = "declined";
        sysText = `${charName}退回了${userName}的红包`;
        rawResponseText = `[${charName}退回了${userName}的红包]`;
    } else if (actionType === "accept_transfer") {
        newStatus = "received";
        sysText = `${charName}已收款`;
        rawResponseText = `[${charName}领取了${userName}的转账]`;
    } else if (actionType === "accept_payment_request") {
        newStatus = "paid";
        sysText = `${charName}接受了${userName}的代付请求`;
        rawResponseText = `[${charName}接受了${userName}的代付]`;
        const payerId = targetMsg.mediaData?.paymentPayerId || loadChatSessions().find(session => session.id === sessionId)?.contactId;
        const settled = settleShoppingPaymentRequest({
            orderId: targetMsg.mediaData?.shoppingOrderId,
            requestId: targetMsg.mediaData?.paymentRequestId,
            accepted: true,
            payerCharacterId: payerId,
            payerCharacterName: charName,
        });
        if (!settled || settled.paymentStatus !== "paid_by_character") return;
    } else if (actionType === "decline_payment_request") {
        newStatus = "declined";
        sysText = `${charName}拒绝了${userName}的代付请求`;
        rawResponseText = `[${charName}拒绝了${userName}的代付]`;
        settleShoppingPaymentRequest({
            orderId: targetMsg.mediaData?.shoppingOrderId,
            requestId: targetMsg.mediaData?.paymentRequestId,
            accepted: false,
            payerCharacterName: charName,
        });
    } else {
        newStatus = "declined";
        sysText = `${charName}退回了${userName}的转账`;
        rawResponseText = `[${charName}退回了${userName}的转账]`;
    }

    if (isChatCustomMoneyData(targetMsg.mediaData)) {
        if(walletOptions?.rejectUnbound||session?.isGroup)return;
        const ownerId = session?.contactId;
        const identity=ownerId?resolveUserIdentity(ownerId,"chat")?.id??null:null;
        if(walletOptions?.expectedIdentity!==undefined&&walletOptions.expectedIdentity!==identity)return;
        if(targetMsg.mediaData?.walletCustomMoney?.payer!==`user:${identity||"default"}`)return;
        if (!ownerId || !(await settleCustomMoneyCard(targetMsg,{ownerId},newStatus === "declined" ? "refund" : "claim",charName)).message) return;
        pushChatMessage({sessionId,role:"system",content:sysText,responseBatchId,rawResponseText});
        return;
    }
    if ((actionType === "accept_red_packet" || actionType === "accept_transfer") && targetMsg.role === "user") {
        const recipientId = loadChatSessions().find(session => session.id === sessionId)?.contactId;
        if (recipientId) recordWalletCredit({ ownerId: recipientId, amount: Number(targetMsg.mediaData?.amount || 0),
            currency: walletCurrency(targetMsg.mediaData?.currency), title: `收到 ${userName}的${actionType === "accept_red_packet" ? "红包" : "转账"}`,
            category: actionType === "accept_red_packet" ? "红包" : "转账", relatedMessageId: targetMsg.id });
    }
    if (targetMediaType === "payment_request") {
        updateMessageMediaData(targetMsg.id, {
            ...targetMsg.mediaData,
            status: newStatus,
            paymentResolvedAt: new Date().toISOString(),
            paymentPayerName: charName,
        });
    } else {
        updateMessageMediaStatus(targetMsg.id, newStatus as "opened" | "received" | "declined");
    }
    pushChatMessage({
        sessionId,
        role: "system",
        content: sysText,
        responseBatchId,
        rawResponseText,
    });
}

// ── Response parser (uses shared parseAIResponse) ──

function buildGeneratedFollowUpImageMessage(
    part: ParsedMessagePart,
): Pick<ChatMessage, "content" | "mediaType" | "mediaUrl" | "mediaData"> {
    const base = {
        content: part.content,
        mediaType: part.mediaType,
        mediaData: part.mediaData,
    };
    if (part.mediaType !== "image") return base;

    const description = part.mediaData?.label?.trim();
    if (!description) return base;

    return {
        ...base,
        mediaData: createPendingChatGeneratedImageData(part.mediaData, description),
    };
}

function canCarryFollowUpPanel(part: ParsedMessagePart): boolean {
    return !part.faceToFaceAction && part.mediaType !== "poke" && part.mediaType !== "group_admin_notice";
}

// 后台保存 AI 回复的统一实现：分条、状态栏/独白、拍一拍、来电、收红包类动作、
// 生图占位、横幅+系统弹窗、逐条弹出。追问/定时唤醒/经期关心/自定义APP/现实桥/
// 朋友圈动作标签都走这里；聊天室前台有自己的原生实现。
// options.senderCharacterId/senderName：群聊消息的发言角色（单聊不传）。
// options.silent：静默落账（离线推送回端合并用）——立即写入全部消息、立即派发事件，
// 不弹横幅/系统通知（推送在设备上已经弹过一遍了）。
export async function parseAndSaveResponse(
    rawText: string,
    sessionId: string,
    currentCount: number,
    followUpIndex: number | undefined,
    contextMessages: ChatMessage[],
    options?: {
        faceToFace?: { actions: boolean };
        senderCharacterId?: string;
        senderName?: string;
        walletExpectedIdentity?:string|null;
        rejectUnboundWallet?:boolean;
        silent?: boolean;
        fromMoment?: boolean;
        lettersRequestId?: string;
        responseBatchId?: string;
        /** 离线回端时沿用云端生成时间，避免多轮补账被“当前时间”打乱因果顺序。 */
        createdAt?: string;
        rawResponseText?: string;
        reasoningText?: string;
        recoveredDraftText?: string;
        /** 这轮回复实际触发过的快捷动作标记：按 insertAt 在原始位置落一对
         *  tool_call（标记原文，组装器原样进上下文、气泡隐藏）+ tool_notice
         *  （可见灰条），与小手机内直接调用快捷动作的显示一致 */
        shortcutMarker?: { text: string; insertAt: number; name: string };
    },
): Promise<{ hasVisible: boolean; newCount: number; stateValues: StateValue[] }> {
    // Saving, including any money-card effects, is synchronous until the first
    // notification await. Let the exclusive retry finish before that section.
    if (isChatWalletRetryBusy()) await waitForChatWalletRetry();
    const responseBatchId = options?.responseBatchId || createResponseBatchId();
    const rawResponseText = options?.rawResponseText ?? rawText;
    const reasoningText = options?.reasoningText;
    void contextMessages;
    const sessions = loadChatSessions();
    const sess = sessions.find(s => s.id === sessionId);
    const previousState = sess && !sess.isGroup ? getLatestCharacterStateValues(sess.contactId) : [];

    const { parts, stateValues, freshStateValues, statusPanel, innerMonologue, characterRemarkForUser } = parseAIResponse(rawText, previousState, options?.faceToFace);
    if (sess && !sess.isGroup && characterRemarkForUser) {
        const remark = Array.from(characterRemarkForUser.replace(/[\r\n]/g, " ").trim()).slice(0, 20).join("");
        if (remark) {
            const updatedAt = new Date().toISOString();
            const index = sessions.findIndex(item => item.id === sess.id);
            if (index >= 0) {
                sessions[index] = { ...sessions[index], characterRemarkForUser: remark, characterRemarkForUserUpdatedAt: updatedAt };
                saveChatSessions(sessions);
                window.dispatchEvent(new CustomEvent("chat-character-remark-updated", { detail: { sessionId: sess.id, remark, updatedAt } }));
            }
        }
    }

    // 自定义状态栏渲染戳：追发/屏幕速聊/离线回传落库的消息此前从不盖
    // statusRegionMode，custom 模式下 [状态栏] 原文被当 markdown 渲染成一坨
    // "掉格式"（只有正常聊天路径盖了戳）。与 chat-room 一致：按当前会话配置盖。
    const statusRegionMode = statusPanel && isCustomStatusRegionActive(getStatusRegionConfig(sessionId))
        ? ("custom" as const)
        : undefined;

    // Detect call triggers and AI media actions, filter them out (not stored as messages)
    let triggerCall: "phone" | "voice" | "video" | undefined;
    const charName = resolveFollowUpSenderName(sessionId);

    // 快捷动作配对消息：tool_call 存标记原文（组装器不跳过，历史上下文与模型当初
    // 的输出一致），tool_notice 是用户可见的灰条。按 insertAt 用游标扫描把配对
    // 插回标记原来所在的分条位置，不挪到末尾；找不到对应位置时兜底放在最后。
    const shortcutMarker = options?.shortcutMarker;
    const findShortcutMarkerPartIdx = (parts: ParsedMessagePart[]): number => {
        if (!shortcutMarker) return -1;
        let cursor = 0;
        for (let i = 0; i < parts.length; i++) {
            const probe = (parts[i].content || "").trim();
            const at = probe ? rawText.indexOf(probe, cursor) : -1;
            if (at >= 0) {
                if (at >= shortcutMarker.insertAt) return i;
                cursor = at + probe.length;
            }
        }
        return parts.length;
    };

    const filteredParts: ParsedMessagePart[] = [];
    for (const p of parts) {
        if (p.mediaType === "voice_call") { triggerCall = p.mediaData?.label === "native_phone" ? "phone" : "voice"; continue; }
        if (p.mediaType === "video_call") { triggerCall = "video"; continue; }
        if (p.mediaType === "meeting_invite") {
            if (!sess || sess.isGroup || loadChatAppSettings().allowCharacterMeetingInvites !== true) continue;
            filteredParts.push({ ...p, mediaData: { ...p.mediaData, meetingInviteStatus: "pending", meetingInviteCharacterId: sess.contactId, meetingInviteCharacterName: charName } });
            continue;
        }
        // 「丢弃角色输出的无效表情包」开关（主动消息路径）
        if (p.mediaType === "sticker" && sess?.discardInvalidStickers === true) {
            const senderIds = sess.isGroup ? (sess.participantIds ?? []) : [sess.contactId];
            if (!isKnownStickerLabel(p.mediaData?.label || "", senderIds)) continue;
        }
        if (p.mediaType === "accept_red_packet" || p.mediaType === "decline_red_packet"
            || p.mediaType === "accept_transfer" || p.mediaType === "decline_transfer"
            || p.mediaType === "accept_payment_request" || p.mediaType === "decline_payment_request") {
            await handleFollowUpMediaAction(p.mediaType, sessionId, contextMessages,{actorId:options?.senderCharacterId,expectedIdentity:options?.walletExpectedIdentity,
                rejectUnbound:options?.rejectUnboundWallet&&options.walletExpectedIdentity===undefined,ownerName:p.mediaData?.owner});
            continue;
        }
        if (p.mediaType === "poke") {
            const pokeSender = (p.mediaData?.pokeSender === "我" ? charName : p.mediaData?.pokeSender) || charName;
            const pokeTarget = p.mediaData?.pokeTarget || "你";
            filteredParts.push({
                content: `${pokeSender} 拍了拍 ${pokeTarget}`,
                mediaType: "poke",
                mediaData: { pokeSender, pokeTarget },
            });
            continue;
        }
        filteredParts.push(p);
    }

    // Save call trigger as system message (persists even when user is not in chat room)
    if (triggerCall) {
        if (triggerCall !== "phone") {
            const callLabel = triggerCall === "voice" ? "语音通话" : "视频通话";
            pushChatMessage({
                sessionId,
                role: "system",
                content: `[我发起了${callLabel}]`,
                createdAt: options?.createdAt,
                responseBatchId: createResponseBatchId(),
                rawResponseText: `[我发起了${callLabel}]`,
            });
        }
    }

    if (filteredParts.length === 0) {
        if (statusPanel || innerMonologue || reasoningText) {
            pushChatMessage({
                sessionId,
                role: "assistant",
                content: "",
                fromMoment: options?.fromMoment, lettersRequestId: options?.lettersRequestId,
                createdAt: options?.createdAt,
                responseBatchId,
                rawResponseText,
                statusPanel,
                statusRegionMode,
                innerMonologue,
                reasoningText,
                recoveredDraftText: options?.recoveredDraftText,
                stateValues: stateValues.length > 0 ? stateValues : undefined,
                freshStateValues,
                ...(followUpIndex ? { followUpIndex } : {}),
            });
        }
        if (shortcutMarker) {
            const baseMs = options?.createdAt ? Date.parse(options.createdAt) : NaN;
            pushChatMessage({
                sessionId,
                role: "assistant",
                content: shortcutMarker.text,
                createdAt: Number.isFinite(baseMs) ? new Date(baseMs + 1).toISOString() : undefined,
                mediaType: "tool_call",
                responseBatchId,
                senderCharacterId: options?.senderCharacterId,
                senderName: options?.senderName,
            });
            pushChatMessage({
                sessionId,
                role: "system",
                content: `发出快捷动作「${shortcutMarker.name}」`,
                createdAt: Number.isFinite(baseMs) ? new Date(baseMs + 2).toISOString() : undefined,
                mediaType: "tool_notice",
            });
        }
        // Emit call trigger event for chat-room to pick up
        if (triggerCall && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("ai-call-trigger", { detail: { sessionId, type: triggerCall } }));
        }
        return { hasVisible: false, newCount: MAX_FOLLOW_UPS, stateValues };
    }

    const savedMessages: ChatMessage[] = [];
    const imageReplacementTasks: Promise<unknown>[] = [];
    let metaIdx = filteredParts.findIndex(canCarryFollowUpPanel);
    if (metaIdx === -1 && (statusPanel || innerMonologue || reasoningText || stateValues.length > 0)) {
        filteredParts.push({ content: "" });
        metaIdx = filteredParts.length - 1;
    }
    const markerPartIdx = findShortcutMarkerPartIdx(filteredParts);
    // 时间戳按落库顺序递增（配对消息插在中间时也保持因果顺序）
    let timeSeq = 0;
    const nextCreatedAt = (): string | undefined => {
        const sourceCreatedAt = options?.createdAt ? Date.parse(options.createdAt) : NaN;
        const seq = timeSeq++;
        return Number.isFinite(sourceCreatedAt) ? new Date(sourceCreatedAt + seq).toISOString() : undefined;
    };
    const saveShortcutMarkerPair = () => {
        if (!shortcutMarker) return;
        savedMessages.push(pushChatMessage({
            sessionId,
            role: "assistant",
            content: shortcutMarker.text,
            createdAt: nextCreatedAt(),
            mediaType: "tool_call",
            responseBatchId,
            senderCharacterId: options?.senderCharacterId,
            senderName: options?.senderName,
        }));
        savedMessages.push(pushChatMessage({
            sessionId,
            role: "system",
            content: `发出快捷动作「${shortcutMarker.name}」`,
            createdAt: nextCreatedAt(),
            mediaType: "tool_notice",
        }));
    };
    for (let i = 0; i < filteredParts.length; i++) {
        if (i === markerPartIdx) saveShortcutMarkerPair();
        const generatedPart = buildGeneratedFollowUpImageMessage(filteredParts[i]);
        const createdAt = nextCreatedAt();
        const unbound=isChatCustomMoneyData(generatedPart.mediaData)&&options?.rejectUnboundWallet&&options.walletExpectedIdentity===undefined;
        const guardedData=isChatCustomMoneyData(generatedPart.mediaData)&&options?.walletExpectedIdentity!==undefined
            ? {...generatedPart.mediaData,walletExpectedIdentity:options.walletExpectedIdentity} : generatedPart.mediaData;
        const saved = await pushChatMessageWithCustomWallet({
            sessionId,
            role: "assistant",
            content: unbound ? "款项未发送：此云端回复未绑定聊天身份。" : generatedPart.content,
            fromMoment: options?.fromMoment, lettersRequestId: options?.lettersRequestId,
            faceToFaceMode: options?.faceToFace ? true : undefined,
            faceToFaceKind: options?.faceToFace ? (filteredParts[i].faceToFaceAction ? "action" : "speech") : undefined,
            createdAt,
            mediaType: unbound ? undefined : generatedPart.mediaType,
            mediaUrl: generatedPart.mediaUrl,
            mediaData: unbound ? undefined : guardedData,
            responseBatchId,
            rawResponseText,
            statusPanel: i === metaIdx && statusPanel ? statusPanel : undefined,
            statusRegionMode: i === metaIdx && statusPanel ? statusRegionMode : undefined,
            innerMonologue: i === metaIdx && innerMonologue ? innerMonologue : undefined,
            reasoningText: i === metaIdx ? reasoningText : undefined,
            recoveredDraftText: i === Math.max(0, metaIdx) ? options?.recoveredDraftText : undefined,
            stateValues: i === metaIdx && stateValues.length > 0 ? stateValues : undefined,
            freshStateValues: i === metaIdx ? freshStateValues : undefined,
            senderCharacterId: options?.senderCharacterId,
            senderName: options?.senderName,
            ...(followUpIndex ? { followUpIndex } : {}),
        });
        if (isPendingChatGeneratedImageMessage(saved)) {
            imageReplacementTasks.push(
                generateAndApplyChatGeneratedImage(saved, sess?.contactId)
                    .catch(error => {
                        console.warn("[FollowUp] Image generation failed:", error);
                        return null;
                    }),
            );
        }
        savedMessages.push(saved);
    }
    if (markerPartIdx >= filteredParts.length) saveShortcutMarkerPair();

    await dispatchBackgroundMessagesOneByOne(sessionId, savedMessages, options?.silent === true);
    if (imageReplacementTasks.length > 0) {
        await Promise.allSettled(imageReplacementTasks);
    }

    // 与聊天室前台切后台时同节奏的双通道提醒：横幅 + 系统弹窗成对、
    // 按 800ms 逐条发（与气泡逐条弹出同拍；Worker 定时器保证后台锁屏也按节奏到达）
    // 静默模式（回端合并）不再重复提醒——系统推送已经弹过了
    if (filteredParts.length > 0 && options?.silent !== true) {
        const isGroup = sess?.isGroup === true;
        const avatar = isGroup
            ? (options?.senderCharacterId
                ? loadCharacters().find(c => c.id === options.senderCharacterId)?.avatar || null
                : null)
            : (sess ? loadCharacters().find(c => c.id === sess.contactId)?.avatar || null : null);
        const bodyPrefix = isGroup && options?.senderName ? `${options.senderName}: ` : "";
        const partBody = (part: ParsedMessagePart) => bodyPrefix + ((part.content || "").trim()
            || (part.mediaType === "image" && part.mediaData?.label ? `发了一张照片: ${part.mediaData.label}` : "发来一条消息"));
        const { sendBrowserNotification } = await import("./browser-notification");
        filteredParts.forEach((part, index) => {
            bgSetTimeout(() => {
                dispatchChatMessageNotice({
                    sessionId,
                    senderName: charName,
                    body: partBody(part).slice(0, 80),
                    avatar,
                    ...(isGroup ? { isGroup: true } : {}),
                });
                sendBrowserNotification(charName, { body: "有新的消息", icon: avatar || undefined });
            }, index * BACKGROUND_MESSAGE_STAGGER_MS);
        });
    }

    // Emit call trigger event for chat-room to pick up
    if (triggerCall && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("ai-call-trigger", { detail: { sessionId, type: triggerCall } }));
    }

    return { hasVisible: true, newCount: currentCount + 1, stateValues };
}
