import { CHAT_QUOTE_PREFIX_SOURCE } from "./chat-quote-protocol";
/** Literal code/quoted HTML regions in a chat response. Offsets are UTF-16 code units. */
export type ChatLiteralRegion = { start: number; end: number; kind: "fence" | "inline" | "html" | "display" | "quote" | "quoted"; closed: boolean; info?: string };

export function chatLiteralRegions(text: string, additionalDisplayTags: readonly string[] = []): ChatLiteralRegion[] {
    const regions: ChatLiteralRegion[] = [];
    const lines = text.matchAll(/[^\n]*(?:\n|$)/g);
    let fence: { start: number; marker: string; info: string } | undefined;
    for (const line of lines) {
        if (!line[0]) continue;
        const raw = line[0].replace(/\r?\n$/, "");
        const marker = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(raw);
        if (!marker) continue;
        if (!fence) {
            // CommonMark prohibits backticks in a backtick opening info string.
            if (marker[1][0] === "`" && marker[2].includes("`")) continue;
            fence = { start: line.index!, marker: marker[1], info: marker[2].trim() };
        } else if (marker[1][0] === fence.marker[0] && marker[1].length >= fence.marker.length && !marker[2].trim()) {
            regions.push({ start: fence.start, end: line.index! + raw.length, kind: "fence", closed: true, info: fence.info });
            fence = undefined;
        }
    }
    if (fence) regions.push({ start: fence.start, end: text.length, kind: "fence", closed: false, info: fence.info });
    // Scan inline code in fence-free gaps first. Otherwise a literal `<pre>`
    // written inside backticks could mistakenly consume the rest of the turn.
    const gaps: Array<[number, number]> = [];
    let cursor = 0;
    for (const r of regions) { if (r.start > cursor) gaps.push([cursor, r.start]); cursor = Math.max(cursor, r.end); }
    if (cursor < text.length) gaps.push([cursor, text.length]);
    const inline = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
    for (const [start, end] of gaps) for (const m of text.slice(start, end).matchAll(inline)) {
        regions.push({ start: start + m.index!, end: start + m.index! + m[0].length, kind: "inline", closed: true });
    }
    const inRegion = (index: number) => regions.some(r => index >= r.start && index < r.end);
    const names = ["pre","code","blockquote","think","thinking","thought",...additionalDisplayTags.filter(Boolean)]
        .map(tag=>tag.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"));
    const tags = new RegExp(String.raw`<(\/?)\s*(${names.join("|")})(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>`,"gi");
    const stack: Array<{ name: string; start: number }> = [];
    for (const tag of text.matchAll(tags)) {
        if (inRegion(tag.index!)) continue;
        const name = tag[2].toLowerCase();
        if (!tag[1]) {
            if (!/\/\s*>$/.test(tag[0])) stack.push({ name, start: tag.index! });
        } else {
            const i = stack.map(item => item.name).lastIndexOf(name);
            if (i < 0) continue;
            const item = stack[i];
            stack.splice(i);
            if (!stack.length) regions.push({ start: item.start, end: tag.index! + tag[0].length, kind: "html", closed: true, info:name });
        }
    }
    if (stack.length) regions.push({ start: stack[0].start, end: text.length, kind: "html", closed: false, info:stack[0].name });
    return regions.sort((a, b) => a.start - b.start);
}

/** Code/HTML plus explicit quoted protocol examples. Quotation alone is
 * ordinary text; only protect a conventional quotation containing protocol
 * punctuation, and skip quotes already owned by a code region. */
function explicitQuotedRegions(text:string):ChatLiteralRegion[]{
    const quoted:ChatLiteralRegion[]=[];
    const tests=[
        /^ {0,3}>[^\r\n]*(?:\r?\n|$)/gm,
        /^(?: {4}| {0,3}\t)[^\r\n]*(?:\r?\n|$)/gm,
        /"(?:[^"\\\r\n]|\\.)*"|(?<![A-Za-z0-9_'])'(?:[^'\\\r\n]|\\.)*'(?![A-Za-z0-9_'])|“[^”\r\n]*”|‘[^’\r\n]*’|「[^」\r\n]*」|『[^』\r\n]*』|《[^》\r\n]*》/gu,
    ];
    for(const [index,pattern] of tests.entries()) for(const match of text.matchAll(pattern)){
        if(!/[\[<]/.test(match[0]))continue;
        // Keep surrounding string delimiters, including JSON quotes, intact.
        const start=match.index!+(index===2?1:0),end=match.index!+match[0].length-(index===2?1:0);
        if(quoted.some(r=>r.start<end&&start<r.end))continue;
        quoted.push({start,end,kind:"quoted",closed:true});
    }
    return quoted;
}
function executableLiterals(text:string, additionalDisplayTags:readonly string[] = []) {
    const literals=chatLiteralRegions(maskFaceBackticks(text),additionalDisplayTags);
    const quoted=explicitQuotedRegions(text).filter(q=>!literals.some(r=>r.start<q.end&&q.start<r.end&&!(q.start<=r.start&&r.end<=q.end)));
    const remaining=literals.filter(r=>!quoted.some(q=>q.start<=r.start&&r.end<=q.end));
    return [...remaining,...quoted].sort((a,b)=>a.start-b.start);
}

/** Display-only status/heart envelopes are never executable action text.
 * Scan outside actual literal markup. A complete outer envelope owns every
 * inner token; an incomplete envelope owns the remaining text, fail closed. */
export function chatDisplayRegions(text: string, literals = executableLiterals(text)): Array<ChatLiteralRegion & { tag: "状态栏" | "内心"; bodyStart: number; bodyEnd: number }> {
    const out: Array<ChatLiteralRegion & { tag: "状态栏" | "内心"; bodyStart: number; bodyEnd: number }> = [];
    const quotes = [...text.matchAll(new RegExp(CHAT_QUOTE_PREFIX_SOURCE, "g"))].map(match => ({ start: match.index!, end: match.index! + match[0].length }));
    let quote = 0;
    let open: { tag: "状态栏" | "内心"; start: number; bodyStart: number } | undefined;
    let literal = 0;
    for (const match of text.matchAll(/\[(\/?)(状态栏|内心)\]/g)) {
        const at = match.index!;
        while (literals[literal] && literals[literal].end <= at) literal++;
        if (literals[literal] && literals[literal].start <= at) continue;
        while (quotes[quote] && quotes[quote].end <= at) quote++;
        if (quotes[quote] && quotes[quote].start <= at) continue;
        const tag = match[2] as "状态栏" | "内心";
        if (!match[1]) {
            if (!open) open = { tag, start: at, bodyStart: at + match[0].length };
        } else if (open?.tag === tag) {
            out.push({ ...open, bodyEnd: at, end: at + match[0].length, kind: "display", closed: true });
            open = undefined;
        }
    }
    if (open) out.push({ ...open, bodyEnd: text.length, end: text.length, kind: "display", closed: false });
    return out;
}

/** Extract display envelopes before scanning the visible reply for protocols. */
export function extractChatDisplayRegions(text: string) {
    const regions = chatDisplayRegions(text, executableLiterals(text));
    let cursor = 0, cleaned = "";
    const status: string[] = [], inner: string[] = [];
    for (const region of regions) {
        if (!region.closed) continue;
        cleaned += text.slice(cursor, region.start);
        cursor = region.end;
        const body = text.slice(region.bodyStart, region.bodyEnd).trim();
        if (!body || /^[（(]\s*(?:历史内容已隐藏|按状态栏契约输出)\s*[）)]$/.test(body)) continue;
        (region.tag === "状态栏" ? status : inner).push(body);
    }
    return { cleaned: (cleaned + text.slice(cursor)).trim(), statusPanel: status.join("\n\n"), innerMonologue: inner.join("\n\n") };
}

/** One parser for online thinking tag extraction and removal. A custom
 * status card or quoted example may contain the same spelling as data. */
export function readOnlineThinkingEnvelope(text:string,tag:string){
    const chosen=tag.trim();
    if(!chosen)return {text,thinking:""};
    const names=chosen==="thinking"?["thinking","thought","think"]:[chosen.toLowerCase()];
    const literal=chatLiteralRegions(maskFaceBackticks(text),names);
    const blocked=[...chatDisplayRegions(text,literal),...explicitQuotedRegions(text),
        ...[...text.matchAll(new RegExp(CHAT_QUOTE_PREFIX_SOURCE,"g"))].map(m=>({start:m.index!,end:m.index!+m[0].length}))];
    const spans=literal.filter(region=>region.kind==="html"&&region.closed&&names.includes(region.info??"")
        && !blocked.some(b=>b.start<=region.start&&region.start<b.end));
    let cursor=0,visible="";const thoughts:string[]=[];
    for(const span of spans){
        const source=text.slice(span.start,span.end);
        const open=source.match(/^<[^>]+>/)?.[0]??"";
        const close=source.match(/<\/[^>]+>$/)?.[0]??"";
        if(open.toLowerCase()!==`<${span.info}>`||close.toLowerCase()!==`</${span.info}>`)continue;
        visible+=text.slice(cursor,span.start);
        cursor=span.end;
        const thought=source.slice(open.length,source.length-close.length).trim();
        if(thought)thoughts.push(thought);
    }
    return {text:(visible+text.slice(cursor)).trim(),thinking:thoughts.join("\n\n")};
}

/** A backtick in a kaomoji is punctuation, not a multiline code opener. */
export function maskFaceBackticks(text: string): string {
    return text.replace(/\((?=[^()\r\n]{2,14}\x60\))(?=[^()\r\n]*[^\x00-\x7F])(?:[\p{P}\p{S}\p{M}ω∀Д]){2,14}\x60\)/gu,
        face => face.slice(0, -2) + "\u02CB)");
}

/** Opaque placeholders preserve exact bytes; no placeholder collides with user text. */
export function protectChatLiterals(text: string, includeDisplay = false, includeQuotes = false) {
    const literals = includeDisplay ? executableLiterals(text) : chatLiteralRegions(text);
    const displays = includeDisplay ? chatDisplayRegions(text, literals) : [];
    const quotes: ChatLiteralRegion[] = includeQuotes ? [...text.matchAll(new RegExp(CHAT_QUOTE_PREFIX_SOURCE, "g"))].map(m => ({ start:m.index!,end:m.index!+m[0].length,kind:"quote",closed:true })) : [];
    const owning = [...displays, ...quotes];
    const regions = [...literals.filter(literal => !owning.some(region => region.start <= literal.start && literal.start < region.end)), ...owning]
        .sort((a, b) => a.start - b.start);
    let prefix = "\uE000CHAT_LITERAL_";
    while (text.includes(prefix)) prefix += "X";
    const values: string[] = [];
    const kinds: Array<Pick<ChatLiteralRegion, "kind" | "closed">> = [];
    let cursor = 0, protectedText = "";
    for (const region of regions) {
        if (region.start < cursor) continue;
        protectedText += text.slice(cursor, region.start) + prefix + values.length + "\uE001";
        values.push(text.slice(region.start, region.end));
        kinds.push({ kind: region.kind, closed: region.closed });
        cursor = region.end;
    }
    protectedText += text.slice(cursor);
    return {
        text: protectedText,
        contains(value: string) { return value.includes(prefix); },
        // An ordinary inline word in an already paired action payload is data;
        // fenced/HTML blocks or inline protocol examples stay inert.
        containsUnsafe(value: string) {
            const token = new RegExp(prefix + "(\\d+)\\uE001", "g");
            return [...value.matchAll(token)].some(match => {
                const i = Number(match[1]);
                const region = kinds[i];
                // A well-formed display enclosed by a paired [消息] is valid
                // payload for the receiving chat; its inner tags remain inert.
                if (region?.kind === "display" || region?.kind === "quote" || region?.kind === "quoted") return !region.closed;
                return region?.kind !== "inline" || /[\[\]<>]/.test(values[i] || "");
            });
        },
        restore(value: string) { return value.replace(new RegExp(prefix + "(\\d+)\\uE001", "g"), (match, index) => values[Number(index)] ?? match); },
    };
}

/** All non-executable regions for bracket and XML control scanners. Preserve
 * the source offsets so legitimate JSON/tool payloads are never rewritten. */
export function chatProtocolRegions(text: string,additionalDisplayTags:readonly string[] = []): Array<{start:number;end:number}> {
    const literals = executableLiterals(text,additionalDisplayTags);
    const quotes = [...text.matchAll(new RegExp(CHAT_QUOTE_PREFIX_SOURCE, "g"))].map(m => ({ start:m.index!,end:m.index!+m[0].length }));
    return [...literals, ...chatDisplayRegions(text, literals), ...quotes];
}

export function isChatProtocolStart(regions: readonly {start:number;end:number}[], start:number): boolean {
    return !regions.some(region => region.start <= start && start < region.end);
}

/** Replace only complete visible XML controls. Never match a control inside a
 * quoted preview, literal example or display-only status/inner thought. */
export function replaceChatProtocol(text: string, pattern: RegExp, replace: (match:string,...captures:string[])=>string, additionalDisplayTags:readonly string[] = []): string {
    const regions = chatProtocolRegions(text,additionalDisplayTags);
    return text.replace(pattern, (...args: any[]) => {
        const offset = args[args.length-2] as number;
        return isChatProtocolStart(regions,offset) ? replace(args[0],...args.slice(1,-2)) : args[0];
    });
}
