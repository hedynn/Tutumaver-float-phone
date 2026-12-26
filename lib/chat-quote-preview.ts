import type { ChatMessage } from "./chat-storage";
import { splitBilingualText } from "./bilingual-text";
import { displayCallSpeech, originalCallSpeech } from "./call-transcript";

import { formatCurrencyAmount, walletCurrency } from "./wallet-storage";
import { chatCustomMoneyAmountLabel } from "./chat-custom-money";

/** Kakao's opt-in is a CSS property, so a saved skin also works without its plugin. */
export type KakaoQuoteSkin = "flat" | "glass";

export function readKakaoQuoteSkin(host: HTMLElement): KakaoQuoteSkin | null {
    const style = getComputedStyle(host);
    if (style.getPropertyValue("--ii-kkt-chat-header").trim() !== "1") return null;
    return style.getPropertyValue("--ii-kkt-flat-quote").trim() === "1" ? "flat" : "glass";
}

const labels: Record<string,string> = {
    video:"视频", red_packet:"红包", transfer:"转账", poke:"拍了拍", gift:"礼物",
    payment_request:"代付请求", voice_call:"语音通话", video_call:"视频通话",
    meeting_invite:"见面邀请", weverse_live_invite:"直播邀请", reading_discuss:"阅读讨论",
    accept_red_packet:"已领取红包", decline_red_packet:"已退回红包", accept_transfer:"已收款",
    decline_transfer:"已退回转账", accept_payment_request:"已代付", decline_payment_request:"已拒绝代付",
    music_notify:"音乐通知", music_not_found:"未找到音乐", tool_notice:"操作通知",
    tool_call:"工具调用", tool_result:"工具结果", memory_write_request:"记忆申请",
    system_instruction:"系统指令", group_admin_notice:"群通知",
};

export function chatQuotePreview(message: ChatMessage): string {
    if (message.isRetracted) return "[消息已撤回]";
    const d = message.mediaData;
    const kind = message.mediaType;
    const text = message.content?.trim() || "";
    const tagged = (name: string, detail?: string) => {
        const value = detail?.trim();
        return value && value !== name && value !== "[" + name + "]"
            ? "[" + name + "] " + (splitBilingualText(value)?.original || value)
            : "[" + name + "]";
    };
    switch (kind) {
        case "image": return "[图片]";
        case "red_packet":
        case "transfer":
        case "payment_request": {
            const amount = typeof d?.amount === "number" && Number.isFinite(d.amount)
                ? chatCustomMoneyAmountLabel(d) ?? formatCurrencyAmount(d.amount, walletCurrency(d.currency)) : "";
            return tagged(labels[kind], [amount, d?.label].filter(Boolean).join(" · "));
        }
        case "audio": {
            const raw = d?.label || d?.synthesizedFromText || text;
            const speech = displayCallSpeech(originalCallSpeech(raw));
            const duration = d?.voiceDuration && d.voiceDuration > 0 ? Math.ceil(d.voiceDuration) + "″" : "";
            const caption = speech && !/^\[?语音(?:消息)?\]?$/.test(speech) ? speech : "";
            return tagged("语音", [duration,caption].filter(Boolean).join(" "));
        }
        case "sticker": return tagged("表情包", d?.label || text.match(/^\[表情包[:：]\s*(.+?)\]$/)?.[1]);
        case "location": return tagged("位置", d?.label || text);
        case "dice": return tagged("骰子", d?.diceFace?.toString());
        case "app_card": return tagged(d?.appName || "应用卡片", d?.appCardTitle || d?.appCardSummary);
        case "media_file": return d?.fileType === "image" ? "[图片]" :
            tagged(d?.fileType === "video" ? "视频" : d?.fileType === "audio" ? "音频" : "文件", d?.fileName);
        case "music": case "music_share": return tagged("音乐", [d?.musicTitle, d?.musicArtist].filter(Boolean).join(" · ") || d?.label);
        case "contact_card": return tagged("名片", d?.contactCardName || d?.label);
        case "chat_record": return tagged("聊天记录", d?.forwardRecord?.sourceName);
        case "xiaohongshu_note_share": return tagged("小红书", d?.xiaohongshuTitle);
        case "quote": case undefined: return splitBilingualText(text)?.original || text || "[消息]";
        default: return labels[kind] ? tagged(labels[kind]) : tagged("消息", d?.label || text);
    }
}
