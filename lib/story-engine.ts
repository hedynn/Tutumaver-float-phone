import { storyFoldTags } from "./story-fold-tags";
import { loadCharacters } from "./character-storage";
import {
  loadBindingConfig,
  loadApiConfigs,
  loadPresets,
  loadRegexes,
  loadWorldBooks,
  resolveBinding,
  resolveUserIdentity,
} from "./settings-storage";
import type { ApiConfig, PresetConfig, RegexConfig, WorldBookConfig } from "./settings-types";
import { assemblePromptPayload, isShortTermHistoryEnabled, type LLMMessage } from "./llm-prompt-assembler";
import { previewMessagesForApi, sendLLMRequest, sendLLMStreamRequest, stripPresetTexts, ChatEngineError } from "./chat-engine";
import { createStoryPreviewWriter } from "./story-stream-preview";
import { loadMemoryConfig } from "./memory-storage";
import { retrieveCoreMemoriesForPrompt, retrieveMemoriesForPrompt } from "./memory-service";
import { formatCoreMemories, formatLongTermMemories } from "./memory-injector";
import { prepareShortTermContext } from "./short-term-assembler";
import { loadStoryOfflineContinuityEntries } from "./chat-offline-context";
import { buildCalendarScheduleMarker, getCurrentCalendarScheduleForPrompt } from "./calendar-storage";
import { getWeekStartIso } from "./calendar-utils";
import { parseStoryResponse } from "./story-parser";
import { longShotTailTags, resolveLongShotPrompt, resolveStoryLongShot } from "./story-long-shot";
import { STORY_PARSER_VERSION } from "./story-parser";
import {
  isSoloStoryId, soloStoryId, loadStoryMessages, replaceStoryMessages, resolveActiveStorySchemes, snapshotStoryTailRender,
  STORY_DEFAULT_STATUS_SCHEME, STORY_DEFAULT_STATUS_HTML_SCHEME,
  STORY_DEFAULT_THEATER_SCHEME, STORY_DEFAULT_FURRY_THEATER_SCHEME,
  type StoryCharacterSettings, type StoryMessage, type StoryTailScheme, type StoryTailRenderSnapshot,
} from "./story-storage";
import { loadChatSessions, type ChatMessage } from "./chat-storage";
import { formatStoryPhoneContext, loadStoryPhoneMessages } from "./story-phone-context";
import { selectStoryPresetPrompts } from "./story-preset-selection";
import { MacroEngine } from "./macro-engine";

const DEFAULT_STORY_CONTEXT_EXCLUDED_TAGS = "think,thinking,story_theater";
const STORY_VOICE_FORMAT_PROMPT = `# 剧情正文格式
请使用以下统一的剧情正文语义格式：
- 「对白」：仅包裹角色真正说出口的人声；每次说话分别包裹，不要在括号内重复角色名。
- *心声*：包裹角色没有说出口的内心想法。
- 【场景】：单独一行，用于地点、时间或场景过场。
- ~强调~：只强调需要突出的短语。
- “……”：只用于物品、动作、环境等非人声发出的声音，不作为角色对白。
- 对白标点唯一格式：无论用户或历史消息里的对话使用什么标点形式（“”、""、『』、''等），你输出的角色对白一律使用「」，不要模仿用户的标点。
旁白、动作以及用户的话不得写进「」；不要解释这些格式，也不要输出额外的语音清单。`;

export type StoryGenerationOptions = {
  sessionFoldTags?: string;
  sessionContextExcludedTags?: string;
  settings?: StoryCharacterSettings;
  floatingChatContext?: string;
  /** 多人剧情角色列表；第一个角色仍作为 API、预设和语音绑定的主角色。 */
  participantIds?: string[];
  storyMemory?: {
    independent?: boolean;
    inheritRecentMemory?: boolean;
    startedAt?: string;
    /** Historical retries only: never read knowledge recorded after the original turn. */
    beforeTimestamp?: string;
    historicalPhoneSessionId?: string;
  };
  signal?: AbortSignal;
  onStreamPreview?: (text: string) => void;
};

function storyBindingId(id: string) {
  return isSoloStoryId(id) ? undefined : id;
}

function resolveStoryCharacter(id: string) {
  if (!isSoloStoryId(id)) return loadCharacters().find((item) => item.id === id);
  const identity = resolveUserIdentity(undefined, "story");
  if (id !== soloStoryId(identity)) throw new ChatEngineError("剧情用户已切换，请重新打开独自番外。");
  return {
    id, name: "旁白", avatar: identity?.avatarUrl || null,
    persona: "你是故事的叙述者，不作为人物出场。用户是这篇番外的唯一主角。",
    createdAt: "", updatedAt: "",
  };
}

function storyPerspectivePrompt(settings: StoryCharacterSettings | undefined, userName: string): string {
  const rule = settings?.userPerspective === "third"
    ? "使用第三人称指代用户，不以“你”叙述用户。"
    : settings?.userPerspective === "username"
      ? "使用用户名“" + userName + "”指代用户。"
      : "始终用第二人称“你”指代用户，包括动作、感受和场景转换。不要改用姓名、她、他、TA 或第三人称代称。";
  return "【本轮正文叙事人称】旁白中涉及用户（" + userName + "）时，" + rule
    + "即使历史、文风示例或番外设定使用其他人称，也遵循此设置。其他角色仍按各自身份叙述，直接引语保留说话者的自然称呼。";
}

function storyLengthPrompt(settings?: StoryCharacterSettings): string {
  const min = Math.max(50, Math.min(10000, settings?.minChars ?? 800));
  const preferred = settings?.maxChars ?? 1500;
  return [
    `【本轮正文篇幅】本轮剧情正文必须至少写满 ${min} 字，未达到最低字数前不要收尾或进入摘要。只计算本轮正文，思考、摘要、状态栏和小剧场均不计入。`,
    preferred > min ? `建议上限为 ${preferred} 字，无需写满，情节需要时可超出。` : "允许超过最低字数，按情节自然收尾。",
    "通过推进情节、展开场景和人物互动写足篇幅，避免重复或灌水。",
  ].join("");
}

// 仅为未改写的内置契约补齐闭合标签。自定义契约（含改过的内置方案）保持原文。
function storyTailPrompt(scheme: StoryTailScheme | null, kind: "status" | "theater"): string {
  const prompt = scheme?.prompt?.trim();
  if (!prompt) return "";
  const defaults = kind === "status"
    ? [STORY_DEFAULT_STATUS_SCHEME, STORY_DEFAULT_STATUS_HTML_SCHEME]
    : [STORY_DEFAULT_THEATER_SCHEME, STORY_DEFAULT_FURRY_THEATER_SCHEME];
  if (!defaults.some(item => item.id === scheme?.id && item.prompt === prompt)) return prompt;
  const tag = `story_${kind}`;
  return prompt.replace(`<${tag}>`, `一组完整的 <${tag}>…</${tag}>，将省略号替换为本轮实际内容`);
}

function buildStorySettingsPrompt(
  settings: StoryCharacterSettings | undefined,
  proseStyle: ReturnType<typeof resolveActiveStorySchemes>["proseStyle"],
): string {
  if (!settings) return "";
  return [
    "# 当前剧情 APP 专属生成设置",
    // 新建方案 prompt 留空时不注入（避免出现“文风方案【xxx】：”这样的空行）
    proseStyle?.prompt?.trim() ? `正文文风方案【${proseStyle.name}】（仅约束写作风格，不是尾部输出格式）：${proseStyle.prompt.trim()}` : (settings.proseStyle ? `文风：${settings.proseStyle}。` : ""),
    proseStyle?.prompt?.trim() ? "" : (settings.proseStylePrompt?.trim() || ""),
    settings.extraPrompt?.trim() || "",
    ...(settings.customPromptEntries || []).filter((item) => item.enabled && item.content.trim()).map((item) => `专属条目【${item.name || "未命名"}】：${item.content.trim()}`),
  ].filter(Boolean).join("\n");
}

export type StoryGenerationResult = {
  rawText: string;
  renderedText: string;
  storySummary: string;
  regexSignature: string;
  parserVersion: number;
  tailRenderSnapshot: StoryTailRenderSnapshot;
  promptMessages: LLMMessage[];
  model: string;
  presetName: string;
};

export type StoryPreviewResult = {
  messages: LLMMessage[];
  characterName: string;
  model: string;
  presetName: string;
};

function escapeTagName(tag: string): string {
  return tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripContextExcludedTags(text: string, excludedTags?: string): string {
  const tags = Array.from(new Set((excludedTags ?? DEFAULT_STORY_CONTEXT_EXCLUDED_TAGS).split(",").map(t => t.trim()).filter(Boolean)));
  if (tags.length === 0) return text;

  const tagAlternation = tags.map(escapeTagName).join("|");
  const rx = new RegExp(`<(${tagAlternation})>[\\s\\S]*?<\\/\\1>`, "gi");
  return text.replace(rx, "").replace(/\n{3,}/g, "\n\n").trim();
}

function toHistoryMessage(message: StoryMessage, contextExcludedTags?: string): ChatMessage {
  return {
    id: message.id,
    sessionId: message.sessionId,
    role: message.role,
    content: stripContextExcludedTags(message.rawContent, contextExcludedTags),
    status: "sent",
    createdAt: message.createdAt,
  };
}

function resolveStoryConfigs(characterId: string): {
  apiConfig: ApiConfig;
  preset: PresetConfig | null;
  regexes: RegexConfig[];
  worldBooks: WorldBookConfig[];
  regexSignature: string;
  summaryTag: string;
} {
  const character = resolveStoryCharacter(characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }

  const bindings = loadBindingConfig();
  const activeSlot = resolveBinding(bindings, storyBindingId(characterId), "story");
  if (!activeSlot.apiConfigId) {
    throw new ChatEngineError(`No API Configuration bound for ${character.name}. Please go to Settings -> 绑定管理 -> 剧情 to assign one.`);
  }

  const apiConfig = loadApiConfigs().find((config) => config.id === activeSlot.apiConfigId);
  if (!apiConfig) {
    throw new ChatEngineError(`API Configuration not found for ${character.name}.`);
  }

  const presets = loadPresets(storyBindingId(characterId));
  let preset = activeSlot.presetId ? presets.find((item) => item.id === activeSlot.presetId) || null : null;
  if (!preset) {
    preset = presets.find((item) => item.builtIn) ?? null;
  }

  const allRegexes = loadRegexes();
  const charBinding = bindings.characterBindings.find((item) => item.characterId === characterId);
  const storyOverrideRegexIds = charBinding?.appOverrides.story?.regexIds;
  const regexIds = storyOverrideRegexIds && storyOverrideRegexIds.length > 0
    ? storyOverrideRegexIds
    : activeSlot.regexIds || [];
  const regexes = regexIds
    .map((id) => allRegexes.find((regex) => regex.id === id))
    .filter(Boolean) as RegexConfig[];

  const allWorldBooks = loadWorldBooks();
  const worldBooks = (activeSlot.worldBookIds || [])
    .map((id) => allWorldBooks.find((worldBook) => worldBook.id === id))
    .filter(Boolean) as WorldBookConfig[];
  const summaryTag = preset?.story_summary_tag?.trim() || "summary";

  return {
    apiConfig,
    preset,
    regexes,
    worldBooks,
    regexSignature: [
      ...regexes.map((regex) => `${regex.id}:${regex.updatedAt}`),
      `summary:${summaryTag}`,
      ...(longShotTailTags(resolveStoryLongShot(regexes)).length ? ["long-shot:v1"] : []),
    ].join("|"),
    summaryTag,
  };
}

export function getStoryRenderSignature(characterId: string): { regexSignature: string; parserVersion: number; regexes: RegexConfig[] } {
  const { regexSignature, regexes } = resolveStoryConfigs(characterId);
  return {
    regexSignature,
    parserVersion: STORY_PARSER_VERSION,
    regexes,
  };
}

export async function generateStoryCompletion(
  characterId: string,
  history: StoryMessage[],
  options?: StoryGenerationOptions,
): Promise<StoryGenerationResult> {
  const character = resolveStoryCharacter(characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }

  const { apiConfig, preset: resolvedPreset, regexes, worldBooks, regexSignature, summaryTag } = resolveStoryConfigs(characterId);
  const preset = selectStoryPresetPrompts(resolvedPreset, options?.settings?.enabledPresetPromptIds);
  const effectiveFoldTags = storyFoldTags(options?.sessionFoldTags);
  const effectiveContextExcludedTags = options?.sessionContextExcludedTags?.trim() || DEFAULT_STORY_CONTEXT_EXCLUDED_TAGS;
  const activeSchemes = resolveActiveStorySchemes(options?.settings);
  const tailRenderSnapshot = snapshotStoryTailRender(activeSchemes);
  const llmMessages = await buildStoryPromptMessages(
    characterId,
    history,
    preset,
    regexes,
    worldBooks,
    effectiveContextExcludedTags,
    options?.settings,
    options?.floatingChatContext,
    options?.participantIds,
    options?.storyMemory,
    activeSchemes,
  );

  const userIdentity = resolveUserIdentity(storyBindingId(characterId), "story");
  const macroEngine = new MacroEngine(character.name, userIdentity?.name ?? "用户");

  const meta = { characterName: character.name };
  const requestOptions = {
    operation: "generateStoryCompletion",
    skipWorldline: isSoloStoryId(characterId) || options?.storyMemory?.independent === true,
    beforeTimestamp: options?.storyMemory?.beforeTimestamp,
    skipOutputRegex: true,
    appId: "story",
    appTags: ["story"],
    signal: options?.signal,
  };
  let rawOutput: string;
  if (options?.settings?.streamingEnabled === true) {
    const preview = options.onStreamPreview ? createStoryPreviewWriter(
      options.onStreamPreview,
      [...effectiveFoldTags.split(","), ...longShotTailTags(resolveStoryLongShot(regexes)), summaryTag || "", preset?.thinking_tag || ""],
      raw => stripPresetTexts(raw, preset),
      options.signal,
    ) : null;
    let reasoning = "";
    try {
      // The same provider gets one streaming request, not a second request for the preview.
      const result = await sendLLMStreamRequest(apiConfig, preset, llmMessages, regexes, meta, {
        ...requestOptions,
        skipTimestampStrip: true,
      }, {
        onDelta: delta => preview?.push(delta),
        onReasoningDelta: delta => { reasoning += delta; },
      });
      rawOutput = reasoning.trim() ? `<think>\n${reasoning}\n</think>\n\n${result.content}` : result.content;
    } finally {
      preview?.stop();
    }
  } else {
    rawOutput = await sendLLMRequest(apiConfig, preset, llmMessages, regexes, meta, {
      ...requestOptions,
      includeReasoning: true,
    });
  }

  const parsed = parseStoryResponse(rawOutput, regexes, {
    summaryTag,
    foldTags: effectiveFoldTags,
    macroEngine,
    activeTags: ["story"],
  });
  return {
    rawText: parsed.rawText,
    renderedText: parsed.renderedText,
    storySummary: parsed.summaryText,
    regexSignature,
    parserVersion: STORY_PARSER_VERSION,
    tailRenderSnapshot,
    promptMessages: llmMessages,
    model: apiConfig.defaultModel,
    presetName: preset?.name || "默认预设",
  };
}

async function buildStoryPromptMessages(
  characterId: string,
  history: StoryMessage[],
  preset: PresetConfig | null,
  regexes: RegexConfig[],
  worldBooks: WorldBookConfig[],
  contextExcludedTags: string = DEFAULT_STORY_CONTEXT_EXCLUDED_TAGS,
  settings?: StoryCharacterSettings,
  floatingChatContext?: string,
  participantIds?: string[],
  storyMemory?: StoryGenerationOptions["storyMemory"],
  activeSchemes = resolveActiveStorySchemes(settings),
): Promise<LLMMessage[]> {
  const character = resolveStoryCharacter(characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }

  const userIdentity = resolveUserIdentity(storyBindingId(characterId), "story");
  const excludeTags = contextExcludedTags.split(",").map(tag => tag.trim().toLowerCase());
  const longShot = resolveStoryLongShot(regexes);
  // A Long Shot theater follows the same history-exclusion preference as the native theater.
  const historyExclusions = longShot.theater && excludeTags.includes("story_theater")
    ? `${contextExcludedTags},loom` : contextExcludedTags;
  const solo = isSoloStoryId(characterId);
  const independent = solo || Boolean(storyMemory?.independent);
  const branchHistory = independent ? history.filter(message => message.kind !== "floating-chat-transcript") : history;
  const historyMessages = branchHistory.map((message) => toHistoryMessage(message, historyExclusions));
  const memConfig = loadMemoryConfig();
  const beforeTimestamp = storyMemory?.beforeTimestamp;
  const afterTimestamp = storyMemory?.inheritRecentMemory === false ? storyMemory.startedAt : undefined;
  const offlineContinuity = !independent && new Set(participantIds ?? [characterId]).size <= 1
    && memConfig.shortTermAllowedSources?.chat !== false && isShortTermHistoryEnabled(preset)
    ? loadStoryOfflineContinuityEntries(characterId, {
      userIdentityId: userIdentity?.id,
      afterTimestamp,
      // Retrying an older turn must not reveal offline events recorded after that turn.
      throughTimestamp: beforeTimestamp || historyMessages.at(-1)?.createdAt,
      contextExcludedTags,
    }) : [];
  const context = independent
    ? {
      recentBlocks: [],
      truncatedHistory: historyMessages,
      wbActivationContext: historyMessages.slice(-10).map((message) => message.content).join("\n"),
      unifiedRecentItems: [],
    }
    : prepareShortTermContext(characterId, "story", {
      userName: userIdentity?.name ?? "用户",
      history: historyMessages,
      afterTimestamp,
      beforeTimestamp,
      additionalTimelineEntries: offlineContinuity,
    });
  const { recentBlocks, truncatedHistory, wbActivationContext, unifiedRecentItems } = context;

  let memories: Awaited<ReturnType<typeof retrieveMemoriesForPrompt>> | null = null;
  let coreMemories: Awaited<ReturnType<typeof retrieveCoreMemoriesForPrompt>> | null = null;
  if (!independent) {
    [memories, coreMemories] = await Promise.all([
      retrieveMemoriesForPrompt(characterId, wbActivationContext, memConfig, { beforeTimestamp }).catch(() => null),
      retrieveCoreMemoriesForPrompt(characterId, memConfig, { beforeTimestamp }).catch(() => null),
    ]);
  }

  const now = beforeTimestamp ? new Date(beforeTimestamp) : new Date();

  const messages = assemblePromptPayload({
    
    character,
    history: truncatedHistory,
    preset,
    worldBooks,
    regexes,
    userIdentity,
    appId: "story",
    independentStory: independent,
    soloStory: solo,
    scheduleSummary: independent ? "" : buildCalendarScheduleMarker("character", characterId, getWeekStartIso(now)),
    currentSchedule: independent ? "" : getCurrentCalendarScheduleForPrompt("character", characterId, now),
    coreMemories: coreMemories ? formatCoreMemories(coreMemories) : "",
    longTermMemories: memories ? formatLongTermMemories(memories) : "", memoryRecallEntries: memories || [],
    worldBookActivationContext: wbActivationContext,
    recentBlocks,
    unifiedRecentItems,
  });
  // 新分线可能还没有 settings，尾部仍按设置页显示的公用方案解析。
  const { proseStyle, status, theater } = activeSchemes;
  const settingsPrompt = buildStorySettingsPrompt(settings, proseStyle);
  const tailPrompts = [
    resolveLongShotPrompt("status", longShot) || storyTailPrompt(status, "status"),
    resolveLongShotPrompt("theater", longShot) || storyTailPrompt(theater, "theater"),
  ].filter(Boolean);
  const participantCharacters = Array.from(new Set(solo ? [] : participantIds || []))
    .map((id) => loadCharacters().find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  if (participantCharacters.length > 1) {
    const roster = participantCharacters.map((item, index) => {
      const profile = item.briefPersona?.trim() || item.personality?.trim() || item.persona?.trim();
      return `${index + 1}. ${item.name}${profile ? `：${profile}` : ""}`;
    }).join("\n");
    messages.push({
      role: "system",
      content: `# 多人见面剧情\n当前场景共有以下角色：\n${roster}\n请让每个角色保持各自人设、称呼和行动逻辑，按场景自然分配对白与反应；不要把多人合并成同一个说话者，也不要代替用户决定行动。`,
    });
  }
  if (independent && !solo) {
    messages.push({ role: "system", content: "# 独立剧情\n本分线不参考角色既有短期、核心或长期记忆，只根据角色设定和本分线已经发生的内容继续。" });
  }
  if (settingsPrompt) messages.push({ role: "system", content: settingsPrompt });
  // A supplied string carries no trusted timestamp. Rebuild it from stored,
  // eligible messages for historical retries, before applying the 30-row window.
  let phoneContext = floatingChatContext;
  if (beforeTimestamp) {
    phoneContext = undefined;
    if (!independent && settings?.floatingPhoneInContext && storyMemory?.historicalPhoneSessionId) {
      const session = loadChatSessions().find(item => item.id === storyMemory.historicalPhoneSessionId);
      const participants = participantIds?.length ? participantIds : [characterId];
      const matches = session && (session.isGroup
        ? participants.length > 1 && participants.every(id => session.participantIds?.includes(id))
        : participants.length === 1 && session.contactId === characterId);
      if (session && matches) {
        const phoneUser = resolveUserIdentity(session.isGroup ? undefined : characterId, session.isGroup ? "group_chat" : "chat");
        phoneContext = formatStoryPhoneContext(loadStoryPhoneMessages(session.id, beforeTimestamp), character.name, phoneUser?.name || "用户");
      }
    }
  }
  if (!independent && settings?.floatingPhoneInContext && phoneContext?.trim()) {
    messages.push({ role: "system", content: `# 悬浮小手机最近线上聊天\n以下记录用于衔接线上与线下剧情，不要逐字复述：\n${phoneContext.trim()}` });
  }
  messages.push({ role: "system", content: [
    STORY_VOICE_FORMAT_PROMPT,
    solo ? "【独自番外】以用户（" + (userIdentity?.name?.trim() || "我") + "）为唯一主角，围绕主角自己的经历展开。旁白不出场，不默认安排见面、恋爱或绑定角色。仅在用户设定或本篇情节需要时引入配角。" : "",
    storyPerspectivePrompt(settings, userIdentity?.name?.trim() || "用户"),
    storyLengthPrompt(settings),
    tailPrompts.length ? "【本轮附加输出】逐项遵循下列方案的位置、格式与触发条件。按要求在正文后输出的内容依次列出，与正文和摘要分开，不要遗漏或重复。" : "",
    ...tailPrompts,
  ].filter(Boolean).join("\n") });
  return messages;
}

export async function previewStoryPromptPayload(
  characterId: string,
  history: StoryMessage[],
  options?: Pick<StoryGenerationOptions, "sessionContextExcludedTags" | "settings" | "floatingChatContext" | "participantIds" | "storyMemory">,
): Promise<StoryPreviewResult> {
  const character = resolveStoryCharacter(characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }
  const { apiConfig, preset: resolvedPreset, regexes, worldBooks } = resolveStoryConfigs(characterId);
  const preset = selectStoryPresetPrompts(resolvedPreset, options?.settings?.enabledPresetPromptIds);
  const effectiveContextExcludedTags = options?.sessionContextExcludedTags?.trim() || DEFAULT_STORY_CONTEXT_EXCLUDED_TAGS;
  const llmMessages = await buildStoryPromptMessages(characterId, history, preset, regexes, worldBooks, effectiveContextExcludedTags,
    options?.settings, options?.floatingChatContext, options?.participantIds, options?.storyMemory);
  return {
    messages: previewMessagesForApi(apiConfig, preset, llmMessages),
    characterName: character.name,
    model: apiConfig.defaultModel,
    presetName: preset?.name || "默认预设",
  };
}

export function rebuildStorySessionRenderCache(characterId: string, sessionId: string, options?: { sessionFoldTags?: string }): StoryMessage[] {
  const { regexSignature, parserVersion } = getStoryRenderSignature(characterId);
  const { regexes, summaryTag } = resolveStoryConfigs(characterId);
  const effectiveFoldTags = storyFoldTags(options?.sessionFoldTags);

  const character = resolveStoryCharacter(characterId);
  const userIdentity = resolveUserIdentity(storyBindingId(characterId), "story");
  const macroEngine = new MacroEngine(character?.name ?? "", userIdentity?.name ?? "用户");

  const rebuilt = loadStoryMessages(sessionId).map((message) => {
    if (message.role !== "assistant") {
      return {
        ...message,
        renderedContent: message.renderedContent || message.rawContent,
        regexSignature,
        parserVersion,
      };
    }
    const parsed = parseStoryResponse(message.rawContent, regexes, {
      summaryTag,
      foldTags: effectiveFoldTags,
      macroEngine,
      activeTags: ["story"],
    });
    return {
      ...message,
      renderedContent: parsed.renderedText,
      storySummary: parsed.summaryText || message.storySummary,
      regexSignature,
      parserVersion,
    };
  });
  replaceStoryMessages(sessionId, rebuilt);
  return rebuilt;
}

