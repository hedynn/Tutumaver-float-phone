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
const clockOpening = "软件显示当前时间";
const taskDeclaration = /(?:^|[。；;，,\s])当前任务是\s*[:：]?\s*【角色主动联系任务】/;
const checklistHeading = /^\s*(?:(?:#{1,6}|[-*]|\d+[.、)])\s+|\*{1,2})?(?:检查(?:所有)?(?:规则|约束|输出格式)|核对状态栏字段|要严格遵守输出格式|注意状态栏规则)\s*[:：]/;
const compositionHeading = /^\s*(?:#{1,6}\s+|\*{1,2})?(?:组织聊天消息正文|来构思(?:状态栏内容|聊天正文气泡)|核对状态栏字数与格式|精确计算字符数)\s*[:：（(]/;
// Counting a numbered tool chunk is composition evidence, not just a mention of the tool.
const clockChecklist = /^需要注意的(?:规则|约束|输出格式)\s*[:：]/;
const clockComposition = /^来构思具体聊天内容\s*[:：（(]/;
const chunkCount = /^(?:现在)?(?:数一下|计算|核对)(?:上面|前面|第)?\s*chunk\s*\d+\s*的(?:字数|字符数)[。！.!：:]?$/i;
const replyLabel = /^(?:\*{1,2})?(?:最终回复|正式回复|最终回答|正式回答|最终输出|final (?:answer|response))\s*[:：](?:\*{1,2})?$/i;
const clockAppend = /^(?:现在(?:开始)?|接下来(?:开始)?|开始)(?:连续)?(?:调用|执行)\s*[\x60'"]?append_chunk[\x60'"]?(?:\s*工具)?[。.!！:：]?$/i;
const beginAppend = /^(?:开始|现在|接下来)(?:调用|执行)\s*[\x60'"]?append_chunk[\x60'"]?(?:\s*工具)?[。.!！:：]?$/i;
const executeAppend = /^execute\s+[\x60'"]?append_chunk[\x60'"]?\s+calls?\s+now[.!:]?$/i;
const describeAppend = /^(?:让我们\s*连续(?:发出|执行|调用)\s*[一二两三四五六七八九十\d]+(?:个|次)\s*[\x60'"]?append_chunk[\x60'"]?\s*(?:调用)?[。.!！]?|let['’]s\s+call\s+[\x60'"]?append_chunk[\x60'"]?\s+(?:once|twice|(?:\d+|three|four|five)\s+times)(?:\s+sequentially)?(?:\s+in this response)?(?:\s+without waiting)?[.!]?)$/i;

function openingKind(prefix: string, recover: boolean): "explicit" | "ambiguous" | "transcript" | "clock" | null {
    if (recover && prefix.startsWith(clockOpening)) return "clock";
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

// Group replies start with speaker blocks, not one shared private-chat status panel.
// Only validate: don't rewrite, split, or infer the speaker from a fallback.
function matchesGroupReply(text: string, speakers: readonly string[]): boolean {
    const roster = new Set(speakers);
    const blocks = [...text.matchAll(/^\[([^\]\n]{1,32})\]:/gm)];
    return blocks.length > 0 && blocks[0].index === 0 && blocks.every((block, i) => {
        if (!roster.has(block[1].trim())) return false;
        const body = text.slice(block.index! + block[0].length, blocks[i + 1]?.index).trim();
        // A status-only block is not evidence of dialogue. Unknown or incomplete
        // panels remain eligible for ordinary group editing, never auto-splitting.
        if (/^\[(?:状态栏|内心|好感度[:：]|占有欲[:：]|焦虑值[:：])/.test(body)) {
            return matchesStatusContract(body, undefined);
        }
        return Boolean(body);
    });
}

function finalReply(text: string, kind: NonNullable<ReturnType<typeof openingKind>>, statusMode?: StatusRegionMode, groupSpeakers?: readonly string[]): { suffix?: string; prefix?: string; sawDraftStructure: boolean } {
    const transcript = kind === "transcript" || kind === "clock";
    const expandedGrammar = kind === "clock" || !!groupSpeakers;
    const lines = text.match(/[^\n]*\n|[^\n]+$/g) || []; // Keep original offsets, including CRLF.
    let offset = 0;
    let sawTask = kind !== "clock" || !!groupSpeakers;
    const candidates: Array<{ start: number; end: number; drafted: boolean }> = [];
    let fence: string | undefined;
    let sawChecklist = false;
    let sawComposition = false;

    for (const line of lines) {
        const start = offset;
        offset += line.length;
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
        if (/^\s*>/.test(line)) continue;
        sawTask ||= taskDeclaration.test(line);
        if (replyLabel.test(trimmed) || (expandedGrammar && clockAppend.test(trimmed)) || beginAppend.test(trimmed) || executeAppend.test(trimmed) || describeAppend.test(trimmed.replace(/^[-*] +/, ""))) {
            candidates.push({ start, end: offset, drafted: sawTask && sawChecklist && sawComposition });
        }
        sawChecklist ||= checklistHeading.test(line) || (expandedGrammar && clockChecklist.test(trimmed));
        sawComposition ||= compositionHeading.test(line) || (expandedGrammar && (clockComposition.test(trimmed) || chunkCount.test(trimmed)));
    }

    // Never use an arbitrary final status block: a transcript often includes a
    // complete draft status and draft dialogue. Require an explicit transition.
    // For descriptive openings, also require a preceding checklist and draft,
    // and a following, standalone, complete status block plus dialogue.
    const sawDraftStructure = sawTask && sawChecklist && sawComposition;
    // A second top-level hand-off makes the first suffix unsafe, even if the second has no body.
    if ((groupSpeakers && candidates.length !== 1) || (kind === "clock" && candidates.filter(c => c.drafted).length !== 1)) return { sawDraftStructure };
    const valid = candidates.flatMap(({ start, end, drafted }) => {
        if (transcript && !drafted) return [];
        const rawBody = text.slice(end);
        const body = expandedGrammar ? rawBody : rawBody.replace(/\r\n/g, "\n"); // Legacy paths normalized line endings.
        const firstLine = body.split(/\r?\n/).find(line => line.trim());
        if (!firstLine || /^(?: {4}| {0,3}\t|\s*>)/.test(firstLine)) return [];
        const suffix = body.trim();
        if (!suffix || openingKind(normalizedPrefix(suffix), kind === "clock")) return [];
        if (groupSpeakers ? !matchesGroupReply(suffix, groupSpeakers) : transcript && !matchesStatusContract(suffix, statusMode)) return [];
        return [{ suffix, prefix: text.slice(0, start) }];
    });
    return { ...(valid.length === 1 && valid[0]), sawDraftStructure };
}

export function createChatReplyFilter(enabled: boolean, statusMode?: StatusRegionMode, recoverLocalDraft = false, groupSpeakers?: readonly string[]) {
    let checking = enabled;
    let pending = "";
    let kind: ReturnType<typeof openingKind> = null;
    let original: string | undefined;
    let recoveredDraft: string | undefined;
    let unresolvedDraft: string | undefined;
    return {
        get recoveredDraft() { return recoveredDraft; },
        get original() { return original; },
        get unresolvedDraft() { return unresolvedDraft; },
        push(chunk: string) {
            if (!checking) return chunk;
            pending += chunk;
            if (kind) return "";
            // Keep a split timestamp until the opening heading can be classified.
            if (/^\s*[（(][\d: -]{0,16}$/.test(pending)) return "";
            const prefix = normalizedPrefix(pending);
            kind = openingKind(prefix, recoverLocalDraft);
            if (kind || "thought ".startsWith(prefix)
                || (recoverLocalDraft && clockOpening.startsWith(prefix))
                || [...headers, ...ambiguousHeaders, ...transcriptOpenings].some(header => header.startsWith(prefix))) return "";
            checking = false;
            const output = pending;
            pending = "";
            return output;
        },
        flush() {
            if (!kind || (kind === "ambiguous" && !planningSignal.test(pending))) return pending;
            const { suffix, prefix, sawDraftStructure } = finalReply(pending, kind, statusMode, groupSpeakers);
            // The descriptive opening alone may be genuine dialogue; don't strip it.
            if ((kind === "transcript" || kind === "clock") && !sawDraftStructure) return pending;
            if ((groupSpeakers || kind === "clock") && !suffix) return pending; // Preserve the prior editable turn; no new quarantine.
            original = pending;
            if (suffix) { if (recoverLocalDraft) recoveredDraft = prefix; return suffix; }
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
