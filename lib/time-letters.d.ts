import type { ChatMessage } from "./chat-storage";

type Room = {sessionId: string; isGroup: boolean; offline: boolean};
export interface LettersEngine {
    openRoom(room: Room): void;
    changeMode(room: Room): void;
    beforePersist(payload: {message: ChatMessage}): {message: ChatMessage; lettersSuperseded?: true};
    canGenerateReply(payload: {sessionId: string; requestId: string}): boolean;
    replyPromptPlan(payload: {sessionId: string; requestId: string}): {type: string; scheduledAt: number} | null;
    beforeRequest<T extends {purpose: string; sessionId?: string; messages: unknown[]; lettersRequestId?: string}>(payload: T): T;
    validateGeneratedReply(payload: {sessionId: string; requestId: string; text: string}):
        {allowed: true; text: string} | {allowed: false; stale: true};
    replyFailed(payload: {sessionId: string; requestId: string; errorMessageId: string}): void;
    replyBlocked(payload: {sessionId: string; requestId: string}): void;
    persisted(payload: {message: ChatMessage}): void;
    deleted(payload: Pick<ChatMessage, "sessionId" | "id"> & Partial<Pick<ChatMessage, "role" | "responseBatchId" | "lettersRequestId" | "createdAt">> & { suppressReplay?: boolean }): void;
    updated(payload: {id: string; patch: unknown}): void;
    stream(payload: {sessionId?: string; purpose: string; requestId?: string}): void;
    mount(el: HTMLElement): () => void;
}
export function createLettersEngine(deps: import("./time-letters-service").LettersDependencies): LettersEngine;
