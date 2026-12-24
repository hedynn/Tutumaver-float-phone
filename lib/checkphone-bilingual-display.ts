import { containsChinese, normalizeBilingualTextInput, splitBilingualText } from "./bilingual-text";

type CheckPhoneBilingualPair = { original: string; translated: string; translationLabel?: "英文" };

/** View-only fallback for a reversed Chinese/English sentence pair from the model.
 * Keep generic bilingual parsing and stored text unchanged. Ambiguous labels,
 * codes, tables and multi-pipe text are deliberately not treated as reversed. */
export function splitCheckPhoneBilingualDisplay(text: string): CheckPhoneBilingualPair | null {
  const normalized = normalizeBilingualTextInput(text).trim();
  const normal = splitBilingualText(normalized);
  if (normal) return normal;
  if (normalized.includes("\n") || normalized.includes("\x60") || /[<>]/.test(normalized)) return null;
  const parts = normalized.split("|");
  if (parts.length !== 2) return null;
  const [chinese, english] = parts.map(part => part.trim());
  const han = chinese.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const words = english.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)?.length ?? 0;
  // Both sides must look like natural complete sentences, not field headings or product labels.
  if (han < 5 || han / (chinese.replace(/\s/g, "").length || 1) < 0.55 ||
      !/[。！？…]$/.test(chinese) || containsChinese(english) ||
      words < 4 || !/^[A-Z]/.test(english) || !/[.!?]$/.test(english) ||
      /https?:|www\.|[{}=\[\]\\]/i.test(english) ||
      !/^[A-Za-z0-9\s,.'’?!:;()–—-]+$/.test(english)) return null;
  return { original: chinese, translated: english, translationLabel: "英文" };
}
