/** An omitted or malformed decision must never consume a different pending comment. */
export function readReplyDecisions<T>(slots: T[], rows: unknown) {
  if (!Array.isArray(rows)) throw Error("没有收到评论处理结果，已保留待回复评论");
  const result = new Map<T, {name:string; original:string; translated:string; liked:boolean; saved:boolean}>();
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.slot) || row.slot < 1 || row.slot > slots.length) continue;
    const slot = slots[row.slot - 1];
    if (result.has(slot) || typeof row.reply !== "boolean") continue;
    const original = row.reply && typeof row.original === "string" ? row.original.trim() : "";
    if (row.reply && !original) continue;
    const translated = typeof row.translated === "string" ? row.translated.trim() : "";
    const name = typeof row.name === "string" ? row.name.trim() : "";
    result.set(slot, { name, original, translated, liked:row.liked===true, saved:row.saved===true });
  }
  if (slots.length && !result.size) throw Error("缺少有效回复编号，已保留待回复评论");
  return result;
}
