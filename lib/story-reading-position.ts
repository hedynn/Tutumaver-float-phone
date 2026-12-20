// A stream is plain text. Its final card may wrap paragraphs differently or
// replace the oldest rendered message when the history window is full.
function characterTop(node: Text, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.setEnd(node, offset + 1);
  return range.getBoundingClientRect().top;
}

export function captureStoryReading(stage: HTMLElement, allowWithoutPreview = false) {
  const preview = stage.querySelector(".story-stream-preview");
  if (!preview && !allowWithoutPreview) return null;
  const top = stage.getBoundingClientRect().top;
  const rows = Array.from(stage.querySelectorAll<HTMLElement>("[data-story-message-id]"));
  const anchor = rows.find(row => row.getBoundingClientRect().bottom > top) ?? rows.at(-1);
  const fallback = {
    scrollTop: stage.scrollTop,
    row: anchor,
    rowY: anchor ? anchor.getBoundingClientRect().top - top : 0,
    keepFirst: rows.length > 1 && anchor === rows[0],
    sample: "",
    y: 0,
  };
  if (!preview) return fallback;
  const text = preview.firstChild;
  const rect = preview.getBoundingClientRect();
  if (!(text instanceof Text) || rect.bottom <= top || rect.top >= top + stage.clientHeight) return fallback;
  const target = Math.max(rect.top, top + stage.clientHeight * 0.25);
  let low = 0, high = text.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (characterTop(text, mid) < target) low = mid + 1;
    else high = mid;
  }
  const match = /[^\s][^\n]{5,23}/u.exec(text.data.slice(low, low + 96));
  if (!match) return fallback;
  if (text.data.indexOf(match[0]) !== text.data.lastIndexOf(match[0])) return fallback;
  return { ...fallback, sample: match[0], y: characterTop(text, low + match.index) - top };
}

export function restoreStoryReading(stage: HTMLElement, saved: NonNullable<ReturnType<typeof captureStoryReading>>, id: string) {
  const top = stage.getBoundingClientRect().top;
  let target = saved.row && stage.contains(saved.row)
    ? stage.scrollTop + saved.row.getBoundingClientRect().top - top - saved.rowY
    : saved.scrollTop;
  const row = saved.sample && id && stage.querySelector(`[data-story-message-id="${CSS.escape(id)}"]`);
  if (row) {
    // Bold text and dialogue controls can split a single line across nodes.
    const sample = saved.sample.replace(/[*_`~]/g, "");
    const text = row.textContent ?? "";
    let offset = text.indexOf(sample);
    if (sample.length >= 6 && offset >= 0 && offset === text.lastIndexOf(sample)) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const part = node as Text;
        if (offset < part.length) {
          if (part.parentElement?.getClientRects().length) {
            target = stage.scrollTop + characterTop(part, offset) - top - saved.y;
          }
          break;
        }
        offset -= part.length;
      }
    }
  }
  const behavior = stage.style.scrollBehavior;
  stage.style.scrollBehavior = "auto";
  stage.scrollTop = target;
  stage.style.scrollBehavior = behavior;
  return target > stage.scrollHeight - stage.clientHeight + 1;
}
