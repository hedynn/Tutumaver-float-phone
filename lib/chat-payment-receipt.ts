import type { ChatMessage, ChatSession } from "./chat-storage";
import type { WalletCurrency, WalletTransaction } from "./wallet-types";
import { roundWalletMoney } from "./wallet-storage";

/** Optional, verified fields only. A ledger action can outlive its chat card. */
export type ChatPaymentReceiptProjection = {
    type: "transfer" | "red_packet";
    sender?: string;
    recipient?: string;
    groupName?: string;
    note?: string;
    status?: string;
};

type WalletOwner = { ownerId?: string; userIdentityId?: string };
type RelatedLedger = (owner: WalletOwner) => readonly WalletTransaction[] | undefined;

/** Only the chat payment producers' ledger titles/categories are recognised.
 * Generated history, manual entries and non-chat orders cannot become chat receipts. */
export function chatPaymentReceiptKind(tx: WalletTransaction): ChatPaymentReceiptProjection["type"] | undefined {
    if ((tx.source !== "app" && tx.source !== undefined) || tx.historicalDay || tx.relatedOrderId || tx.credit || tx.receipt) return;
    if (!Number.isFinite(tx.amount) || !tx.amount) return;
    const outgoing = tx.kind === "payment" && tx.amount < 0;
    const incoming = tx.kind === "transfer_in" && tx.amount > 0 && Boolean(tx.relatedMessageId);
    if (tx.category === "转账" && (outgoing && tx.title === "发转账" || incoming && (tx.title === "收款" || /^收到 .+的转账$/.test(tx.title)))) return "transfer";
    if (tx.category === "红包" && (outgoing && tx.title === "发红包" || incoming && (tx.title === "领取红包" || tx.title === "领取群红包" || /^收到 .+的红包$/.test(tx.title)))) return "red_packet";
}

/** Compare the actual original card denomination, not the converted debit/credit. */
function matchesMoney(tx: WalletTransaction, amount: number | undefined, currency: WalletCurrency | undefined): boolean {
    return typeof amount === "number" && Number.isFinite(amount) && amount > 0
        && currency !== undefined && (tx.originalCurrency ?? tx.currency) === currency
        && Math.abs(tx.originalAmount ?? tx.amount) === roundWalletMoney(amount, currency);
}

function capturedName(name: string | undefined): string | undefined {
    const value = name?.trim();
    return value && !["你", "我", "用户", "角色", "群成员", "对方", "char", "user", "{{user}}", "{{char}}"].includes(value) ? value : undefined;
}

export function buildChatPaymentReceipt(
    tx: WalletTransaction, owner: WalletOwner, message: ChatMessage | undefined, session: ChatSession | undefined,
    lookup: RelatedLedger,
): ChatPaymentReceiptProjection | undefined {
    const type = chatPaymentReceiptKind(tx);
    if (!type) return;
    const fallback: ChatPaymentReceiptProjection = { type };
    const d = message?.mediaData;
    if (!message || !session || !d || message.sessionId !== session.id || message.mediaType !== type
        || message.isRetracted || message.origin && message.origin !== "chat" || d.snapshotSource
        || d.takeoutOrderId || ["failed", "sending", "rejected"].includes(message.status)) return fallback;
    const assistant = message.role === "assistant";
    const user = message.role === "user";
    if (!assistant && !user) return fallback;
    const senderId = assistant ? message.senderCharacterId || (!session.isGroup ? session.contactId : undefined) : undefined;
    const partySnapshot = d.paymentParties;
    const snapshotSenderId = assistant ? senderId : d.userIdentityId && `user:${d.userIdentityId}`;
    const snapshot = partySnapshot?.senderId && partySnapshot.senderId === snapshotSenderId ? partySnapshot : undefined;
    const recipientId = snapshot?.recipientId || d.recipientId || (!session.isGroup && user ? session.contactId : undefined);
    const recipientUser = recipientId?.startsWith("user:") ? recipientId.slice(5) : undefined;
    // Private cards before the identity snapshot cannot prove a recipient persona.
    const cardCurrency = d.currency;
    const outgoing = tx.amount < 0;
    const groupPacket = type === "red_packet" && Boolean(session.isGroup);
    const claim = groupPacket ? d.packetClaims?.find(c => c.transactionId === tx.id) : undefined;
    if (outgoing) {
        if (d.walletTransactionId !== tx.id || tx.relatedMessageId && tx.relatedMessageId !== message.id
            || !matchesMoney(tx, d.amount, cardCurrency)
            || (assistant ? !owner.ownerId || senderId !== owner.ownerId : owner.ownerId || !owner.userIdentityId || d.userIdentityId !== owner.userIdentityId)) return fallback;
    } else if (groupPacket) {
        const id = owner.ownerId || (owner.userIdentityId ? `user:${owner.userIdentityId}` : undefined);
        if (!claim || !id || claim.recipientId !== id || tx.relatedMessageId !== `${message.id}:claim:${id}`
            || !matchesMoney(tx, claim.amount, cardCurrency)) return fallback;
    } else {
        if (tx.relatedMessageId !== message.id || !matchesMoney(tx, d.amount, cardCurrency)) return fallback;
        if (owner.ownerId) {
            // User-to-role receipt is linked by the recipient ledger's exact message ID.
            // This route historically does not write walletDepositTransactionId.
            if (!user || recipientId !== owner.ownerId || d.walletDepositTransactionId && d.walletDepositTransactionId !== tx.id) return fallback;
        } else if (!assistant || d.walletDepositTransactionId !== tx.id
            || !owner.userIdentityId || recipientUser !== owner.userIdentityId) return fallback;
    }

    const projection: ChatPaymentReceiptProjection = { type };
    const sender = capturedName(snapshot?.senderName ?? message.senderName ?? (session.isGroup && user ? d.senderName : undefined));
    const recipient = capturedName(groupPacket ? claim?.name : snapshot?.recipientName ?? (session.isGroup && d.recipientId ? d.recipientName : undefined));
    if (sender) projection.sender = sender;
    if (recipient) projection.recipient = recipient;
    // ChatSession.groupName is editable; only use the event-time group name.
    if (session.isGroup && snapshot?.groupName?.trim()) projection.groupName = snapshot.groupName;
    if (d.label?.trim()) projection.note = d.label;
    const isReceived = d.status === "received" || d.status === "opened";
    if (!outgoing) {
        if (groupPacket || isReceived) {
            projection.status = "已领取";
            if (!projection.recipient && assistant && !groupPacket && type === "red_packet" && d.claimedBy?.length === 1) {
                const claimant = capturedName(d.claimedBy[0]);
                if (claimant && d.claimedAmounts?.[claimant] === d.amount) projection.recipient = claimant;
            }
        }
        return projection;
    }
    // A debit never proves receipt. Read the recipient's independently recorded
    // transaction, and only from a positively identified wallet.
    function hasCredit(ledgerOwner: WalletOwner, reference: string, amount: number | undefined, id?: string) {
        return lookup(ledgerOwner)?.some(row => row.relatedMessageId === reference
            && (!id || row.id === id) && row.amount > 0 && chatPaymentReceiptKind(row) === type && matchesMoney(row, amount, cardCurrency));
    }
    let provenReceived = false;
    if (groupPacket && d.status === "opened" && d.packetClaims?.length === (d.count || 1)) {
        const unique = new Set(d.packetClaims.map(c => c.recipientId));
        provenReceived = unique.size === d.packetClaims.length && d.packetClaims.every(c => {
            const to = c.recipientId.startsWith("user:") ? { userIdentityId: c.recipientId.slice(5) } : { ownerId: c.recipientId };
            return hasCredit(to, `${message.id}:claim:${c.recipientId}`, c.amount, c.transactionId) === true;
        });
    } else if (!groupPacket && isReceived) {
        if (recipientUser && d.walletDepositTransactionId) provenReceived = hasCredit({ userIdentityId: recipientUser }, message.id, d.amount, d.walletDepositTransactionId) === true;
        else if (recipientId && user) provenReceived = hasCredit({ ownerId: recipientId }, message.id, d.amount, d.walletDepositTransactionId) === true;
    }
    if (provenReceived) {
        projection.status = "已领取";
        if (!projection.recipient && assistant && !groupPacket && type === "red_packet" && d.claimedBy?.length === 1) {
            const claimant = capturedName(d.claimedBy[0]);
            if (claimant && d.claimedAmounts?.[claimant] === d.amount) projection.recipient = claimant;
        }
    } else if (d.status === "pending" && !d.walletDepositTransactionId && !d.walletRefundTransactionId
        && !d.packetClaims?.length && !d.claimedBy?.length) {
        const recipientLedger = !groupPacket && (recipientUser ? { userIdentityId: recipientUser }
            : user && recipientId ? { ownerId: recipientId } : undefined);
        // A linked debit proves a group packet was sent, but without reading all
        // potential recipient wallets it cannot establish that none claimed it.
        if (groupPacket) projection.status = "已发出";
        else if (recipientLedger) {
            // Pending can be stale after a crash. Require both readable ledgers,
            // absence of any related credit and absence of a recorded refund.
            const recipientRows = lookup(recipientLedger);
            const senderRows = lookup(owner);
            if (recipientRows && senderRows
                && !recipientRows.some(row => row.relatedMessageId === message.id && row.amount > 0)
                && !senderRows.some(row => row.kind === "refund" && (row.relatedMessageId === message.id || row.relatedMessageId === `${message.id}:refund`))) {
                projection.status = "待领取";
            }
        }
    }
    return projection;
}
