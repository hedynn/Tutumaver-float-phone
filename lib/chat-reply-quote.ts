import type { ChatMessage } from "./chat-storage";
import { CHAT_QUOTE_PREFIX_SOURCE, quotePreviewCanSerialize } from "./chat-quote-protocol";

type QuotePart = Pick<ChatMessage, "content" | "mediaType" | "mediaData" | "senderCharacterId">;
type QuoteRow = QuotePart & Pick<ChatMessage, "role" | "senderName">;

function preview(part: QuotePart): string | undefined {
    return part.mediaType === "quote" ? part.mediaData?.quotePreview?.trim() : undefined;
}

function quoteMarker(part: QuotePart): string {
    const text = preview(part);
    if (!text || !quotePreviewCanSerialize(text)) return "";
    return `[引用:${text}]`;
}

export function replyQuoteDirective(part: QuotePart): string {
    const marker = quoteMarker(part);
    return marker && part.content.trim() ? marker + part.content.trim() : "";
}

const quotePrefix = new RegExp("^" + CHAT_QUOTE_PREFIX_SOURCE + "[ \t]*");
const speakerPrefix = /^\[([^\]\n]{1,32})\]:[ \t]*/;

function draftLines(text: string, group?: ReadonlyMap<string, string>) {
    const ids = group && new Map(Array.from(group, ([id, name]) => [name, id]));
    let sender: string | undefined;
    return text.split("\n").map(line => {
        const prefix = ids && line.match(speakerPrefix);
        if (prefix) sender = ids.get(prefix[1].trim());
        return { line, prefix: prefix?.[0] ?? "", body: line.slice(prefix?.[0].length ?? 0).trim(), sender };
    });
}

/** Recover only an identifiable surviving reply; never append a deleted or ambiguous bubble. */
export function restoreMissingReplyQuoteDirectives(text: string, rows: readonly QuoteRow[], group?: ReadonlyMap<string, string>): string {
    const lines = draftLines(text, group);
    const visible = rows.filter(row => row.role === "assistant" && (!row.mediaType || row.mediaType === "quote"));
    const inserts = new Map<number, string>();
    for (const row of visible) {
        const marker = quoteMarker(row);
        const content = row.content.trim();
        if (!marker || !content || /[\r\n]/.test(content) || (group && !row.senderCharacterId)) continue;
        const matchesRow = (line: ReturnType<typeof draftLines>[number]) => !group || line.sender === row.senderCharacterId;
        if (visible.filter(other => other.content.trim() === content
            && (!group || other.senderCharacterId === row.senderCharacterId)).length !== 1) continue;
        const index = lines.findIndex(line => matchesRow(line) && line.body === content);
        if (index < 0 || lines.filter(line => matchesRow(line) && line.body === content).length !== 1) continue;
        if (lines.some(line => matchesRow(line) && quotePrefix.test(line.body)
            && line.body.replace(quotePrefix, "") === content)) continue;
        inserts.set(index, marker);
    }
    return lines.map(({line,prefix}, i) => inserts.has(i)
        ? prefix + inserts.get(i) + line.slice(prefix.length).trimStart() : line).join("\n");
}

/** Remove the whole quote line, not only the spoken text left after its marker. */
export function removeDeletedGroupQuote(text: string, row: QuoteRow, names: ReadonlyMap<string, string>): string {
    if (!row.senderCharacterId || !row.content.trim()) return text;
    const lines = draftLines(text, names);
    let index = lines.findIndex(line => {
        if (line.sender !== row.senderCharacterId) return false;
        const match = line.body.match(quotePrefix);
        return match?.[1].trim() === preview(row) && !!match && line.body.slice(match[0].length) === row.content.trim();
    });
    if (index < 0) {
        const bare = lines.flatMap((line, i) =>
            line.sender === row.senderCharacterId && line.body === row.content.trim() ? [i] : []);
        if (bare.length !== 1) return text;
        index = bare[0];
    }
    // Keep the speaker boundary for any following bubbles from the same segment.
    lines[index].line = lines[index].prefix.trimEnd();
    return lines.map(line => line.line).join("\n");
}

/** Keep the original link, role and speaker snapshot when a quote itself was not changed. */
export function reuseEditedQuoteMetadata<T extends QuotePart>(parts: readonly T[], previous: readonly ChatMessage[]): T[] {
    const available = previous.filter(row => row.mediaType === "quote");
    const assignments = new Map<number, ChatMessage>();
    for (const requireSameBody of [true, false]) {
        parts.forEach((part, index) => {
            const text = preview(part);
            if (text === undefined || assignments.has(index)) return;
            const matches = available.flatMap((row, i) =>
                row.senderCharacterId === part.senderCharacterId && preview(row) === text
                && (!requireSameBody || row.content.trim() === part.content.trim()) ? [i] : []);
            if (matches.length === 1) assignments.set(index, available.splice(matches[0], 1)[0]);
        });
    }
    return parts.map((part, index) => {
        const saved = assignments.get(index);
        return saved ? { ...part, mediaData: { ...part.mediaData, ...saved.mediaData } } : part;
    });
}
