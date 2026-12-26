import { defaultIdentityId } from "./settings-storage";
import { readPalettes, type ReadingColors, type ReadingPalette } from "./story-reading-colors";
import { storyFoldTags } from "./story-fold-tags";
import { STORY_DEFAULT_THEATER_RENDER } from "./story-theater-default-render";
export { STORY_DEFAULT_THEATER_RENDER } from "./story-theater-default-render";
import Dexie from "dexie";
import { formatChatTimestamp } from "./llm-prompt-assembler";
import { hydrateKvDb, kvGet, kvSet, kvCommitIfUnchanged, registerKvMigration } from "./kv-db";

export type StoryUiPrefs = {
  useSerifFont?: boolean;
  hideBubble?: boolean;
  hideAvatar?: boolean;
  hideTimestamp?: boolean;
  theme?: string;
  /** 是否启用剧情页的角色绑定语音。 */
  voiceEnabled?: boolean;
  /** 当前角色剧情页独立壁纸（data URL 或可访问 URL）。 */
  wallpaper?: string;
  /** Percentage of wallpaper visible through the reading card. */
  cardTransparency?: number;
  wallpaperTextColors?: ReadingColors;
  /** 是否在剧情输入栏显示自动阅读控制。 */
  autoReadingEnabled?: boolean;
  /** 自动阅读滚动速度，单位为像素/秒。 */
  autoReadingSpeed?: number;
  /** 是否在输入栏上方显示快捷输入面板按钮。 */
  quickInputEnabled?: boolean;
  /** 当前角色启用的快捷输入方案（存于公用方案仓库），仅保存选择。 */
  activeQuickInputSchemeId?: string;
  /** @deprecated 旧版按角色保存的快捷输入选项；已迁移进公用方案仓库。 */
  quickInputOptions?: string[];
  /** @deprecated 旧版按角色保存的插入光标位置；已迁移进公用方案仓库。 */
  quickInputCursor?: "left" | "middle" | "right";
};

export function storyCardTransparency(prefs: StoryUiPrefs) {
  const value = prefs.cardTransparency;
  return typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 30;
}

/** 快捷输入面板默认选项：成对引号 + 常用标点。 */
export const STORY_DEFAULT_QUICK_INPUT_OPTIONS = ["“”", "「」", "，", "？", "……"];

export type StoryTailScheme = {
  id: string;
  name: string;
  /** 写入生成提示词的输出格式/契约。 */
  prompt: string;
  /** 在沙盒 iframe 中运行的 HTML/CSS/JS 渲染模板。 */
  renderHtml?: string;
  /** 传给渲染模板的可编辑预览原文。 */
  preview: string;
};

// ── 剧情尾部内置方案（剧情设置页与小卷工具共用）──────────
// 渲染画布在沙盒 iframe 里运行，AI 输出原文经 window.STORY_RAW / {{RAW}} 注入。

const STORY_LEGACY_STATUS_RENDER = `<style>
:root{--bg:#fff;--text:#334155;--sub:#94a3b8;--line:#e2e8f0}
@media(prefers-color-scheme:dark){:root{--bg:#1c1c1e;--text:#e5e7eb;--sub:#94a3b8;--line:#334155}}
*{box-sizing:border-box}body{margin:0;background:transparent;color:var(--text);font:13px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
.status{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:2px}
.item{min-width:0;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.key{display:block;color:var(--sub);font-size:10px;margin-bottom:2px}.value{display:block;overflow-wrap:anywhere;white-space:pre-wrap}
</style>
<div id="status" class="status"></div>
<script>
const root=document.getElementById('status');
const rows=(window.STORY_RAW||'').split(/\\n+/).flatMap(line=>line.split(/\\s{2,}/)).map(v=>v.trim()).filter(Boolean);
for(const row of rows){const parts=row.split(/[｜|：:]/);const item=document.createElement('div');item.className='item';const key=document.createElement('span');key.className='key';key.textContent=parts.length>1?parts.shift().trim():'状态';const value=document.createElement('span');value.className='value';value.textContent=parts.join('｜').trim()||row;item.append(key,value);root.append(item)}
</script>`;

// Keep the previous built-in template for the editable HTML preset and to
// recognize exact stock copies saved before the layout changed.
export const STORY_DEFAULT_STATUS_RENDER = STORY_LEGACY_STATUS_RENDER
  .replace(
    /:root\{[\s\S]+?(?=<\/style>)/,
    `:root{--text:#3e3934;--sub:#746b61;--line:#e4ddd2}
@media(prefers-color-scheme:dark){:root{--text:#e7e1d8;--sub:#b7ab9f;--line:#50463b}}
*{box-sizing:border-box}body{margin:0;background:transparent;color:var(--text);font:13px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
.status{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:16px;row-gap:8px;padding:2px 0}
.item{min-width:0}.item.wide{grid-column:1/-1}
.item:not(.wide)+.wide{border-top:1px solid var(--line);padding-top:8px}
.key{display:block;color:var(--sub);font-size:11px;margin-bottom:2px}
.value{display:block;overflow-wrap:anywhere;white-space:pre-wrap}
`,
  )
  .replace(
    "item.append(key,value);root.append(item)",
    "if (/状态/.test(key.textContent)||value.textContent.length>24)item.classList.add('wide');item.append(key,value);root.append(item)",
  );

const STORY_LEGACY_THEATER_RENDER = `<style>
:root{--paper:#fffdf8;--text:#4b5563;--sub:#9a8f80;--line:#eadfce}
@media(prefers-color-scheme:dark){:root{--paper:#24211d;--text:#e7e1d8;--sub:#a89f94;--line:#4a433a}}
*{box-sizing:border-box}body{margin:0;background:transparent;color:var(--text);font:13px/1.8 Georgia,"Songti SC",serif}
.theater{position:relative;padding:16px 17px;border:1px solid var(--line);border-radius:14px;background:var(--paper)}
.title{margin-bottom:7px;color:var(--sub);font:10px/1.2 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;letter-spacing:.22em}.text{white-space:pre-wrap;overflow-wrap:anywhere}
</style>
<section class="theater"><div class="title">小剧场</div><div id="text" class="text"></div></section>
<script>document.getElementById('text').textContent=window.STORY_RAW||''</script>`;



export const STORY_DEFAULT_STATUS_SCHEME: StoryTailScheme = {
  id: "status-default",
  name: "关系温度卡",
  prompt: "在正文末尾输出 <story_status>，简洁记录当前时间、地点、关系温度和双方状态；内容会进入下一轮上下文。",
  renderHtml: STORY_DEFAULT_STATUS_RENDER,
  preview: "时间｜夜晚  地点｜窗边\n关系温度｜72%  状态｜靠近",
};

export const STORY_DEFAULT_STATUS_HTML_SCHEME: StoryTailScheme = {
  id: "status-html",
  name: "自定义 HTML 状态栏",
  prompt: "在正文末尾输出 <story_status>，依次记录时间、地点、关系与双方状态；只输出结构化纯文本，不要自行输出 HTML。内容会进入下一轮上下文。",
  renderHtml: STORY_LEGACY_STATUS_RENDER,
  preview: "时间｜夜晚  地点｜窗边\n关系｜逐渐靠近  状态｜安静相伴",
};

export const STORY_DEFAULT_THEATER_SCHEME: StoryTailScheme = {
  id: "theater-default",
  name: "片尾彩蛋",
  prompt: "在正文末尾输出 <story_theater>，写一段不影响主线的短小片尾彩蛋；默认仅展示，不进入下一轮上下文。",
  renderHtml: STORY_DEFAULT_THEATER_RENDER,
  preview: "片尾彩蛋｜如果那一刻被拍成照片，大概会被珍藏很久。",
};

export const STORY_DEFAULT_FURRY_THEATER_SCHEME: StoryTailScheme = {
  id: "theater-furry",
  name: "毛茸茸派对小剧场",
  prompt: "在正文末尾输出 <story_theater>，写一段“毛茸茸派对”小剧场：假设角色和用户都是某一种毛茸茸的动物，基于刚刚发生的剧情，描写一段他们以动物形态互动的小故事；默认仅展示，不进入下一轮上下文。",
  renderHtml: STORY_DEFAULT_THEATER_RENDER,
  preview: "毛茸茸派对｜大尾巴扫了扫你的鼻尖，你们依偎在阳光下打着呼噜。",
};

/** 快捷输入面板方案：一组命名好的选项 + 插入光标位置，保存于公用方案仓库。 */
export type StoryQuickInputScheme = {
  id: string;
  name: string;
  /** 点按即插入输入框的选项列表。 */
  options: string[];
  /** 点按选项插入后，光标落在插入内容的左边/中间/右边。 */
  cursor?: "left" | "middle" | "right";
};

/** 公用方案仓库：文风/状态栏/小剧场/快捷输入方案的定义都全局共享，角色只保存“启用哪一个”的选择。 */
export type StorySchemeRepository = {
  readingPalettes?: ReadingPalette[];
  proseStyleSchemes: StoryProseStyleScheme[];
  statusSchemes: StoryTailScheme[];
  theaterSchemes: StoryTailScheme[];
  quickInputSchemes: StoryQuickInputScheme[];
};

/** 文风方案内置默认（首次使用/仓库为空时注入公用仓库）。 */
export const STORY_DEFAULT_PROSE_STYLE_SCHEMES: StoryProseStyleScheme[] = [
  { id: "style-natural", name: "自然文风", prompt: "自然、连贯地推进场景，动作与对白比例均衡，不替用户决定心理和行动。" },
  { id: "style-delicate", name: "细腻慢热", prompt: "节奏舒缓，重视细小动作、感官变化和情绪递进，避免突然跳转关系。" },
  { id: "style-cinema", name: "电影感叙事", prompt: "使用清晰镜头感与场面调度推进剧情，语言克制，画面明确。" },
];

/** 快捷输入面板内置默认方案。 */
export const STORY_DEFAULT_QUICK_INPUT_SCHEME: StoryQuickInputScheme = {
  id: "quick-default",
  name: "默认符号",
  options: [...STORY_DEFAULT_QUICK_INPUT_OPTIONS],
  cursor: "middle",
};

function defaultStorySchemeRepository(): StorySchemeRepository {
  return {
    proseStyleSchemes: STORY_DEFAULT_PROSE_STYLE_SCHEMES.map((item) => ({ ...item })),
    statusSchemes: [STORY_DEFAULT_STATUS_SCHEME, STORY_DEFAULT_STATUS_HTML_SCHEME].map((item) => ({ ...item })),
    theaterSchemes: [STORY_DEFAULT_THEATER_SCHEME, STORY_DEFAULT_FURRY_THEATER_SCHEME].map((item) => ({ ...item })),
    quickInputSchemes: [{ ...STORY_DEFAULT_QUICK_INPUT_SCHEME, options: [...STORY_DEFAULT_QUICK_INPUT_SCHEME.options] }],
  };
}

/** 公用方案仓库的 KV 键；已登记进数据备份模块（创作与玩法），随导出备份走。 */
const STORY_SCHEME_REPO_KEY = "ai_phone_story_scheme_repo_v1";

/** 仓库事件：仓库内容变化（设置页/小卷工具写入）时广播，剧情页据此刷新。 */
export const STORY_SCHEME_REPO_EVENT = "story-scheme-repo-updated";

function sanitizeProseStyleScheme(raw: unknown): StoryProseStyleScheme | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  // 新建方案时 prompt 留空是正常状态（等用户填写），不能因此丢弃整个方案。
  return {
    id: item.id.trim(),
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "未命名文风",
    prompt: typeof item.prompt === "string" ? item.prompt : "",
  };
}

function sanitizeTailScheme(raw: unknown): StoryTailScheme | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  return {
    id: item.id.trim(),
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "未命名方案",
    prompt: typeof item.prompt === "string" ? item.prompt : "",
    renderHtml: typeof item.renderHtml === "string" ? item.renderHtml : "",
    preview: typeof item.preview === "string" ? item.preview : "",
  };
}

function withCurrentBuiltInStatusLayout(scheme: StoryTailScheme): StoryTailScheme {
  return scheme.id === STORY_DEFAULT_STATUS_SCHEME.id && scheme.renderHtml === STORY_LEGACY_STATUS_RENDER
    ? { ...scheme, renderHtml: STORY_DEFAULT_STATUS_RENDER }
    : scheme;
}

function withCurrentBuiltInTheaterLayout(scheme: StoryTailScheme): StoryTailScheme {
  const builtIn = scheme.id === STORY_DEFAULT_THEATER_SCHEME.id || scheme.id === STORY_DEFAULT_FURRY_THEATER_SCHEME.id;
  return builtIn && scheme.renderHtml === STORY_LEGACY_THEATER_RENDER
    ? { ...scheme, renderHtml: STORY_DEFAULT_THEATER_RENDER }
    : scheme;
}

function sanitizeQuickInputScheme(raw: unknown): StoryQuickInputScheme | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id.trim()) return null;
  if (!Array.isArray(item.options)) return null;
  const options = item.options.filter((option): option is string => typeof option === "string");
  const cursor = item.cursor === "left" || item.cursor === "right" ? item.cursor : "middle";
  return {
    id: item.id.trim(),
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "未命名方案",
    options,
    cursor,
  };
}

/** 读取公用方案仓库；列表缺失/为空时补默认方案，损坏数据自动剔除。 */
export function loadStorySchemeRepository(): StorySchemeRepository {
  const fallback = defaultStorySchemeRepository();
  let raw: unknown = null;
  try {
    const text = kvGet(STORY_SCHEME_REPO_KEY);
    if (text) raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return fallback;
  const item = raw as Record<string, unknown>;

  const proseStyleSchemes = Array.isArray(item.proseStyleSchemes)
    ? item.proseStyleSchemes.map(sanitizeProseStyleScheme).filter((s): s is StoryProseStyleScheme => s !== null)
    : [];
  const statusSchemes = Array.isArray(item.statusSchemes)
    ? item.statusSchemes.map(sanitizeTailScheme).filter((s): s is StoryTailScheme => s !== null).map(withCurrentBuiltInStatusLayout)
    : [];
  const theaterSchemes = Array.isArray(item.theaterSchemes)
    ? item.theaterSchemes.map(sanitizeTailScheme).filter((s): s is StoryTailScheme => s !== null).map(withCurrentBuiltInTheaterLayout)
    : [];
  const quickInputSchemes = Array.isArray(item.quickInputSchemes)
    ? item.quickInputSchemes.map(sanitizeQuickInputScheme).filter((s): s is StoryQuickInputScheme => s !== null)
    : [];

  return {
    readingPalettes: readPalettes(item.readingPalettes),
    proseStyleSchemes: proseStyleSchemes.length ? proseStyleSchemes : fallback.proseStyleSchemes,
    statusSchemes: statusSchemes.length ? statusSchemes : fallback.statusSchemes,
    theaterSchemes: theaterSchemes.length ? theaterSchemes : fallback.theaterSchemes,
    quickInputSchemes: quickInputSchemes.length ? quickInputSchemes : fallback.quickInputSchemes,
  };
}

/** 保存公用方案仓库并广播变更事件。 */
export function saveStorySchemeRepository(repo: StorySchemeRepository): void {
  kvSet(STORY_SCHEME_REPO_KEY, JSON.stringify(repo));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STORY_SCHEME_REPO_EVENT));
  }
}

/** 读取公用仓库里的尾部方案；角色设置不再持有方案列表（迁移后仅剩启用选择）。 */
export function loadStoryTailSchemes(settings: StoryCharacterSettings | undefined): {
  statusSchemes: StoryTailScheme[];
  theaterSchemes: StoryTailScheme[];
} {
  const repo = loadStorySchemeRepository();
  // 兼容导入的旧备份：会话里还带着旧版方案列表时优先展示（hydrate 迁移会将其并入仓库）
  return {
    statusSchemes: settings?.statusSchemes?.length ? settings.statusSchemes : repo.statusSchemes,
    theaterSchemes: settings?.theaterSchemes?.length ? settings.theaterSchemes : repo.theaterSchemes,
  };
}

/** 解析某角色当前启用的文风/状态栏/小剧场方案（公用仓库 + 旧数据回退）。 */
export function resolveActiveStorySchemes(
  settings: StoryCharacterSettings | undefined,
  repo: StorySchemeRepository = loadStorySchemeRepository(),
): {
  proseStyle: StoryProseStyleScheme | null;
  status: StoryTailScheme | null;
  theater: StoryTailScheme | null;
} {
  const pickProse = settings?.proseStyleSchemes?.find((item) => item.id === settings?.activeProseStyleSchemeId) || null;
  const pickStatus = settings?.statusSchemes?.find((item) => item.id === settings?.activeStatusSchemeId) || null;
  const pickTheater = settings?.theaterSchemes?.find((item) => item.id === settings?.activeTheaterSchemeId) || null;
  // 启用的方案被删（如别的角色删掉了公用方案，本角色选择悬空）时回落首个方案，
  // 与设置页 normalizeSettings、resolveActiveQuickInputScheme 的回落语义一致，
  // 避免该角色的文风/尾部输出静默失效。
  return {
    proseStyle: repo.proseStyleSchemes.find((item) => item.id === settings?.activeProseStyleSchemeId) || pickProse || repo.proseStyleSchemes[0] || null,
    status: repo.statusSchemes.find((item) => item.id === settings?.activeStatusSchemeId) || pickStatus || repo.statusSchemes[0] || null,
    theater: repo.theaterSchemes.find((item) => item.id === settings?.activeTheaterSchemeId) || pickTheater || repo.theaterSchemes[0] || null,
  };
}

/** Copy the exact two render templates used by a generation, not references to
 * the editable global repository. Empty templates deliberately remain empty.
 * A missing snapshot denotes a legacy reply whose original choice is unknown. */
export type StoryTailRenderSnapshot = Readonly<{
  status: Readonly<{ schemeId: string | null; renderHtml: string }>;
  theater: Readonly<{ schemeId: string | null; renderHtml: string }>;
}>;

export function snapshotStoryTailRender(schemes: Pick<ReturnType<typeof resolveActiveStorySchemes>, "status" | "theater">): StoryTailRenderSnapshot {
  const { status, theater } = schemes;
  return {
    status: {
      schemeId: status?.id ?? null,
      renderHtml: status?.renderHtml ?? (["status-default", "status-html"].includes(status?.id || "") ? STORY_DEFAULT_STATUS_RENDER : ""),
    },
    theater: {
      schemeId: theater?.id ?? null,
      renderHtml: theater?.renderHtml ?? (["theater-default", "theater-furry"].includes(theater?.id || "") ? STORY_DEFAULT_THEATER_RENDER : ""),
    },
  };
}

/** Legacy rows without historical metadata continue their old display fallback.
 * Never backfill an invented historic scheme or override a saved empty template. */
export function resolveStoryTailRender(snapshot: StoryTailRenderSnapshot | undefined, fallback: StoryTailRenderSnapshot, legacy?: Partial<StoryTailRenderSnapshot>) {
  return {
    statusRenderHtml: typeof snapshot?.status?.renderHtml === "string" ? snapshot.status.renderHtml : typeof legacy?.status?.renderHtml === "string" ? legacy.status.renderHtml : fallback.status.renderHtml,
    theaterRenderHtml: typeof snapshot?.theater?.renderHtml === "string" ? snapshot.theater.renderHtml : typeof legacy?.theater?.renderHtml === "string" ? legacy.theater.renderHtml : fallback.theater.renderHtml,
  };
}

/** 解析某角色当前启用的快捷输入方案；旧版字段迁移前的兜底也在这里处理。 */
export function resolveActiveQuickInputScheme(prefs: StoryUiPrefs | undefined, repoInput?: StorySchemeRepository): StoryQuickInputScheme {
  const repo = repoInput ?? loadStorySchemeRepository();
  const selected = repo.quickInputSchemes.find((item) => item.id === prefs?.activeQuickInputSchemeId);
  if (selected) return selected;
  // 迁移前/旧备份兜底：用角色自己保存的选项匹配仓库里的同内容方案
  const legacyOptions = (prefs?.quickInputOptions ?? []).filter((item) => item.trim());
  if (legacyOptions.length) {
    const cursor = prefs?.quickInputCursor ?? "middle";
    const matched = repo.quickInputSchemes.find((item) => item.cursor === cursor && item.options.length === legacyOptions.length && item.options.every((option, index) => option === legacyOptions[index]));
    if (matched) return matched;
  }
  return repo.quickInputSchemes[0] || STORY_DEFAULT_QUICK_INPUT_SCHEME;
}

/** 剧情正文文风方案：只约束 AI 的写作方式，不定义任何尾部输出结构。 */
export type StoryProseStyleScheme = {
  id: string;
  name: string;
  prompt: string;
};

export type StoryPromptEntry = {
  id: string;
  name: string;
  content: string;
  enabled: boolean;
};

export type StoryCharacterSettings = {
  presetName?: string;
  extraPrompt?: string;
  customPromptEntries?: StoryPromptEntry[];
  enabledPresetPromptIds?: string[];
  minChars?: number;
  maxChars?: number;
  streamingEnabled?: boolean;
  userPerspective?: "second" | "third" | "username";
  proseStyle?: string;
  proseStylePrompt?: string;
  /** 当前角色启用的文风方案（存于公用方案仓库），仅保存选择。 */
  activeProseStyleSchemeId?: string;
  /** 当前角色启用的状态栏方案（存于公用方案仓库），仅保存选择。 */
  activeStatusSchemeId?: string;
  /** 当前角色启用的小剧场方案（存于公用方案仓库），仅保存选择。 */
  activeTheaterSchemeId?: string;
  /** @deprecated 旧版按角色保存的文风方案列表；已迁移进公用方案仓库。 */
  proseStyleSchemes?: StoryProseStyleScheme[];
  /** @deprecated 旧版按角色保存的状态栏方案列表；已迁移进公用方案仓库。 */
  statusSchemes?: StoryTailScheme[];
  /** @deprecated 旧版按角色保存的小剧场方案列表；已迁移进公用方案仓库。 */
  theaterSchemes?: StoryTailScheme[];
  floatingPhoneEnabled?: boolean;
  floatingPhoneInContext?: boolean;
};

// Solo pages use the story app binding. The narrator is never saved as a contact.
export function soloStoryId(identity: { id: string } | null): string {
  // Settings creates the initial identity lazily. Keep earlier solo chapters reachable.
  return "story-solo:user:" + (identity?.id ?? defaultIdentityId());
}

export function isSoloStoryId(id: string): boolean {
  return id.startsWith("story-solo:");
}

export type StoryOwnerType = "single" | "group" | "solo";

function storyOwnerType(value?: StoryOwnerType): StoryOwnerType {
  return value === "group" || value === "solo" ? value : "single";
}

/** 多人见面组保存在 KV 中，具体剧情消息仍按 StorySession 分会话存储。 */
export type StoryGroup = {
  id: string;
  name: string;
  characterIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type StorySession = {
  id: string;
  characterId: string;
  title?: string;
  /** 旧数据缺省时自动迁移为 single。 */
  ownerType?: StoryOwnerType;
  /** single 时为角色 id；group 时为多人组 id。 */
  ownerId?: string;
  /** 多人剧情的全部参与角色；第一个角色作为 API/预设绑定的主角色。 */
  participantIds?: string[];
  /** 同一见面对象下的剧情分页；main 固定为第一节主线。 */
  branchId?: string;
  branchName?: string;
  branchOrder?: number;
  createdAt?: string;
  /** 新分线是否允许读取创建前的最近记忆；开启后由 UI 锁定，避免反复改变语义。 */
  inheritRecentMemory?: boolean;
  inheritRecentMemoryLocked?: boolean;
  /** 独立剧情不读取角色短期、核心和长期记忆。 */
  independentStory?: boolean;
  /** 小说目录页展示的自定义标签，保存在该故事的主线会话上。 */
  catalogTags?: string[];
  /** 从相册设置的剧情封面/头像（data URL）；通常保存在主线会话。 */
  storyAvatar?: string;
  /** 邀请或快捷新建后，首次进入时由角色自动开启剧情。 */
  autoStartPrompt?: string;
  autoStartRequestedAt?: string;
  /** 独立剧情结束后可显式并入角色记忆。 */
  endedAt?: string;
  includedInMemoryAt?: string;
  updatedAt: string;
  customCSS?: string;
  foldTags?: string;            // Comma-separated tag names to fold for this session.
  contextExcludedTags?: string; // Comma-separated tag names stripped before sending story history to the LLM.
  uiPrefs?: StoryUiPrefs;
  /** 仅人称、流式和字数范围随同一归属的分线同步。 */
  settings?: StoryCharacterSettings;
  /** Best-known displayed templates at an explicit change, for old replies only. */
  legacyTailRenderFallback?: Partial<StoryTailRenderSnapshot>;
  lastMessageId?: string;
  lastMessagePreview?: string;
  lastMessageAt?: string;
};

export type StoryMessageRole = "user" | "assistant" | "system";

/** Alternate text is stored with its reply, never as another turn in model history. */
export type StoryReplyText = Pick<StoryMessage, "illustration" | "rawContent" | "renderedContent" | "storySummary" | "regexSignature" | "parserVersion" | "tailRenderSnapshot">;
export type StoryReplyVersion = StoryReplyText & { retry: number };
export type StoryReplyVersions = { selected: number; nextRetry: number; choices: StoryReplyVersion[] };

export function storyReplyText(message: StoryReplyText): StoryReplyText {
    return {
        illustration: message.illustration, rawContent: message.rawContent, renderedContent: message.renderedContent,
        storySummary: message.storySummary, regexSignature: message.regexSignature, parserVersion: message.parserVersion,
        tailRenderSnapshot: message.tailRenderSnapshot,
    };
}

function storyMessageHistoryKey(messages: StoryMessage[]): string {
    return JSON.stringify(messages.map(m => [
        m.id, m.sessionId, m.role, m.kind, m.createdAt, m.rawContent,
        m.replyVersions?.selected, m.replyVersions?.nextRetry, m.replyVersions?.choices.map(v => [v.retry, v.rawContent]),
    ]));
}

type StoryHistoryRevision = { readonly count: number; readonly key: string };

export function captureStoryHistoryRevision(messages: StoryMessage[]): StoryHistoryRevision {
    return { count: messages.length, key: storyMessageHistoryKey(messages) };
}

/** Paid generation may finish after the separate mini-phone chat appends a transcript.
 * Only a typed transcript appended after the entire unchanged prefix is safe;
 * an old transcript edit, a removed version or a normal extra turn is not. */
export function storyHistoryMatches(
    sessionId: string, messages: StoryMessage[], expected: StoryHistoryRevision, allowNewTranscripts = false,
): boolean {
    if (messages.length < expected.count) return false;
    if (messages.length === expected.count) return storyMessageHistoryKey(messages) === expected.key;
    return allowNewTranscripts
        && messages.slice(expected.count).every(row => row.sessionId === sessionId
            && row.role === "system" && row.kind === "floating-chat-transcript")
        && storyMessageHistoryKey(messages.slice(0, expected.count)) === expected.key;
}

export type StoryMessage = {
  id: string;
  sessionId: string;
  role: StoryMessageRole;
  kind?: "generation-error" | "floating-chat-transcript";
  rawContent: string;
  renderedContent?: string;
  storySummary?: string;
  regexSignature?: string;
  parserVersion?: number;
  tailRenderSnapshot?: StoryTailRenderSnapshot;
  illustration?: { ref?: string; prompt: string };
  replyVersions?: StoryReplyVersions;
  createdAt: string;
};

/** Recognize older provider-error notices without treating system transcripts as errors. */
export function isStoryGenerationError(message: StoryMessage): boolean {
    if (message.role !== "system") return false;
    const text = message.rawContent.trim();
    return message.kind === "generation-error"
        || /^API Error [1-5]\d{2}(?::|\s|$)/i.test(text)
        || text === "剧情生成失败，请稍后再试。"
        || text === "剧情自动开场失败，请点击续写重试。";
}

export type StoryProjectionEntry = {
  displaySummary?: string;
  participantIds?: string[];
  id: string;
  timestamp: string;
  content: string;
};

class StoryDatabase extends Dexie {
  sessions!: Dexie.Table<StorySession, string>;
  messages!: Dexie.Table<StoryMessage, string>;

  constructor() {
    super("AiPhoneStoryDB");
    this.version(1).stores({
      sessions: "id, characterId, updatedAt",
      messages: "id, sessionId, createdAt",
    });
  }
}

const storyDb = new StoryDatabase();

const STORY_GROUPS_KEY = "ai_phone_story_groups_v1";
registerKvMigration(STORY_GROUPS_KEY);

let _hydrated = false;
let _sessionsCache: StorySession[] = [];
let _messagesCache: StoryMessage[] = [];

function generateId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseTime(value: string | undefined): number {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function getStorySessionActivityTime(session: StorySession): number {
  const lastMessageTime = _messagesCache
    .filter((message) => message.sessionId === session.id)
    .reduce((latest, message) => Math.max(latest, parseTime(message.createdAt)), 0);
  return Math.max(lastMessageTime, parseTime(session.updatedAt));
}

function isPreferredStorySession(candidate: StorySession, current: StorySession): boolean {
  const candidateTime = getStorySessionActivityTime(candidate);
  const currentTime = getStorySessionActivityTime(current);
  if (candidateTime !== currentTime) return candidateTime > currentTime;
  const candidateUpdated = parseTime(candidate.updatedAt);
  const currentUpdated = parseTime(current.updatedAt);
  if (candidateUpdated !== currentUpdated) return candidateUpdated > currentUpdated;
  return candidate.id.localeCompare(current.id) > 0;
}

function normalizeStorySessions(sessions: StorySession[]): { items: StorySession[]; changed: boolean } {
  const normalized: StorySession[] = [];
  const indexByBranch = new Map<string, number>();
  let changed = false;

  for (const session of sessions) {
    const id = session.id?.trim();
    const characterId = session.characterId?.trim();
    if (!id || !characterId) {
      changed = true;
      continue;
    }
    const ownerType: StoryOwnerType = storyOwnerType(session.ownerType);
    const ownerId = session.ownerId?.trim() || characterId;
    const branchId = session.branchId?.trim() || "main";
    const branchName = session.branchName?.trim() || (branchId === "main" ? "主线剧情" : session.title?.trim() || "分线剧情");
    const createdAt = session.createdAt || session.updatedAt || new Date().toISOString();
    const participantIds = ownerType === "solo" ? [] : ownerType === "group"
      ? Array.from(new Set((session.participantIds || [characterId]).map((value) => value.trim()).filter(Boolean)))
      : [characterId];
    const branchOrder = branchId === "main" ? 0 : Math.max(1, session.branchOrder ?? 1);
    const item: StorySession = {
      ...session,
      ...(ownerType === "solo" && { independentStory: true, inheritRecentMemory: false, inheritRecentMemoryLocked: false }),
      id,
      characterId,
      ownerType,
      ownerId,
      participantIds,
      branchId,
      branchName,
      branchOrder,
      createdAt,
    };
    if (
      id !== session.id || characterId !== session.characterId || ownerType !== session.ownerType
      || ownerId !== session.ownerId || branchId !== session.branchId || branchName !== session.branchName
      || createdAt !== session.createdAt || branchOrder !== session.branchOrder
      || participantIds.join("\u0000") !== (session.participantIds || []).join("\u0000")
    ) changed = true;
    const branchKey = `${ownerType}:${ownerId}:${branchId}`;
    const existingIndex = indexByBranch.get(branchKey);
    if (existingIndex === undefined) {
      indexByBranch.set(branchKey, normalized.length);
      normalized.push(item);
      continue;
    }

    changed = true;
    if (isPreferredStorySession(item, normalized[existingIndex])) {
      normalized[existingIndex] = item;
    }
  }

  return { items: normalized, changed };
}

function persistStorySessionsSnapshot(sessions: StorySession[]): void {
  storyDb.transaction("rw", storyDb.sessions, async () => {
    await storyDb.sessions.clear();
    await storyDb.sessions.bulkPut(sessions);
  }).catch(() => undefined);
}

// ── 旧版按角色保存的方案 → 公用方案仓库迁移 ──────────────────
// 旧数据里文风/状态栏/小剧场方案列表挂在每个角色的 settings 上、快捷输入
// 选项挂在 uiPrefs 上；现在统一并入公用仓库（去重后共享），角色侧只保留
// “启用哪一个”的 id 选择。导入旧备份后同样走这里再迁一次。
async function migrateLegacyStorySchemeData(): Promise<void> {
  const hasLegacy = _sessionsCache.some((session) => Boolean(
    session.settings?.proseStyleSchemes?.length
    || session.settings?.statusSchemes?.length
    || session.settings?.theaterSchemes?.length
    || session.uiPrefs?.quickInputOptions?.length,
  ));
  if (!hasLegacy) return;
  // 必须先等 kv 水合完成再读仓库，否则会把已有仓库误判为空、用默认值覆盖
  try { await hydrateKvDb(); } catch { /* 读取失败时按当前缓存继续 */ }

  const repo = loadStorySchemeRepository();
  let repoChanged = false;
  const tailKey = (item: StoryTailScheme) => `${item.name}∥${item.prompt}∥${item.renderHtml || ""}∥${item.preview || ""}`;
  const proseKey = (item: StoryProseStyleScheme) => `${item.name}∥${item.prompt}`;

  // 合并去重规则：内容完全相同 → 视为同一方案；id 空闲 → 沿用原 id；
  // id 已被占用但内容不同（该角色改过同名方案）→ 另存为新方案并重映射启用选择
  function makeMerger<T extends { id: string; name: string }>(
    existing: T[],
    contentKey: (item: T) => string,
    clone: (item: T, id: string, name: string) => T,
  ) {
    const seenIds = new Set(existing.map((item) => item.id));
    const seenContent = new Set(existing.map(contentKey));
    const seenNames = new Set(existing.map((item) => item.name));
    return (list: T[], idMap: Map<string, string>) => {
      for (const scheme of list) {
        const content = contentKey(scheme);
        if (seenContent.has(content)) continue;
        let id = scheme.id;
        let name = scheme.name;
        if (seenIds.has(id)) {
          // 同 id 不同内容：保留这份角色自定义，另立新方案
          id = `${id}-migrated-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          let n = 2;
          while (seenNames.has(name)) { name = `${scheme.name} ${n}`; n += 1; }
          idMap.set(scheme.id, id);
        }
        seenIds.add(id);
        seenContent.add(content);
        seenNames.add(name);
        existing.push(clone(scheme, id, name));
        repoChanged = true;
      }
    };
  }

  const mergeProse = makeMerger(repo.proseStyleSchemes, proseKey, (item, id, name) => ({ id, name, prompt: item.prompt }));
  const mergeStatus = makeMerger(repo.statusSchemes, tailKey, (item, id, name) => ({ ...item, id, name }));
  const mergeTheater = makeMerger(repo.theaterSchemes, tailKey, (item, id, name) => ({ ...item, id, name }));

  const quickSigs = new Map<string, string>();
  for (const scheme of repo.quickInputSchemes) {
    quickSigs.set(`${scheme.cursor || "middle"}∥${scheme.options.join("\u0000")}`, scheme.id);
  }
  const quickNames = new Set(repo.quickInputSchemes.map((item) => item.name));

  for (const session of [..._sessionsCache]) {
    const settings = session.settings;
    const prefs = session.uiPrefs;
    let settingsChanged = false;
    let prefsChanged = false;
    let nextSettings = settings ? { ...settings } : undefined;
    let activeQuickInputSchemeId = prefs?.activeQuickInputSchemeId;

    if (settings?.proseStyleSchemes?.length) {
      const idMap = new Map<string, string>();
      mergeProse(settings.proseStyleSchemes, idMap);
      if (idMap.has(settings.activeProseStyleSchemeId || "")) {
        nextSettings = { ...nextSettings!, activeProseStyleSchemeId: idMap.get(settings.activeProseStyleSchemeId!) };
      }
      settingsChanged = true;
    }
    if (settings?.statusSchemes?.length) {
      const idMap = new Map<string, string>();
      mergeStatus(settings.statusSchemes.map(withCurrentBuiltInStatusLayout), idMap);
      if (idMap.has(settings.activeStatusSchemeId || "")) {
        nextSettings = { ...nextSettings!, activeStatusSchemeId: idMap.get(settings.activeStatusSchemeId!) };
      }
      settingsChanged = true;
    }
    if (settings?.theaterSchemes?.length) {
      const idMap = new Map<string, string>();
      mergeTheater(settings.theaterSchemes.map(withCurrentBuiltInTheaterLayout), idMap);
      if (idMap.has(settings.activeTheaterSchemeId || "")) {
        nextSettings = { ...nextSettings!, activeTheaterSchemeId: idMap.get(settings.activeTheaterSchemeId!) };
      }
      settingsChanged = true;
    }

    if (prefs?.quickInputOptions?.length) {
      const options = prefs.quickInputOptions.filter((item) => item.trim());
      if (options.length) {
        const cursor = prefs.quickInputCursor ?? "middle";
        const sig = `${cursor}∥${options.join("\u0000")}`;
        const existingId = quickSigs.get(sig);
        if (existingId) {
          activeQuickInputSchemeId = existingId;
        } else {
          const id = `quick-migrated-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          let name = "自定义符号";
          let n = 2;
          while (quickNames.has(name)) { name = `自定义符号 ${n}`; n += 1; }
          quickNames.add(name);
          repo.quickInputSchemes.push({ id, name, options, cursor });
          quickSigs.set(sig, id);
          repoChanged = true;
          activeQuickInputSchemeId = id;
        }
      }
      // 选项全空 = 使用默认选项，交给 resolveActiveQuickInputScheme 回落首个方案
      prefsChanged = true;
    } else if (prefs && (prefs.quickInputOptions !== undefined || prefs.quickInputCursor !== undefined)) {
      prefsChanged = true; // 显式清空过的旧字段也一并移除
    }

    if (!settingsChanged && !prefsChanged) continue;
    updateStorySession(session.id, {
      ...(settingsChanged ? { settings: { ...nextSettings, proseStyleSchemes: undefined, statusSchemes: undefined, theaterSchemes: undefined } } : {}),
      ...(prefsChanged ? { uiPrefs: { ...prefs, quickInputOptions: undefined, quickInputCursor: undefined, activeQuickInputSchemeId } } : {}),
      // 迁移是数据结构调整而非用户活动，保留原排序时间戳
      updatedAt: session.updatedAt,
    });
  }

  if (repoChanged) saveStorySchemeRepository(repo);
}

// Desktop bootstrap and the story page may open the same database concurrently.
let pendingStoryLoad: Promise<void> | null = null;
export function hydrateStoryStorage(): Promise<void> {
  if (_hydrated || typeof window === "undefined") return Promise.resolve();
  if (!pendingStoryLoad) {
    pendingStoryLoad = readStoryStorage().finally(() => { pendingStoryLoad = null; });
  }
  return pendingStoryLoad;
}

// Keep the existing backup shape. Only these fields follow the owner across branches.
const sharedStoryKeys = ["userPerspective", "streamingEnabled", "minChars", "maxChars"] as const;

function sharedStoryPrefs(session: StorySession) {
  const settings: StoryCharacterSettings = {};
  for (const key of sharedStoryKeys) {
    const value = session.settings?.[key];
    if (value !== undefined) Object.assign(settings, { [key]: value });
  }
  return { settings, useSerifFont: session.uiPrefs?.useSerifFont };
}

function withSharedStoryPrefs(session: StorySession, shared: ReturnType<typeof sharedStoryPrefs>): StorySession {
  const { settings, useSerifFont } = shared;
  const changeSettings = sharedStoryKeys.some(key => settings[key] !== undefined && session.settings?.[key] !== settings[key]);
  const changeFont = useSerifFont !== undefined && session.uiPrefs?.useSerifFont !== useSerifFont;
  if (!changeSettings && !changeFont) return session;
  return {
    ...session,
    ...(changeSettings ? { settings: { ...session.settings, ...settings } } : {}),
    ...(changeFont ? { uiPrefs: { ...session.uiPrefs, useSerifFont } } : {}),
  };
}

// Resolve legacy differences once in memory. Explicit main values win, then the most
// recently updated branch with a value. Do not rewrite old saves just for opening them.
function resolveStoryBranchPrefs(sessions: StorySession[]) {
  const owners = new Map<string, ReturnType<typeof sharedStoryPrefs>>();
  const ordered = [...sessions].sort((a, b) =>
    Number(a.branchId === "main") - Number(b.branchId === "main") ||
    (a.updatedAt || "").localeCompare(b.updatedAt || ""));
  for (const session of ordered) {
    const key = getStorySessionOwnerKey(session);
    const previous = owners.get(key);
    const current = sharedStoryPrefs(session);
    owners.set(key, {
      settings: { ...previous?.settings, ...current.settings },
      useSerifFont: current.useSerifFont ?? previous?.useSerifFont,
    });
  }
  return sessions.map(session => withSharedStoryPrefs(session, owners.get(getStorySessionOwnerKey(session))!));
}

async function readStoryStorage() {
  await hydrateKvDb();
  // Never publish an empty snapshot on an IndexedDB read failure.
  const [sessions, messages] = await storyDb.transaction("r", storyDb.sessions, storyDb.messages,
    () => Promise.all([storyDb.sessions.toArray(), storyDb.messages.toArray()]));
  _messagesCache = messages;
  const normalized = normalizeStorySessions(sessions);
  _sessionsCache = resolveStoryBranchPrefs(normalized.items);
  if (normalized.changed) persistStorySessionsSnapshot(normalized.items);
  // 迁移失败不应阻塞剧情数据水合（旧结构数据下次启动会再尝试迁移）
  try {
    await migrateLegacyStorySchemeData();
  } catch (error) {
    console.warn("[StoryStorage] scheme migration failed:", error);
  }
  _hydrated = true;
}

export function loadStorySessions(): StorySession[] {
  const normalized = normalizeStorySessions(_sessionsCache);
  if (normalized.changed) _sessionsCache = normalized.items;
  // 空值安全：旧版本/异常导入的数据可能缺 updatedAt，排序不能让页面崩溃
  return [..._sessionsCache].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export function loadStoryMessages(sessionId: string): StoryMessage[] {
  return _messagesCache
    .filter((message) => message.sessionId === sessionId)
    .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || "") || a.id.localeCompare(b.id));
}

export type CreateStorySessionOptions = {
  ownerType?: StoryOwnerType;
  ownerId?: string;
  participantIds?: string[];
  branchId?: string;
  branchName?: string;
  branchOrder?: number;
  inheritRecentMemory?: boolean;
  independentStory?: boolean;
  baseSession?: StorySession;
};

export function getStorySessionOwnerKey(session: Pick<StorySession, "characterId" | "ownerType" | "ownerId">): string {
  const ownerType: StoryOwnerType = storyOwnerType(session.ownerType);
  return `${ownerType}:${session.ownerId || session.characterId}`;
}

export function loadStorySessionsForOwner(ownerType: StoryOwnerType, ownerId: string): StorySession[] {
  return loadStorySessions()
    .filter((session) => getStorySessionOwnerKey(session) === `${ownerType}:${ownerId}`)
    .sort((a, b) => (a.branchOrder ?? 0) - (b.branchOrder ?? 0) || (a.createdAt || "").localeCompare(b.createdAt || ""));
}

export function createOrGetStorySession(characterId: string, options: CreateStorySessionOptions = {}): StorySession {
  const normalized = normalizeStorySessions(_sessionsCache);
  if (normalized.changed) {
    _sessionsCache = normalized.items;
    persistStorySessionsSnapshot(normalized.items);
  }
  const ownerType: StoryOwnerType = storyOwnerType(options.ownerType);
  const ownerId = options.ownerId?.trim() || characterId;
  const branchId = options.branchId?.trim() || "main";
  const existing = _sessionsCache.find((session) => (
    getStorySessionOwnerKey(session) === `${ownerType}:${ownerId}`
    && (session.branchId || "main") === branchId
  ));
  if (existing) return existing;

  const now = new Date().toISOString();
  const base = options.baseSession;
  const independent = ownerType === "solo" || (branchId !== "main" && (options.independentStory ?? !options.inheritRecentMemory));
  const ownerSessions = loadStorySessionsForOwner(ownerType, ownerId);
  const session: StorySession = {
    id: generateId("story_sess"),
    characterId,
    ownerType,
    ownerId,
    participantIds: ownerType === "solo" ? [] : ownerType === "group"
      ? Array.from(new Set((options.participantIds || [characterId]).filter(Boolean)))
      : [characterId],
    branchId,
    branchName: options.branchName?.trim() || (branchId === "main" ? "主线剧情" : `分线剧情 ${ownerSessions.length}`),
    branchOrder: branchId === "main" ? 0 : options.branchOrder ?? Math.max(0, ...ownerSessions.map((item) => item.branchOrder ?? 0)) + 1,
    inheritRecentMemory: !independent && (branchId === "main" || Boolean(options.inheritRecentMemory)),
    inheritRecentMemoryLocked: branchId !== "main" && !independent && Boolean(options.inheritRecentMemory),
    independentStory: independent,
    createdAt: now,
    updatedAt: now,
    foldTags: storyFoldTags(base?.foldTags),
    contextExcludedTags: base?.contextExcludedTags ?? "think,thinking,story_theater",
    customCSS: base?.customCSS,
    settings: base?.settings ? { ...base.settings } : undefined,
    uiPrefs: base?.uiPrefs ? { ...base.uiPrefs } : {},
  };
  const created = ownerSessions.length ? withSharedStoryPrefs(session, sharedStoryPrefs(ownerSessions[0])) : session;
  _sessionsCache.unshift(created);
  storyDb.sessions.put(created).catch(() => undefined);
  return created;
}

export function deleteStorySessions(sessionIds: string[], options?: { allowMain?: boolean }): void {
  const requested = new Set(sessionIds);
  const deletable = _sessionsCache
    .filter((session) => requested.has(session.id) && (options?.allowMain || (session.branchId || "main") !== "main"))
    .map((session) => session.id);
  if (!deletable.length) return;
  const ids = new Set(deletable);
  _sessionsCache = _sessionsCache.filter((session) => !ids.has(session.id));
  _messagesCache = _messagesCache.filter((message) => !ids.has(message.sessionId));
  storyDb.transaction("rw", storyDb.sessions, storyDb.messages, async () => {
    await storyDb.sessions.bulkDelete(deletable);
    await storyDb.messages.where("sessionId").anyOf(deletable).delete();
  }).catch(() => undefined);
}

function sanitizeStoryGroup(raw: unknown): StoryGroup | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" ? item.id.trim() : "";
  const characterIds = Array.isArray(item.characterIds)
    ? Array.from(new Set(item.characterIds.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).map((value) => value.trim())))
    : [];
  if (!id || characterIds.length < 2) return null;
  const now = new Date().toISOString();
  return {
    id,
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "多人剧情",
    characterIds,
    createdAt: typeof item.createdAt === "string" ? item.createdAt : now,
    updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : now,
  };
}

export function loadStoryGroups(): StoryGroup[] {
  try {
    const raw = JSON.parse(kvGet(STORY_GROUPS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.map(sanitizeStoryGroup).filter((item): item is StoryGroup => item !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

export function saveStoryGroups(groups: StoryGroup[]): void {
  kvSet(STORY_GROUPS_KEY, JSON.stringify(groups.map(sanitizeStoryGroup).filter(Boolean)));
}

export function createStoryGroup(characterIds: string[], name?: string): StoryGroup {
  const ids = Array.from(new Set(characterIds.filter(Boolean)));
  if (ids.length < 2) throw new Error("多人剧情至少需要选择两个角色");
  const now = new Date().toISOString();
  const group: StoryGroup = {
    id: generateId("story_group"),
    name: name?.trim() || "多人剧情",
    characterIds: ids,
    createdAt: now,
    updatedAt: now,
  };
  saveStoryGroups([group, ...loadStoryGroups()]);
  return group;
}

export function updateStoryGroup(groupId: string, updates: Partial<Pick<StoryGroup, "name" | "characterIds">>): StoryGroup | null {
  const groups = loadStoryGroups();
  const index = groups.findIndex((group) => group.id === groupId);
  if (index < 0) return null;
  const characterIds = updates.characterIds
    ? Array.from(new Set(updates.characterIds.filter(Boolean)))
    : groups[index].characterIds;
  if (characterIds.length < 2) return null;
  const next = {
    ...groups[index],
    ...updates,
    name: updates.name?.trim() || groups[index].name,
    characterIds,
    updatedAt: new Date().toISOString(),
  };
  groups[index] = next;
  saveStoryGroups(groups);
  return next;
}

export function deleteStoryGroup(groupId: string): void {
  saveStoryGroups(loadStoryGroups().filter((group) => group.id !== groupId));
  const sessionIds = _sessionsCache.filter((session) => getStorySessionOwnerKey(session) === `group:${groupId}`).map((session) => session.id);
  deleteStorySessions(sessionIds, { allowMain: true });
}

type StoryTailKind = "status" | "theater";
type StoryTailSchemeMutation = {
  sessionId: string;
  kind: StoryTailKind;
  schemes: StoryTailScheme[];
  activeId?: string;
  expectedSchemes: StoryTailScheme[];
};
let pendingTailMutation: Promise<void> = Promise.resolve();

function legacyStoryTailExists(rows: StoryMessage[], kind: StoryTailKind): boolean {
  const missing = (row: StoryReplyText) => typeof row.tailRenderSnapshot?.[kind]?.renderHtml !== "string";
  return rows.some(row => row.role === "assistant" && (missing(row)
    || row.replyVersions?.choices.some(missing)));
}

/** A deliberate tail editor save (including app assistant operations) is the
 * only trigger. The old appearance is frozen per affected branch, per kind,
 * without touching messages. New-generation snapshots always win. */
export function commitStoryTailSchemes(input: StoryTailSchemeMutation): Promise<void> {
  const run = pendingTailMutation.then(() => commitStoryTailSchemesInternal(input));
  pendingTailMutation = run.catch(() => undefined);
  return run;
}

async function commitStoryTailSchemesInternal(input: StoryTailSchemeMutation): Promise<void> {
  await hydrateStoryStorage();
  const { sessionId, kind, schemes, activeId, expectedSchemes } = input;
  const repoKey = kind === "status" ? "statusSchemes" : "theaterSchemes";
  const activeKey = kind === "status" ? "activeStatusSchemeId" : "activeTheaterSchemeId";
  const previousRaw = kvGet(STORY_SCHEME_REPO_KEY);
  const previousRepo = loadStorySchemeRepository();
  if (JSON.stringify(previousRepo[repoKey]) !== JSON.stringify(expectedSchemes)) {
    throw new Error("方案列表已变化，请重新打开编辑器后重试。");
  }
  const sanitized = schemes.map(sanitizeTailScheme).filter((s): s is StoryTailScheme => s !== null)
    .map(kind === "status" ? withCurrentBuiltInStatusLayout : withCurrentBuiltInTheaterLayout);
  if (!sanitized.length || new Set(sanitized.map(s => s.id)).size !== sanitized.length
      || (activeId && !sanitized.some(s => s.id === activeId))) throw new Error("方案无效，未保存。");
  const nextRepo = { ...previousRepo, [repoKey]: sanitized };
  const repositoryChanged = JSON.stringify(nextRepo[repoKey]) !== JSON.stringify(previousRepo[repoKey]);
  const selections = new Map<string, string>();
  const freezes = new Map<string, NonNullable<StorySession["legacyTailRenderFallback"]>>();
  const oldDisplay = (session: StorySession) => snapshotStoryTailRender(resolveActiveStorySchemes(session.settings, previousRepo))[kind];
  // Read the authoritative rows in a real transaction. Legacy detection is
  // limited to affected branches; no read/rewrite of the full message table.
  await storyDb.transaction("rw", storyDb.sessions, storyDb.messages, async () => {
    const sessions = await storyDb.sessions.toArray();
    if (!sessions.some(s => s.id === sessionId)) throw new Error("剧情分线已不存在，未修改方案。");
    for (const session of sessions) {
      const selected = session.settings?.[activeKey];
      const nextId = session.id === sessionId && activeId ? activeId
        : selected && previousRepo[repoKey].some(s => s.id === selected) && !sanitized.some(s => s.id === selected)
          ? sanitized[0].id : selected;
      const nextSettings = nextId !== selected ? { ...session.settings, [activeKey]: nextId } : session.settings;
      if (nextId && nextId !== selected) selections.set(session.id, nextId);
      // Another tab may already have frozen this branch. Bring authoritative
      // durable metadata into this tab's cache before it displays a new repo.
      if (session.legacyTailRenderFallback) freezes.set(session.id, session.legacyTailRenderFallback);
      const old = oldDisplay(session);
      const next = snapshotStoryTailRender(resolveActiveStorySchemes(nextSettings, nextRepo))[kind];
      const interim = snapshotStoryTailRender(resolveActiveStorySchemes(session.settings, nextRepo))[kind];
      if ((old.renderHtml === next.renderHtml && old.renderHtml === interim.renderHtml) || typeof session.legacyTailRenderFallback?.[kind]?.renderHtml === "string") continue;
      const rows = await storyDb.messages.where("sessionId").equals(session.id).toArray();
      if (!legacyStoryTailExists(rows, kind)) continue;
      const freeze = { ...session.legacyTailRenderFallback, [kind]: old };
      freezes.set(session.id, freeze);
      await storyDb.sessions.update(session.id, { legacyTailRenderFallback: freeze });
    }
    // A pure selection needs only this single transaction: storage failure
    // leaves both fallback and selection untouched.
    if (!repositoryChanged) {
      for (const [id, chosen] of selections) {
        const row = await storyDb.sessions.get(id);
        if (row) await storyDb.sessions.update(id, { settings: { ...row.settings, [activeKey]: chosen } });
      }
    }
  });
  function publishFreezes() {
    _sessionsCache = _sessionsCache.map(row => {
      const freeze = freezes.get(row.id);
      return freeze ? { ...row, legacyTailRenderFallback: freeze } : row;
    });
  }
  function publishSelections() {
    _sessionsCache = _sessionsCache.map(row => {
      const chosen = selections.get(row.id);
      return chosen ? { ...row, settings: { ...row.settings, [activeKey]: chosen } } : row;
    });
  }
  publishFreezes();
  if (repositoryChanged) {
    // Story rows and shared KV are separate databases. Never publish a new
    // repository until historic fallbacks are durable. Never undo a committed
    // freeze: another tab may already have relied on it to publish its scheme.
    // A failed repository write leaves the old display unchanged (and retains
    // the safe, pre-change fallback); it does not publish our new selection.
    await kvCommitIfUnchanged(STORY_SCHEME_REPO_KEY, previousRaw, JSON.stringify(nextRepo), "公用方案在其他页面已变化，请重新打开后重试。");
    // The repository is durable. Update selection only after it exists, so an
    // interruption cannot leave a branch pointing at a not-yet-created scheme.
    try {
      await storyDb.transaction("rw", storyDb.sessions, async () => {
        for (const [id, chosen] of selections) {
          const row = await storyDb.sessions.get(id);
          if (row) await storyDb.sessions.update(id, { settings: { ...row.settings, [activeKey]: chosen } });
        }
      });
    } catch (error) {
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(STORY_SCHEME_REPO_EVENT));
      throw new Error("方案仓库已保存，启用选择未保存，请重新选择。旧剧情样式仍保留。");
    }
  }
  publishSelections();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STORY_SCHEME_REPO_EVENT));
    for (const id of selections.keys()) window.dispatchEvent(new CustomEvent("story-session-settings-updated", { detail: { sessionId: id } }));
  }
}

export function updateStorySession(sessionId: string, updates: Partial<StorySession>): StorySession | null {
  const idx = _sessionsCache.findIndex((session) => session.id === sessionId);
  if (idx === -1) return null;
  const previous = _sessionsCache[idx];
  const next: StorySession = {
    ...previous,
    ...updates,
    ...(updates.settings ? { settings: { ...previous.settings, ...updates.settings } } : {}),
    uiPrefs: { ..._sessionsCache[idx].uiPrefs, ...updates.uiPrefs },
    updatedAt: updates.updatedAt || new Date().toISOString(),
  };
  _sessionsCache[idx] = next;
  const putSession = async () => {
    const persisted = await storyDb.sessions.get(sessionId);
    // An unrelated preference/preview write queued during a tail save cannot
    // erase a newly committed legacy freeze by using the older cache object.
    if (!persisted) return;
    const settings = next.settings ? { ...next.settings } : undefined;
    if (settings) {
      for (const key of ["activeStatusSchemeId", "activeTheaterSchemeId"] as const) {
        if (previous.settings?.[key] === next.settings?.[key]) {
          if (persisted.settings && key in persisted.settings) settings[key] = persisted.settings[key];
          else delete settings[key];
        }
      }
    }
    const persistedNext = { ...next, settings: settings ?? persisted.settings };
    if ("legacyTailRenderFallback" in persisted) persistedNext.legacyTailRenderFallback = persisted.legacyTailRenderFallback;
    else delete persistedNext.legacyTailRenderFallback;
    await storyDb.sessions.put(persistedNext);
  };
  const sharedChanged = (updates.settings && sharedStoryKeys.some(key => previous.settings?.[key] !== next.settings?.[key]))
    || previous.uiPrefs?.useSerifFont !== next.uiPrefs?.useSerifFont;
  if (sharedChanged) {
    const owner = getStorySessionOwnerKey(next);
    const shared = sharedStoryPrefs(next);
    const siblings: StorySession[] = [];
    _sessionsCache = _sessionsCache.map(row => {
      if (row.id === sessionId || getStorySessionOwnerKey(row) !== owner) return row;
      const synced = withSharedStoryPrefs(row, shared);
      if (synced !== row) siblings.push(synced);
      return synced;
    });
    // Avoid changing sibling activity order or replacing concurrent message previews.
    void storyDb.transaction("rw", storyDb.sessions, async () => {
      await putSession();
      for (const row of siblings) {
        const persisted = await storyDb.sessions.get(row.id);
        if (persisted) await storyDb.sessions.update(row.id, {
          settings: { ...persisted.settings, ...shared.settings },
          uiPrefs: { ...persisted.uiPrefs, ...(shared.useSerifFont !== undefined ? { useSerifFont: shared.useSerifFont } : {}) },
        });
      }
    }).catch(error => console.error("[StoryStorage] Failed to sync branch preferences", error));
  } else {
    void storyDb.transaction("rw", storyDb.sessions, putSession).catch(() => undefined);
  }
  return next;
}

export function pushStoryMessage(
  input: Omit<StoryMessage, "id" | "createdAt">
): StoryMessage {
  const message: StoryMessage = {
    ...input,
    id: generateId("story_msg"),
    createdAt: nextStoryTimestamp(input.sessionId),
  };
  _messagesCache.push(message);
  storyDb.messages.put(message).catch(() => undefined);

  const previewSource = message.renderedContent || message.rawContent;
  const preview = previewSource.replace(/\s+/g, " ").trim().slice(0, 64);
  updateStorySession(message.sessionId, {
    lastMessageId: message.id,
    lastMessagePreview: preview,
    lastMessageAt: message.createdAt,
    updatedAt: message.createdAt,
  });

  return message;
}

function nextStoryTimestamp(sessionId: string, lastPersisted?: string): string {
    const last = loadStoryMessages(sessionId).at(-1)?.createdAt;
    return new Date(Math.max(Date.now(), (Date.parse(last || "") || 0) + 1,
        (Date.parse(lastPersisted || "") || 0) + 1)).toISOString();
}

export function appendStoryFloatingChatTranscript(sessionId: string, text: string): Promise<StoryMessage | null> {
    return commitStoryMessage({ sessionId, role: "system", kind: "floating-chat-transcript",
        rawContent: text, renderedContent: text }, () => true);
}

function storyPreview(session: StorySession, message: StoryMessage): StorySession {
    const text = (message.renderedContent || message.rawContent).replace(/\s+/g, " ").trim().slice(0, 64);
    return { ...session, lastMessageId: message.id, lastMessagePreview: text, lastMessageAt: message.createdAt, updatedAt: new Date().toISOString() };
}

function applyCommittedStoryRows(session: StorySession, rows: StoryMessage[]): void {
    const index = _sessionsCache.findIndex(item => item.id === session.id);
    if (index < 0) return; // A branch deleted while committing must not be revived.
    const current = _sessionsCache[index];
    _sessionsCache[index] = { ...current, lastMessageId: session.lastMessageId, lastMessagePreview: session.lastMessagePreview, lastMessageAt: session.lastMessageAt, updatedAt: session.updatedAt };
    const updates = new Map(rows.map(row => [row.id, row]));
    _messagesCache = _messagesCache.map(row => {
        const next = updates.get(row.id);
        if (!next) return row;
        updates.delete(row.id);
        return next;
    });
    _messagesCache.push(...updates.values());
}

async function readStoryRows(sessionId: string): Promise<StoryMessage[]> {
    return (await storyDb.messages.where("sessionId").equals(sessionId).toArray())
        .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || "") || a.id.localeCompare(b.id));
}

function requireCurrentStoryHistory(
    sessionId: string, rows: StoryMessage[], expected: StoryHistoryRevision, allowNewTranscripts = false,
): void {
    if (!storyHistoryMatches(sessionId, rows, expected, allowNewTranscripts)
        || !storyHistoryMatches(sessionId, loadStoryMessages(sessionId), expected, allowNewTranscripts)) {
        throw new Error("剧情记录已变化，未覆盖原文，请重新操作。");
    }
}

type StoryAttemptScope = { retryId: string } | { beforeInputId: string };

function storyErrorsForAttempt(rows: StoryMessage[], scope: StoryAttemptScope): StoryMessage[] {
    let to = "beforeInputId" in scope ? rows.findIndex(row => row.id === scope.beforeInputId && row.role === "user") : rows.length;
    if (to < 0) return [];
    let from = to;
    while (from > 0 && rows[from - 1].role === "system") from--;
    if ("retryId" in scope) {
        const retryId = scope.retryId;
        const index = rows.findIndex(row => row.id === retryId && row.role !== "system");
        if (index < 0) return [];
        from = index + 1;
        if (rows[index].role === "assistant") {
            let previous = index - 1;
            while (previous >= 0 && rows[previous].role === "system") previous--;
            if (rows[previous]?.role === "user") from = previous + 1;
        }
        const next = rows.findIndex((row, position) => position > index && row.role !== "system");
        if (next >= 0) to = next;
    }
    return rows.slice(from, to).filter(isStoryGenerationError);
}

/** Remove just the previous attempt's diagnostics, without rewriting a reply. */
export async function clearStoryAttemptErrors(sessionId: string, scope: StoryAttemptScope): Promise<ReadonlySet<string> | null> {
    if (!storyErrorsForAttempt(loadStoryMessages(sessionId), scope).length) return null;
    const committed = await storyDb.transaction("rw", storyDb.sessions, storyDb.messages, async () => {
        const session = await storyDb.sessions.get(sessionId);
        if (!session) return null;
        const rows = await readStoryRows(sessionId);
        const ids = new Set(storyErrorsForAttempt(rows, scope).map(row => row.id));
        if (!ids.size) return null;
        await storyDb.messages.bulkDelete([...ids]);
        let nextSession = session;
        if (ids.has(session.lastMessageId ?? "") || ids.has(rows.at(-1)?.id ?? "")) {
            let index = rows.length - 1;
            while (index >= 0 && ids.has(rows[index].id)) index--;
            const latest = rows[index];
            nextSession = latest ? storyPreview(session, latest) : {
                ...session, lastMessageId: undefined, lastMessageAt: undefined, lastMessagePreview: undefined,
            };
            await storyDb.sessions.put(nextSession);
        }
        return { ids, nextSession };
    });
    if (!committed) return null;
    _messagesCache = _messagesCache.filter(row => row.sessionId !== sessionId || !committed.ids.has(row.id));
    if (_sessionsCache.some(row => row.id === sessionId && committed.ids.has(row.lastMessageId ?? ""))) {
        applyCommittedStoryRows(committed.nextSession, []);
    }
    return committed.ids;
}

function assertStoryWriteActive(shouldSave: () => boolean): void {
    if (!shouldSave()) throw new DOMException("剧情生成已停止", "AbortError");
}

/** Save the completion and finalize only the version used for this continuation, together. */
export async function saveGeneratedStoryMessage(
    input: Omit<StoryMessage, "id" | "createdAt">,
    shouldSave: () => boolean,
    expectedHistory?: StoryHistoryRevision,
): Promise<StoryMessage | null> {
    return commitStoryMessage(input, shouldSave, expectedHistory);
}

async function commitStoryMessage(
    input: Omit<StoryMessage, "id" | "createdAt">,
    shouldSave: () => boolean,
    expectedHistory?: StoryHistoryRevision,
): Promise<StoryMessage | null> {
    const committed = await storyDb.transaction("rw", storyDb.sessions, storyDb.messages, async () => {
        const session = await storyDb.sessions.get(input.sessionId);
        if (!session || !shouldSave()) return null;
        const rows = expectedHistory ? await readStoryRows(session.id) : [];
        const message: StoryMessage = { ...input, id: generateId("story_msg"),
            createdAt: nextStoryTimestamp(session.id, rows.at(-1)?.createdAt ?? session.lastMessageAt) };
        const updates: StoryMessage[] = [message];
        if (expectedHistory && message.role === "assistant") {
            requireCurrentStoryHistory(session.id, rows, expectedHistory, true);
            const previous = rows.filter(row => row.role === "assistant").at(-1);
            if (previous?.replyVersions) {
                const { replyVersions: _archived, ...selected } = previous;
                updates.push(selected);
            }
        }
        assertStoryWriteActive(shouldSave);
        const nextSession = storyPreview(session, message);
        await storyDb.messages.bulkPut(updates);
        await storyDb.sessions.put(nextSession);
        assertStoryWriteActive(shouldSave);
        if (expectedHistory && !storyHistoryMatches(session.id, loadStoryMessages(session.id), expectedHistory, true)) {
            throw new Error("剧情记录已变化，未覆盖原文，请重新操作。");
        }
        return { nextSession, updates, message };
    });
    if (!committed || !_sessionsCache.some(session => session.id === input.sessionId)) return null;
    applyCommittedStoryRows(committed.nextSession, committed.updates);
    return committed.message;
}

function latestStoryReply(rows: StoryMessage[], targetId: string): boolean {
    return rows.filter(row => row.role === "assistant").at(-1)?.id === targetId;
}

async function changeStoryReply(
    sessionId: string, messageId: string, expectedHistory: StoryHistoryRevision,
    shouldSave: () => boolean, change: (message: StoryMessage, latest: boolean) => StoryMessage,
    allowNewTranscripts = false,
): Promise<void> {
    const committed = await storyDb.transaction("rw", storyDb.sessions, storyDb.messages, async () => {
        const session = await storyDb.sessions.get(sessionId);
        const rows = await readStoryRows(sessionId);
        const target = rows.find(row => row.id === messageId && row.role === "assistant");
        if (!session || !target) throw new Error("原回复已不存在，未修改剧情。");
        requireCurrentStoryHistory(sessionId, rows, expectedHistory, allowNewTranscripts);
        assertStoryWriteActive(shouldSave);
        const next = change(target, latestStoryReply(rows, target.id));
        const nextSession = rows.at(-1)?.id === target.id ? storyPreview(session, next) : session;
        await storyDb.messages.put(next);
        if (nextSession !== session) await storyDb.sessions.put(nextSession);
        assertStoryWriteActive(shouldSave);
        if (!storyHistoryMatches(sessionId, loadStoryMessages(sessionId), expectedHistory, allowNewTranscripts)) {
            throw new Error("剧情记录已变化，未覆盖原文。");
        }
        return { nextSession, next };
    });
    applyCommittedStoryRows(committed.nextSession, [committed.next]);
}

/** Like offline replies, keep the original and the five most recent retries. */
export async function saveStoryReplyRetry(
    sessionId: string, messageId: string, output: StoryReplyText, expectedHistory: StoryHistoryRevision, shouldSave: () => boolean,
): Promise<number> {
    let retry = 0;
    await changeStoryReply(sessionId, messageId, expectedHistory, shouldSave, (target, latest) => {
        const current = target.replyVersions;
        retry = current?.nextRetry ?? 1;
        const selected = current?.selected ?? 0;
        const choices = (current?.choices ?? [{ ...storyReplyText(target), retry: 0 }])
            .map(choice => choice.retry === selected ? { ...storyReplyText(target), retry: selected } : choice);
        const added = { ...output, retry };
        // Also retain the canonical version if this is a historical preview.
        const keepsOlderSelection = !latest && selected > 0;
        const keep = new Set([0, ...(keepsOlderSelection ? [selected] : []), ...choices.filter(v => v.retry > 0 && (!keepsOlderSelection || v.retry !== selected)).slice(keepsOlderSelection ? -3 : -4).map(v => v.retry)]);
        return {
            ...target, ...(latest ? storyReplyText(output) : {}),
            replyVersions: { selected: latest ? retry : selected, nextRetry: retry + 1, choices: [...choices.filter(v => keep.has(v.retry)), added] },
        };
    }, true);
    return retry;
}

export async function selectStoryReplyVersion(sessionId: string, messageId: string, retry: number, expectedHistory: StoryHistoryRevision): Promise<void> {
    await changeStoryReply(sessionId, messageId, expectedHistory, () => true, (target, latest) => {
        const versions = target.replyVersions;
        const chosen = versions?.choices.find(v => v.retry === retry);
        if (!latest || !versions || !chosen) throw new Error("这段已有后续，请从所选版本新建分线。");
        if (versions.selected === retry) return target;
        const choices = versions.choices.map(v => v.retry === versions.selected ? { ...storyReplyText(target), retry: v.retry } : v);
        return { ...target, ...storyReplyText(chosen), replyVersions: { ...versions, choices, selected: retry } };
    });
}

/** Continue a historical candidate on a separate branch without editing the original chain. */
export async function forkStoryReplyVersion(sessionId: string, messageId: string, retry: number, expectedHistory: StoryHistoryRevision): Promise<StorySession> {
    const committed = await storyDb.transaction("rw", storyDb.sessions, storyDb.messages, async () => {
        const original = await storyDb.sessions.get(sessionId);
        const rows = await readStoryRows(sessionId);
        const index = rows.findIndex(row => row.id === messageId && row.role === "assistant");
        const candidate = rows[index]?.replyVersions?.choices.find(v => v.retry === retry);
        if (!original || !candidate) throw new Error("这个版本已不存在，未修改原剧情。");
        requireCurrentStoryHistory(sessionId, rows, expectedHistory);
        const ownerKey = getStorySessionOwnerKey(original);
        const siblings = (await storyDb.sessions.toArray()).filter(row => getStorySessionOwnerKey(row) === ownerKey);
        const now = new Date().toISOString();
        const branch: StorySession = {
            id: generateId("story_sess"), characterId: original.characterId,
            ownerType: original.ownerType, ownerId: original.ownerId, participantIds: original.participantIds,
            branchId: generateId("branch"), branchName: `重试分线 ${Math.max(0, ...siblings.map(row => row.branchOrder ?? 0)) + 1}`,
            branchOrder: Math.max(0, ...siblings.map(row => row.branchOrder ?? 0)) + 1,
            inheritRecentMemory: false, independentStory: true, createdAt: now, updatedAt: now,
            foldTags: original.foldTags, contextExcludedTags: original.contextExcludedTags,
            settings: original.settings, uiPrefs: original.uiPrefs, customCSS: original.customCSS,
            legacyTailRenderFallback: original.legacyTailRenderFallback,
        };
        let lastTime = 0;
        const copies = rows.slice(0, index + 1).filter(row => row.role !== "system").map(({ replyVersions: _versions, ...row }) => {
            lastTime = Math.max(lastTime + 1, Date.parse(row.createdAt) || 0);
            return { ...row, ...(row.id === messageId ? storyReplyText(candidate) : {}), id: generateId("story_msg"), sessionId: branch.id, createdAt: new Date(lastTime).toISOString() };
        });
        const source = _sessionsCache.find(row => row.id === sessionId) ?? original;
        const next = storyPreview(withSharedStoryPrefs(branch, sharedStoryPrefs(source)), copies[copies.length - 1]);
        await storyDb.sessions.add(next);
        await storyDb.messages.bulkAdd(copies);
        if (!storyHistoryMatches(sessionId, loadStoryMessages(sessionId), expectedHistory)) throw new Error("剧情记录已变化，未新建分线。");
        return { next, copies };
    });
    _sessionsCache.unshift(committed.next);
    _messagesCache.push(...committed.copies);
    return committed.next;
}

const STORY_ACTIVE_PAGE_MAP_KEY = "story-active-page-map-v1";
registerKvMigration(STORY_ACTIVE_PAGE_MAP_KEY);

function loadStoryActivePageMap(): Record<string, string> {
  try {
    const parsed = JSON.parse(kvGet(STORY_ACTIVE_PAGE_MAP_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed as Record<string, string> : {};
  } catch {
    return {};
  }
}

/** Use the same remembered branch in Story and in the prompt preview; never create one to preview. */
export function loadActiveStorySessionForOwner(ownerType: StoryOwnerType, ownerId: string): StorySession | undefined {
  const sessions = loadStorySessionsForOwner(ownerType, ownerId);
  const rememberedId = loadStoryActivePageMap()[`${ownerType}:${ownerId}`];
  return sessions.find(session => session.id === rememberedId)
    || sessions.find(session => (session.branchId || "main") === "main");
}

/** 把指定分页设为剧情 APP 下次打开的目标页，可由聊天邀请等跨 APP 流程调用。 */
export function saveStoryLaunchTarget(session: StorySession): void {
  const ownerType: StoryOwnerType = storyOwnerType(session.ownerType);
  const ownerId = session.ownerId || session.characterId;
  kvSet(STORY_ACTIVE_PAGE_MAP_KEY, JSON.stringify({ ...loadStoryActivePageMap(), [getStorySessionOwnerKey(session)]: session.id }));
  kvSet("story-last-active-target-v1", JSON.stringify({ ownerType, ownerId }));
  kvSet("story-last-active-character-id", session.characterId);
}

/** Delete a single story message */
export function deleteStoryMessage(messageId: string): void {
    _messagesCache = _messagesCache.filter(m => m.id !== messageId);
    storyDb.messages.delete(messageId).catch(() => undefined);
}

/** Delete a message and all messages after it (by createdAt in same session) */
export function deleteStoryMessagesFrom(sessionId: string, messageId: string): void {
    const msg = _messagesCache.find(m => m.id === messageId);
    if (!msg) return;
    const idsToDelete = _messagesCache
        .filter(m => m.sessionId === sessionId && m.createdAt >= msg.createdAt)
        .map(m => m.id);
    _messagesCache = _messagesCache.filter(m => !idsToDelete.includes(m.id));
    storyDb.messages.bulkDelete(idsToDelete).catch(() => undefined);
}

/** Edit a story message's rawContent (renderedContent will be rebuilt by cache invalidation) */
// A card image is presentation data. Update only that field, never the story text.
export async function setStoryIllustration(messageId: string, retry: number, illustration: StoryMessage["illustration"]) {
    const changes = await storyDb.transaction("rw", storyDb.messages, async () => {
        const row = await storyDb.messages.get(messageId);
        const versions = row?.replyVersions;
        if (!row || (versions ? !versions.choices.some(v => v.retry === retry) : retry !== 0)) {
            throw new Error("该剧情版本已不存在。");
        }
        const patch: Partial<StoryMessage> = {};
        if (!versions || versions.selected === retry) patch.illustration = illustration;
        if (versions) patch.replyVersions = {
            ...versions, choices: versions.choices.map(v => v.retry === retry ? { ...v, illustration } : v),
        };
        await storyDb.messages.update(messageId, patch);
        return patch;
    });
    const index = _messagesCache.findIndex(row => row.id === messageId);
    if (index >= 0) _messagesCache[index] = { ..._messagesCache[index], ...changes };
}

export function editStoryMessage(messageId: string, newRawContent: string): void {
    const idx = _messagesCache.findIndex(m => m.id === messageId);
    if (idx === -1) return;
    _messagesCache[idx] = {
        ..._messagesCache[idx],
        rawContent: newRawContent,
        renderedContent: undefined,
        regexSignature: undefined,
        parserVersion: undefined,
    };
    storyDb.messages.put(_messagesCache[idx]).catch(() => undefined);
}

export function replaceStoryMessages(sessionId: string, messages: StoryMessage[]): void {
    const rendered = new Map(messages.map(row => [row.id, row]));
    const merge = (row: StoryMessage) => {
        const next = row.sessionId === sessionId ? rendered.get(row.id) : undefined;
        if (!next || next.rawContent !== row.rawContent) return row;
        return { ...row, ...storyReplyText(next), illustration: row.illustration, tailRenderSnapshot: row.tailRenderSnapshot };
    };
    _messagesCache = _messagesCache.map(merge);
    void storyDb.transaction("rw", storyDb.messages, async () => {
        const current = await readStoryRows(sessionId);
        const updates = current.map(merge).filter((row, index) => row !== current[index]);
        await storyDb.messages.bulkPut(updates);
    }).catch(() => undefined);
}

function compactProjectionText(text: string, maxLen: number, preserveLines = false): string {
  const plain = text
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`-]+/g, " ")
    .replace(/\s+/g, space => preserveLines && /[\r\n]/.test(space) ? "\n" : " ")
    .trim();
  if (!plain) return "";
  return plain.length > maxLen ? `${plain.slice(0, maxLen)}...` : plain;
}

export function loadStoryProjectionEntries(
  characterId: string,
  options?: { includeDisplaySummaries?: boolean; afterTimestamp?: string; userName?: string; charName?: string }
): StoryProjectionEntry[] {
  const sessions = _sessionsCache.filter((item) => {
    if (item.ownerType === "solo") return false;
    const participants = item.participantIds?.length ? item.participantIds : [item.characterId];
    if (!participants.includes(characterId)) return false;
    return !item.independentStory || Boolean(item.includedInMemoryAt);
  });
  if (!sessions.length) return [];
  const messages = sessions.flatMap((session) => loadStoryMessages(session.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const projections: StoryProjectionEntry[] = [];

  for (let i = 0; i < messages.length; i++) {
    const current = messages[i];
    if (current.role !== "assistant") continue;
    if (options?.afterTimestamp && current.createdAt <= options.afterTimestamp) continue;

    if (!current.storySummary) continue;
    const summaryText = compactProjectionText(current.storySummary, 500);
    if (!summaryText) continue;

    const ts = formatChatTimestamp(current.createdAt);
    projections.push({
      id: `story_projection_${current.id}`,
      participantIds: sessions.find(s => s.id === current.sessionId)?.participantIds,
      timestamp: current.createdAt,
      content: `[事件 ${ts}] ${summaryText}`,
      ...(options?.includeDisplaySummaries && { displaySummary: compactProjectionText(current.storySummary, 500, true) }),
    });
  }

  return projections;
}
