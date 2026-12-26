import {chatWalletPartyFromKey, normalizeWalletCustomMoney, sameChatCustomMoney} from "./wallet-custom-currency";
import {commitChatWalletRetry, commitCustomChatWallet, ensureChatWalletReady, reportStorageFailure, WalletRetryRecoveryRequiredError} from "./kv-db";
import type { WalletRetryEdit, WalletRetryJournal } from "./kv-db";
import { ChatWalletRetryBlockedError, withExclusiveChatWalletRetry } from "./chat-wallet-retry-lock";
export { isChatWalletRetryBusy, isChatWalletRecoveryRequired, waitForChatWalletRetry } from "./chat-wallet-retry-lock";
// lib/chat-db.ts
// IndexedDB persistence layer for chat data using Dexie.js.
// Provides async persistence behind the synchronous in-memory cache in chat-storage.ts.

import Dexie from "dexie";
import { migrateLegacyTables } from "./legacy-table-migration";
import type { ChatMessage, ChatSession, ChatContact } from "./chat-storage";

// ── Database Schema ──────────────────────────────

class ChatDatabase extends Dexie {
    messages!: Dexie.Table<ChatMessage, string>;
    sessions!: Dexie.Table<ChatSession, string>;
    contacts!: Dexie.Table<ChatContact, string>;
    walletRetryJournal!: Dexie.Table<WalletRetryJournal, string>;

    constructor() {
        super("AiPhoneChatDB");
        this.version(1).stores({
            messages: "id, sessionId, createdAt",
            sessions: "id, contactId",
            contacts: "id, characterId",
        });
        this.version(2).stores({ walletRetryJournal: "id" });
    }
}

export const chatDb = new ChatDatabase();

// ── Initialization + Migration from localStorage ──

const LS_MESSAGES_KEY = "ai_phone_chat_messages_v1";
const LS_SESSIONS_KEY = "ai_phone_chat_sessions_v1";
const LS_CONTACTS_KEY = "ai_phone_chat_contacts_v1";
const LS_MIGRATED_FLAG = "ai_phone_idb_migrated_v1";

let pendingMigration: Promise<void> | undefined;

// The desktop can still load chat history in the background. Only unfinished
// legacy migration needs to finish before the user can create new sessions.
export function prepareChatMigration(): Promise<void> {
    return pendingMigration ??= migrateLegacyTables(chatDb, LS_MIGRATED_FLAG, [
        { key: LS_MESSAGES_KEY, table: chatDb.messages },
        { key: LS_SESSIONS_KEY, table: chatDb.sessions },
        { key: LS_CONTACTS_KEY, table: chatDb.contacts },
    ]).finally(() => { pendingMigration = undefined; });
}

/**
 * Initialize IndexedDB and migrate data from localStorage if needed.
 * Returns the loaded data for the in-memory caches.
 */
export async function initChatDb(): Promise<{
    messages: ChatMessage[];
    sessions: ChatSession[];
    contacts: ChatContact[];
}> {
    if (typeof window === "undefined") {
        return { messages: [], sessions: [], contacts: [] };
    }

    await ensureChatWalletReady();
    await prepareChatMigration();
    const loaded = await loadFromIndexedDbWithRetries();
    if (!loaded) {
        throw new Error("[ChatDB] Failed to load after 3 attempts");
    }
    return loaded;
}

/** 从 IndexedDB 读取全部数据，失败重试最多 3 次；全部失败返回 null（由调用方决定是否抛错）。 */
async function loadFromIndexedDbWithRetries(): Promise<{
    messages: ChatMessage[];
    sessions: ChatSession[];
    contacts: ChatContact[];
} | null> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const [messages, sessions, contacts] = await Promise.all([
                chatDb.messages.toArray(),
                chatDb.sessions.toArray(),
                chatDb.contacts.toArray(),
            ]);
            console.log(`[ChatDB] Loaded from IndexedDB: ${messages.length} messages, ${sessions.length} sessions, ${contacts.length} contacts`);
            return { messages, sessions, contacts };
        } catch (err) {
            lastErr = err;
            console.warn(`[ChatDB] Load attempt ${attempt + 1}/3 failed:`, err);
            if (attempt < 2) {
                await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
                try { if (!chatDb.isOpen()) await chatDb.open(); } catch {}
            }
        }
    }
    console.error("[ChatDB] All load attempts failed:", lastErr);
    return null;
}

// ── Async persistence helpers (fire-and-forget) ──

export function dbPutMessage(msg: ChatMessage, onCommitted?:()=>void): void {
    pendingMessages.set(msg.id,msg);
    chatDb.messages.put(msg).then(()=>{if(pendingMessages.get(msg.id)===msg)pendingMessages.delete(msg.id);onCommitted?.();}).catch(err => { console.warn("[ChatDB] put message failed:",err);reportStorageFailure(err); });
}

export function dbPutMessages(msgs: ChatMessage[]): void {
    chatDb.messages.bulkPut(msgs).catch(err => { console.warn("[ChatDB] bulkPut messages failed:",err);reportStorageFailure(err); });
}

// Messages are plain records, arrays and primitives. Compare in place to avoid
// allocating duplicate JSON strings for historical photos/audio and long replies.
export function sameChatValue(left: unknown, right: unknown): boolean {
    if (Object.is(left, right)) return true;
    if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
    const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
    const keys = Object.keys(a);
    return Array.isArray(a) === Array.isArray(b) && keys.length === Object.keys(b).length
        && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameChatValue(a[key], b[key]));
}

export class StaleChatRetryError extends Error {
    constructor() { super("聊天已变化或重回已停止，请重新选择要重回的消息。"); }
}

/** The journal protects a newly sent custom card and its private/group settlement. Only the frozen participants' own ledgers are permitted. */
export async function dbCommitCustomWalletCard(expected:ChatMessage|null,updated:ChatMessage,edits:readonly WalletRetryEdit[],assertCurrent:()=>void,publish:()=>void):Promise<void>{
    const money=normalizeWalletCustomMoney(updated.mediaData?.walletCustomMoney);
    const debitId=updated.mediaData?.walletTransactionId;
    if(!money || typeof debitId!=="string" || !debitId.startsWith("custom_chat_") || (updated.mediaType!=="red_packet"&&updated.mediaType!=="transfer"))
        throw new ChatWalletRetryBlockedError("自定义金钱卡片凭据无效。");
    if(expected){
        const {mediaData:_old,...oldMessage}=expected;
        const {mediaData:_next,...nextMessage}=updated;
        const original=normalizeWalletCustomMoney(expected.mediaData?.walletCustomMoney);
        if(!original || !sameChatCustomMoney(original,money) || expected.mediaData?.walletTransactionId!==debitId || !sameChatValue(oldMessage,nextMessage))throw new StaleChatRetryError();
    }
    const keyFor=(party:string)=>{
        const account=chatWalletPartyFromKey(party);
        if(!account)throw new ChatWalletRetryBlockedError("自定义货币账本归属无效。");
        return account.ownerId?"ai_phone_character_wallet_v1_"+account.ownerId:account.userIdentityId?"ai_phone_user_wallet_v1_"+encodeURIComponent(account.userIdentityId):"ai_phone_wallet_state_v1";
    };
    const payer=keyFor(money.payer);
    const parties=[money.payer,...(money.recipient?[money.recipient]:money.groupRecipients||[])];
    const keys=new Set(parties.map(keyFor));
    if(edits.some(e=>!keys.has(e.key))||(!expected&&(edits.length!==1||edits[0]?.key!==payer)))throw new ChatWalletRetryBlockedError("自定义货币账本归属不匹配。");
    try{
        await commitCustomChatWallet(edits,async journal=>{
            await chatDb.transaction("rw",[chatDb.messages,chatDb.sessions,chatDb.walletRetryJournal],async()=>{
                const session=await chatDb.sessions.get(updated.sessionId);
                if(!session || Boolean(session.isGroup)!==Boolean(money.groupId) || (money.groupId && money.groupId!==session.id))throw new StaleChatRetryError();
                // On insertion every frozen party must belong to this session. Existing
                // group packets survive unrelated member departures; current acting party
                // is checked by the caller, and other edited recipients must still belong.
                const relevant=expected && session.isGroup
                    ? parties.filter(p=>p!==money.payer&&edits.some(e=>e.key===keyFor(p))) : parties;
                const roleIds=relevant.flatMap(p=>p.startsWith("role:")?[p.slice(5)]:[]);
                if(roleIds.some(id=>session.isGroup?!session.participantIds?.includes(id):id!==session.contactId))throw new StaleChatRetryError();
                const persisted=await chatDb.messages.get(updated.id);
                if(expected?!sameChatValue(persisted,expected):!!persisted)throw new StaleChatRetryError();
                assertCurrent();
                if(expected)await chatDb.messages.put(updated);else await chatDb.messages.add(updated);
                await chatDb.walletRetryJournal.add(journal);
                assertCurrent();
            });
        },publish);
    }catch(error){
        if(!(error instanceof StaleChatRetryError || error instanceof ChatWalletRetryBlockedError || error instanceof WalletRetryRecoveryRequiredError))reportStorageFailure(error);
        throw error;
    }
}

/** A reply and its list preview move together, or both stay unchanged. */
export async function dbCommitReplyEdit(
    sessionId: string,
    deletedIds: string[],
    messages: ChatMessage[],
    preview: Pick<ChatSession, "lastMessageId" | "lastMessagePreview" | "updatedAt"> & Partial<Pick<ChatSession, "unreadCount">>,
    retry?: { snapshot: readonly ChatMessage[]; assertCurrent: () => void; walletCards?: boolean; publish?: () => void; assertWalletCurrent?: () => Promise<void>; release?: () => void },
    walletEdits?: readonly WalletRetryEdit[],
): Promise<void> {
    const commit = async (journal?: WalletRetryJournal) => {
        await chatDb.transaction("rw", [chatDb.messages, chatDb.sessions, ...(journal ? [chatDb.walletRetryJournal] : [])], async () => {
            const expected = retry && new Map(retry.snapshot.map(row => [row.id, row]));
            if (retry && expected) {
                const persisted = await chatDb.messages.where("sessionId").equals(sessionId).toArray();
                if (persisted.length !== expected.size || persisted.some(row => !sameChatValue(row, expected.get(row.id)))) {
                    throw new StaleChatRetryError();
                }
                retry.assertCurrent();
            }
            if (deletedIds.length) await chatDb.messages.bulkDelete(deletedIds);
            if (expected) {
                const existing = messages.filter(row => expected.has(row.id));
                const added = messages.filter(row => !expected.has(row.id));
                if (existing.length) await chatDb.messages.bulkPut(existing);
                await chatDb.messages.bulkAdd(added);
            } else {
                await chatDb.messages.bulkPut(messages);
            }
            if (!await chatDb.sessions.update(sessionId, preview)) throw new Error("会话已不存在");
            if (journal) await chatDb.walletRetryJournal.add(journal);
            retry?.assertCurrent();
        });
    };
    try {
        if (walletEdits?.length) {
            if (!retry) throw new Error("只有重回可以执行聊天钱包同步。");
            await commitChatWalletRetry(walletEdits, commit, retry.publish, retry.assertWalletCurrent, retry.release);
        } else {
            const commitAndPublish = async () => { await retry?.assertWalletCurrent?.(); await commit(); retry?.publish?.(); };
            if (retry?.walletCards) await withExclusiveChatWalletRetry(commitAndPublish, retry.release);
            else await commitAndPublish();
        }
    } catch (error) {
        if (!(error instanceof StaleChatRetryError || error instanceof ChatWalletRetryBlockedError
            || error instanceof WalletRetryRecoveryRequiredError)) reportStorageFailure(error);
        throw error;
    }
    for (const id of deletedIds) pendingMessages.delete(id);
}

// 可等待、错误上抛、分块提交的批量写入。导入聊天记录这类大批量落库必须
// 感知真实结果（配额满/写入失败要能反馈给用户），且分块避免巨型单事务
// 卡死主线程；每块之间自然让出事件循环，页面保持可响应。
const DB_BULK_PUT_CHUNK = 2000;
export async function dbBulkPutMessages(msgs: ChatMessage[]): Promise<void> {
    if (msgs.length === 0) return;
    for (let start = 0; start < msgs.length; start += DB_BULK_PUT_CHUNK) {
        await chatDb.messages.bulkPut(msgs.slice(start, start + DB_BULK_PUT_CHUNK));
    }
}

export function dbDeleteMessage(id: string): void {
    pendingMessages.delete(id);
    chatDb.messages.delete(id).catch(err => { console.warn("[ChatDB] delete message failed:",err);reportStorageFailure(err); });
}

export function dbDeleteMessagesBySession(sessionId: string): void {
    for(const [id,m] of pendingMessages)if(m.sessionId===sessionId)pendingMessages.delete(id);
    chatDb.messages.where("sessionId").equals(sessionId).delete()
        .catch(err => { console.warn("[ChatDB] delete session messages failed:",err);reportStorageFailure(err); });
}

export function dbDeleteMessagesByIds(ids: string[]): void {
    for(const id of ids)pendingMessages.delete(id);
    chatDb.messages.bulkDelete(ids).catch(err => { console.warn("[ChatDB] bulkDelete messages failed:",err);reportStorageFailure(err); });
}

export function dbPutSession(session: ChatSession): void {
    chatDb.sessions.put(session).catch(err => { console.warn("[ChatDB] put session failed:",err);reportStorageFailure(err); });
}

export function dbPutSessions(sessions: ChatSession[]): void {
    chatDb.sessions.bulkPut(sessions).catch(err => { console.warn("[ChatDB] bulkPut sessions failed:",err);reportStorageFailure(err); });
}

export function dbReplaceSessions(sessions: ChatSession[], preserveSessionIds: readonly string[] = []): void {
    chatDb.transaction("rw", chatDb.sessions, async () => {
        if (preserveSessionIds.length) {
            const preserve = new Set(preserveSessionIds);
            const keys = await chatDb.sessions.toCollection().primaryKeys();
            await chatDb.sessions.bulkDelete(keys.filter(id => !preserve.has(id)));
        } else await chatDb.sessions.clear();
        await chatDb.sessions.bulkPut(sessions);
    }).catch(err => { console.warn("[ChatDB] replace sessions failed:",err);reportStorageFailure(err); });
}

export function dbDeleteSession(id: string): void {
    chatDb.sessions.delete(id).catch(err => { console.warn("[ChatDB] delete session failed:",err);reportStorageFailure(err); });
}

export function dbPutContacts(contacts: ChatContact[]): void {
    chatDb.contacts.bulkPut(contacts).catch(err => { console.warn("[ChatDB] bulkPut contacts failed:",err);reportStorageFailure(err); });
}

export function dbClearContacts(): void {
    chatDb.contacts.clear().catch(err => { console.warn("[ChatDB] clear contacts failed:",err);reportStorageFailure(err); });
}

export function dbReplaceContacts(contacts: ChatContact[]): void {
    chatDb.transaction("rw", chatDb.contacts, async () => {
        await chatDb.contacts.clear();
        await chatDb.contacts.bulkPut(contacts);
    }).catch(err => { console.warn("[ChatDB] replaceContacts failed:",err);reportStorageFailure(err); });
}

const pendingMessages=new Map<string,ChatMessage>();
export async function flushPendingChatMessages(){for(const [id,message] of pendingMessages){await chatDb.messages.put(message);if(pendingMessages.get(id)===message)pendingMessages.delete(id);}}
