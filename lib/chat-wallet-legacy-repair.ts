// User-confirmed, narrowly identified legacy assistant card debits only.
// This never deletes chat, replays a model, or creates visible adjustment rows.
import Dexie from "dexie";
import { chatDb, flushPendingChatMessages, sameChatValue } from "./chat-db";
import { hydrateChatStorage, hasCachedChatWalletReference, isChatStorageHydrated, reserveLegacyChatWalletRepair } from "./chat-storage";
import { withExclusiveChatWalletRetry } from "./chat-wallet-retry-lock";
import { kvCommitIfUnchanged, readPersistedWalletRecords } from "./kv-db";
import { assertRetryCardsUnsettled, createChatRetryWalletPlan, loadHistoricalWalletRevision, WALLET_CURRENCIES, roundWalletMoney } from "./wallet-storage";
import type { WalletState, WalletTransaction } from "./wallet-types";

export function isLegacyOrphanDebitCandidate(tx: WalletTransaction): boolean {
    const nominal = tx.originalAmount ?? -tx.amount;
    const titleMatches = tx.category === "红包" ? tx.title === "发红包"
        : tx.category === "转账" ? tx.title === "发转账"
        : tx.category === "礼物" && tx.title.startsWith("送礼 · ");
    return typeof tx.id === "string" && !!tx.id && typeof tx.relatedMessageId === "string" && !!tx.relatedMessageId
        && tx.kind === "payment" && tx.source === "app" && tx.accountType === "card" && tx.credit !== true
        && !tx.relatedOrderId && !tx.historicalDay && !tx.receipt && titleMatches
        && typeof tx.amount === "number" && Number.isFinite(tx.amount) && tx.amount < 0
        && Number.isFinite(nominal) && nominal > 0
        && !!tx.currency && WALLET_CURRENCIES.includes(tx.currency) && roundWalletMoney(-tx.amount,tx.currency) === -tx.amount
        && tx.detail === `Chat 发给用户 ${nominal}`;
}

function refs(rows: readonly WalletTransaction[]) {
    return { messageIds:new Set(rows.map(tx=>tx.relatedMessageId!)), debitIds:new Set(rows.map(tx=>tx.id)) };
}
function isCanceledOrClaimed(state: WalletState, tx: WalletTransaction): boolean {
    const ref = tx.relatedMessageId!;
    return (state.blockedMessageIds || []).includes(ref)
        || Object.keys(state.processedReferences || {}).some(key =>
            key === `canceled:message:${ref}` || key === `payment:message:${ref}`
            || key === `credit:message:${ref}` || key === `credit:message:${ref}:refund`
            || key.startsWith(`credit:message:${ref}:claim:`));
}

async function ensureReady(ownerId: string) {
    if (!ownerId) throw new Error("未指定角色钱包。");
    await hydrateChatStorage();
    if (!isChatStorageHydrated()) throw new Error("尚未完整读取聊天，不能核对旧款项。");
    return loadHistoricalWalletRevision(ownerId);
}

/** Compare globally, not just the role's selected conversation. Imported or
 * edited cards may carry the original debit ID under a different message ID. */
async function persistedLinks(rows: readonly WalletTransaction[]) {
    const {messageIds,debitIds} = refs(rows);
    const linkedMessages = new Set<string>(), linkedDebits = new Set<string>();
    await chatDb.messages.each(row => {
        if (messageIds.has(row.id)) linkedMessages.add(row.id);
        const payment = row.mediaData?.walletTransactionId;
        if (payment && debitIds.has(payment)) linkedDebits.add(payment);
    });
    return {linkedMessages, linkedDebits};
}

function sameDebit(left: WalletTransaction, right: WalletTransaction): boolean {
    return sameChatValue(JSON.parse(JSON.stringify(left)),JSON.parse(JSON.stringify(right)));
}

function assertRepairableAccounts(raw: WalletState,state: WalletState) {
    if (raw.balance!==state.balance || raw.defaultCardId!==state.defaultCardId ||
        raw.cards.some(card=>(card.id!==raw.defaultCardId && !card.currency) || state.cards.find(row=>row.id===card.id)?.balance!==card.balance))
        throw new Error("旧账本账户结构无法完整核对，未修改钱包。");
}
function candidateRows(revision: string, state: WalletState): WalletTransaction[] {
    const raw = JSON.parse(revision) as WalletState;
    assertRepairableAccounts(raw,state);
    return raw.transactions.filter(tx=>isLegacyOrphanDebitCandidate(tx) && state.cards.some(card=>card.id===tx.cardId)
        && !isCanceledOrClaimed(state,tx)
        && raw.transactions.filter(other=>other.id===tx.id || other.relatedMessageId===tx.relatedMessageId).length===1)
        .map(tx=>state.transactions.find(row=>row.id===tx.id)!)
        .filter(Boolean);
}
async function assertUniqueDebits(ownerId: string, rows: readonly WalletTransaction[]): Promise<void> {
    const {messageIds} = refs(rows);
    const counts = new Map<string,number>();
    const key = `ai_phone_character_wallet_v1_${ownerId}`;
    for (const record of await readPersistedWalletRecords()) {
        const ledger = JSON.parse(record.value) as WalletState;
        if (!Array.isArray(ledger.transactions)) throw new Error("无法核对完整的钱包流水。");
        if (Object.keys(ledger.processedReferences || {}).some(receipt =>
            [...messageIds].some(id=>receipt===`canceled:message:${id}` || receipt===`payment:message:${id}`))) {
            throw new Error("旧扣款已有交易凭据，未修改钱包。");
        }
        for (const tx of ledger.transactions) {
            if (!messageIds.has(tx.relatedMessageId!) || tx.kind!=="payment" || !(tx.amount<0)) continue;
            if (record.key!==key || !rows.some(row=>row.id===tx.id && row.relatedMessageId===tx.relatedMessageId))
                throw new Error("旧扣款凭据存在冲突，未修改钱包。");
            counts.set(tx.id,(counts.get(tx.id)||0)+1);
        }
    }
    if (rows.some(tx=>counts.get(tx.id)!==1)) throw new Error("原扣款无法完整核对，未修改钱包。");
    await assertRetryCardsUnsettled(rows.map(tx=>({id:tx.relatedMessageId!})));
}

/** Suggestions only. Context-free old rows can be ambiguous; selection is
 * explicitly authorized by the user, never auto-removed. */
export async function inspectLegacyOrphanChatDebits(ownerId: string): Promise<WalletTransaction[]> {
    const {state,revision}=await ensureReady(ownerId);
    const rows=candidateRows(revision,state);
    if (!rows.length) return [];
    const linked=await persistedLinks(rows);
    const eligible:WalletTransaction[]=[];
    for (const tx of rows) {
        const {messageIds,debitIds}=refs([tx]);
        if (linked.linkedMessages.has(tx.relatedMessageId!) || linked.linkedDebits.has(tx.id)
            || hasCachedChatWalletReference(messageIds,debitIds)) continue;
        try { await assertUniqueDebits(ownerId,[tx]); }
        catch { continue; } // Insufficient evidence: do not suggest.
        eligible.push(tx);
    }
    return eligible;
}

export async function repairLegacyOrphanChatDebits(ownerId: string, selectedTransactions: readonly WalletTransaction[]): Promise<WalletState> {
    // IDs are normally immutable, but a restored archive could reuse one.
    // Consent must bind the exact inspected data, not a later different debit.
    const selected=structuredClone(selectedTransactions);
    const transactionIds=selected.map(row=>row.id);
    if (!transactionIds.length || new Set(transactionIds).size!==transactionIds.length) throw new Error("请选择有效且不重复的旧扣款。");
    await ensureReady(ownerId);
    return withExclusiveChatWalletRetry(async()=>{
        const original = loadHistoricalWalletRevision(ownerId);
        const candidates = candidateRows(original.revision,original.state);
        const chosen = transactionIds.map(id=>candidates.find(row=>row.id===id));
        if (chosen.some((row,index)=>!row || !sameDebit(row,selected[index])))
            throw new Error("存在未经本次核对或已经变更的款项，请重新选择。");
        const rows = chosen as WalletTransaction[];
        const {messageIds,debitIds}=refs(rows);
        const release=reserveLegacyChatWalletRepair(messageIds,debitIds);
        try {
            await flushPendingChatMessages();
            await assertUniqueDebits(ownerId,rows);
            const plan=createChatRetryWalletPlan();
            for(const row of rows) plan.refund(ownerId,row.relatedMessageId!,row.id);
            const [edit]=plan.edits();
            if (edit.expected!==original.revision) throw new Error("账本已变更，请重新核对。");
            const staged=JSON.parse(edit.value) as WalletState;
            const raw=JSON.parse(original.revision) as WalletState;
            // Preserve every surviving transaction verbatim, including old
            // receipt/extension fields. Do not re-normalize unrelated rows.
            const originalSurvivors=original.state.transactions.filter(tx=>!debitIds.has(tx.id));
            const afterById=new Map(staged.transactions.map(row=>[row.id,row]));
            if (staged.transactions.length!==originalSurvivors.length ||
                originalSurvivors.some(tx=>{const row=afterById.get(tx.id);return !row||!sameDebit(row,tx);}))
                throw new Error("核对到非选中流水变化，未修改钱包。");
            const sourceCurrencies=new Set(rows.map(tx=>tx.currency!));
            const sourceCards=new Set(rows.map(tx=>tx.cardId));
            const currencyBalances={...raw.currencyBalances};
            for (const currency of sourceCurrencies) {
                if (currency==="CNY") continue;
                if ((raw.currencyBalances?.[currency] ?? 0)!==(original.state.currencyBalances?.[currency] ?? 0))
                    throw new Error("原扣款币种余额无法完整核对，未修改钱包。");
                currencyBalances[currency]=staged.currencyBalances[currency];
            }
            const exactValue=JSON.stringify({
                ...raw,
                balance:sourceCurrencies.has("CNY")?staged.balance:raw.balance,
                currencyBalances,
                cards:raw.cards.map(card=>sourceCards.has(card.id)&&card.id!==raw.defaultCardId
                    ? {...card,balance:staged.cards.find(row=>row.id===card.id)!.balance} : card),
                transactions:raw.transactions.filter(tx=>!debitIds.has(tx.id)),
                processedReferences:staged.processedReferences,
                updatedAt:staged.updatedAt,
            });
            // Hold chat's read transaction until the wallet-only CAS commits.
            // Compatible peers cannot write while exclusive; local reference
            // insertions and stale pending writes are independently blocked.
            let walletCommit: Promise<void> | undefined;
            let readFailed=false;
            try {
                await chatDb.transaction("r",chatDb.messages,async()=>{
                    const persisted=await persistedLinks(rows);
                    if(persisted.linkedMessages.size||persisted.linkedDebits.size||hasCachedChatWalletReference(messageIds,debitIds))
                        throw new Error("聊天卡片已存在，未修改钱包。");
                    walletCommit=Dexie.ignoreTransaction(async()=>{
                        await assertUniqueDebits(ownerId,rows);
                        await kvCommitIfUnchanged(edit.key,edit.expected,exactValue,
                            "钱包已变化，未修改旧扣款。",()=>!readFailed&&!hasCachedChatWalletReference(messageIds,debitIds));
                    });
                    await Dexie.waitFor(walletCommit);
                });
            } catch(error) {
                readFailed=true;
                if (!walletCommit) throw error;
                // Never exit the exclusive gate while its KV operation is
                // still running. If its durable commit already succeeded,
                // a subsequent read-only transaction failure cannot undo it.
                await walletCommit;
                console.warn("[Wallet] legacy repair confirmed; read transaction close failed",error);
            }
            try { plan.notify(); } catch (error) { console.warn("[Wallet] legacy repair notification failed",error); }
            return JSON.parse(exactValue) as WalletState;
        } finally { release(); }
    });
}
