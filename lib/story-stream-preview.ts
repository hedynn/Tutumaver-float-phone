const HIDDEN_STORY_TAGS = ["think", "thinking", "thought", "reasoning", "summary", "story_status", "story_theater", "script", "style", "template"];
const STORY_MARKUP = /<!--[\s\S]*?(?:-->|$)|<\/?([\p{L}_][\p{L}\p{N}_:.-]*)(?:[^<>"']|"[^"]*"|'[^']*')*>|<(?:\/?[\p{L}_!?][\s\S]*|\/?)$/gu;
const BLOCK_TAGS = new Set(["br", "p", "div", "li", "hr"]);

/** Partial model text is only a plain-text preview. Keep reasoning, folded tails,
 *  HTML and still-incomplete tag prefixes out until the normal final renderer runs. */
export function getStoryStreamPreview(raw: string, foldTags: readonly string[] = []): string {
  const hidden = new Set([...HIDDEN_STORY_TAGS, ...foldTags.map(tag => tag.trim().toLowerCase())]);
  const stack: string[] = [];
  let from = 0;
  let text = "";
  for (const match of raw.matchAll(STORY_MARKUP)) {
    const index = match.index ?? 0;
    const markup = match[0];
    const tag = match[1]?.toLowerCase();
    if (stack.length === 0) text += raw.slice(from, index);
    from = index + markup.length;
    if (!tag) continue;
    if (hidden.has(tag)) {
      if (markup.startsWith("</")) {
        const opener = stack.lastIndexOf(tag);
        if (opener >= 0) stack.splice(opener);
      } else if (!markup.endsWith("/>")) {
        stack.push(tag);
      }
    } else if (stack.length === 0 && (tag === "br" || (markup.startsWith("</") && BLOCK_TAGS.has(tag)))) {
      text += "\n";
    }
  }
  if (stack.length === 0) text += raw.slice(from);
  return text.replace(/\r\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
}

/** Batch fast chunks so the reader never re-renders for every tiny network frame. */
export function createStoryPreviewWriter(
  emit: (text: string) => void,
  foldTags: readonly string[],
  clean: (raw: string) => string,
  signal?: AbortSignal,
) {
  let raw = "";
  let last = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let emittedAt = 0;
  const flush = () => {
    timer = undefined;
    if (stopped || signal?.aborted) return;
    const text = getStoryStreamPreview(clean(raw), foldTags);
    if (text === last) return;
    last = text;
    emittedAt = Date.now();
    emit(text);
  };
  return {
    push(delta: string) {
      if (stopped || signal?.aborted || !delta) return;
      raw += delta;
      if (timer !== undefined) return;
      const wait = 80 - (Date.now() - emittedAt);
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    },
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      raw = "";
    },
  };
}

/** Each reader instance owns isolated, in-memory previews. The message list is not
 *  re-rendered by chunks; only the indicator for that particular branch subscribes. */
export function createStoryStreamPreviews() {
  const current = new Map<string, string>();
  const listeners = new Map<string, Set<() => void>>();
  return {
    get(sessionId: string) { return current.get(sessionId) || ""; },
    subscribe(sessionId: string, notify: () => void) {
      const set = listeners.get(sessionId) ?? new Set<() => void>();
      set.add(notify);
      listeners.set(sessionId, set);
      return () => {
        set.delete(notify);
        if (!set.size) listeners.delete(sessionId);
      };
    },
    set(sessionId: string, text: string) {
      if ((current.get(sessionId) || "") === text) return;
      if (text) current.set(sessionId, text);
      else current.delete(sessionId);
      listeners.get(sessionId)?.forEach(notify => notify());
    },
  };
}
