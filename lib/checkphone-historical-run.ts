import { checkPhoneRecordDate, checkPhoneEventDay, checkPhoneHistoricalDayFromId } from "./checkphone-record-date";
import type { MemoryEntry } from "./memory-types";
import type { CheckPhoneAppId, CheckPhoneTelegramPayload, CheckPhoneTakeoutPayload, CheckPhoneChatPayload, CheckPhoneChatBubble, CheckPhoneMessagesPayload, CheckPhonePhonePayload, CheckPhoneBilibiliPayload, CheckPhoneYoutubePayload, CheckPhoneSteamPayload, CheckPhoneReadingPayload, CheckPhoneMusicPayload, CheckPhoneDouyinPayload, CheckPhoneInstagramPayload, CheckPhoneXiaohongshuPayload, CheckPhoneWeiboPayload, CheckPhoneEmailPayload, CheckPhoneShoppingPayload, CheckPhoneBrowserPayload, CheckPhoneNotesPayload, CheckPhonePhotosPayload, CheckPhoneRedditPayload, CheckPhoneDoubanPayload, CheckPhoneSnapshot } from "./checkphone-config";

export type CheckPhoneHistoricalPeriod = { start: string; end: string };
export const historicalPhoneSections = {
  notes:"备忘录", browser:"按普通浏览器格式补充旧网页历史和收藏，标题、网站名称、网址、网页内容对应，仅本机模拟", photos:"有日期的相册照片", reddit:"本地模拟帖子和评论", douban:"豆瓣广播",
  bilibili:"观看历史和收藏", youtube:"本地模拟观看记录、稍后观看及喜欢的视频，不关联实际作品、直播或频道",
  steam:"旧游玩痕迹、游戏库与愿望单，只补缺失游戏，不更新既有进度", reading:"带日期的读书笔记、书摘和关联书目，只补缺失书目，不改既有阅读进度",
  music:"那阵子的最近曲目、喜欢、播放列表，不改变正在播放的歌曲",
  douyin:"本地模拟作品、收藏和喜欢", instagram:"本地模拟帖子、评论和精选动态",
  xiaohongshu:"本地模拟首页、视频或我的笔记及评论回复，不写私信、粉丝数据或通知",
  weibo:"本地模拟首页或我的帖子及评论回复，不写私信、热搜数据或通知",
  email:"本地模拟收件箱，保留附件名称、星标、虚构邮箱地址（使用 .example、.invalid、.test 或 example.com/.net/.org），不寄信、不写真实邮箱或验证码",
  chat:"仅手机拥有者与非角色卡NPC的虚拟私聊，以及仅含手机拥有者和NPC的虚拟群聊；无真实用户或正式角色卡通信，不写朋友圈或联系人",
  messages:"仅手机拥有者与非角色卡NPC的本地虚拟短信，不写真实号码、服务通知、验证码或交易凭证",
  phone:"仅手机拥有者与非角色卡NPC的本地虚拟通话记录，不拨打电话、不写联系人或语音信箱",
  assets:"仅角色自己的历史收入与消费，按历史账本规则结算，不生成角色间或用户互相转账",
  telegram:"仅本地虚拟Telegram：自己的收藏消息、与非角色卡NPC私聊、NPC群聊和虚构只读频道；逐条日期，不写真实账号、用户或角色卡身份",
  takeout:"只补角色自己已完成或已取消的本地外卖订单；不含实际下单、配送、退款、支付或钱包结算",
  shopping:"按普通购物格式补充旧浏览、推荐、收藏和已结束的本地模拟订单，不改当前购物车或未完结订单，不发货、不支付",
} as const;
export type CheckPhoneHistoricalApp = keyof typeof historicalPhoneSections;
export type CheckPhoneHistoricalCommunicationPolicy = {
  allowNpcName: (name:string)=>boolean;
  allowGroupName: (name:string)=>boolean;
  allowGroupText: (text:string)=>boolean;
  isOwnerName: (name:string)=>boolean;
};
export function isHistoricalCommunicationApp(id: CheckPhoneAppId): id is "chat" | "messages" | "phone" | "telegram" {
  return id==="chat" || id==="messages" || id==="phone" || id==="telegram";
}

export function supportsCheckPhoneHistoricalRun(id: CheckPhoneAppId): id is CheckPhoneHistoricalApp {
  return Object.prototype.hasOwnProperty.call(historicalPhoneSections,id);
}

function checkedDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? value : "";
}

export { checkPhoneHistoricalDayFromId } from "./checkphone-record-date";

// The browsing page is a local fictional reader, not a web fetch. Preserve a
// valid model-provided address for its appearance/classifier, without accepting
// executable schemes or credentials as website labels.
export function recalledBrowserUrlLabel(raw: string | undefined): string {
  const label = (raw ?? "").trim();
  if (!label || label === "未记录网址" || /\s/.test(label) || label.length > 500) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(label) && !/^https?:\/\//i.test(label)) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(label) ? label : "https://" + label);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        !url.hostname.includes(".") || /^(?:\d+\.){3}\d+$/.test(url.hostname)) return "";
    return label;
  } catch { return ""; }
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

// The archive is append-only, but generation must also see the previous
// simulated period. Only explicitly marked historical records are evidence:
// neither a current snapshot summary nor a thread's latest preview is safe
// to send when generating an older date range.
export function summarizeCheckPhoneHistoricalContinuity(
  snapshots: Array<CheckPhoneSnapshot | null>, period: CheckPhoneHistoricalPeriod,
): string {
  type Row = Record<string, unknown> & { id: string };
  const rows = (value: unknown): Row[] => Array.isArray(value)
    ? value.filter((item): item is Row => !!item && typeof item === "object" && typeof item.id === "string") : [];
  const text = (value: unknown) => typeof value === "string" ? value.replace(/\s+/g," ").trim() : "";
  const fields = (row: Row, keys: string[]) => keys.map(k=>text(row[k])).filter(Boolean).join(" · ");
  const date = (id: string) => {
    const day=checkedDay(checkPhoneHistoricalDayFromId(id));
    if(day) return {from:day,to:day};
    const parts=id.match(/^history-period:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}):/);
    if(!parts) return null;
    const from=checkedDay(parts[1]),to=checkedDay(parts[2]);
    return from&&to&&from<=to ? {from,to} : null;
  };
  const sources = snapshots.flatMap(snapshot=>{
    if(!snapshot?.payload || typeof snapshot.payload!=="object" || !supportsCheckPhoneHistoricalRun(snapshot.appId) || snapshot.appId==="assets") return [];
    const payload=snapshot.payload as Record<string,unknown>;
    const records: {from:string;to:string;line:string;section:string}[]=[];
    const eligible = (row:Row) => {
      if(row.historicalContinuityInvalidated===true)return null;
      const time=date(row.id);
      if(!time||time.to>period.end)return null;
      // Older installations may already have merged or edited a dated record
      // while retaining the historical ID. Its own actual date must agree.
      for(const field of ["updatedLabel","shotAtLabel","lastPlayedAt","createdAt","timeLabel"]){
        if(typeof row[field]!=="string"||!text(row[field]))continue;
        const order=checkPhoneRecordDate(text(row[field])).order;
        if(order===null)return null;
        const day=new Date(order).toISOString().slice(0,10);
        if(day<time.from||day>time.to)return null;
      }
      return time;
    };
    const add = (row:Row,section:string,name:string,detail:string) => {
      const time=eligible(row);
      if(!time||!name&&!detail) return;
      const span=time.from===time.to?time.from:time.from+" 至 "+time.to;
      const kind=time.to<period.start?"此前":"本次时段已有";
      records.push({...time,section,line:`[${kind} ${span}] ${section} · ${[name,detail].filter(Boolean).join("：")}`.slice(0,340)});
    };
    const communication = isHistoricalCommunicationApp(snapshot.appId);
    for(const [section,values] of Object.entries(payload)){
      if(["contacts","voicemails","momentsFeed","messageThreads","cartItems","nativeRefs","albums"].includes(section))continue;
      for(const row of rows(values)){
        if(protectedCommunicationId(row.id))continue;
        const name=fields(row,["name","sender","senderName","title","subject","postTitle","merchantLabel","shopName","authorName","authorLabel","artist","author","channelName","upName","siteTitle"]);
        if(communication && (section==="conversations"||section==="groups"||section==="threads")){
          // A thread may contain ordinary/newer messages. Never read its
          // denormalized preview, or infer the date from the thread ID.
          for(const msg of rows(row.messages)){
            if(msg.senderId||msg.avatarPersonId)continue;
            const sender=fields(msg,["authorLabel","authorName"]) || (msg.direction==="outgoing"?"角色本人":name);
            add(msg,section,name+" / "+sender,text(msg.text));
          }
          continue;
        }
        const relatedBook=snapshot.appId==="reading"&&row.bookId
          ? [...rows(payload.currentBooks),...rows(payload.libraryBooks)].find(book=>book.id===row.bookId) : undefined;
        const items=Array.isArray(row.items) ? row.items.map(item=>typeof item==="string"?text(item):item&&typeof item==="object"?text(item.title)||text(item.name):"").filter(Boolean).join("、") : "";
        const detail=[fields(row,["body","caption","description","context","innerThought","summary","content","detail","subtitle","note","curatorNote","quote","chapterLabel","text","locationLabel","visualDescription","imageDescription","stateNote","feeling","saveReason","reason","statusLabel","totalLabel"]),items].filter(Boolean).join(" · ");
        add(row,section,relatedBook?[fields(relatedBook,["title","author"]),name].filter(Boolean).join(" / "):name,detail);
        // A post's later comments must never ride along with its earlier
        // timestamp. Each comment needs its own qualifying date marker.
        const parentDate=eligible(row);
        if(parentDate)for(const comment of rows(row.comments)){
          add(comment,section+"/comments",name+" / "+fields(comment,["authorName","authorLabel"]),fields(comment,["text","body"]));
        }
      }
    }
    records.sort((a,b)=>b.to.localeCompare(a.to)||b.from.localeCompare(a.from));
    return records.length?[{app:snapshot.appId,records}]:[];
  });
  if(!sources.length)return "";
  // Bounded read-only input, not a cap on generated history or saved records.
  // Reserve room for both previously completed periods and overlapping rows.
  const budget=Math.floor(6000/sources.length);
  return sources.map(({app,records})=>{
    const prior=records.filter(row=>row.to<period.start);
    const existing=records.filter(row=>row.to>=period.start);
    const selected:string[]=[];
    let used=0;
    for(let i=0;i<Math.max(prior.length,existing.length);i++){
      for(const row of [prior[i],existing[i]]){
        if(!row||used>=budget)continue;
        const line=row.line.slice(0,budget-used);
        selected.push(line);used+=line.length+1;
      }
      if(used>=budget)break;
    }
    return "["+app+"]\n"+selected.join("\n");
  }).join("\n\n");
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

function explicitCommunicationDay(value:string) {
  // Existing contracts use YYYY-MM-DD HH:mm. The historical reader keeps only
  // an explicit calendar day, never a relative label or invented clock time.
  return historyDay(value) || checkedDay(value.match(/^(\d{4}-\d{2}-\d{2}) (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)?.[1] ?? "");
}
const historicalNameKey=(name:string)=>name.normalize("NFKC").trim().replace(/\s+/g,"").toLowerCase();
const protectedCommunicationId=(id:string)=>/^(?:real[:_-]|native[:_-]|sms:|shared:|play:|playthread:|reconcile:)/i.test(id);
const sensitiveSmsText=(text:string)=>/(?:验证码|登录密码|找回密码|银行卡号|银行账单|交易凭证|付款链接|转账|扣款|支付成功|verification code|password reset)/i.test(text);

function appendHistoricalCommunications(
  app:"chat"|"messages"|"phone"|"telegram", current:CheckPhoneSnapshot|null, incoming:unknown, period:CheckPhoneHistoricalPeriod,
  policy:CheckPhoneHistoricalCommunicationPolicy|undefined,
):{payload:unknown;added:number;rejected:number}{
  if (!policy) return {payload:current?.payload??null,added:0,rejected:1};
  let added=0,rejected=0;
  const inRange=(day:string)=>!!day&&day>=period.start&&day<=period.end;
  const reserve=(id:string,ids:Set<string>)=>{
    while(ids.has(id))id+="_";
    ids.add(id);
    return id;
  };
  const nameMatches=(a:string,b:string)=>historicalNameKey(a)===historicalNameKey(b);
  type LocalThread = {id:string;messages:CheckPhoneChatBubble[];preview:string;timeLabel:string};
  const priorSafe=(row:LocalThread)=>!protectedCommunicationId(row.id)&&row.messages.every(m=>!protectedCommunicationId(m.id)&&!m.senderId);
  const groupSenderSafe=(m:CheckPhoneChatBubble)=>!!m.authorLabel&&policy.allowGroupText(m.text)&&
    (m.direction==="outgoing" ? policy.isOwnerName(m.authorLabel) : m.direction==="incoming"&&policy.allowNpcName(m.authorLabel));

  function mergeThreads<T extends LocalThread>(
    prior:readonly T[], incoming:readonly T[], section:string,
    nameOf:(row:T)=>string, safe:(row:T)=>boolean,
    makeNew:(row:T,id:string,messages:CheckPhoneChatBubble[])=>T,
    acceptMessage:(m:CheckPhoneChatBubble)=>boolean,
    ids:Set<string>,messageIds:Set<string>,
    onLatest?:(row:T,latest:CheckPhoneChatBubble)=>T,
    canContinue?:(old:T,next:T)=>boolean,
  ) {
    const result=[...prior];
    for(const generated of incoming){
      // Never accept a thread claiming a projected/native ID or an ambiguous same-name container.
      if(protectedCommunicationId(generated.id)||!safe(generated)){rejected+=generated.messages.length||1;continue;}
      const matches=result.map((row,index)=>({row,index})).filter(({row})=>nameMatches(nameOf(row),nameOf(generated)));
      if(matches.length>1||(matches.length===1&&(!safe(matches[0].row)||!priorSafe(matches[0].row)||(canContinue&&!canContinue(matches[0].row,generated))))){rejected+=generated.messages.length||1;continue;}
      const priorThread=matches[0]?.row;
      const existing=priorThread?.messages??[];
      const signature=(m:CheckPhoneChatBubble,day:string)=>JSON.stringify([day,m.direction,historicalNameKey(m.authorLabel??""),m.text.normalize("NFKC").trim()]);
      const keys=new Set(existing.map(m=>{
        const order=checkPhoneRecordDate(m.timeLabel).order;
        return signature(m,order===null ? "" : new Date(order).toISOString().slice(0,10));
      }));
      const fresh:CheckPhoneChatBubble[]=[];
      for(const m of generated.messages){
        const day=explicitCommunicationDay(m.timeLabel);
        const sig=signature(m,day);
        if(!inRange(day)||!m.text.trim()||!["incoming","outgoing"].includes(m.direction)||protectedCommunicationId(m.id)||m.senderId||!acceptMessage(m)||keys.has(sig)){
          rejected++;continue;
        }
        keys.add(sig);
        const id=reserve(`history-simulation:${day}:${section}:message:${m.id}`,messageIds);
        // Explicitly construct a plain local bubble; no sender identity, media, notice or native metadata from model.
        fresh.push({id,text:m.text,timeLabel:day,direction:m.direction,...(section==="group" ? {authorLabel:m.authorLabel}: {})});
      }
      if(!fresh.length)continue;
      fresh.sort((a,b)=>a.timeLabel.localeCompare(b.timeLabel));
      added+=fresh.length;
      if(!priorThread){
        const id=reserve(`history-simulation:${fresh[0].timeLabel}:${section}:thread:${generated.id}`,ids);
        result.push(makeNew(generated,id,fresh));
        continue;
      }
      // Preserve a known precise timestamp as more recent than a date-only simulation
      // on the same day (including 00:00). No reference is supplied here: relative or
      // ambiguous existing labels stay at the recent end in their original order.
      const combined=[...existing,...fresh].map(row=>({row,rank:checkPhoneRecordDate(row.timeLabel).order,
        precise:/\d{1,2}:\d{2}/.test(row.timeLabel)})).sort((a,b)=>{
          if(a.rank===null)return b.rank===null ? 0 : 1;
          if(b.rank===null)return -1;
          return a.rank-b.rank || Number(a.precise)-Number(b.precise);
        }).map(({row})=>row);
      const last=combined[combined.length-1];
      const next={...priorThread,messages:combined} as T;
      // Existing latest metadata is authoritative unless a new record is the latest.
      result[matches[0].index]=fresh.includes(last)
        ? (onLatest ? onLatest({...next,preview:last.text,timeLabel:last.timeLabel},last) : {...next,preview:last.text,timeLabel:last.timeLabel})
        : next;
    }
    return result;
  }

  if(app==="chat"){
    const old=current?.payload as CheckPhoneChatPayload|undefined,n=incoming as Partial<CheckPhoneChatPayload>;
    const prior=old?.conversations??[],groups=old?.groups??[];
    const ids=new Set([...prior,...groups,...(old?.contacts??[]),...(old?.momentsFeed??[])].map(r=>r.id));
    const messageIds=new Set([...prior,...groups].flatMap(r=>r.messages.map(m=>m.id)));
    const conversations=mergeThreads(prior,n.conversations??[],"chat",r=>r.name,r=>policy.allowNpcName(r.name)&&r.tagLabel!=="真实会话",
      (r,id,messages)=>({id,name:r.name,tagLabel:"补充会话",muted:false,pinned:false,messages,preview:messages.at(-1)!.text,timeLabel:messages.at(-1)!.timeLabel}),()=>true,ids,messageIds);
    const newGroups=mergeThreads(groups,n.groups??[],"group",r=>r.name,
      r=>policy.allowGroupName(r.name)&&policy.allowGroupText(r.preview||"")&&r.messages.some(m=>m.direction==="incoming")&&r.messages.every(groupSenderSafe),
      (r,id,messages)=>({id,name:r.name,muted:false,messages,preview:messages.at(-1)!.text,timeLabel:messages.at(-1)!.timeLabel,
        activityLabel:messages.at(-1)!.timeLabel,memberCountLabel:String(1+new Set(messages.filter(m=>m.direction==="incoming").map(m=>historicalNameKey(m.authorLabel!))).size)}),
      groupSenderSafe,ids,messageIds,(r,last)=>({...r,activityLabel:last.timeLabel}),
      (a,b)=>a.messages.some(m=>m.direction==="incoming"&&b.messages.some(n=>n.direction==="incoming"&&nameMatches(m.authorLabel!,n.authorLabel!))));
    rejected+=(n.contacts?.length??0)+(n.momentsFeed?.length??0);
    return {payload:{...(old??{headerTitle:"聊天",headerSubtitle:"真实互动与补充内容",contacts:[],momentsFeed:[]}),conversations,groups:newGroups},added,rejected};
  }
  if(app==="messages"){
    const old=current?.payload as CheckPhoneMessagesPayload|undefined,n=incoming as CheckPhoneMessagesPayload;
    const prior=old?.threads??[];
    const ids=new Set(prior.map(r=>r.id)),messageIds=new Set(prior.flatMap(r=>r.messages.map(m=>m.id)));
    const threads=mergeThreads(prior,n.threads??[],"sms",r=>r.sender,
      r=>!r.avatarPersonId&&policy.allowNpcName(r.sender)&&/^(?:personal|私聊|私人|个人)$/i.test(r.kind),
      (r,id,messages)=>({id,sender:r.sender,kind:"personal",unread:false,muted:false,messages,preview:messages.at(-1)!.text,timeLabel:messages.at(-1)!.timeLabel}),
      m=>!sensitiveSmsText(m.text),ids,messageIds);
    return {payload:{...(old??{headerTitle:"信息",headerSubtitle:"通知与短信"}),threads},added,rejected};
  }
  if(app==="telegram"){
    const old=current?.payload as CheckPhoneTelegramPayload|undefined,n=incoming as CheckPhoneTelegramPayload;
    type Thread=CheckPhoneTelegramPayload["threads"][number];
    type Message=Thread["messages"][number];
    const threads=[...(old?.threads??[])];
    const ids=new Set(threads.map(r=>r.id)),messageIds=new Set(threads.flatMap(r=>r.messages.map(m=>m.id)));
    const safe=(t:Thread,m:Message)=>{
      if(protectedCommunicationId(m.id)||!m.authorName||!policy.allowGroupText(m.text))return false;
      if(t.kind==="saved")return m.direction==="outgoing"&&policy.isOwnerName(m.authorName);
      if(t.kind==="channel")return m.direction==="incoming"&&policy.allowNpcName(m.authorName)&&nameMatches(m.authorName,t.title);
      if(m.direction==="outgoing")return policy.isOwnerName(m.authorName);
      return m.direction==="incoming"&&policy.allowNpcName(m.authorName)&&(t.kind!=="direct"||nameMatches(m.authorName,t.title));
    };
    const threadSafe=(t:Thread)=>!protectedCommunicationId(t.id)&&!t.isBot&&!t.verified&&
      (t.kind==="saved" ? /^(?:saved messages|收藏消息|已保存消息|收藏)$/i.test(t.title.trim()) :
        policy.allowNpcName(t.title)&&policy.allowGroupName(t.title))&&
      (!t.handle||policy.allowNpcName(t.handle))&&t.messages.every(m=>safe(t,m))&&
      (t.kind==="saved"||t.messages.some(m=>m.direction==="incoming"));
    const sort=(a:Message,b:Message)=>{
      const x=checkPhoneRecordDate(a.createdAt).order,y=checkPhoneRecordDate(b.createdAt).order;
      return x===null?(y===null?0:1):y===null?-1:x-y||Number(/\d{1,2}:\d{2}/.test(a.createdAt))-Number(/\d{1,2}:\d{2}/.test(b.createdAt));
    };
    for(const t of n.threads??[]){
      const matches=threads.map((r,i)=>({r,i})).filter(({r})=>nameMatches(r.title,t.title)||r.kind==="saved"&&t.kind==="saved");
      if(!threadSafe(t)||matches.length>1){rejected+=t.messages.length||1;continue;}
      const prev=matches[0]?.r;
      if(prev&&(!threadSafe(prev)||prev.kind!==t.kind||
         (t.kind==="group"&&!prev.messages.some(m=>m.direction==="incoming"&&t.messages.some(v=>v.direction==="incoming"&&nameMatches(m.authorName,v.authorName)))))){
        rejected+=t.messages.length||1;continue;
      }
      const knownDay=(s:string)=>{const rank=checkPhoneRecordDate(s).order;return rank===null?"":new Date(rank).toISOString().slice(0,10);};
      const signature=(m:Message,day:string)=>JSON.stringify([day,m.direction,historicalNameKey(m.authorName),m.text.normalize("NFKC").trim()]);
      const keys=new Set(prev?.messages.map(m=>signature(m,knownDay(m.createdAt)))??[]);
      const fresh:Message[]=[];
      for(const m of t.messages){
        const day=explicitCommunicationDay(m.createdAt),sig=signature(m,day);
        if(!inRange(day)||!m.text.trim()||m.messageType&&m.messageType!=="text"||keys.has(sig)){rejected++;continue;}
        keys.add(sig);
        fresh.push({id:reserve(`history-simulation:${day}:tg:message:${m.id}`,messageIds),authorName:m.authorName,text:m.text,
          createdAt:day,direction:m.direction,messageType:"text"});
      }
      if(!fresh.length)continue;
      if(t.kind!=="saved"&&!prev&&!fresh.some(m=>m.direction==="incoming")){rejected+=fresh.length;continue;}
      added+=fresh.length;
      if(prev)threads[matches[0].i]={...prev,messages:[...prev.messages,...fresh].sort(sort)};
      else threads.push({id:reserve(`history-simulation:${fresh[0].createdAt}:tg:thread:${t.id}`,ids),title:t.title,kind:t.kind,
        unreadCount:0,pinned:false,online:false,lastStatus:"none",messages:fresh.sort(sort)});
    }
    return {payload:{...(old??{headerTitle:"Telegram",headerSubtitle:"Chats"}),threads},added,rejected};
  }
  const old=current?.payload as CheckPhonePhonePayload|undefined,n=incoming as CheckPhonePhonePayload,prior=old?.recents??[];
  const ids=new Set([...prior,...(old?.contacts??[]),...(old?.voicemails??[])].map(r=>r.id));
  const signature=(r:CheckPhonePhonePayload["recents"][number],day:string)=>JSON.stringify([historicalNameKey(r.name),day,r.direction,r.summary.normalize("NFKC").trim()]);
  const seen=new Set(prior.map(r=>signature(r,checkPhoneEventDay(r,r.createdAt))));
  const fresh:CheckPhonePhonePayload["recents"]=[];
  for(const row of n.recents??[]){
    const day=explicitCommunicationDay(row.createdAt),sig=signature(row,day);
    if(!inRange(day)||protectedCommunicationId(row.id)||!policy.allowNpcName(row.name)||!row.summary.trim()||!["incoming","outgoing","missed"].includes(row.direction)||seen.has(sig)){
      rejected++;continue;
    }
    seen.add(sig);
    const id=reserve(`history-simulation:${day}:phone:${row.id}`,ids);
    const [y,m,d]=day.split("-").map(Number);
    fresh.push({id,name:row.name,createdAt:new Date(y,m-1,d).toISOString(),direction:row.direction,
      durationLabel:row.direction==="missed"?"未接通":"未记录时长",summary:row.summary,innerThought:row.innerThought||""});
  }
  rejected+=(n.contacts?.length??0)+(n.voicemails?.length??0);
  const recents=[...prior,...fresh].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  return {payload:{...(old??{headerTitle:"电话",headerSubtitle:"最近联络与未接来电",contacts:[],voicemails:[]}),recents},added:fresh.length,rejected};
}

export function appendCheckPhoneHistoricalRun(
  app: CheckPhoneHistoricalApp, current: CheckPhoneSnapshot | null, incoming: unknown,
  period: CheckPhoneHistoricalPeriod,
  communicationPolicy?: CheckPhoneHistoricalCommunicationPolicy,
): {payload: unknown; added: number; rejected: number} {
  if(isHistoricalCommunicationApp(app))return appendHistoricalCommunications(app,current,incoming,period,communicationPolicy);
  if(app==="assets")return {payload:current?.payload??null,added:0,rejected:1};
  const inRange = (day: string) => !!day && day >= period.start && day <= period.end;
  let rejected = 0;
  if(app==="takeout"){
    const old=current?.payload as CheckPhoneTakeoutPayload|undefined,n=incoming as CheckPhoneTakeoutPayload;
    const prior=old?.orders??[];
    type Order=CheckPhoneTakeoutPayload["orders"][number];
    const dayOf=(r:Order)=>{const t=checkPhoneRecordDate(r.createdAt).order;return t===null?"":new Date(t).toISOString().slice(0,10);};
    const signature=(r:Order,day:string)=>key(r.shopName,JSON.stringify([day,r.category,r.amount,r.items.map(x=>typeof x==="string"?x:x.name).sort()]));
    const ids=new Set(prior.map(r=>r.id)),seen=new Set(prior.map(r=>signature(r,dayOf(r))));
    const fresh:Order[]=[];
    for(const row of n.orders??[]){
      const day=explicitCommunicationDay(row.createdAt),sig=signature(row,day);
      if(!inRange(day)||protectedCommunicationId(row.id)||!Number.isFinite(row.amount)||row.amount<0||!row.shopName.trim()||!row.items.length||
        !/^(?:已完成|已送达|已取消|订单已完成|订单已取消|completed|delivered|cancelled|canceled)$/i.test(row.status)||seen.has(sig)){rejected++;continue;}
      seen.add(sig);
      let id=`history-simulation:${day}:takeout:${row.id}`;while(ids.has(id))id+="_";ids.add(id);
      fresh.push({...row,id,createdAt:day});
    }
    const orders=[...prior,...fresh].sort((a,b)=>{
      const x=checkPhoneRecordDate(a.createdAt).order,y=checkPhoneRecordDate(b.createdAt).order;
      return x===null?(y===null?0:1):y===null?-1:y-x||Number(/\d{1,2}:\d{2}/.test(b.createdAt))-Number(/\d{1,2}:\d{2}/.test(a.createdAt));
    });
    return {payload:{...(old??{headerTitle:"外卖",headerSubtitle:"最近点了什么"}),orders},added:fresh.length,rejected};
  }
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
    transform:(row:T,id:string,day:string)=>T, reserved: Set<string> = new Set(), distinctDays = false,
  ) {
    for (const row of prior) reserved.add(row.id);
    const fingerprintOf = (row:T,day:string) => distinctDays ? JSON.stringify([key(...subject(row)),day]) : key(...subject(row));
    const keys = new Set(prior.map(row=>fingerprintOf(row,distinctDays && stamp ? checkPhoneEventDay(row,stamp(row)) : "")));
    const added:T[]=[];
    for (const row of rows) {
      const day = stamp ? historyDay(stamp(row)) : "";
      const fingerprint = fingerprintOf(row,day);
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
      }, new Set(), true);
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
      (r,id,day)=>({...r,id,createdAt:stableDate(day)}),reserved,true);
    const freshComments=appendRows(comments,next.comments ?? [],r=>r.createdAt,r=>[r.postTitle,r.body],
      (r,id,day)=>({...r,id,createdAt:stableDate(day)}),reserved,true);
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
      (r,id,day)=>({...r,id,createdAt:stableDate(day)}),new Set(),true);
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
  // Undated social formats have no per-comment date. Preserve the same
  // local interaction tree, with unique IDs in the scope of its new parent.
  function periodComments<T extends {id:string;authorName:string;text:string;replyTo?:string;replyToCommentId?:string}>(rows:readonly T[],parentId:string) {
    const valid = rows.filter(r=>r.authorName?.trim() && r.text?.trim());
    rejected+=rows.length-valid.length;
    const ids = new Map<string,number>();
    const ambiguous = new Set<string>();
    const commentId=(i:number)=>parentId+":comment:"+(i+1);
    valid.forEach((r,i)=>{
      if(ids.has(r.id))ambiguous.add(r.id);
      else ids.set(r.id,i);
    });
    return valid.map((r,i)=>{
      const target=r.replyToCommentId;
      const index=target&&!ambiguous.has(target)?ids.get(target):undefined;
      // Production parser permits replies to preceding comments only; enforce
      // that same constraint in merges (no cycles/cross-post targets).
      const targetId=index!==undefined&&index<i?commentId(index):undefined;
      return {id:commentId(i),authorName:r.authorName,text:r.text,historicalPeriod:{...period},
        replyToCommentId:targetId,replyTo:targetId?valid[index!].authorName:target?undefined:r.replyTo};
    });
  }
  const commentTotal=(count:number|undefined,rows:readonly unknown[])=>Math.max(Number.isFinite(count)?Number(count):0,rows.length);

  if (app==="bilibili") {
    const old=current?.payload as CheckPhoneBilibiliPayload | undefined, incoming=nextAs<CheckPhoneBilibiliPayload>();
    const history=old?.watchHistory??[], saved=old?.favorites??[];
    const ids=new Set([...history,...saved].map(r=>r.id));
    const watched=appendRows(history,incoming.watchHistory??[],r=>r.createdAt,r=>[r.title,r.upName+"\n"+r.visualDescription],dateRow,ids,true);
    const favorites=appendRows(saved,incoming.favorites??[],r=>r.createdAt,r=>[r.title,r.upName+"\n"+r.visualDescription],dateRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle}),watchHistory:[...history,...watched],favorites:[...saved,...favorites]},added:watched.length+favorites.length,rejected};
  }
  if (app==="youtube") {
    const old=current?.payload as CheckPhoneYoutubePayload | undefined, incoming=nextAs<CheckPhoneYoutubePayload>();
    const ids=new Set([...(old?.watchHistory??[]),...(old?.watchLater??[]),...(old?.likedVideos??[])].map(r=>r.id));
    const localVideo=<T extends {id:string;createdAt:string}>(r:T,id:string,day:string)=>({...dateRow(r,id,day),videoId:undefined,liveId:undefined,liveTag:undefined,cover:undefined});
    const history=old?.watchHistory??[], later=old?.watchLater??[], liked=old?.likedVideos??[];
    const watched=appendRows(history,incoming.watchHistory??[],r=>r.createdAt,r=>[r.title,r.channelName],localVideo,ids,true);
    const saved=appendRows(later,incoming.watchLater??[],r=>r.createdAt,r=>[r.title,r.channelName],localVideo,ids);
    const likes=appendRows(liked,incoming.likedVideos??[],r=>r.createdAt,r=>[r.title,r.channelName],localVideo,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle}),watchHistory:[...history,...watched],watchLater:[...later,...saved],likedVideos:[...liked,...likes]},added:watched.length+saved.length+likes.length,rejected};
  }
  if (app==="steam") {
    const old=current?.payload as CheckPhoneSteamPayload | undefined, incoming=nextAs<CheckPhoneSteamPayload>();
    const prior=old?.recentlyPlayed??[], library=old?.library??[], wish=old?.wishlist??[];
    const ids=new Set([...prior,...library,...wish].map(r=>r.id));
    // Existing progress/state and section membership are authoritative. A past
    // game cannot appear twice as an owned game, nor inflate today's totals.
    const titleKey=(r:{title?:string})=>key(r.title,"");
    const known=new Set([...prior,...library,...wish].filter(r=>r.title?.trim()).map(titleKey));
    function missing<T extends {title:string}>(rows:readonly T[]){
      return rows.filter(r=>{const k=titleKey(r);if(!r.title?.trim()||known.has(k)){rejected++;return false;}known.add(k);return true;});
    }
    // Invalid dated records must not reserve a title and suppress a valid row.
    const recentRows=(incoming.recentlyPlayed??[]).filter(r=>{const valid=inRange(historyDay(r.lastPlayedAt));if(!valid)rejected++;return valid;});
    const libraryRows=(incoming.library??[]).filter(r=>{const valid=inRange(historyDay(r.lastPlayedAt));if(!valid)rejected++;return valid;});
    const played=appendRows(prior,missing(recentRows),r=>r.lastPlayedAt,r=>[r.title,""],
      (r,id,day)=>({...r,id,lastPlayedAt:stableDate(day)}),ids);
    const owned=appendRows(library,missing(libraryRows),r=>r.lastPlayedAt,r=>[r.title,""],
      (r,id,day)=>({...r,id,lastPlayedAt:stableDate(day)}),ids);
    const wishes=appendRows(wish,missing(incoming.wishlist??[]),null,r=>[r.title,""],periodRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,profile:{name:"玩家",handle:"",bio:""}}),recentlyPlayed:[...prior,...played],library:[...library,...owned],wishlist:[...wish,...wishes]},added:played.length+owned.length+wishes.length,rejected};
  }
  if (app==="reading") {
    const old=current?.payload as CheckPhoneReadingPayload | undefined, incoming=nextAs<CheckPhoneReadingPayload>();
    const notes=old?.notes??[],highlights=old?.highlights??[],library=old?.libraryBooks??[],currentBooks=old?.currentBooks??[];
    const existing=[...currentBooks,...library];
    const byIdentity = new Map<string,CheckPhoneReadingPayload["libraryBooks"][number]>();
    for(const book of existing){const identity=key(book.title,book.author);if(!byIdentity.has(identity))byIdentity.set(identity,book);}
    const nextBooks = new Map([...(incoming.currentBooks??[]),...(incoming.libraryBooks??[])].map(b=>[b.id,b]));
    const ids=new Set([...existing,...notes,...highlights].map(b=>b.id));
    const addedBooks:CheckPhoneReadingPayload["libraryBooks"]=[];
    const knownRefs=new Map<string,string>();
    // Missing books are useful historical entries in their own right, even if
    // the model supplied no note. Do not start them or replace active progress.
    for(const book of nextBooks.values()){
      const identity=key(book.title,book.author);
      let current=byIdentity.get(identity);
      if(!current){
        let id=`history-period:${period.start}:${period.end}:book:${book.id}`;
        while(ids.has(id))id+="_";
        ids.add(id);
        current={...book,id,status:"paused",progressLabel:"未记录",historicalPeriod:{...period}} as CheckPhoneReadingPayload["libraryBooks"][number];
        byIdentity.set(identity,current);addedBooks.push(current);
      }
      knownRefs.set(book.id,current.id);
    }
    const bookRef=(id:string)=>knownRefs.get(id)??existing.find(b=>b.id===id)?.id;
    const validNotes=(incoming.notes??[]).flatMap(n=>{const bookId=bookRef(n.bookId);return bookId?[{...n,bookId}]:[];});
    const validHighlights=(incoming.highlights??[]).flatMap(h=>{const bookId=bookRef(h.bookId);return bookId?[{...h,bookId}]:[];});
    rejected+=(incoming.notes?.length??0)-validNotes.length+(incoming.highlights?.length??0)-validHighlights.length;
    const resolved=appendRows(notes,validNotes,n=>n.updatedLabel,n=>[n.bookId+"\n"+n.title,n.body],(n,id,day)=>({...n,id,updatedLabel:day}),ids);
    const excerpts=appendRows(highlights,validHighlights,null,h=>[h.bookId+"\n"+h.quote,h.chapterLabel+"\n"+h.note],periodRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle,currentBooks:[],profile:{status:"",updatedLabel:""}}),
      libraryBooks:[...library,...addedBooks],notes:[...notes,...resolved],highlights:[...highlights,...excerpts]},added:addedBooks.length+resolved.length+excerpts.length,rejected};
  }
  if (app==="music") {
    const old=current?.payload as CheckPhoneMusicPayload | undefined,incoming=nextAs<CheckPhoneMusicPayload>();
    const recent=old?.recentTracks??[],liked=old?.likedTracks??[],lists=old?.playlists??[];
    const ids=new Set([...recent,...liked,...lists].map(r=>r.id));
    const byTrack=new Map<string,string>();
    for(const row of [...recent,...liked])if(!byTrack.has(key(row.title,row.artist)))byTrack.set(key(row.title,row.artist),row.id);
    const refs=new Map<string,string>();
    function addTracks(prior:CheckPhoneMusicPayload["recentTracks"],items:CheckPhoneMusicPayload["recentTracks"],isLiked:boolean){
      const section=new Map(prior.map(r=>[key(r.title,r.artist),r.id]));
      const added=appendRows(prior,items,null,r=>[r.title,r.artist],(r,id)=>({...r,id,liked:isLiked||r.liked===true}),ids);
      for(const r of added)section.set(key(r.title,r.artist),r.id);
      for(const r of items){
        const identity=key(r.title,r.artist);
        const id=section.get(identity);
        if(id){
          if(!byTrack.has(identity))byTrack.set(identity,id);
          refs.set(r.id,byTrack.get(identity)!);
        }
      }
      return added;
    }
    const tracks=addTracks(recent,incoming.recentTracks??[],false);
    const likes=addTracks(liked,incoming.likedTracks??[],true);
    const mapped=(incoming.playlists??[]).map(l=>({...l,trackIds:[...new Set(l.trackIds.map(id=>refs.get(id)??[...recent,...liked].find(t=>t.id===id)?.id).filter((id):id is string=>!!id))]}));
    rejected+=mapped.filter(l=>!l.trackIds.length).length;
    const playlists=appendRows(lists,mapped.filter(l=>l.trackIds.length),null,l=>[l.title,l.trackIds.join(",")],periodRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,profile:{nickname:"音乐",listeningMood:"",monthlyMinutesLabel:"",topArtistLabel:""}}),
      recentTracks:[...recent,...tracks],likedTracks:[...liked,...likes],playlists:[...lists,...playlists]},added:tracks.length+likes.length+playlists.length,rejected};
  }
  if (app==="douyin") {
    const old=current?.payload as CheckPhoneDouyinPayload | undefined,n=nextAs<CheckPhoneDouyinPayload>();
    const sections=["works","savedVideos","likedVideos"] as const;
    const ids=new Set(sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)));
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:{name:"抖音",handle:"",bio:""},works:[],savedVideos:[],likedVideos:[]} as CheckPhoneDouyinPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],r=>r.createdAt,r=>[r.title,r.caption],(r,id,day)=>{const comments=nested(r.comments??[],id,day);return {...dateRow(r,id,day),comments,commentCount:commentTotal(r.commentCount,comments)};},ids,k==="works");
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    return {payload,added:total,rejected};
  }
  if (app==="instagram") {
    const old=current?.payload as CheckPhoneInstagramPayload | undefined,n=nextAs<CheckPhoneInstagramPayload>();
    const prior=old?.posts??[];
    const rows=appendRows(prior,n.posts??[],r=>r.createdAt,r=>[r.caption,r.imageDescription??""],(r,id,day)=>{
      const comments=nested(r.comments??[],id,day);
      return {...dateRow(r,id,day),comments,commentCount:commentTotal(r.commentCount,comments)};
    },new Set((old?.highlights??[]).map(r=>r.id)),true);
    const highlights=old?.highlights??[];
    const saved=appendRows(highlights,n.highlights??[],null,r=>[r.title,r.description],periodRow,new Set([...prior,...rows].map(r=>r.id)));
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:{name:"Instagram",username:"",bio:"",followingCount:0,followerCount:0}}),posts:[...prior,...rows],highlights:[...highlights,...saved]},added:rows.length+saved.length,rejected};
  }
  if (app==="xiaohongshu") {
    const old=current?.payload as CheckPhoneXiaohongshuPayload | undefined,n=nextAs<CheckPhoneXiaohongshuPayload>();
    const sections=["homeNotes","videoNotes","myNotes"] as const;
    const ids=new Set([...sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)),...(old?.messageThreads??[]).map(r=>r.id)]);
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:{name:"小红书",bio:"",followingCount:0,followerCount:0,likedAndSavedCount:0},homeNotes:[],videoNotes:[],myNotes:[],messageOverview:{likesAndSavesCount:0,newFollowersCount:0,commentsAndMentionsCount:0},messageThreads:[]} as CheckPhoneXiaohongshuPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],null,r=>[r.authorName+"\n"+r.title,r.body],(r,id)=>{const comments=periodComments(r.comments??[],id);return {...r,id,comments,commentCount:commentTotal(r.commentCount,comments)};},ids);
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
      const rows=appendRows(prior,n[k]??[],null,r=>[r.authorName,r.body],(r,id)=>{const comments=periodComments(r.comments??[],id);return {...r,id,comments,commentCount:commentTotal(r.commentCount,comments)};},ids);
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    return {payload,added:total,rejected};
  }
  if (app==="email") {
    const old=current?.payload as CheckPhoneEmailPayload | undefined,n=nextAs<CheckPhoneEmailPayload>();
    const prior=old?.emails??[];
    const inbox=(n.emails??[]).filter(r=>!/(?:验证码|登录密码|找回密码|银行账单|交易凭证|付款链接|verification code|password reset)/i.test(r.subject+"\n"+r.body));
    rejected+=(n.emails?.length??0)-inbox.length;
    const fictional=(address:string)=>{
      const match=address.match(/^([a-z0-9._%+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i);
      if(!match)return "";
      return /^(?:example\.(?:com|net|org)|(?:[a-z0-9-]+\.)+(?:example|test|invalid))$/i.test(match[2])
        ? address : match[1]+"@"+match[2]+".example";
    };
    const redact=(text:string)=>text.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,value=>fictional(value)||"[模拟地址]");
    const rows=appendRows(prior,inbox.map(r=>({...r,body:redact(r.body),subject:redact(r.subject),preview:redact(r.preview??"")})),r=>r.timeLabel,r=>[r.subject,r.body],
      (r,id,day)=>({...r,id,timeLabel:day,senderAddress:fictional(r.senderAddress??""),recipientLabel:redact(r.recipientLabel||"本地收件箱"),unread:false,attachmentLabel:r.attachmentLabel?redact(r.attachmentLabel):undefined}),new Set(),true);
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle}),emails:[...prior,...rows]},added:rows.length,rejected};
  }
  if (app==="shopping") {
    const old=current?.payload as CheckPhoneShoppingPayload | undefined,n=nextAs<CheckPhoneShoppingPayload>();
    const viewed=old?.recentlyViewed??[],saved=old?.savedItems??[],recommended=old?.recommendations??[],orders=old?.orders??[];
    const ids=new Set([...viewed,...saved,...recommended,...(old?.cartItems??[]),...orders].map(r=>r.id));
    const browse=appendRows(viewed,n.recentlyViewed??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    const favorites=appendRows(saved,n.savedItems??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    const recommendations=appendRows(recommended,n.recommendations??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    // Historical orders are completed/cancelled local shopping records only.
    // They never receive recipient, delivery, payment, account or transaction references.
    const ended = /^(?:已(?:收货|签收|完成|送达|取消|退款|关闭)|交易(?:完成|成功|关闭)|订单(?:完成|取消|关闭)|已退货|completed|delivered|cancelled|canceled|refunded)$/i;
    const orderKey = (r:CheckPhoneShoppingPayload["orders"][number])=>JSON.stringify([
      explicitCommunicationDay(r.timeLabel??""),key(r.merchantLabel,r.totalLabel),
      (r.items??[]).map(item=>key(item.title,item.quantityLabel+" "+item.priceLabel)).sort()
    ]);
    const orderKeys=new Set(orders.map(orderKey));
    const itemIds = new Set(orders.flatMap(order=>(order.items??[]).map(item=>item.id)));
    const priorIds=new Set(orders.map(row=>row.id));
    const freshOrders: CheckPhoneShoppingPayload["orders"] = [];
    for(const order of n.orders??[]){
      const day=explicitCommunicationDay(order.timeLabel??"");
      const fingerprint=orderKey(order);
      if(!inRange(day)||!order.id||!ended.test(order.statusLabel??"")||!order.merchantLabel?.trim()||!order.totalLabel?.trim()||
        !order.summary?.trim()||!order.items?.length||protectedCommunicationId(order.id)||orderKeys.has(fingerprint)){
        rejected++;continue;
      }
      orderKeys.add(fingerprint);
      let id="history-simulation:"+day+":shopping-order:"+order.id;
      while(ids.has(id)||priorIds.has(id))id+="_";
      ids.add(id);
      const items=order.items.map((item,index)=>{
        let itemId=id+":item:"+index;
        while(itemIds.has(itemId))itemId+="_";
        itemIds.add(itemId);
        return {id:itemId,title:item.title,merchantLabel:item.merchantLabel,priceLabel:item.priceLabel,
          quantityLabel:item.quantityLabel,subtitle:item.subtitle,detail:item.detail,previewIcon:item.previewIcon,tone:item.tone};
      });
      freshOrders.push({id,timeLabel:day,statusLabel:order.statusLabel,totalLabel:order.totalLabel,merchantLabel:order.merchantLabel,
        summary:order.summary,note:order.note,items});
    }
    rejected+=(n.cartItems?.length??0);
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,searchHint:n.searchHint,
      stats:{pendingCount:0,cartCount:0,savedCount:0},cartItems:[]}),
      recentlyViewed:[...viewed,...browse],savedItems:[...saved,...favorites],recommendations:[...recommended,...recommendations],orders:[...orders,...freshOrders]},
      added:browse.length+favorites.length+recommendations.length+freshOrders.length,rejected};
  }
  function nextAs<T>() {return incoming as T;}
  const old = current?.payload as CheckPhoneBrowserPayload | undefined;
  const next = incoming as CheckPhoneBrowserPayload;
  const prior = old?.history ?? [], bookmarks = old?.bookmarks ?? [];
  const ids = new Set([...prior,...bookmarks].map(row=>row.id));
  const browserFingerprint=(row:CheckPhoneBrowserPayload["history"][number],day:string)=>JSON.stringify([key(row.title,row.content),recalledBrowserUrlLabel(row.urlLabel),day]);
  const keys = new Set(prior.map(row=>browserFingerprint(row,checkPhoneEventDay(row,row.createdAt))));
  const added: CheckPhoneBrowserPayload["history"] = [];
  for (const row of next.history ?? []) {
    const day = historyDay(row.createdAt);
    const fingerprint = browserFingerprint(row,day);
    if (!inRange(day) || keys.has(fingerprint)) { rejected++; continue; }
    keys.add(fingerprint);
    let id = "history-simulation:" + day + ":" + row.id;
    while(ids.has(id)) id += "_";
    ids.add(id);
    // Date precision remains independent of the ordinary, locally simulated
    // site identity. Do not erase the model's site name/address.
    const [year,month,date] = day.split("-").map(Number);
    added.push({...row,id,createdAt:new Date(year,month-1,date).toISOString(),
      siteTitle:row.siteTitle?.trim() || undefined,urlLabel:recalledBrowserUrlLabel(row.urlLabel) || "未记录网址"});
  }
  const bookmarkRows=(next.bookmarks??[]).filter(row=>typeof row.title==="string"&&!!row.title.trim()&&typeof row.content==="string"&&!!row.content.trim());
  rejected+=(next.bookmarks?.length??0)-bookmarkRows.length;
  const saved = appendRows(bookmarks,bookmarkRows,null,
    row=>[row.title,row.content+"\n"+(recalledBrowserUrlLabel(row.urlLabel)||"")],
    (row,id)=>({...row,id,siteTitle:row.siteTitle?.trim() || undefined,urlLabel:recalledBrowserUrlLabel(row.urlLabel)||"未记录网址"}),ids);
  return {payload:{...(old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle}),
    history:[...prior,...added],bookmarks:[...bookmarks,...saved]},added:added.length+saved.length,rejected};
}
