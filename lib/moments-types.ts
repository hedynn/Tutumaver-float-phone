import type { SocialMedia } from './social-media';
import type { PhotoStorySnapshot } from "./photo-story-data";
// lib/moments-types.ts
// Type definitions for the Moments (朋友圈) feature.

export type MomentPost = {
    /** Legacy initial-post marker and stable actual-interaction batch keys. */
    memoryCountedBy?: string[];
    memoryCountedBatches?:Record<string,string[]>;
    media?: SocialMedia;
    id: string;                     // "moment_timestamp_random"
    authorType: "user" | "character";
    authorId: string;               // characterId or "user"
    content: string;
    photoUrl?: string;              // user-uploaded base64 image
    photoUrls?: string[];            // up to nine user-uploaded images; photoUrl stays the first for older readers
    photoDescription?: string;      // AI-generated photo description (for placeholder rendering)
    photoUseReferenceImage?: boolean; // AI-generated photo should use character reference image
    photoGenerationStatus?: "pending" | "failed" | "generated" | "text";
    photoGenerationPrompt?: string;
    photoSource?: "album" | "generated";
    photoLibraryId?: string;
    photoStoryContext?: PhotoStorySnapshot;
    photoGenerationError?: string;
    photoCompressedAt?: string;
    photoCleanedAt?: string;
    visibility: string[];           // characterId[] of who can see this post
    location?: string;              // 用户添加的地点
    likes: MomentLike[];
    createdAt: string;              // ISO date string
};

export type MomentLike = {
    authorType: "user" | "character" | "npc";
    authorId: string;
    authorName?: string;            // display name for NPC (no characterId)
    createdAt: string;
};

export type MomentComment = {
    id: string;                     // "mc_timestamp_random"
    postId: string;
    authorType: "user" | "character" | "npc";
    authorId: string;
    authorName?: string;            // display name for NPC (no characterId)
    content: string;
    replyToCommentId?: string;
    replyToAuthorId?: string;       // stored for display convenience ("回复 XXX")
    replyToAuthorType?: "user" | "character" | "npc";
    replyToAuthorName?: string;     // display name of the replied-to author (for NPC)
    createdAt: string;
};

export type AIMomentSchedule = {
    characterId: string;
    startedAt?: number;            // 首帖排期起点
    lastPostTime: number;           // timestamp ms
    nextPostAfter: number;          // timestamp ms (randomized interval)
};

export type MomentReplyTarget = {
    characterId: string;
    commentId: string;
    npcName?: string;
    initial?: boolean;
    prepared?: { original: string; text: string };
};

export type PendingReaction = {
    replyTargets?: MomentReplyTarget[];
    id: string;
    // Prepared tasks contain only public text. Legacy tasks still generate on demand.
    originalPost?: { content: string; photoDescription?: string };
    publicReactions?: string;
    type: "prepared_npc" | "prepared_reply" | "npc_reaction" | "ai_comment" | "reply_batch" | "character_reply" | "npc_reply";
    postId: string;
    characterId: string;
    fireAt: number;                   // 触发时间戳 ms
    like?: boolean;
    comment?: boolean;
    memoryBatchKey?:string;
    triggeringCommentIds?: string[];   // character_reply 专用
    targetNpcName?: string;            // npc_reply 专用
};
