import type { CheckPhoneAppId } from "../checkphone-config";
import { sha256BlobHex, sha256TextHex } from "../sha256-stream";

export const CHECKPHONE_DB = "AiPhoneCheckPhoneDB";
export const CHECKPHONE_SNAPSHOTS = "snapshots";

// Only these known storage collections can be merged. Unknown fields are kept
// on the local snapshot, not recursively combined or silently overwritten.
const APP_ROWS: Record<CheckPhoneAppId, readonly string[]> = {
  phone: ["recents", "contacts", "voicemails"],
  messages: ["threads"],
  browser: ["history", "bookmarks"],
  photos: ["albums", "photos"],
  chat: ["conversations", "groups", "momentsFeed", "contacts"],
  shopping: ["recentlyViewed", "recommendations", "savedItems", "cartItems", "orders"],
  assets: ["accounts", "activities"],
  notes: ["notes"],
  reading: ["currentBooks", "libraryBooks", "highlights", "notes"],
  xiaohongshu: ["homeNotes", "videoNotes", "myNotes", "messageThreads"],
  takeout: ["orders"],
  weibo: ["homePosts", "myPosts", "trendingTopics", "messageThreads"],
  douyin: ["works", "savedVideos", "likedVideos"],
  email: ["emails"],
  music: ["recentTracks", "likedTracks", "playlists"],
  x: ["posts", "replies", "media", "likes"],
  reddit: ["posts", "comments"],
  youtube: ["nativeRefs", "watchHistory", "watchLater", "likedVideos"],
  bilibili: ["watchHistory", "favorites"],
  instagram: ["highlights", "posts"],
  telegram: ["threads"],
  steam: ["recentlyPlayed", "wishlist", "library"],
  douban: ["activities", "myGroups", "repliedTopics", "publishedTopics"],
};

type Data = Record<string, unknown>;
type Snapshot = Data & { id: string; characterId: string; appId: CheckPhoneAppId; payload: Data };
type LinkMaps = Map<string, Map<string, string>>;
const ALIAS = /(?:~backup-(?:[a-f0-9]{20}|\d+)(?:-\d+)?)+$/;
const IMPORTED_ID = /~backup-[a-f0-9]{20}(?:~backup-\d+)*$/;
const CHILD_COLLECTIONS = ["messages", "comments"] as const;

type SharedRows = { used: Set<string>; owners: Map<string, { source: Data; target: string }> };
type Origins = WeakMap<Data, string>;

function record(value: unknown): value is Data {
  if (!value || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function rows(value: unknown): Data[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(record)) throw new Error("查手机存档列表格式无效，保留本机内容");
  return value;
}

// Validate all known collection scopes before *any* import mode writes.
// Native video references may repeat an ID in distinct sections; ordinary
// records must be unique inside their own list, including nested comments.
function validateRows(section: string, collection: Data[]): void {
  const seen = new Set<string>();
  for (const row of collection) {
    const id = row.id;
    if (section === "nativeRefs" && (typeof id !== "string" || !id.trim() ||
        !["history","watchLater","likedVideos"].includes(String(row.section)))) {
      throw new Error("查手机备份的作品引用不完整，保留本机内容");
    }
    // Older snapshots may omit an ID; preserve that compatibility explicitly.
    if (id !== undefined && id !== null && typeof id !== "string")
      throw new Error("查手机备份记录 ID 格式无效，保留本机内容");
    if (typeof id === "string" && id.trim()) {
      const domain = section === "nativeRefs" ? `${id}:${row.section}` : id;
      if (seen.has(domain)) throw new Error("查手机备份同一区域有重复 ID，保留本机内容");
      seen.add(domain);
    }
    for (const child of CHILD_COLLECTIONS) if (Object.hasOwn(row,child)) validateRows(child,rows(row[child]));
  }
}

// Only archives with missing IDs need row fingerprints during explicit
// overwrite. Normal merge already fingerprints rows to support stable aliases.
export function hasLegacyCheckPhoneIds(snapshot: Snapshot): boolean {
  const missing = (collection: Data[]): boolean => collection.some(row =>
    typeof row.id !== "string" || !row.id.trim() ||
    CHILD_COLLECTIONS.some(child => Object.hasOwn(row,child) && missing(rows(row[child]))));
  return APP_ROWS[snapshot.appId].some(section => missing(rows(snapshot.payload[section])));
}

// Direct restore / first import needs the same legacy-ID recovery as merge,
// without otherwise merging or changing valid archive data. Keep the original
// row fingerprint in the existing alias format, so replay after a local edit
// can recognize the exact archived row rather than create a second copy.
export function withLegacyCheckPhoneIds(snapshot: Snapshot, origins?: Origins): Snapshot {
  function assign(section:string,collection:Data[]): Data[] {
    const used = new Set(collection.flatMap(row=>typeof row.id==="string" && row.id.trim() ? [row.id] : []));
    let changed=false;
    const next=collection.map((row,index)=>{
      let out=row;
      if (typeof row.id!=="string" || !row.id.trim()) {
        const base=`legacy-${section}-${index+1}`;
        const provenance=origins?.get(row);
        const preferred=provenance ? `${base}~backup-${provenance}` : base;
        let id=preferred,suffix=0;
        while(used.has(id))id=`${preferred}~backup-${++suffix}`;
        used.add(id);
        out={...row,id};
      }
      for(const child of CHILD_COLLECTIONS) if(Object.hasOwn(row,child)) {
        const before=rows(row[child]),after=assign(child,before);
        if(after!==before)out={...out,[child]:after};
      }
      if(out!==row)changed=true;
      return out;
    });
    return changed?next:collection;
  }
  let payload=snapshot.payload;
  for (const section of APP_ROWS[snapshot.appId]) if(Object.hasOwn(payload,section)) {
    const before=rows(payload[section]),after=assign(section,before);
    if(after!==before)payload={...payload,[section]:after};
  }
  return payload===snapshot.payload?snapshot:{...snapshot,payload};
}

function validateVerifiedContactRemarks(value: unknown): void {
  const seen = new Set<string>();
  for (const row of rows(value)) {
    if (typeof row.key !== "string" || !row.key || typeof row.note !== "string" || !row.note.trim() || seen.has(row.key)) {
      throw new Error("查手机通讯录备注格式无效或身份重复，保留本机内容");
    }
    // Identity eligibility is checked when projecting live contacts; backup
    // validation only checks the stored identity key structure, not today's account.
    let identity: unknown;
    try { identity = JSON.parse(row.key); } catch { /* reject below */ }
    if (!Array.isArray(identity) || identity.some(part => typeof part !== "string") || JSON.stringify(identity) !== row.key ||
        !(identity[0] === "user" && identity.length === 3 && identity[1] && identity[2] ||
          identity[0] === "character" && identity.length === 4 && identity[1] && (!!identity[2] === !!identity[3]))) {
      throw new Error("查手机通讯录备注身份键无效，保留本机内容");
    }
    seen.add(row.key);
  }
}

export function validateCheckPhoneSnapshot(key: unknown, value: unknown): asserts value is Snapshot {
  if (!record(value) || typeof value.characterId !== "string" || !value.characterId
    || typeof value.appId !== "string" || !Object.hasOwn(APP_ROWS, value.appId)
    || typeof value.id !== "string" || key !== value.id || value.id !== `${value.characterId}:${value.appId}`
    || !record(value.payload)) throw new Error("查手机快照的角色、应用或数据无法匹配，未导入该快照");
  const known = APP_ROWS[value.appId as CheckPhoneAppId].filter(section => Object.hasOwn(value.payload as Data, section));
  if (!known.length) throw new Error("这份查手机快照的应用数据格式未识别，未导入该快照");
  for (const section of known) validateRows(section,rows((value.payload as Data)[section]));
  if (value.appId === "chat" && Object.hasOwn(value.payload, "verifiedContactNotes")) validateVerifiedContactRemarks(value.payload.verifiedContactNotes);
}

/** Fingerprint each actual backup row, not its entire app snapshot. Run before
 * the IndexedDB transaction, so a changed sibling or re-export cannot rename
 * an already imported object. No whole-archive receipt suppresses restoration. */
export async function prepareCheckPhoneOrigins(snapshot: Snapshot): Promise<Origins> {
  const origins: Origins = new WeakMap();
  const digests = new WeakMap<Data, Promise<string>>();
  const blobs = new WeakMap<Blob, Promise<string>>();
  const canonical = async (value: unknown): Promise<unknown> => {
    if (Array.isArray(value)) {
      const entries: unknown[] = [];
      for (const item of value) entries.push(await canonical(item));
      return entries;
    }
    if (record(value)) {
      const entries: Array<[string, unknown]> = [];
      for (const key of Object.keys(value).sort()) entries.push([key, await canonical(value[key])]);
      return Object.fromEntries(entries);
    }
    if (value instanceof Blob) {
      let digest = blobs.get(value);
      if (!digest) { digest = sha256BlobHex(value); blobs.set(value, digest); }
      return { media: await digest, type: value.type };
    }
    return value;
  };
  const digestRow = (row: Data): Promise<string> => {
    let digest = digests.get(row);
    if (!digest) { digest = canonical(row).then(value => sha256TextHex(JSON.stringify(value))); digests.set(row, digest); }
    return digest;
  };
  const photos = new Map<unknown, Data[]>();
  if (snapshot.appId === "photos") for (const photo of rows(snapshot.payload.photos)) {
    const grouped = photos.get(photo.albumId) ?? [];
    grouped.push(photo);
    photos.set(photo.albumId, grouped);
  }
  const visit = async (section: string, collection: Data[]) => {
    const byId = section === "comments" ? new Map(collection.filter(row => typeof row.id === "string").map(row => [row.id, row])) : undefined;
    for (const row of collection) {
      const body = await digestRow(row);
      let context: string[] | undefined;
      if (section === "albums") {
        context = [];
        for (const photo of photos.get(row.id) ?? []) context.push(await digestRow(photo));
        context.sort();
      } else if (byId && row.replyToCommentId) {
        const target = byId.get(row.replyToCommentId);
        if (target) context = [await digestRow(target)];
      }
      const source = context?.length ? await sha256TextHex(JSON.stringify([body, context])) : body;
      origins.set(row, source.slice(0, 20));
      for (const child of CHILD_COLLECTIONS) if (Object.hasOwn(row, child)) await visit(child, rows(row[child]));
    }
  };
  for (const section of APP_ROWS[snapshot.appId]) await visit(section, rows(snapshot.payload[section]));
  return origins;
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!record(a) || !record(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function sameRow(a: Data, b: Data, ignore: readonly string[] = []): boolean {
  const skip = new Set(["id", ...ignore]);
  const keys = Object.keys(a).filter(key => !skip.has(key));
  return keys.length === Object.keys(b).filter(key => !skip.has(key)).length
    && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function fillMissing(local: Data, archive: Data): Data {
  const extras = Object.fromEntries(Object.entries(archive).filter(([key]) => !Object.hasOwn(local, key)));
  return Object.keys(extras).length ? { ...local, ...extras } : local;
}

/** Contact remarks are metadata keyed by the exact verified identity tuple,
 * not generated conversation rows. Preserve a local value on conflict, and
 * never infer identity from a display name or current account during import. */
function mergeVerifiedContactRemarkRows(local: unknown, archive: unknown): unknown[] {
  const result = new Map<string, Data>();
  for (const value of [local, archive]) {
    if (!Array.isArray(value)) continue;
    for (const row of value) {
      if (!record(row) || typeof row.key !== "string") continue;
      if (!result.has(row.key)) result.set(row.key, row);
    }
  }
  return [...result.values()];
}

function sameFields(a: Data, b: Data, keys: readonly string[]): boolean {
  return keys.length > 0 && keys.every(key => typeof a[key] === "string" && a[key] !== "" && a[key] === b[key]);
}

// A reused numerical ID or a display name alone is not a thread identity.
// Prefer stable native/handle identity, else require overlapping message data.
function sameContainer(section: string, a: Data, b: Data): boolean {
  if (section === "accounts") return sameFields(a, b, ["kind", "title", "bankLabel", "maskedNumber"]);
  if (section === "currentBooks" || section === "libraryBooks") return sameFields(a, b, ["title", "author"]);
  if (section === "recentTracks" || section === "likedTracks") return sameFields(a, b, ["title", "artist", "albumTitle"]);
  if (section === "nativeRefs") return a.id === b.id && typeof a.section === "string" && a.section === b.section;
  if (!["threads", "messageThreads", "conversations", "groups"].includes(section)) {
    // A post may gain comments/likes between exports. Require exact body/author
    // identity, never title-only or a guessed generic recursive merge.
    const text = Object.hasOwn(a, "body") ? "body" : Object.hasOwn(a, "caption") ? "caption" : "";
    const sender = Object.hasOwn(a, "authorName") ? "authorName" : "authorLabel";
    return !!text && Array.isArray(a.comments) && Array.isArray(b.comments)
      && sameFields(a, b, [text, sender]) && (!a.createdAt || a.createdAt === b.createdAt);
  }
  const display = section === "conversations" || section === "groups" || section === "messageThreads" ? "name"
    : Object.hasOwn(a, "sender") ? "sender" : "title";
  if (!sameFields(a, b, [display]) || a.kind !== b.kind || a.type !== b.type) return false;
  if (["avatarPersonId", "handle"].some(key => a[key] && b[key] && a[key] !== b[key])) return false;
  if (sameFields(a, b, ["avatarPersonId"]) || sameFields(a, b, ["handle"])) return true;
  if (typeof a.id === "string" && /^(?:real_|native[:_-]|sms:|shared:)/.test(a.id) && a.id === b.id) return true;
  const before = rows(a.messages);
  return rows(b.messages).some(incoming => before.some(item => item.id === incoming.id && sameRow(item, incoming)));
}

const REFERENCES: Record<string, readonly string[]> = {
  albumId: ["albums"],
  accountId: ["accounts"],
  bookId: ["currentBooks", "libraryBooks"],
  featuredPhotoId: ["photos"],
  featuredThreadId: ["threads"],
  nowPlayingTrackId: ["recentTracks", "likedTracks"],
  trackIds: ["recentTracks", "likedTracks"],
  relatedPostIds: ["homePosts", "myPosts"],
};

function remap(row: Data, field: string, links: LinkMaps, sections: readonly string[] = REFERENCES[field] || []): void {
  const lookup = (id: unknown) => {
    if (typeof id !== "string") return id;
    const matches = new Set(sections.flatMap(section => {
      const value = links.get(section)?.get(id);
      return value ? [value] : [];
    }));
    if (matches.size > 1) throw new Error("查手机存档有无法确定归属的关联记录，保留本机内容");
    return matches.values().next().value ?? id;
  };
  if (Object.hasOwn(row, field)) row[field] = Array.isArray(row[field]) ? row[field].map(lookup) : lookup(row[field]);
}

function mergeCollection(
  section: string, local: Data[], archive: Data[], allLinks: LinkMaps,
  queuedCovers: Data[] = [], shared?: SharedRows,
  sameAlbum?: (left: Data, right: Data) => boolean,
  archiveIsOlder = false,
  origins?: Origins,
): Data[] {
  const localIds = new Set(local.map(row => row.id).filter((id): id is string => typeof id === "string"));
  const used = shared?.used ?? new Set(localIds);
  const aliases = new Map<string, Data[]>();
  const offsets = new Map<Data, number>();
  const next = [...local];
  for (const [index, row] of local.entries()) {
    offsets.set(row, index);
    const original = typeof row.id === "string" ? row.id.replace(ALIAS, "") : "";
    const group = aliases.get(original) ?? [];
    group.push(row);
    aliases.set(original, group);
  }
  const adopted = new Set<Data>();
  const appended: Data[] = [];
  const archiveOrder: Array<Data | number> = [];
  const map = new Map<string, string>();
  allLinks.set(section, map);
  // Missing-ID aliases must never take a legitimate ID supplied by a later
  // row of this same archive, even before that row has been processed.
  const archiveValidIds = new Set(archive.flatMap(row =>
    typeof row.id === "string" && row.id.trim() ? [row.id] : []));
  const commentRows = section === "comments" ? new Map(archive.filter(row => typeof row.id === "string").map(row => [row.id, row])) : undefined;
  const aliasOf = (base: string, row: Data) => {
    const provenance = origins?.get(row);
    return provenance ? `${base}~backup-${provenance}` : undefined;
  };
  const provenAlias = (id: unknown, base: string, alias: string | undefined) =>
    typeof id === "string" && (id === base && IMPORTED_ID.test(base) || !!alias
      && (id === alias || id.startsWith(alias) && /^(?:~backup-\d+)+$/.test(id.slice(alias.length))));
  const resolvedCommentTarget = (id: unknown): unknown => {
    if (typeof id !== "string") return id;
    if (map.has(id)) return map.get(id);
    const target = commentRows?.get(id);
    if (!target) return undefined; // Never link a stub to an unrelated local ID.
    const exact = (aliases.get(id.replace(ALIAS, "")) ?? []).filter(candidate =>
      provenAlias(candidate.id, id, aliasOf(id, target)) || sameRow(candidate, target));
    // A forward reference can be matched only to a uniquely established
    // target. Otherwise append separately and remap after all target IDs exist.
    return exact.length === 1 ? exact[0].id : undefined;
  };
  for (const [archiveIndex, source] of archive.entries()) {
    const oldId = typeof source.id === "string" && source.id.trim() ? source.id : "";
    const nativeRef = section === "nativeRefs";
    const incoming = { ...source };
    for (const field of Object.keys(REFERENCES)) remap(incoming, field, allLinks);
    // The same exact backup can recover a deliberately removed row, while
    // an already imported alias with later local edits remains the local row.
    // This is row identity, not a whole-archive "already imported" shortcut.
    const base = oldId || `legacy-${section}-${archiveIndex + 1}`;
    const alias = aliasOf(base, source);
    const candidates = (aliases.get(base.replace(ALIAS, "")) ?? []).filter(row =>
      !!oldId || typeof row.id !== "string" || !archiveValidIds.has(row.id));
    const sameCommentTarget = (row: Data) => {
      const ref = incoming.replyToCommentId;
      const target = resolvedCommentTarget(ref);
      return !(typeof ref === "string" && commentRows?.has(ref) && target === undefined) && target === row.replyToCommentId;
    };
    const sameLinks = (row: Data) => (section !== "comments" || sameCommentTarget(row))
      && Object.keys(REFERENCES).every(field => !Object.hasOwn(incoming, field) || same(row[field], incoming[field]));
    const replay = !nativeRef ? candidates.find(row => provenAlias(row.id, base, alias) && !adopted.has(row) && sameLinks(row)) : undefined;
    const prior = replay || candidates.find(row => {
      if (adopted.has(row)) return false;
      if (nativeRef) return sameContainer(section, row, incoming);
      if (section === "comments") return sameCommentTarget(row) && sameRow(row, incoming, ["replyToCommentId"]);
      if (section === "albums") return sameAlbum?.(row, source) ?? false;
      return sameRow(row, incoming) || sameContainer(section, row, incoming);
    });
    if (prior) {
      adopted.add(prior);
      archiveOrder.push(offsets.get(prior)!);
      if (oldId && typeof prior.id === "string") {
        map.set(oldId, prior.id);
        if (shared && !shared.owners.has(oldId)) shared.owners.set(oldId, { source, target: prior.id });
      }
      // Keep native-reference state and current balance/previews exactly;
      // only add missing properties or new nested messages/comments.
      const additions: Data = { ...incoming, id: prior.id };
      if (section === "comments" && typeof incoming.replyToCommentId === "string") {
        const target = resolvedCommentTarget(incoming.replyToCommentId);
        if (target === undefined) delete additions.replyToCommentId;
        else additions.replyToCommentId = target;
      }
      let combined = fillMissing(prior, additions);
      for (const child of CHILD_COLLECTIONS) {
        if (!Object.hasOwn(source, child)) continue;
        const before = rows(prior[child]);
        const children = mergeCollection(child, before, rows(incoming[child]), new Map(), [], undefined, undefined, archiveIsOlder, origins);
        if (!Object.hasOwn(prior, child) || !children.every((row, i) => row === before[i]) || children.length !== before.length) {
          combined = { ...combined, [child]: children };
        }
      }
      if (section === "albums" && !Object.hasOwn(prior, "coverPhotoId") && Object.hasOwn(source, "coverPhotoId")) {
        queuedCovers.push(combined);
      }
      next[offsets.get(prior)!] = combined;
      continue;
    }
    // A missing ID has no stable archive identity of its own. Use the
    // content-derived alias even when its positional base is not occupied.
    // Existing, valid IDs keep their prior resolution path unchanged.
    let id = oldId ? base : alias ?? base;
    const sameShared = oldId && shared?.owners.get(oldId);
    if (sameShared && !localIds.has(sameShared.target) && sameContainer(section, sameShared.source, source)) {
      id = sameShared.target;
    }
    if (!nativeRef) {
      let suffix = 0;
      const reusableShared = sameShared && id === sameShared.target && !localIds.has(id) && sameContainer(section, sameShared.source, source);
      const occupied = (candidate: string) => used.has(candidate) || (!oldId && archiveValidIds.has(candidate));
      if (!reusableShared && occupied(id)) {
        id = alias ?? `${base}~backup-${++suffix}`;
        while (occupied(id)) id = `${alias ?? base}~backup-${++suffix}`;
      }
      used.add(id);
      localIds.add(id);
    }
    if (oldId) {
      map.set(oldId, id);
      if (shared && !shared.owners.has(oldId)) shared.owners.set(oldId, { source, target: id });
    }
    incoming.id = id;
    if (section === "albums") queuedCovers.push(incoming);
    for (const child of CHILD_COLLECTIONS) {
      if (Object.hasOwn(incoming, child)) incoming[child] = mergeCollection(child, [], rows(incoming[child]), new Map(), [], undefined, undefined, archiveIsOlder, origins);
    }
    appended.push(incoming);
    archiveOrder.push(incoming);
  }
  if (section === "comments") for (const item of appended) {
    if (typeof item.replyToCommentId === "string" && !map.has(item.replyToCommentId)) delete item.replyToCommentId;
    else remap(item, "replyToCommentId", allLinks, ["comments"]);
  }
  if (section !== "messages" && section !== "comments") return [...next, ...appended];
  const anchors = archiveOrder.filter((entry): entry is number => typeof entry === "number");
  if (!anchors.length || anchors.some((entry, index) => index > 0 && entry <= anchors[index - 1])) {
    return archiveIsOlder ? [...appended, ...next] : [...next, ...appended];
  }
  const woven: Data[] = [];
  const waiting: Data[] = [];
  let cursor = 0;
  for (const entry of archiveOrder) {
    if (typeof entry !== "number") waiting.push(entry);
    else {
      woven.push(...next.slice(cursor, entry), ...waiting, next[entry]);
      waiting.length = 0;
      cursor = entry + 1;
    }
  }
  // Shared anchors preserve both sequences. Unanchored tail uses the date
  // of each snapshot, never a relative UI label such as “昨天” or “18:00”.
  return archiveIsOlder ? [...woven, ...waiting, ...next.slice(cursor)] : [...woven, ...next.slice(cursor), ...waiting];
}

export function mergeCheckPhoneSnapshot(key: unknown, local: unknown, archive: unknown, origins?: Origins): Snapshot | undefined {
  validateCheckPhoneSnapshot(key, local);
  validateCheckPhoneSnapshot(key, archive);
  if (local.characterId !== archive.characterId || local.appId !== archive.appId) throw new Error("查手机快照归属不一致");
  const before = local.payload;
  const incoming = archive.payload;
  const links: LinkMaps = new Map();
  const queuedCovers: Data[] = [];
  const payload = fillMissing(before, incoming);
  const out = { ...payload };
  if (local.appId === "chat" && Object.hasOwn(incoming, "verifiedContactNotes")) {
    out.verifiedContactNotes = mergeVerifiedContactRemarkRows(before.verifiedContactNotes, incoming.verifiedContactNotes);
  }
  const sharedSections = (local.appId === "reading") ? ["currentBooks", "libraryBooks"]
    : local.appId === "music" ? ["recentTracks", "likedTracks"]
    : local.appId === "weibo" ? ["homePosts", "myPosts"] : [];
  const shared: SharedRows = {
    used: new Set(sharedSections.flatMap(section => rows(before[section]).flatMap(row => typeof row.id === "string" ? [row.id] : []))),
    owners: new Map(),
  };
  const photoGroup = (value: unknown) => {
    const map = new Map<unknown, Data[]>();
    for (const photo of rows(value)) {
      const group = map.get(photo.albumId) ?? [];
      group.push(photo);
      map.set(photo.albumId, group);
    }
    return map;
  };
  const localPhotos = local.appId === "photos" ? photoGroup(before.photos) : undefined;
  const archivePhotos = local.appId === "photos" ? photoGroup(incoming.photos) : undefined;
  const completeAlbums = new Set<unknown>();
  const archiveDate = Date.parse(String(archive.updatedAt ?? archive.generatedAt ?? ""));
  const localDate = Date.parse(String(local.updatedAt ?? local.generatedAt ?? ""));
  const archiveIsOlder = Number.isFinite(archiveDate) && Number.isFinite(localDate) && archiveDate <= localDate;
  const sameAlbum = (a: Data, b: Data): boolean => {
    const currentPhotos = localPhotos?.get(a.id) ?? [];
    const oldPhotos = archivePhotos?.get(b.id) ?? [];
    const overlap = oldPhotos.some(photo => currentPhotos.some(localPhoto =>
      localPhoto.id === photo.id && sameRow(localPhoto, photo, ["albumId"])));
    if (overlap && sameFields(a, b, ["title"])) {
      if (a.count === currentPhotos.length && b.count === oldPhotos.length) completeAlbums.add(a.id);
      return true;
    }
    return !currentPhotos.length && !oldPhotos.length && sameRow(a, b);
  };
  for (const section of APP_ROWS[local.appId]) {
    if (!Object.hasOwn(incoming, section)) continue;
    out[section] = mergeCollection(section, rows(before[section]), rows(incoming[section]), links, queuedCovers,
      sharedSections.includes(section) ? shared : undefined, sameAlbum, archiveIsOlder, origins);
  }
  for (const entry of queuedCovers) remap(entry, "coverPhotoId", links, ["photos"]);
  if (completeAlbums.size) {
    const combined = photoGroup(out.photos);
    out.albums = rows(out.albums).map(album => completeAlbums.has(album.id) ? { ...album, count: combined.get(album.id)?.length ?? 0 } : album);
  }
  for (const field of Object.keys(REFERENCES)) if (!Object.hasOwn(before, field)) remap(out, field, links);
  if (record(before.liveFeelings) && record(incoming.liveFeelings)) out.liveFeelings = fillMissing(before.liveFeelings, incoming.liveFeelings);
  return same(before, out) ? undefined : { ...local, payload: out };
}

// These are backed up for explicit restores. Merge must not re-arm an old
// inspection request, reopen a visit, redisclose a password or replay a share.
const CHECKPHONE_CONTROL_KEYS = new Set([
  "checkphone-settings", "rabbit_phone_access_v1", "rabbit_hidden_chats_v1",
  "rabbit_inspection_permissions_v1", "rabbit_inspection_requests_v1",
  "rabbit_phone_visits_v1", "rabbit_phone_play_v1", "rabbit_phone_reconcile_v1",
  "rabbit_reverse_phone_v1", "rabbit_secret_inspections_v1",
  "rabbit_browser_shares_v1", "rabbit_reverse_thought_position_v1",
]);

export function keepCheckPhoneControlOnMerge(key: string, existing: string | null): boolean {
  // Default/absent permissions and operation state are current state too.
  return CHECKPHONE_CONTROL_KEYS.has(key) && (existing !== null || key.startsWith("rabbit_"))
    || existing !== null && (key.startsWith("ai_phone_checkphone_app_selection_")
      || key.startsWith("ai_phone_checkphone_unread_") || key.startsWith("checkphone:xiaohongshu:readThreads"));
}
