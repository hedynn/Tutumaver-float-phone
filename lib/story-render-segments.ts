// Shared plain segmentation for the renderer and local search: HTML frames are not
// part of the parent DOM, and folded regions are excluded from exact-text search.
type Segment =
    | { type: "markdown"; content: string }
    | { type: "html-page"; content: string }
    | { type: "fold"; label: string; content: string };

export function splitStoryRenderContent(text: string): Segment[] {
    if (!text) return [];
    const segments: Segment[] = [];
    const foldRx = /<!--RHR-FOLD:([^>]+)-->\s*([\s\S]*?)\s*<!--\/RHR-FOLD-->/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = foldRx.exec(text)) !== null) {
        segments.push(...splitNonFoldContent(text.slice(lastIndex, match.index)));
        const content = match[2].trim();
        if (content) segments.push({ type: "fold", label: match[1] || "fold", content });
        lastIndex = match.index + match[0].length;
    }
    segments.push(...splitNonFoldContent(text.slice(lastIndex)));
    return segments;
}

type FenceRange = { start:number; end:number; innerStart:number; innerEnd:number; html:boolean; closed:boolean };

/** One fence scanner for reader, search, and TXT export. The source offsets let
 * export preserve literal code examples and prose byte-for-byte across cards. */
export function storyFenceRanges(text:string): FenceRange[] {
    const ranges: FenceRange[] = [];
    const openFence = /^[ \t]*(`{3,}|~{3,})[ \t]*([^`\r\n]*)\r?\n/gm;
    let match: RegExpExecArray | null;
    while ((match = openFence.exec(text)) !== null) {
        const [delimiter, info] = [match[1], match[2].trim().toLowerCase()];
        const html = delimiter.startsWith("`") && info === "html";
        const marker = `${delimiter[0]}{${delimiter.length},}`;
        // Keep the existing renderer's same-line HTML closing fence support.
        const closeFence = new RegExp(
            html
                ? `^[ \\t]*${marker}[ \\t]*(?=\\r?$)|(?<=>)${marker}[ \\t]*(?=\\r?$)`
                : `^[ \\t]*${marker}[ \\t]*(?=\\r?$)`,
            "gm",
        );
        closeFence.lastIndex = openFence.lastIndex;
        const end = closeFence.exec(text);
        if (!end) {
            ranges.push({start:match.index,end:text.length,innerStart:openFence.lastIndex,innerEnd:text.length,html,closed:false});
            break;
        }
        ranges.push({start:match.index,end:closeFence.lastIndex,innerStart:openFence.lastIndex,innerEnd:end.index,html,closed:true});
        openFence.lastIndex = closeFence.lastIndex;
    }
    return ranges;
}

function splitNonFoldContent(text: string): Segment[] {
    const segments: Segment[] = [];
    const pushUnfenced = (source: string) => {
        const content = source.trim();
        if (content) segments.push({ type: /<script\b/i.test(content) ? "html-page" : "markdown", content });
    };
    // Identify complete fences before looking for scripts. Otherwise a script inside
    // one HTML fence sends the entire reply, including its Markdown, into the iframe.
    let cursor = 0;
    for (const range of storyFenceRanges(text)) {
        pushUnfenced(text.slice(cursor,range.start));
        const html = range.html && range.closed;
        const content = (html ? text.slice(range.innerStart,range.innerEnd) : text.slice(range.start,range.end)).trim();
        if (content) segments.push({type:html ? "html-page" : "markdown",content});
        cursor=range.end;
    }
    pushUnfenced(text.slice(cursor));
    return segments;
}
