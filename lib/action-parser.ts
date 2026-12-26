import { protectChatLiterals } from "./chat-literal-regions";
// lib/action-parser.ts
// Global action tag parser + dispatcher.
// Extracts structured action tags from LLM output and dispatches them
// to the appropriate subsystem (moments, chat, etc.).

import {
    addMomentPost,
    addMomentComment,
    addPendingReaction,
    findRecentDuplicateMomentPost,
    getVisibleComments,
    getVisiblePosts,
    loadMomentsConfig,
} from "./moments-storage";
import { loadChatContacts, loadChatSessions, loadChatMessages, createOrGetSession, addChatContact } from "./chat-storage";
import { parseAndSaveResponse } from "./follow-up-service";
import { loadCharacters } from "./character-storage";
import { clearRequestsForCharacter, dispatchFriendRequestUpdated } from "./friend-request-storage";
import { sendBrowserNotification } from "./browser-notification";
import type { MomentPost, MomentComment } from "./moments-types";
import { attachMomentPhotoInBackground, parseMomentPostResponse } from "./moments-engine";
import { isAbortError, throwIfAborted } from "./abort-utils";
import { applyAutonomousChatProfileAction } from "./chat-profile-autonomy";
import { applyAutonomousWeverseProfileAction } from "./weverse-profile-autonomy";
import { applyLysnProfileAction } from "./lysn-profile-autonomy";

// ── Types ──

export type ActionTag = {
    type: string;      // "朋友圈" | "评论" | "回复" | "消息" | "私信" | "群消息"
    actor?: string;    // character name performing the action (group chat multi-role)
    target?: string;   // quoted keyword (for content matching / group name)
    content: string;   // action body
    rawText?: string;  // original matched action block from the model output
};

export type ActionContext = {
    characterId: string;
    sessionId?: string;
    sourceEngine: "chat" | "moments" | "group_chat" | "followup";
    signal?: AbortSignal;
};

// ── Parser ──

const ACTION_TAGS = ["朋友圈", "群消息", "评论", "回复", "消息", "私信", "资料更新", "关系建议"] as const;
type ActionType = typeof ACTION_TAGS[number];

function needsObjectPayload(type: ActionType): boolean {
    return type === "资料更新" || type === "关系建议";
}

function isJsonObjectPayload(text: string): boolean {
    if (!text.startsWith("{") || !text.endsWith("}")) return false;
    try {
        const value: unknown = JSON.parse(text);
        return value !== null && typeof value === "object" && !Array.isArray(value);
    } catch {
        return false;
    }
}

function normalizeActionQuotes(text: string): string {
    return text.replace(/[\u201C\u201D\u2018\u2019\u300C\u300D]/g, "\"");
}

function unwrapActionTarget(text: string): string {
    const trimmed = text.trim();
    if (trimmed.length >= 2 && trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
        return trimmed.slice(1, -1).trim();
    }
    return trimmed;
}

function parseActionHeader(header: string): { actor?: string; type: ActionType; target?: string } | null {
    let rest = normalizeActionQuotes(header).trim();
    let actor: string | undefined;

    const actorMatch = /^"([^"]+)"\s*([\s\S]*)$/.exec(rest);
    if (actorMatch) {
        actor = actorMatch[1].trim();
        rest = actorMatch[2].trim();
    }

    const type = ACTION_TAGS.find(tag => rest === tag || (rest.startsWith(tag) && /[\s"]/.test(rest[tag.length])));
    if (!type) return null;

    const targetText = rest.slice(type.length).trim();
    const target = targetText ? unwrapActionTarget(targetText) : undefined;
    return { actor: actor || undefined, type, target };
}

function removeActionRanges(text: string, ranges: Array<{ start: number; end: number }>): string {
    if (ranges.length === 0) return text;

    let result = "";
    let cursor = 0;
    for (const range of ranges.sort((a, b) => a.start - b.start)) {
        result += text.slice(cursor, range.start);
        cursor = range.end;
    }
    result += text.slice(cursor);
    return result;
}

type ActionRange = { type: ActionType; start: number; end: number };
type ActionHeader = NonNullable<ReturnType<typeof parseActionHeader>>;
type ActionOpening = ActionHeader & { start: number; end: number };

// Lex the whole bracket token so a nested example in a rich quote does not
// turn into a real action. Quoted names and bracketed text may contain ']'.
function bracketEnd(text: string, start: number): number {
    let depth = 1;
    const quoted = /"(?:[^"\\\r\n]|\\.)*"/y;
    for (let i = start + 1; i < text.length; i++) {
        const ch = text[i];
        if (ch === "\n" || ch === "\r") break;
        if (ch === '"') {
            quoted.lastIndex = i;
            if (quoted.test(text)) { i = quoted.lastIndex - 1; continue; }
        }
        if (ch === "[") depth++;
        if (ch === "]" && --depth === 0) return i + 1;
    }
    return start + 1;
}

function* unfencedActionText(text: string): Generator<{ offset: number; source: string }> {
    let cursor = 0;
    let fence = "";
    for (const line of text.matchAll(/^ {0,3}(\x60{3,}|~{3,})([^\r\n]*)\r?$/gm)) {
        const marker = line[1];
        if (!fence) {
            yield { offset: cursor, source: text.slice(cursor, line.index) };
            fence = marker;
        } else if (marker.startsWith(fence) && !line[2].trim()) {
            fence = "";
            cursor = line.index + line[0].length;
        }
    }
    if (!fence) yield { offset: cursor, source: text.slice(cursor) };
}

function* actionHeaders(text: string): Generator<{ header: string; start: number; end: number }> {
    // Scan multiline inline code only between fence delimiters. An unmatched
    // backtick in prose must not hide the beginning/end of a fenced example.
    const tokens = /(?<!\x60)(\x60+)(?!\x60)[\s\S]*?(?<!\x60)\1(?!\x60)|\\\[|"(?:[^"\\\r\n]|\\.)*"|(?<![A-Za-z0-9_'])'(?:[^'\\\r\n]|\\.)*'(?![A-Za-z0-9_'])|“[^”\r\n]*”|‘[^’\r\n]*’|「[^」\r\n]*」|『[^』\r\n]*』|《[^》\r\n]*》|\[/gu;
    for (const { offset, source } of unfencedActionText(text)) {
        tokens.lastIndex = 0;
        let token: RegExpExecArray | null;
        while ((token = tokens.exec(source))) {
            if (token[0] !== "[") continue;
            const start = token.index;
            const lineStart = source.lastIndexOf("\n", start - 1) + 1;
            if (/^(?: {4}| {0,3}\t|\s*>)/.test(source.slice(lineStart, start))) continue;
            const end = bracketEnd(source, start);
            if (end === start + 1) {
                const nextLine = source.indexOf("\n", end);
                tokens.lastIndex = nextLine === -1 ? source.length : nextLine;
                continue;
            }
            tokens.lastIndex = end;
            yield { header: source.slice(start + 1, end - 1).trim(), start: offset + start, end: offset + end };
        }
    }
}

function collectActionBlocks(text: string): { actions: ActionTag[]; ranges: ActionRange[] } {
    const actions: ActionTag[] = [];
    const ranges: ActionRange[] = [];
    const pending = new Map<ActionType, ActionOpening[]>();
    const paired: Array<{ opening: ActionOpening; bodyEnd: number; end: number }> = [];
    let ordinaryOpenings = 0;
    let disputedBoundary = false;
    for (const { header, start, end } of actionHeaders(text)) {
        if (header.startsWith("/")) {
            const type = ACTION_TAGS.find(tag => tag === header.slice(1));
            if (!type) continue;
            const opening = pending.get(type)?.pop();
            if (!opening) { disputedBoundary = true; continue; }
            paired.push({ opening, bodyEnd: start, end });
            continue;
        }
        const parsed = parseActionHeader(header);
        if (!parsed) continue;
        if (parsed.type !== "关系建议") ordinaryOpenings++;
        // Even an invalid action is a syntactic barrier: its close must
        // never be borrowed by an earlier, unclosed operation.
        const openings = pending.get(parsed.type) ?? [];
        if (!pending.has(parsed.type)) pending.set(parsed.type, openings);
        openings.push({ ...parsed, start, end });
    }

    // A complete outer action owns its payload. A complete tag inside that
    // payload is not a second action. Crossed spans have no trustworthy owner.
    paired.sort((a, b) => a.opening.start - b.opening.start);
    for (let i = 0; i < paired.length;) {
        const outer = paired[i++];
        let edge = outer.end;
        while (i < paired.length && paired[i].opening.start < edge) {
            edge = Math.max(edge, paired[i++].end);
        }
        if (edge === outer.end) append(outer.opening, outer.bodyEnd, outer.end);
        else disputedBoundary = true;
    }

    // Preserve the unambiguous legacy one-block form. If syntax was crossed,
    // malformed, or inline, do not interpret the rest of the reply as data.
    const unclosed = [...pending.values()].flat();
    const legacy = unclosed[0];
    if (!disputedBoundary && ordinaryOpenings === 1 && unclosed.length === 1 && legacy && !needsObjectPayload(legacy.type)) {
        const lineStart = text.lastIndexOf("\n", legacy.start - 1) + 1;
        const lineEnd = text.indexOf("\n", legacy.end);
        const firstBodyLine = text.slice(legacy.end, lineEnd === -1 ? text.length : lineEnd).trim();
        const hasLaterParagraph = /\n[ \t]*\r?\n\s*\S/.test(text.slice(legacy.end));
        const punctuationThenParagraph = hasLaterParagraph && /^[\p{P}\p{S}]+$/u.test(firstBodyLine);
        if (!text.slice(lineStart, legacy.start).trim() && !punctuationThenParagraph) {
            append(legacy, text.length, text.length);
        }
    }

    function append({ start, end: bodyStart, ...action }: ActionOpening, bodyEnd: number, end: number) {
        const content = text.slice(bodyStart, bodyEnd).trim();
        if (action.type === "资料更新" && !profileUpdateDestination(action.target)) return;
        if (needsObjectPayload(action.type) && !isJsonObjectPayload(content)) return;
        ranges.push({ type: action.type, start, end });
        if (content) actions.push({ ...action, content, rawText: text.slice(start, end) });
    }
    return { actions, ranges };
}

/** Hide complete relationship review metadata without altering other action tags. */
export function stripRelationshipReviewTags(text: string): string {
    const literal = protectChatLiterals(text, true, true);
    const { ranges } = collectActionBlocks(literal.text);
    return literal.restore(removeActionRanges(literal.text, ranges.filter(range => range.type === "关系建议" && !literal.containsUnsafe(literal.text.slice(range.start, range.end))))).trim();
}

/** Extract flat, paired action blocks and keep the remaining conversation. */
export function parseActionTags(text: string): {
    cleanText: string;
    actions: ActionTag[];
} {
    const literal = protectChatLiterals(text, true, true);
    const { ranges, actions } = collectActionBlocks(literal.text);
    // Do not pair an opening and a close across a literal example.
    const safeRanges = ranges.filter(range => !literal.containsUnsafe(literal.text.slice(range.start, range.end)));
    const safeActions = actions.filter(action => !literal.containsUnsafe(action.rawText || ""));
    return {
        cleanText: literal.restore(stripEmptyActionShells(removeActionRanges(literal.text, safeRanges), literal.contains)),
        actions: safeActions.map(action => ({ ...action,
            actor: action.actor === undefined ? undefined : literal.restore(action.actor),
            target: action.target === undefined ? undefined : literal.restore(action.target),
            content: literal.restore(action.content),
            rawText: action.rawText === undefined ? undefined : literal.restore(action.rawText),
        })),
    };
}


// ── Empty shell filter ──

/**
 * Tag names to filter when they appear as empty shells.
 * Add new action tag names here as features are added.
 */
const KNOWN_ACTION_TAGS = [
    // 中文方括号格式
    "朋友圈", "评论", "回复", "消息", "群消息", "私信", "资料更新",
    // XML 格式 (AI 偶尔幻觉输出)
    "action_chat_message", "action_moments_post",
    "action_comment", "action_reply",
    "optional_actions",
    // 群聊 XML 格式幻觉
    "group_chat_context", "group_chat_format",
    "group_chat_rich_actions", "action_group_chat_message",
    // 合并前旧标签名
    "chat_context", "chat_format", "chat_rich_actions", "chat_output_format",
    // 加好友
    "add_friend_prompt", "添加好友",
];

/**
 * Remove action tag shells from text.
 * - Empty bracket shells: [tag][/tag] or ["actor"tag][/tag]
 * - XML shells: <tag>...</tag> — stripped entirely (AI hallucination cleanup)
 */
export function stripActionShells(text: string): string {
    const literal = protectChatLiterals(text, true, true);
    return literal.restore(stripEmptyActionShells(literal.text, literal.contains));
}

function stripEmptyActionShells(text: string, hasLiteral: (value: string) => boolean = () => false): string {
    const names = KNOWN_ACTION_TAGS.join("|");
    // [tag][/tag] or ["actor"tag][/tag] — empty bracket shells
    const bracketPattern = new RegExp(`\\[(?:"[^"]*")?(${names})(?:\\s+"[^"]*")?\\]\\s*\\[\\/\\1\\]`, "g");
    // <tag>...</tag> — strip XML shells regardless of content (AI hallucination cleanup)
    const xmlPattern = new RegExp(`<(${names})>[\\s\\S]*?<\\/\\1>`, "g");
    return text
        .replace(bracketPattern, match => hasLiteral(match) ? match : "")
        .replace(xmlPattern, match => hasLiteral(match) ? match : "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

// ── Dispatcher ──

/**
 * Dispatch parsed action tags to the appropriate subsystem.
 * Fire-and-forget — errors are logged but don't propagate.
 */
export async function dispatchActions(
    actions: ActionTag[],
    context: ActionContext,
): Promise<void> {
    for (const action of actions) {
        try {
            throwIfAborted(context.signal);
            const effectiveCtx = resolveActorContext(action, context);
            if (!effectiveCtx) { console.log("[ActionParser]", `SKIP: actor "${action.actor}" not found`); continue; }
            console.log("[ActionParser]", `dispatching: type=${action.type} charId=${effectiveCtx.characterId}`);
            switch (action.type) {
                case "关系建议":
                    if (effectiveCtx.sessionId && ["chat", "group_chat"].includes(effectiveCtx.sourceEngine)) {
                        const { observeRelationshipSuggestion } = await import("./relationship-suggestions");
                        throwIfAborted(effectiveCtx.signal);
                        observeRelationshipSuggestion(action.content, effectiveCtx.characterId, effectiveCtx.sessionId);
                    }
                    break;
                case "朋友圈":
                    await dispatchMomentsPost(action, effectiveCtx);
                    break;
                case "评论":
                    dispatchMomentsComment(action, effectiveCtx);
                    break;
                case "回复":
                    dispatchMomentsReply(action, effectiveCtx);
                    break;
                case "消息":
                    await dispatchChatMessage(action, effectiveCtx);
                    break;
                case "私信":
                    await dispatchPrivateMessage(action, effectiveCtx);
                    break;
                case "群消息":
                    await dispatchGroupChatMessage(action, effectiveCtx);
                    break;
                case "资料更新":
                    await dispatchProfileUpdate(action, effectiveCtx);
                    break;
            }
        } catch (err) {
            if (isAbortError(err)) return;
            console.warn(`[ActionParser] Failed to dispatch action "${action.type}":`, err);
        }
    }
}


function profileUpdateDestination(target: string | undefined): "chat" | "weverse" | "lysn" | undefined {
    switch (target?.trim().toLowerCase()) {
        case "chat": return "chat";
        case "wvs":
        case "weverse": return "weverse";
        case "lysn":
        case "bubble": return "lysn";
        default: return undefined;
    }
}

async function dispatchProfileUpdate(action: ActionTag, context: ActionContext): Promise<void> {
    // Profile actions only dispatch from Chat.
    if (context.sourceEngine !== "chat") return;
    switch (profileUpdateDestination(action.target)) {
        case "chat": await applyAutonomousChatProfileAction(context.characterId, action.content); break;
        case "weverse": await applyAutonomousWeverseProfileAction(context.characterId, action.content); break;
        case "lysn": await applyLysnProfileAction(context.characterId, action.content); break;
    }
}

/**
 * If the action has an actor name (group multi-role), resolve the character ID.
 * Returns null to skip the action if actor not found.
 */
function resolveActorContext(action: ActionTag, context: ActionContext): ActionContext | null {
    if (!action.actor) return context;
    const chars = loadCharacters();
    const found = chars.find(c => c.name === action.actor);
    if (!found) {
        console.warn(`[ActionParser] Actor "${action.actor}" not found, skipping action`);
        return null;
    }
    return { ...context, characterId: found.id };
}

// ── Action Handlers ──

function ensureCharacterChatContact(characterId: string): void {
    const exists = loadChatContacts().some(contact => contact.characterId === characterId);
    if (exists) return;
    const characterExists = loadCharacters().some(character => character.id === characterId);
    if (!characterExists) return;
    addChatContact(characterId);
    clearRequestsForCharacter(characterId);
    dispatchFriendRequestUpdated();
}

function resolveActionCharacterName(action: ActionTag, context: ActionContext): string {
    return loadCharacters().find(c => c.id === context.characterId)?.name || action.actor || "角色";
}

async function dispatchMomentsPost(action: ActionTag, context: ActionContext): Promise<void> {
    // Re-wrap content in [朋友圈]...[/朋友圈] so parseMomentPostResponse can parse it
    const wrapped = `[朋友圈]${action.content}[/朋友圈]`;
    const parsed = parseMomentPostResponse(wrapped);
    if (!parsed) {
        console.warn("[ActionParser] Failed to parse moments post content");
        return;
    }

    // 内容去重：生图前先判重，命中直接丢弃（同一 [朋友圈] 块被多路径重复派发时兜底）
    if (findRecentDuplicateMomentPost({
        authorType: "character",
        authorId: context.characterId,
        content: parsed.content,
        photoDescription: parsed.photoDescription,
    })) {
        console.warn(`[ActionParser] SKIP duplicate moments post from ${context.sourceEngine} engine`);
        return;
    }

    const contacts = loadChatContacts();
    const visibility = contacts.map(c => c.characterId);

    // 先入库再生图：帖子立即可见，生图慢/超时/页面被杀都不会丢帖
    const post = addMomentPost({
        authorType: "character",
        authorId: context.characterId,
        content: parsed.content,
        photoDescription: parsed.photoDescription,
        photoUseReferenceImage: parsed.photoUseReferenceImage === true,
        photoGenerationStatus: parsed.photoDescription ? "pending" : undefined,
        visibility,
    });
    if (!post) {
        console.warn(`[ActionParser] SKIP duplicate moments post from ${context.sourceEngine} engine`);
        return;
    }

    if (parsed.photoDescription) {
        attachMomentPhotoInBackground(post.id, parsed.photoDescription, context.characterId, parsed.photoUseReferenceImage === true, context.signal);
    }

    console.log(`[ActionParser] Created moments post from ${context.sourceEngine} engine`);
    dispatchMomentsUpdated();

    // Trigger NPC reactions (same as moments-engine flow)
    const cfg = loadMomentsConfig();
    const delay = cfg.npcReactionDelayMin * 60 * 1000;
    addPendingReaction({
        type: "npc_reaction",
        postId: post.id,
        characterId: context.characterId,
        fireAt: Date.now() + delay,
    });
}

function dispatchMomentsComment(action: ActionTag, context: ActionContext): void {
    if (!action.target) {
        console.warn("[ActionParser] 评论 action missing target keyword");
        return;
    }

    const post = findPostByContent(action.target, context.characterId);
    if (!post) {
        console.warn(`[ActionParser] No post found matching keyword: "${action.target}"`);
        return;
    }

    addMomentComment({
        postId: post.id,
        authorType: "character",
        authorId: context.characterId,
        content: action.content,
    });

    console.log(`[ActionParser] Created comment on post "${post.content.slice(0, 20)}..." from ${context.sourceEngine}`);
    dispatchMomentsUpdated();
    if (post.authorType === "user") {
        sendBrowserNotification("朋友圈", { body: `${resolveActionCharacterName(action, context)} 评论了你的动态` });
    }
}

function dispatchMomentsReply(action: ActionTag, context: ActionContext): void {
    if (!action.target) {
        console.warn("[ActionParser] 回复 action missing target keyword");
        return;
    }

    const found = findCommentByContent(action.target, context.characterId);
    if (!found) {
        console.warn(`[ActionParser] No comment found matching keyword: "${action.target}"`);
        return;
    }

    const { post, comment } = found;

    addMomentComment({
        postId: post.id,
        authorType: "character",
        authorId: context.characterId,
        content: action.content,
        replyToCommentId: comment.id,
        replyToAuthorId: comment.authorId,
        replyToAuthorType: comment.authorType,
        replyToAuthorName: comment.authorName,
    });

    console.log(`[ActionParser] Created reply to comment "${comment.content.slice(0, 20)}..." from ${context.sourceEngine}`);
    dispatchMomentsUpdated();
    if (comment.authorType === "user") {
        sendBrowserNotification("朋友圈", { body: `${resolveActionCharacterName(action, context)} 回复了你的评论` });
    }
}

async function dispatchChatMessage(action: ActionTag, context: ActionContext): Promise<void> {
    if (!action.content) return;

    ensureCharacterChatContact(context.characterId);
    const session = createOrGetSession(context.characterId);
    // 统一后台保存流程：分条、拍一拍、状态栏、生图、横幅+系统弹窗全与聊天一致
    await parseAndSaveResponse(action.content, session.id, 0, undefined, loadChatMessages(session.id), { fromMoment: context.sourceEngine === "moments" });

    console.log(`[ActionParser] Sent chat message from ${context.sourceEngine} engine`);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
    }
}

async function dispatchPrivateMessage(action: ActionTag, context: ActionContext): Promise<void> {
    if (!action.content) return;

    ensureCharacterChatContact(context.characterId);
    const session = createOrGetSession(context.characterId);
    await parseAndSaveResponse(action.content, session.id, 0, undefined, loadChatMessages(session.id), { fromMoment: context.sourceEngine === "moments" });

    console.log(`[ActionParser] Sent private message from "${action.actor}" via ${context.sourceEngine} engine`);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: session.id } }));
    }
}

async function dispatchGroupChatMessage(action: ActionTag, context: ActionContext): Promise<void> {
    console.log("[ActionParser]", `群消息: target="${action.target}" content="${action.content.slice(0, 60)}"`);
    if (!action.content) { console.log("[ActionParser]", "SKIP: empty content"); return; }
    if (!action.target) { console.log("[ActionParser]", "SKIP: no target group name"); return; }

    const sessions = loadChatSessions();
    const allGroups = sessions.filter(s => s.isGroup);
    console.log("[ActionParser]", `groups found: ${allGroups.map(s => s.groupName || "unnamed").join(", ")}`);
    // Exact match first, then fallback to contains
    const groupSession = allGroups.find(s => s.groupName === action.target)
        || allGroups.find(s => s.groupName && s.groupName.includes(action.target!));
    if (!groupSession) {
        console.log("[ActionParser]", `FAIL: no group matching "${action.target}"`);
        return;
    }

    console.log("[ActionParser]", `MATCH: "${groupSession.groupName}" id=${groupSession.id}`);
    await parseAndSaveResponse(action.content, groupSession.id, 0, undefined, loadChatMessages(groupSession.id), {
        senderCharacterId: context.characterId,
        senderName: loadCharacters().find(c => c.id === context.characterId)?.name,
    });

    console.log("[ActionParser]", `OK: message saved to "${groupSession.groupName}"`);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("followup-fired", { detail: { sessionId: groupSession.id } }));
    }
}

// ── Content Matching Helpers ──

function findPostByContent(keyword: string, viewerCharacterId: string): MomentPost | null {
    const posts = getVisiblePosts(viewerCharacterId);
    // Search most recent posts first (already sorted newest-first)
    for (const post of posts.slice(0, 50)) {
        if (contentMatchesActionKeyword(post.content, keyword)) return post;
    }
    return null;
}

function contentMatchesActionKeyword(content: string, keyword: string): boolean {
    return content.includes(keyword) || normalizeActionQuotes(content).includes(normalizeActionQuotes(keyword));
}

function findCommentByContent(keyword: string, viewerCharacterId: string): { post: MomentPost; comment: MomentComment } | null {
    const posts = getVisiblePosts(viewerCharacterId);
    const postById = new Map(posts.map(post => [post.id, post]));
    const comments = posts.flatMap(post => getVisibleComments(post.id, viewerCharacterId));

    // Search newest comments first
    const sorted = [...comments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const comment of sorted.slice(0, 100)) {
        if (contentMatchesActionKeyword(comment.content, keyword)) {
            const post = postById.get(comment.postId);
            if (post) return { post, comment };
        }
    }
    return null;
}

// ── Helpers ──

function dispatchMomentsUpdated(): void {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("moments-updated"));
    }
}
