// Normal app instances hold a shared lease; financial retries need exclusive
// access so another tab cannot act on a stale pending card during settlement.
const LOCK_NAME = "ai-phone-chat-wallet-retry";
type Lease = { release: () => void; done: Promise<void> };
let lease: Promise<Lease> | undefined;
let initialLeaseUnavailable = false;
let busy = false;
let recoveryRequired = false;
let settleCurrent: Promise<void> | undefined;
let archiveOperations = 0;

function lockManager(): LockManager | undefined {
    return typeof navigator === "undefined" ? undefined : navigator.locks;
}

async function ensureChatWalletLease(): Promise<boolean> {
    if (lease) { await lease; return true; }
    const locks = lockManager();
    if (!locks) return false;
    lease = new Promise<Lease>((resolve, reject) => {
        let release!: () => void;
        const untilReleased = new Promise<void>(done => { release = done; });
        const done = (async () => await locks.request(LOCK_NAME, {mode:"shared"}, () => {
            queueMicrotask(() => resolve({release, done}));
            return untilReleased;
        }))();
        void done.catch(reject);
    });
    try { await lease; } catch (error) { lease = undefined; throw error; }
    return true;
}

/** Restricted/unsupported Web Locks must not break ordinary startup. This
 * fallback is sticky for this realm; a reload is required before retry. */
export async function tryInitialChatWalletLease(): Promise<boolean> {
    if (initialLeaseUnavailable) return false;
    try {
        if (await ensureChatWalletLease()) return true;
    } catch { /* No acquired lease: disable financial retry in this realm. */ }
    initialLeaseUnavailable = true;
    return false;
}

export function isChatWalletRetryBusy(): boolean {
    return busy || recoveryRequired;
}

export function isChatWalletRecoveryRequired(): boolean { return recoveryRequired; }

export class ChatWalletRetryBlockedError extends Error {}

export class WalletRetryRecoveryRequiredError extends Error {
    constructor() { super("重回已保存，但需要重新核对钱包状态。请重新打开应用。"); }
}

export async function waitForChatWalletRetry(): Promise<void> {
    while (settleCurrent) await settleCurrent;
    if (recoveryRequired) throw new WalletRetryRecoveryRequiredError();
}

export function requireChatWalletRecovery(): void {
    recoveryRequired = true;
}

/** A backup or restore cannot observe half of a chat/wallet commit. */
export async function withChatWalletStorageMaintenance<T>(action: () => Promise<T>): Promise<T> {
    if (recoveryRequired) throw new WalletRetryRecoveryRequiredError();
    if (busy) throw new ChatWalletRetryBlockedError("聊天钱包正在保存，请稍后重试存档操作。");
    archiveOperations++;
    try { return await action(); }
    finally { archiveOperations--; }
}

/** No lock API is not a blocker for normal chat or ordinary wallet use. */
export async function withExclusiveChatWalletRetry<T>(action: () => Promise<T>, beforeRelease?: () => void): Promise<T> {
    if (isChatWalletRetryBusy()) throw new ChatWalletRetryBlockedError("钱包正在保存，请稍后重试。");
    let locks: LockManager | undefined;
    try { locks = lockManager(); } catch { /* Treat access denied as unsupported. */ }
    if (!locks || !lease || initialLeaseUnavailable) throw new ChatWalletRetryBlockedError("当前浏览器无法安全执行含钱包变动的重回。");
    if (archiveOperations) throw new ChatWalletRetryBlockedError("存档正在处理，请稍后重回。");
    busy = true;
    let settle!: () => void;
    settleCurrent = new Promise<void>(done => { settle = done; });
    const otherPage = "请先关闭其他 Tutuma 页面，再重回这条回复。";
    try {
        // Serialize the entire upgrade, including the return to a shared lease.
        // Concurrent tabs must never both drop their lease and leave the loser
        // with a pre-settlement copy of the winning tab's wallet.
        return await locks.request(LOCK_NAME + "-upgrade", {mode:"exclusive", ifAvailable:true}, async gate => {
            if (!gate || !lease) throw new ChatWalletRetryBlockedError(otherPage);
            let completed = false;
            try {
                const active = await lease;
                lease = undefined;
                active.release();
                await active.done;
                const result = await locks.request(LOCK_NAME, {mode:"exclusive", ifAvailable:true}, lock => {
                    if (!lock) throw new ChatWalletRetryBlockedError(otherPage);
                    return action();
                });
                completed = true;
                return result;
            } finally {
                try {
                    if (!recoveryRequired && !await ensureChatWalletLease()) throw new Error("Wallet lease unavailable");
                } catch {
                    requireChatWalletRecovery();
                    if (completed) throw new WalletRetryRecoveryRequiredError();
                }
            }
        });
    } finally {
        try { beforeRelease?.(); }
        finally {
            busy = false;
            settleCurrent = undefined;
            settle();
        }
    }
}
