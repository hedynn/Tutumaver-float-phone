import { storyFenceRanges } from "./story-render-segments";

export const DEFAULT_STORY_FOLD_TAGS = "think,thinking,summary,story_status,story_theater";

export function storyFoldTags(value?: string) {
  const tags = value?.trim();
  return !tags || tags === "think,thinking,story_status,story_theater" ? DEFAULT_STORY_FOLD_TAGS : tags;
}

// Old rendered cards and historical retries can still contain literal XML.
// Leave native HTML disclosure titles, code examples and existing folds intact.
export function foldStorySummary(text: string, summaryTag = "summary"): string {
  const custom = summaryTag.trim().toLowerCase();
  const tag = custom !== "summary" && /^[a-z_][\w:-]*$/.test(custom) ? "summary|" + custom : "summary";
  const blocks = new RegExp(
    "<!--RHR-FOLD:[\\s\\S]*?<!--/RHR-FOLD-->|<details\\b[^>]*>[\\s\\S]*?</details>|\x60\x60\x60[\\s\\S]*?\x60\x60\x60|<(" + tag + ")>([\\s\\S]*?)</\\1>", "gi",
  );
  return text.replace(blocks, (match, label, body) => label
    ? "\n<!--RHR-FOLD:summary-->\n" + body.trim() + "\n<!--/RHR-FOLD-->\n"
    : match);
}

export function storyBody(text: string, summaryTag?: string) {
  return foldStorySummary(text, summaryTag)
    .replace(/<!--RHR-FOLD:[\s\S]*?<!--\/RHR-FOLD-->/gi, "")
    .replace(/<(think|thinking|story_status|story_theater|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .trim();
}

/** TXT is a readable view of the actual reply, including its user-facing
 * tail sections. Folded does not mean hidden from export: only technical
 * reasoning and rendering source are removed. Literal code examples survive. */
export function storyExportText(text: string, summaryTag?: string, thinkingTag?: string, foldTags?: string): string {
  const normalizeTag = (tag: string) => tag.trim().toLowerCase();
  const validTag = (tag: string) => /^[a-z_][\w:-]*$/i.test(tag);
  const labels = new Map<string, string>([
    ["status", "状态栏"], ["story_status", "状态栏"],
    ["loom", "小剧场"], ["story_theater", "小剧场"], ["theater", "小剧场"],
    ["summary", "剧情摘要"],
  ]);
  const summary = normalizeTag(summaryTag || "");
  if (validTag(summary) && !labels.has(summary)) labels.set(summary, "剧情摘要");
  const hidden = new Set(["think", "thinking", "thought", "reasoning", "analysis", "script", "style", "template"]);
  const explicitThinking = normalizeTag(thinkingTag || "");
  if (validTag(explicitThinking) && !labels.has(explicitThinking)) hidden.add(explicitThinking);
  // The configured fold list is presentation only. It must never be used
  // as a list of sections to delete from TXT.
  for (const tag of (foldTags || "").split(",").map(normalizeTag)) {
    if (validTag(tag) && !hidden.has(tag) && !labels.has(tag)) labels.set(tag, tag);
  }
  type Span = { start: number; end: number };
  type Edit = Span & { replacement?: string };
  type Token = Span & {
    name: string; closing: boolean; single: boolean; foldLabel?: string;
    html: boolean;
  };
  const edits: Edit[] = [];
  const tokens: Token[] = [];
  const collect = (start: number, end: number, html = false) => {
    const segment = text.slice(start, end);
    const tokenRx = /<!--[\s\S]*?-->|<!doctype\b[^>]*>|<\/?[a-z_][\w:-]*(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
    // Inline Markdown examples are not model instructions or presentation
    // tags. Keep complete code spans intact as well as fenced examples.
    const inline = html ? [] : Array.from(segment.matchAll(/(?<!`)(`+)(?!`)[^\r\n]*?(?<!`)\1(?!`)/g), m => ({
      start: m.index!, end: m.index! + m[0].length,
    }));
    let inlineIndex = 0, htmlCursor = 0;
    const addHtmlText = (from: number, to: number) => {
      const original = segment.slice(from, to);
      const decoded = original.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, name: string) => {
        if (name.startsWith("#")) {
          const value = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
          return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)
            ? String.fromCodePoint(value) : whole;
        }
        return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" } as Record<string, string>)[name.toLowerCase()] || whole;
      });
      if (original !== decoded) edits.push({ start: start + from, end: start + to, replacement: decoded });
    };
    for (const match of segment.matchAll(tokenRx)) {
      if (html) {
        addHtmlText(htmlCursor, match.index!);
        htmlCursor = match.index! + match[0].length;
      }
      while (inline[inlineIndex] && inline[inlineIndex].end <= match.index!) inlineIndex++;
      if (inline[inlineIndex] && inline[inlineIndex].start <= match.index! &&
        match.index! + match[0].length <= inline[inlineIndex].end) continue;
      const raw = match[0], offset = start + match.index!;
      const foldLabel = raw.match(/^<!--RHR-FOLD:([^>]+)-->$/i)?.[1]?.trim();
      const foldClose = /^<!--\/RHR-FOLD-->$/i.test(raw);
      const tag = raw.match(/^<(\/?)([a-z_][\w:-]*)/i);
      tokens.push({
        start: offset, end: offset + raw.length,
        name: foldLabel || foldClose ? "#fold" : tag?.[2].toLowerCase() || "",
        foldLabel, closing: foldClose || tag?.[1] === "/",
        single: !foldLabel && !foldClose && (!tag || /\/\s*>$/.test(raw)),
        html,
      });
    }
    if (html) addHtmlText(htmlCursor, segment.length);
  };
  let cursor = 0;
  for (const fence of storyFenceRanges(text)) {
    collect(cursor, fence.start);
    if (fence.html && fence.closed) {
      // The actual renderer recognizes this as an executable page. Remove
      // its rendering delimiters/markup, not its literal readable text.
      // Dynamic JS-only text is unavailable without executing user code.
      edits.push({ start: fence.start, end: fence.innerStart, replacement: "\n" });
      collect(fence.innerStart, fence.innerEnd, true);
      edits.push({ start: fence.innerEnd, end: fence.end, replacement: "\n" });
    }
    // Other fences (including incomplete HTML fences) are literal examples.
    cursor = fence.end;
  }
  collect(cursor, text.length);

  const stack: (Token & { hidden: boolean; label?: string; openingEdit: Edit })[] = [];
  let detailsDepth = 0;
  for (const token of tokens) {
    const top = stack.at(-1);
    // Ignore HTML-looking strings inside raw-text elements until their own
    // closer. A malformed region must never consume the rest of the story.
    if (top && (top.name === "script" || top.name === "style")
      && !(token.closing && token.name === top.name)) continue;
    // A complete thinking region is not invalidated by fake/incomplete status
    // tags quoted in its reasoning. Only matching delimiters count inside it.
    if (top?.hidden && token.name !== top.name) continue;
    if (token.name === "details") detailsDepth = Math.max(0, detailsDepth + (token.closing ? -1 : token.single ? 0 : 1));
    const ordinaryHtmlSummary = token.name === "summary" && (token.html || detailsDepth > 0);
    const foldKind = token.foldLabel ? normalizeTag(token.foldLabel) : "";
    const isHidden = token.name === "#fold" ? Boolean(top?.hidden) || hidden.has(foldKind) : hidden.has(token.name);
    const label = ordinaryHtmlSummary ? undefined : token.name === "#fold" && token.foldLabel
      ? labels.get(foldKind) || token.foldLabel : labels.get(token.name);
    const htmlBreak = token.name === "br" || token.name === "hr" ||
      token.closing && /^(?:p|div|li|section|article|main|header|footer|h[1-6]|blockquote|tr|details|summary)$/.test(token.name);
    const edit: Edit = { start: token.start, end: token.end, replacement: htmlBreak ? "\n" : "" };
    edits.push(edit);
    if (token.single || !(token.name === "#fold" || isHidden || label)) continue;
    if (!token.closing) {
      stack.push({ ...token, hidden: isHidden, label, openingEdit: edit });
      continue;
    }
    if (top?.name !== token.name) {
      // Crossing presentation/technical tags are ambiguous. Preserve their
      // text instead of deleting everything up to some distant later closer.
      stack.length = 0;
      continue;
    }
    stack.pop();
    if (top.hidden) {
      edits.push({ start: top.start, end: token.end });
    } else if (top.label && text.slice(top.end, token.start).trim()) {
      // Heading separates adjacent fields/cards without changing their text.
      const nested = stack.some(parent => parent.label === top.label);
      top.openingEdit.replacement = nested ? "\n" : "\n\n【" + top.label + "】\n";
      edit.replacement = nested ? "\n" : "\n\n";
    }
  }
  edits.sort((a, b) => a.start - b.start || b.end - a.end);
  let output = "";
  cursor = 0;
  for (const edit of edits) {
    if (edit.end <= cursor) continue;
    if (edit.start >= cursor) {
      output += text.slice(cursor, edit.start) + (edit.replacement || "");
    }
    cursor = edit.end;
  }
  const remaining = output + text.slice(cursor);
  // Collapse generated display-region gaps only in prose, never inside a
  // literal multiline code example.
  let cleaned = "";
  cursor = 0;
  for (const fence of storyFenceRanges(remaining)) {
    cleaned += remaining.slice(cursor, fence.start).replace(/\n{3,}/g, "\n\n");
    cleaned += remaining.slice(fence.start, fence.end);
    cursor = fence.end;
  }
  return (cleaned + remaining.slice(cursor).replace(/\n{3,}/g, "\n\n")).trim();
}
