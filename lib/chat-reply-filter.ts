// Some relays prepend a planning transcript to content, even when reasoning is empty.
// Only trust an explicit hand-off outside fenced examples. Drafts can contain real action tags.
import type { StatusRegionMode } from "./chat-status-region";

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

// A descriptive opening is not sufficient to distinguish draft from roleplay.
const transcriptOpenings = ["考虑当前上下文和角色状态:", "查一下当前时间和上下文。"];
const checklistHeading = /^\s*(?:(?:#{1,6}|[-*]|\d+[.、)])\s+|\*{1,2})?(?:检查(?:所有)?(?:规则|约束|输出格式)|核对状态栏字段|要严格遵守输出格式|注意状态栏规则)\s*[:：]/;
const compositionHeading = /^\s*(?:#{1,6}\s+|\*{1,2})?(?:组织聊天消息正文|来构思(?:状态栏内容|聊天正文气泡)|核对状态栏字数与格式|精确计算字符数)\s*[:：（(]/;
const replyLabel = /^(?:\*{1,2})?(?:最终回复|正式回复|最终回答|正式回答|最终输出|final (?:answer|response))\s*[:：](?:\*{1,2})?$/i;
const beginAppend = /^(?:开始|现在|接下来)(?:调用|执行)\s*[\x60'"]?append_chunk[\x60'"]?(?:\s*工具)?[。.!！:：]?$/i;
const executeAppend = /^execute\s+[\x60'"]?append_chunk[\x60'"]?\s+calls?\s+now[.!:]?$/i;
const describeAppend = /^(?:让我们\s*连续(?:发出|执行|调用)\s*[一二两三四五六七八九十\d]+(?:个|次)\s*[\x60'"]?append_chunk[\x60'"]?\s*(?:调用)?[。.!！]?|let['’]s\s+call\s+[\x60'"]?append_chunk[\x60'"]?\s+(?:once|twice|(?:\d+|three|four|five)\s+times)(?:\s+sequentially)?(?:\s+in this response)?(?:\s+without waiting)?[.!]?)$/i;

function openingKind(prefix: string): "explicit" | "ambiguous" | "transcript" | null {
    if (headers.some(header => prefix.startsWith(header))) return "explicit";
    if (ambiguousHeaders.some(header => prefix.startsWith(header))) return "ambiguous";
    if (transcriptOpenings.some(header => prefix.startsWith(header))) return "transcript";
    return null;
}

function matchesStatusContract(suffix: string, mode: StatusRegionMode | undefined): boolean {
    const escapedCustom = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
    if (mode === "off") return !escapedCustom && !/^\[(?:好感度|占有欲|焦虑值|内心)[：:\]]/.test(suffix);
    if (mode !== "native" && escapedCustom?.[1].trim()) return Boolean(suffix.slice(escapedCustom[0].length).trim());
    if (mode === "custom") return false;
    const state = /^(?:\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\s*\][ \t]*){3}\s*\[内心\]([\s\S]*?)\[\/内心\]/.exec(suffix);
    if (!state || !state[1].trim()) return false;
    return new Set(state[0].match(/好感度(?=\s*[:：])|占有欲(?=\s*[:：])|焦虑值(?=\s*[:：])/g)).size === 3
        && Boolean(suffix.slice(state[0].length).trim());
}

function finalReply(text: string, transcript: boolean, statusMode?: StatusRegionMode): { suffix?: string; sawDraftStructure: boolean } {
    const lines = text.split(/\r?\n/);
    const candidates: Array<{ index: number; drafted: boolean }> = [];
    let fence: string | undefined;
    let sawChecklist = false;
    let sawComposition = false;

    for (const [index, line] of lines.entries()) {
        const trimmed = line.trim();
        if (fence) {
            if (trimmed.startsWith(fence) && !trimmed.replaceAll(fence[0], "")) fence = undefined;
            continue;
        }
        const marker = /^(\x60{3,}|~{3,})/.exec(trimmed);
        if (marker) {
            fence = marker[1];
            continue;
        }
        // Indented sample lines are not top-level hand-offs or draft headings.
        if (/^(?: {4}| {0,3}\t)/.test(line)) continue;
        if (replyLabel.test(trimmed) || beginAppend.test(trimmed) || executeAppend.test(trimmed) || describeAppend.test(trimmed.replace(/^[-*] +/, ""))) {
            candidates.push({ index, drafted: sawChecklist && sawComposition });
        }
        sawChecklist ||= checklistHeading.test(line);
        sawComposition ||= compositionHeading.test(line);
    }

    // Never use an arbitrary final status block: a transcript often includes a
    // complete draft status and draft dialogue. Require an explicit transition.
    // For descriptive openings, also require a preceding checklist and draft,
    // and a following, standalone, complete status block plus dialogue.
    const valid = candidates.flatMap(({ index, drafted }) => {
        if (transcript && !drafted) return [];
        const body = lines.slice(index + 1).join("\n");
        const firstLine = body.split(/\r?\n/).find(line => line.trim());
        if (!firstLine || /^(?: {4}| {0,3}\t|\s*>)/.test(firstLine)) return [];
        const suffix = body.trim();
        if (!suffix || openingKind(normalizedPrefix(suffix))) return [];
        if (transcript && !matchesStatusContract(suffix, statusMode)) return [];
        return [suffix];
    });
    return { suffix: valid.length === 1 ? valid[0] : undefined, sawDraftStructure: sawChecklist && sawComposition };
}

export function createChatReplyFilter(enabled: boolean, statusMode?: StatusRegionMode) {
    let checking = enabled;
    let pending = "";
    let kind: ReturnType<typeof openingKind> = null;
    let original: string | undefined;
    let unresolvedDraft: string | undefined;
    return {
        get original() { return original; },
        get unresolvedDraft() { return unresolvedDraft; },
        push(chunk: string) {
            if (!checking) return chunk;
            pending += chunk;
            if (kind) return "";
            // Keep a split timestamp until the opening heading can be classified.
            if (/^\s*[（(][\d: -]{0,16}$/.test(pending)) return "";
            const prefix = normalizedPrefix(pending);
            kind = openingKind(prefix);
            if (kind || "thought ".startsWith(prefix)
                || [...headers, ...ambiguousHeaders, ...transcriptOpenings].some(header => header.startsWith(prefix))) return "";
            checking = false;
            const output = pending;
            pending = "";
            return output;
        },
        flush() {
            if (!kind || (kind === "ambiguous" && !planningSignal.test(pending))) return pending;
            const { suffix, sawDraftStructure } = finalReply(pending, kind === "transcript", statusMode);
            // The descriptive opening alone may be genuine dialogue; don't strip it.
            if (kind === "transcript" && !sawDraftStructure) return pending;
            original = pending;
            if (suffix) return suffix;
            // Explicit draft markers or multiple independent draft signals merit
            // recovery as inert text, not access to media or action protocols.
            if (kind === "explicit" || sawDraftStructure) {
                unresolvedDraft = pending;
                return "";
            }
            original = undefined;
            return pending;
        },
    };
}
