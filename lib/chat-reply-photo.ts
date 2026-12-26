import type { ChatMessage } from "./chat-storage";

export function isChatReplyPhoto(message: Pick<ChatMessage, "mediaType" | "mediaData">): boolean {
    return message.mediaType === "image"
        || (message.mediaType === "media_file" && message.mediaData?.fileType === "image");
}

/** Photo bubbles have their own editor. Their old model directives are not reply text. */
export function replyTextWithoutPhotoDirectives(text: string): string {
    return text.replace(/\[照片[:：][^\]]+\]/g, "").trim();
}

/** Keep original photo IDs (including any pending writes) and their place in the reply. */
export function restoreReplyPhotos(
    previous: ChatMessage[],
    textMessages: ChatMessage[],
    baseOrder: number,
    source: { rawResponseText: string } | { editableResponseText: string },
): ChatMessage[] {
    const slots = new Map<number, ChatMessage[]>();
    let textIndex = 0;
    for (const old of previous) {
        if (!isChatReplyPhoto(old)) {
            if (old.mediaType !== "tool_call" && (old.mediaType || old.content.trim())) textIndex += 1;
            continue;
        }
        const index = Math.min(textIndex, textMessages.length);
        const slot = slots.get(index) ?? [];
        slot.push({
            ...old,
            ...source,
            // The edited text already carries the reparsed state panels.
            statusPanel: undefined,
            statusRegionMode: undefined,
            innerMonologue: undefined,
            reasoningText: undefined,
            recoveredDraftText: undefined,
            stateValues: undefined,
            freshStateValues: undefined,
        });
        slots.set(index, slot);
    }
    if (!slots.size) return textMessages;
    const result = textMessages.flatMap((message, index) => [...(slots.get(index) ?? []), message]);
    result.push(...(slots.get(textMessages.length) ?? []));
    return result.map((message, index) => ({ ...message, order: baseOrder + index * 0.001 }));
}
