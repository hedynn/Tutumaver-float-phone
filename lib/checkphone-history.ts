import type { CheckPhoneAppId } from "./checkphone-config";
import { checkPhoneSectionEventDay } from "./checkphone-record-date";

// Generation IDs often restart at 1. Match by content within a section, then
// remap links in the incoming batch only. Retained objects keep their IDs.
type Row = Record<string, unknown> & { id: string };
type Data = Record<string, unknown>;
export type HistoryTarget = { section: string; id: string; child?: "messages" | "comments"; childId?: string };
export const historyLabels: Record<string, string> = {
  conversations:"单聊", groups:"群聊", contacts:"联系人", momentsFeed:"朋友圈", threads:"会话",
  recents:"通话记录", voicemails:"语音邮箱", notes:"笔记", emails:"邮件", history:"历史记录", bookmarks:"书签",
  albums:"相簿", photos:"照片", recentlyViewed:"最近浏览", recommendations:"推荐", savedItems:"收藏",
  cartItems:"购物车", orders:"订单", currentBooks:"在读", libraryBooks:"书库", highlights:"精选",
  recentTracks:"最近播放", likedTracks:"喜欢的音乐", playlists:"歌单", recentlyPlayed:"最近游玩",
  wishlist:"愿望单", library:"游戏库", watchHistory:"观看记录", favorites:"收藏", watchLater:"稍后观看",
  likedVideos:"喜欢的视频", posts:"帖子", comments:"评论", works:"作品", savedVideos:"收藏视频",
  activities:"动态", myGroups:"我的小组", publishedTopics:"发布的话题", repliedTopics:"回复的话题",
  homeNotes:"首页笔记", videoNotes:"视频笔记", myNotes:"我的笔记", messageThreads:"私信",
  homePosts:"首页动态", myPosts:"我的动态", trendingTopics:"热门话题",
};

export function isGeneratedRow(id: string) {
  return typeof id === "string" && !!id && !/^(?:real[:_-]|native[:_-]|sms:|shared:|play:|playthread:|reconcile:)/i.test(id);
}
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(r => r && typeof r.id === "string") : [];
}
const fields: Record<string,string> = {
  conversations:"name", groups:"name", contacts:"name", messageThreads:"name type",
  threads:"sender kind handle title", momentsFeed:"authorLabel body photoDescription",
  messages:"direction authorLabel authorName text timeLabel createdAt messageType voiceTranscript replyText",
  comments:"authorName authorLabel replyTo replyToLabel text communityName postTitle body",
  albums:"title", photos:"albumId title description shotAtLabel", notes:"bookId title body imageDescription",
  history:"siteTitle title urlLabel content", bookmarks:"siteTitle title urlLabel content",
  recents:"name direction createdAt durationLabel summary", voicemails:"name createdAt transcript",
  emails:"senderAddress subject body timeLabel", orders:"shopName merchantLabel createdAt timeLabel amount totalLabel items",
  currentBooks:"title author", libraryBooks:"title author", highlights:"bookId quote chapterLabel title description",
  recentTracks:"title artist", likedTracks:"title artist", playlists:"title",
  recentlyPlayed:"title", wishlist:"title", library:"title", myGroups:"name", trendingTopics:"title",
  activities:"subjectName title body actionLabel createdAt", nativeRefs:"id section",
};
function identity(key: string, row: Row) {
  if (!isGeneratedRow(row.id)) return "sync:" + row.id;
  const keys = fields[key] ?? "authorName title body caption imageDescription videoDescription communityName groupName channelName upName merchantLabel priceLabel";
  const parts = keys.split(" ").map(k => {
    const v = row[k];
    if (k === "items" && Array.isArray(v)) return v.map(item =>
      item?.title ? [item.title, item.quantityLabel, item.priceLabel, item.subtitle] : item?.name || item);
    return typeof v === "string" ? v.normalize("NFKC").trim() : v;
  });
  // A recalled cart archive is a different record from the active cart,
  // even if the model later generates the same product in the active cart.
  if (key === "cartItems" && row.historicalCartArchive===true) parts.push("historical-cart");
  const day = checkPhoneSectionEventDay(key,row);
  // Never conflate a known event day with an undated or different-day event.
  return JSON.stringify(day === undefined ? (parts.some(Boolean) ? parts : row) : [parts.some(Boolean) ? parts : row,day]);
}
type Links = Map<string, Map<string,string>>;
function remap(row: Data, links: Links) {
  function ref(id: unknown, ...keys: string[]) {
    if (typeof id !== "string") return id;
    for (const key of keys) {
      const value = links.get(key)?.get(id);
      if (value) return value;
    }
    return id;
  }
  if (row.albumId) row.albumId = ref(row.albumId, "albums");
  if (row.bookId) row.bookId = ref(row.bookId, "currentBooks", "libraryBooks");
  if (row.coverPhotoId) row.coverPhotoId = ref(row.coverPhotoId, "photos");
  if (row.featuredPhotoId) row.featuredPhotoId = ref(row.featuredPhotoId, "photos");
  if (row.featuredThreadId) row.featuredThreadId = ref(row.featuredThreadId, "threads");
  if (row.nowPlayingTrackId) row.nowPlayingTrackId = ref(row.nowPlayingTrackId, "recentTracks", "likedTracks");
  if (row.replyToCommentId) row.replyToCommentId = ref(row.replyToCommentId, "comments");
  if (Array.isArray(row.trackIds)) row.trackIds = row.trackIds.map(id => ref(id, "recentTracks", "likedTracks"));
  if (Array.isArray(row.relatedPostIds)) row.relatedPostIds = row.relatedPostIds.map(id => ref(id, "homePosts", "myPosts"));
}

// A regular refresh may merge new content into a historical row while
// retaining its stable ID. Keep the record, but never use the
// now mixed-time content as evidence when simulating earlier history.
function continuityAfterOrdinaryMerge(prior: Row, next: Row): Row {
  if (!/^history-(?:simulation|period):/.test(prior.id)) return next;
  const changed = Object.keys(next).some(field =>
    !["id","messages","comments","commentCount","commentCountLabel","likeCount","likeCountLabel","pinned","unread","muted"].includes(field) &&
    JSON.stringify(prior[field]) !== JSON.stringify(next[field]));
  return prior.historicalContinuityInvalidated || changed ? {...next,historicalContinuityInvalidated:true} : next;
}

function mergeRows(key: string, old: Row[], incoming: Row[], links: Links, reserved?: Set<string>) {
  const ids = reserved ?? new Set(old.map(r => r.id));
  const nested = key === "messages" || key === "comments";
  const index = new Map(nested ? [] : old.map(r => [identity(key,r),r] as const));
  const map = new Map<string,string>();
  links.set(key,map);
  const fresh = new Map<string,Row>();
  let sequence = ids.size;
  // A repeated fragment of an existing conversation should not duplicate the bubbles.
  // Match each occurrence at most once so intentional repetitions within a turn survive.
  const occurrences = new Map<string,Row[]>();
  if (nested) for (const r of old) {
    const k = identity(key,r);
    const list = occurrences.get(k) ?? [];
    list.push(r);
    occurrences.set(k,list);
  }
  for (const source of incoming) {
    const row = { ...source };
    if (key !== "comments") remap(row,links);
    // Only an explicit continuation of one unambiguous memo can append to it.
    if (key === "notes" && !row.bookId && isGeneratedRow(row.id) && typeof row.title === "string" && row.title.startsWith("续记·")) {
      const title = row.title.slice(3).trim();
      const matches = old.filter(r => !r.bookId && isGeneratedRow(r.id) && r.title === title);
      if (title) row.title = title;
      if (title && matches.length === 1 && typeof row.body === "string") {
        const base = fresh.get(matches[0].id) ?? matches[0];
        const body = String(base.body ?? "");
        const addition = (row.body.startsWith(body) ? row.body.slice(body.length) : row.body).trim();
        if (addition && !body.endsWith(addition)) {
          fresh.set(base.id, continuityAfterOrdinaryMerge(base,{ ...base, body: body + "\n\n" + addition, updatedLabel: row.updatedLabel || base.updatedLabel }));
        }
        continue;
      }
    }
    const k = identity(key,row);
    const prior = nested ? occurrences.get(k)?.shift() : index.get(k);
    let id = prior?.id ?? row.id;
    if (!prior && key !== "nativeRefs") {
      while (ids.has(id)) id = source.id + "~" + ++sequence;
    }
    ids.add(id);
    map.set(source.id,id);
    if (nested && prior) continue;
    row.id = id;
    if (isGeneratedRow(id)) {
      for (const child of ["messages","comments"]) {
        if (!Array.isArray(row[child])) continue;
        const before = rows(prior?.[child]);
        const combined = mergeRows(child,before,rows(row[child]),new Map());
        row[child] = combined;
        if (child === "messages" && combined.length && "preview" in row) {
          const last = combined.at(-1)!;
          row.preview = last.text ?? row.preview;
          row.timeLabel = last.timeLabel ?? row.timeLabel;
        }
        if (child === "comments" && combined.length > before.length && prior && "commentCountLabel" in row) row.commentCountLabel = String(combined.length);
        if (child === "comments" && typeof row.commentCount === "number") row.commentCount = Math.max(row.commentCount,combined.length);
      }
      for (const field of ["trackIds","relatedPostIds"]) {
        if (Array.isArray(row[field]) && Array.isArray(prior?.[field])) row[field] = [...new Set([...row[field], ...prior[field]])];
      }
    }
    // Order item IDs restart on refresh. Keep product details and payment links.
    if (prior && key === "orders" && prior.items) row.items = prior.items;
    const next = prior ? continuityAfterOrdinaryMerge(prior,{...prior,...row}) : row;
    if (!nested) index.set(k,next);
    fresh.set(key === "nativeRefs" ? k : id,next);
  }
  if (key === "comments") for (const r of fresh.values()) remap(r,links);
  const retained = old.filter(r => (nested || key === "nativeRefs" || isGeneratedRow(r.id)) &&
    !fresh.has(key === "nativeRefs" ? identity(key,r) : r.id));
  return nested ? [...retained,...fresh.values()] : [...fresh.values(),...retained];
}

export function mergePhoneHistory<T>(previous: unknown, generated: T): T {
  if (!previous || !generated || typeof previous !== "object" || typeof generated !== "object") return generated;
  const before = previous as Data, incoming = generated as Data;
  const out: Data = {...before,...incoming};
  const links: Links = new Map();
  const shared = new Map<string,Set<string>>();
  for (const pair of [["currentBooks","libraryBooks"],["recentTracks","likedTracks"],["homePosts","myPosts"],
    ["homeNotes","videoNotes","myNotes"],["works","likedVideos","savedVideos"]]) {
    const used = new Set(pair.flatMap(k => rows(before[k]).map(r => r.id)));
    for (const k of pair) shared.set(k,used);
  }
  // Resolve parent IDs before dependent collections, independent of JSON key order.
  const keys = new Set(["albums", ...shared.keys(), ...Object.keys(incoming)]);
  for (const key of keys) {
    if (!Array.isArray(incoming[key]) || !(Object.hasOwn(historyLabels,key) || key === "nativeRefs")) continue;
    out[key] = mergeRows(key,rows(before[key]),rows(incoming[key]),links,shared.get(key));
  }
  if (incoming.liveFeelings) out.liveFeelings = {...before.liveFeelings as Data,...incoming.liveFeelings as Data};
  if (incoming.albums) {
    const changed = new Set(links.get("albums")?.values());
    for (const album of rows(out.albums)) {
      if (changed.has(album.id)) remap(album,links);
    }
  }
  remap(out,links);
  repairLinks(out);
  return out as T;
}

function repairLinks(out: Data, preserveProtected = false, changedSection?: string) {
  const changed = (...sections: string[]) => !changedSection || sections.includes(changedSection);
  if (out.photos && changed("photos","albums")) {
    const photos = rows(out.photos);
    const grouped = new Map<string,Row[]>();
    for (const p of photos) {
      const id = String(p.albumId);
      if (!grouped.has(id)) grouped.set(id,[]);
      grouped.get(id)!.push(p);
    }
    out.albums = rows(out.albums).map(album => {
      if (preserveProtected && !isGeneratedRow(album.id)) return album;
      const items = grouped.get(album.id) ?? [];
      return {...album,count:items.length,coverPhotoId:items.find(p => p.id === album.coverPhotoId)?.id ?? items[0]?.id ?? ""};
    });
    if (!photos.some(p => p.id === out.featuredPhotoId)) out.featuredPhotoId = photos[0]?.id;
  }
  if (out.recentTracks && changed("recentTracks","likedTracks","playlists")) {
    const tracks = new Set([...rows(out.recentTracks), ...rows(out.likedTracks)].map(r=>r.id));
    out.playlists = rows(out.playlists).map(r => preserveProtected && !isGeneratedRow(r.id) ? r : ({...r,trackIds:Array.isArray(r.trackIds) ? r.trackIds.filter(id=>tracks.has(id)) : []}));
    if (!tracks.has(String(out.nowPlayingTrackId))) out.nowPlayingTrackId = tracks.values().next().value;
  }
  if (out.homePosts && changed("homePosts","myPosts","trendingTopics")) {
    const posts = new Set([...rows(out.homePosts),...rows(out.myPosts)].map(r=>r.id));
    out.trendingTopics = rows(out.trendingTopics).map(t=>preserveProtected && !isGeneratedRow(t.id) ? t : ({...t,relatedPostIds:Array.isArray(t.relatedPostIds) ? t.relatedPostIds.filter(id=>posts.has(id)) : []}));
  }
  if (changed("threads") && out.featuredThreadId && !rows(out.threads).some(t=>t.id === out.featuredThreadId)) out.featuredThreadId = rows(out.threads)[0]?.id;
  if (changed("cartItems","savedItems") && out.stats && out.cartItems) out.stats = {...out.stats as Data,cartCount:rows(out.cartItems).filter(row=>row.historicalCartArchive!==true).length,savedCount:rows(out.savedItems).length};
}

type DeletionPlan = {
  section: string;
  list: Row[];
  ids: Set<string>;
  child?: "messages" | "comments";
  parent?: Row;
  nested?: Row[];
  removedBooks?: Set<string>;
};

/** Deletion deliberately does not sanitize an archive. A malformed or
 * duplicate-ID row makes a touched collection ambiguous, so fail closed
 * rather than letting the generic rows() helper drop unrelated records. */
function validDeletionCollection(value: unknown): boolean {
  if (value===undefined) return true;
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const row of value) {
    if (!row || typeof row!=="object" || Array.isArray(row) || typeof row.id!=="string"
      || !row.id.trim() || seen.has(row.id)) return false;
    seen.add(row.id);
  }
  return true;
}

function validDeletionScope(source: Data, section: string): boolean {
  const related = [["albums","photos"],["currentBooks","libraryBooks","highlights","notes"],
    ["recentTracks","likedTracks","playlists"],["homePosts","myPosts","trendingTopics"],
    ["cartItems","savedItems"]].find(group=>group.includes(section)) ?? [section];
  return related.every(key=>validDeletionCollection(source[key]));
}

/** Enumerate only records that may be removed from a single manager scope.
 * Indexed sets let long, paginated lists and selection-all avoid per-row scans. */
export function deletablePhoneItemIds(app: CheckPhoneAppId, data: unknown, section: string,
  scope?: { id: string; child: "messages" | "comments" }): Set<string> {
  const empty = new Set<string>();
  if (app==="assets" || app==="x" || !Object.hasOwn(historyLabels,section) || !data || typeof data!=="object") return empty;
  const source = data as Data;
  if (!validDeletionScope(source,section)) return empty;
  const list = rows(source[section]);
  if (scope) {
    if (!isGeneratedRow(scope.id) || !["messages","comments"].includes(scope.child)) return empty;
    const parent = list.find(r=>r.id===scope.id);
    if (!parent || !validDeletionCollection(parent[scope.child])) return empty;
    const nested = rows(parent[scope.child]);
    const protectedReplies = new Set(nested.filter(r=>!isGeneratedRow(r.id)).map(r=>r.replyToCommentId));
    return new Set(nested.filter(r=>isGeneratedRow(r.id) && !protectedReplies.has(r.id)).map(r=>r.id));
  }
  const blocked = new Set<string>();
  const hasProtected = (value: unknown) => !validDeletionCollection(value) || rows(value).some(r=>!isGeneratedRow(r.id));
  for (const item of list) {
    if (hasProtected(item.messages) || hasProtected(item.comments)) blocked.add(item.id);
  }
  // Removing a generated container must not implicitly remove a real/native
  // child that was subsequently linked to it.
  if (section==="albums" || section==="photos") {
    const protectedAlbums = rows(source.albums).filter(r=>!isGeneratedRow(r.id));
    const protectedAlbumIds = new Set(protectedAlbums.map(r=>r.id));
    const protectedCovers = new Set(protectedAlbums.map(r=>r.coverPhotoId));
    for (const photo of rows(source.photos)) {
      if (section==="albums" && typeof photo.albumId==="string" &&
        (!isGeneratedRow(photo.id) || protectedCovers.has(photo.id))) blocked.add(photo.albumId);
      else if (section==="photos" && (protectedAlbumIds.has(String(photo.albumId)) || protectedCovers.has(photo.id))) blocked.add(photo.id);
    }
  }
  // Keep native relationship records byte-for-byte intact. A generated item
  // may be removed only if that does not invalidate a protected reference.
  if (section==="recentTracks" || section==="likedTracks" || section==="homePosts" || section==="myPosts") {
    const tracks = section==="recentTracks" || section==="likedTracks";
    const other = section==="recentTracks" ? "likedTracks" : section==="likedTracks" ? "recentTracks"
      : section==="homePosts" ? "myPosts" : "homePosts";
    const retained = new Set(rows(source[other]).map(r=>r.id));
    const referenceKey = tracks ? "trackIds" : "relatedPostIds";
    for (const record of rows(source[tracks?"playlists":"trendingTopics"])) {
      if (isGeneratedRow(record.id) || !Array.isArray(record[referenceKey])) continue;
      for (const ref of record[referenceKey]) if (typeof ref==="string" && !retained.has(ref)) blocked.add(ref);
    }
  }
  if (section==="currentBooks" || section==="libraryBooks") {
    const other = section==="currentBooks" ? "libraryBooks" : "currentBooks";
    const retained = new Set(rows(source[other]).map(r=>r.id));
    for (const key of ["highlights","notes"]) for (const item of rows(source[key])) {
      if (!isGeneratedRow(item.id) && typeof item.bookId==="string" && !retained.has(item.bookId)) blocked.add(item.bookId);
    }
  }
  return new Set(list.filter(r=>isGeneratedRow(r.id)&&!blocked.has(r.id)).map(r=>r.id));
}

function deletionPlan(app: CheckPhoneAppId, data: unknown, targets: readonly HistoryTarget[]): DeletionPlan | null {
  if (!targets.length || !data || typeof data !== "object") return null;
  const first = targets[0];
  const {section, child, id} = first;
  if (child && child !== "messages" && child !== "comments") return null;
  // A multi-selection belongs to one category (or one parent's nested list).
  // Reject the entire operation if an invalid or stale target slipped in.
  if (targets.some(t => t.section !== section || t.child !== child || !isGeneratedRow(t.id)
    || (child ? t.id !== id || !t.childId || !isGeneratedRow(t.childId) : !!t.childId))) return null;
  const source = data as Data;
  const list = rows(source[section]);
  const ids = new Set(targets.map(t=>child ? t.childId! : t.id));
  const eligible = deletablePhoneItemIds(app,data,section,child ? {id,child} : undefined);
  if ([...ids].some(k=>!eligible.has(k))) return null;
  if (child) {
    const parent = list.find(r=>r.id===id)!;
    return {section,list,ids,child,parent,nested:rows(parent[child])};
  }
  let removedBooks: Set<string> | undefined;
  if (section==="currentBooks" || section==="libraryBooks") {
    const other = section==="currentBooks" ? "libraryBooks" : "currentBooks";
    const retained = new Set(rows(source[other]).map(r=>r.id));
    removedBooks = new Set([...ids].filter(k=>!retained.has(k)));
  }
  return {section,list,ids,removedBooks};
}

export function canDeletePhoneItem<T>(app: CheckPhoneAppId, data:T, target:HistoryTarget): boolean {
  return !!deletionPlan(app,data,[target]);
}

/** Apply all validated targets to one copy, then repair relationships once.
 * Invalid, mixed-scope or protected selections return the original payload. */
export function deletePhoneItems<T>(app: CheckPhoneAppId, data:T, targets:readonly HistoryTarget[]): T {
  const plan = deletionPlan(app,data,targets);
  if (!plan) return data;
  const {section,list,ids,child,parent,nested,removedBooks} = plan;
  const out = {...data} as Data;
  if (child && parent && nested) {
    const left = nested.filter(r=>!ids.has(r.id)).map(r=>typeof r.replyToCommentId === "string" && ids.has(r.replyToCommentId)
      ? {...r,replyToCommentId:undefined,replyTo:undefined} : r);
    const updated: Row = {...parent,[child]:left};
    if (child==="messages" && ("preview" in parent || "timeLabel" in parent)) {
      const last = left.at(-1);
      updated.preview = last?.text ?? "";
      updated.timeLabel = last?.timeLabel ?? "";
    } else if (typeof parent.commentCount==="number") updated.commentCount = Math.max(0,parent.commentCount-(nested.length-left.length));
    else if (parent.commentCountLabel) updated.commentCountLabel = String(left.length);
    out[section] = list.map(r=>r===parent ? updated : r);
  } else {
    out[section] = list.filter(r=>!ids.has(r.id));
    if (section==="albums") out.photos = rows(out.photos).filter(r=>typeof r.albumId !== "string" || !ids.has(r.albumId));
    if (removedBooks?.size) {
      for (const key of ["highlights","notes"]) out[key] = rows(out[key]).filter(r=>typeof r.bookId !== "string" || !removedBooks.has(r.bookId));
    }
  }
  repairLinks(out,true,section);
  return out as T;
}

export function deletePhoneItem<T>(app: CheckPhoneAppId, data:T, target:HistoryTarget): T {
  return deletePhoneItems(app,data,[target]);
}

// Search locally. A match only supplies context, never schedules a follow-up.
export function relevantPhoneHistory(context: string, sources: { label: string; payload: unknown }[]) {
  if (!context.trim() || !sources.length) return "";
  const recent = context.slice(-8000).normalize("NFKC").toLowerCase();
  const terms = new Set(recent.match(/[a-z0-9]{3,}/g));
  const pairs = new Set(Array.from(recent.matchAll(/(?=(\p{Script=Han}{2}))/gu), m => m[1]));
  const score = (value: string) => {
    const text = value.normalize("NFKC").toLowerCase();
    const hits = new Set<string>();
    for (const m of text.matchAll(/(?=(\p{Script=Han}{2}))|[a-z0-9]{3,}/gu)) {
      if (m[1] ? pairs.has(m[1]) : terms.has(m[0])) hits.add(m[1] || m[0]);
    }
    return hits.size;
  };
  const limit = Math.floor(4500 / sources.length);
  const sections: string[] = [];
  for (const { label, payload } of sources) {
    if (!payload || typeof payload !== "object") continue;
    const best: { rank: number; line: string }[] = [];
    for (const [key, list] of Object.entries(payload)) {
      if (!Object.hasOwn(historyLabels,key)) continue;
      for (const row of rows(list)) {
        if (!isGeneratedRow(row.id)) continue;
        const name = [row.name, row.sender, row.shopName, row.merchantLabel, row.subject, row.title, row.author, row.authorLabel, row.authorName].filter(Boolean).join(" ");
        const items = Array.isArray(row.items) ? row.items.map(i => i?.name || i?.title).join("、") : "";
        const tail = [...rows(row.messages), ...rows(row.comments)].filter(r => isGeneratedRow(r.id)).slice(-2)
          .map(r => [r.authorName || r.authorLabel, r.text || r.body].filter(Boolean).join(" ")).join(" / ");
        const detail = [items, row.body, row.caption, row.summary, row.description, tail || row.preview].filter(Boolean).join(" ").slice(-320);
        const rank = score(name) * 2 + score(detail);
        if (rank < 2 || (best.length === 3 && rank <= best[2].rank)) continue;
        const state = [row.timeLabel, row.createdAt, row.totalLabel, row.amount, row.statusLabel, row.status, row.progressLabel].filter(Boolean);
        const line = [historyLabels[key], name, ...state, detail].filter(Boolean).join(" · ").replace(/\s+/g," ").slice(0, Math.min(limit, 360));
        best.push({ rank, line });
        best.sort((a,b) => b.rank - a.rank);
        if (best.length > 3) best.pop();
      }
    }
    if (best.length) sections.push(label + "\n" + best.map(item => item.line).join("\n").slice(0,limit));
  }
  return sections.join("\n");
}
