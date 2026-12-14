// Chat's hot paths use only this synchronous bridge. The scheduler loads on demand.
import type { LettersEngine } from "./time-letters";

export const LETTERS_TOAST_EVENT = "time-letters-toast";
let engine: LettersEngine | undefined;
type Room = {sessionId: string; isGroup: boolean; offline: boolean};
const rooms = new Map<string, Room>();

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
    engine?.openRoom(room);
    return () => {
        if (rooms.get(sessionId) === room) rooms.delete(sessionId);
    };
}

export function updateLettersMode(sessionId: string, offline: boolean) {
    const room = rooms.get(sessionId);
    if (!room || room.offline === offline) return;
    room.offline = offline;
    engine?.changeMode(room);
}
