"use client";
import {TextImage} from '@/components/media/text-image';

import {OnceMedia} from '@/components/once-media';

import { useChatUserAvatar } from "./use-chat-user-avatar";

import { useState, useEffect, useCallback, useMemo, useRef, useId, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import type { MomentPost, MomentComment } from "@/lib/moments-types";
import { MediaImageWithPreview } from "@/components/chat/message-bubble";
import { MediaPreviewOverlay } from "@/components/chat/media-preview-overlay";
import {
    loadMomentComments,
    toggleMomentLike,
    loadMomentsConfig,
    updateMomentPost,
    updateMomentComment,
    collectMomentCommentThread,
    deleteMomentCommentThread,
} from "@/lib/moments-storage";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatContacts } from "@/lib/chat-storage";
import { resolveChatCharacterAvatar, resolveChatCharacterDisplayName } from "@/lib/chat-profile-storage";
import { resolveUserIdentity } from "@/lib/settings-storage";
import { buildTwoLevelMomentThreads } from "@/lib/moments-comment-threading";
import { getChatImageFromIndexedDB } from "@/lib/chat-asset-storage";
import { splitBilingualText } from "@/lib/bilingual-text";
import { retryMomentGeneratedPhoto } from "@/lib/generated-image-retry";
import { hasCharacterReferenceImage } from "@/lib/image-generation-service";
import { GeneratedImageErrorDialog } from "./generated-image-error-dialog";
import { AlertCircle, Trash2, MoreHorizontal, MapPin, Heart, MessageCircle, Pencil } from "lucide-react";
import { placeMomentCommentConfirm } from "./moment-comment-confirm-position";
import confirmStyle from "./moment-comment-confirm.module.css";
import { getMomentsScreenName, getPostPhotos } from "@/lib/moments-profile";
import { MomentsPhotoImage, useMomentsPhotoUrl } from "./moments-photo";

type Props = {
    post: MomentPost;
    onUpdate: () => void;
    onRequestDelete?: (postId: string, focusTarget: HTMLButtonElement) => void;
    onOpenCommentComposer?: (post: MomentPost) => void;
    onOpenReplyComposer?: (post: MomentPost, comment: MomentComment, replyName: string) => void;
    onFeaturePhoto?: (postId: string, url: string) => void;
};

import { CHAT_FALLBACK_AVATAR_SRC as DEFAULT_MOMENT_AVATAR_SRC } from "./chat-fallback-avatar";

function MomentDefaultAvatar({ alt = "" }: { alt?: string }) {
    return <img src={DEFAULT_MOMENT_AVATAR_SRC} alt={alt} className="feed-default-avatar w-full h-full object-cover" />;
}

const COMMENT_PAGE_SIZE = 8;
const REPLY_INITIAL_COUNT = 3;

export function MomentPostCard({ post, onUpdate, onRequestDelete, onOpenCommentComposer, onOpenReplyComposer, onFeaturePhoto }: Props) {
    const [visibleRootCount, setVisibleRootCount] = useState(COMMENT_PAGE_SIZE);
    const [visibleReplyCounts, setVisibleReplyCounts] = useState<Record<string, number>>({});
    const [comments, setComments] = useState<MomentComment[]>(() => loadMomentComments(post.id));
    const [showPhotoPromptEditor, setShowPhotoPromptEditor] = useState(false);
    const [photoPromptDraft, setPhotoPromptDraft] = useState("");
    const [photoRegenerating, setPhotoRegenerating] = useState(false);
    const characterId = post.authorType === "character" ? post.authorId : undefined;
    const [hasRef, setHasRef] = useState(() => hasCharacterReferenceImage(characterId));
    const [photoUseReferenceDraft, setPhotoUseReferenceDraft] = useState(post.photoUseReferenceImage === true);
    const [showFallbackPreview, setShowFallbackPreview] = useState(false);
    // photoRetryError 只用于提示词弹窗内的即时校验；生成失败改用一次性弹窗，不再挂红字
    const [photoRetryError, setPhotoRetryError] = useState("");
    const [photoFailureNotice, setPhotoFailureNotice] = useState("");
    const [showPostActions, setShowPostActions] = useState(false);
    const postActionsRef = useRef<HTMLDivElement>(null);
    const postActionsBtnRef = useRef<HTMLButtonElement>(null);
    const [editingPostOpen, setEditingPostOpen] = useState(false);
    const [postContentDraft, setPostContentDraft] = useState("");
    const [postPhotoDescDraft, setPostPhotoDescDraft] = useState("");
    const [postUseReferenceDraft, setPostUseReferenceDraft] = useState(false);
    const [postLocationDraft, setPostLocationDraft] = useState("");
    const [editingComment, setEditingComment] = useState<MomentComment | null>(null);
    const [commentDraft, setCommentDraft] = useState("");
    const [deleteCommentTarget, setDeleteCommentTarget] = useState<{ comment: MomentComment; button: HTMLButtonElement; row: HTMLElement; host: HTMLElement; ids: ReadonlySet<string> } | null>(null);
    const [commentDeleteInvalid, setCommentDeleteInvalid] = useState(false);
    const commentConfirmRef = useRef<HTMLDivElement>(null);
    const commentConfirmId = useId();
    const photoTouchStart=useRef<number|null>(null);
    const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
    const previewSrc = useMomentsPhotoUrl(previewPhoto || undefined);
    const userPhotos = post.authorType === "user" ? getPostPhotos(post) : [];

    // Resolve asset:// photo URLs from IndexedDB
    const [resolvedPhotoUrl, setResolvedPhotoUrl] = useState<string | null>(null);
    useEffect(() => {
        let cancelled = false;

        if (!post.photoUrl) {
            setResolvedPhotoUrl(null);
            return;
        }

        if (post.photoUrl.startsWith("asset://")) {
            const assetId = post.photoUrl.slice(8);
            getChatImageFromIndexedDB(assetId).then(url => {
                if (cancelled) return;
                setResolvedPhotoUrl(url || null);
            });
        } else {
            setResolvedPhotoUrl(post.photoUrl);
        }

        return () => {
            cancelled = true;
        };
    }, [post.photoUrl]);

    // 如果落库状态为 pending 但实际并没有任何异步任务在跑（比如被刷新/大退杀掉了），
    // 且帖子本身已有正常 photoUrl，将残留的 pending 复位，防止变成僵尸任务。
    useEffect(() => {
        if (post.photoUrl && post.photoGenerationStatus === "pending" && !photoRegenerating) {
            updateMomentPost(post.id, { photoGenerationStatus: "generated" });
        }
    }, [post.id, post.photoUrl, post.photoGenerationStatus, photoRegenerating]);

    const chars = loadCharacters();
    const chatContacts = loadChatContacts();
    // 朋友圈中的用户头像与主页、消息列表共用同一份用户资料头像。
    const userIdentity = resolveUserIdentity();
    const userAvatar = useChatUserAvatar();

    const getCharName = (charId: string): string => {
        const character = chars.find(c => c.id === charId);
        if (!character) return "未知";
        const contactRemark = chatContacts.find(contact => contact.characterId === charId)?.nickname?.trim();
        return contactRemark || resolveChatCharacterDisplayName(character);
    };

    const getCharAvatar = (charId: string): string | null => {
        return resolveChatCharacterAvatar(chars.find(c => c.id === charId));
    };

    const getAuthorName = (authorType: "user" | "character" | "npc", authorId: string, authorName?: string): string => {
        if (authorType === "npc") {
            const matches = chars.filter(c => c.id === authorId || c.name === authorName);
            return matches.length === 1 ? getCharName(matches[0].id) : authorName || "未知";
        }
        return authorType === "user" ? getMomentsScreenName() : getCharName(authorId);
    };

    const getAuthorAvatar = (authorType: "user" | "character" | "npc", authorId: string): string | null => {
        if (authorType === "npc") return null;
        return authorType === "user" ? (userAvatar || null) : getCharAvatar(authorId);
    };

    const commentsById = useMemo(() => new Map(comments.map(item => [item.id, item])), [comments]);
    const getReplyName = (comment: MomentComment): string | null => {
        const target = comment.replyToCommentId ? commentsById.get(comment.replyToCommentId) : undefined;
        if (target) return getAuthorName(target.authorType, target.authorId, target.authorName);
        return comment.replyToAuthorId ? getAuthorName(comment.replyToAuthorType || "character", comment.replyToAuthorId, comment.replyToAuthorName) : null;
    };
    const authorName = getAuthorName(post.authorType, post.authorId);
    const authorAvatar = getAuthorAvatar(post.authorType, post.authorId);

    // Time formatting
    const timeAgo = formatTimeAgo(post.createdAt);

    // Like handling
    const isLikedByUser = post.likes.some(l => l.authorType === "user");
    const momentsConfig = loadMomentsConfig();
    const defaultTranslationExpanded = momentsConfig.collapseBilingualTranslation === true ? false : true;

    const handleLike = () => {
        toggleMomentLike(post.id, "user", "user");
        onUpdate();
    };

    const handleToggleComment = () => {
        onOpenCommentComposer?.(post);
    };

    const handleReply = (comment: MomentComment) => {
        const name = getAuthorName(comment.authorType, comment.authorId, comment.authorName);
        onOpenReplyComposer?.(post, comment, name);
    };

    const handleCommentPress = (comment: MomentComment, event: React.MouseEvent<HTMLElement>) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("button, a, input, textarea")) return;
        handleReply(comment);
    };

    const handleDelete = (event: React.MouseEvent<HTMLButtonElement>) => {
        onRequestDelete?.(post.id, event.currentTarget);
    };

    const dispatchMomentsUpdated = () => {
        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("moments-updated"));
        }
    };

    const openPostEditor = () => {
        setPostContentDraft(post.content);
        setPostPhotoDescDraft(post.photoDescription || "");
        setPostUseReferenceDraft(post.photoUseReferenceImage === true);
        setPostLocationDraft(post.location || "");
        setShowPostActions(false);
        setEditingPostOpen(true);
    };

    const handlePostEditSave = () => {
        const content = postContentDraft.trim();
        if (!content) return;
        const photoDescription = postPhotoDescDraft.trim();
        updateMomentPost(post.id, {
            content,
            photoDescription: photoDescription || undefined,
            photoUseReferenceImage: photoDescription ? postUseReferenceDraft : false,
            location: postLocationDraft.trim() || undefined,
        });
        setEditingPostOpen(false);
        onUpdate();
        dispatchMomentsUpdated();
    };

    const openCommentEditor = (comment: MomentComment) => {
        setEditingComment(comment);
        setCommentDraft(comment.content);
    };

    const handleCommentEditSave = () => {
        if (!editingComment) return;
        const content = commentDraft.trim();
        if (!content) return;
        updateMomentComment(editingComment.id, { content });
        setEditingComment(null);
        setCommentDraft("");
        setComments(loadMomentComments(post.id));
        onUpdate();
        dispatchMomentsUpdated();
    };

    const openCommentDelete = (comment: MomentComment, event: React.MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        const button = event.currentTarget;
        const host = button.closest<HTMLElement>(".moments-feed-page");
        const row = button.closest<HTMLElement>(".feed-comment-row, .feed-comment-child");
        if (!host || !row) return;
        const ids = collectMomentCommentThread(post.id, comment.id);
        if (!ids.size) return;
        setCommentDeleteInvalid(false);
        setDeleteCommentTarget({ comment, button, row, host, ids });
    };
    const closeCommentDelete = useCallback((restoreFocus = false) => {
        if (restoreFocus && deleteCommentTarget?.button.isConnected) {
            deleteCommentTarget.button.focus({ preventScroll: true });
        }
        setDeleteCommentTarget(null);
    }, [deleteCommentTarget]);

    useLayoutEffect(() => {
        if (!deleteCommentTarget) return;
        const { row, host } = deleteCommentTarget;
        const popup = commentConfirmRef.current;
        const overlay = popup?.parentElement;
        const feedBody = host.querySelector<HTMLElement>(":scope > .page-body");
        const feedHeader = host.querySelector<HTMLElement>(":scope > header");
        if (!popup || !overlay) return;
        const layout = () => {
            if (!placeMomentCommentConfirm(popup, overlay, row, feedBody, feedHeader)) closeCommentDelete();
        };
        const closeWhenScrolling = (event: Event) => {
            if (event.target instanceof Node && popup.contains(event.target)) return;
            closeCommentDelete();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeCommentDelete(true);
            } else if (event.key === "Tab") {
                const buttons = Array.from(popup.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
                if (!buttons.length) return;
                const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
                if (current === -1 || (event.shiftKey ? current === 0 : current === buttons.length - 1)) {
                    event.preventDefault();
                    (event.shiftKey ? buttons.at(-1) : buttons[0])?.focus({ preventScroll: true });
                }
            }
        };
        const viewport = window.visualViewport;
        layout();
        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(layout) : null;
        observer?.observe(popup);
        viewport?.addEventListener("resize", layout);
        viewport?.addEventListener("scroll", closeWhenScrolling);
        window.addEventListener("resize", layout);
        document.addEventListener("scroll", closeWhenScrolling, true);
        document.addEventListener("keydown", onKeyDown, true);
        popup.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
        return () => {
            observer?.disconnect();
            viewport?.removeEventListener("resize", layout);
            viewport?.removeEventListener("scroll", closeWhenScrolling);
            window.removeEventListener("resize", layout);
            document.removeEventListener("scroll", closeWhenScrolling, true);
            document.removeEventListener("keydown", onKeyDown, true);
        };
    }, [deleteCommentTarget, closeCommentDelete]);

    const handleConfirmCommentDelete = () => {
        if (!deleteCommentTarget || commentDeleteInvalid) return;
        const { comment, button, ids } = deleteCommentTarget;
        const latestComments = loadMomentComments(post.id);
        const latest = latestComments.find(item => item.id === comment.id);
        if (!button.isConnected || !latest || latest.postId !== post.id ||
            latest.authorId !== comment.authorId || latest.authorType !== comment.authorType || latest.content !== comment.content ||
            latest.replyToCommentId !== comment.replyToCommentId ||
            !deleteMomentCommentThread(post.id, comment.id, ids)) {
            setCommentDeleteInvalid(true);
            commentConfirmRef.current?.querySelector("button")?.focus({ preventScroll: true });
            return;
        }
        closeCommentDelete();
        setComments(loadMomentComments(post.id));
        onUpdate();
        dispatchMomentsUpdated();
    };

    // 点击菜单外部收起「更多操作」。这里不能用 portal 到 body 的透明遮罩层：
    // 手机壳 .phone-shell 是 isolate 层叠上下文，菜单被关在里面，body 上的遮罩
    // 会盖住菜单，点击只会落在遮罩上（菜单收起、按钮不触发）。
    useEffect(() => {
        if (!showPostActions) return;
        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (!target) return;
            if (postActionsRef.current?.contains(target)) return;
            if (postActionsBtnRef.current?.contains(target)) return;
            setShowPostActions(false);
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        return () => document.removeEventListener("pointerdown", handlePointerDown, true);
    }, [showPostActions]);

    // Refresh comments when moments update
    useEffect(() => {
        const handler = () => setComments(loadMomentComments(post.id));
        window.addEventListener("moments-updated", handler);
        return () => window.removeEventListener("moments-updated", handler);
    }, [post.id]);

    // Liked names list
    const likeNames = post.likes.map(l => getAuthorName(l.authorType, l.authorId, l.authorName));
    const commentThreads = useMemo(() => buildTwoLevelMomentThreads(comments), [comments]);
    const fallbackPhotoDescription = post.photoDescription && !post.photoUrl
        ? post.photoDescription
        : null;
    const canRetryPhoto = Boolean(fallbackPhotoDescription);
    const canRegeneratePhoto = post.photoSource !== "album"
        && Boolean(resolvedPhotoUrl)
        && Boolean(post.photoUrl)
        && Boolean(post.photoDescription?.trim());
    const openPhotoPromptEditor = useCallback(() => {
        const latestHasRef = hasCharacterReferenceImage(characterId);
        setHasRef(latestHasRef);
        setPhotoPromptDraft(post.photoDescription?.trim() || "");
        setPhotoUseReferenceDraft(latestHasRef && post.photoUseReferenceImage === true);
        setPhotoRetryError("");
        setShowPhotoPromptEditor(true);
    }, [characterId, post.photoDescription, post.photoUseReferenceImage]);
    const saveTextPhoto = useCallback(() => {
        const description = photoPromptDraft.trim();
        if (!description) return;
        updateMomentPost(post.id, { photoUrl: undefined, photoDescription: description, photoSource: undefined, photoLibraryId: undefined, photoGenerationStatus: "text", photoGenerationError: undefined });
        setShowPhotoPromptEditor(false);
        onUpdate();
    }, [onUpdate, photoPromptDraft, post.id]);
    const handleRegeneratePhotoWithPrompt = useCallback(() => {
        const nextDescription = photoPromptDraft.trim();
        if (!nextDescription) {
            setPhotoRetryError("提示词不能为空");
            return;
        }
        const latestHasRef = hasCharacterReferenceImage(characterId);
        setShowPhotoPromptEditor(false);
        setPhotoRegenerating(true);
        setPhotoRetryError("");
        retryMomentGeneratedPhoto(post, nextDescription, latestHasRef ? photoUseReferenceDraft : undefined)
            .then(async (updated) => {
                if (updated?.photoUrl?.startsWith("asset://")) {
                    const assetId = updated.photoUrl.slice(8);
                    try {
                        const url = await getChatImageFromIndexedDB(assetId);
                        if (url) {
                            const img = new Image();
                            img.src = url;
                            if ("decode" in img) await img.decode().catch(() => {});
                        }
                    } catch {
                        // ignore predecode error
                    }
                }
                onUpdate();
            })
            .catch(error => {
                setPhotoFailureNotice(error instanceof Error ? error.message : String(error));
            })
            .finally(() => {
                setPhotoRegenerating(false);
            });
    }, [characterId, onUpdate, photoPromptDraft, photoUseReferenceDraft, post]);

    return (
        <div data-moment-post-id={post.id} className="feed-post relative border-b-[2.5px] border-[var(--c-card-border)] pb-5 mb-5 w-full bg-transparent px-4 pt-2">
            {/* Header row: avatar + name */}
            <div className="feed-post-header flex items-center gap-3 mb-3">
                <div
                    className="feed-post-author-avatar w-[40px] h-[40px] shrink-0 bg-[var(--c-input)] overflow-hidden flex items-center justify-center"
                >
                    {authorAvatar ? (
                        <img src={authorAvatar} alt="" className="feed-post-author-avatar-image w-full h-full object-cover" />
                    ) : (
                        <MomentDefaultAvatar />
                    )}
                </div>
                <div className="feed-post-author flex-1 flex items-center gap-1">
                    <span className="feed-post-author-name ts-16 font-medium text-[var(--c-text-title)]">{authorName}</span>
                </div>
                <button
                    ref={postActionsBtnRef}
                    className="feed-post-more-btn p-1 text-[var(--c-icon)] opacity-70"
                    type="button"
                    aria-label="更多操作"
                    title="更多操作"
                    onClick={(event) => {
                        event.stopPropagation();
                        setShowPostActions(prev => !prev);
                    }}
                >
                    <MoreHorizontal size={18} strokeWidth={1.75} />
                </button>
                {showPostActions && (
                    <div ref={postActionsRef} className="feed-post-action-menu" onClick={event => event.stopPropagation()}>
                        <button type="button" onClick={openPostEditor}>
                            <Pencil size={14} strokeWidth={1.75} />
                            <span>编辑动态</span>
                        </button>
                        {onRequestDelete && (
                            <button
                                type="button"
                                data-danger="true"
                                onClick={event => {
                                    setShowPostActions(false);
                                    onRequestDelete(post.id, postActionsBtnRef.current ?? event.currentTarget);
                                }}
                            >
                                <Trash2 size={14} strokeWidth={1.75} />
                                <span>删除动态</span>
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* Text content */}
            <div className="feed-post-content ts-16 leading-[1.75] text-[var(--c-text-title)] whitespace-pre-wrap break-words mb-3 w-full">
                <MomentInlineBilingualText
                    text={post.content}
                    defaultExpanded={defaultTranslationExpanded}
                />
            </div>

            {/* Location */}
            {post.location && (
                <div className="feed-post-location mb-3 text-[var(--c-icon)] opacity-80 flex items-center ts-12">
                    <MapPin size={12} strokeWidth={1.75} className="mr-1" />
                    {post.location}
                </div>
            )}

            {/* Photo area —— 四块内容全无时整个容器不渲染：空壳会照样吃掉自己的下边距
                （flex 容器不会自塌陷），无配图的帖子正文和时间行之间就凭空多出一截，看着像空了一行。
                间距用 mb-3 与卡片其余部分（头像行/正文/位置）对齐，media 原本的 mb-5 是全卡唯一的孤例。 */}
            {post.photoDescription && post.photoSource!=='album' && <TextImage userOwned={post.authorType==='user'} appId="moments" contentId={post.id} prompt={post.photoDescription} characterId={characterId} initialRef={post.photoUrl} onApply={(ref,prompt)=>{updateMomentPost(post.id,{photoUrl:ref,photoDescription:prompt,photoSource:ref?'generated':undefined,photoLibraryId:undefined,photoGenerationStatus:ref?'generated':'text'});onUpdate();}}/>}
            {(!(post.photoDescription && post.photoSource!=='album') && (post.media || userPhotos.length > 0 || resolvedPhotoUrl || fallbackPhotoDescription)) && (
            <div className="feed-post-media mb-3 w-full flex flex-col gap-2">
                {post.media && <OnceMedia media={post.media} mediaKey={post.id} naturalRatio/>}{userPhotos.length > 0 ? (
                    <div className="moments-post-photo-row" style={{display:"grid",gridTemplateColumns:`repeat(${userPhotos.length===4?2:Math.min(3,userPhotos.length)},minmax(0,1fr))`,maxWidth:390}}>
                        {userPhotos.map((url, index) => <div className="moments-post-photo-tile" key={`${url}-${index}`}>
                            <button type="button" onClick={() => setPreviewPhoto(url)} aria-label={`查看第 ${index + 1} 张照片`}><MomentsPhotoImage url={url} /></button>
                            {onFeaturePhoto && <button type="button" className="moments-feature-button" onClick={() => onFeaturePhoto(post.id, url)}>展示到主页</button>}
                        </div>)}
                    </div>
                ) : resolvedPhotoUrl && (
                    <MediaImageWithPreview
                        url={resolvedPhotoUrl}
                        title=""
                        filename={`moment-${post.id}.png`}
                        onError={() => {
                            setResolvedPhotoUrl(null);
                        }}
                        onRegenerate={canRegeneratePhoto ? openPhotoPromptEditor : undefined}
                        regenerating={photoRegenerating}
                        infoText={post.photoSource === "album" ? "来自照片库" : undefined}
                    />
                )}
                {resolvedPhotoUrl && photoRegenerating && (
                    <div className="ts-12 text-[var(--c-icon)] opacity-80">图片重新生成中…</div>
                )}
                {fallbackPhotoDescription && (
                    <div className="feed-post-photo-retry-stack">
                        <div className="feed-post-photo-retry-row">
                            <div
                                className="feed-post-photo-description"
                                style={{ cursor: canRetryPhoto ? "pointer" : undefined }}
                                onClick={canRetryPhoto ? (e => { e.stopPropagation(); setShowFallbackPreview(true); }) : undefined}
                            >
                                <span className="feed-post-photo-description-inner"><MomentInlineBilingualText text={fallbackPhotoDescription} defaultExpanded={defaultTranslationExpanded} textColor="#222029" translationColor="var(--c-icon)" /></span>
                            </div>
                        </div>
                        {post.photoGenerationStatus === "pending" && (
                            <div className="ts-12 text-[var(--c-icon)] opacity-80">图片生成中…</div>
                        )}
                    </div>
                )}
            </div>
            )}
            {previewSrc && typeof document !== "undefined" && document.querySelector(".moments-feed-page") && createPortal(<div className="moments-lightbox" role="dialog" aria-modal="true" onTouchStart={e=>{photoTouchStart.current=e.touches[0].clientX}} onTouchEnd={e=>{if(photoTouchStart.current===null)return;const delta=e.changedTouches[0].clientX-photoTouchStart.current;photoTouchStart.current=null;if(Math.abs(delta)>40){const i=userPhotos.indexOf(previewPhoto||'');setPreviewPhoto(userPhotos[Math.max(0,Math.min(userPhotos.length-1,i+(delta<0?1:-1)))])}}} onClick={() => setPreviewPhoto(null)}>
                <button type="button" className="moments-lightbox-close" onClick={() => setPreviewPhoto(null)}>关闭</button>
                <button className="moments-lightbox-prev" disabled={userPhotos.indexOf(previewPhoto||'')<=0} onClick={e=>{e.stopPropagation();setPreviewPhoto(userPhotos[userPhotos.indexOf(previewPhoto||'')-1])}}>‹</button>
                <img src={previewSrc} alt="照片原图" onClick={e => e.stopPropagation()} />
                <button className="moments-lightbox-next" disabled={userPhotos.indexOf(previewPhoto||'')>=userPhotos.length-1} onClick={e=>{e.stopPropagation();setPreviewPhoto(userPhotos[userPhotos.indexOf(previewPhoto||'')+1])}}>›</button><span className="moments-lightbox-bottom">{userPhotos.indexOf(previewPhoto||'')+1} / {userPhotos.length}</span>
            </div>, document.querySelector(".moments-feed-page")!)}
            {showFallbackPreview && fallbackPhotoDescription && (
                <MediaPreviewOverlay
                    description={fallbackPhotoDescription}
                    onRegenerate={canRetryPhoto ? () => { setShowFallbackPreview(false); openPhotoPromptEditor(); } : undefined}
                    regenerating={photoRegenerating}
                    onClose={() => setShowFallbackPreview(false)}
                />
            )}
            {showPhotoPromptEditor && typeof document !== "undefined" && createPortal(
                <div className="modal-overlay" data-ui="modal" onClick={() => setShowPhotoPromptEditor(false)}>
                    <div className="modal-dialog feed-post-photo-prompt-dialog" data-ui="modal-dialog" onClick={e => e.stopPropagation()}>
                        <div className="modal-header" data-ui="modal-header">
                            <h3 className="modal-title">重新生成图片</h3>
                        </div>
                        <div className="modal-body feed-post-photo-prompt-body" data-ui="modal-body">
                            <textarea
                                className="ui-textarea feed-post-photo-prompt-textarea"
                                value={photoPromptDraft}
                                onChange={e => setPhotoPromptDraft(e.target.value)}
                                placeholder="输入图片提示词"
                                disabled={photoRegenerating}
                            />
                            {hasRef ? (
                                <label className="chat-generated-image-prompt-check">
                                    <input
                                        type="checkbox"
                                        checked={photoUseReferenceDraft}
                                        disabled={photoRegenerating}
                                        onChange={e => setPhotoUseReferenceDraft(e.target.checked)}
                                    />
                                    <span>使用角色参考图（角色出镜）</span>
                                </label>
                            ) : (
                                <div className="chat-generated-image-prompt-empty-hint">该角色未配置参考图</div>
                            )}
                            {photoRetryError && <div className="feed-post-photo-retry-error">{photoRetryError}</div>}
                        </div>
                        <div className="modal-footer" data-ui="modal-footer">
                            <button className="ui-btn ui-btn-ghost" onClick={() => setShowPhotoPromptEditor(false)}>取消</button>
                            <button className="ui-btn ui-btn-outline" disabled={photoRegenerating || !photoPromptDraft.trim()} onClick={saveTextPhoto}>仅保存文字</button>
                            <button
                                className="ui-btn ui-btn-action"
                                disabled={photoRegenerating || !photoPromptDraft.trim()}
                                onClick={handleRegeneratePhotoWithPrompt}
                            >
                                开始生图
                            </button>
                        </div>
                    </div>
                </div>,
                document.body,
            )}

            {photoFailureNotice && (
                <GeneratedImageErrorDialog
                    message={photoFailureNotice}
                    onClose={() => setPhotoFailureNotice("")}
                />
            )}

            {editingPostOpen && typeof document !== "undefined" && createPortal(
                <div className="modal-overlay" data-ui="modal" onClick={() => setEditingPostOpen(false)}>
                    <div className="modal-dialog feed-post-edit-dialog" data-ui="modal-dialog" onClick={e => e.stopPropagation()}>
                        <div className="modal-header" data-ui="modal-header">
                            <h3 className="modal-title">编辑动态</h3>
                        </div>
                        <div className="modal-body feed-post-edit-body" data-ui="modal-body">
                            <label className="feed-post-edit-field">
                                <span>正文</span>
                                <textarea
                                    className="ui-textarea feed-post-edit-textarea"
                                    value={postContentDraft}
                                    onChange={e => setPostContentDraft(e.target.value)}
                                    placeholder="输入动态正文"
                                />
                            </label>
                            <label className="feed-post-edit-field">
                                <span>图片描述</span>
                                <textarea
                                    className="ui-textarea feed-post-edit-textarea feed-post-edit-textarea-small"
                                    value={postPhotoDescDraft}
                                    onChange={e => setPostPhotoDescDraft(e.target.value)}
                                    placeholder="不需要图片描述时留空"
                                />
                            </label>
                            <label className="feed-post-edit-check">
                                <input
                                    type="checkbox"
                                    checked={postUseReferenceDraft}
                                    disabled={!postPhotoDescDraft.trim()}
                                    onChange={e => setPostUseReferenceDraft(e.target.checked)}
                                />
                                <span>图片使用角色参考图</span>
                            </label>
                            <label className="feed-post-edit-field">
                                <span>地点</span>
                                <input
                                    className="ui-input feed-post-edit-input"
                                    value={postLocationDraft}
                                    onChange={e => setPostLocationDraft(e.target.value)}
                                    placeholder="不显示地点时留空"
                                />
                            </label>
                        </div>
                        <div className="modal-footer" data-ui="modal-footer">
                            <button className="ui-btn ui-btn-ghost" onClick={() => setEditingPostOpen(false)}>取消</button>
                            <button className="ui-btn ui-btn-action" disabled={!postContentDraft.trim()} onClick={handlePostEditSave}>保存</button>
                        </div>
                    </div>
                </div>,
                document.body,
            )}

            {editingComment && typeof document !== "undefined" && createPortal(
                <div className="modal-overlay" data-ui="modal" onClick={() => setEditingComment(null)}>
                    <div className="modal-dialog feed-post-edit-dialog" data-ui="modal-dialog" onClick={e => e.stopPropagation()}>
                        <div className="modal-header" data-ui="modal-header">
                            <h3 className="modal-title">编辑评论</h3>
                        </div>
                        <div className="modal-body feed-post-edit-body" data-ui="modal-body">
                            <label className="feed-post-edit-field">
                                <span>评论内容</span>
                                <textarea
                                    className="ui-textarea feed-post-edit-textarea feed-post-edit-textarea-small"
                                    value={commentDraft}
                                    onChange={e => setCommentDraft(e.target.value)}
                                    placeholder="输入评论内容"
                                />
                            </label>
                        </div>
                        <div className="modal-footer" data-ui="modal-footer">
                            <button
                                className="ui-btn ui-btn-ghost"
                                onClick={() => {
                                    setEditingComment(null);
                                    setCommentDraft("");
                                }}
                            >
                                取消
                            </button>
                            <button className="ui-btn ui-btn-action" disabled={!commentDraft.trim()} onClick={handleCommentEditSave}>保存</button>
                        </div>
                    </div>
                </div>,
                document.body,
            )}

            {deleteCommentTarget && createPortal(
                <div
                    className={`modal-overlay ${confirmStyle.overlay}`}
                    data-ui="modal"
                    onClick={event => { event.stopPropagation(); closeCommentDelete(true); }}
                >
                    <div
                        ref={commentConfirmRef}
                        className={`modal-dialog ${confirmStyle.anchored}`}
                        data-ui="modal-dialog"
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby={commentConfirmId}
                        aria-describedby={`${commentConfirmId}-message`}
                        onClick={event => event.stopPropagation()}
                    >
                        <div className="modal-header" data-ui="modal-header">
                            <div className="ui-icon-circle" data-variant="danger"><AlertCircle size={20} aria-hidden /></div>
                            <h3 className="modal-title" id={commentConfirmId}>确定删除这条评论吗？</h3>
                        </div>
                        <div className="modal-body" data-ui="modal-body" id={`${commentConfirmId}-message`}>
                            <p className={confirmStyle.preview}>
                                {getAuthorName(deleteCommentTarget.comment.authorType, deleteCommentTarget.comment.authorId, deleteCommentTarget.comment.authorName)}：{deleteCommentTarget.comment.content}
                            </p>
                            {commentDeleteInvalid ? (
                                <p role="status">评论或回复有变动，未删除。请关闭后重新确认。</p>
                            ) : (
                                <p>{deleteCommentTarget.ids.size > 1
                                    ? `删除后无法恢复，这条评论下的 ${deleteCommentTarget.ids.size - 1} 条回复也会删除。`
                                    : "删除后无法恢复。"}</p>
                            )}
                        </div>
                        <div className="modal-footer" data-ui="modal-footer">
                            <button type="button" className="ui-btn ui-btn-ghost" onClick={() => closeCommentDelete(true)}>{commentDeleteInvalid ? "关闭" : "取消"}</button>
                            {!commentDeleteInvalid && <button type="button" className="ui-btn ui-btn-danger" onClick={handleConfirmCommentDelete}>删除</button>}
                        </div>
                    </div>
                </div>,
                deleteCommentTarget.host,
            )}

            {/* Timestamp + action buttons */}
            <div className="feed-post-action-row flex items-center justify-between mt-4 mb-3">
                <span className="feed-post-time ts-13 text-[var(--c-icon)]">{timeAgo}</span>
                <div className="feed-post-actions flex gap-4">
                    <button
                        onClick={handleLike}
                        className="feed-post-like-btn border-none p-0 w-[19px] h-[19px] cursor-pointer flex items-center justify-center transition-transform hover:scale-105 active:scale-95 bg-none shrink-0"
                    >
                        {isLikedByUser ? (
                            <Heart size={17} strokeWidth={1.75} fill="currentColor" className="text-[var(--c-icon)]" />
                        ) : (
                            <Heart size={17} strokeWidth={1.75} className="text-[var(--c-icon)]" />
                        )}
                    </button>
                    <button onClick={handleToggleComment} className="feed-post-comment-btn bg-none border-none p-0 cursor-pointer flex items-center transition-transform hover:scale-105 active:scale-95">
                        <MessageCircle size={16} strokeWidth={1.75} className="text-[var(--c-icon)]" />
                    </button>
                    <button onClick={handleDelete} className="feed-post-delete-btn bg-none border-none p-0 cursor-pointer flex items-center transition-transform hover:scale-105 active:scale-95">
                        <Trash2 size={16} strokeWidth={1.75} className="text-[var(--c-icon)]" />
                    </button>
                </div>
            </div>

            {/* Likes + Comments section */}
            {(likeNames.length > 0 || comments.length > 0) && (
                <div className="feed-feedback-section w-full flex flex-col gap-2 mb-3 mt-1">
                    {/* Likes row */}
                    {likeNames.length > 0 && (
                        <div className="feed-like-summary flex items-start gap-1 ts-15 leading-[1.55] text-[var(--c-text-title)]">
                            <span className="feed-like-summary-icon shrink-0 mt-[4px] mr-1 text-[var(--c-icon)] opacity-80">
                                <Heart size={15} strokeWidth={1.75} />
                            </span>
                            <span className="feed-like-summary-text opacity-90">
                                {likeNames.join("、")}{likeNames.length > 0 ? " 赞了" : ""}
                            </span>
                        </div>
                    )}

                    {/* Comments list */}
                    {comments.length > 0 && (
                        <div className="feed-comments flex flex-col gap-1 w-full mt-1">
                            {commentThreads.slice(0, visibleRootCount).map(({ root, replies }) => {
                                const visibleReplyCount = visibleReplyCounts[root.id] ?? REPLY_INITIAL_COUNT;
                                const rootName = getAuthorName(root.authorType, root.authorId, root.authorName);
                                const rootAvatar = getAuthorAvatar(root.authorType, root.authorId);
                                const rootReplyName = getReplyName(root);

                                return (
                                    <div key={root.id} className="feed-comment feed-comment-root w-full">
                                        <div
                                            className="feed-comment-row flex items-start gap-2 cursor-pointer"
                                            onClick={(event) => handleCommentPress(root, event)}
                                        >
                                            <div
                                                className="feed-comment-avatar feed-comment-avatar-root w-[32px] h-[32px] shrink-0 bg-[var(--c-input)] overflow-hidden flex items-center justify-center"
                                            >
                                                {rootAvatar ? (
                                                    <img src={rootAvatar} alt="" className="feed-comment-avatar-image w-full h-full object-cover" />
                                                ) : (
                                                    <MomentDefaultAvatar />
                                                )}
                                            </div>
                                            <div className="feed-comment-content min-w-0 flex-1 ts-14 leading-[1.8] break-words">
                                                <div className="feed-comment-main flex flex-col gap-[1px]">
                                                    <div className="feed-comment-author text-[var(--c-text)] opacity-70">{rootName}</div>
                                                    <div className="feed-comment-body ts-15 leading-[1.55] text-[var(--c-text-title)]">
                                                        {rootReplyName && (
                                                            <>
                                                                <span className="feed-comment-reply-prefix">回复 </span>
                                                                <span className="feed-comment-reply-target ts-14 font-normal text-[var(--c-text)] opacity-70">{rootReplyName}</span>
                                                                <span className="feed-comment-reply-colon">：</span>
                                                            </>
                                                        )}
                                                        <MomentInlineBilingualText
                                                            text={root.content}
                                                            defaultExpanded={defaultTranslationExpanded}
                                                            textColor="var(--c-text-title)"
                                                            translationColor="var(--c-icon)"
                                                        />
                                                    </div>
                                                </div>
                                                <div className="feed-comment-meta flex items-center gap-0 mt-[2px] ts-13 text-[var(--c-icon)] w-full">
                                                    <span className="feed-comment-time whitespace-nowrap mr-4">{formatTimeAgo(root.createdAt)}</span>
                                                    <button
                                                        type="button"
                                                        title="回复"
                                                        aria-label="回复评论"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleReply(root);
                                                        }}
                                                        className="feed-comment-reply-btn"
                                                    >
                                                        回复
                                                    </button>
                                                    <div className="ml-auto flex items-center gap-1 -mr-[6px]">
                                                        <button
                                                            type="button"
                                                            title="编辑"
                                                            aria-label="编辑评论"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                openCommentEditor(root);
                                                            }}
                                                            className="feed-comment-icon-button"
                                                        >
                                                            <Pencil size={13} strokeWidth={1.75} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title="删除"
                                                            aria-label="删除评论"
                                                            aria-haspopup="dialog"
                                                            onClick={event => openCommentDelete(root, event)}
                                                            className="feed-comment-icon-button"
                                                        >
                                                            <Trash2 size={13} strokeWidth={1.75} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                        {replies.length > 0 && (
                                            <div className="feed-comment-replies flex flex-col gap-1 w-full mt-1 pl-[40px]">
                                                {replies.slice(0, visibleReplyCount).map((reply) => {
                                                    const replyName = getAuthorName(reply.authorType, reply.authorId, reply.authorName);
                                                    const replyAvatar = getAuthorAvatar(reply.authorType, reply.authorId);
                                                    const replyTargetName = getReplyName(reply);
                                                    return (
                                                        <div
                                                            key={reply.id}
                                                            className="feed-comment feed-comment-child flex items-start gap-2 cursor-pointer"
                                                            onClick={(event) => handleCommentPress(reply, event)}
                                                        >
                                                            <div
                                                                className="feed-comment-avatar feed-comment-avatar-child w-[22px] h-[22px] shrink-0 bg-[var(--c-input)] overflow-hidden flex items-center justify-center mt-[2px]"
                                                            >
                                                                {replyAvatar ? (
                                                                    <img src={replyAvatar} alt="" className="feed-comment-avatar-image w-full h-full object-cover" />
                                                                ) : (
                                                                    <MomentDefaultAvatar />
                                                                )}
                                                            </div>
                                                            <div className="feed-comment-content min-w-0 flex-1 ts-14 leading-[1.8] break-words">
                                                                <div className="feed-comment-main flex flex-col gap-[1px]">
                                                                    <div className="feed-comment-author text-[var(--c-text)] opacity-70">{replyName}</div>
                                                                    <div className="feed-comment-body ts-15 leading-[1.55] text-[var(--c-text-title)]">
                                                                        {replyTargetName && (
                                                                            <>
                                                                                <span className="feed-comment-reply-prefix">回复 </span>
                                                                                <span className="feed-comment-reply-target ts-14 font-normal text-[var(--c-text)] opacity-70">{replyTargetName}</span>
                                                                                <span className="feed-comment-reply-colon">：</span>
                                                                            </>
                                                                        )}
                                                                        <MomentInlineBilingualText
                                                                            text={reply.content}
                                                                            defaultExpanded={defaultTranslationExpanded}
                                                                            textColor="var(--c-text-title)"
                                                                            translationColor="var(--c-icon)"
                                                                        />
                                                                    </div>
                                                                </div>
                                                                <div className="feed-comment-meta flex items-center gap-0 mt-[2px] ts-13 text-[var(--c-icon)] w-full">
                                                                    <span className="feed-comment-time whitespace-nowrap mr-4">{formatTimeAgo(reply.createdAt)}</span>
                                                                    <button
                                                                        type="button"
                                                                        title="回复"
                                                                        aria-label="回复评论"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            handleReply(reply);
                                                                        }}
                                                                        className="feed-comment-reply-btn"
                                                                    >
                                                                        回复
                                                                    </button>
                                                                    <div className="ml-auto flex items-center gap-1 -mr-[6px]">
                                                                        <button
                                                                            type="button"
                                                                            title="编辑"
                                                                            aria-label="编辑评论"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                openCommentEditor(reply);
                                                                            }}
                                                                            className="feed-comment-icon-button"
                                                                        >
                                                                            <Pencil size={13} strokeWidth={1.75} />
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            title="删除"
                                                                            aria-label="删除评论"
                                                                            aria-haspopup="dialog"
                                                                            onClick={event => openCommentDelete(reply, event)}
                                                                            className="feed-comment-icon-button"
                                                                        >
                                                                            <Trash2 size={13} strokeWidth={1.75} />
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                                {replies.length > visibleReplyCount && (
                                                    <button type="button" className="chat-sys-msg chat-load-more-button self-start"
                                                        onClick={() => setVisibleReplyCounts(current => ({
                                                            ...current,
                                                            [root.id]: (current[root.id] ?? REPLY_INITIAL_COUNT) + COMMENT_PAGE_SIZE,
                                                        }))}>
                                                        <span>查看更多回复</span>
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            {commentThreads.length > visibleRootCount && (
                                <button type="button" className="chat-sys-msg chat-load-more-button self-center"
                                    onClick={() => setVisibleRootCount(count => count + COMMENT_PAGE_SIZE)}>
                                    <span>查看更多评论</span>
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}

        </div>
    );
}

function MomentInlineBilingualText({
    text,
    defaultExpanded,
    textColor = "var(--c-text)",
    translationColor = "var(--c-icon)",
}: {
    text: string;
    defaultExpanded: boolean;
    textColor?: string;
    translationColor?: string;
}) {
    const bilingual = splitBilingualText(text);
    const [expanded, setExpanded] = useState(defaultExpanded);

    useEffect(() => {
        setExpanded(defaultExpanded);
    }, [text, defaultExpanded]);

    if (!bilingual) {
        return <span className="feed-inline-text whitespace-pre-wrap break-words" style={{ color: textColor }}>{text}</span>;
    }

    return (
        <span className="feed-inline-bilingual whitespace-pre-wrap break-words" style={{ color: textColor }}>
            <span className="feed-inline-original whitespace-pre-wrap break-words">{bilingual.original}</span>
            {expanded && (
                <span className="feed-inline-translation block whitespace-pre-wrap break-words" style={{ color: translationColor, fontSize: ".92em", marginTop: 6 }}>
                    {bilingual.translated}
                </span>
            )}
            <button
                type="button"
                className="feed-inline-translation-toggle text-[var(--c-action-blue,#246bfd)] opacity-80"
                style={{ display: "block", marginTop: 4, padding: 0, border: 0, background: "transparent", fontSize: ".85em", lineHeight: 1.5 }}
                onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(v => !v);
                }}
                aria-expanded={expanded}
            >
                {expanded ? "收起翻译" : "查看翻译"}
            </button>

        </span>
    );
}

// ── Time formatting helper ──

function formatTimeAgo(isoStr: string): string {
    const now = Date.now();
    const then = new Date(isoStr).getTime();
    const diff = Math.floor((now - then) / 1000);

    if (diff < 60) return "刚刚";
    if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
    if (diff < 172800) return "昨天";
    if (diff < 604800) return `${Math.floor(diff / 86400)}天前`;

    const d = new Date(isoStr);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
}
