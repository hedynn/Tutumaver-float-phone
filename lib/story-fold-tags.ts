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
