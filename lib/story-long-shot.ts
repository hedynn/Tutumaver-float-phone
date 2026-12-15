import { matchesActiveTags } from "./content-tag-utils";
import type { RegexConfig, RegexRule } from "./settings-types";

const KINDS = ["status", "theater"] as const;
export type LongShotTailKind = typeof KINDS[number];
type LongShotTailRules = Partial<Record<LongShotTailKind, RegexRule>>;

const CONTRACT = {
  status: {
    tag: "status",
    nativeTag: "story_status",
    name: "暗黑场记状态栏",
    pattern: String.raw`/<status>([\s\S]*?)<\/status>\s*/g`,
    prompt: "在正文开头输出一组 <status>…</status>。里面只用纯文本，每行一项：时间：…、地点：…、在场：…。内心：… 可选。不要用竖线，不要同时输出 <story_status>，不要自行生成 HTML。",
  },
  theater: {
    tag: "loom",
    nativeTag: "story_theater",
    name: "群像Tab交互卡片",
    pattern: String.raw`/<loom>([\s\S]*?)<\/loom>\s*/g`,
    prompt: "正文末尾另写不影响主线的小剧场，用一组 <loom>…</loom> 包裹。每一幕另起一行写【人物·地点】，下一行写这幕正文；两幕用各自的标题区分。不要重复输出 <story_theater>，不要自行生成 HTML。",
  },
} as const;

function isPackRule(rule: RegexRule, kind: LongShotTailKind): boolean {
  const spec = CONTRACT[kind];
  return rule.scriptName.trim() === spec.name
    && rule.findRegex.trim() === spec.pattern
    && /<html[\s>]/i.test(rule.replaceString)
    && (kind !== "theater" || rule.replaceString.includes("RHR-FOLD:theater"));
}

/** Key on the two stock rule signatures, not import-generated IDs or editable group names. */
export function resolveStoryLongShot(regexes: RegexConfig[], tags: string[] = ["story"]): LongShotTailRules {
  const output: LongShotTailRules = {};
  for (const group of regexes) {
    if (!KINDS.every(kind => group.rules.some(rule => isPackRule(rule, kind)))) continue;
    for (const kind of KINDS) {
      const rule = group.rules.find(item => isPackRule(item, kind) && !item.disabled && !item.promptOnly
        && item.placement?.includes(2) && matchesActiveTags(item.tags, tags));
      if (rule && !output[kind]) output[kind] = rule;
    }
  }
  return output;
}

export function resolveLongShotPrompt(kind: LongShotTailKind, rules: LongShotTailRules): string {
  return rules[kind] ? `【长镜头格式】${CONTRACT[kind].prompt}` : "";
}

export function longShotTailTags(rules: LongShotTailRules): string[] {
  return KINDS.filter(kind => rules[kind]).map(kind => CONTRACT[kind].tag);
}

const MARKERS = {
  status: "\x00LONG_SHOT_STATUS\x00",
  theater: "\x00LONG_SHOT_THEATER\x00",
};

function hasUsableSource(kind: LongShotTailKind, content: string): boolean {
  return kind === "status"
    ? /(?:^|\n)\s*(?:时间|日期|位置|地点|场景|在场|人物|内心|独白|想法|OS)\s*[:：][ \t]*[^\s<]/i.test(content)
    : /【[^·】\r\n]+·[^】\r\n]+】\s*[^\s【<]/.test(content);
}

/** Only stamp an override via the imported rule's actual replacement. Preserve
 * malformed text through the native renderer when no native block was returned. */
export function prepareLongShotRendering(
  text: string, regexes: RegexConfig[], rules: LongShotTailRules, protectedBlocks: readonly string[],
) {
  const owners = new Map<RegexRule, LongShotTailKind>();
  for (const kind of KINDS) {
    const rule = rules[kind];
    if (!rule) continue;
    const spec = CONTRACT[kind];
    owners.set(rule, kind);
    text = text.split(MARKERS[kind]).join("");
    const nativeRx = new RegExp(`<${spec.nativeTag}>[\\s\\S]*?<\/${spec.nativeTag}>`, "i");
    const hasNative = nativeRx.test(text) || protectedBlocks.some(block => block.toLowerCase().startsWith(`<${spec.nativeTag}>`));
    const sourceRx = new RegExp(`<${spec.tag}>([\\s\\S]*?)<\/${spec.tag}>`, "gi");
    text = text.replace(sourceRx, (original, content: string) => {
      if (hasUsableSource(kind, content)) return original;
      if (hasNative || !content.trim()) return "";
      return `\n<${spec.nativeTag}>${content}</${spec.nativeTag}>\n`;
    });
  }
  const groups = owners.size ? regexes.map(group => ({
    ...group,
    rules: group.rules.map(rule => {
      const kind = owners.get(rule);
      return kind ? { ...rule, replaceString: MARKERS[kind] + "\n" + rule.replaceString + "\n" } : rule;
    }),
  })) : regexes;
  return { text, groups };
}

export function readLongShotOverrides(text: string, rules: LongShotTailRules) {
  const replaced = new Set<string>();
  for (const kind of KINDS) {
    if (!rules[kind] || !text.includes(MARKERS[kind])) continue;
    replaced.add(CONTRACT[kind].nativeTag);
    text = text.split(MARKERS[kind]).join("");
  }
  return { text, replaced };
}
