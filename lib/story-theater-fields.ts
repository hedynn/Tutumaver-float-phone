// Find display slots in authored HTML, never in script/style, attributes or template code.
// Keep source offsets rather than reserializing a third-party document.
import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";

const slotPattern = /\{\{\s*([\p{L}_][\p{L}\p{N}_-]*)\s*\}\}/gu;
const literalElements = new Set(["script", "style", "template", "noscript", "textarea", "iframe", "xmp", "plaintext", "noembed", "noframes", "code", "pre"]);

export function theaterTextSlots(html: string) {
  const slots: { key: string; start: number; end: number }[] = [];
  // Existing schemes that explicitly consume raw text own their own interpolation.
  if (!html.includes("{{") || /\{\{RAW\}\}|\b(?:STORY_RAW|THEATER_RAW|STATUS_RAW)\b/.test(html)) return slots;
  function walk(node: Tree.Node) {
    if ("tagName" in node && (node.namespaceURI !== "http://www.w3.org/1999/xhtml" || literalElements.has(node.tagName))) return;
    if ("childNodes" in node) node.childNodes.forEach(walk);
    else if ("value" in node && node.sourceCodeLocation) {
      const { startOffset, endOffset } = node.sourceCodeLocation;
      const source = html.slice(startOffset, endOffset);
      if (source.includes("<")) return; // Do not rewrite markup from recovered/malformed text.
      for (const m of source.matchAll(slotPattern)) {
        if (m[1] !== "RAW") slots.push({ key: m[1], start: startOffset + m.index!, end: startOffset + m.index! + m[0].length });
      }
    }
  }
  walk(parse(html, { sourceCodeLocationInfo: true }));
  return slots.sort((a, b) => a.start - b.start);
}

export function bindTheaterTextSlots(html: string, slots: ReturnType<typeof theaterTextSlots>, raw: string) {
  if (!slots.length) return { html, matched: false };
  const fields = new Map<string, string>();
  for (const line of raw.split(/\r\n?|\n/)) {
    const m = line.trim().match(/^([\p{L}_][\p{L}\p{N}_-]*)\s*[=＝:：]\s*(.*)$/u);
    if (m && m[2]) fields.set(m[1], m[2]);
  }
  let offset = 0, out = "";
  for (const { key, start, end } of slots) {
    const value = fields.get(key);
    if (value === undefined || start < offset) continue;
    // Braces are also encoded so a literal "{{RAW}}" in a value cannot trigger a second substitution.
    const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/{/g, "&#123;").replace(/}/g, "&#125;");
    out += html.slice(offset, start) + escaped;
    offset = end;
  }
  return { html: offset ? out + html.slice(offset) : html, matched: !!offset };
}
