import type { CheckPhoneAppId } from "./checkphone-config";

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
  return !!id && !/^(?:real_|native[:_-]|sms:|shared:|play:|reconcile:)/.test(id);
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
  return JSON.stringify(parts.some(Boolean) ? parts : row);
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
// retaining its stable ID. Keep the record and display date, but never use the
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

function repairLinks(out: Data) {
  if (out.photos) {
    const photos = rows(out.photos);
    const grouped = new Map<string,Row[]>();
    for (const p of photos) {
      const id = String(p.albumId);
      if (!grouped.has(id)) grouped.set(id,[]);
      grouped.get(id)!.push(p);
    }
    out.albums = rows(out.albums).map(album => {
      const items = grouped.get(album.id) ?? [];
      return {...album,count:items.length,coverPhotoId:items.find(p => p.id === album.coverPhotoId)?.id ?? items[0]?.id ?? ""};
    });
    if (!photos.some(p => p.id === out.featuredPhotoId)) out.featuredPhotoId = photos[0]?.id;
  }
  if (out.recentTracks) {
    const tracks = new Set([...rows(out.recentTracks), ...rows(out.likedTracks)].map(r=>r.id));
    out.playlists = rows(out.playlists).map(r => ({...r,trackIds:Array.isArray(r.trackIds) ? r.trackIds.filter(id=>tracks.has(id)) : []}));
    if (!tracks.has(String(out.nowPlayingTrackId))) out.nowPlayingTrackId = tracks.values().next().value;
  }
  if (out.homePosts) {
    const posts = new Set([...rows(out.homePosts),...rows(out.myPosts)].map(r=>r.id));
    out.trendingTopics = rows(out.trendingTopics).map(t=>({...t,relatedPostIds:Array.isArray(t.relatedPostIds) ? t.relatedPostIds.filter(id=>posts.has(id)) : []}));
  }
  if (out.featuredThreadId && !rows(out.threads).some(t=>t.id === out.featuredThreadId)) out.featuredThreadId = rows(out.threads)[0]?.id;
  if (out.stats && out.cartItems) out.stats = {...out.stats as Data,cartCount:rows(out.cartItems).length,savedCount:rows(out.savedItems).length};
}

export function deletePhoneItem<T>(app: CheckPhoneAppId, data:T, target:HistoryTarget): T {
  const {section,id,child,childId} = target;
  if (app === "assets" || app === "x" || !Object.hasOwn(historyLabels,section) || !isGeneratedRow(id)) return data;
  const out = {...data} as Data;
  const list = rows(out[section]);
  const item = list.find(r=>r.id === id);
  if (!item) return data;
  if (child) {
    if (!childId || !isGeneratedRow(childId)) return data;
    const nested = rows(item[child]);
    if (!nested.some(r=>r.id===childId)) return data;
    const left = nested.filter(r=>r.id!==childId).map(r=>r.replyToCommentId===childId ? {...r,replyToCommentId:undefined,replyTo:undefined} : r);
    const updated: Row = {...item,[child]:left};
    if (child==="messages" && ("preview" in item || "timeLabel" in item)) {
      const last = left.at(-1);
      updated.preview = last?.text ?? "";
      updated.timeLabel = last?.timeLabel ?? "";
    } else if (typeof item.commentCount==="number") updated.commentCount = Math.max(0,item.commentCount-1);
    else if (item.commentCountLabel) updated.commentCountLabel = String(left.length);
    out[section] = list.map(r=>r===item ? updated : r);
  } else {
    out[section] = list.filter(r=>r!==item);
    if (section==="albums") out.photos = rows(out.photos).filter(r=>r.albumId!==id);
    if (section==="currentBooks" || section==="libraryBooks") {
      if (![...rows(out.currentBooks),...rows(out.libraryBooks)].some(r=>r.id===id)) {
        for (const key of ["highlights","notes"]) out[key] = rows(out[key]).filter(r=>r.bookId!==id);
      }
    }
  }
  repairLinks(out);
  return out as T;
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
