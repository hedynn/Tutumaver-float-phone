import type { CSSProperties } from "react";

export const readingLabels = {
  body: "正文旁白",
  dialogue: "角色对白",
  thought: "心声",
  scene: "场景",
  accent: "强调与加粗",
  sound: "环境音效",
  quote: "引用",
  fold: "折叠文字",
  name: "人物名称",
  meta: "时间与字数",
};

export type ReadingKey = keyof typeof readingLabels;
export type ReadingColors = Partial<Record<ReadingKey, string>>;
export const readingKeys = Object.keys(readingLabels) as ReadingKey[];

export type ReadingPalette = { name: string; colors: ReadingColors };

export function readPalettes(value: unknown): ReadingPalette[] {
  const palettes: ReadingPalette[] = [];
  if (!Array.isArray(value)) return palettes;
  for (const item of value) {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!name || palettes.some(p => p.name === name)) continue;
    const colors: ReadingColors = {};
    for (const key of readingKeys) {
      const color = item.colors?.[key];
      if (typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color)) colors[key] = color.toLowerCase();
    }
    if (Object.keys(colors).length) palettes.push({ name, colors });
  }
  return palettes;
}

export function readingCardStyle(transparency: number, colors?: ReadingColors): CSSProperties {
  const vars: Record<string, string> = { "--story-card-fill": (100 - transparency) + "%" };
  for (const key of readingKeys) {
    const value = colors?.[key];
    if (value && /^#[a-f0-9]{6}$/i.test(value)) vars["--story-ink-" + key] = value;
  }
  return vars as CSSProperties;
}
