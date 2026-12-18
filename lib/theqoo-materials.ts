import type { WorldBookConfig } from "./settings-types";

export type ForumMaterial = { id: string; label: string; content: string; constant: boolean; rank: number };
function score(text: string, query: string): number {
  const lower = text.toLowerCase();
  const terms = new Set((query.toLowerCase().match(/[a-z0-9_]{3,}|[\u3400-\u9fff]{2,}|[\u3040-\u30ff\uac00-\ud7af]{2,}/g) || [])
    .flatMap(w => /[^a-z0-9_]/.test(w) ? Array.from({length:w.length-1},(_,i)=>w.slice(i,i+2)) : [w]));
  return [...terms].reduce((sum,t)=>sum+(lower.includes(t)?1:0),0);
}
export function forumMaterialCandidates(books: WorldBookConfig[], query: string, random = Math.random): ForumMaterial[] {
  const all = books.flatMap((book,b)=>book.entries.filter(e=>!e.disable).map((entry,i)=>({
    id:`b${b}e${i}`, label:`${book.name} / ${entry.comment || entry.key || "资料"}`,
    content:entry.content, constant:entry.constant, rank:score(`${entry.comment} ${entry.key} ${entry.content}`,query),
  })));
  // Reservoir-style random ordering gives later entries a chance without copying the full book.
  const ranked = all.filter(e=>e.rank>0 || e.constant).sort((a,b)=>Number(b.constant)-Number(a.constant)||b.rank-a.rank).slice(0,18);
  const ids = new Set(ranked.map(e=>e.id));
  const old = random()<.4 ? all.filter(e=>!ids.has(e.id)).map(e=>({e,r:random()})).sort((a,b)=>a.r-b.r).slice(0,4).map(x=>x.e) : [];
  return [...ranked,...old];
}
export function forumMaterialText(entries: ForumMaterial[], ids: string[], budget = 6000): string {
  const selected = new Set(ids);
  let remaining=budget;
  return entries.filter(e=>e.constant || selected.has(e.id)).sort((a,b)=>Number(b.constant)-Number(a.constant)||b.rank-a.rank).flatMap(e=>{
    if(remaining<=0)return [];
    const text=`${e.label}：${e.content}`.slice(0,Math.min(1800,remaining));remaining-=text.length+1;return [text];
  }).join("\n");
}
