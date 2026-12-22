// Some relays prepend a planning transcript to content, even when reasoning is empty.
// Only trust an explicit hand-off outside fenced examples. Drafts can contain real action tags.
const headers = [
    "thinking process:", "reasoning process:",
    "按照指示先分析当前语境和角色状态:", "按指示先分析当前语境和角色状态:",
    "先分析当前语境和角色状态:", "分析当前语境和角色状态:",
];
// A short heading on its own may be ordinary dialogue. Require a second signal.
const ambiguousHeaders = ["思考过程:", "推理过程:", "分析过程:", "先分析当前语境:", "分析当前语境:"];
const planningSignal = /append_chunk|核对状态栏字段|构思聊天正文|检查输出格式|注意输出格式要求|检查字符长度/i;

function normalizedPrefix(text: string): string {
    return text.trimStart()
        .replace(/^[（(]\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}[)）]\s*/, "")
        .replace(/[*#]/g, "").trimStart().replace(/\s+/g, " ")
        .replace(/^thought\s+/i, "").replace(/ ?[：:]/g, ":").trimEnd().toLowerCase();
}

function finalReply(text: string): string {
    const lines = text.split(/\r?\n/);
    let fence = "";
    let start = -1;
    for (const [index, line] of lines.entries()) {
        const trimmed = line.trim();
        if (fence) {
            if (trimmed === fence) fence = "";
            continue;
        }
        const marker = trimmed.match(/^`{3,}|^~{3,}/);
        if (marker) {
            fence = marker[0];
            continue;
        }
        if (/^(?:开始|现在|接下来)(?:调用|执行)\s*[`'"]?append_chunk[`'"]?(?:\s*工具)?[。.!！:：]?$/i.test(trimmed)
            || /^\*{0,2}(?:最终回复|正式回复|最终回答|正式回答|最终输出)\s*[:：]\*{0,2}$/.test(trimmed)
            || /^(?:execute\s+[`'"]?append_chunk[`'"]?\s+calls?\s+now[.!:]?|\*{0,2}final (?:answer|response):\*{0,2})$/i.test(trimmed)) {
            start = index + 1;
        }
    }
    if (start < 0) return "";
    const reply = lines.slice(start).join("\n").trim();
    // A second planning transcript is not a final answer.
    const prefix = normalizedPrefix(reply);
    if (headers.some(header => prefix.startsWith(header))
        || (ambiguousHeaders.some(header => prefix.startsWith(header)) && planningSignal.test(reply))) return "";
    return reply;
}

export function createChatReplyFilter(enabled: boolean) {
    let checking = enabled;
    let pending = "";
    let detected = false;
    let ambiguous = false;
    return {
        get original() { return detected ? pending : undefined; },
        push(chunk: string) {
            if (!checking) return chunk;
            pending += chunk;
            if (detected || ambiguous) return "";
            // Keep a split timestamp until the opening heading can be classified.
            if (/^\s*[（(][\d: -]{0,16}$/.test(pending)) return "";
            const prefix = normalizedPrefix(pending);
            ambiguous = ambiguousHeaders.some(header => prefix.startsWith(header));
            detected = headers.some(header => prefix.startsWith(header));
            if (detected || ambiguous || "thought ".startsWith(prefix)
                || headers.some(header => header.startsWith(prefix))
                || ambiguousHeaders.some(header => header.startsWith(prefix))) return "";
            checking = false;
            const output = pending;
            pending = "";
            return output;
        },
        flush() {
            if (ambiguous) detected = planningSignal.test(pending);
            return detected ? finalReply(pending) : pending;
        },
    };
}
