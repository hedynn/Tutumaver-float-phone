import { loadChatMessages } from "./chat-storage";

/** The mini-phone and its prompt preview must use the same visible recent messages. */
export function loadStoryPhoneMessages(sessionId: string, beforeTimestamp?: string) {
    return loadChatMessages(sessionId).filter(message =>
        (!beforeTimestamp || message.createdAt <= beforeTimestamp)
        && (message.role === "user" || message.role === "assistant") && !message.isRetracted
        && message.mediaType !== "tool_call" && message.mediaType !== "tool_result"
    ).slice(-30);
}

export function formatStoryPhoneContext(
    messages: ReturnType<typeof loadStoryPhoneMessages>,
    characterName: string,
    userName: string,
): string {
    return messages.map(message => {
        const name = message.role === "user" ? userName : message.senderName || characterName;
        const text = message.content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
            || message.mediaData?.label || (message.mediaType ? `[${message.mediaType}]` : "");
        return `${new Date(message.createdAt).toLocaleString()} ${name}：${text}`;
    }).join("\n");
}
