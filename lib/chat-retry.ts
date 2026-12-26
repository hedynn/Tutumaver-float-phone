import type { ChatMessage } from "./chat-storage";

// Only the local "重回本段" command supplies this. Timers, push recovery and
// Time Letters keep their own delivery and acknowledgement paths.
export type ChatRetry = {
    snapshot: ChatMessage[];
    history: ChatMessage[];
    first: ChatMessage;
    last: ChatMessage;
    historical: boolean;
    committed?: boolean;
    excludedIds: string[];
    effects: Array<() => void>;
};

function isTrailingToolRow(row: ChatMessage, anchor: ChatMessage): boolean {
    if (row.sessionId !== anchor.sessionId || row.role === "user") return false;
    if (row.responseRoundId && row.responseRoundId !== anchor.responseRoundId) return false;
    if (row.responseBatchId && row.responseBatchId !== anchor.responseBatchId
        && !(anchor.responseRoundId && row.responseRoundId === anchor.responseRoundId)) return false;
    return row.role === "tool" || row.mediaType === "tool_result" || row.mediaType === "tool_notice"
        || row.mediaType === "tool_call" || (!!row.nativeToolCalls?.length && !row.content.trim());
}

export function isHistoricalChatRetry(rows: readonly ChatMessage[], end: number): boolean {
    const anchor = rows[end];
    return !anchor || rows.slice(end + 1).some(row => !isTrailingToolRow(row, anchor));
}

/** Older tool callbacks didn't stamp every result/notice with the reply's batch ID. */
export function trailingRetryToolMessages(rows: readonly ChatMessage[], end: number, selected: readonly ChatMessage[]): ChatMessage[] {
    const anchor = rows[end];
    const batches = new Set(selected.map(row => row.responseBatchId).filter(Boolean));
    const executions = new Set(selected.map(row => row.toolExecutionId).filter(Boolean));
    const calls = new Set(selected.flatMap(row => row.nativeToolCalls?.map(call => call.id) ?? []));
    let hasCall = selected.some(row => row.mediaType === "tool_call" || row.nativeToolCalls?.length);
    const related: ChatMessage[] = [];
    for (let i = end + 1; i < rows.length && isTrailingToolRow(rows[i], anchor); i++) {
        const row = rows[i];
        if (row.mediaType === "tool_call" || row.nativeToolCalls?.length) {
            hasCall = true;
            row.nativeToolCalls?.forEach(call => calls.add(call.id));
        }
        const linked = batches.has(row.responseBatchId) || (!!anchor.responseRoundId && row.responseRoundId === anchor.responseRoundId)
            || executions.has(row.toolExecutionId);
        const followsCall = row.nativeToolResult ? calls.has(row.nativeToolResult.toolCallId) : hasCall;
        if (linked || followsCall) {
            related.push(row);
            if (row.toolExecutionId) executions.add(row.toolExecutionId);
        }
    }
    return related;
}

export function planChatRetry(messages: ChatMessage[], id: string, group: boolean): ChatRetry | undefined {
    const target = messages.find(row => row.id === id);
    if (target?.role !== "assistant") return;
    const round = group && target.responseRoundId;
    const sameTurn = (row: ChatMessage) => row.sessionId === target.sessionId && row.role === "assistant"
        && (round ? row.responseRoundId === round : target.responseBatchId
            ? row.responseBatchId === target.responseBatchId : row.id === id);
    const start = messages.findIndex(sameTurn);
    let end = messages.length - 1;
    while (end > start && !sameTurn(messages[end])) end--;
    // Freeze before any await. A newer message or edit must win over a slow reroll.
    const snapshot = structuredClone(messages);
    return {
        snapshot, history: snapshot.slice(0, start), first: snapshot[start], last: snapshot[end],
        historical: isHistoricalChatRetry(snapshot, end),
        excludedIds: snapshot.slice(start).map(row => row.id), effects: [],
    };
}

// Actions from the replacement are never applied while it can still be rejected.
// Rewriting an older exchange must not initiate actions in the current conversation.
export function afterChatCommit(retry: ChatRetry | undefined, action: () => void): void {
    if (!retry) action();
    else if (!retry.historical) retry.effects.push(action);
}
