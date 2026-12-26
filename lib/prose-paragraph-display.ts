// Display only. A source line break separates prose paragraphs. Soft wrapping
// stays with the browser, and blank / whitespace-only lines never accumulate.
export function normalizeProseParagraphDisplay(text: string): string {
    return text.replace(/\r\n?/g, "\n").split("\n")
        .map(line => line.trimEnd()).filter(Boolean).join("\n\n");
}

// Keep structural Markdown and custom HTML in their original layout.
export function formatStoryProseDisplay(text: string): string {
    if (/<[^>]+>|^[ \t]*(?:```|~~~|#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\||(?:[-*_][ \t]*){3,}$)|\|[ \t]*:?-{3,}/m.test(text)) return text;
    return normalizeProseParagraphDisplay(text);
}

// The stored text already includes every joinBefore. Re-reading segment
// metadata here could break continuations or resurrect superseded edits.
export function formatMemoryParagraphDisplay(entry: { content: string }, maxChars?: number): string {
    const formatted = normalizeProseParagraphDisplay(entry.content);
    return maxChars !== undefined && formatted.length > maxChars ? formatted.slice(0,maxChars).trimEnd() + "..." : formatted;
}

export function memoryTimelineText(entry: {
    sourceApp: string; sourceDetail?: string; content: string; displaySummary?: string;
}): string {
    if (entry.sourceApp !== "story" && entry.sourceDetail !== "chat_offline") return entry.content;
    return normalizeProseParagraphDisplay(entry.displaySummary ?? entry.content);
}
