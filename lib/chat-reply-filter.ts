// Some relays prepend a planning transcript to content, even when reasoning is empty.
// Accept only a proven response boundary; drafts can contain real action tags.
import { stripHallucinatedTimestamps } from "./chat-timestamp";
import { recoverRehearsedCustomReply, hasCompleteStatusSchemaLead, positiveRehearsalDispatch, type ReplyContextNames } from "./chat-reply-structure";
import { chatDisplayRegions, chatLiteralRegions, maskFaceBackticks } from "./chat-literal-regions";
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
// A sequenced dispatch, rather than a particular opening sentence. These less
// explicit hand-offs need stronger proof: both numbered chunks must have
// rehearsed the entire final status and dialogue, not merely mentioned them.
const sequencedAppend = /^(?:let['’]s\s+(?:call|invoke|execute)\s+[\x60'"]?append_chunk[\x60'"]?\s+(?:sequentially(?:\s+in this response)?|for\s+chunk\s+\d+(?:\s+and\s+chunk\s+\d+)+)(?:\s+(?:right now|now|without waiting))?[.!]?)$/i;

function openingKind(prefix: string, recover: boolean): "explicit" | "ambiguous" | "transcript" | "clock" | null {
    if (recover && prefix.startsWith(clockOpening)) return "clock";
    if (headers.some(header => prefix.startsWith(header))) return "explicit";
    if (ambiguousHeaders.some(header => prefix.startsWith(header))) return "ambiguous";
    if (transcriptOpenings.some(header => prefix.startsWith(header))) return "transcript";
    return null;
}

function afterStatus(suffix: string, mode: StatusRegionMode | undefined): string | null {
    const custom = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
    if (mode === "off") return !custom && !/^\[(?:好感度|占有欲|焦虑值|内心)[：:\]]/.test(suffix) ? suffix : null;
    if (mode !== "native" && custom?.[1].trim()) return suffix.slice(custom[0].length);
    if (mode === "custom") return null;
    const native = /^(?:\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\s*\][ \t]*){3}\s*\[内心\]([\s\S]*?)\[\/内心\]/.exec(suffix);
    if (!native?.[1].trim() || new Set(native[0].match(/好感度(?=\s*[:：])|占有欲(?=\s*[:：])|焦虑值(?=\s*[:：])/g)).size !== 3) return null;
    return suffix.slice(native[0].length);
}

function matchesStatusContract(suffix: string, mode: StatusRegionMode | undefined, visible = false): boolean {
    const body = afterStatus(suffix, mode);
    return body !== null && (visible ? hasVisibleLead(body) : !!body.trim());
}

// Only when trying to prove a mixed transcript's formal suffix. Normal
// action-only and native structured tool replies never pass through this gate.
function hasVisibleLead(body: string): boolean {
    for (const line of body.split(/\r?\n/)) {
        if (!line.trim()) continue;
        if (/^(?: {4}| {0,3}\t)/.test(line)) return false;
        const trimmed = line.trimStart();
        // Quoted text can introduce the actual bubble, inline or on the next row.
        const lead = trimmed.replace(/^\[引用[:：][^\]\n]+\]\s*/, "");
        if (!lead) continue;
        if (/^\[(?:表情包|照片|图片|语音)[:：][^\]\n]+\]/.test(lead)) return true;
        return !/^[\[<>`~]/.test(lead);
    }
    return false;
}

// Group replies start with speaker blocks, not one shared private-chat status panel.
// Only validate: don't rewrite, split, or infer the speaker from a fallback.
function matchesGroupReply(text: string, speakers: readonly string[], visible = false): boolean {
    const roster = new Set(speakers);
    const blocks = [...text.matchAll(/^\[([^\]\n]{1,32})\]:/gm)];
    return blocks.length > 0 && blocks[0].index === 0 && blocks.every((block, i) => {
        if (!roster.has(block[1].trim())) return false;
        const body = text.slice(block.index! + block[0].length, blocks[i + 1]?.index).trim();
        // A status-only block is not evidence of dialogue. Unknown or incomplete
        // panels remain eligible for ordinary group editing, never auto-splitting.
        if (/^\[(?:状态栏|内心|好感度[:：]|占有欲[:：]|焦虑值[:：])/.test(body)) {
            return matchesStatusContract(body, undefined, visible);
        }
        return visible ? hasVisibleLead(body) : Boolean(body);
    });
}

// Structural evidence, not a list of possible opening sentences. Classify only a
// short planning heading (not a substring inside dialogue or a fenced example).
function planningHeading(line: string) {
    return line.trim().replace(/^(?:#{1,6}|[-*]|\d+[.、)])\s*/, "").replace(/[【】*]/g, "");
}
const ruleHeading = /^(?:(?:先|再|逐项)?(?:检查|核对|确认|遵循|梳理).{0,10}(?:输出格式|格式要求|状态栏字段|输出规则)|(?:需要注意的|注意)(?:规则|格式))\s*[:：]$/;
const composeHeading = /^(?:(?:先|再|来|现在|开始)?(?:构思|组织|拟定|草拟|设计|规划).{0,8}(?:正文|聊天内容|状态栏内容|消息|回复|气泡)(?:草稿|内容|措辞)?|(?:回复|正文|消息)草稿)\s*[:：（(]/;
const auditLine = /(?:数一下|计(?:算|数)|核对|统计|检查).{0,22}(?:字数|字符数|字符长度)|(?:字数|字符数|字符长度)\s*[:：=]\s*\d+|^\d+[.、)]\s*.{1,70}(?:\d+|[一二三四五六七八九十]+)\s*(?:个字|字符)/i;
// Evidence must refer to this generation, not just state the name of a field.
const observedTime = /^(?:.{0,12})?(?:系统|当前|本轮|当地).{0,5}时间\s*[:：为是]\s*(?:\d|[零〇一二三四五六七八九十]+[年月点时]|(?:今[天晚晨]|昨[天晚]|[早晚]上|[上中下]午|凌晨))/;
// A short clock label at the beginning of a turn, not e.g. a document's
// discovery timestamp. Known legacy context cues keep their existing grammar.
const leadingClock = /^(?:现(?:在)?|当前(?:系统)?|本轮(?:系统)?|系统|当地|软件显示当前)时间\s*[:：为是]\s*\d/;
const datedClock = /\d{4}(?:年\d{1,2}月\d{1,2}日|[-/]\d{1,2}[-/]\d{1,2})\s*\d{1,2}[:：]\d{2}/;
// Time Letters supplies both a narrative/display clock and an earlier
// commitment clock. A model may repeat these exact protocol fields inside
// its own review, regardless of how that review opens or phrases the handoff.
// Both dated rows are required; a mere clock or an ordinary chat about a
// promise is not evidence. This is used ONLY with a fully rehearsed reply.
function hasPlannedTaskProvenance(text:string):boolean {
    const firstPanel=text.search(/^\[状态栏\]\s*$/m);
    const prefix=firstPanel<0?text:text.slice(0,firstPanel);
    const literals=chatLiteralRegions(maskFaceBackticks(prefix));
    const rows=[...prefix.matchAll(/[^\n]+/g)].filter(m=>!literals.some(r=>r.start<=m.index!&&m.index!<r.end)).map(m=>planningHeading(m[0]));
    return rows.some(row=>/叙事时间.{0,10}显示时间|显示时间.{0,10}叙事时间/.test(row)) && rows.some(row=>/^["“]?(?:本次|本轮).{0,32}(?:叙事时间|显示时间).{0,16}[:：]/.test(row)&&datedClock.test(row)) &&
        rows.some(row=>/^(?:原定|此前).{0,34}(?:约定|时间).{0,36}[:：]/.test(row)&&datedClock.test(row));
}
const priorTurnHeading = /^(?:上一(?:轮|条(?:消息)?)|(?:对方|用户|角色)(?:最后|最近|刚才|本轮)?(?:几条)?(?:消息|回复|发言)).{0,120}[:：]$/;
const messageTime = /^(?:.{0,8})?(?:对方|用户|角色|上[一条轮]|最后).{0,10}消息时间\s*[:：为是]\s*(?:\d|[零〇一二三四五六七八九十]+[年月点时]|(?:今[天晚晨]|昨[天晚]|[早晚]上|[上中下]午|凌晨))/;
const messageTimeList = /^(?:对方|用户|角色|上[一条轮]|最后).{0,10}消息时间\s*[:：]$/;
const timeEntry = /(?:^|[^\d])(?:[01]?\d|2[0-3])(?:[:：][0-5]\d(?!\d)|时[0-5]?\d分)/;
const currentTask = /^(?:.{0,8})?(?:本轮|当前)(?:的)?(?:任务|目标)\s*(?:是|为|[:：])\s*.{0,24}(?:生成|回复|回应|主动联系|继续对话)/;
const numberedChunk = /^chunk\s+(\d+)(?:\s*[（(][^）)\r\n]{1,32}[）)])?\s*[:：]$/i;
// A dispatch can follow a review sentence on the same line. This more
// permissive boundary is ONLY eligible with exact, independently fenced
// rehearsals of the whole formal answer.
function rehearsalDispatch(line: string): boolean {
    const clause = line.trim().replace(/[。.!！:：]$/, "").split(/[。！？!?]/).pop()?.trim() || "";
    return /^(?:(?:立即|马上|现在|接下来|开始|连续)\s*)*(?:调用|执行)\s*[`'"]?append_chunk[`'"]?(?:\s*工具)?$/i.test(clause)
        || sequencedAppend.test(line);
}

/** Additional user-addressed instructional wrappers in a planned review.
 * They are ordinary text, not the model preparing its own dispatch. */
function userInstructionalWrapper(heading:string):boolean {
    return /^(?:以下|下面|这里|这是|这段|我).{0,40}(?:错误日志|调试记录|聊天备份|原始日志|排查日志|运行日志|历史回复|原始回复).{0,35}(?:请看|给你|解释|供你|复制|原样|留档|核对|如下|[：:])/.test(heading)
        || /^你(?:可以|只需|需要|应该|应当|先).{0,60}(?:格式|模板|示例|例子|接口|代码|步骤).{0,35}(?:保存|复制|照着|照做|使用|填写|执行|尝试)/.test(heading)
        || /^(?:这是|以下|下面).{0,30}(?:给你|供你).{0,35}(?:格式|模板|示例|例子|样例|教程)/.test(heading)
        // Explicitly identifying the passage AS a demonstration or source
        // record is different from merely referring to teaching/logs in
        // a character's dialogue or a model's review of the current turn.
        || /^(?:这(?:一)?段|以下(?:内容)?|下面(?:内容)?)(?:(?:仅|只)(?:是|作)|是|为|属于).{0,20}(?:教程|教学|演示|示例|插件日志|原始日志|引用原文)(?=[。，,；;：:！？!?\s]|$)/.test(heading)
        || /^(?:以下|下面)(?:的)?(?:原始内容|原文|日志|原始回复)(?:请你|供你)(?:逐段|逐条)?(?:核对|检查|阅读|参考)/.test(heading);
}

const roleTask = /^(?:本轮|当前)(?:的)?任务\s*(?:是|为|[:：])\s*角色主动联系任务/;
const currentClock = /^(?:时间|(?:本轮|当前|系统|当地)(?:系统)?时间|(?:current|local|system)\s+time)\s*[:：]\s*\d/i;
const elapsedClock = /^(?:time\s+since\s+(?:the\s+)?(?:baseline|last)\s+message|距离(?:计时)?基准消息)[^:：\n]*(?:\([^\n]*?\))?\s*[:：]\s*\d/i;
const splitRules = /^(?:硬规则|(?:检查|核对).{0,10}(?:状态栏要求|正文分条))\s*[:：]$|^(?:let['’]s\s+)?(?:carefully\s+|double\s+)?(?:check|verify|review)\s+(?:all\s+)?(?:constraints|rules|(?:the\s+)?contract)\b/i;
const splitAudit = /\b(?:(?:check|measure|count|calculate|verify)\b.{0,30}\b(?:chunk\s+(?:sizes?|lengths?)|characters?|character\s+counts?))\b/i;
// Require a dedicated self-review opening in the split-rehearsal grammar.
// An otherwise identical schedule/example addressed to the user is not a
// transcript solely because it contains a clock and repeated chunks.
const metaReviewOpening = /^(?:(?:重新|先|再)?(?:重看|回看|检查|核对|审阅|梳理)(?:当前|本轮|之前的?)?(?:指令|上下文|历史(?:记录)?)(?:和|与|及)?(?:指令|上下文|历史(?:记录)?)?|(?:i see[.!]\s*)?(?:look(?:\s+closely)?(?:\s+at)?|review|check|reread)\s+(?:the\s+)?(?:history|context|instructions))\s*[:：.!。]?$/i;
function turnCues(line: string): number {
    // Only an actual dedicated context statement, not a time appended to conversation.
    const lead = line.split(/[。！？!?;；]/, 1)[0];
    return ((observedTime.test(lead) || leadingClock.test(lead)) ? 1 : 0) | (messageTime.test(lead) ? 2 : 0) | (currentTask.test(lead) ? 4 : 0);
}
// A stated tutorial/example or a quoted document is content, not a hand-off.
const teachingOpening = /教程|文档|教学|演示|示例|样例|范例|举个例|格式说明|接口说明|说明书|代码评审|写作练习|供.{0,5}参考|^你.{0,8}问.{0,22}(?:怎么|如何|怎样|流程|做法|步骤)|^(?:引用|[>「“])|\b(?:example|documentation|tutorial)\b/i;
// Directly addressed explanations are ordinary content even if the text
// also includes a clock and fully rehearsed chunks. Unlike teachingOpening,
// this does not reject a planning transcript merely for mentioning examples.
const directTeaching = /^(?:(?:下面|接下来|现在)?\s*(?:我)?(?:给你|为你|向你).{0,60}(?:教程|演示|接口说明|用法)|你(?:刚才|之前)?(?:问|想看|想要|想知道).{0,60}(?:怎么|如何|教程|演示|接口说明|用法))/;
// A generic "final reply" heading is also common in real tutorials. Only
// trust it for unknown openings if both the actual panel and a substantial
// dialogue line were rehearsed together, inside a previous draft block.
function echoesDraftedAnswer(suffix: string, drafts: readonly string[]): boolean {
    const normalize = (s: string) => s.trim().replace(/\s+/g, " ");
    const status = /(?:^|^\[[^\]\n]{1,32}\]:\s*)(\[状态栏\][\s\S]*?\[\/状态栏\]|(?:\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\]\s*){3}\[内心\][\s\S]*?\[\/内心\])/.exec(suffix);
    if (!status) return false;
    const panel = normalize(status[1]);
    const readLines = (s: string) => s.split(/\r?\n/).map(normalize);
    const dialogue = new Set(readLines(suffix.slice(status[0].length)).filter(line => !line.startsWith("[") && line.length >= 4));
    return drafts.some(draft => {
        if (!normalize(draft).includes(panel)) return false;
        return readLines(draft).some(line => dialogue.has(line));
    });
}

/** Numbered rehearsals may contain raw multiline text, a fenced draft, or
 * escaped strings interleaved with field-count calculations. Compare
 * normalized copies in sequence, never rewrite the answer.
 * Both independent chunks must match, so a blank template, casual discussion
 * about append_chunk, or a merely duplicated status block cannot qualify. */
function echoesNumberedChunks(suffix: string, text: string, starts: readonly { id: number; start: number; end: number }[], before: number): boolean {
    const status = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
    if (!status) return false;
    const rows = status[1].trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const values = rows.filter(line => /^[^=：:\n]+\s*[=：:]\s*\S+/.test(line));
    if (values.length < 2 || rows.some(line => /^[^=：:\n]+\s*[=：:]\s*$/.test(line))) return false;
    const body = suffix.slice(status[0].length);
    const dialogue = new Set(body.trim().split(/\r?\n/).map(s => s.trim()).filter(s => /^[^\[<>`~]/.test(s) && s.length >= 4));
    if (dialogue.size < 2) return false;
    const unfold = (s: string) => s.replace(/\\r\\n|\\n|\r\n/g, "\n");
    const normalize = (s: string) => unfold(s).trim().replace(/\s+/g, " ");
    const chunks = starts.filter(c => c.start < before);
    const content = (i: number) => unfold(text.slice(chunks[i].end, chunks[i + 1]?.start ?? before));
    const fields = ["[状态栏]", ...rows, "[/状态栏]"];
    const panelMatches = (s: string) => {
        let at = 0;
        for (const field of fields) {
            let matched = false;
            for (let next = s.indexOf(field, at); next >= 0; next = s.indexOf(field, next + field.length)) {
                const preceding = s.slice(Math.max(s.lastIndexOf("\n", next - 1) + 1, 0), next);
                const following = s.slice(next + field.length);
                // Match a complete row in a draft or a complete quoted row
                // used to count characters, never a prefix of a longer value.
                if (/^[ \t\x60"']*$/.test(preceding) && /^(?:[ \t]*(?:\n|$)|[\x60"']+(?=[ \t]*(?:\(|\n|$)))/.test(following)) {
                    at = next + field.length;
                    matched = true;
                    break;
                }
            }
            if (!matched) return false;
        }
        return true;
    };
    const chat = normalize(body);
    return chunks.some((c, i) => panelMatches(content(i)) && chunks.some((d, j) =>
        j > i && d.id > c.id && normalize(content(j)).includes(chat)));
}

/** A counted rehearsal may list each exact row separately instead of a
 * fenced block. Retain source ordering and explicit delimiters. One prose
 * field can be polished after the count, but every field name and all
 * dialogue rows must still correspond. Numeric fields are never inferred. */
function echoesCountedRehearsal(suffix:string,prefix:string):boolean {
    const panel=/^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
    if(!panel)return false;
    const fields=panel[1].trim().split(/\r?\n/).map(row=>row.trim()).filter(Boolean);
    const fieldName=(row:string)=>/^([^=：:\n]+?)\s*[=：:]\s*\S/.exec(row)?.[1].trim();
    const names=fields.map(fieldName);
    if(fields.length<4||names.some(name=>!name)||new Set(names).size!==fields.length)return false;
    const body=suffix.slice(panel[0].length).trim().split(/\r?\n/).map(row=>row.trim()).filter(Boolean);
    if(body.length<2||!hasVisibleLead(body.join("\n")))return false;
    const literal=chatLiteralRegions(maskFaceBackticks(prefix)).filter(r=>r.kind==="fence"||r.kind==="html");
    const rows=[...prefix.matchAll(/[^\n]*\n|[^\n]+$/g)].map(m=>literal.some(r=>r.start<=m.index!&&m.index!<r.end)?"":m[0].replace(/\r?\n$/,""));
    const quoted=(line:string)=>{
        const match=/^\s*(?:(\d+)[.、)]\s*)?`(.+)`(?:\s*[（(]\s*(?:约)?\d+\s*(?:个)?(?:字|字符)?\s*[）)])?\s*$/.exec(line);
        return match?{number:match[1]?Number(match[1]):null,value:match[2],count:/[（(]\s*(?:约)?\d+\s*(?:个)?(?:字|字符)\s*[）)]\s*$/.test(line)}:null;
    };
    // Bounded edit distance for exactly one revised longer prose row.
    // No substitutions of an entirely different short field or number.
    const smallRevision=(a:string,b:string)=>{
        if(Math.min(a.length,b.length)<24||Math.max(a.length,b.length)>2048)return false;
        const allowed=Math.min(24,Math.floor(Math.max(a.length,b.length)*0.15));
        if(Math.abs(a.length-b.length)>allowed)return false;
        let prev=Array.from({length:b.length+1},(_,i)=>i);
        for(let i=1;i<=a.length;i++){
            const next=[i];let min=i;
            for(let j=1;j<=b.length;j++){next[j]=Math.min(prev[j]+1,next[j-1]+1,prev[j-1]+Number(a[i-1]!==b[j-1]));min=Math.min(min,next[j]);}
            if(min>allowed)return false;prev=next;
        }
        return prev[b.length]<=allowed;
    };
    for(let i=0;i<rows.length;i++){
        if(quoted(rows[i])?.value!=="[状态栏]")continue;
        const audited=rows.slice(i+1,i+1+fields.length).map(quoted);
        if(quoted(rows[i+1+fields.length]||"")?.value!=="[/状态栏]"||audited.length!==fields.length)continue;
        let changed=0;
        if(!audited.every((row,j)=>row&&row.number===null&&fieldName(row.value)===names[j]&&
            (row.value===fields[j]||(++changed===1&&smallRevision(row.value,fields[j])))))continue;
        for(let k=i+fields.length+2;k<=rows.length-body.length;k++){
            const list=rows.slice(k,k+body.length).map(quoted);
            if(list.every((row,j)=>row?.number===j+1&&row.value===body[j])&&list.filter(row=>row?.count).length>=Math.ceil(body.length/2))return true;
        }
    }
    return false;
}

function finalReply(text: string, kind: NonNullable<ReturnType<typeof openingKind>> | "structural", statusMode?: StatusRegionMode, groupSpeakers?: readonly string[], trustedScheduledReview=false): { suffix?: string; prefix?: string; sawDraftStructure: boolean } {
    const transcript = kind === "transcript" || kind === "clock" || kind === "structural";
    const expandedGrammar = kind === "clock" || kind === "structural" || !!groupSpeakers;
    const lines = text.match(/[^\n]*\n|[^\n]+$/g) || []; // Keep original offsets, including CRLF.
    let offset = 0;
    let sawTask = kind !== "clock" || !!groupSpeakers;
    const candidates: Array<{ start: number; end: number; drafted: boolean; needsEcho: boolean; numberedEcho: boolean; exactEcho: boolean; taskRehearsal: boolean }> = [];
    const fencedDrafts: Array<{ start: number; end: number }> = [];
    const structural = kind === "structural";
    const firstHeading = text.trimStart().split(/\r?\n/, 1)[0];
    const canUseNumbered = structural && !groupSpeakers && statusMode === "custom" &&
        (metaReviewOpening.test(firstHeading) || openingKind(normalizedPrefix(firstHeading), true) !== null);
    const canUseExactRehearsal = structural && !groupSpeakers && statusMode === "custom" &&
        leadingClock.test(firstHeading) && datedClock.test(firstHeading);
    const canUseTaskRehearsal = trustedScheduledReview && structural && !groupSpeakers && statusMode === "custom" && hasPlannedTaskProvenance(text);
    const literals = chatLiteralRegions((canUseNumbered || canUseExactRehearsal || canUseTaskRehearsal) &&
        text.split(/\r?\n/).some(line => numberedChunk.test(line.trim())) ? maskFaceBackticks(text) : text);
    const rehearsals: Array<{ id: number; content: string; end: number }> = [];
    let rehearsalLabel: { id: number; end: number } | undefined;
    let recapRows: number | null = null, sawRecap = false, sawTeachingIntro = false, sawDirectTeaching = false, legacyTeachingBlocked = false;
    const normalizeRehearsal = (s: string) => s.replace(/\r\n/g, "\n").trim();
    const exactRehearsal = (suffix: string, before: number) => {
        const panel = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
        if (!panel) return false;
        const fields = panel[1].trim().split(/\r?\n/).filter(row => row.trim());
        if (fields.length < 2 || fields.some(row => !/^[^=：:\n]+[=：:]\s*\S/.test(row))) return false;
        const body = suffix.slice(panel[0].length);
        if (!hasVisibleLead(body)) return false;
        const first = normalizeRehearsal(panel[0]), second = normalizeRehearsal(body);
        return rehearsals.some((a, i) => a.end <= before && a.content === first &&
            rehearsals.slice(i + 1).some(b => b.id > a.id && b.end <= before && b.content === second));
    };
    const chunkStarts: Array<{ id: number; start: number; end: number }> = [];
    let sawRoleTask = false, sawCurrentClock = false, sawElapsedClock = false, sawSplitRules = false, sawSplitAudit = false;
    let literalIndex = 0;
    let sawChecklist = false;
    let sawComposition = false;
    let timedRows: number | null = null;
    let contextCues = 0, sawAudit = false, sawDraftFence = false;
    const corroborated = () => {
        // Bare text has no independently verifiable envelope. Demand all three
        // planning signals in that mode; active-turn provenance is required in every mode.
        if (!contextCues) return false;
        return !groupSpeakers && statusMode === "off" ? sawAudit && sawDraftFence : sawAudit || sawDraftFence;
    };
    if (structural && teachingOpening.test(text.trimStart().slice(0, 160).split(/\r?\n/, 1)[0])) return { sawDraftStructure: false };

    for (const line of lines) {
        const start = offset;
        offset += line.length;
        const trimmed = line.trim();
        while (literalIndex < literals.length && literals[literalIndex].end <= start) literalIndex++;
        const first = start + Math.max(0, line.search(/\S/));
        const literal = literals[literalIndex];
        if (literal && literal.start <= first && first < literal.end) {
            timedRows = null;
            if (literal.kind === "fence" && literal.start === start && literal.closed
                && /^(?:text|txt|plaintext|md|markdown)?$/i.test(literal.info || "")) {
                if (sawComposition) {
                    sawDraftFence = true;
                    if (structural) fencedDrafts.push(literal);
                }
                if ((canUseNumbered || canUseExactRehearsal || canUseTaskRehearsal) && rehearsalLabel &&
                    !text.slice(rehearsalLabel.end, start).trim()) {
                    const fenceLines = text.slice(literal.start, literal.end).split(/\r?\n/);
                    rehearsals.push({ id: rehearsalLabel.id, content: normalizeRehearsal(fenceLines.slice(1, -1).join("\n")), end: literal.end });
                }
                rehearsalLabel = undefined;
            }
            continue;
        }
        if (/^(?: {4}| {0,3}\t|\s*>)/.test(line)) { timedRows = null; continue; }
        // Text inside an inline example can't provide turn provenance. For a
        // handoff use the source line, so a real command can backtick its tool name.
        let outside = "", pos = start;
        for (let i = literalIndex; i < literals.length && literals[i].start < offset; i++) {
            const span = literals[i];
            if (span.end <= pos) continue;
            outside += text.slice(pos, Math.max(pos, span.start)) + " ";
            pos = Math.min(offset, span.end);
        }
        outside += text.slice(pos, offset);
        const heading = planningHeading(outside);
        if (structural) {
            if (!sawChecklist && !sawComposition && !contextCues &&
                !(canUseNumbered && sawCurrentClock && (sawRoleTask || sawElapsedClock)) && teachingOpening.test(heading.slice(0, 160))) {
                if (!canUseTaskRehearsal) return { sawDraftStructure: false };
                // The legacy classifier would have stopped here. Continue
                // solely to check the independently verified planned reply;
                // never revive an otherwise rejected legacy proof.
                legacyTeachingBlocked = true;
            }
            if(canUseTaskRehearsal&&(directTeaching.test(heading)||userInstructionalWrapper(heading)))sawDirectTeaching=true;
            contextCues |= turnCues(heading);
            if (messageTimeList.test(heading)) timedRows = 0;
            else if (timedRows !== null && trimmed) {
                if (!timeEntry.test(heading.slice(0, 65))) timedRows = null;
                else if (++timedRows >= 2) { contextCues |= 2; timedRows = null; }
            }
            sawAudit ||= auditLine.test(heading);
            if (canUseExactRehearsal && trimmed) {
                // Clock alone could be a worked example. Require a separate
                // recap of the current conversation or the existing task/time
                // provenance. A teaching preface is never a draft boundary.
                if (directTeaching.test(heading) || (!sawRecap && !sawAudit && teachingOpening.test(heading))) sawTeachingIntro = true;
                if (priorTurnHeading.test(heading)) recapRows = 0;
                else if (recapRows !== null) {
                    if (!/^\s*\d+[.、)]\s*\S/.test(line)) recapRows = null;
                    else if (++recapRows >= 2) { sawRecap = true; recapRows = null; }
                }
            }
            if ((canUseNumbered || canUseExactRehearsal || canUseTaskRehearsal) && trimmed) {
                const label = numberedChunk.exec(heading);
                rehearsalLabel = label ? { id: Number(label[1]), end: offset } : undefined;
            }
            if (canUseNumbered) {
                sawRoleTask ||= roleTask.test(heading);
                sawCurrentClock ||= currentClock.test(heading);
                sawElapsedClock ||= elapsedClock.test(heading);
                sawSplitRules ||= splitRules.test(heading);
                sawSplitAudit ||= splitAudit.test(heading);
                const chunk = numberedChunk.exec(heading);
                if (chunk) chunkStarts.push({ id: Number(chunk[1]), start, end: offset });
            }
        }
        sawTask ||= taskDeclaration.test(outside);
        const dispatch = (expandedGrammar && clockAppend.test(trimmed)) || beginAppend.test(trimmed) || executeAppend.test(trimmed) || describeAppend.test(trimmed.replace(/^[-*] +/, ""));
        const sequenced = canUseNumbered && sequencedAppend.test(trimmed);
        const rehearsalBoundary = canUseExactRehearsal && rehearsalDispatch(trimmed);
        // For a verified time-plan review, the terminal panel's immediate
        // dispatch mention is a candidate, not proof by wording. The complete
        // preceding rehearsal must independently establish the actual boundary.
        const taskRehearsal = canUseTaskRehearsal && sawAudit && !sawDirectTeaching && positiveRehearsalDispatch(trimmed)
            && /^\[状态栏\]/.test(text.slice(offset).trimStart());
        if (sequenced || dispatch || rehearsalBoundary || taskRehearsal || replyLabel.test(trimmed)) {
            const weak = structural && replyLabel.test(trimmed);
            // A lone clock is easily copied into an example. Without two kinds of
            // turn-specific provenance, require exact rehearsal of panel + dialogue.
            const twoCues = (contextCues & (contextCues - 1)) !== 0;
            const needsEcho = weak || (structural && !twoCues);
            const oldProof = (dispatch || replyLabel.test(trimmed)) && !sequenced && (!weak || (contextCues !== 0 && sawAudit)) && sawTask && sawChecklist && sawComposition && (!structural || corroborated());
            const numberedEcho = !oldProof && canUseNumbered && (sequenced || dispatch) &&
                sawCurrentClock && (sawRoleTask || sawElapsedClock) && (sawChecklist || sawSplitRules) &&
                (sawAudit || sawSplitAudit) && chunkStarts.length >= 2;
            const exactEcho = rehearsals.length >= 2 && ((rehearsalBoundary && !!(contextCues & 1) && !sawTeachingIntro
                && (sawRecap || twoCues) && sawAudit) || numberedEcho);
            const drafted = oldProof || numberedEcho;
            candidates.push({ start, end: offset, needsEcho: !numberedEcho && needsEcho, numberedEcho, exactEcho, drafted, taskRehearsal });
        }
        sawChecklist ||= (structural && ruleHeading.test(heading)) || checklistHeading.test(outside) || (expandedGrammar && clockChecklist.test(outside.trim()));
        sawComposition ||= (structural && composeHeading.test(heading)) || compositionHeading.test(outside) || (expandedGrammar && (clockComposition.test(outside.trim()) || chunkCount.test(outside.trim())));
    }

    // Never use an arbitrary final status block: a transcript often includes a
    // complete draft status and draft dialogue. Require an explicit transition.
    // For descriptive openings, also require a preceding checklist and draft,
    // and a following, standalone, complete status block plus dialogue.
    const sawDraftStructure = !legacyTeachingBlocked && sawTask && sawChecklist && sawComposition;
    // A second top-level hand-off makes the first suffix unsafe, even if the second has no body.
    if (((structural || groupSpeakers) && candidates.length !== 1) || (kind === "clock" && candidates.filter(c => c.drafted).length !== 1)) return { sawDraftStructure };
    const valid = candidates.flatMap(({ start, end, drafted, needsEcho, numberedEcho, exactEcho, taskRehearsal }) => {
        if (transcript && !drafted && !exactEcho && !taskRehearsal) return [];
        const rawBody = text.slice(end);
        const body = expandedGrammar ? rawBody : rawBody.replace(/\r\n/g, "\n"); // Legacy paths normalized line endings.
        const firstLine = body.split(/\r?\n/).find(line => line.trim());
        if (!firstLine || /^(?: {4}| {0,3}\t|\s*>)/.test(firstLine) || (structural && /^\s*(?:\x60{3}|~{3})/.test(firstLine))) return [];
        const suffix = body.trim();
        // Validate the display form but return the exact source suffix. Provider
        // output with a standalone legacy timestamp should behave like the SSE path.
        const check = structural && /^[（(]/.test(suffix) ? stripHallucinatedTimestamps(suffix).trimStart() : suffix;
        if (!check || openingKind(normalizedPrefix(check), kind === "clock")) return [];
        if (structural && !groupSpeakers) {
            if (statusMode === "off" && /^\[(?:状态栏\]|(?:好感度|占有欲|焦虑值)[:：]|内心\])/.test(check)) return [];
            if (check.startsWith("[状态栏]") && check.indexOf("[状态栏]", 5) !== -1) return [];
        }
        const proveVisible = structural || kind === "clock";
        if (groupSpeakers ? !matchesGroupReply(check, groupSpeakers, proveVisible) : transcript && !matchesStatusContract(check, statusMode, proveVisible)) return [];
        const taskMatch = taskRehearsal && (exactRehearsal(check,start)||echoesCountedRehearsal(check,text.slice(0,start)));
        if(legacyTeachingBlocked&&!taskMatch)return [];
        const exactMatch = exactEcho && exactRehearsal(check, start);
        if (!exactMatch && !taskMatch) {
            if (transcript && !drafted) return [];
            if (needsEcho && !echoesDraftedAnswer(check, fencedDrafts.filter(d => d.end <= start).map(d => text.slice(d.start, d.end)))) return [];
            if (numberedEcho && !echoesNumberedChunks(check, text, chunkStarts, start)) return [];
        }
        return [{ suffix, prefix: text.slice(0, taskMatch ? end : start) }];
    });
    return { ...(valid.length === 1 && valid[0]), sawDraftStructure };
}

const liveChatClock = /^(?:(?:当前|本轮|本次)(?:的)?(?:系统|当地|软件|真实)?|系统|当地|软件显示当前|现在)(?:的)?\s*时间\s*(?:为|是|[:：])|^(?:(?:the\s+)?(?:current|local|system)\s+(?:system\s+|local\s+)?time|time\s+now)\s*(?:is\b|[:：])/i;
const recentChatClock = /^(?:(?:上(?:一|次|次的|回|条|轮)|此前|最近|最后).{0,16}(?:消息|回复|回应|发言)|(?:对方|用户|角色|模型|助手).{0,16}(?:最近|刚才|最后|上一次|上一条|上一轮).{0,8}(?:消息|回复|回应|发言))(?:的)?\s*时间\s*(?:为|是|[:：])|^(?:(?:the\s+)?(?:previous|last)\s+(?:(?:assistant|user|character|model)(?:'s)?\s+)?(?:reply|message|response)(?:\s+(?:time|timestamp))?)\s*(?:was(?:\s+at)?\b|[:：])/i;
const preflightRules = /^(?:需要注意的(?:规则|约束|输出格式)|(?:先|再)?核对状态栏字段)\s*(?:[:：。.!！]|$)|^(?:(?:output\s+)?(?:rules|constraints|requirements)\s*[:：]|(?:check|review|verify)\s+(?:the\s+)?(?:status\s+(?:bar|panel)\s+fields|output\s+(?:format|rules|constraints))\b)/i;
const preflightComposition = /^(?:(?:拟定|草拟|构思|起草|组织|编排|计划)(?:实际|聊天|角色|发送的|给对方的|最终){0,3}(?:正文|回复|消息|内容|对话)|(?:聊天|正文|消息|回复)草稿)\s*[:：]|^(?:draft(?:ing)?\s+(?:(?:the|a|my)\s+)?(?:chat\s+)?(?:reply|response|message|dialogue)|(?:reply|response|message)\s+draft)\s*[:：]/i;
const preflightHandoff = /^(?:(?:这里是\s*|这是\s*|(?:现在|接下来)\s*(?:发送|输出|给出)\s*)?(?:最终|正式|实际)(?:的)?(?:回复|回答|输出|消息|正文)|(?:here(?:'s|\s+is)\s+the\s+)?(?:final|actual)\s+(?:answer|response|reply|message))\s*[:：][ \t]*(.*)$/i;
const informalHandoff = /^(?:(?:好|好的|好了)[，,]\s*)?(?:现在|接下来)?\s*(?:就|直接|只)?(?:发(?:送)?|回复|输出)(?:这(?:一)?(?:句|条|版)|给(?:用户|对方))?\s*[:：][ \t]*(.*)$/;
const selfReviewLead = /^(?:(?:我)?(?:得|要|应当|应该|需要|必须|可以|先|让我|先来|来|再|重新|接下来|现在|好[，,]?|嗯[，,]?)?\s*(?:先)?(?:查(?:看|阅|一下)|回顾|复盘|确认|过一遍|核对|检查|梳理|分析|考虑|想一下|思考|推理|审阅|读|重看|回看).{0,30}(?:上下文|语境|时间|状态栏|角色状态|提示词|指令|这轮|本轮|输出格式)|(?:思考|推理|分析)过程\s*[:：]|(?:let\s+me|let['’]s|first\b|(?:i\s+)?(?:need|should|must)\s+to)\s*.{0,38}\b(?:review|check|look at|analy[sz]e|consider|think|reason|context|instructions)|(?:review|check|analy[sz]e|consider)\s+(?:the\s+)?(?:current\s+)?(?:context|instructions|time)\b)/i;
const possibleReviewPrologue = /^(?:我(?:想先|需要|得|应该|要先|先)|先(?:把|想|看|重|考)|(?:let\s+me|let['’]s|first\b|i\s+(?:need|should|must)\s+to)\b)/i;
const thinkingTags = ["think", "thinking", "thought", "reasoning", "思考", "思考过程", "推理过程"];
const nativeFields = /(?:^|\n)((?:\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\s*\][ \t]*){3}\s*)$/;

function incompleteNativeEnvelope(text: string): boolean {
    let rest = text;
    const names = ["[好感度", "[占有欲", "[焦虑值"];
    for (let i = 0; i < names.length; i++) {
        const tag = /^\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\s*\][ \t]*/.exec(rest);
        if (!tag) return names.some(name => name.startsWith(rest) || (rest.startsWith(name) && !/[\]\r\n]/.test(rest)));
        rest = rest.slice(tag[0].length);
    }
    rest = rest.trimStart();
    return "[内心]".startsWith(rest) || (rest.startsWith("[内心]") && !rest.includes("[/内心]"));
}

function startsPreflight(line: string): boolean {
    const heading = planningHeading(line);
    return !!(openingKind(normalizedPrefix(line), true) || liveChatClock.test(heading) || recentChatClock.test(heading)
        || metaReviewOpening.test(heading) || selfReviewLead.test(heading)
        || (possibleReviewPrologue.test(heading) && /^.{0,90}(?:检查|查看|梳理|分析|重看|核对)(?:当前|本轮|之前的?)?(?:上下文|语境|提示词|指令|状态栏|输出格式)/.test(heading)));
}

function waitingForReviewLead(text: string, ordinaryLimit: number): boolean {
    if (/[\r\n。！？.!?]/.test(text)) return false;
    return text.length < (possibleReviewPrologue.test(text) ? 96 : ordinaryLimit);
}

function possibleThinkingStart(text: string): boolean {
    if (!text.startsWith("<")) return false;
    const lower = text.toLowerCase();
    return thinkingTags.some(tag => `<${tag}>`.startsWith(lower) || lower.startsWith(`<${tag}>`));
}

function inspectExplicitThinking(text: string, mode?: StatusRegionMode): { suffix?: string; draft: string } | undefined {
    const body = mode === "off" ? null : afterStatus(text.trimStart(), mode);
    const lead = (body ?? text).trimStart();
    if (!possibleThinkingStart(lead)) return undefined;
    const opener = thinkingTags.map(tag => `<${tag}>`).find(tag => lead.toLowerCase().startsWith(tag));
    if (!opener) return undefined;
    const at = text.length - lead.length;
    const indent = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    if (/^(?: {4}| {0,3}\t)/.test(indent)) return undefined;
    const literals = chatLiteralRegions(maskFaceBackticks(text), thinkingTags);
    const span = literals.find(region => region.kind === "html" && region.start === at);
    const closing = `</${opener.slice(1)}`;
    if (!span?.closed || text.slice(span.end - closing.length, span.end).toLowerCase() !== closing) return { draft: text };
    const suffix = text.slice(span.end).trim();
    if (!suffix || possibleThinkingStart(suffix)) return { draft: text };
    const envelope = body !== null && afterStatus(suffix, mode) === null ? text.slice(0, text.length - body.length) + "\n" : "";
    return { draft: text.slice(at + opener.length, span.end - closing.length), suffix: envelope + suffix };
}

/** A model sometimes reviews the live and prior-turn clocks, the output
 * rules and a separate draft in the same content field. Each cue must be
 * an unquoted top-level row, in generation order. A lone time, status card,
 * or final-answer label can also occur in normal conversation. */
function inspectChatPreflight(text: string, mode?: StatusRegionMode, fields?: readonly string[]): { suffix?: string; draft: string } | undefined {
    const lead = text.trimStart();
    const body = mode !== "off" ? afterStatus(lead, mode) : null;
    const envelopeEnd = body === null ? 0 : text.length - body.length;
    const reviewStart = body === null ? 0 : text.length - body.trimStart().length;
    const first = text.slice(reviewStart).split(/\r?\n/, 1)[0];
    // A paired, top-level thinking/final label can also appear after the real panel.
    const labelled = /^(?:思考过程|推理过程|分析过程|thinking process|reasoning process)\s*[:：]/i.test(planningHeading(first));
    if (!labelled && (!timeEntry.test(text) || (body !== null && !startsPreflight(first)))) return undefined;

    const literals = chatLiteralRegions(maskFaceBackticks(text));
    const displays = chatDisplayRegions(text);
    const blocked = [...literals, ...displays].sort((a, b) => a.start - b.start);
    let clock = false, prior = false, rules = false, composeEnd = -1;
    let region = 0, meaningfulRows = 0;
    let isolatedQuote: string | undefined;
    const handoffs: { start: number; end: number }[] = [];
    const quoteEnd: Record<string, string> = { '"': '"', "“": "”", "‘": "’", "「": "」", "『": "』" };
    for (const row of text.slice(reviewStart).matchAll(/[^\n]*(?:\n|$)/g)) {
        const source = row[0];
        const start = reviewStart + row.index!;
        if (!source.trim() || /^(?: {4}| {0,3}\t|\s*>)/.test(source)) continue;
        const heading = planningHeading(source);
        const at = start + Math.max(0, source.search(/\S/));
        while (blocked[region]?.end <= at) region++;
        if (blocked[region]?.start <= at) continue;
        if (isolatedQuote) {
            if (heading.endsWith(isolatedQuote)) isolatedQuote = undefined;
            continue;
        }
        const close = quoteEnd[heading[0]];
        if (close) {
            if (!heading.slice(1).includes(close)) isolatedQuote = close;
            continue;
        }
        if (!handoffs.length && (directTeaching.test(heading) || userInstructionalWrapper(heading) || (!clock && teachingOpening.test(heading)))) return undefined;
        if (labelled) {
            const label = preflightHandoff.exec(heading);
            if (label) handoffs.push({ start, end: label[1] ? start + source.search(/[:：]/) + 1 : start + source.length });
            continue;
        }
        if (!clock && ++meaningfulRows > 5) return undefined;

        if (composeEnd >= 0) {
            const label = preflightHandoff.exec(heading) || informalHandoff.exec(heading);
            if (label || positiveRehearsalDispatch(source.trim()) || clockAppend.test(source.trim()) || describeAppend.test(source.trim())) {
                // The label can be inline. Locate its colon in the source so
                // markup and punctuation in the chat itself stay verbatim.
                const end = label?.[1] ? start + source.search(/[:：]/) + 1 : start + source.length;
                handoffs.push({ start, end });
            }
            continue;
        }
        if (rules && (preflightComposition.test(heading) || composeHeading.test(heading))) {
            composeEnd = start + source.length;
            continue;
        }
        if (clock && prior && (preflightRules.test(heading) || ruleHeading.test(heading))) rules = true;
        if (rules) continue;
        // Several models put both times in one paragraph, separated by sentence punctuation.
        for (const clause of heading.split(/[。！？;；]|\.(?:\s+|$)/)) {
            const time = clause.trim();
            if (!timeEntry.test(time)) continue;
            if (liveChatClock.test(time)) clock = true;
            if (clock && recentChatClock.test(time)) prior = true;
        }
    }
    if (labelled ? !handoffs.length : composeEnd < 0) return undefined;

    const hasBody = (value: string) => hasVisibleLead(value) && !startsPreflight(value.trimStart().split(/\r?\n/, 1)[0]);
    const hasExpectedEnvelope = (suffix: string) => {
        const body = afterStatus(suffix, mode);
        return body !== null && hasBody(body) && (mode !== "custom" || !fields || hasCompleteStatusSchemaLead(suffix, fields));
    };
    const wholeDraft = { draft: text };
    if (handoffs.length > 1) return wholeDraft;
    const handoff = handoffs[0];
    if (handoff) {
        const rawBody = text.slice(handoff.end);
        if (/^(?: {4}| {0,3}\t| *>)/.test(rawBody.split(/\r?\n/).find(line => line.trim()) ?? "")) return undefined;
        const suffix = rawBody.trim();
        if (hasExpectedEnvelope(suffix)) return { suffix, draft: text.slice(reviewStart, handoff.start) };
        if (mode === undefined && body === null && hasBody(suffix)) return { suffix, draft: text.slice(0, handoff.start) };
        if (body !== null && hasBody(suffix) && !/\[\/?(?:状态栏|内心)\]/.test(suffix)
            && (mode !== "custom" || !fields || hasCompleteStatusSchemaLead(lead, fields))) {
            const envelope = text.slice(0, reviewStart);
            return { suffix: envelope + (reviewStart === envelopeEnd ? "\n" : "") + suffix, draft: text.slice(reviewStart, handoff.start) };
        }
        return labelled ? undefined : wholeDraft;
    }

    // With no explicit transition, only a standalone terminal envelope
    // following its own nonempty draft body can delimit the real message.
    // A complete envelope immediately after the composition heading could
    // itself be part of the draft, so it cannot serve as that boundary.
    if (body !== null || mode === "off") return wholeDraft;
    const formal = displays.filter(display => display.closed && display.start >= composeEnd
        && (display.tag === "状态栏" ? mode !== "native" : mode !== "custom"));
    if (formal.length !== 1) return wholeDraft;
    const display = formal[0];
    const native = display.tag === "内心" ? nativeFields.exec(text.slice(0, display.start)) : undefined;
    if (display.tag === "内心" && !native) return wholeDraft;
    const start = native ? display.start - native[1].length : display.start;
    const draft = text.slice(composeEnd, start).trim();
    const suffix = text.slice(start).trim();
    const visible = afterStatus(suffix, mode)?.trimStart().replace(/^\[引用[:：][^\]\n]+\]\s*/, "");
    if (!draft || !visible || !/^[^\[<>`~]/.test(visible) || !hasBody(visible) || !hasExpectedEnvelope(suffix)
        || !/^\s*$/.test(text.slice(text.lastIndexOf("\n", start - 1) + 1, start))) return wholeDraft;
    return { suffix, draft: text.slice(0, start) };
}

export function createChatReplyFilter(enabled: boolean, statusMode?: StatusRegionMode, recoverLocalDraft = false, groupSpeakers?: readonly string[], correlatedLettersRequest = false, expectedStatusFields?: readonly string[], contextNames?: ReplyContextNames, trustedScheduledReview = correlatedLettersRequest) {
    let checking = enabled;
    let inspectWhole = enabled && recoverLocalDraft;
    // A scoped private custom-status turn must begin with its status envelope.
    // Hold an unframed preview until completion so an eventual recovered
    // draft cannot briefly appear in chat. A valid status-first reply still
    // streams; a missing status follows the existing completion fallback.
    const gateCustomPreview = inspectWhole && statusMode === "custom" && !groupSpeakers;
    const inspectPreflight = inspectWhole && !groupSpeakers;
    let source = "";
    let staged = false;
    let emitted = false;
    let replacement: string | undefined;
    const expectedStart = (value: string) => {
        const line = value.trimStart();
        if (groupSpeakers) return groupSpeakers.some(name => line.startsWith("[" + name + "]:"));
        return (statusMode !== "off" && statusMode !== "native" && line.startsWith("[状态栏]"))
            || (statusMode !== "off" && statusMode !== "custom" && /^\[(?:好感度|占有欲|焦虑值)\s*[:：]/.test(line));
    };
    // Stream a potential role/status opener immediately. Only a complete
    // first envelope can exempt the finished reply from transcript inspection.
    const intactFormalLead = (s: string) => {
        if (!expectedStart(s)) return false;
        const start = s.trimStart();
        if (!groupSpeakers) return matchesStatusContract(start, statusMode) &&
            (statusMode !== "custom" || !expectedStatusFields || hasCompleteStatusSchemaLead(start, expectedStatusFields));
        const header = /^\[[^\]\n]{1,32}\]:/.exec(start);
        if (!header) return false;
        const firstBody = start.slice(header[0].length).split(/^\[[^\]\n]{1,32}\]:/m, 1)[0].trim();
        if (!firstBody || firstBody[0] === "[" && !firstBody.includes("]")) return false;
        return !/^\[(?:状态栏\]|(?:好感度|占有欲|焦虑值)[:：]|内心\])/.test(firstBody) || matchesStatusContract(firstBody, undefined);
    };
    let pending = "";
    let kind: ReturnType<typeof openingKind> = null;
    let original: string | undefined;
    let recoveredDraft: string | undefined;
    let unresolvedDraft: string | undefined;
    const recover = (raw: string, suffix: string, draft: string) => {
        original = raw;
        recoveredDraft = draft;
        if (!emitted) return suffix;
        replacement = suffix;
        return "";
    };
    return {
        get replacement() { return replacement; },
        get recoveredDraft() { return recoveredDraft; },
        get original() { return original; },
        get unresolvedDraft() { return unresolvedDraft; },
        push(chunk: string) {
            if (!checking) {
                if (inspectWhole) source += chunk;
                if (chunk) emitted = true;
                return chunk;
            }
            pending += chunk;
            if (kind || staged) return "";
            // Keep a split timestamp until the opening heading can be classified.
            if (/^\s*[（(][\d: -]{0,16}$/.test(pending)) return "";
            const prefix = normalizedPrefix(pending);
            kind = openingKind(prefix, recoverLocalDraft);
            if (kind || "thought ".startsWith(prefix)
                || (recoverLocalDraft && clockOpening.startsWith(prefix))
                || [...headers, ...ambiguousHeaders, ...transcriptOpenings].some(header => header.startsWith(prefix))) return "";
            if (inspectWhole) {
                const holdThoughtTag = (visible: string) => {
                    if (!inspectPreflight || !possibleThinkingStart(visible)) return false;
                    if (visible.includes(">")) staged = true;
                    return true;
                };
                if (holdThoughtTag(pending.trimStart())) return "";
                if (inspectPreflight && expectedStart(pending)) {
                    const lead = pending.trimStart();
                    const visible = afterStatus(lead, statusMode)?.trimStart();
                    if (visible !== undefined) {
                        if (holdThoughtTag(visible)) return "";
                        if (startsPreflight(visible.split(/\r?\n/, 1)[0])) { staged = true; return ""; }
                        // A complete panel can be followed by a planning prelude.
                        // Classify the first body clause before releasing it.
                        if (waitingForReviewLead(visible, 48) && !/^\[.+?\]/.test(visible)) return "";
                    } else if (incompleteNativeEnvelope(lead)) return "";
                }
                // Keep ordinary status-first and speaker-first responses truly streaming.
                // A short first clause is a latency hint, never the final classifier.
                if (gateCustomPreview) {
                    const lead = pending.trimStart();
                    if ("[状态栏]".startsWith(lead)) return "";
                    if (!expectedStart(lead)) { staged = true; return ""; }
                    if (!intactFormalLead(pending)) return "";
                    inspectWhole = false; source = "";
                } else if (expectedStart(pending)) {
                    if (intactFormalLead(pending)) { inspectWhole = false; source = ""; }
                } else {
                    const firstClause = pending.trimStart();
                    const first = firstClause.split(/\r?\n/, 1)[0].slice(0, 100);
                    if (turnCues(first) || (inspectPreflight && startsPreflight(first)) || ruleHeading.test(planningHeading(first)) || composeHeading.test(planningHeading(first))) {
                        staged = true;
                        return "";
                    }
                    if (waitingForReviewLead(firstClause, 28)) return "";
                }
            }
            checking = false;
            emitted = !!pending;
            if (inspectWhole) source = pending;
            const output = pending;
            pending = "";
            return output;
        },
        flush() {
            if (inspectWhole && checking) source = pending;
            const preflight = inspectWhole && inspectPreflight
                ? inspectExplicitThinking(source, statusMode) ?? inspectChatPreflight(source, statusMode, expectedStatusFields)
                : undefined;
            if (preflight?.suffix) return recover(source, preflight.suffix, preflight.draft);
            if (inspectWhole && !intactFormalLead(source)) {
                const firstHeading = source.trimStart().split(/\r?\n/, 1)[0];
                const structure = statusMode === "custom" && !groupSpeakers &&
                    !teachingOpening.test(firstHeading) && !directTeaching.test(firstHeading) && !userInstructionalWrapper(firstHeading)
                    ? recoverRehearsedCustomReply(source, line => directTeaching.test(line) || userInstructionalWrapper(line), line => teachingOpening.test(line), expectedStatusFields, contextNames, trustedScheduledReview && hasPlannedTaskProvenance(source), trustedScheduledReview) : undefined;
                const found = structure ?? (/append_chunk|最终|正式|final\s+(?:answer|response)/i.test(source)
                    ? finalReply(source, "structural", statusMode, groupSpeakers, trustedScheduledReview) : undefined);
                if (found?.suffix && found.prefix) return recover(source, found.suffix, found.prefix);
            }
            if (preflight) {
                original = source;
                unresolvedDraft = source;
                if (emitted) replacement = "";
                return "";
            }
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

/** Complete provider response: browser outbox and cloud worker use the same
 * final proof as streaming. Never trim or overwrite the recovered source. */
export function readCompleteChatReply(raw: string, mode?: StatusRegionMode, expectedStatusFields?: readonly string[], contextNames?: ReplyContextNames, trustedScheduledReview = false) {
    const inferredMode = mode ?? (/\[状态栏\][\s\S]*?\[\/状态栏\]/.test(raw) ? "custom" : undefined);
    const filter = createChatReplyFilter(true, inferredMode, true, undefined, false, expectedStatusFields, contextNames, trustedScheduledReview);
    const head = filter.push(raw);
    const tail = filter.flush();
    return { text: filter.replacement ?? (head + tail), draft: filter.recoveredDraft,
        unresolved: filter.unresolvedDraft, original: filter.original };
}

/** An older deployed worker may mark its output V1 without recognizing the
 * newer structure. Respect already-separated or unresolved records; inspect
 * an otherwise untouched reply again before its first local delivery. */
export function readOutboxChatReply(raw: string, mode?: StatusRegionMode, expectedStatusFields?: readonly string[],
    prior?: { draft?: string; unresolved?: boolean }, contextNames?: ReplyContextNames, trustedScheduledReview = false) {
    if (prior?.draft || prior?.unresolved) return { text: raw, draft: prior.draft, unresolved: prior.unresolved };
    return readCompleteChatReply(raw, mode, expectedStatusFields, contextNames, trustedScheduledReview);
}

/** Server-owned scheduled job keys; ordinary reply bailout is not proactive. */
export function isScheduledPushReply(triggerKey: string | null | undefined): boolean {
    return /^(?:followup|timedwake|idle|periodcare):[^\s]+$/.test(triggerKey ?? "");
}
