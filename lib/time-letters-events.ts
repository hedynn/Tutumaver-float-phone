// Chat's hot paths use only this synchronous bridge. The scheduler loads on demand.
import { kvGet, kvSet } from "./kv-db";
import type { LettersEngine } from "./time-letters";

export class TimeLettersReplyRejectedError extends Error {
    constructor() {
        super("本轮时间来信已结束，未写入聊天");
        this.name = "TimeLettersReplyRejectedError";
    }
}

export const LETTERS_TOAST_EVENT = "time-letters-toast";
let engine: LettersEngine | undefined;
type Room = {sessionId: string; isGroup: boolean; offline: boolean};
const rooms = new Map<string, Room>();
export const LETTERS_OFFLINE_INTERACTION_PREFIX = "chat-offline-interaction:";
type OfflineInteraction = { startedAt: number; endedAt?: number; storyEndAt?: number };

export function getLettersOfflineInteraction(sessionId: string): OfflineInteraction | null {
    try {
        const record = JSON.parse(kvGet(LETTERS_OFFLINE_INTERACTION_PREFIX + sessionId) || "null");
        return Number(record?.startedAt) > 0 ? record : null;
    } catch { return null; }
}

/** Only the chat composer marks activity. Viewing or editing an archive never calls this. */
export function noteLettersOfflineInteraction(sessionId: string) {
    if (rooms.get(sessionId)?.isGroup || (!isRoomOffline(sessionId) && kvGet("chat-offline-mode:" + sessionId) !== "1")) return;
    const previous = getLettersOfflineInteraction(sessionId);
    if (previous && !previous.endedAt) return;
    kvSet(LETTERS_OFFLINE_INTERACTION_PREFIX + sessionId, JSON.stringify({ startedAt: Date.now() }));
}

// Keep the real mode exit independent from the daily contact clock.
export function recordLettersStoryEnd(sessionId: string, storyEnd: string) {
    const storyEndAt = Date.parse(storyEnd);
    if (!Number.isFinite(storyEndAt) || storyEndAt <= 0) return;
    const previous = getLettersOfflineInteraction(sessionId);
    const startedAt = previous && !previous.endedAt ? previous.startedAt : Date.now();
    kvSet(LETTERS_OFFLINE_INTERACTION_PREFIX + sessionId, JSON.stringify({ startedAt, storyEndAt }));
}

function finishLettersOfflineInteraction(sessionId: string) {
    const previous = getLettersOfflineInteraction(sessionId);
    if (!previous || previous.endedAt) return;
    kvSet(LETTERS_OFFLINE_INTERACTION_PREFIX + sessionId, JSON.stringify({ ...previous, endedAt: Date.now() }));
}


export function currentLetters() { return engine; }
export function isRoomOffline(id: string) { return rooms.get(id)?.offline === true; }

export function connectLetters(next: LettersEngine) {
    engine = next;
    for (const room of rooms.values()) next.openRoom(room);
    return () => { if (engine === next) engine = undefined; };
}

export function openLettersRoom(sessionId: string, isGroup: boolean, offline: boolean) {
    const room = { sessionId, isGroup, offline };
    rooms.set(sessionId, room);
    if (!offline && !isGroup) finishLettersOfflineInteraction(sessionId);
    engine?.openRoom(room);
    return () => {
        if (rooms.get(sessionId) === room) rooms.delete(sessionId);
    };
}

export function updateLettersMode(sessionId: string, offline: boolean) {
    const room = rooms.get(sessionId);
    if (!room || room.offline === offline) return;
    room.offline = offline;
    if (!offline && !room.isGroup) finishLettersOfflineInteraction(sessionId);
    engine?.changeMode(room);
}
