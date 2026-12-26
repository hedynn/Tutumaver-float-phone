/**
 * Display only: trim empty outer lines and reduce an existing paragraph-gap
 * to one empty line. Keep deliberate single line breaks and indentation.
 * Never use for persisted text, exports, or request payloads.
 */
export function normalizeProseParagraphDisplay(text: string): string {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    const result: string[] = [];
    let gap = false;
    for (const source of lines) {
        const line = source.trimEnd();
        if (!line.trim()) { if (result.length) gap = true; continue; }
        if (gap) result.push("");
        result.push(line);
        gap = false;
    }
    return result.join("\n");
}

type DisplayMemory = { content: string; metadata?: Record<string, unknown> };
type DisplaySegment = { content: string; joinBefore?: string };

/** Use verified stored segment boundaries. An empty joinBefore is an exact
 * split continuation, not a paragraph: concatenate it before presentation.
 * If metadata is stale/legacy, display authoritative content as-is apart
 * from normalizing its existing whitespace-only lines.
 */
export function formatMemoryParagraphDisplay(entry: DisplayMemory, maxChars?: number): string {
    const raw = entry.content;
    const segments = entry.metadata?.summarySegments;
    let display: string | undefined;
    if (Array.isArray(segments) && segments.length && segments.every(
        (s): s is DisplaySegment => s != null && typeof s.content === "string" &&
            (s.joinBefore === undefined || typeof s.joinBefore === "string")
    )) {
        const separators = segments.map((s,i) => i ? s.joinBefore ?? "\n\n" : "");
        const joined = segments.map((s,i) => separators[i] + s.content).join("");
        // Older packing may append a trailing separator outside the metadata.
        // Only accept that compatibility case when all non-whitespace matches.
        if (joined === raw || joined.trimEnd() === raw.trimEnd()) {
            const groups: string[] = [];
            segments.forEach((s,i) => {
                const separator = separators[i];
                if (!i || (/^[\s]*$/.test(separator) && /[\r\n]/.test(separator))) groups.push(s.content);
                else groups[groups.length - 1] += separator + s.content;
            });
            display = groups.map(normalizeProseParagraphDisplay).filter(Boolean).join("\n\n");
        }
    }
    const formatted = display ?? normalizeProseParagraphDisplay(raw);
    return maxChars !== undefined && formatted.length > maxChars ? formatted.slice(0,maxChars).trimEnd() + "..." : formatted;
}
