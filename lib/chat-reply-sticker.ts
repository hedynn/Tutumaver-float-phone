import type { ChatMessage } from "./chat-storage";

type StickerPart = Pick<ChatMessage, "mediaType" | "mediaData" | "senderCharacterId">;
type StickerRow = Pick<ChatMessage, "role" | "mediaType" | "mediaData" | "senderCharacterId" | "senderName" | "content">;
const stickerMarkers = /\[表情包[:：]\s*([^\]]+?)\s*\]/g;

export function replyStickerLabel(part: Pick<StickerPart, "mediaType" | "mediaData">): string {
    const label = part.mediaType === "sticker" ? part.mediaData?.label?.trim() ?? "" : "";
    return label && !/[\]\r\n]/.test(label) ? label : "";
}

export function replyStickerDirective(part: Pick<StickerPart, "mediaType" | "mediaData">): string {
    const label = replyStickerLabel(part);
    return label ? `[表情包:${label}]` : "";
}

/** Older rebuilt replies can lack markers for stickers that are still in storage. */
export function restoreMissingReplyStickerDirectives(
    text: string,
    rows: StickerRow[],
    group?: {
        segments: Array<{ characterId: string; responseText: string }>;
        names: ReadonlyMap<string, string>;
    },
): string {
    const counts = new Map<string, number>();
    const key = (label: string, sender?: string) => JSON.stringify([group ? sender : undefined, label]);
    for (const segment of group?.segments ?? [{ responseText: text, characterId: undefined }]) {
        for (const match of segment.responseText.matchAll(stickerMarkers)) {
            const k = key(match[1].trim(), segment.characterId);
            counts.set(k, (counts.get(k) ?? 0) + 1);
        }
    }
    let result = text;
    for (const [index, row] of rows.entries()) {
        const label = replyStickerLabel(row);
        if (row.role !== "assistant" || !label) continue;
        const k = key(label, row.senderCharacterId);
        const count = counts.get(k) ?? 0;
        if (count > 0) {
            counts.set(k, count - 1);
            continue;
        }
        const marker = replyStickerDirective(row);
        if (group) {
            const name = row.senderCharacterId ? group.names.get(row.senderCharacterId) : undefined;
            if (name) result += `\n\n[${name}]: ${marker}`;
            continue;
        }
        // Place before the next identifiable bubble instead of moving all missing stickers to the end.
        const nextText = rows.slice(index + 1).find(next => next.role === "assistant" && !next.mediaType && next.content.trim())?.content.trim();
        const at = nextText ? result.indexOf(nextText) : -1;
        if (at >= 0 && result.lastIndexOf(nextText!) === at) {
            result = `${result.slice(0, at).trimEnd()}\n\n${marker}\n\n${result.slice(at)}`;
        } else {
            result += `\n\n${marker}`;
        }
    }
    return result.trim();
}

/** Retain the already displayed asset when its exact sticker label and speaker are unchanged. */
export function makeEditedStickerReuse(previous: ChatMessage[]) {
    const matched = new Set<string>();
    return (part: StickerPart): Partial<ChatMessage> => {
        const label = replyStickerLabel(part);
        if (!label) return {};
        const old = previous.find(row => row.senderCharacterId === part.senderCharacterId
            && replyStickerLabel(row) === label && !matched.has(row.id));
        if (!old) return {};
        matched.add(old.id);
        return { id: old.id, mediaUrl: old.mediaUrl, mediaData: { ...old.mediaData, ...part.mediaData } };
    };
}
