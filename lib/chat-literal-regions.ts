/** Literal code/quoted HTML regions in a chat response. Offsets are UTF-16 code units. */
export type ChatLiteralRegion = { start: number; end: number; kind: "fence" | "inline" | "html"; closed: boolean; info?: string };

export function chatLiteralRegions(text: string): ChatLiteralRegion[] {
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
    const tags = /<(\/?)\s*(pre|code|blockquote)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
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
            if (!stack.length) regions.push({ start: item.start, end: tag.index! + tag[0].length, kind: "html", closed: true });
        }
    }
    if (stack.length) regions.push({ start: stack[0].start, end: text.length, kind: "html", closed: false });
    return regions.sort((a, b) => a.start - b.start);
}

/** Opaque placeholders preserve exact bytes; no placeholder collides with user text. */
export function protectChatLiterals(text: string) {
    const regions = chatLiteralRegions(text);
    let prefix = "\uE000CHAT_LITERAL_";
    while (text.includes(prefix)) prefix += "X";
    const values: string[] = [];
    const kinds: ChatLiteralRegion["kind"][] = [];
    let cursor = 0, protectedText = "";
    for (const region of regions) {
        if (region.start < cursor) continue;
        protectedText += text.slice(cursor, region.start) + prefix + values.length + "\uE001";
        values.push(text.slice(region.start, region.end));
        kinds.push(region.kind);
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
                return kinds[i] !== "inline" || /[\[\]<>]/.test(values[i] || "");
            });
        },
        restore(value: string) { return value.replace(new RegExp(prefix + "(\\d+)\\uE001", "g"), (match, index) => values[Number(index)] ?? match); },
    };
}
