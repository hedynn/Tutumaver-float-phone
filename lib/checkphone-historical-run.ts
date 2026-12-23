import type { MemoryEntry } from "./memory-types";
import type { CheckPhoneAppId, CheckPhoneBilibiliPayload, CheckPhoneYoutubePayload, CheckPhoneSteamPayload, CheckPhoneReadingPayload, CheckPhoneMusicPayload, CheckPhoneDouyinPayload, CheckPhoneInstagramPayload, CheckPhoneXiaohongshuPayload, CheckPhoneWeiboPayload, CheckPhoneEmailPayload, CheckPhoneShoppingPayload, CheckPhoneBrowserPayload, CheckPhoneNotesPayload, CheckPhonePhotosPayload, CheckPhoneRedditPayload, CheckPhoneDoubanPayload, CheckPhoneSnapshot } from "./checkphone-config";

export type CheckPhoneHistoricalPeriod = { start: string; end: string };
export const historicalPhoneSections = {
  notes:"备忘录", browser:"浏览历史（不输出收藏，不填写模拟网址）", photos:"有日期的相册照片", reddit:"本地模拟帖子和评论", douban:"豆瓣广播",
  bilibili:"观看历史和收藏", youtube:"仅本地模拟观看记录，不关联实际作品、直播或频道",
  steam:"最近在玩里的游玩痕迹，不更新游戏库或愿望单", reading:"带日期的读书笔记和关联书目",
  music:"那阵子的曲目、播放列表，不改变正在播放的歌曲",
  douyin:"本地模拟作品、收藏和喜欢", instagram:"本地模拟帖子",
  xiaohongshu:"本地模拟首页、视频或我的笔记，不写私信、粉丝数据或通知",
  weibo:"本地模拟首页或我的帖子，不写私信、热搜数据或通知",
  email:"仅本地模拟收件箱，不寄信、不写真实邮箱或验证码",
  shopping:"本地商品浏览或收藏，不写购物车、订单、配送或支付",
} as const;
export type CheckPhoneHistoricalApp = keyof typeof historicalPhoneSections;

export function supportsCheckPhoneHistoricalRun(id: CheckPhoneAppId): id is CheckPhoneHistoricalApp {
  return Object.prototype.hasOwnProperty.call(historicalPhoneSections,id);
}

function checkedDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? value : "";
}

export function checkPhoneHistoricalDayFromId(id: string) {
  return id.match(/^history-simulation:(\d{4}-\d{2}-\d{2}):/)?.[1] ?? "";
}

export function checkPhoneHistoricalBounds(period: CheckPhoneHistoricalPeriod) {
  const local = (day: string, extra = 0) => {
    const [y,m,d] = day.split("-").map(Number);
    return new Date(y,m-1,d+extra).getTime();
  };
  return {
    afterTimestamp: new Date(local(period.start)-1).toISOString(),
    beforeTimestamp: new Date(local(period.end,1)-1).toISOString(),
  };
}

export function interpretCheckPhoneHistoricalMemory(entry: MemoryEntry, period: CheckPhoneHistoricalPeriod, endIso: string) {
  function bounds(value: unknown) {
    if (typeof value !== "string") return null;
    // Core builder dates may be framed at UTC midnight. Keep their calendar
    // date component, rather than shifting the event day to the device's zone.
    const day = historyDay(value);
    if (day) return {from:day,to:day};
    if (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value)) {
      const [y,m] = value.split("-").map(Number);
      return {from:value+"-01",to:value+"-"+new Date(Date.UTC(y,m,0)).getUTCDate()};
    }
    return null;
  }
  const meta=entry.metadata;
  // Recognize only an entire explicit two-endpoint range, never a leading date
  // from arbitrary legacy prose. A recognized range that extends into the
  // future cannot slip through the undated-background path.
  const legacyRange=typeof meta?.timeSpan === "string"
    ? meta.timeSpan.trim().split(/\s*(?:[~～—–]|至|到)\s*/) : [];
  const legacyFrom=legacyRange.length===2 ? bounds(legacyRange[0]) : null;
  const legacyTo=legacyRange.length===2 ? bounds(legacyRange[1]) : null;
  const explicitFrom=bounds(meta?.occurredFrom ?? meta?.eventDate);
  const explicitTo=bounds(meta?.occurredTo);
  const fullLegacy=!!legacyFrom && !!legacyTo;
  const knownFrom=explicitFrom ?? (fullLegacy ? legacyFrom : null);
  const knownTo=explicitTo ?? (fullLegacy ? legacyTo : !meta?.occurredTo ? knownFrom : null);
  if (knownFrom && knownTo) {
    if (fullLegacy && (!explicitFrom || !explicitTo) &&
      (explicitFrom && explicitFrom.from !== legacyFrom!.from || explicitTo && explicitTo.to !== legacyTo!.to)) return null;
    return knownFrom.from <= period.end && knownFrom.from <= knownTo.to && knownTo.to >= period.start && knownTo.to <= period.end ? "dated" as const : null;
  }
  // Updated summary timestamps document availability, not when the events happened.
  const available = Math.max(Date.parse(entry.createdAt),Date.parse(entry.updatedAt || entry.createdAt));
  return Number.isFinite(available) && available <= Date.parse(endIso) ? "background" as const : null;
}

export function validateCheckPhoneHistoricalPeriod(period: CheckPhoneHistoricalPeriod, now = new Date()) {
  const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
  if (!checkedDay(period.start) || !checkedDay(period.end) || period.start > period.end) {
    throw new Error("请选择有效的历史起止日期。");
  }
  if (period.end >= today) throw new Error("历史模拟最晚选到昨天。");
}

function historyDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}(?:$|T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$)/.test(value)) return "";
  if (value.length > 10 && !Number.isFinite(Date.parse(value))) return "";
  return checkedDay(value.slice(0, 10));
}

function key(title: unknown, body: unknown) {
  const text=(v:unknown)=>typeof v==="string" ? v.normalize("NFKC").replace(/\s+/g," ").trim() : "";
  return JSON.stringify([text(title).replace(/^历史模拟\s*·\s*/, "").toLowerCase(),text(body)]);
}

export function appendCheckPhoneHistoricalRun(
  app: CheckPhoneHistoricalApp, current: CheckPhoneSnapshot | null, incoming: unknown,
  period: CheckPhoneHistoricalPeriod,
): {payload: unknown; added: number; rejected: number} {
  const inRange = (day: string) => !!day && day >= period.start && day <= period.end;
  let rejected = 0;
  if (app === "notes") {
    const old = current?.payload as CheckPhoneNotesPayload | undefined;
    const next = incoming as CheckPhoneNotesPayload;
    const prior = old?.notes ?? [];
    const ids = new Set(prior.map(row=>row.id));
    const keys = new Set(prior.map(row=>key(row.title,row.body)));
    const added: CheckPhoneNotesPayload["notes"] = [];
    for (const row of next.notes ?? []) {
      const day = historyDay(row.updatedLabel);
      const fingerprint = key(row.title,row.body);
      if (!inRange(day) || keys.has(fingerprint)) { rejected++; continue; }
      keys.add(fingerprint);
      let id = "history-simulation:" + day + ":" + row.id;
      while (ids.has(id)) id += "_";
      ids.add(id);
      added.push({ ...row,id,updatedLabel:day,pinned:false });
    }
    return {payload:{...(old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle}),notes:[...prior,...added]},
      added:added.length,rejected};
  }
  function appendRows<T extends {id:string}>(
    prior: readonly T[], rows: readonly T[], stamp: ((row:T)=>string) | null, subject:(row:T)=>[string,string],
    transform:(row:T,id:string,day:string)=>T, reserved: Set<string> = new Set(),
  ) {
    for (const row of prior) reserved.add(row.id);
    const keys = new Set(prior.map(row=>key(...subject(row))));
    const added:T[]=[];
    for (const row of rows) {
      const day = stamp ? historyDay(stamp(row)) : "";
      const fingerprint = key(...subject(row));
      if ((stamp && !inRange(day)) || keys.has(fingerprint)) { rejected++; continue; }
      keys.add(fingerprint);
      let id = stamp ? "history-simulation:" + day + ":" + row.id : `history-period:${period.start}:${period.end}:${row.id}`;
      while (reserved.has(id)) id += "_";
      reserved.add(id);
      const next=transform(row,id,day);
      added.push(stamp ? next : {...next,historicalPeriod:{...period}});
    }
    return added;
  }
  const stableDate = (day:string) => {
    const [y,m,d] = day.split("-").map(Number);
    return new Date(y,m-1,d).toISOString();
  };
  if (app === "photos") {
    const old = current?.payload as CheckPhonePhotosPayload | undefined;
    const next = incoming as CheckPhonePhotosPayload;
    const prior = old?.photos ?? [];
    const albums = old?.albums ?? [];
    const albumIds = new Set(albums.map(a=>a.id));
    const modelAlbums = new Map((next.albums ?? []).map(a=>[a.id,a]));
    const groups = new Map<string,CheckPhonePhotosPayload["albums"][number]>();
    const added = appendRows(prior, next.photos ?? [], p=>p.shotAtLabel, p=>[p.title,p.description],
      (p,id,day)=>{
        let group = groups.get(p.albumId);
        if (!group) {
          const source = modelAlbums.get(p.albumId);
          let albumId = "history-simulation:album:"+period.start+":"+period.end;
          while (albumIds.has(albumId)) albumId += "_";
          albumIds.add(albumId);
          group = {id:albumId,title:source?.title.trim() || period.start+" 至 "+period.end,
            coverPhotoId:id,count:0,updatedLabel:day,moodLabel:source?.moodLabel ?? ""};
          groups.set(p.albumId,group);
        }
        group.count++;
        if (day > group.updatedLabel) group.updatedLabel=day;
        return {...p,id,albumId:group.id,shotAtLabel:day};
      });
    const grouped = [...groups.values()];
    return {payload:{...(old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle}),
      albums:[...albums,...grouped],photos:[...prior,...added]},added:added.length,rejected};
  }
  if (app === "reddit") {
    const old = current?.payload as CheckPhoneRedditPayload | undefined;
    const next = incoming as CheckPhoneRedditPayload;
    const posts=old?.posts ?? [],comments=old?.comments ?? [];
    const reserved=new Set([...posts,...comments].map(row=>row.id));
    const freshPosts=appendRows(posts,next.posts ?? [],r=>r.createdAt,r=>[r.title,r.body],
      (r,id,day)=>({...r,id,createdAt:stableDate(day)}),reserved);
    const freshComments=appendRows(comments,next.comments ?? [],r=>r.createdAt,r=>[r.postTitle,r.body],
      (r,id,day)=>({...r,id,createdAt:stableDate(day)}),reserved);
    const base=old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle,profile:next.profile};
    return {payload:{...base,posts:[...posts,...freshPosts],comments:[...comments,...freshComments]},
      added:freshPosts.length+freshComments.length,rejected};
  }
  if (app === "douban") {
    const old = current?.payload as CheckPhoneDoubanPayload | undefined;
    const next = incoming as CheckPhoneDoubanPayload;
    const activities = old?.activities ?? [];
    rejected += (next.myGroups?.length ?? 0)+(next.repliedTopics?.length ?? 0)+(next.publishedTopics?.length ?? 0);
    const added=appendRows(activities,next.activities ?? [],r=>r.createdAt,r=>[r.title,r.body],
      (r,id,day)=>({...r,id,createdAt:stableDate(day)}));
    const base=old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle,profile:next.profile};
    return {payload:{...base,activities:[...activities,...added]},added:added.length,rejected};
  }
  // Nested comments preserve only valid dates on/after their parent, with new
  // IDs and no reply to a filtered/missing target. Undated social rows have a
  // period marker only, and do not invent or retain ambiguous interaction chains.
  function nested<T extends {id:string;createdAt:string;replyToCommentId?:string}>(rows: readonly T[],parentId:string,parentDay:string) {
    const valid = rows.filter(r=>inRange(historyDay(r.createdAt)) && historyDay(r.createdAt)>=parentDay);
    rejected+=rows.length-valid.length;
    const commentId=(r:T,i:number)=>`history-simulation:${historyDay(r.createdAt)}:${parentId}:comment:${i+1}`;
    const ids = new Map(valid.map((r,i)=>[r.id,commentId(r,i)]));
    return valid.map((r,i)=>{
      const targetId=r.replyToCommentId ? ids.get(r.replyToCommentId) : undefined;
      return {...r,id:commentId(r,i),createdAt:stableDate(historyDay(r.createdAt)),
        ...("replyToCommentId" in r ? {replyToCommentId:targetId,...(!targetId ? {replyTo:undefined} : {})} : {})};
    });
  }
  const dateRow = <T extends {id:string;createdAt:string}>(r:T,id:string,day:string) => ({...r,id,createdAt:stableDate(day)});
  const periodRow = <T extends {id:string}>(r:T,id:string) => ({...r,id});
  if (app==="bilibili") {
    const old=current?.payload as CheckPhoneBilibiliPayload | undefined, incoming=nextAs<CheckPhoneBilibiliPayload>();
    const history=old?.watchHistory??[], saved=old?.favorites??[];
    const ids=new Set([...history,...saved].map(r=>r.id));
    const watched=appendRows(history,incoming.watchHistory??[],r=>r.createdAt,r=>[r.title,r.upName+"\n"+r.visualDescription],dateRow,ids);
    const favorites=appendRows(saved,incoming.favorites??[],r=>r.createdAt,r=>[r.title,r.upName+"\n"+r.visualDescription],dateRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle}),watchHistory:[...history,...watched],favorites:[...saved,...favorites]},added:watched.length+favorites.length,rejected};
  }
  if (app==="youtube") {
    const old=current?.payload as CheckPhoneYoutubePayload | undefined, incoming=nextAs<CheckPhoneYoutubePayload>();
    const history=old?.watchHistory??[];
    rejected += (incoming.watchLater?.length??0)+(incoming.likedVideos?.length??0);
    const watched=appendRows(history,incoming.watchHistory??[],r=>r.createdAt,r=>[r.title,r.channelName],
      (r,id,day)=>({...dateRow(r,id,day),videoId:undefined,liveId:undefined,liveTag:undefined,cover:undefined}),
      new Set([...(old?.watchLater??[]),...(old?.likedVideos??[])].map(r=>r.id)));
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle,watchLater:[],likedVideos:[]}),watchHistory:[...history,...watched]},added:watched.length,rejected};
  }
  if (app==="steam") {
    const old=current?.payload as CheckPhoneSteamPayload | undefined, incoming=nextAs<CheckPhoneSteamPayload>();
    const prior=old?.recentlyPlayed??[];
    const played=appendRows(prior,incoming.recentlyPlayed??[],r=>r.lastPlayedAt,r=>[r.title,r.note],
      (r,id,day)=>({...r,id,lastPlayedAt:stableDate(day)}),new Set([...(old?.library??[]),...(old?.wishlist??[])].map(r=>r.id)));
    rejected+=(incoming.library?.length??0)+(incoming.wishlist?.length??0);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,profile:{name:"玩家",handle:"",bio:""},library:[],wishlist:[]}),recentlyPlayed:[...prior,...played]},added:played.length,rejected};
  }
  if (app==="reading") {
    const old=current?.payload as CheckPhoneReadingPayload | undefined, incoming=nextAs<CheckPhoneReadingPayload>();
    const notes=old?.notes??[],library=old?.libraryBooks??[],currentBooks=old?.currentBooks??[];
    const existing=[...currentBooks,...library];
    const byIdentity = new Map<string,CheckPhoneReadingPayload["libraryBooks"][number]>();
    for(const book of existing){const identity=key(book.title,book.author);if(!byIdentity.has(identity))byIdentity.set(identity,book);}
    const nextBooks = new Map([...(incoming.currentBooks??[]),...(incoming.libraryBooks??[])].map(b=>[b.id,b]));
    const bookIds=new Set(existing.map(b=>b.id));
    const addedBooks:CheckPhoneReadingPayload["libraryBooks"]=[];
    const validNotes=(incoming.notes??[]).filter(n=>nextBooks.has(n.bookId)||bookIds.has(n.bookId));
    rejected+=(incoming.notes?.length??0)-validNotes.length+(incoming.highlights?.length??0);
    const resolved=appendRows(notes,validNotes,n=>n.updatedLabel,n=>[n.title,n.body],(n,id,day)=>{
      const book=nextBooks.get(n.bookId);
      let current=book ? byIdentity.get(key(book.title,book.author)) : existing.find(b=>b.id===n.bookId);
      if(!current && book){
        let bookId=`history-period:${period.start}:${period.end}:book:${book.id}`;
        while(bookIds.has(bookId))bookId+="_";
        bookIds.add(bookId);
        current={...book,id:bookId,status:"paused",progressLabel:"未记录"};
        byIdentity.set(key(book.title,book.author),current);addedBooks.push(current);
      }
      return {...n,id,bookId:current?.id??n.bookId,updatedLabel:day};
    });
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle,currentBooks:[],highlights:[],profile:{status:"",updatedLabel:""}}),
      libraryBooks:[...library,...addedBooks],notes:[...notes,...resolved]},added:resolved.length,rejected};
  }
  if (app==="music") {
    const old=current?.payload as CheckPhoneMusicPayload | undefined,incoming=nextAs<CheckPhoneMusicPayload>();
    const recent=old?.recentTracks??[],liked=old?.likedTracks??[],lists=old?.playlists??[];
    const ids=new Set([...recent,...liked,...lists].map(r=>r.id));
    const byTrack=new Map([...recent,...liked].map(r=>[key(r.title,r.artist),r.id]));
    const refs=new Map<string,string>();
    const candidates=[...(incoming.recentTracks??[]),...(incoming.likedTracks??[])];
    for(const r of candidates){const existing=byTrack.get(key(r.title,r.artist));if(existing)refs.set(r.id,existing);}
    const tracks=appendRows(recent,candidates.filter(r=>!refs.has(r.id)),null,r=>[r.title,r.artist],
      (r,id)=>{byTrack.set(key(r.title,r.artist),id);refs.set(r.id,id);return {...r,id,liked:false};},ids);
    for(const r of candidates){const track=byTrack.get(key(r.title,r.artist));if(track)refs.set(r.id,track);}
    const mapped=(incoming.playlists??[]).map(l=>({...l,trackIds:[...new Set(l.trackIds.map(id=>refs.get(id)).filter((id):id is string=>!!id))]}));
    rejected+=mapped.filter(l=>!l.trackIds.length).length;
    const playlists=appendRows(lists,mapped.filter(l=>l.trackIds.length),null,l=>[l.title,l.trackIds.join(",")],periodRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,profile:{nickname:"音乐",listeningMood:"",monthlyMinutesLabel:"",topArtistLabel:""},likedTracks:[]}),
      recentTracks:[...recent,...tracks],playlists:[...lists,...playlists]},added:tracks.length+playlists.length,rejected};
  }
  if (app==="douyin") {
    const old=current?.payload as CheckPhoneDouyinPayload | undefined,n=nextAs<CheckPhoneDouyinPayload>();
    const sections=["works","savedVideos","likedVideos"] as const;
    const ids=new Set(sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)));
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:{name:"抖音",handle:"",bio:""},works:[],savedVideos:[],likedVideos:[]} as CheckPhoneDouyinPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],r=>r.createdAt,r=>[r.title,r.caption],(r,id,day)=>({...dateRow(r,id,day),comments:nested(r.comments??[],id,day),commentCount:undefined}),ids);
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    return {payload,added:total,rejected};
  }
  if (app==="instagram") {
    const old=current?.payload as CheckPhoneInstagramPayload | undefined,n=nextAs<CheckPhoneInstagramPayload>();
    const prior=old?.posts??[];
    const rows=appendRows(prior,n.posts??[],r=>r.createdAt,r=>[r.caption,r.imageDescription??""],(r,id,day)=>{
      const comments=nested(r.comments??[],id,day);
      return {...dateRow(r,id,day),comments,commentCount:comments.length};
    },new Set((old?.highlights??[]).map(r=>r.id)));
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:{name:"Instagram",username:"",bio:"",followingCount:0,followerCount:0},highlights:[]}),posts:[...prior,...rows]},added:rows.length,rejected};
  }
  if (app==="xiaohongshu") {
    const old=current?.payload as CheckPhoneXiaohongshuPayload | undefined,n=nextAs<CheckPhoneXiaohongshuPayload>();
    const sections=["homeNotes","videoNotes","myNotes"] as const;
    const ids=new Set([...sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)),...(old?.messageThreads??[]).map(r=>r.id)]);
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:{name:"小红书",bio:"",followingCount:0,followerCount:0,likedAndSavedCount:0},homeNotes:[],videoNotes:[],myNotes:[],messageOverview:{likesAndSavesCount:0,newFollowersCount:0,commentsAndMentionsCount:0},messageThreads:[]} as CheckPhoneXiaohongshuPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],null,r=>[r.authorName+"\n"+r.title,r.body],(r,id)=>({...r,id,comments:[],commentCount:0}),ids);
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    return {payload,added:total,rejected};
  }
  if (app==="weibo") {
    const old=current?.payload as CheckPhoneWeiboPayload | undefined,n=nextAs<CheckPhoneWeiboPayload>();
    const sections=["homePosts","myPosts"] as const;
    const ids=new Set([...sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)),...(old?.messageThreads??[]).map(r=>r.id),...(old?.trendingTopics??[]).map(r=>r.id)]);
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:{name:"微博",handle:"",bio:"",followingCount:0,followerCount:0,likedTotal:0},homePosts:[],myPosts:[],messageOverview:{mentionsCount:0,commentsCount:0,likesCount:0},messageThreads:[],trendingTopics:[]} as CheckPhoneWeiboPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],null,r=>[r.authorName,r.body],(r,id)=>({...r,id,comments:[],commentCount:0}),ids);
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    return {payload,added:total,rejected};
  }
  if (app==="email") {
    const old=current?.payload as CheckPhoneEmailPayload | undefined,n=nextAs<CheckPhoneEmailPayload>();
    const prior=old?.emails??[];
    const inbox=(n.emails??[]).filter(r=>!/(?:验证码|登录密码|找回密码|银行账单|交易凭证|付款链接|verification code|password reset)/i.test(r.subject+"\n"+r.body));
    rejected+=(n.emails?.length??0)-inbox.length;
    const redact=(text:string)=>text.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,"[地址未保留]");
    const rows=appendRows(prior,inbox.map(r=>({...r,body:redact(r.body),subject:redact(r.subject),preview:redact(r.preview??"")})),r=>r.timeLabel,r=>[r.subject,r.body],
      (r,id,day)=>({...r,id,timeLabel:day,senderAddress:"",recipientLabel:"本地收件箱",unread:false,starred:false,attachmentLabel:undefined}));
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle}),emails:[...prior,...rows]},added:rows.length,rejected};
  }
  if (app==="shopping") {
    const old=current?.payload as CheckPhoneShoppingPayload | undefined,n=nextAs<CheckPhoneShoppingPayload>();
    const viewed=old?.recentlyViewed??[],saved=old?.savedItems??[];
    const ids=new Set([...viewed,...saved,...(old?.recommendations??[]),...(old?.cartItems??[]),...(old?.orders??[])].map(r=>r.id));
    const browse=appendRows(viewed,n.recentlyViewed??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    const favorites=appendRows(saved,n.savedItems??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    rejected+=(n.orders?.length??0)+(n.cartItems?.length??0)+(n.recommendations?.length??0);
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:"商品浏览与收藏",searchHint:n.searchHint,
      stats:{pendingCount:0,cartCount:0,savedCount:0},recommendations:[],cartItems:[],orders:[]}),
      recentlyViewed:[...viewed,...browse],savedItems:[...saved,...favorites]},added:browse.length+favorites.length,rejected};
  }
  function nextAs<T>() {return incoming as T;}
  const old = current?.payload as CheckPhoneBrowserPayload | undefined;
  const next = incoming as CheckPhoneBrowserPayload;
  const prior = old?.history ?? [];
  const ids = new Set(prior.map(row=>row.id));
  const keys = new Set(prior.map(row=>key(row.title,row.content)));
  const added: CheckPhoneBrowserPayload["history"] = [];
  // Bookmarks are not dated events. Never add or replace them in historical mode.
  rejected += next.bookmarks?.length ?? 0;
  for (const row of next.history ?? []) {
    const day = historyDay(row.createdAt);
    const fingerprint = key(row.title,row.content);
    if (!inRange(day) || keys.has(fingerprint)) { rejected++; continue; }
    keys.add(fingerprint);
    let id = "history-simulation:" + day + ":" + row.id;
    while(ids.has(id)) id += "_";
    ids.add(id);
    // Midnight offset is a date-only internal sort key, not a modeled browsing time.
    // Keep the date stable in local time, and never expose generated URL/host as evidence.
    const [year,month,date] = day.split("-").map(Number);
    added.push({...row,id,createdAt:new Date(year,month-1,date).toISOString(),
      siteTitle:undefined,urlLabel:"未记录网址"});
  }
  return {payload:{...(old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle,bookmarks:[]}),
    history:[...prior,...added]},added:added.length,rejected};
}
