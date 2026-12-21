// Some relays prepend a planning transcript to content, even when reasoning is empty.
// Only trust an explicit hand-off outside fenced examples. Drafts can contain real action tags.
const headers = ["thought thinking process:", "thinking process:"];

function finalReply(text: string): string {
    const lines = text.split(/\r?\n/);
    let fence = "";
    let start = -1;
    for (const [index, line] of lines.entries()) {
        const trimmed = line.trim();
        if (fence) {
            if (trimmed === fence) fence = "";
            continue;
        }
        const marker = trimmed.match(/^`{3,}|^~{3,}/);
        if (marker) {
            fence = marker[0];
            continue;
        }
        if (/^(?:execute\s+[`'"]?append_chunk[`'"]?\s+calls?\s+now[.!:]?|\*{0,2}final (?:answer|response):\*{0,2})$/i.test(trimmed)) {
            start = index + 1;
        }
    }
    return start < 0 ? "" : lines.slice(start).join("\n").trim();
}

export function createChatReplyFilter(enabled: boolean) {
    let checking = enabled;
    let pending = "";
    let detected = false;
    return {
        get original() { return detected ? pending : undefined; },
        push(chunk: string) {
            if (!checking) return chunk;
            pending += chunk;
            if (detected) return "";
            const prefix = pending.trimStart().replace(/\s+/g, " ").toLowerCase();
            detected = headers.some(header => prefix.startsWith(header));
            if (detected || headers.some(header => header.startsWith(prefix))) return "";
            checking = false;
            const output = pending;
            pending = "";
            return output;
        },
        flush() {
            return detected ? finalReply(pending) : pending;
        },
    };
}
