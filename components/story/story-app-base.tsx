"use client";

import { OfflineImageComposeDialog } from "@/components/chat/offline-image-attachment";
import { useOfflineImageUrl } from "@/components/chat/offline-image-url";
import { formatChatUiTime } from "@/lib/chat-time";
import { readingCardStyle } from "@/lib/story-reading-colors";
import { storyBody, storyFoldTags, storyExportText } from "@/lib/story-fold-tags";
import { ChevronDown, ChevronLeft, ChevronRight, Copy, History, ImagePlus, PenLine, SendHorizontal, Pencil, RotateCcw, Smile, Trash2 } from "lucide-react";
import { MessageBubble } from "@/components/chat/message-bubble";
import { StickerPanel } from "@/components/chat/emoji-panel";
import { PhoneLauncher, PhoneOverlay, PhoneStatus, PhoneSkin } from "./story-phone";
import { formatStoryPhoneContext, loadStoryPhoneMessages } from "@/lib/story-phone-context";
import { placeChatContextMenu } from "../chat/chat-context-menu-position";

import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  BookOpenIcon,
  PaintBrushIcon,
  PaperAirplaneIcon,
  PlusIcon,
  StopIcon,
  XMarkIcon,
} from "@heroicons/react/24/solid";

/* 三条粗横条的实心菜单图标，与实心图标集的笔画粗细一致 */
function SolidMenuIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="3" y="4.6" width="18" height="2.8" />
      <rect x="3" y="10.6" width="18" height="2.8" />
      <rect x="3" y="16.6" width="18" height="2.8" />
    </svg>
  );
}

/* 粗笔画「‹」返回图标，笔画粗细与菜单横条一致 */
function SolidBackIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M15 5 L8 12 L15 19"
        stroke="currentColor"
        strokeWidth={2.8}
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

function MiniPhoneIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.6" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10 5h4M10.7 18.6h2.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
import CSSSchemeBar from "@/components/ui/css-scheme-picker";
import { Avatar } from "@/components/ui/primitives";
import { StoryHtmlRenderer, type StoryVoiceSegment } from "@/components/ui/story-html-renderer";
import { findStoryRange, type StorySearchTarget } from "./story-search";
import { StorySettingsPage } from "@/components/story/story-settings-page";
import { loadCharacters } from "@/lib/character-storage";
import { captureStoryReading, restoreStoryReading } from "@/lib/story-reading-position";
import { formatStoryProseDisplay } from "@/lib/prose-paragraph-display";
import { createStoryStreamPreviews } from "@/lib/story-stream-preview";
import { loadBindingConfig, loadPresets, resolveBinding, resolveUserIdentity, USER_IDENTITIES_UPDATED_EVENT } from "@/lib/settings-storage";
import {
  generateStoryCompletion,
  getStoryRenderSignature,
  rebuildStorySessionRenderCache,
} from "@/lib/story-engine";
import {
  storyCardTransparency,
  createOrGetStorySession,
  createStoryGroup,
  deleteStoryGroup,
  deleteStorySessions,
  loadActiveStorySessionForOwner,
  saveStoryLaunchTarget,
  appendStoryFloatingChatTranscript,
  hydrateStoryStorage,
  loadStoryGroups,
  loadStoryMessages,
  loadStorySessions,
  soloStoryId,
  isSoloStoryId,
  loadStorySessionsForOwner,
  loadStorySchemeRepository,
  resolveActiveStorySchemes,
  snapshotStoryTailRender,
  STORY_DEFAULT_THEATER_RENDER,
  resolveStoryTailRender,
  pushStoryMessage,
  clearStoryAttemptErrors,
  isStoryGenerationError,
  saveGeneratedStoryMessage,
  saveStoryReplyRetry,
  selectStoryReplyVersion,
  forkStoryReplyVersion,
  captureStoryHistoryRevision,
  storyHistoryMatches,
  resolveActiveQuickInputScheme,
  saveStorySchemeRepository,
  commitStoryTailSchemes,
  STORY_DEFAULT_QUICK_INPUT_OPTIONS,
  STORY_SCHEME_REPO_EVENT,
  deleteStoryMessage,
  deleteStoryMessagesFrom,
  setStoryIllustration,
  editStoryMessage,
  type StoryMessage,
  type StorySchemeRepository,
  type StorySession,
  updateStorySession,
  updateStoryGroup,
  type StoryCharacterSettings,
  type StoryGroup,
  type StoryOwnerType,
} from "@/lib/story-storage";
import { createOrGetSession, hydrateChatStorage, loadChatMessages, loadChatSessions, markChatSessionRead, pushChatMessage } from "@/lib/chat-storage";
import { flattenCompletionResult, generateChatCompletion } from "@/lib/chat-engine";
import { generateGroupChatCompletion } from "@/lib/group-chat-engine";
import { parseAIResponse } from "@/lib/rich-message-parser";
import { SessionCustomCSS } from "@/components/ui/session-custom-css";
import { STORY_CSS_EXAMPLE } from "@/lib/css-examples";
import { applyEditOutputRegex } from "@/lib/llm-prompt-assembler";
import { MacroEngine } from "@/lib/macro-engine";
import { kvGet, registerKvMigration } from "@/lib/kv-db";
import { downloadFile } from "@/lib/download-utils";
import {
  playAudioBlobViaMediaElement,
  resolveVoiceConfig,
  synthesizeSpeech,
  unlockAudioPlayback,
} from "@/lib/tts-service";

type StoryAppProps = {
  onClose: () => void;
  visible?: boolean;
  onGeneratingChange?: (busy: boolean) => void;
};

type StoryGenerationRun = {
  runId: string;
  controller: AbortController;
};

const activeStoryGenerationRuns = new Map<string, StoryGenerationRun>();
const storyVoiceCache = new Map<string, Blob>();
const STORY_VOICE_CACHE_LIMIT = 24;
const STORY_ACTIVE_CHARACTER_KEY = "story-last-active-character-id";
const STORY_ACTIVE_TARGET_KEY = "story-last-active-target-v1";
const DEFAULT_AUTO_READING_SPEED = 36;

registerKvMigration(STORY_ACTIVE_CHARACTER_KEY);
registerKvMigration(STORY_ACTIVE_TARGET_KEY);

type StoryActiveTarget = { ownerType: StoryOwnerType; ownerId: string };

function loadStoryActiveTarget(): StoryActiveTarget | null {
  try {
    const parsed = JSON.parse(kvGet(STORY_ACTIVE_TARGET_KEY) || "null") as StoryActiveTarget | null;
    if (!parsed || (parsed.ownerType !== "single" && parsed.ownerType !== "group" && parsed.ownerType !== "solo") || !parsed.ownerId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function cacheStoryVoice(key: string, blob: Blob) {
  if (storyVoiceCache.has(key)) storyVoiceCache.delete(key);
  storyVoiceCache.set(key, blob);
  while (storyVoiceCache.size > STORY_VOICE_CACHE_LIMIT) {
    const oldest = storyVoiceCache.keys().next().value;
    if (!oldest) break;
    storyVoiceCache.delete(oldest);
  }
}

function createStoryGenerationRun(sessionId: string): StoryGenerationRun {
  activeStoryGenerationRuns.get(sessionId)?.controller.abort();
  const run = {
    runId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    controller: new AbortController(),
  };
  activeStoryGenerationRuns.set(sessionId, run);
  return run;
}

function isStoryGenerationRunActive(sessionId: string, runId: string): boolean {
  const run = activeStoryGenerationRuns.get(sessionId);
  return Boolean(run && run.runId === runId && !run.controller.signal.aborted);
}

function finishStoryGenerationRun(sessionId: string, runId: string): boolean {
  const run = activeStoryGenerationRuns.get(sessionId);
  if (!run || run.runId !== runId) return false;
  activeStoryGenerationRuns.delete(sessionId);
  return true;
}

function cancelStoryGenerationRun(sessionId: string): boolean {
  const run = activeStoryGenerationRuns.get(sessionId);
  if (!run) return false;
  run.controller.abort();
  activeStoryGenerationRuns.delete(sessionId);
  return true;
}

function isAbortLikeError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException && error.name === "AbortError") return true;
  if (error instanceof Error) return error.name === "AbortError" || /aborted|abort/i.test(error.message);
  return false;
}

const StoryCardStats = memo(function StoryCardStats({ text, summaryTag, number, date }: {
  text: string; summaryTag?: string; number: number; date: string;
}) {
  const count = useMemo(() => {
    const body = storyBody(text, summaryTag).replace(/\s/g, "");
    return Array.from(body).length;
  }, [text, summaryTag]);
  return <span className="story-card-stats">#{number} · {count}字 · {formatChatUiTime(date)}</span>;
});

function StoryIllustration({ image, onClick, disabled }: { disabled: boolean; image: NonNullable<StoryMessage["illustration"]>; onClick: () => void }) {
  const url = useOfflineImageUrl(image.ref);
  return (
    <button type="button" className="story-illustration" disabled={disabled} aria-label="查看或更换配图" onClick={onClick}>
      {url ? <img src={url} alt="剧情配图" loading="lazy" /> : image.prompt}
    </button>
  );
}

const CSS_EXAMPLE = STORY_CSS_EXAMPLE;
const STORY_THEMES = [
  { id: "paper", color: "#94a3b8", name: "纸白" },
  { id: "warm", color: "#b89870", name: "手账" },
  { id: "night", color: "#3a4560", name: "夜读" },
  { id: "ink", color: "#1a1a1a", name: "水墨" },
  { id: "rose", color: "#d4889a", name: "玫瑰" },
  { id: "sage", color: "#7a9a6a", name: "青苔" },
] as const;


function resizeStoryComposerTextarea(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 120) + "px";
}

const STORY_GENERATION_STATUS = ["整理场景", "续写剧情", "打磨对白", "写入故事"];
const STORY_INITIAL_LOAD = 10;
const STORY_LOAD_MORE_COUNT = 10;

function StoryReplyContent({
  sessionId, previews, retrying, children,
}: {
  sessionId: string;
  previews: ReturnType<typeof createStoryStreamPreviews>;
  retrying: boolean;
  children: React.ReactNode;
}) {
  const subscribe = useCallback((notify: () => void) => retrying ? previews.subscribe(sessionId, notify) : () => {}, [previews, retrying, sessionId]);
  const getSnapshot = useCallback(() => retrying ? previews.get(sessionId) : "", [previews, retrying, sessionId]);
  const preview = useSyncExternalStore(subscribe, getSnapshot, () => "");
  // Keep the existing renderer mounted when retry starts. Folded blocks and
  // iframe heights should not reset just because the first chunk is pending.
  return (
    <div className={retrying ? "story-inline-retry-content" : "story-reply-layout-transparent"}>
      <div
        className={retrying ? undefined : "story-reply-layout-transparent"}
        aria-hidden={preview ? true : undefined}
        style={{ visibility: preview ? "hidden" : undefined }}
      >
        {children}
      </div>
      {preview ? <div className="story-stream-preview" aria-live="off">{formatStoryProseDisplay(preview)}</div> : null}
    </div>
  );
}

function StoryGeneratingIndicator({
  characterName,
  avatar,
  sessionId,
  previews,
}: {
  characterName: string;
  avatar?: string;
  sessionId: string;
  previews: ReturnType<typeof createStoryStreamPreviews>;
}) {
  const subscribe = useCallback((notify: () => void) => previews.subscribe(sessionId, notify), [previews, sessionId]);
  const getSnapshot = useCallback(() => previews.get(sessionId), [previews, sessionId]);
  const preview = useSyncExternalStore(subscribe, getSnapshot, () => "");
  const hasPreview = Boolean(preview);
  const [statusIndex, setStatusIndex] = useState(0);
  const status = hasPreview ? "正在续写" : STORY_GENERATION_STATUS[statusIndex % STORY_GENERATION_STATUS.length];

  useEffect(() => {
    if (hasPreview) return;
    const timer = window.setInterval(() => {
      setStatusIndex((index) => (index + 1) % STORY_GENERATION_STATUS.length);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [hasPreview]);

  return (
    <article className="story-row" data-role="assistant">
      <div className="story-msg-head">
        <div className="story-avatar-wrap">
          <Avatar src={avatar || undefined} name={characterName} size="md" />
        </div>
        <div className="story-msg-meta">
          <span className="story-msg-name">{characterName}</span>
          <span className="story-msg-time story-generating-head">{status}</span>
        </div>
      </div>
      <div className="story-bubble-wrap">
        {hasPreview ? (
          <div className="story-bubble story-stream-preview" aria-live="off">{formatStoryProseDisplay(preview)}</div>
        ) : (
          <div className="story-bubble story-generating-bubble" aria-label="正在生成剧情">
            <span className="story-generating-copy">{status}</span>
            <span className="story-generating-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </div>
        )}
      </div>
    </article>
  );
}

const StoryComposer = memo(function StoryComposer({
  sessionId,
  drafts,
  isGenerating,
  appendRef,
  onSend,
  autoReadingEnabled,
  autoReading,
  currentReadExpanded,
  canAutoRead,
  onToggleAutoReading,
  onCurrentReadControl,
  onStop,
  quickInputEnabled,
  quickInputOptions,
  quickInputCursor,
}: {
  isGenerating: boolean;
  sessionId: string;
  drafts: Map<string, string>;
  appendRef: React.RefObject<((text: string) => void) | null>;
  onSend: (text: string) => void;
  autoReadingEnabled: boolean;
  autoReading: boolean;
  currentReadExpanded: boolean;
  canAutoRead: boolean;
  onToggleAutoReading: () => void;
  onCurrentReadControl: () => void;
  onStop: () => void;
  quickInputEnabled: boolean;
  quickInputOptions: string[];
  quickInputCursor: "left" | "middle" | "right";
}) {
  const [draft, setDraft] = useState(() => drafts.get(sessionId) ?? "");
  const [quickPanelOpen, setQuickPanelOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // 目录和设置会卸载输入栏，草稿只在本次打开剧情期间按分线保留。
  useLayoutEffect(() => {
    if (draft) drafts.set(sessionId, draft);
    else drafts.delete(sessionId);
  }, [draft, drafts, sessionId]);

  useLayoutEffect(() => {
    if (textareaRef.current?.value) resizeStoryComposerTextarea(textareaRef.current);
  }, []);
  // 记录输入框最近一次选区/光标：点快捷选项时按钮会抢走焦点，
  // 这时 selectionStart 已经不可靠，用这个 ref 兜底
  const lastSelectionRef = useRef<{ start: number; end: number } | null>(null);

  const rememberSelection = (el: HTMLTextAreaElement) => {
    lastSelectionRef.current = { start: el.selectionStart, end: el.selectionEnd };
  };

  const insertQuickOption = (option: string) => {
    const sel = lastSelectionRef.current;
    const start = Math.min(sel ? sel.start : draft.length, draft.length);
    const end = Math.max(start, Math.min(sel ? sel.end : draft.length, draft.length));
    const nextDraft = draft.slice(0, start) + option + draft.slice(end);
    // 光标落点：左边=插入内容之前；中间=成对符号正中（单字符视作末尾）；右边=插入内容之后
    const caretOffset = quickInputCursor === "left"
      ? 0
      : quickInputCursor === "right"
        ? option.length
        : Math.ceil(option.length / 2);
    const caret = start + caretOffset;
    setDraft(nextDraft);
    lastSelectionRef.current = { start: caret, end: caret };
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      resizeStoryComposerTextarea(textarea);
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(caret, caret);
    });
  };

  useImperativeHandle(appendRef, () => (text: string) => {
    setDraft(prev => prev + text);
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      resizeStoryComposerTextarea(textarea);
      textarea.focus();
    });
  }, []);

  const submit = () => {
    if (isGenerating) {
      onStop();
      return;
    }
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (textarea) resizeStoryComposerTextarea(textarea);
    });
    onSend(text);
  };

  return (
    <div data-keyboard-bar className="story-composer">
      {quickInputEnabled && quickPanelOpen && quickInputOptions.length > 0 ? (
        <div className="story-quick-panel" role="toolbar" aria-label="快捷输入面板">
          {quickInputOptions.map((option, index) => (
            <button
              key={`${index}-${option}`}
              type="button"
              className="story-quick-chip"
              onClick={() => insertQuickOption(option)}
            >
              {option}
            </button>
          ))}
        </div>
      ) : null}
      {quickInputEnabled || autoReadingEnabled ? (
        <div className="story-composer-tools">
          {quickInputEnabled ? (
            <button
              type="button"
              className="story-quick-input-btn"
              data-open={quickPanelOpen ? "true" : undefined}
              onClick={() => setQuickPanelOpen((open) => !open)}
              aria-expanded={quickPanelOpen}
              aria-label={quickPanelOpen ? "收起快捷输入面板" : "展开快捷输入面板"}
            >
              输入
            </button>
          ) : null}
          {autoReadingEnabled ? (
            <>
              <button
                type="button"
                className="story-auto-read-btn"
                data-reading={autoReading ? "true" : undefined}
                onClick={onToggleAutoReading}
                disabled={!autoReading && !canAutoRead}
                aria-label={autoReading ? "停止自动阅读" : "从最新角色消息开始自动阅读"}
              >
                {autoReading ? "停止" : "自动"}
              </button>
              <button
                type="button"
                className="story-current-read-btn"
                data-expanded={currentReadExpanded ? "true" : undefined}
                onClick={onCurrentReadControl}
                disabled={!canAutoRead}
                aria-label={currentReadExpanded ? "从当前位置开始自动阅读" : "展开当前位置阅读按钮"}
                title="从当前位置开始阅读"
              >
                <BookOpenIcon width={14} height={14} aria-hidden="true" />
                {currentReadExpanded ? <span>从当前位置开始阅读</span> : null}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      <textarea
        ref={textareaRef}
        rows={1}
        value={draft}
        onFocus={(event) => { resizeStoryComposerTextarea(event.currentTarget); rememberSelection(event.currentTarget); }}
        onSelect={(event) => rememberSelection(event.currentTarget)}
        onKeyUp={(event) => rememberSelection(event.currentTarget)}
        onChange={(event) => {
          setDraft(event.target.value);
          rememberSelection(event.currentTarget);
          resizeStoryComposerTextarea(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
          }
        }}
        aria-label="剧情输入"
      />
      <button type="button" className="story-send-btn" aria-label="续写剧情" title="续写剧情"
        disabled={isGenerating} onClick={() => onSend("继续")}>
        <PenLine size={18} />
      </button>
      <button type="button"
        className="story-send-btn"
        onClick={submit}
        aria-label={isGenerating ? "停止剧情生成" : "发送剧情输入"}
        title={isGenerating ? "停止剧情生成" : "发送剧情输入"}
        disabled={!isGenerating && !draft.trim()}
      >
        {isGenerating ? <StopIcon width={17} height={17} /> : <SendHorizontal size={18} />}
      </button>
    </div>
  );
});

export function StoryApp({ onClose, visible = true, onGeneratingChange }: StoryAppProps) {
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [, setStorageVersion] = useState(0);
  // 公用方案仓库版本：仓库内容变化（设置页/小卷工具写入）时刷新方案相关 UI
  const [schemeRepoVersion, setSchemeRepoVersion] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState<boolean | "catalog">(false);
  const [showStickers, setShowStickers] = useState(false);
  const [floatingPhoneOpen, setFloatingPhoneOpen] = useState(false);
  const [floatingGroupSessionId, setFloatingGroupSessionId] = useState("");
  const [floatingChatDraft, setFloatingChatDraft] = useState("");
  const [floatingChatGenerating, setFloatingChatGenerating] = useState(false);
  const [floatingChatVersion, setFloatingChatVersion] = useState(0);
  const [activeCharacterId, setActiveCharacterId] = useState<string>("");
  const [activeGroupId, setActiveGroupId] = useState<string>("");
  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [messages, setMessages] = useState<StoryMessage[]>([]);
  const [visibleMessageCount, setVisibleMessageCount] = useState(STORY_INITIAL_LOAD);
  const [composerDrafts] = useState(() => new Map<string, string>());
  const appendRef = useRef<((text: string) => void) | null>(null);
  const [customCssDraft, setCustomCssDraft] = useState("");
  const [foldTagsDraft, setFoldTagsDraft] = useState("");
  const [contextExcludedTagsDraft, setContextExcludedTagsDraft] = useState("");
  // 生成状态按会话记录：避免在 A 会话生成时切到 B 会话也显示"正在生成"
  const [generatingSessionIds, setGeneratingSessionIds] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  const generatingSessionsRef = useRef<ReadonlyMap<string, string | null>>(generatingSessionIds);
  const [storyStreamPreviews] = useState(createStoryStreamPreviews);
  const [picture, setPicture] = useState<{
    sessionId: string; turnId: string; role: "user" | "assistant"; retry: number;
    text: string; image: StoryMessage["illustration"];
  } | null>(null);
  const [storyVersionPreviews, setStoryVersionPreviews] = useState<Record<string, number>>({});
  const [storyVersionBusy, setStoryVersionBusy] = useState(false);
  const storyVersionWriteRef = useRef(false);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [contextMenuPoint, setContextMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [cssModalOpen, setCssModalOpen] = useState(false);
  const [quickStoryOpen, setQuickStoryOpen] = useState(false);
  const [quickStoryIndependent, setQuickStoryIndependent] = useState(true);
  const [playingVoiceSegmentId, setPlayingVoiceSegmentId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [autoReading, setAutoReading] = useState(false);
  const [currentReadExpanded, setCurrentReadExpanded] = useState(false);
  const searchTarget = useRef<StorySearchTarget | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const storyRootRef = useRef<HTMLDivElement | null>(null);
  const shellInnerRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const activeSessionIdRef = useRef("");
  const cacheRefreshKeyRef = useRef<string | null>(null);
  const loadMoreRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  // ── 设置页往返的滚动位置恢复 ──
  // 设置页会整体卸载 story-stage（提前 return 渲染设置页），返回后是全新 DOM，
  // scrollTop 归零表现为"一进设置再回来就跳回顶部"。这里在 onScroll 里持续记录
  // 位置，返回时写回；设置期间切换角色或消息数量变化则放弃恢复、贴到底部。
  const stageScrollMemoRef = useRef(0);
  const settingsOpenSnapshotRef = useRef<{ sessionId: string; messageCount: number } | null>(null);
  const messagesLengthRef = useRef(0);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const startPosRef = useRef<{ x: number; y: number; pointerId: number; messageId: string } | null>(null);
  const voicePlaybackRef = useRef<{ abort: () => void } | null>(null);
  const voiceRequestIdRef = useRef(0);
  const voiceNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const miniPhoneScrollRef = useRef<HTMLDivElement | null>(null);
  const autoStartedSessionIdsRef = useRef(new Set<string>());

  const characters = useMemo(() => ready ? loadCharacters() : [], [ready]);
  const [identityVersion, setIdentityVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setIdentityVersion(value => value + 1);
    window.addEventListener(USER_IDENTITIES_UPDATED_EVENT, refresh);
    window.addEventListener("settings-bindings-updated", refresh);
    return () => {
      window.removeEventListener(USER_IDENTITIES_UPDATED_EVENT, refresh);
      window.removeEventListener("settings-bindings-updated", refresh);
    };
  }, []);
  const solo = isSoloStoryId(activeCharacterId);
  const soloIdentity = useMemo(() => resolveUserIdentity(undefined, "story"), [ready, identityVersion, visible]);
  const soloId = soloStoryId(soloIdentity);
  const userIdentity = useMemo(
    () => solo ? soloIdentity : resolveUserIdentity(activeCharacterId, "story"),
    [solo, soloIdentity, activeCharacterId, identityVersion, visible]
  );
  const currentCharacter = useMemo(
    () => solo ? { id: activeCharacterId, name: "旁白", avatar: null }
      : characters.find((character) => character.id === activeCharacterId) || null,
    [solo, characters, activeCharacterId]
  );
  const sessions = loadStorySessions();
  const storyGroups: StoryGroup[] = loadStoryGroups();
  const activeGroup = storyGroups.find((group) => group.id === activeGroupId) || null;
  const activeOwnerType: StoryOwnerType = activeGroup ? "group" : solo ? "solo" : "single";
  const activeOwnerId = activeGroup?.id || activeCharacterId;
  const ownerSessions = activeOwnerId ? loadStorySessionsForOwner(activeOwnerType, activeOwnerId) : [];
  const ownerMainSession = ownerSessions.find((session) => (session.branchId || "main") === "main") || ownerSessions[0] || null;
  const currentSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) || null,
    [sessions, activeSessionId]
  );
  const storyDisplayName = solo ? (soloIdentity?.name || "我") + "的番外" : activeGroup?.name || currentCharacter?.name || "剧情";
  const assistantName = solo ? "旁白" : storyDisplayName;
  const storyAvatar = ownerMainSession?.storyAvatar || (solo ? soloIdentity?.avatarUrl : currentCharacter?.avatar) || "";
  const uiPrefs = currentSession?.uiPrefs || {};
  const useSerifFont = uiPrefs.useSerifFont === true;
  const storySettings: StoryCharacterSettings = currentSession?.settings || {};
  // 方案定义统一来自公用仓库（所有角色共享），角色设置里只有“启用哪一个”
  const schemeRepo: StorySchemeRepository = useMemo(
    () => loadStorySchemeRepository(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schemeRepoVersion, ready],
  );
  const activeTailRender = snapshotStoryTailRender(resolveActiveStorySchemes(storySettings, schemeRepo));
  const boundPreset = useMemo(() => {
    if (!activeCharacterId) return null;
    const slot = resolveBinding(loadBindingConfig(), solo ? undefined : activeCharacterId, "story");
    return (slot.presetId ? loadPresets().find((item) => item.id === slot.presetId) : null)
      || loadPresets().find((item) => item.builtIn)
      || null;
  }, [activeCharacterId, solo, identityVersion, visible]);
  const floatingGroupChatCandidates = useMemo(() => activeGroup
    ? loadChatSessions().filter((item) => item.isGroup && activeGroup.characterIds.every((id) => item.participantIds?.includes(id)))
    : [], [activeGroup, floatingChatVersion]);
  const floatingChatSession = useMemo(() => {
    if (!activeCharacterId || solo) return null;
    if (activeGroup) {
      const selected = floatingGroupChatCandidates.find((item) => item.id === floatingGroupSessionId);
      if (selected) return selected;
      return floatingGroupChatCandidates[0] || null;
    }
    return loadChatSessions().find((item) => item.contactId === activeCharacterId && !item.isGroup) || null;
  }, [activeCharacterId, solo, activeGroup, floatingChatVersion, floatingGroupChatCandidates, floatingGroupSessionId]);
  const phoneUser = useMemo(() => resolveUserIdentity(activeGroup ? undefined : activeCharacterId, activeGroup ? "group_chat" : "chat"), [activeGroup, activeCharacterId, floatingPhoneOpen]);
  useEffect(() => {
    if (!floatingPhoneOpen) return;
    let active = true;
    const refresh = () => { if (active) setFloatingChatVersion(v => v + 1); };
    window.addEventListener("chat-messages-updated", refresh);
    window.addEventListener("chat-message-pushed", refresh);
    window.addEventListener("chat-messages-deleted", refresh);
    window.addEventListener("chat-sessions-updated", refresh);
    void hydrateChatStorage().then(refresh).catch(() => showVoiceNotice("读取聊天记录失败"));
    return () => {
      active = false;
      window.removeEventListener("chat-messages-updated", refresh);
      window.removeEventListener("chat-message-pushed", refresh);
      window.removeEventListener("chat-messages-deleted", refresh);
      window.removeEventListener("chat-sessions-updated", refresh);
    };
  }, [floatingPhoneOpen]);
  const needPhoneHistory = floatingPhoneOpen || (!currentSession?.independentStory && storySettings.floatingPhoneInContext);
  const floatingChatMessages = useMemo(() => needPhoneHistory && floatingChatSession
    ? loadStoryPhoneMessages(floatingChatSession.id) : [], [needPhoneHistory, floatingChatSession, floatingChatVersion]);
  const floatingChatContext = useMemo(() => formatStoryPhoneContext(
    floatingChatMessages, currentCharacter?.name || "角色", phoneUser?.name || "用户",
  ), [currentCharacter?.name, floatingChatMessages, phoneUser?.name]);
  const isGenerating = Boolean(activeSessionId) && generatingSessionIds.has(activeSessionId);
  const inlineRetryTarget = generatingSessionIds.get(activeSessionId);
  const latestAssistantMessageId = useMemo(
    () => [...messages].reverse().find((message) => message.role === "assistant")?.id || "",
    [messages],
  );

  const autoBottomLockRef = useRef(true);
  const pendingVersionReading = useRef<{ sessionId: string; saved: NonNullable<ReturnType<typeof captureStoryReading>> } | null>(null);
  const versionPickerReading = useRef<{ sessionId: string; messageId: string; saved: ReturnType<typeof captureStoryReading> } | null>(null);
  const pendingReading = useRef<{
    sessionId: string;
    retryId?: string | null;
    saved: NonNullable<ReturnType<typeof captureStoryReading>>;
  } | null>(null);
  const markGenerating = useCallback((sessionId: string, on: boolean, retryTargetId?: string) => {
    const previous = generatingSessionsRef.current;
    if (on === previous.has(sessionId)) return;
    const saved = !on && activeSessionIdRef.current === sessionId && scrollRef.current
      && storyStreamPreviews.get(sessionId) && captureStoryReading(scrollRef.current);
    if (saved) {
      // Keep the preview mounted until React commits its replacement.
      autoBottomLockRef.current = false;
      const retryId = previous.get(sessionId);
      pendingReading.current = { sessionId, retryId, saved };
      if (saved.keepFirst && !retryId) setVisibleMessageCount(n => n + 1);
    } else {
      storyStreamPreviews.set(sessionId, "");
    }
    const next = new Map(previous);
    if (on) next.set(sessionId, retryTargetId ?? null); else next.delete(sessionId);
    generatingSessionsRef.current = next;
    if ((previous.size > 0) !== (next.size > 0)) onGeneratingChange?.(next.size > 0);
    if (mountedRef.current) setGeneratingSessionIds(next);
  }, [storyStreamPreviews, onGeneratingChange]);

  useEffect(() => {
    if (!activeGroup) {
      setFloatingGroupSessionId("");
      return;
    }
    if (floatingGroupSessionId && floatingGroupChatCandidates.some((item) => item.id === floatingGroupSessionId)) return;
    const matching = floatingGroupChatCandidates.find((item) => activeGroup.characterIds.every((id) => item.participantIds?.includes(id)));
    setFloatingGroupSessionId(matching?.id || floatingGroupChatCandidates[0]?.id || "");
  }, [activeGroup?.id, floatingGroupChatCandidates, floatingGroupSessionId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      voiceRequestIdRef.current += 1;
      voicePlaybackRef.current?.abort();
      if (voiceNoticeTimerRef.current) clearTimeout(voiceNoticeTimerRef.current);
      for (const id of generatingSessionsRef.current.keys()) cancelStoryGenerationRun(id);
      generatingSessionsRef.current = new Map();
    };
  }, []);

  useEffect(() => {
    if (visible) return;
    setAutoReading(false);
    voiceRequestIdRef.current += 1;
    voicePlaybackRef.current?.abort();
    voicePlaybackRef.current = null;
    setPlayingVoiceSegmentId(null);
  }, [visible]);

  useEffect(() => {
    voiceRequestIdRef.current += 1;
    voicePlaybackRef.current?.abort();
    voicePlaybackRef.current = null;
    setPlayingVoiceSegmentId(null);
  }, [activeSessionId, latestAssistantMessageId]);

  const keepMiniPhonePosition = useRef(false);
  function changeStickerPanel(open: boolean) {
    if (open === showStickers) return;
    const node = miniPhoneScrollRef.current;
    // Measure before the panel changes the message viewport height.
    keepMiniPhonePosition.current = !!node && node.scrollHeight - node.scrollTop - node.clientHeight > 2;
    setShowStickers(open);
  }

  useLayoutEffect(() => {
    const keepPosition = keepMiniPhonePosition.current;
    keepMiniPhonePosition.current = false;
    const node = miniPhoneScrollRef.current;
    if (floatingPhoneOpen && node && !keepPosition) node.scrollTop = node.scrollHeight;
  }, [floatingChatGenerating, floatingChatVersion, floatingPhoneOpen, floatingChatSession?.id, showStickers]);

  function activateStorySession(session: StorySession) {
    setActiveSessionId(session.id);
    activeSessionIdRef.current = session.id;
    setVisibleMessageCount(STORY_INITIAL_LOAD);
    setStoryVersionPreviews({});
    setPicture(null);
    setMessages(loadStoryMessages(session.id));
    setCustomCssDraft(session.customCSS || "");
    setFoldTagsDraft(storyFoldTags(session.foldTags));
    setContextExcludedTagsDraft(session.contextExcludedTags ?? "think,thinking,story_theater");
    saveStoryLaunchTarget(session);
    setStorageVersion((value) => value + 1);
  }

  function resolveOwnerSession(ownerType: StoryOwnerType, ownerId: string, primaryCharacterId: string, participantIds?: string[]): StorySession {
    const main = createOrGetStorySession(primaryCharacterId, { ownerType, ownerId, participantIds, branchId: "main" });
    return loadActiveStorySessionForOwner(ownerType, ownerId) || main;
  }

  useEffect(() => {
    let cancelled = false;
    hydrateStoryStorage().then(() => {
      if (cancelled) return;
      const availableCharacters = loadCharacters();
      const groups = loadStoryGroups();
      const rememberedTarget = loadStoryActiveTarget();
      const rememberedCharacterId = kvGet(STORY_ACTIVE_CHARACTER_KEY) || "";
      const recentCharacterId = loadStorySessions()[0]?.characterId || "";
      const initialChar = availableCharacters.some((item) => item.id === rememberedCharacterId)
        ? rememberedCharacterId
        : availableCharacters.some((item) => item.id === recentCharacterId)
          ? recentCharacterId
          : availableCharacters[0]?.id || "";
      const rememberedGroup = rememberedTarget?.ownerType === "group"
        ? groups.find((group) => group.id === rememberedTarget.ownerId)
        : null;
      const groupPrimary = rememberedGroup?.characterIds.find((id) => availableCharacters.some((character) => character.id === id));
      if (rememberedTarget?.ownerType === "solo" || !initialChar) {
        handleSoloSelect();
      } else if (rememberedGroup && groupPrimary) {
        setActiveGroupId(rememberedGroup.id);
        setActiveCharacterId(groupPrimary);
        activateStorySession(resolveOwnerSession("group", rememberedGroup.id, groupPrimary, rememberedGroup.characterIds));
      } else if (initialChar) {
        setActiveGroupId("");
        setActiveCharacterId(initialChar);
        activateStorySession(resolveOwnerSession("single", initialChar, initialChar, [initialChar]));
      }
      setReady(true);
    }).catch(error => {
      console.warn("[Story] Failed to open session", error);
      if (!cancelled) setLoadFailed(true);
    });
    return () => { cancelled = true; };
  }, [loadAttempt]);

  useEffect(() => {
    setAutoReading(false);
    setCurrentReadExpanded(false);
  }, [activeSessionId]);

  // Listen for live CSS updates from 小卷
  useEffect(() => {
    const onCSSUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.sessionId === activeSessionId) {
        setCustomCssDraft(detail.css || "");
        setStorageVersion(v => v + 1);
      }
    };
    window.addEventListener("story-session-css-updated", onCSSUpdate);
    return () => window.removeEventListener("story-session-css-updated", onCSSUpdate);
  }, [activeSessionId]);

  // Listen for story tail scheme updates from 小卷 (剧情方案套件)
  useEffect(() => {
    const onSettingsUpdate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.sessionId && detail.sessionId === activeSessionIdRef.current) {
        setStorageVersion((value) => value + 1);
      }
    };
    window.addEventListener("story-session-settings-updated", onSettingsUpdate);
    return () => window.removeEventListener("story-session-settings-updated", onSettingsUpdate);
  }, []);

  // 公用方案仓库变化（设置页保存/小卷工具写入/迁移）时刷新方案相关 UI
  useEffect(() => {
    const onRepoUpdate = () => {
      setSchemeRepoVersion((value) => value + 1);
      setStorageVersion((value) => value + 1);
    };
    window.addEventListener(STORY_SCHEME_REPO_EVENT, onRepoUpdate);
    return () => window.removeEventListener(STORY_SCHEME_REPO_EVENT, onRepoUpdate);
  }, []);

  const foldToggleSuppressUntilRef = useRef(0);
  // 段落编辑期间：贴底锁必须关掉，否则编辑框自适应高度每次变化都会被
  // ResizeObserver 拽到底部（表现为"一打字就滚到底"）
  const editingMessageIdRef = useRef<string | null>(null);
  useEffect(() => {
    editingMessageIdRef.current = editingMessageId;
    if (editingMessageId) autoBottomLockRef.current = false;
  }, [editingMessageId]);
  // 编辑草稿放 ref、textarea 非受控：逐键 setState 会让 React 回写 value，
  // 中文输入法下 iOS 会光标错位；逐键改 style.height 又会触发 iOS 自动滚动。
  // 高度自适应改由纯 CSS 镜像（.story-grow-wrap::after）完成，打字零 JS 干预。
  const editingDraftRef = useRef("");
  const streamIsVisible = useCallback(() => Boolean(storyStreamPreviews.get(activeSessionIdRef.current)), [storyStreamPreviews]);
  const scrollStoryToBottom = useCallback(() => {
    if (!autoBottomLockRef.current || streamIsVisible() || editingMessageIdRef.current || generatingSessionsRef.current.get(activeSessionIdRef.current)) return;
    const node = scrollRef.current;
    if (!node) return;
    // 已经贴底（或 iOS 橡皮筋回弹超出底部）时不再强写 scrollTop：
    // 否则 ResizeObserver → 贴底 → scroll 事件 → 再贴底会形成每帧循环，
    // 并和 iOS 的回弹动画互相打架
    if (node.scrollHeight - node.scrollTop - node.clientHeight < 1) return;
    const prevBehavior = node.style.scrollBehavior;
    node.style.scrollBehavior = "auto";
    node.scrollTop = node.scrollHeight;
    requestAnimationFrame(() => {
      if (autoBottomLockRef.current && !streamIsVisible() && !generatingSessionsRef.current.get(activeSessionIdRef.current)) node.scrollTop = node.scrollHeight;
      requestAnimationFrame(() => {
        node.style.scrollBehavior = prevBehavior;
      });
    });
  }, [streamIsVisible]);

  // Keep the reader at the latest story entry on entry/session switch/message append.
  const prevMsgCountRef = useRef(0);
  const prevScrollSessionRef = useRef("");
  useLayoutEffect(() => {
    const pending = pendingReading.current;
    if (pending && !generatingSessionIds.has(pending.sessionId)) {
      pendingReading.current = null;
      storyStreamPreviews.set(pending.sessionId, "");
    }
    const node = scrollRef.current;
    if (!node) return;
    const sessionChanged = prevScrollSessionRef.current !== activeSessionId;
    const shouldStickToBottom = sessionChanged || messages.length > prevMsgCountRef.current || prevMsgCountRef.current === 0;
    prevScrollSessionRef.current = activeSessionId;
    prevMsgCountRef.current = messages.length;
    if (pending && pending.sessionId === activeSessionId && !isGenerating && !sessionChanged) {
      autoBottomLockRef.current = false;
      restoreStoryReading(node, pending.saved, pending.retryId || latestAssistantMessageId);
      stageScrollMemoRef.current = node.scrollTop;
      return;
    }
    if (searchTarget.current || !shouldStickToBottom) return;

    autoBottomLockRef.current = true;
    scrollStoryToBottom();
    const timers = [80, 300, 800, 1600].map((delay) => (
      setTimeout(() => {
        if (autoBottomLockRef.current) scrollStoryToBottom();
      }, delay)
    ));
    return () => timers.forEach(clearTimeout);
  }, [messages.length, activeSessionId, scrollStoryToBottom, isGenerating, latestAssistantMessageId, storyStreamPreviews]);

  useLayoutEffect(() => {
    const pending = pendingVersionReading.current;
    pendingVersionReading.current = null;
    const node = scrollRef.current;
    if (!node || !pending || pending.sessionId !== activeSessionId) return;
    const restore = () => {
      autoBottomLockRef.current = false;
      const clamped = restoreStoryReading(node, pending.saved, "");
      stageScrollMemoRef.current = node.scrollTop;
      return clamped;
    };
    const clamped = restore();
    const inner = node.querySelector(".story-stage-inner");
    if (!clamped || !inner || typeof ResizeObserver === "undefined") return;
    // A custom frame may still be measuring its new height. Retry only while
    // the original position is out of range, and stop if the reader takes over.
    const observer = new ResizeObserver(() => { if (!restore()) stop(); });
    const stop = () => {
      observer.disconnect();
      for (const type of ["pointerdown", "touchstart", "wheel", "keydown"]) {
        node.removeEventListener(type, stop, true);
      }
    };
    for (const type of ["pointerdown", "touchstart", "wheel", "keydown"]) {
      node.addEventListener(type, stop, { capture: true, passive: true });
    }
    observer.observe(inner);
    return stop;
  }, [activeSessionId, messages, storyVersionPreviews, settingsOpen]);

  useEffect(() => {
    const node = scrollRef.current;
    const inner = node?.querySelector(".story-stage-inner");
    if (!node || !inner || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (performance.now() < foldToggleSuppressUntilRef.current) return;
      if (editingMessageIdRef.current) return; // 编辑中不自动贴底
      if (!autoBottomLockRef.current) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scrollStoryToBottom);
    });
    observer.observe(inner);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [activeSessionId, scrollStoryToBottom, settingsOpen]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const handleToggle = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLDetailsElement)) return;
      if (!node.contains(target)) return;
      if (!target.matches(".story-fold-block, .story-summary-fold")) return;
      foldToggleSuppressUntilRef.current = performance.now() + 500;
      autoBottomLockRef.current = false;
    };
    node.addEventListener("toggle", handleToggle, true);
    return () => node.removeEventListener("toggle", handleToggle, true);
  }, [activeSessionId, settingsOpen]);

  const cardNumbers = useMemo(() => {
    const numbers = new Map<string, number>();
    for (const message of messages) {
      if (message.role !== "system") numbers.set(message.id, numbers.size + 1);
    }
    return numbers;
  }, [messages]);

  const visibleMessages = useMemo(() => {
    return messages.slice(-visibleMessageCount);
  }, [messages, visibleMessageCount]);
  const hasMoreMessages = visibleMessages.length < messages.length;

  const startAutoReading = useCallback((from: "latest" | "current") => {
    const node = scrollRef.current;
    if (!node || messages.length === 0) return;
    autoBottomLockRef.current = false;

    if (from === "latest" && latestAssistantMessageId) {
      const escapedId = typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(latestAssistantMessageId)
        : latestAssistantMessageId.replace(/["\\]/g, "\\$&");
      const latest = node.querySelector<HTMLElement>(`[data-story-message-id="${escapedId}"]`);
      if (latest) {
        const nodeRect = node.getBoundingClientRect();
        const latestRect = latest.getBoundingClientRect();
        const target = node.scrollTop + latestRect.top - nodeRect.top - node.clientHeight / 2;
        node.scrollTop = Math.max(0, Math.min(node.scrollHeight - node.clientHeight, Math.round(target)));
      }
    }

    setCurrentReadExpanded(false);
    requestAnimationFrame(() => setAutoReading(true));
  }, [latestAssistantMessageId, messages.length]);

  useEffect(() => {
    if (!autoReading) return;
    const node = scrollRef.current;
    if (!node) {
      setAutoReading(false);
      return;
    }

    const speed = Math.max(12, Math.min(120, uiPrefs.autoReadingSpeed ?? DEFAULT_AUTO_READING_SPEED));
    const previousScrollBehavior = node.style.getPropertyValue("scroll-behavior");
    const previousScrollBehaviorPriority = node.style.getPropertyPriority("scroll-behavior");
    // iOS PWA 会让 CSS smooth scrolling 和逐帧 scrollTop 互相抢位置。
    node.style.setProperty("scroll-behavior", "auto", "important");
    let frame = 0;
    let previousTime = performance.now();
    // Safari 会把不足 1px 的 scrollTop 写入取整；单独累计目标位置后再写整数，
    // 慢速（默认每帧约 0.6px）也能稳定前进。
    let desiredScrollTop = node.scrollTop;
    const tick = (time: number) => {
      const maxScrollTop = Math.max(0, node.scrollHeight - node.clientHeight);
      if (desiredScrollTop >= maxScrollTop - 1) {
        node.scrollTop = maxScrollTop;
        setAutoReading(false);
        return;
      }
      const elapsed = Math.min(64, time - previousTime);
      previousTime = time;
      desiredScrollTop = Math.min(maxScrollTop, desiredScrollTop + (speed * elapsed) / 1000);
      node.scrollTop = Math.floor(desiredScrollTop);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      if (previousScrollBehavior) {
        node.style.setProperty("scroll-behavior", previousScrollBehavior, previousScrollBehaviorPriority);
      } else {
        node.style.removeProperty("scroll-behavior");
      }
    };
  }, [autoReading, uiPrefs.autoReadingSpeed, isGenerating]);

  useEffect(() => {
    if (!uiPrefs.autoReadingEnabled && autoReading) setAutoReading(false);
  }, [autoReading, uiPrefs.autoReadingEnabled]);

  const loadMoreMessages = useCallback(() => {
    if (!hasMoreMessages) return;
    const node = scrollRef.current;
    if (node) {
      loadMoreRestoreRef.current = {
        scrollHeight: node.scrollHeight,
        scrollTop: node.scrollTop,
      };
    }
    setVisibleMessageCount((count) => Math.min(count + STORY_LOAD_MORE_COUNT, messages.length));
  }, [hasMoreMessages, messages.length]);

  useLayoutEffect(() => {
    const restore = loadMoreRestoreRef.current;
    const node = scrollRef.current;
    if (!restore || !node) return;
    node.scrollTop = restore.scrollTop + (node.scrollHeight - restore.scrollHeight);
    loadMoreRestoreRef.current = null;
  }, [visibleMessages.length]);

  useEffect(() => {
    messagesLengthRef.current = messages.length;
  }, [messages.length]);

  // 从剧情设置页返回：把滚动位置恢复到进设置之前停留的地方
  useLayoutEffect(() => {
    if (settingsOpen) {
      settingsOpenSnapshotRef.current = {
        sessionId: activeSessionIdRef.current,
        messageCount: messagesLengthRef.current,
      };
      return;
    }
    const snapshot = settingsOpenSnapshotRef.current;
    settingsOpenSnapshotRef.current = null;
    const node = scrollRef.current;
    if (!node || !snapshot) return;
    const contentChanged = snapshot.sessionId !== activeSessionIdRef.current
      || snapshot.messageCount !== messagesLengthRef.current;
    const hit = searchTarget.current;
    searchTarget.current = null;
    const row = hit && Array.from(node.querySelectorAll<HTMLElement>("[data-story-message-id]"))
      .find(item => item.dataset.storyMessageId === hit.messageId);
    if (!row && contentChanged) {
      // 设置期间切换了角色或有新消息：贴到底部看最新内容（贴底 effect 在设置
      // 打开期间已按旧依赖跑过空转，返回时不会再触发，需要在这里补一次）
      autoBottomLockRef.current = true;
      scrollStoryToBottom();
      const stickTimers = [80, 300, 800].map((delay) => window.setTimeout(() => {
        if (autoBottomLockRef.current) scrollStoryToBottom();
      }, delay));
      return () => stickTimers.forEach((id) => window.clearTimeout(id));
    }
    const target = stageScrollMemoRef.current;
    if (!row && target <= 0) return;
    const range = row && hit && !hit.cardLevel ? findStoryRange(row, hit) : null;
    autoBottomLockRef.current = false; // 恢复期间不要被贴底逻辑拽走
    // .story-stage 的 CSS scroll-behavior:smooth 会把 scrollTop 赋值变成
    // 平滑滚动动画（表现为"返回后看着页面从顶部一路滑下来"，很晕）。
    // 恢复期间用内联样式强制瞬时定位，全部校正结束后再交还给 CSS。
    node.style.scrollBehavior = "auto";
    let done = false;
    let cancelled = false;
    const timers: number[] = [];
    const restoreBehavior = () => {
      if (done) return;
      done = true;
      if (node.style.scrollBehavior === "auto") node.style.scrollBehavior = "";
    };
    const apply = () => {
      if (cancelled) return;
      const max = Math.max(0, node.scrollHeight - node.clientHeight);
      const position = row
        ? node.scrollTop + (range || row).getBoundingClientRect().top - node.getBoundingClientRect().top - node.clientHeight * 0.3
        : target;
      node.scrollTop = Math.max(0, Math.min(position, max));
    };
    apply();
    // iOS 上刚挂载的容器同帧写 scrollTop 偶发不生效；rAF 回调仍在首帧
    // 绘制前执行，补写一次确保用户看到的第一帧就是目标位置
    requestAnimationFrame(apply);
    // 状态栏/小剧场 iframe 高度异步确定，内容高度随后会变，补几次校正；
    // 校正期间保持瞬时定位，最后一次校正结束后才还原平滑滚动
    [80, 300, 800].forEach((delay, index) => timers.push(window.setTimeout(() => {
      if (cancelled) return;
      apply();
      if (index === 2) restoreBehavior();
    }, delay)));
    const cancel = () => {
      if (cancelled) return;
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
      restoreBehavior();
    };
    // 用户一动手（触摸/滚轮）就停止校正，避免和手动滚动打架
    node.addEventListener("pointerdown", cancel, { capture: true, once: true });
    node.addEventListener("wheel", cancel, { capture: true, once: true, passive: true });
    return () => {
      cancel();
      node.removeEventListener("pointerdown", cancel, { capture: true });
      node.removeEventListener("wheel", cancel, { capture: true });
    };
  }, [settingsOpen, scrollStoryToBottom]);

  const handleOptionSelect = useCallback((text: string) => {
    appendRef.current?.(text);
  }, []);

  // Close context menu when clicking outside (delay to avoid the opening tap closing it)
  useEffect(() => {
    if (!activeMessageId) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest(".story-ctx-menu")) {
        setActiveMessageId(null);
      }
    };
    const timer = setTimeout(() => {
      document.addEventListener("click", handler, true);
    }, 300);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", handler, true);
    };
  }, [activeMessageId]);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  useEffect(() => {
    if (!ready || !activeCharacterId || !currentSession || isGenerating) return;

    const activeAssistantMessages = messages.filter((message) => message.role === "assistant");
    if (activeAssistantMessages.length === 0) return;

    // 配置解析可能抛错（如绑定的 API 配置已被删除）；这里在渲染 effect 里，
    // 抛出去会让整个剧情页白屏，所以失败时跳过缓存刷新，错误留到发送时提示
    let signature: { regexSignature: string; parserVersion: number };
    try {
      signature = getStoryRenderSignature(activeCharacterId);
    } catch {
      return;
    }
    const { regexSignature, parserVersion } = signature;
    const hasStaleMessage = activeAssistantMessages.some((message) => (
      !message.renderedContent
      || message.regexSignature !== regexSignature
      || message.parserVersion !== parserVersion
    ));
    if (!hasStaleMessage) return;

    const refreshKey = `${activeCharacterId}:${currentSession.id}`;
    if (cacheRefreshKeyRef.current === refreshKey) return;
    cacheRefreshKeyRef.current = refreshKey;

    let cancelled = false;
    let timeoutId: number | null = null;
    let idleId: number | null = null;

    const runRefresh = () => {
      if (cancelled) return;
      let rebuilt: StoryMessage[];
      try {
        rebuilt = rebuildStorySessionRenderCache(activeCharacterId, currentSession.id, { sessionFoldTags: currentSession.foldTags });
      } catch {
        if (cacheRefreshKeyRef.current === refreshKey) cacheRefreshKeyRef.current = null;
        return;
      }
      if (cancelled) return;
      if (activeSessionIdRef.current === currentSession.id) {
        setMessages(rebuilt);
      }
      setStorageVersion((value) => value + 1);
      if (cacheRefreshKeyRef.current === refreshKey) {
        cacheRefreshKeyRef.current = null;
      }
    };

    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(runRefresh, { timeout: 700 });
    } else {
      timeoutId = globalThis.setTimeout(runRefresh, 80) as unknown as number;
    }

    return () => {
      cancelled = true;
      if (timeoutId != null) {
        globalThis.clearTimeout(timeoutId);
      }
      if (idleId != null && typeof window !== "undefined" && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (cacheRefreshKeyRef.current === refreshKey) {
        cacheRefreshKeyRef.current = null;
      }
    };
    // 依赖用 id/foldTags 原始值而不是 session 对象：会话缓存归一化会更换对象
    // 引用，按对象依赖会让本 effect 在无关渲染中反复重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, activeCharacterId, currentSession?.id, currentSession?.foldTags, messages, isGenerating]);

  function applySessionUpdates(updates: Partial<StorySession>) {
    if (!currentSession) return;
    const next = updateStorySession(currentSession.id, updates);
    if (!next) return;
    setCustomCssDraft(next.customCSS || "");
    setFoldTagsDraft(storyFoldTags(next.foldTags));
    setContextExcludedTagsDraft(next.contextExcludedTags ?? "think,thinking,story_theater");
    setStorageVersion((value) => value + 1);
  }

  function handleSoloSelect() {
    const id = soloStoryId(resolveUserIdentity(undefined, "story"));
    setActiveGroupId("");
    setActiveCharacterId(id);
    setFloatingPhoneOpen(false);
    activateStorySession(resolveOwnerSession("solo", id, id, []));
  }

  useLayoutEffect(() => {
    if (ready && solo && activeCharacterId !== soloId) {
      setActiveMessageId(null);
      setEditingMessageId(null);
      setEditingContent("");
      setQuickStoryOpen(false);
      setCssModalOpen(false);
      searchTarget.current = null;
      handleSoloSelect();
    }
  }, [ready, solo, soloId, activeCharacterId]);

  function handleStoryCharacterChange(characterId: string) {
    if (!characters.some((character) => character.id === characterId)) return;
    setActiveGroupId("");
    setActiveCharacterId(characterId);
    activateStorySession(resolveOwnerSession("single", characterId, characterId, [characterId]));
  }

  function handleStoryGroupSelect(groupId: string) {
    const group = loadStoryGroups().find((item) => item.id === groupId);
    if (!group) return;
    const primaryId = group.characterIds.find((id) => characters.some((character) => character.id === id));
    if (!primaryId) return;
    setActiveGroupId(group.id);
    setActiveCharacterId(primaryId);
    activateStorySession(resolveOwnerSession("group", group.id, primaryId, group.characterIds));
  }

  function handleStoryGroupCreate(characterIds: string[], name: string) {
    const validIds = Array.from(new Set(characterIds.filter((id) => characters.some((character) => character.id === id))));
    if (validIds.length < 2) return;
    const group = createStoryGroup(validIds, name);
    const primaryId = validIds[0];
    const baseSession = loadStorySessionsForOwner("single", primaryId).find((session) => (session.branchId || "main") === "main");
    const session = createOrGetStorySession(primaryId, {
      ownerType: "group",
      ownerId: group.id,
      participantIds: validIds,
      branchId: "main",
      baseSession,
    });
    setActiveGroupId(group.id);
    setActiveCharacterId(primaryId);
    activateStorySession(session);
  }

  function handleStoryGroupDelete(groupId: string) {
    const deletingActive = activeGroupId === groupId;
    deleteStoryGroup(groupId);
    if (deletingActive && activeCharacterId) {
      setActiveGroupId("");
      activateStorySession(resolveOwnerSession("single", activeCharacterId, activeCharacterId, [activeCharacterId]));
    } else {
      setStorageVersion((value) => value + 1);
    }
  }

  function handleStorySessionSelect(sessionId: string) {
    const session = ownerSessions.find((item) => item.id === sessionId);
    if (!session) return;
    activateStorySession(session);
  }

  function handleStoryBranchCreate(input: { name: string; inheritRecentMemory: boolean; independentStory: boolean }) {
    if (!activeOwnerId || !activeCharacterId) return;
    const mainSession = loadStorySessionsForOwner(activeOwnerType, activeOwnerId).find((session) => (session.branchId || "main") === "main") || currentSession || undefined;
    const session = createOrGetStorySession(activeCharacterId, {
      ownerType: activeOwnerType,
      ownerId: activeOwnerId,
      participantIds: solo ? [] : activeGroup?.characterIds || [activeCharacterId],
      branchId: `branch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      branchName: input.name,
      inheritRecentMemory: input.inheritRecentMemory,
      independentStory: input.independentStory,
      baseSession: mainSession,
    });
    activateStorySession(session);
  }

  function handleStoryBranchDelete(sessionIds: string[]) {
    const deletingActive = sessionIds.includes(activeSessionId);
    deleteStorySessions(sessionIds);
    if (deletingActive) {
      const main = loadStorySessionsForOwner(activeOwnerType, activeOwnerId).find((session) => (session.branchId || "main") === "main");
      if (main) activateStorySession(main);
    } else {
      setStorageVersion((value) => value + 1);
    }
  }

  function handleStorySessionUpdate(sessionId: string, updates: Partial<StorySession>) {
    const next = updateStorySession(sessionId, updates);
    if (!next) return;
    if (next.id === activeSessionId) {
      setCustomCssDraft(next.customCSS || "");
      setFoldTagsDraft(storyFoldTags(next.foldTags));
      setContextExcludedTagsDraft(next.contextExcludedTags ?? "think,thinking,story_theater");
    }
    setStorageVersion((value) => value + 1);
  }

  function storyChapterTitle(session: StorySession, branchIndex: number): string {
    if ((session.branchId || "main") === "main") return "主线";
    return `分线${branchIndex}「${session.branchName || `分线剧情 ${branchIndex}`}」`;
  }

  function buildStoryTxt(session: StorySession, chapterTitle: string, includeBookTitle = true): string {
    const rows = loadStoryMessages(session.id)
      .filter(message => !isStoryGenerationError(message))
      .map((message) => {
        const content = message.role === "assistant"
          ? storyExportText(message.rawContent || message.renderedContent || "", boundPreset?.story_summary_tag, boundPreset?.thinking_tag, session.foldTags)
          : storyBody(message.rawContent || message.renderedContent || "");
        if (!content) return "";
        const speaker = message.role === "assistant" ? assistantName : message.role === "user" ? (userIdentity?.name || "我") : "旁白";
        return `${speaker}\n${content}`;
      })
      .filter(Boolean);
    return [includeBookTitle ? `《${storyDisplayName}》` : "", chapterTitle, "", ...rows].filter((item, index) => index !== 0 || Boolean(item)).join("\n\n");
  }

  function safeStoryFilename(value: string): string {
    return value.replace(/[\\/:*?"<>|]/g, "-").slice(0, 60) || "剧情";
  }

  function handleExportStorySession(sessionId: string) {
    const session = ownerSessions.find((item) => item.id === sessionId);
    if (!session) return;
    const branchIndex = Math.max(1, ownerSessions.filter((item) => (item.branchId || "main") !== "main").findIndex((item) => item.id === session.id) + 1);
    const chapterTitle = storyChapterTitle(session, branchIndex);
    const blob = new Blob([buildStoryTxt(session, chapterTitle)], { type: "text/plain;charset=utf-8" });
    void downloadFile(blob, `${safeStoryFilename(storyDisplayName)}-${safeStoryFilename(chapterTitle)}.txt`)
      .catch((error) => alert(error instanceof Error ? error.message : "导出失败"));
  }

  function handleExportAllStories() {
    const sessions = loadStorySessionsForOwner(activeOwnerType, activeOwnerId);
    let branchIndex = 0;
    const chapters = sessions.map((session) => {
      if ((session.branchId || "main") !== "main") branchIndex += 1;
      return { session, title: storyChapterTitle(session, Math.max(1, branchIndex)) };
    });
    const directory = ["目录", ...chapters.map((chapter) => chapter.title)].join("\n");
    const sections = chapters.map((chapter) => buildStoryTxt(chapter.session, chapter.title, false));
    const text = [`《${storyDisplayName}》`, directory, ...sections].join("\n\n\n====================\n\n\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    void downloadFile(blob, `${safeStoryFilename(storyDisplayName)}-全部剧情.txt`)
      .catch((error) => alert(error instanceof Error ? error.message : "导出失败"));
  }

  function handleQuickStoryCreate() {
    if (!activeOwnerId || !activeCharacterId) return;
    const now = new Date();
    const branchName = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const baseSession = ownerMainSession || currentSession || undefined;
    if (currentSession) updateStorySession(currentSession.id, { endedAt: now.toISOString() });
    const session = createOrGetStorySession(activeCharacterId, {
      ownerType: activeOwnerType,
      ownerId: activeOwnerId,
      participantIds: solo ? [] : activeGroup?.characterIds || [activeCharacterId],
      branchId: `quick_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      branchName,
      inheritRecentMemory: !quickStoryIndependent,
      independentStory: quickStoryIndependent,
      baseSession,
    });
    const prompt = solo
      ? "请以我为唯一主角，开始一篇全新的独自番外，从我自己的生活和经历写起。"
      : quickStoryIndependent
      ? `这是一个独立的新剧情，不继承主线上下文。请由${storyDisplayName}自然开启一个全新的见面场景。`
      : `当前剧情已经结束，请结合最近上下文，由${storyDisplayName}自然开启一段新的见面剧情。`;
    const next = updateStorySession(session.id, { autoStartPrompt: prompt, autoStartRequestedAt: now.toISOString() }) || session;
    setQuickStoryOpen(false);
    activateStorySession(next);
  }

  const showVoiceNotice = useCallback((message: string) => {
    setVoiceNotice(message);
    if (voiceNoticeTimerRef.current) clearTimeout(voiceNoticeTimerRef.current);
    voiceNoticeTimerRef.current = setTimeout(() => setVoiceNotice(null), 2600);
  }, []);

  const handleStoryVoicePlay = useCallback(async (segment: StoryVoiceSegment) => {
    if (!activeCharacterId || !segment.text.trim()) return;

    if (!uiPrefs.voiceEnabled) {
      showVoiceNotice("请先在剧情语音中开启语音");
      return;
    }

    if (playingVoiceSegmentId === segment.id) {
      voiceRequestIdRef.current += 1;
      voicePlaybackRef.current?.abort();
      voicePlaybackRef.current = null;
      setPlayingVoiceSegmentId(null);
      return;
    }

    const voiceConfig = resolveVoiceConfig(activeCharacterId, "story");
    if (!voiceConfig || !voiceConfig.enableTTS) {
      showVoiceNotice("请先在配置绑定中为剧情绑定可用的语音方案");
      return;
    }

    unlockAudioPlayback();
    voiceRequestIdRef.current += 1;
    const requestId = voiceRequestIdRef.current;
    voicePlaybackRef.current?.abort();
    voicePlaybackRef.current = null;
    setPlayingVoiceSegmentId(segment.id);

    try {
      const cacheKey = `${voiceConfig.id}:${voiceConfig.speechSpeed ?? 1}:${segment.text}`;
      let blob = storyVoiceCache.get(cacheKey) || null;
      if (!blob) {
        blob = await synthesizeSpeech(segment.text, voiceConfig);
        if (blob) cacheStoryVoice(cacheKey, blob);
      }
      if (requestId !== voiceRequestIdRef.current) return;
      if (!blob) throw new Error("语音服务没有返回音频");

      const playback = playAudioBlobViaMediaElement(blob);
      voicePlaybackRef.current = playback;
      await playback.promise;
    } catch (error) {
      if (requestId === voiceRequestIdRef.current) {
        showVoiceNotice(error instanceof Error ? error.message : "语音播放失败，请检查语音配置");
      }
    } finally {
      if (requestId === voiceRequestIdRef.current) {
        voicePlaybackRef.current = null;
        setPlayingVoiceSegmentId(null);
      }
    }
  }, [activeCharacterId, playingVoiceSegmentId, showVoiceNotice, uiPrefs.voiceEnabled]);

  async function handleSend(userTextInput: string) {
    const userText = userTextInput.trim();
    if (!activeSessionId || !userText || activeStoryGenerationRuns.has(activeSessionId) || storyVersionWriteRef.current) return;
    const sessionId = activeSessionId;
    const characterId = activeCharacterId;

    const userMessage = pushStoryMessage({ sessionId, role: "user", rawContent: userText, renderedContent: userText });
    setMessages(prev => [...prev, userMessage]);
    setStorageVersion(v => v + 1);
    markGenerating(sessionId, true);
    const generationRun = createStoryGenerationRun(sessionId);
    const generationRunId = generationRun.runId;
    const isCurrentGeneration = () => mountedRef.current && isStoryGenerationRunActive(sessionId, generationRunId);

    try {
      const cleared = await clearStoryAttemptErrors(sessionId, { beforeInputId: userMessage.id });
      if (cleared) {
        if (activeSessionIdRef.current === sessionId) setMessages(loadStoryMessages(sessionId));
        setStorageVersion(v => v + 1);
      }
      if (!isCurrentGeneration()) return;
      const historyForGeneration = loadStoryMessages(sessionId);
      const result = await generateStoryCompletion(characterId, historyForGeneration.filter(message => !isStoryGenerationError(message)), {
        sessionFoldTags: currentSession?.foldTags,
        sessionContextExcludedTags: currentSession?.contextExcludedTags,
        settings: currentSession?.settings,
        floatingChatContext,
        participantIds: currentSession?.participantIds || [characterId],
        storyMemory: {
          independent: currentSession?.independentStory,
          inheritRecentMemory: currentSession?.inheritRecentMemory ?? true,
          startedAt: currentSession?.createdAt,
        },
        signal: generationRun.controller.signal,
        onStreamPreview: (text) => {
          if (isCurrentGeneration()) storyStreamPreviews.set(sessionId, text);
        },
      });
      if (!isCurrentGeneration()) return;
      const saved = await saveGeneratedStoryMessage({
        sessionId,
        role: "assistant",
        rawContent: result.rawText,
        renderedContent: result.renderedText,
        storySummary: result.storySummary,
        regexSignature: result.regexSignature,
        parserVersion: result.parserVersion,
        tailRenderSnapshot: result.tailRenderSnapshot,
      }, isCurrentGeneration, captureStoryHistoryRevision(historyForGeneration));
      if (!saved || !isCurrentGeneration()) return;
      if (activeSessionIdRef.current === sessionId) {
        setMessages(loadStoryMessages(sessionId)); // 按会话从存储重读，杜绝跨会话串消息
      }
      setStorageVersion((value) => value + 1);

    } catch (error) {
      if (!isCurrentGeneration() || isAbortLikeError(error)) return;
      const errText = error instanceof Error ? error.message : "剧情生成失败，请稍后再试。";
      pushStoryMessage({
        sessionId,
        role: "system",
        kind: "generation-error",
        rawContent: errText,
        renderedContent: errText,
      });
      if (activeSessionIdRef.current === sessionId) {
        setMessages(loadStoryMessages(sessionId));
      }
      setStorageVersion((value) => value + 1);
    } finally {
      if (finishStoryGenerationRun(sessionId, generationRunId)) {
        markGenerating(sessionId, false);
      }
    }
  }

  // 私聊邀请/快捷新分线进入后，由角色直接开场；提示只参与本次生成，不渲染成用户气泡。
  useEffect(() => {
    const session = currentSession;
    const prompt = session?.autoStartPrompt?.trim();
    if (!ready || !session || !prompt || !activeCharacterId || isGenerating) return;
    if (autoStartedSessionIdsRef.current.has(session.id)) return;
    autoStartedSessionIdsRef.current.add(session.id);
    updateStorySession(session.id, { autoStartPrompt: undefined, autoStartRequestedAt: undefined });

    const sessionId = session.id;
    const characterId = activeCharacterId;
    const virtualMessage: StoryMessage = {
      id: `story_auto_${Date.now()}`,
      sessionId,
      role: "user",
      rawContent: prompt,
      renderedContent: prompt,
      createdAt: session.autoStartRequestedAt || new Date().toISOString(),
    };
    markGenerating(sessionId, true);
    const generationRun = createStoryGenerationRun(sessionId);
    const generationRunId = generationRun.runId;
    const isCurrentGeneration = () => mountedRef.current && isStoryGenerationRunActive(sessionId, generationRunId);

    void generateStoryCompletion(characterId, [...loadStoryMessages(sessionId).filter(message => !isStoryGenerationError(message)), virtualMessage], {
      sessionFoldTags: session.foldTags,
      sessionContextExcludedTags: session.contextExcludedTags,
      settings: session.settings,
      floatingChatContext,
      participantIds: session.participantIds || [characterId],
      storyMemory: {
        independent: session.independentStory,
        inheritRecentMemory: session.inheritRecentMemory ?? true,
        startedAt: session.createdAt,
      },
      signal: generationRun.controller.signal,
      onStreamPreview: (text) => {
        if (isCurrentGeneration()) storyStreamPreviews.set(sessionId, text);
      },
    }).then(async (result) => {
      if (!isCurrentGeneration()) return;
      const saved = await saveGeneratedStoryMessage({
        sessionId,
        role: "assistant",
        rawContent: result.rawText,
        renderedContent: result.renderedText,
        storySummary: result.storySummary,
        regexSignature: result.regexSignature,
        parserVersion: result.parserVersion,
        tailRenderSnapshot: result.tailRenderSnapshot,
      }, isCurrentGeneration);
      if (!saved || !isCurrentGeneration()) return;
      if (activeSessionIdRef.current === sessionId) setMessages(loadStoryMessages(sessionId));
      setStorageVersion((value) => value + 1);

    }).catch((error) => {
      if (!isCurrentGeneration() || isAbortLikeError(error)) return;
      const text = error instanceof Error ? error.message : "剧情自动开场失败，请发送消息重试。";
      pushStoryMessage({ sessionId, role: "system", kind: "generation-error", rawContent: text, renderedContent: text });
      if (activeSessionIdRef.current === sessionId) setMessages(loadStoryMessages(sessionId));
      setStorageVersion((value) => value + 1);
    }).finally(() => {
      if (finishStoryGenerationRun(sessionId, generationRunId)) markGenerating(sessionId, false);
    });
  }, [activeCharacterId, activeSessionId, currentSession?.autoStartPrompt, ready]);

  async function handleFloatingChatSend(sticker?: { label: string; stickerUrl?: string }) {
    const text = sticker ? `[表情包：${sticker.label}]` : floatingChatDraft.trim();
    if (!text || !activeCharacterId || solo || floatingChatGenerating) return;
    const storySessionId = currentSession?.independentStory ? null : activeSessionId;
    const characterId = activeCharacterId;
    const characterName = currentCharacter?.name || "角色";
    const userName = phoneUser?.name || "用户";
    if (!sticker) setFloatingChatDraft("");
    setShowStickers(false);
    setFloatingChatGenerating(true);
    try {
      await hydrateChatStorage();
      const chatSession = activeGroup ? floatingChatSession : createOrGetSession(characterId);
      if (!chatSession) throw new Error("若没有群聊建议先建一个群聊");
      pushChatMessage({ sessionId: chatSession.id, role: "user", content: sticker ? "" : text, mediaType: sticker ? "sticker" : undefined, mediaData: sticker, origin: "story_floating_phone" });
      setFloatingChatVersion((value) => value + 1);

      const history = loadChatMessages(chatSession.id);
      const replyLines: string[] = [];
      if (activeGroup) {
        const results = await generateGroupChatCompletion(chatSession, history, undefined, { appTags: ["group_chat", "text"] });
        if (!results.length) throw new Error("群聊没有返回可显示的聊天内容");
        results.forEach((result) => {
          const parsed = parseAIResponse(result.responseText, []);
          const parts = parsed.parts.length ? parsed.parts : [{ content: result.responseText }];
          parts.forEach((part, index) => {
            pushChatMessage({
              sessionId: chatSession.id, role: "assistant", content: part.content,
              mediaType: part.mediaType, mediaData: part.mediaData,
              senderCharacterId: result.characterId, senderName: result.characterName,
              origin: "story_floating_phone",
              statusPanel: index === 0 ? (parsed.statusPanel || undefined) : undefined,
              innerMonologue: index === 0 ? (parsed.innerMonologue || undefined) : undefined,
              stateValues: index === 0 && parsed.stateValues.length ? parsed.stateValues : undefined,
              freshStateValues: index === 0 && parsed.freshStateValues.length ? parsed.freshStateValues : undefined,
            });
            const visible = part.content.trim() || part.mediaData?.label || (part.mediaType ? `[${part.mediaType}]` : "");
            if (visible) replyLines.push(`${result.characterName}：${visible}`);
          });
        });
      } else {
        const completion = await generateChatCompletion(chatSession, history, { appTags: ["chat", "text"], appId: "chat" });
        const rawReply = flattenCompletionResult(completion).trim();
        if (!rawReply) throw new Error("角色没有返回可显示的聊天内容");
        const previousState = [...history].reverse().find((item) => item.stateValues?.length)?.stateValues || [];
        const parsed = parseAIResponse(rawReply, previousState);
        const parts = parsed.parts.length ? parsed.parts : [{ content: rawReply }];
        parts.forEach((part, index) => {
          pushChatMessage({
            sessionId: chatSession.id, role: "assistant", content: part.content,
            mediaType: part.mediaType, mediaData: part.mediaData,
            senderCharacterId: characterId, senderName: characterName, origin: "story_floating_phone",
            statusPanel: index === 0 ? (parsed.statusPanel || undefined) : undefined,
            innerMonologue: index === 0 ? (parsed.innerMonologue || undefined) : undefined,
            stateValues: index === 0 && parsed.stateValues.length ? parsed.stateValues : undefined,
            freshStateValues: index === 0 && parsed.freshStateValues.length ? parsed.freshStateValues : undefined,
          });
          const visible = part.content.trim() || part.mediaData?.label || (part.mediaType ? `[${part.mediaType}]` : "");
          if (visible) replyLines.push(`${characterName}：${visible}`);
        });
      }

      const stamp = new Date().toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
      const transcript = [
        `【线上聊天 · ${stamp}】`,
        `${userName}：${text}`,
        ...replyLines,
      ].join("\n");
      if (storySessionId) {
        // A transcript write failure must not mark the already saved native chat as failed.
        try {
          await appendStoryFloatingChatTranscript(storySessionId, transcript);
          if (activeSessionIdRef.current === storySessionId) setMessages(loadStoryMessages(storySessionId));
        } catch {
          showVoiceNotice("线上聊天已保存，但未能同步到剧情。");
        }
      }
      // 这轮聊天就在悬浮小手机里完成，用户已经看过，不在剧情 APP 外保留未读红点。
      markChatSessionRead(chatSession.id);
      setFloatingChatVersion((value) => value + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "悬浮聊天发送失败";
      const chatSession = activeGroup ? floatingChatSession : loadChatSessions().find((item) => item.contactId === characterId && !item.isGroup);
      if (chatSession) pushChatMessage({ sessionId: chatSession.id, role: "system", content: `⚠️ ${message}` });
      setFloatingChatVersion((value) => value + 1);
      showVoiceNotice(message);
    } finally {
      setFloatingChatGenerating(false);
    }
  }

  function handleStopGeneration() {
    if (!activeSessionId) return;
    const cancelled = cancelStoryGenerationRun(activeSessionId);
    if (!cancelled && !isGenerating) return;
    markGenerating(activeSessionId, false);
  }

  // ── Long-press & context menu handlers ──
  function handleMsgPointerDown(e: React.PointerEvent, msgId: string) {
    if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    const target = e.target as HTMLElement;
    if (target.closest("button,a,input,textarea,select,summary,iframe,[data-action],[data-story-interactive]")) return;
    // Don't preventDefault — it blocks clicks on <details>, <summary>, <input> etc. inside messages
    startPosRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId, messageId: msgId };
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      const point = startPosRef.current ?? { x: e.clientX, y: e.clientY };
      setContextMenuPoint({ x: point.x, y: point.y });
      setActiveMessageId(msgId);
      longPressTimerRef.current = null;
    }, 500);
  }
  function handleMsgPointerMove(e: React.PointerEvent) {
    if (startPosRef.current?.pointerId !== e.pointerId) return;
    if (Math.abs(e.clientX - startPosRef.current.x) > 10 || Math.abs(e.clientY - startPosRef.current.y) > 10) {
      if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; }
    }
  }
  function handleMsgPointerUp(e: React.PointerEvent, messageId: string, onSwipe?: (step: number) => void) {
    const start = startPosRef.current;
    if (start?.pointerId !== e.pointerId) return;
    startPosRef.current = null;
    if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; }
    if (longPressTriggeredRef.current) {
      e.stopPropagation();
      e.preventDefault();
      longPressTriggeredRef.current = false;
      return;
    }
    if (!onSwipe || start.messageId !== messageId || e.pointerType !== "touch" ||
      start.x < 16 || start.x > window.innerWidth - 16 || window.getSelection()?.isCollapsed === false) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) >= 32 && Math.abs(dx) >= 1.4 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
  }
  function handleMsgPointerCancel() {
    startPosRef.current = null; longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; }
  }

  async function savePicture(image?: StoryMessage["illustration"]) {
    if (!picture) return;
    try {
      await setStoryIllustration(picture.turnId, picture.retry, image);
      if (activeSessionIdRef.current === picture.sessionId) setMessages(loadStoryMessages(picture.sessionId));
    } catch (error) {
      showVoiceNotice(error instanceof Error ? error.message : "配图保存失败");
    }
  }

  function handleStoryDelete(msgId: string) {
    deleteStoryMessage(msgId);
    setMessages(prev => prev.filter(m => m.id !== msgId));
    setActiveMessageId(null);
    setStorageVersion(v => v + 1);
  }
  function handleStoryDeleteFrom(msgId: string) {
    deleteStoryMessagesFrom(activeSessionId, msgId);
    setMessages(prev => { const idx = prev.findIndex(m => m.id === msgId); return idx >= 0 ? prev.slice(0, idx) : prev; });
    setActiveMessageId(null);
    setStorageVersion(v => v + 1);
  }
  function handleStoryEditStart(msg: StoryMessage) {
    setEditingMessageId(msg.id);
    setEditingContent(msg.rawContent); // 仅作为非受控 textarea 的初始值
    editingDraftRef.current = msg.rawContent;
    setActiveMessageId(null);
  }
  function handleStoryEditSave() {
    const draft = editingDraftRef.current;
    if (!editingMessageId || !draft.trim()) { setEditingMessageId(null); setEditingContent(""); return; }
    let newRawContent = draft.trim();
    // Apply runOnEdit regex rules (placement=2, isEdit=true) to the edited content.
    try {
      const { regexes } = getStoryRenderSignature(activeCharacterId);
      if (regexes.length > 0) {
        const macroEngine = new MacroEngine(currentCharacter?.name ?? "", userIdentity?.name ?? "用户");
        newRawContent = applyEditOutputRegex(newRawContent, regexes, { macroEngine, activeTags: ["story"] });
      }
    } catch {
      // If regex resolution fails, proceed with unmodified content
    }
    editStoryMessage(editingMessageId, newRawContent);
    setMessages(prev => prev.map(m => m.id === editingMessageId
      ? { ...m, rawContent: newRawContent, renderedContent: undefined, regexSignature: undefined, parserVersion: undefined }
      : m
    ));
    setEditingMessageId(null);
    setEditingContent("");
    setStorageVersion(v => v + 1);
  }
  function handleStoryCopy(text: string) {
    const fallbackCopy = () => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:-9999px;opacity:0";
      document.body.appendChild(ta); ta.focus(); ta.select();
      try { document.execCommand("copy"); } catch {}
      document.body.removeChild(ta);
    };
    if (navigator.clipboard?.writeText) { navigator.clipboard.writeText(text).catch(fallbackCopy); }
    else { fallbackCopy(); }
    setActiveMessageId(null);
  }
  function captureVersionPickerReading(messageId: string) {
    const node = scrollRef.current;
    versionPickerReading.current = node
      ? { sessionId: activeSessionId, messageId, saved: captureStoryReading(node, true) }
      : null;
  }

  async function handleStoryVersionChange(message: StoryMessage, retry: number, historical: boolean, fromPicker = false) {
    if (activeStoryGenerationRuns.has(activeSessionId) || storyVersionWriteRef.current || editingMessageId) return;
    const sessionId = activeSessionId;
    const picker = fromPicker ? versionPickerReading.current : null;
    versionPickerReading.current = null;
    const node = scrollRef.current;
    const saved = picker?.sessionId === sessionId && picker.messageId === message.id && picker.saved
      ? picker.saved : node && captureStoryReading(node, true);
    if (saved) autoBottomLockRef.current = false;
    if (historical) {
      if (saved) pendingVersionReading.current = { sessionId, saved };
      setStoryVersionPreviews(previous => ({ ...previous, [message.id]: retry }));
      return;
    }
    storyVersionWriteRef.current = true;
    setStoryVersionBusy(true);
    try {
      await selectStoryReplyVersion(sessionId, message.id, retry, captureStoryHistoryRevision(loadStoryMessages(sessionId)));
      if (activeSessionIdRef.current === sessionId) {
        if (saved) pendingVersionReading.current = { sessionId, saved };
        setMessages(loadStoryMessages(sessionId));
      }
      setStorageVersion(v => v + 1);
    } catch (error) {
      showVoiceNotice(error instanceof Error ? error.message : "切换版本失败，原文未修改。");
    } finally {
      storyVersionWriteRef.current = false;
      setStoryVersionBusy(false);
    }
  }

  async function handleStoryVersionFork(messageId: string, retry: number) {
    const sessionId = activeSessionId;
    if (activeStoryGenerationRuns.has(sessionId) || storyVersionWriteRef.current || editingMessageId) return;
    if (!window.confirm("从这个版本新建分线？原剧情及后续内容都会保留。")) return;
    storyVersionWriteRef.current = true;
    setStoryVersionBusy(true);
    try {
      const created = await forkStoryReplyVersion(sessionId, messageId, retry, captureStoryHistoryRevision(loadStoryMessages(sessionId)));
      if (activeSessionIdRef.current === sessionId) activateStorySession(created);
      else setStorageVersion(v => v + 1);
    } catch (error) {
      showVoiceNotice(error instanceof Error ? error.message : "新建分线失败，原剧情未修改。");
    } finally {
      storyVersionWriteRef.current = false;
      setStoryVersionBusy(false);
    }
  }

  async function handleStoryRetry(msgId: string) {
    const sessionId = activeSessionId;
    if (!sessionId || activeStoryGenerationRuns.has(sessionId) || storyVersionWriteRef.current || editingMessageId) return;
    const history = loadStoryMessages(sessionId);
    const msgIndex = history.findIndex(m => m.id === msgId);
    const retryMessage = history[msgIndex];
    if (!retryMessage || retryMessage.role === "system") return;
    const characterId = activeCharacterId;
    const firstLaterTurn = history.slice(msgIndex + 1).find(m => m.role !== "system");
    const target = retryMessage.role === "assistant" ? retryMessage : (
      firstLaterTurn?.role === "assistant" ? firstLaterTurn : undefined
    );
    setActiveMessageId(null);
    if (!target && firstLaterTurn) {
      showVoiceNotice("这条输入后已有其他剧情。请重试对应的回复，原记录不会被删除。");
      return;
    }
    if (target) autoBottomLockRef.current = false;
    markGenerating(sessionId, true, target?.id);
    const generationRun = createStoryGenerationRun(sessionId);
    const generationRunId = generationRun.runId;
    const isCurrentGeneration = () => mountedRef.current && isStoryGenerationRunActive(sessionId, generationRunId);
    try {
      const cleared = await clearStoryAttemptErrors(sessionId, { retryId: msgId });
      if (cleared) {
        if (activeSessionIdRef.current === sessionId) setMessages(loadStoryMessages(sessionId));
        setStorageVersion(v => v + 1);
      }
      if (!isCurrentGeneration()) return;
      const currentHistory = loadStoryMessages(sessionId);
      const retryIndex = currentHistory.findIndex(message => message.id === msgId);
      const expectedHistory = captureStoryHistoryRevision(history.filter(message => !cleared?.has(message.id)));
      if (retryIndex < 0 || !storyHistoryMatches(sessionId, currentHistory, expectedHistory, true)) {
        throw new Error("剧情记录已变化，未覆盖原文，请重新操作。");
      }
      const contextMessages = currentHistory.slice(0, retryMessage.role === "user" ? retryIndex + 1 : retryIndex)
        .filter(message => message.role !== "system");
      const historical = Boolean(target && currentHistory.filter(m => m.role === "assistant").at(-1)?.id !== target.id);
      const historicalContext = historical || Boolean(target && currentHistory.slice(currentHistory.findIndex(m => m.id === target.id) + 1)
        .some(m => m.role !== "system" && !isStoryGenerationError(m)));
      const result = await generateStoryCompletion(characterId, contextMessages, {
        sessionFoldTags: currentSession?.foldTags,
        sessionContextExcludedTags: currentSession?.contextExcludedTags,
        settings: currentSession?.settings,
        floatingChatContext,
        participantIds: currentSession?.participantIds || [characterId],
        storyMemory: {
          independent: currentSession?.independentStory,
          inheritRecentMemory: currentSession?.inheritRecentMemory ?? true,
          startedAt: currentSession?.createdAt,
          beforeTimestamp: historicalContext ? contextMessages.at(-1)?.createdAt || retryMessage.createdAt : undefined,
          historicalPhoneSessionId: historicalContext ? floatingChatSession?.id : undefined,
        },
        signal: generationRun.controller.signal,
        onStreamPreview: (text) => {
          if (isCurrentGeneration()) storyStreamPreviews.set(sessionId, text);
        },
      });
      if (!isCurrentGeneration()) return;
      const output = {
        rawContent: result.rawText, renderedContent: result.renderedText,
        storySummary: result.storySummary, regexSignature: result.regexSignature, parserVersion: result.parserVersion,
        tailRenderSnapshot: result.tailRenderSnapshot,
      };
      if (target) {
        const retry = await saveStoryReplyRetry(sessionId, target.id, output, expectedHistory, isCurrentGeneration);
        if (historical && activeSessionIdRef.current === sessionId) {
          setStoryVersionPreviews(previous => ({ ...previous, [target.id]: retry }));
        }
      } else {
        const saved = await saveGeneratedStoryMessage({ sessionId, role: "assistant", ...output }, isCurrentGeneration, expectedHistory);
        if (!saved) return;
      }
      if (activeSessionIdRef.current === sessionId) setMessages(loadStoryMessages(sessionId));
      setStorageVersion(v => v + 1);
    } catch (error) {
      if (!isCurrentGeneration() || isAbortLikeError(error)) return;
      const errText = error instanceof Error ? error.message : "重试失败，请稍后再试。";
      if (activeSessionIdRef.current === sessionId) showVoiceNotice(errText);
    } finally {
      if (finishStoryGenerationRun(sessionId, generationRunId)) markGenerating(sessionId, false);
    }
  }

  // 快捷输入面板：选项与光标位置来自公用仓库中当前角色选中的方案；选项全空时回落默认符号
  const activeQuickInputScheme = resolveActiveQuickInputScheme(uiPrefs, schemeRepo);
  const quickInputOptionsRaw = activeQuickInputScheme.options.filter((item) => item.trim());
  const quickInputOptions = quickInputOptionsRaw.length > 0 ? quickInputOptionsRaw : STORY_DEFAULT_QUICK_INPUT_OPTIONS;
  const quickInputCursor = activeQuickInputScheme.cursor ?? "middle";

  if (!ready || !currentCharacter || !currentSession) {
    return <div className="story-app-shell" data-story-theme="paper">
      <div className="story-shell-inner">
        <div className="story-header">
          <div className="story-header-safe-area" />
          <div className="story-header-content">
            <button className="story-top-btn" onClick={onClose} aria-label="关闭剧情模式"><SolidBackIcon size={16} /></button>
          </div>
        </div>
        <div className="story-empty" role="status">
          {loadFailed || ready ? <>
            <span>暂时无法读取剧情</span>
            <button className="story-empty-action" onClick={() => {
              setReady(false);
              setLoadFailed(false);
              setLoadAttempt(n => n + 1);
            }}>重新读取</button>
          </> : "正在读取剧情…"}
        </div>
      </div>
    </div>;
  }

  if (solo && activeCharacterId !== soloId) return null;

  const sessionScope = `.story-session-${currentSession.id}`;

  if (settingsOpen) {
    return (
      <div className={`story-app-shell story-session-${currentSession.id}`} data-story-theme={uiPrefs.theme || "paper"} data-story-serif={useSerifFont}>
        <StorySettingsPage
          key={solo ? activeOwnerId : "characters"}
          solo={solo}
          soloAvatar={soloIdentity?.avatarUrl || undefined}
          soloName={soloIdentity?.name || "我"}
          onSoloSelect={handleSoloSelect}
          characters={characters}
          activeCharacterId={activeCharacterId}
          activeGroupId={activeGroupId}
          groups={storyGroups}
          ownerSessions={ownerSessions}
          activeSessionId={activeSessionId}
          userName={userIdentity?.name || "用户"}
          uiPrefs={uiPrefs}
          settings={storySettings}
          schemeRepo={schemeRepo}
          boundPreset={boundPreset}
          foldTags={foldTagsDraft}
          contextExcludedTags={contextExcludedTagsDraft}
          directCatalog={settingsOpen === "catalog"}
          onClose={() => setSettingsOpen(false)}
          onCharacterChange={handleStoryCharacterChange}
          onGroupSelect={handleStoryGroupSelect}
          onGroupCreate={handleStoryGroupCreate}
          onGroupRename={(groupId, name) => {
            updateStoryGroup(groupId, { name });
            setStorageVersion((value) => value + 1);
          }}
          onGroupDelete={handleStoryGroupDelete}
          onSessionSelect={handleStorySessionSelect}
          onSearchResult={(hit) => {
            const session = ownerSessions.find(item => item.id === hit.sessionId);
            if (!session) return;
            const history = loadStoryMessages(session.id);
            const index = history.findIndex(item => item.id === hit.messageId);
            if (index < 0) return;
            searchTarget.current = hit;
            setAutoReading(false);
            if (session.id !== activeSessionId) activateStorySession(session);
            else setStoryVersionPreviews(prev => {
              const next = { ...prev };
              delete next[hit.messageId];
              return next;
            });
            setVisibleMessageCount(count => Math.max(count, history.length - index));
            setSettingsOpen(false);
          }}
          onBranchCreate={handleStoryBranchCreate}
          onBranchDelete={handleStoryBranchDelete}
          onSessionUpdate={handleStorySessionUpdate}
          onExportSession={handleExportStorySession}
          onExportAll={handleExportAllStories}
          onUiPrefsChange={(next) => applySessionUpdates({ uiPrefs: next })}
          onSettingsChange={(next) => {
            const { activeStatusSchemeId: _status, activeTheaterSchemeId: _theater, ...other } = next;
            applySessionUpdates({ settings: other });
          }}
          onSchemeRepoChange={(repo) => {
            // All tail changes use commitStoryTailSchemes; an older UI render
            // updating prose/quick input must not replace its freshly saved lists.
            const current = loadStorySchemeRepository();
            saveStorySchemeRepository({ ...repo, statusSchemes: current.statusSchemes, theaterSchemes: current.theaterSchemes });
          }}
          onTailSchemesChange={(kind, schemes, activeId, expectedSchemes) => commitStoryTailSchemes({
            sessionId: activeSessionId, kind, schemes, activeId, expectedSchemes,
          })}
          onTagsChange={(foldTags, contextExcludedTags) => {
            setFoldTagsDraft(foldTags);
            setContextExcludedTagsDraft(contextExcludedTags);
            applySessionUpdates({ foldTags: foldTags.trim() || undefined, contextExcludedTags: contextExcludedTags.trim() || undefined });
          }}
          onOpenCss={() => {
            setSettingsOpen(false);
            setCssModalOpen(true);
          }}
          onRebuildCache={() => {
            try {
              const rebuilt = rebuildStorySessionRenderCache(activeCharacterId, currentSession.id, { sessionFoldTags: currentSession.foldTags });
              setMessages(rebuilt);
              setStorageVersion((value) => value + 1);
              alert(`缓存重建完成，${rebuilt.length} 条消息已更新`);
            } catch (error) {
              alert(error instanceof Error ? error.message : "缓存重建失败，请检查 API 绑定配置");
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={storyRootRef}
      className={`story-app-shell story-session-${currentSession.id}`}
      data-story-theme={uiPrefs.theme || "paper"} data-story-serif={useSerifFont}
    >
      {/* Styles moved to styles/story.css */}
      {uiPrefs.wallpaper ? <div className="story-wallpaper-layer" style={{ backgroundImage: `url(${uiPrefs.wallpaper})` }} /> : null}
      {currentSession.customCSS ? (
        <SessionCustomCSS css={currentSession.customCSS} scope={sessionScope} />
      ) : null}

      <div className="story-shell-inner" ref={shellInnerRef}>

        {/* ====== 固定顶部标题栏 ====== */}
        <div className="story-header">
          <div className="story-header-safe-area" />
          <div className="story-header-content">
            <div className="story-header-left">
              <button className="story-top-btn" onClick={onClose} aria-label="关闭剧情模式">
                <SolidBackIcon size={16} />
              </button>
              <button type="button" className="story-header-person" aria-label="打开剧情目录" onClick={() => setSettingsOpen("catalog")}>
                <Avatar src={storyAvatar || undefined} name={storyDisplayName} size="sm" />
                <span>{storyDisplayName}</span><ChevronDown size={13} />
              </button>
            </div>
            <div className="story-header-center" />
            <div className="story-header-right" style={{ gap: 8 }}>
              <button className="story-top-btn" onClick={() => { setQuickStoryIndependent(true); setQuickStoryOpen(true); }} aria-label="快捷进入新剧情">
                <PlusIcon width={16} height={16} />
              </button>
              <button className="story-top-btn" onClick={() => setCssModalOpen(true)} aria-label="页面样式">
                <PaintBrushIcon width={16} height={16} />
              </button>
              <button className="story-top-btn" onClick={() => setSettingsOpen(true)} aria-label="打开剧情设置">
                <SolidMenuIcon size={16} />
              </button>
            </div>
          </div>
        </div>

        <div
          className="story-stage"
          ref={scrollRef}
          onScroll={(event) => {
            const node = event.currentTarget;
            stageScrollMemoRef.current = node.scrollTop; // 持续记录，供设置页返回时恢复
            if (storyVersionWriteRef.current || pendingVersionReading.current || performance.now() < foldToggleSuppressUntilRef.current) return;
            const distanceFromBottom = node.scrollHeight - node.scrollTop - node.clientHeight;
            autoBottomLockRef.current = !streamIsVisible() && !generatingSessionsRef.current.get(activeSessionIdRef.current) && distanceFromBottom <= 12;
          }}
        >
          <div className="story-stage-inner" style={uiPrefs.wallpaper
            ? readingCardStyle(storyCardTransparency(uiPrefs), uiPrefs.wallpaperTextColors)
            : undefined}>
            {/* ====== 顶部信息阅读卡片 ====== */}
            <div className="story-meta">
              <div className="story-meta-layout">
                <div className="story-meta-cover">
                  {storyAvatar ? (
                    <img src={storyAvatar} alt="cover" />
                  ) : (
                    <div className="story-meta-cover-fallback" aria-hidden="true">
                      <span className="story-meta-cover-char">{storyDisplayName.trim().charAt(0) || "书"}</span>
                      <span className="story-meta-cover-line" />
                      <span className="story-meta-cover-sub">STORY</span>
                    </div>
                  )}
                </div>
                <div className="story-meta-body">
                  <div className="story-meta-title">{currentSession?.branchName || "主线剧情"}</div>
                  <div className="story-meta-tags">
                    {solo ? "独自 · " + (userIdentity?.name || "我") : (userIdentity?.name || "我") + " × " + storyDisplayName}
                  </div>
                  <div className="story-meta-desc">
                    {/* Character type might not have description, so we use a stylized default text */}
                    “有些故事，在开始之前就已经写好了结局。”
                  </div>
                </div>
              </div>
            </div>

            {messages.length === 0 ? (
              <div className="story-empty">
                <BookOpenIcon width={28} height={28} opacity={0.45} />
                <div>
                  <div className="text-[calc(14px*var(--app-text-scale,1))] font-medium text-[var(--c-story-heading,#1e293b)] mb-1">故事从这里开始</div>
                  <div className="text-[calc(12px*var(--app-text-scale,1))] opacity-70">从底部输入一段引导，剧情会继续展开。</div>
                </div>
              </div>
            ) : (
              <>
                {hasMoreMessages ? (
                  <button
                    type="button"
                    className="story-load-more-btn"
                    onClick={loadMoreMessages}
                  >
                    <span>查看更多消息</span>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="18 15 12 9 6 15" />
                    </svg>
                  </button>
                ) : null}
                {visibleMessages.map((message) => {
                  const versions = message.replyVersions;
                  const historical = message.id !== latestAssistantMessageId;
                  const versionIndex = versions?.choices.findIndex(v => v.retry === (
                    historical ? storyVersionPreviews[message.id] ?? versions.selected : versions.selected
                  )) ?? -1;
                  const displayVersion = versions?.choices[versionIndex >= 0 ? versionIndex : Math.max(0, versions.choices.findIndex(v => v.retry === versions.selected))];
                  const alternativePreview = Boolean(historical && displayVersion && displayVersion.retry !== versions?.selected);
                  const contentMessage = alternativePreview && displayVersion ? displayVersion : message;
                  const tailRender = resolveStoryTailRender(contentMessage.tailRenderSnapshot, activeTailRender, currentSession?.legacyTailRenderFallback);
                  const summaryTag = message.role === "assistant" ? boundPreset?.story_summary_tag || "summary" : undefined;
                  const openPicture = () => {
                    if (message.role === "system") return;
                    setPicture({
                      sessionId: activeSessionId, turnId: message.id, role: message.role,
                      retry: displayVersion?.retry ?? 0, image: contentMessage.illustration,
                      text: storyBody(contentMessage.rawContent, summaryTag),
                    });
                  };
                  const versionPosition = Math.max(0, versions?.choices.indexOf(displayVersion!) ?? 0);
                  const versionDisabled = storyVersionBusy || isGenerating || Boolean(editingMessageId);
                  const swipeVersion = !historical && !versionDisabled && versions && versions.choices.length > 1
                    ? (step: number) => {
                        const candidate = versions.choices[versionPosition + step];
                        if (candidate) void handleStoryVersionChange(message, candidate.retry, false);
                      }
                    : undefined;
                  const speakerName = message.role === "user"
                    ? (userIdentity?.name?.trim() || "我")
                    : message.role === "assistant"
                      ? assistantName
                      : "系统";
                  const avatarUrl = message.role === "user"
                    ? (userIdentity?.avatarUrl || undefined)
                    : message.role === "assistant"
                      ? (currentCharacter.avatar || undefined)
                      : undefined;
                  return (
                    <article
                      key={message.id}
                      className={swipeVersion ? "story-row story-row-version-swipe" : "story-row"}
                      data-role={message.role}
                      data-story-message-id={message.id}
                      onPointerDown={(e) => handleMsgPointerDown(e, message.id)}
                      onPointerMove={handleMsgPointerMove}
                      onPointerUp={(e) => handleMsgPointerUp(e, message.id, swipeVersion)}
                      onPointerCancel={handleMsgPointerCancel}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenuPoint({ x: e.clientX, y: e.clientY });
                        setActiveMessageId(message.id);
                      }}
                    >
                      {message.role !== "system" ? (
                        <div className="story-msg-head">
                          <div className="story-avatar-wrap">
                            <Avatar src={avatarUrl} name={speakerName} size="md" />
                          </div>
                          <div className="story-msg-meta">
                            <span className="story-msg-name">{speakerName}</span>
                            {message.id === inlineRetryTarget ? (
                              <span className="story-msg-time story-generating-head" role="status">正在重试</span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      <div className="story-bubble-wrap" style={{ position: "relative" }}>
                        <div className="story-bubble">
                          {editingMessageId === message.id ? (
                            <div className="story-inline-edit">
                              <div className="story-grow-wrap" data-value={editingContent}>
                                <textarea
                                  autoFocus
                                  defaultValue={editingContent}
                                  onInput={(e) => {
                                    const el = e.currentTarget;
                                    editingDraftRef.current = el.value;
                                    const wrap = el.parentElement;
                                    if (wrap) wrap.dataset.value = el.value;
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleStoryEditSave(); }
                                    if (e.key === "Escape") { setEditingMessageId(null); setEditingContent(""); }
                                  }}
                                />
                              </div>
                              <div className="story-inline-edit-actions">
                                <button onClick={() => { setEditingMessageId(null); setEditingContent(""); }} className="story-inline-edit-btn">取消</button>
                                <button onClick={handleStoryEditSave} className="story-inline-edit-btn story-inline-edit-btn-save">保存</button>
                              </div>
                            </div>
                          ) : (
                            <StoryReplyContent
                              sessionId={activeSessionId}
                              previews={storyStreamPreviews}
                              retrying={message.id === inlineRetryTarget}
                            >
                              <StoryHtmlRenderer
                                spaceProse={message.role === "assistant"}
                                content={contentMessage.renderedContent || contentMessage.rawContent}
                                messageId={alternativePreview ? `${message.id}-retry-${displayVersion?.retry}` : message.id}
                                onOptionSelect={alternativePreview || message.id === inlineRetryTarget ? undefined : handleOptionSelect}
                                onVoicePlay={message.role === "assistant" ? handleStoryVoicePlay : undefined}
                                playingVoiceSegmentId={playingVoiceSegmentId}
                                statusRenderHtml={tailRender.statusRenderHtml}
                                theaterRenderHtml={tailRender.theaterRenderHtml}
                                theaterCanvasFullWidth={tailRender.theaterRenderHtml !== STORY_DEFAULT_THEATER_RENDER}
                                summaryTag={summaryTag}
                                iframeFontFallback={useSerifFont ? "serif" : "sans"}
                              />
                            </StoryReplyContent>
                          )}
                        </div>
                        {contentMessage.illustration && message.id !== inlineRetryTarget && editingMessageId !== message.id && (
                          <StoryIllustration disabled={versionDisabled} key={contentMessage.illustration.ref} image={contentMessage.illustration} onClick={openPicture} />
                        )}
                        {versions && versions.choices.length > 1 && editingMessageId !== message.id && (
                          <div className="story-reply-versions">
                            <div className="story-reply-version-stepper" role="group" aria-label="回复版本">
                              <button type="button" aria-label="上一个回复版本" disabled={versionDisabled || versionPosition === 0}
                                onClick={() => void handleStoryVersionChange(message, versions.choices[versionPosition - 1].retry, historical)}>
                                <ChevronLeft size={15} aria-hidden="true" />
                              </button>
                              <span aria-live="polite">{versionPosition + 1}/{versions.choices.length}</span>
                              <button type="button" aria-label="下一个回复版本" disabled={versionDisabled || versionPosition === versions.choices.length - 1}
                                onClick={() => void handleStoryVersionChange(message, versions.choices[versionPosition + 1].retry, historical)}>
                                <ChevronRight size={15} aria-hidden="true" />
                              </button>
                            </div>
                            {alternativePreview && displayVersion ? (
                              <button type="button" className="story-reply-fork" disabled={versionDisabled}
                                onClick={() => void handleStoryVersionFork(message.id, displayVersion.retry)}>从此版新建分线</button>
                            ) : null}
                          </div>
                        )}
                      {message.role !== "system" && editingMessageId !== message.id && message.id !== inlineRetryTarget && (
                        <div className="story-card-footer">
                          <StoryCardStats number={cardNumbers.get(message.id)!} date={message.createdAt}
                            text={contentMessage.rawContent} summaryTag={summaryTag} />
                          <div className="story-card-actions" role="group" aria-label="剧情卡片操作"
                            onPointerDown={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
                            <button type="button" aria-label="为此条剧情配图" title="配图" disabled={versionDisabled} onClick={openPicture}>
                              <ImagePlus size={15} />
                            </button>
                            <button type="button" aria-label="复制" onClick={() => handleStoryCopy(contentMessage.rawContent)}>
                              <Copy size={15} />
                            </button>
                            {!alternativePreview && (
                              <button type="button" aria-label="编辑" disabled={versionDisabled} onClick={() => handleStoryEditStart(message)}>
                                <Pencil size={15} />
                              </button>
                            )}
                            <button type="button" aria-label="重试" disabled={versionDisabled} onClick={() => void handleStoryRetry(message.id)}>
                              <RotateCcw size={15} />
                            </button>
                            {versions && versions.choices.length > 1 && (
                              <label className="story-card-history">
                                <History size={15} aria-hidden="true" />
                                <select aria-label="选择剧情回复版本" value={versionPosition}
                                  disabled={isGenerating || Boolean(editingMessageId)} aria-disabled={versionDisabled || undefined}
                                  onPointerDown={event => {
                                    if (versionDisabled) event.preventDefault();
                                    else captureVersionPickerReading(message.id);
                                  }}
                                  onKeyDown={event => {
                                    if (versionDisabled && event.key !== "Tab") event.preventDefault();
                                    else if (event.key !== "Tab" && event.key !== "Escape") captureVersionPickerReading(message.id);
                                  }}
                                  onChange={event => {
                                    const choice = versions.choices[Number(event.target.value)];
                                    if (choice) void handleStoryVersionChange(message, choice.retry, historical, true);
                                  }}>
                                  {versions.choices.map((choice, index) => (
                                    <option key={choice.retry} value={index}>版本 {index + 1}{choice.retry === versions.selected ? "（当前正文）" : ""}</option>
                                  ))}
                                </select>
                              </label>
                            )}
                            {!alternativePreview && (
                              <button type="button" aria-label="删除" disabled={versionDisabled} onClick={() => {
                                if (window.confirm("删除这条剧情内容？")) handleStoryDelete(message.id);
                              }}>
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                        {activeMessageId === message.id && (() => {
                          const menu = (
                            <div
                              className="story-ctx-menu ctx-menu chat-floating-ctx-menu flex flex-col"
                              ref={el => {
                                if (contextMenuPoint) {
                                  const { x, y } = contextMenuPoint;
                                  placeChatContextMenu(el, { x, y, top: y, bottom: y }, shellInnerRef.current);
                                }
                              }}
                              onPointerDown={(e) => e.stopPropagation()}
                            >
                              <div className="flex">
                                <button onClick={() => handleStoryCopy(contentMessage.rawContent)} className="ctx-menu-btn story-ctx-btn">复制</button>
                                {!alternativePreview && <button onClick={() => handleStoryEditStart(message)} className="ctx-menu-btn story-ctx-btn">编辑</button>}
                                {(message.role === "assistant" || message.role === "user") && (
                                  <button disabled={versionDisabled} onClick={() => { void handleStoryRetry(message.id); }} className="ctx-menu-btn story-ctx-btn">重试</button>
                                )}
                              </div>
                              {!alternativePreview && <div className="flex">
                                <button onClick={() => handleStoryDelete(message.id)} className="ctx-menu-btn story-ctx-btn ctx-menu-btn-danger story-ctx-btn-danger">删除</button>
                                <button onClick={() => handleStoryDeleteFrom(message.id)} className="ctx-menu-btn story-ctx-btn ctx-menu-btn-danger story-ctx-btn-danger">删除以下</button>
                              </div>}
                              <div data-menu-triangle className="ctx-menu-triangle story-ctx-triangle" />
                            </div>
                          );
                          return shellInnerRef.current ? createPortal(menu, shellInnerRef.current) : menu;
                        })()}
                      </div>
                    </article>
                  );
                })}
              </>
            )}
            {isGenerating && !inlineRetryTarget ? (
              <StoryGeneratingIndicator
                characterName={storyDisplayName}
                avatar={currentCharacter.avatar || undefined}
                sessionId={activeSessionId}
                previews={storyStreamPreviews}
              />
            ) : null}
          </div>
        </div>
      </div>

      {voiceNotice ? (
        <div className="story-voice-notice" role="status">{voiceNotice}</div>
      ) : null}

      {picture && visible && picture.sessionId === activeSessionId && storyRootRef.current && (
        <OfflineImageComposeDialog
          story={{ ...picture, host: storyRootRef.current, onRemove: () => void savePicture() }}
          characterId={solo ? "" : activeCharacterId} target={picture}
          onClose={() => setPicture(null)}
          onCreate={(_, image) => void savePicture({ ref: image.ref, prompt: image.prompt })}
        />
      )}
      <StoryComposer
        isGenerating={isGenerating}
        key={activeSessionId}
        sessionId={activeSessionId}
        drafts={composerDrafts}
        appendRef={appendRef}
        onSend={(text) => { void handleSend(text); }}
        autoReadingEnabled={Boolean(uiPrefs.autoReadingEnabled)}
        autoReading={autoReading}
        currentReadExpanded={currentReadExpanded}
        canAutoRead={messages.length > 0}
        onToggleAutoReading={() => {
          if (autoReading) setAutoReading(false);
          else startAutoReading("latest");
        }}
        onCurrentReadControl={() => {
          if (!currentReadExpanded) setCurrentReadExpanded(true);
          else startAutoReading("current");
        }}
        onStop={handleStopGeneration}
        quickInputEnabled={Boolean(uiPrefs.quickInputEnabled)}
        quickInputOptions={quickInputOptions}
        quickInputCursor={quickInputCursor}
      />

      {!solo && storySettings.floatingPhoneEnabled ? (
        <PhoneLauncher onOpen={() => { setShowStickers(false); setFloatingPhoneOpen(true); }}><MiniPhoneIcon size={22} /></PhoneLauncher>
      ) : null}
      {!solo && floatingPhoneOpen ? (
        <PhoneOverlay onClose={() => setFloatingPhoneOpen(false)}>
          <section className="story-mini-phone" role="dialog" aria-label="悬浮小手机" onClick={(event) => event.stopPropagation()}>
            <PhoneStatus />
            <header>
              <button type="button" aria-label="返回剧情" onClick={() => setFloatingPhoneOpen(false)}><ChevronLeft size={20} /></button>
              <div>{activeGroup && <Avatar src={storyAvatar || undefined} name={storyDisplayName} size="sm" />}<strong>{activeGroup ? (floatingChatSession?.groupName || "选择群聊") : currentCharacter.name}</strong></div>
            </header>
            {activeGroup ? (
              floatingGroupChatCandidates.length ? (
                <label className="story-mini-phone-group-select"><span>悬浮小手机群聊</span><select value={floatingChatSession?.id || ""} onChange={(event) => setFloatingGroupSessionId(event.target.value)}>{floatingGroupChatCandidates.map((item) => <option key={item.id} value={item.id}>{item.groupName || "未命名群聊"}</option>)}</select></label>
              ) : <p className="story-mini-phone-group-empty">若没有群聊建议先建一个群聊</p>
            ) : null}
            <div className="story-phone-room chat-room-wrapper">
            <PhoneSkin session={floatingChatSession} />
            <div className="story-mini-phone-messages" ref={miniPhoneScrollRef}>
              {floatingChatMessages.length ? floatingChatMessages.map((message, index) => {
                const mine = message.role === "user";
                const sender = activeGroup ? characters.find(c => c.id === message.senderCharacterId) : currentCharacter;
                const name = message.senderName || sender?.name || "角色";
                const previous = floatingChatMessages[index - 1];
                const time = new Date(message.createdAt).toTimeString().slice(0, 5);
                const consecutive = previous?.role === message.role && previous.senderCharacterId === message.senderCharacterId && previous.createdAt.slice(0, 16) === message.createdAt.slice(0, 16);
                return (
                  <div key={message.id} className="chat-msg-wrapper" data-role={message.role} data-consecutive={consecutive ? "" : undefined}>
                    {!mine && <div className="chat-msg-avatar">{!consecutive && <Avatar src={sender?.avatar || undefined} name={name} size="sm" />}</div>}
                    <div className="chat-msg-content-wrap">
                      {!mine && !consecutive && <span className={activeGroup ? "chat-group-sender-name" : "chat-kkt-sender-name"}>{name}</span>}
                      <div className="chat-kkt-bubble-line" data-role={message.role} data-chat-media-type={message.mediaType || "text"}>
                        <div className={`chat-bubble-role-${message.role} ${message.mediaType === "sticker" ? "chat-bubble-media" : ""}`} data-ui={mine ? "bubble-user" : "bubble-bot"}>
                          <MessageBubble msg={message} characterId={message.senderCharacterId || currentCharacter.id} isGroup={!!activeGroup} charName={name} userName={phoneUser?.name || "我"} />
                        </div>
                      </div>
                    </div>
                    <time>{time}</time>
                  </div>
                );
              }) : <p className="story-mini-phone-empty">{activeGroup && !floatingChatSession ? "若没有群聊建议先建一个群聊" : "还没有线上聊天记录"}</p>}
              {floatingChatGenerating ? <div className="story-mini-phone-typing"><i /><i /><i /></div> : null}
            </div>
            </div>
            <div data-keyboard-bar className="story-mini-phone-composer">
              <button type="button" aria-label="表情包" aria-expanded={showStickers} disabled={floatingChatGenerating || Boolean(activeGroup && !floatingChatSession)} onClick={() => changeStickerPanel(!showStickers)}><Smile size={20}/></button>
              <textarea
                rows={1}
                value={floatingChatDraft}
                onFocus={() => changeStickerPanel(false)}
                onChange={(event) => setFloatingChatDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void handleFloatingChatSend();
                  }
                }}
                placeholder={activeGroup && !floatingChatSession ? "若没有群聊建议先建一个群聊" : "发消息…"}
                disabled={floatingChatGenerating || Boolean(activeGroup && !floatingChatSession)}
              />
              <button type="button" onClick={() => { void handleFloatingChatSend(); }} disabled={!floatingChatDraft.trim() || floatingChatGenerating || Boolean(activeGroup && !floatingChatSession)} aria-label="发送消息">
                {floatingChatGenerating ? <span>···</span> : <PaperAirplaneIcon width={14} />}
              </button>
            </div>
            {showStickers && <div className="story-phone-stickers">
              <StickerPanel characterId={currentCharacter.id} characterIds={activeGroup ? floatingChatSession?.participantIds : undefined} userIdentityId={phoneUser?.id}
                onSend={(label, stickerUrl) => void handleFloatingChatSend({ label, stickerUrl })} />
            </div>}
          </section>
        </PhoneOverlay>
      ) : null}

      {quickStoryOpen ? (
        <div className="story-dialog-backdrop story-quick-story-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setQuickStoryOpen(false);
        }}>
          <section className="story-dialog story-quick-story-dialog" role="dialog" aria-modal="true" aria-label="快捷进入新剧情">
            <header><strong>快捷进入新剧情</strong><button type="button" onClick={() => setQuickStoryOpen(false)}><XMarkIcon width={16} /></button></header>
            <p className="story-quick-story-question">是否结束当前剧情，快捷进入新剧情？</p>
            <p className="story-settings-note">新分线按当前时间命名。点左上角的名字，可在剧情目录中改名。</p>
            {!solo && (<label className="story-settings-toggle-row">
              <span><strong>独立剧情分线</strong><small>关闭后会接入角色记忆和近期记录</small></span>
              <input type="checkbox" checked={quickStoryIndependent} onChange={(event) => setQuickStoryIndependent(event.target.checked)} />
            </label>)}
            <footer><button type="button" onClick={() => setQuickStoryOpen(false)}>取消</button><button type="button" className="story-settings-primary" onClick={handleQuickStoryCreate}>结束并新建</button></footer>
          </section>
        </div>
      ) : null}

      {/* CSS Style Modal */}
      {cssModalOpen && (
        <div style={{
          position: "absolute", inset: 0, zIndex: 300,
          background: "var(--c-story-bg-top, #fdfdfd)",
          display: "flex", flexDirection: "column",
        }}>
          <div style={{
            display: "flex", justifyContent: "space-between", alignItems: "center",
            padding: "52px 20px 14px",
            borderBottom: "1px solid rgba(0,0,0,0.04)",
          }}>
            <span style={{ fontSize: "calc(13px*var(--app-text-scale,1))", letterSpacing: "0.08em", textTransform: "uppercase" as const, fontWeight: 500, color: "var(--c-story-sub, #94a3b8)" }}>
              页面样式
            </span>
            <button className="story-top-btn" onClick={() => setCssModalOpen(false)}>
              <XMarkIcon width={17} height={17} />
            </button>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "14px 20px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 8 }}>
                {STORY_THEMES.map(t => {
                  const active = (uiPrefs.theme || "paper") === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={`切换到${t.name}主题`}
                      aria-pressed={active}
                      onClick={() => applySessionUpdates({ uiPrefs: { ...uiPrefs, theme: t.id } })}
                      style={{
                        minHeight: 54,
                        borderRadius: 0,
                        border: "none",
                        boxShadow: "none",
                        background: active ? "var(--c-story-panel-active, rgba(148,163,184,0.12))" : "var(--c-story-panel, rgba(255,255,255,0.5))",
                        color: "var(--c-story-text, #3a3b3c)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 5,
                        padding: "7px 4px",
                        cursor: "pointer",
                      }}
                    >
                      <span style={{
                        width: 22,
                        height: 22,
                        borderRadius: "50%",
                        background: t.color,
                        border: "none",
                        boxShadow: active
                          ? "inset 0 0 0 2px var(--c-story-bg-top, #fdfdfd), 0 0 0 2px var(--c-story-text, #3a3b3c)"
                          : "none",
                      }} />
                      <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-story-sub, #94a3b8)", lineHeight: 1.1 }}>{t.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <textarea
              className="story-css-box"
              value={customCssDraft}
              onChange={(event) => setCustomCssDraft(event.target.value)}
              placeholder={`/* 这里写剧情模式的 session CSS */\n.story-bubble { border-radius: 30px; }\n.story-composer { backdrop-filter: blur(24px); }`}
              style={{ flex: 1, minHeight: 280 }}
            />
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <CSSSchemeBar target="story" currentCSS={customCssDraft} onLoad={setCustomCssDraft} btnStyle={{
                border: "none",
                borderRadius: 0,
                boxShadow: "none",
                background: "var(--c-story-btn-bg, rgba(255,255,255,0.5))",
                color: "var(--c-story-text, #3a3b3c)",
              }} modalVars={{
                panel: "var(--c-story-drawer-top, #fdfdfd)",
                border: "var(--c-story-drawer-border, rgba(0,0,0,0.06))",
                text: "var(--c-story-text, #3a3b3c)",
                textDim: "var(--c-story-sub, #94a3b8)",
                input: "var(--c-story-css-box-bg, rgba(248,250,252,0.6))",
                inputBorder: "var(--c-story-panel-border, rgba(0,0,0,0.06))",
                accent: "var(--c-story-send-bg-active, #0f172a)",
              }} />
              <button
                onClick={() => setCustomCssDraft(CSS_EXAMPLE)}
                style={{
                  flex: 1, padding: "12px 0", borderRadius: 0,
                  border: "none", boxShadow: "none",
                  background: "var(--c-story-btn-bg, rgba(255,255,255,0.5))", color: "var(--c-story-text, #3a3b3c)",
                  fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 500, cursor: "pointer",
                }}
              >
                加载示例
              </button>
              <button
                onClick={() => setCustomCssDraft("")}
                style={{
                  flex: 1, padding: "12px 0", borderRadius: 0,
                  border: "none", boxShadow: "none",
                  background: "var(--c-story-btn-bg, rgba(255,255,255,0.5))", color: "var(--c-story-text, #3a3b3c)",
                  fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 500, cursor: "pointer",
                }}
              >
                清除
              </button>
              <button
                onClick={() => { applySessionUpdates({ customCSS: customCssDraft }); setCssModalOpen(false); }}
                style={{
                  flex: 1, padding: "12px 0", borderRadius: 0, border: "none", boxShadow: "none",
                  background: "var(--c-story-send-bg-active, #dbe3ea)", color: "var(--c-story-send-color-active, #475569)",
                  fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 500, cursor: "pointer",
                }}
              >
                应用
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
