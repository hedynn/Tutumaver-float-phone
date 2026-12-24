// A quote preview may start with the message's display label, e.g.
// [语音], [表情包], or [转账]. Only a single bracketed label is accepted;
// labels do not contain protocol punctuation or nested payloads.
export const CHAT_QUOTE_PREVIEW_SOURCE = String.raw`(?:\[[^\[\]\r\n:：]{1,40}\])?[^\]\r\n]*`;
export const CHAT_QUOTE_PREFIX_SOURCE = String.raw`\[引用[ \t]*[:：][ \t]*(${CHAT_QUOTE_PREVIEW_SOURCE})\]`;
export function quotePreviewCanSerialize(text: string): boolean {
    return !!text && new RegExp("^" + CHAT_QUOTE_PREVIEW_SOURCE + "$").test(text);
}
