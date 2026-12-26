// A provider can put planning and chat in the same content field. Validate a
// terminal custom-status envelope against independent structural evidence,
// not against a growing collection of transition sentences.
import { chatDisplayRegions, chatLiteralRegions, maskFaceBackticks } from "./chat-literal-regions";

type Field = { name: string; value: string };
type Panel = { start: number; end: number; raw: string };
export type ReplyContextNames = { characterName?: string; userName?: string };

function field(row: string): Field | undefined {
    const m = /^([^=＝:：<>[\]{}"`]{1,48}?)\s*[=＝:：]\s*(.*)$/u.exec(row.trim());
    return m?.[1].trim() ? { name: m[1].trim(), value: m[2].trim() } : undefined;
}

function panel(text: string): Field[] | undefined {
    const rows = text.trim().split(/\r?\n/);
    if (rows.shift()?.trim() !== "[状态栏]" || rows.pop()?.trim() !== "[/状态栏]") return undefined;
    const fields = rows.filter(row => row.trim()).map(field);
    if (fields.length < 3 || fields.length > 64 || fields.some(f => !f)) return undefined;
    const result = fields as Field[];
    return new Set(result.map(f => f.name)).size === result.length ? result : undefined;
}

function scanPanels(text: string): Panel[] {
    const matches: Panel[] = [];
    let open: number | undefined;
    // Reset on a new opener; avoid backtracking over malformed envelopes.
    for (const m of text.matchAll(/[^\n]*(?:\n|$)/g)) {
        const row = m[0].replace(/\r?\n$/, "").trimEnd();
        if (row === "[状态栏]") open = m.index!;
        else if (row === "[/状态栏]" && open !== undefined) {
            const end = m.index! + m[0].length;
            matches.push({ start: open, end, raw: text.slice(open, end) });
            open = undefined;
        }
    }
    return matches;
}

/** Capture only field names from the actual selected contract, not values or
 * render HTML. Unknown/multiline formats do not opt into the schema proof. */
export function statusFieldsFromContract(contract: string): string[] | undefined {
    const schemas = [...contract.matchAll(/\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])*)\[\/状态栏\]/g)]
        .map(m => panel("[状态栏]\n" + m[1].trim() + "\n[/状态栏]")).filter(Boolean) as Field[][];
    const first = schemas[0]?.map(f => f.name);
    if (!first || !schemas.every(s => s.length === first.length && s.every((f, i) => f.name === first[i]))) return undefined;
    return first;
}

/** A malformed or blank first schema cannot exempt an active custom turn
 * from the complete-response check. The legacy unknown schema keeps its
 * existing streaming behavior. */
export function hasCompleteStatusSchemaLead(text: string, expected: readonly string[]): boolean {
    const first = scanPanels(text.trimStart())[0];
    if (!first || first.start !== 0) return false;
    const fields = panel(first.raw);
    return Boolean(fields && fields.length === expected.length && fields.every((f,i) => f.name === expected[i] && f.value));
}

function sameNames(a: readonly Field[], b: readonly Field[]): boolean {
    return a.length === b.length && a.every((f, i) => f.name === b[i].name);
}
function valuesAgree(a: string, b: string): boolean {
    return a === b || (a.startsWith(b) && /^\s+[（(]/.test(a.slice(b.length)));
}

function balancedBrackets(body: string): boolean {
    let open = 0;
    for (const c of body) {
        if (c === "[") open++;
        if (c === "]") {
            if (--open < 0) return false;
        }
    }
    return open === 0;
}

/** A rehearsal proves the body, not a tool-name mention. The adjacent
 * transition must be an affirmative dispatch clause, followed only by an
 * optional independent instruction about where the draft itself belongs.
 * Questions, examples and negative calls cannot match this grammar. */
export function positiveRehearsalDispatch(line:string):boolean {
    const clause=/^(?:好(?:的)?[，,]\s*)?(?:(?:现在|接下来|准备|开始|立即|马上|直接|连续)\s*)+(?:调用|执行)\s*(?:[一二两三四五六七八九十\d]+次\s*)?(?:`append_chunk`|append_chunk)(?:\s*工具)?(?:\s*[一二两三四五六七八九十\d]+次(?:连续)?(?:发完|发送完毕|执行|调用)?)?/i.exec(line);
    if(!clause)return false;
    const rest=line.slice(clause[0].length).trim();
    if(!rest||/^(?:(?:即可|发完|发送完毕)\s*)?[。.!！]?$/.test(rest))return true;
    return /^[，,；;。.!！]\s*(?:(?:绝不|不)(?:再)?把(?:草稿|思考过程|排版检查)(?:放进|写入|混入)\s*(?:`content`|content|正文|输出)|把(?:草稿|思考过程|排版检查)(?:留在|保留在)\s*(?:草稿|思考|推理))(?:[。.!！])?$/i.test(rest);
}

export function recoverRehearsedCustomReply(
    text: string,
    isInstructional: (line: string) => boolean,
    isExample: (line: string) => boolean,
    expectedFields?: readonly string[],
    names?: ReplyContextNames,
    plannedProvenance = false,
    trustedScheduledReview = false,
): { suffix: string; prefix: string } | undefined {
    if (!text.includes("[状态栏]") || !text.includes("[/状态栏]")) return undefined;
    const literals = chatLiteralRegions(maskFaceBackticks(text));
    const matches = scanPanels(text);
    const last = matches.at(-1);
    if (!last || last.start === 0 || literals.some(r => r.start <= last.start && last.start < r.end)) return undefined;
    // The terminal panel must be a real, complete top-level display envelope,
    // not content inside [内心], a quoted block, or a malformed earlier panel.
    const display = chatDisplayRegions(text, literals).find(r => r.start === last.start);
    if (!display?.closed || display.tag !== "状态栏") return undefined;
    const fields = panel(last.raw);
    if (!fields || fields.some(f => !f.value)) return undefined;

    const prefix = text.slice(0, last.start);
    const body = text.slice(last.end).trim();
    if (!body || /\[\/?状态栏\]|\bappend_chunk\b|<\/?chat_output_format>/i.test(body)
        || !balancedBrackets(body) || literals.some(r => r.start >= last.end && !r.closed)) return undefined;
    const lead = body.split(/\r?\n/, 1)[0];
    if (/^[>`~<]/.test(lead) || (lead.startsWith("[") && !/^\[(?:引用|表情包|照片|图片|语音)[:：]/.test(lead))) return undefined;
    if (/^[”’」』"']$/.test(body.split(/\r?\n/).at(-1)?.trim() || "")) return undefined;
    const speech = [...new Set(body.split(/\r?\n/).map(row => row.trim()).filter(row => row.length >= 4 && !/^[\[<>`~]/.test(row)))];
    // Two complete unquoted copies of the final answer are ambiguous, not a
    // permission to silently discard an earlier delivered-looking response.
    if (matches.some(m => {
        if (m.end > last.start || literals.some(r => r.start <= m.start && m.start < r.end)) return false;
        const previous = panel(m.raw);
        return previous && sameNames(previous, fields) && previous.every((f, i) => fields[i].value === f.value)
            && text.slice(m.end, last.start).trimStart().startsWith(body);
    })) return undefined;

    const excluded = literals.filter(r => r.kind === "fence" || r.kind === "html");
    const readRows = (until: number) => {
        let region = 0;
        const rows: string[] = [];
        for (const m of text.slice(0, until).matchAll(/[^\n]+/g)) {
            const at = m.index!;
            while (region < excluded.length && excluded[region].end <= at) region++;
            if (excluded[region] && excluded[region].start <= at) continue;
            if (!/^(?: {4}| {0,3}\t|\s*>)/.test(m[0])) rows.push(m[0].trim());
        }
        return rows;
    };
    const allRows = readRows(last.start);
    if (allRows.some(isInstructional)) return undefined;
    const negativeTransition = (row: string) =>
        /(?:^|[。！？.!?；;]\s*)(?:(?:不(?:要|必|能|应)|无需|请勿|切勿|禁止)\s*(?:再?\s*)?(?:调用|发送|执行|发出|输出|把.{0,25}发)|(?:以下|下面|本段|本次|这(?:段|些|份)).{0,24}(?:请勿|不要|不必|不是正式回复)|(?:do not|don't|no need to|never)\s+(?:send|call|invoke|execute|output)|(?:这(?:是|段|只是)|本段).{0,24}(?:不是正式回复|不要当作消息)|(?:this is|only)\s+(?:a\s+)?(?:test|example|tutorial|exercise))/i.test(row);
    const lastReview = allRows.at(-1) || "";
    if (allRows.slice(-3).some(negativeTransition) || isExample(lastReview)) return undefined;

    const agrees = (candidate: readonly Field[]) => sameNames(candidate, fields)
        && candidate.every(f => f.value)
        && candidate.filter((f, i) => valuesAgree(f.value, fields[i].value)).length >= 2;
    const plainFence = (r: typeof literals[number]) => r.kind === "fence" && r.closed && /^(?:|text|txt|plaintext|md|markdown)$/i.test(r.info || "");
    const populatedBefore = (until: number, rows: string[]) => {
        const rawRows = rows.map(row => field(row.replace(/^[-*+]\s+/, "")));
        return rawRows.some((_, i) => {
            const block = rawRows.slice(i, i + fields.length);
            return block.length === fields.length && block.every(Boolean) && agrees(block as Field[]);
        }) || matches.some(m => m.end <= until && !literals.some(r => r.start <= m.start && m.start < r.end && !plainFence(r))
            && agrees(panel(m.raw) || []));
    };
    const protocolAudit = (rows: string[]) => {
        const review = rows.join("\n");
        return /<chat_output_format>/i.test(review) && /\bappend_chunk\b/i.test(review);
    };
    const transitionSafe = (since: number) => {
        const rows = text.slice(since, last.start).split(/\r?\n/).map(row => row.trim()).filter(Boolean);
        // No unmatched status/quote markers or instructional/example
        // prefaces between the final audit and the terminal panel.
        return !rows.some(row => /^[>“‘「『"'`~]/.test(row) || /^\[\/?状态栏\]/.test(row)
            || isInstructional(row) || isExample(row) || negativeTransition(row));
    };

    // Exact split rehearsal: the provider previews a complete populated
    // envelope and dialogue in two separate literal blocks, then repeats
    // both at the terminal boundary. Do not require the block labels to
    // have a fixed spelling. Require independent current-turn provenance,
    // an affirmative dispatch, and an audit outside the literal blocks.
    if (trustedScheduledReview) {
        const normalized = (value: string) => value.replace(/\r\n/g, "\n").trim();
        const literalValue = (r: typeof literals[number]) => normalized(text.slice(r.start, r.end).split(/\r?\n/).slice(1, -1).join("\n"));
        const topLevelFence = (r: typeof literals[number]) => plainFence(r) && !literals.some(outer => outer !== r && outer.start < r.start && r.end <= outer.end);
        const exactPanels = literals.filter(r => topLevelFence(r) && r.end <= last.start && literalValue(r) === normalized(last.raw));
        const exactDialogue = literals.filter(r => topLevelFence(r) && r.end <= last.start && literalValue(r) === normalized(body));
        const pairedRehearsal = exactPanels.some(p => exactDialogue.some(d => p.end < d.start));
        // Recognize the *task fields* rather than the opening sentence. A
        // narrated/display clock, baseline and task label are three independent
        // indicators; a quoted tutorial or lone clock cannot establish them.
        const earlyRows = [...prefix.matchAll(/^[^\n]+/gm)].filter(m => {
            const row = m[0], at = m.index! + Math.max(0,row.search(/\S/));
            return !/^(?: {4}| {0,3}\t|\s*[>“‘「『"'`~])/.test(row)
                && !literals.some(r => r.start <= at && at < r.end);
        }).map(m=>m[0].trim()).filter(Boolean).slice(0, 12);
        const liveClock = earlyRows.some(row => /^(?:当前|本轮|本次).{0,24}(?:叙事时间.{0,16}(?:显示|展示)时间|(?:显示|展示)时间.{0,16}叙事时间)/.test(row)
            && /\d{4}(?:年\d{1,2}月\d{1,2}日|[-/]\d{1,2}[-/]\d{1,2})\s*\d{1,2}[:：]\d{2}/.test(row));
        const taskLabel = earlyRows.some(row => /^(?:(?:本轮|本次|当前|现在)(?:是|为|[:：])?\s*)?(?:角色)?主动联系任务[。.!！]?$/u.test(row));
        const baseline = earlyRows.some(row => /^(?:距离|上一轮|上次).{0,15}计时基准(?:消息)?/.test(row) && /\d{1,2}[:：]\d{2}/.test(row));
        const physicalLead = prefix.trimEnd();
        const dispatchStart = physicalLead.lastIndexOf("\n") + 1;
        const dispatchRow = physicalLead.slice(dispatchStart);
        const dispatchAt = dispatchStart + Math.max(0,dispatchRow.search(/\S/));
        const dispatch = !/^(?: {4}| {0,3}\t|\s*>)/.test(dispatchRow)
            && !literals.some(r=>r.start<=dispatchAt && dispatchAt<r.end)
            && positiveRehearsalDispatch(dispatchRow.trim());
        const auditedOutside = allRows.some(row => /(?:字数|字符数|字符长度|character\s+counts?).{0,100}\d|\d+\s*(?:个?(?:字|字符)|chars?|characters?)/i.test(row));
        const schemaMatches = !expectedFields || (expectedFields.length === fields.length && fields.every((f,i) => f.name === expectedFields[i]));
        if (pairedRehearsal && liveClock && taskLabel && baseline && dispatch && auditedOutside && schemaMatches) {
            // Keep the terminal reply and the entire preceding rehearsal byte-for-byte.
            return { prefix, suffix: text.slice(last.start).trim() };
        }
    }
    if (speech.length < 2) return undefined;

    // Proof A: independently rehearsed field schema + populated rows +
    // verbatim dialogue echoes. No dependency on the model's handoff phrase.
    const templates = literals.filter(r => plainFence(r) && r.end <= last.start).filter(r => {
        const parsed = panel(text.slice(r.start, r.end).split(/\r?\n/).slice(1, -1).join("\n"));
        return parsed && sameNames(parsed, fields) && parsed.every(f => !f.value);
    });
    const template = templates.at(-1);
    if (template) {
        // Two unquoted filled panels following an empty audit are ambiguous.
        if (matches.some(m => m.start >= templates[0].end && m.start < last.start
            && !literals.some(r => r.start <= m.start && m.start < r.end))) return undefined;
        if (!transitionSafe(template.end)) return undefined;
        const rows = readRows(template.start);
        const earlier = new Set(rows);
        const echo = speech.filter(row => earlier.has(row)).length >= Math.max(2, Math.ceil(speech.length / 2));
        const audited = new Set(rows.flatMap(row => {
            const m = /^\d+[.、)]\s*`(.+?)`\s*[（(]\s*(?:约|~)?\s*(\d+)\s*(?:个?(?:字|字符)|chars?|characters?)[^）)\r\n]*[）)]\s*$/i.exec(row);
            if (!m || !speech.includes(m[1])) return [];
            const length = Array.from(m[1]).length;
            return Math.abs(Number(m[2]) - length) <= Math.max(4, Math.ceil(length * .2)) ? [m[1]] : [];
        }));
        if (populatedBefore(template.start, rows) && echo && (protocolAudit(allRows) || audited.size >= 2))
            return { prefix, suffix: text.slice(last.start).trim() };
    }

    // Proof B: the actual enabled contract supplies the independent schema.
    // Some short self-reviews only enumerate the plan, or revise all their
    // dialogue after auditing a populated draft, so verbatim echoes are absent.
    // Never infer this weaker form for an old job without its captured schema.
    if (!expectedFields || expectedFields.length !== fields.length
        || !fields.every((f, i) => f.name === expectedFields[i])) return undefined;
    const list = allRows.filter(r => /^(?:[-*+]\s+|\d+[.、)]\s+)/.test(r));
    if (list.length < 3) return undefined;
    if (/^[>“‘「『"'`~]/.test(lastReview)) return undefined;
    const fieldList = allRows.findIndex(row => {
        if (!/^(?:[-*+]\s+|\d+[.、)]\s+)/.test(row)) return false;
        let at = 0;
        if (!/状态栏|status\s*(?:bar|panel)/i.test(row)) return false;
        return fields.every(f => {
            const next = row.indexOf(f.name, at);
            if (next < 0) return false;
            at = next + f.name.length;
            return true;
        });
    });
    // Independent formatting constraints, not sentence spellings: a
    // numbered schema review and separate message/timestamp directives.
    const formatRows = list.filter(row => /聊天消息|正文|时间戳|空行|表情包|\b(?:messages?|timestamps?|bubbles?|stickers?)\b/i.test(row));
    // A bare field list is indistinguishable from format documentation. Its
    // preceding recap must identify both actual participants and contain
    // independent numbered rows, with no earlier complete formal panel.
    const roleName = names?.characterName?.trim(), userName = names?.userName?.trim();
    const first = allRows[0] || "";
    const actualParticipants = Boolean(roleName && userName && roleName !== userName && !roleName.includes(userName) && !userName.includes(roleName) &&
        first.includes(roleName) && first.includes(userName));
    const recap = fieldList >= 0 && allRows.slice(0, fieldList).filter(row => /^\d+[.、)]\s+/.test(row)).length >= 2;
    const priorPanel = matches.filter(m => m.end <= last.start && !literals.some(r => r.start <= m.start && m.start < r.end && !plainFence(r)) && agrees(panel(m.raw) || [])).at(-1);
    // A populated rehearsal must be followed by a separate actual count audit.
    // Conflicting consecutive panels alone are never a boundary.
    const countsAfterPanel = priorPanel && /\d+\s*(?:个?(?:字|字符)|chars?|characters?)/i.test(text.slice(priorPanel.end, last.start));
    if ((actualParticipants && recap && formatRows.length >= 2 && matches.length === 1)
        || (plannedProvenance && priorPanel && protocolAudit(allRows) && countsAfterPanel))
        return { prefix, suffix: text.slice(last.start).trim() };
    return undefined;
}
