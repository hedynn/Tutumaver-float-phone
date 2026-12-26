import type { PresetConfig, Prompt } from "./settings-types";

/** The same baseline switch as the preset assembler (prompt_order wins). */
export function storyPresetPromptEnabled(preset: PresetConfig, prompt: Prompt): boolean {
  return preset.prompt_order?.find(item => item.identifier === prompt.identifier)?.enabled ?? prompt.enabled;
}

/** A branch's explicit checkbox list owns non-marker choices only. Never mutate the bound preset. */
export function selectStoryPresetPrompts(preset: PresetConfig | null, selectedIds?: string[]): PresetConfig | null {
  if (!preset || selectedIds === undefined) return preset;
  const allowed = new Set(selectedIds);
  const eligible = new Set(preset.prompts.filter(prompt => !prompt.marker && prompt.content?.trim()).map(prompt => prompt.identifier));
  return {
    ...preset,
    prompts: preset.prompts.map(prompt => eligible.has(prompt.identifier) ? { ...prompt, enabled: allowed.has(prompt.identifier) } : prompt),
    prompt_order: preset.prompt_order?.map(item => eligible.has(item.identifier) ? { ...item, enabled: allowed.has(item.identifier) } : item),
  };
}
