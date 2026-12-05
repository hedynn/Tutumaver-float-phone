import { preparePhotoStoryCaption } from "./photo-story-caption";
import type { PhotoStorySnapshot } from "./photo-story-data";
import type { Character } from "./character-types";
import type { CheckPhoneXPayload } from "./checkphone-config";
import { generateTwitterText } from "./twitter-engine";
import { generateTwitterComments } from "./twitter-world-engine";
import { recordPreparedPhotoUse, resolveMediaForUse } from "./media-resolver";
import { loadPhotoLibrary } from "./photo-library-storage";
import { createTwitterId, loadTwitterState, saveTwitterState, type TwitterEngagement, type TwitterPost, type TwitterState, twitterAccountEnabled } from "./twitter-storage";

const strangerAvatar = "https://imgbed.heliar.top/i/Q3w-VKasJ0oD-MB1_%E2%9A%AB%EF%B8%8F_1_see3lvy__%E6%9D%A5%E8%87%AA%E5%B0%8F%E7%BA%A2%E4%B9%A6%E7%BD%91%E9%A1%B5%E7%89%88.jpg";
const handle = (value: string) => value.replace(/^@/, "").replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 28).toLowerCase() || "visitor";
const body = (post: TwitterPost) => post.translated && post.translated !== post.original ? `${post.original}|${post.translated}` : post.original;
const metrics = (post: TwitterPost, state: TwitterState) => ({
  replyCount: Math.max(post.engagement?.comments || 0, state.posts.filter(reply => reply.replyToId === post.id).length),
  repostCount: post.engagement?.reposts || 0,
  likeCount: post.engagement?.likes || 0,
  viewCount: post.engagement?.views || 0,
});

/** Check Phone shows the actual main account, never an independently generated copy. */
export function projectCharacterTwitter(character: Character, state: TwitterState, accountId = character.id): CheckPhoneXPayload {
  const profile = state.accounts[accountId] || state.characterProfiles[accountId];
  const name = profile?.name || character.name;
  const account = {
    name,
    handle: profile?.handle || character.name.replace(/\s+/g, "_").toLowerCase(),
    bio: profile?.bio || "",
    avatarUrl: profile?.avatarUrl || character.avatar || undefined,
    bannerUrl: profile?.bannerUrl,
    followingCount: profile?.followingCount || 0,
    followerCount: profile?.followers || 0,
    joinedAt: profile?.createdAt ? `${new Date(profile.createdAt).getFullYear()}年${new Date(profile.createdAt).getMonth() + 1}月` : undefined,
  };
  const own = state.posts.filter(post => post.authorId === accountId).sort((a, b) => b.createdAt - a.createdAt);
  const posts = own.filter(post => !post.replyToId && !post.repostOfId).map(post => ({
    id: post.id, body: body(post), imageRef: post.imageRef || post.imageRefs?.[0],
    mediaDescription: post.imageDescription,
    createdAt: new Date(post.createdAt).toISOString(), ...metrics(post, state), note: "",
  }));
  const replies = own.filter(post => !!post.replyToId).map(post => {
    const target = state.posts.find(item => item.id === post.replyToId);
    const targetProfile = target?.authorId === "user" ? state.profile : target ? state.accounts[target.authorId] || state.characterProfiles[target.authorId] : undefined;
    return {
      id: post.id,
      targetName: targetProfile?.handle ? `@${targetProfile.handle.replace(/^@/, "")}` : targetProfile?.name || "对方",
      targetSnippet: target ? body(target) : "原帖已删除",
      body: body(post), createdAt: new Date(post.createdAt).toISOString(), ...metrics(post, state), note: "",
    };
  });
  const likes = state.actions.filter(action => action.kind === "like" && action.actorId === accountId)
    .sort((a, b) => b.createdAt - a.createdAt).flatMap(action => {
      const post = state.posts.find(item => item.id === action.targetPostId);
      if (!post) return [];
      const author = post.authorId === "user" ? state.profile : state.accounts[post.authorId] || state.characterProfiles[post.authorId];
      return [{ id: action.id, authorId: post.authorId, avatarUrl: author?.avatarUrl, authorName: author?.name || "用户", authorHandle: author?.handle || "user", body: body(post), imageRef: post.imageRef || post.imageRefs?.[0], mediaDescription: post.imageDescription, createdAt: new Date(action.createdAt).toISOString(), ...metrics(post, state), likeReason: "" }];
    });
  return { headerTitle: "X", headerSubtitle: "账号动态", profile: account, posts, replies, media: [], likes };
}

function engagement(id: string, followers: number, comments: number): TwitterEngagement {
  // Follows the same follower-based scale as the X character post flow.
  const reach = Math.max(9, Math.round(Math.sqrt(Math.max(0, followers)) * 9));
  return { views: reach, likes: Math.round(reach * .09), reposts: Math.round(reach * .01), comments: Math.max(comments, Math.round(reach * .01)) };
}

/** Explicitly publish to the native X store; both phone views then read this post ID. */
export async function publishCharacterTwitterFromCheckPhone(character: Character, accountId = character.id): Promise<string> {
  const snapshot = loadTwitterState();
  if (!twitterAccountEnabled(snapshot,accountId)) throw new Error("请先在 X 启用主号或创建副号。");
  const account = snapshot.accounts[accountId] || snapshot.characterProfiles[accountId];
  const alternate=accountId.endsWith(":alt");
  const lines = await generateTwitterText({ characterId: character.id, state: snapshot, kind: "post", accountProfile: account, accountKind: alternate ? "alternate" : undefined, withComments: account?.visibility !== "protected" });
  const line = lines[0];
  const id = createTwitterId();
  let photoLibraryId: string | undefined;
  let photoStoryContext: PhotoStorySnapshot | undefined;
  let imageRef: string | undefined;
  let imageDescription: string | undefined;
  if (line.photoDescription) {
    const media = await resolveMediaForUse({ deferUsage: true, actor: { type: "character", characterId: character.id, ...(alternate && account?.disclosure!=="full" ? {photoIds:snapshot.alternateMediaPhotoIds[accountId]||[]} : {}) }, description: line.photoDescription, intentKind: /自拍|人像|selfie|portrait/i.test(line.photoDescription) ? "portrait" : "other", channel: alternate?"twitter_alt":"twitter_main", accountId, appId: "twitter", targetId: id }).catch(() => null);
    const prefs = loadPhotoLibrary().preferences;
    if (!media && prefs.importedStrategy === "album_only" && prefs.enabledCharacterIds.includes(character.id)) throw new Error("这次没有适合发布的照片。");
    imageRef = media?.imageUrl?.replace(/^asset:\/\//, "");
    imageDescription = media?.placeholderDescription;
    photoLibraryId = media?.photoLibraryId;
    if (media?.imageUrl) {
      const revised = await preparePhotoStoryCaption({ photoId: photoLibraryId, characterId: character.id, appId: "twitter", original: line.original, translated: line.translated, ...(alternate?{allowedPhotoIds:snapshot.alternateMediaPhotoIds[accountId]||[],accountContext:"身份隔离的小号，不得泄漏真实身份或私人关系。"}:{}) });
      line.original = revised.original; line.translated = revised.translated; photoStoryContext = revised.photoStoryContext;
      if (photoStoryContext) lines.comments = [];
    }
  }
  const now = Date.now();
  const post: TwitterPost = { id, authorId: accountId, original: line.original, translated: line.translated, imageRef, imageDescription, photoLibraryId, photoStoryContext, createdAt: now, engagement: engagement(id, account?.followers || 0, lines.comments?.length || 0), commentsGenerated: false };
  let comments = lines.comments || [];
  if (account?.visibility !== "protected" && comments.length < 5) {
    try { comments = [...comments, ...await generateTwitterComments(snapshot, post, account?.name || character.name, comments.map(item => item.original))].slice(0, 10); }
    catch { /* A post can still be published when its comments fail to generate. */ }
  }
  // Reload after the async calls so unrelated X activity is not overwritten.
  const latest = loadTwitterState();
  const accounts = { ...latest.accounts };
  const replyPosts: TwitterPost[] = account?.visibility === "protected" ? [] : comments.map((comment, index) => {
    const authorId = `npc:${createTwitterId()}`;
    accounts[authorId] = { name: comment.name || "路人", handle: handle(comment.handle || comment.name), bio: "", visibility: "public", avatarUrl: strangerAvatar };
    return { id: createTwitterId(), authorId, original: comment.original, translated: comment.translated, replyToId: id, createdAt: now + index + 1 };
  });
  post.commentsGenerated = replyPosts.length > 0;
  post.engagement = engagement(id, account?.followers || 0, replyPosts.length);
  recordPreparedPhotoUse(photoLibraryId, alternate?"twitter_alt":"twitter_main", character.id, id, accountId);
  saveTwitterState({ ...latest, accounts, posts: [...latest.posts, post, ...replyPosts] });
  return id;
}


/** Apply the X section of the shared Check Phone completion without requesting more AI content. */
export function prepareCheckPhoneTwitterBatch(character: Character) {
  const state = loadTwitterState();
  const accountId = [character.id, `${character.id}:alt`].find(id => twitterAccountEnabled(state, id));
  if (!accountId) throw new Error("请先启用角色的 X 账号");
  const account = state.accounts[accountId] || state.characterProfiles[accountId];
  const alternate = accountId.endsWith(":alt");
  const prompt = [
    '输出一个 JSON 对象 {"original":"一条新动态正文","translated":"中文译文或空字符串"}。只写文字正文。',
    alternate
      ? `使用副号的公开资料：${account?.name || "副账号"}，${account?.identity || ""}，${account?.bio || ""}。只写与这些公开信息相符的日常动态，禁止披露角色的主号、真实身份、关系、私密记忆或其他分区的内容。`
      : "以当前角色在 X 上发一条自然的新动态，使用适合公开发布的内容。",
  ].join("\n");
  return {
    prompt,
    apply(section: string) {
      const draft = JSON.parse(section) as { original?: string; translated?: string };
      const original = typeof draft?.original === "string" ? draft.original.trim() : "";
      if (!original) throw new Error("X 动态正文为空");
      const latest = loadTwitterState();
      const current = latest.accounts[accountId] || latest.characterProfiles[accountId];
      if (!twitterAccountEnabled(latest, accountId) || JSON.stringify(current) !== JSON.stringify(account)) {
        throw new Error("生成期间 X 账号发生变化，请重试");
      }
      const id = createTwitterId();
      const post: TwitterPost = {
        id, authorId: accountId, original,
        translated: typeof draft.translated === "string" ? draft.translated.trim() : "",
        createdAt: Date.now(),
        engagement: engagement(id, current?.followers || 0, 0),
        commentsGenerated: false,
      };
      saveTwitterState({ ...latest, posts: [...latest.posts, post] });
    },
  };
}
