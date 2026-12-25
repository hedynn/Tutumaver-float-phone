import { checkPhoneRecordDate, checkPhoneEventDay, checkPhoneHistoricalDayFromId } from "./checkphone-record-date";
import type { MemoryEntry } from "./memory-types";
import type { CheckPhoneAppId, CheckPhoneTelegramPayload, CheckPhoneTakeoutPayload, CheckPhoneChatPayload, CheckPhoneChatBubble, CheckPhoneMessagesPayload, CheckPhonePhonePayload, CheckPhoneBilibiliPayload, CheckPhoneYoutubePayload, CheckPhoneSteamPayload, CheckPhoneReadingPayload, CheckPhoneMusicPayload, CheckPhoneDouyinPayload, CheckPhoneInstagramPayload, CheckPhoneXiaohongshuPayload, CheckPhoneWeiboPayload, CheckPhoneEmailPayload, CheckPhoneShoppingPayload, CheckPhoneBrowserPayload, CheckPhoneNotesPayload, CheckPhonePhotosPayload, CheckPhoneRedditPayload, CheckPhoneDoubanPayload, CheckPhoneSnapshot } from "./checkphone-config";

export type CheckPhoneHistoricalPeriod = { start: string; end: string };
// The normal app contract owns the content; this table only identifies
// supported recall entry points. Actual native bridges remain isolated.
export const historicalPhoneSections = {
  notes:"备忘录", browser:"浏览器", photos:"相册", reddit:"Reddit", douban:"豆瓣", bilibili:"哔哩哔哩",
  youtube:"YouTube", steam:"Steam", reading:"阅读", music:"音乐", douyin:"抖音", instagram:"Instagram",
  xiaohongshu:"小红书", weibo:"微博", email:"邮箱", chat:"聊天", messages:"信息", phone:"电话",
  assets:"资产", telegram:"Telegram", takeout:"外卖", shopping:"购物",
} as const;
export type CheckPhoneHistoricalApp = keyof typeof historicalPhoneSections;
export type CheckPhoneHistoricalCommunicationPolicy = {
  allowNpcName: (name:string)=>boolean;
  allowGroupName: (name:string)=>boolean;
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
      for(const field of ["updatedLabel","updatedAt","shotAtLabel","lastPlayedAt","createdAt","timeLabel"]){
        if(typeof row[field]!=="string"||!text(row[field]))continue;
        const order=checkPhoneRecordDate(text(row[field])).order;
        if(order===null)return null;
        const day=row.historicalClockKnown===true ? checkPhoneEventDay({id:row.id,historicalClockKnown:true},text(row[field]))
          : new Date(order).toISOString().slice(0,10);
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
      if(["messageThreads","cartItems","nativeRefs","albums"].includes(section))continue;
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
        const detail=[fields(row,["body","caption","description","context","innerThought","summary","transcript","content","detail","subtitle","note","curatorNote","quote","chapterLabel","text","locationLabel","visualDescription","imageDescription","stateNote","feeling","saveReason","reason","statusLabel","totalLabel"]),items].filter(Boolean).join(" · ");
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

function explicitCommunicationDay(value:unknown) {
  if(typeof value!=="string")return "";
  // Accept ordinary complete date labels and their clock values, while
  // requiring a calendar day that can be checked against the selected range.
  return historyDay(value) || checkedDay(value.match(/^(\d{4}-\d{2}-\d{2})[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)?.[1] ?? "");
}
function historicalClockKnown(raw:string) {
  return /(?:T|\s)\d{2}:\d{2}/.test(raw);
}
function historicalStoredTime(raw:string,day:string) {
  const clock=raw.match(/(?:T|\s)(\d{2}:\d{2}(?::\d{2})?)/)?.[1];
  return clock && explicitCommunicationDay(raw) === day ? day+" "+clock : day;
}
function historicalStoredInstant(raw:string,day:string) {
  const canonical=raw.replace(" ","T");
  if(historicalClockKnown(raw) && explicitCommunicationDay(raw) === day && Number.isFinite(Date.parse(canonical))) return canonical;
  const [y,m,d]=day.split("-").map(Number);
  return new Date(y,m-1,d).toISOString();
}
// A date-only row may describe the same event as a fully timed row; avoid
// duplicating it. Two distinct explicit clocks on the same day are events.
function historicalClockKey(row:{id:string;historicalClockKnown?:boolean},raw:string) {
  if(!historicalClockKnown(raw)||(checkPhoneHistoricalDayFromId(row.id)&&row.historicalClockKnown!==true))return "";
  const day=explicitCommunicationDay(raw);
  const label=historicalStoredTime(raw,day);
  const order=day?checkPhoneRecordDate(label).order:null;
  return order===null?"":String(order);
}
function rememberHistoricalClock(index:Map<string,Set<string>>,key:string,clock:string) {
  const stamps=index.get(key)??new Set<string>();
  stamps.add(clock);index.set(key,stamps);
}
function duplicateHistoricalClock(index:Map<string,Set<string>>,key:string,clock:string) {
  const stamps=index.get(key);
  return !!stamps&&(!clock||stamps.has("")||stamps.has(clock));
}
const historicalNameKey=(name:string)=>name.normalize("NFKC").trim().replace(/\s+/g,"").toLowerCase();
const protectedCommunicationId=(id:string)=>/^(?:real[:_-]|native[:_-]|sms:|shared:|play:|playthread:|reconcile:)/i.test(id);
// Ordinary SMS types are local display data, not payment or message delivery.
const smsKindKey=(value:string)=>{
  const kind=historicalNameKey(value??"");
  if(/^(?:personal|私聊|私人|个人|私人事务)$/.test(kind))return "personal";
  if(/^(?:service|服务|系统服务|系统通知|服务消息|服务通知)$/.test(kind))return "service";
  if(/^(?:logistics|快递|快递通知|物流|物流通知)$/.test(kind))return "logistics";
  if(/^(?:transaction|银行|银行通知|支付提醒|交通出行)$/.test(kind))return "transaction";
  return kind;
};

/** Local virtual state advances across successive recall periods. A later
 * ordinary generation is authoritative; backfilling earlier history must not
 * rewind it. Legacy snapshots have no marker, so infer only unambiguous
 * exclusively recalled rows, never mixed/native/ordinary records. */
function historicalStateBoundary(current:CheckPhoneSnapshot|null):string|null {
  if(!current?.payload || typeof current.payload!=="object")return "";
  const entries=Object.entries(current.payload as Record<string,unknown>)
    .filter(([name,value])=>name!=="verifiedContactNotes"&&Array.isArray(value))
    .flatMap(([,value])=>value as unknown[]);
  if(current.historicalStateAt===null)return null;
  const marker=typeof current.historicalStateAt==="string"?checkedDay(current.historicalStateAt):"";
  if(!entries.length)return marker||"";
  let latest="";
  // A backup merge can attach ordinary messages/comments to a recalled
  // parent while retaining the parent ID and snapshot marker.
  const pending=[...entries];
  for(let i=0;i<pending.length;i++){
    const row=pending[i];
    if(!row||typeof row!=="object")return null;
    const record=row as {id?:string;historicalContinuityInvalidated?:boolean;messages?:unknown[];comments?:unknown[]};
    if(Array.isArray(record.messages))pending.push(...record.messages);
    if(Array.isArray(record.comments))pending.push(...record.comments);
    if(typeof record.id!=="string"||record.historicalContinuityInvalidated)return null;
    const day=checkedDay(checkPhoneHistoricalDayFromId(record.id));
    const periodEnd=record.id.match(/^history-period:\d{4}-\d{2}-\d{2}:(\d{4}-\d{2}-\d{2}):/)?.[1] ??
      record.id.match(/^history-simulation:album:\d{4}-\d{2}-\d{2}:(\d{4}-\d{2}-\d{2})/)?.[1];
    const when=day||checkedDay(periodEnd??"");
    if(!when)return null;
    if(when>latest)latest=when;
  }
  return marker>latest?marker:latest;
}
export function canAdvanceCheckPhoneHistoricalState(current:CheckPhoneSnapshot|null,period:CheckPhoneHistoricalPeriod):boolean {
  const boundary=historicalStateBoundary(current);
  return boundary!==null&&(!boundary||period.end>boundary);
}
function appendHistoricalCommunications(
  app:"chat"|"messages"|"phone"|"telegram", current:CheckPhoneSnapshot|null, incoming:unknown, period:CheckPhoneHistoricalPeriod,
  policy:CheckPhoneHistoricalCommunicationPolicy|undefined, advanceState:boolean,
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
  const sortLabels=(a:string,b:string)=>{
    const x=checkPhoneRecordDate(a).order,y=checkPhoneRecordDate(b).order;
    return x===null?(y===null?0:1):y===null?-1:x-y||Number(historicalClockKnown(a))-Number(historicalClockKnown(b));
  };
  // Preserve distinct precise occurrences of the same text; an existing
  // date-only record is ambiguous, so it still blocks a duplicate same-day row.
  const sameClockOrUnknown=(a:string,b:string)=>!historicalClockKnown(a)||!historicalClockKnown(b)||
    checkPhoneRecordDate(a).order===checkPhoneRecordDate(b).order;
  type LocalThread = {id:string;messages:CheckPhoneChatBubble[];preview:string;timeLabel:string};
  const priorSafe=(row:LocalThread)=>!protectedCommunicationId(row.id)&&row.messages.every(m=>!protectedCommunicationId(m.id)&&!m.senderId);
  const groupSenderSafe=(m:CheckPhoneChatBubble)=>!!m.authorLabel&&
    (m.direction==="outgoing" ? policy.isOwnerName(m.authorLabel) : m.direction==="incoming"&&policy.allowNpcName(m.authorLabel));

  function mergeThreads<T extends LocalThread>(
    prior:readonly T[], incoming:readonly T[], section:string,
    nameOf:(row:T)=>string, safe:(row:T)=>boolean,
    makeNew:(row:T,id:string,messages:CheckPhoneChatBubble[])=>T,
    acceptMessage:(m:CheckPhoneChatBubble)=>boolean,
    ids:Set<string>,messageIds:Set<string>,
    onLatest?:(row:T,latest:CheckPhoneChatBubble)=>T,
    canContinue?:(old:T,next:T)=>boolean,
    identityOf?:(row:T)=>string,
  ) {
    const result=[...prior];
    for(const generated of incoming){
      // Never accept a thread claiming a projected/native ID or an ambiguous same-name container.
      if(protectedCommunicationId(generated.id)||!safe(generated)){rejected+=generated.messages.length||1;continue;}
      const matches=result.map((row,index)=>({row,index})).filter(({row})=>identityOf
        ?identityOf(row)===identityOf(generated):nameMatches(nameOf(row),nameOf(generated)));
      if(matches.length>1||(matches.length===1&&(!safe(matches[0].row)||!priorSafe(matches[0].row)||(canContinue&&!canContinue(matches[0].row,generated))))){rejected+=generated.messages.length||1;continue;}
      const priorThread=matches[0]?.row;
      const existing=priorThread?.messages??[];
      const signature=(m:CheckPhoneChatBubble,day:string)=>JSON.stringify([day,m.direction,historicalNameKey(m.authorLabel??""),m.text.normalize("NFKC").trim()]);
      const keys=new Map<string,string[]>();
      const register=(sig:string,time:string)=>keys.set(sig,[...(keys.get(sig)??[]),time]);
      for(const m of existing)register(signature(m,checkPhoneEventDay(m,m.timeLabel)),m.timeLabel);
      const fresh:CheckPhoneChatBubble[]=[];
      for(const m of generated.messages){
        const day=explicitCommunicationDay(m.timeLabel);
        const sig=signature(m,day);
        if(!inRange(day)||!m.text.trim()||!["incoming","outgoing"].includes(m.direction)||protectedCommunicationId(m.id)||m.senderId||!acceptMessage(m)||
          keys.get(sig)?.some(time=>sameClockOrUnknown(time,m.timeLabel))){
          rejected++;continue;
        }
        const timeLabel=historicalStoredTime(m.timeLabel,day);
        register(sig,timeLabel);
        const id=reserve(`history-simulation:${day}:${section}:message:${m.id}`,messageIds);
        // Explicitly construct a plain local bubble; no sender identity or
        // native metadata from model. Retain valid explicit clock and text.
        fresh.push({id,text:m.text,timeLabel,direction:m.direction,...(section==="group" ? {authorLabel:m.authorLabel}: {}),
          ...(historicalClockKnown(m.timeLabel)?{historicalClockKnown:true}:{})});
      }
      if(!fresh.length)continue;
      fresh.sort((a,b)=>sortLabels(a.timeLabel,b.timeLabel));
      added+=fresh.length;
      if(!priorThread){
        const id=reserve(`history-simulation:${checkPhoneEventDay(fresh[0],fresh[0].timeLabel)}:${section}:thread:${generated.id}`,ids);
        result.push(makeNew(generated,id,fresh));
        continue;
      }
      // Existing relative labels stay at the recent end. Date-only values
      // remain older than known clock times on the same calendar day.
      const combined=[...existing,...fresh].sort((a,b)=>sortLabels(a.timeLabel,b.timeLabel));
      const last=combined[combined.length-1];
      const next={...priorThread,...(advanceState?makeNew(generated,priorThread.id,combined):{}),messages:combined} as T;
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
      (r,id,messages)=>({id,name:r.name,tagLabel:r.tagLabel,muted:r.muted,pinned:r.pinned,messages,preview:messages.at(-1)!.text,timeLabel:messages.at(-1)!.timeLabel}),()=>true,ids,messageIds);
    const newGroups=mergeThreads(groups,n.groups??[],"group",r=>r.name,
      r=>policy.allowGroupName(r.name)&&r.messages.some(m=>m.direction==="incoming"&&groupSenderSafe(m)),
      (r,id,messages)=>({id,name:r.name,muted:r.muted,messages,preview:messages.at(-1)!.text,timeLabel:messages.at(-1)!.timeLabel,
        activityLabel:messages.at(-1)!.timeLabel,memberCountLabel:r.memberCountLabel||String(1+new Set(messages.filter(m=>m.direction==="incoming").map(m=>historicalNameKey(m.authorLabel!))).size)}),
      groupSenderSafe,ids,messageIds,(r,last)=>({...r,activityLabel:last.timeLabel}),
      (a,b)=>a.messages.every(groupSenderSafe)&&a.messages.some(m=>m.direction==="incoming"&&b.messages.some(n=>n.direction==="incoming"&&groupSenderSafe(n)&&nameMatches(m.authorLabel!,n.authorLabel!))));
    const contacts=[...(old?.contacts??[])];
    for(const row of n.contacts??[]){
      if(!row.id||protectedCommunicationId(row.id)||row.personId||!row.name?.trim()||
        !policy.allowNpcName(row.name)||!row.note?.trim()||!row.relationLabel?.trim()||!row.tagLabel?.trim()){
        rejected++;continue;
      }
      const day=explicitCommunicationDay(row.recentLabel||"");
      // An actual explicit date outside the period is invalid. An undated
      // directory entry is allowed, but a relative label must not become today.
      if(day&&!inRange(day)){rejected++;continue;}
      const recentLabel=day?historicalStoredTime(row.recentLabel,day):"";
      const matches=contacts.map((r,i)=>({r,i})).filter(({r})=>typeof r.name==="string"&&nameMatches(r.name,row.name));
      if(matches.length>1){rejected++;continue;}
      const previous=matches[0]?.r;
      if(previous){
        if(previous.personId||protectedCommunicationId(previous.id)){rejected++;continue;}
        // Old nonempty metadata is authoritative. Repair only missing/generic
        // labels so a recalled contact can supply real detail, not overwrite.
        const next={...previous,
          tagLabel:advanceState||!previous.tagLabel||/^(?:联系人|补充会话)$/.test(previous.tagLabel)?row.tagLabel:previous.tagLabel,
          relationLabel:advanceState||!previous.relationLabel||previous.relationLabel==="关系"?row.relationLabel:previous.relationLabel,
          recentLabel:advanceState?recentLabel||previous.recentLabel:previous.recentLabel||recentLabel,note:advanceState?row.note:previous.note||row.note};
        if(JSON.stringify(next)!==JSON.stringify(previous)){contacts[matches[0].i]=next;added++;}
        else rejected++;
      } else {
        contacts.push({id:reserve(`history-period:${period.start}:${period.end}:chat:contact:${row.id}`,ids),
          name:row.name,tagLabel:row.tagLabel,relationLabel:row.relationLabel,recentLabel,note:row.note});
        added++;
      }
    }
    // Verified metadata must already have been authorized against the roster
    // at request start AND completion. It neither creates a contact nor
    // fabricates a shared communication. Never replace a current note.
    const verifiedContactNotes=[...(old?.verifiedContactNotes??[])];
    const receivedNotes=n.verifiedContactNotes??[];
    const duplicateKeys=new Set(receivedNotes.filter((r,i)=>receivedNotes.findIndex(v=>v.key===r.key)!==i).map(r=>r.key));
    for(const row of receivedNotes){
      if(!row.key?.trim()||!row.note?.trim()||duplicateKeys.has(row.key))continue;
      const index=verifiedContactNotes.findIndex(r=>r.key===row.key);
      if(index<0){verifiedContactNotes.push({key:row.key,note:row.note});added++;}
      else if((advanceState||!verifiedContactNotes[index].note?.trim())&&verifiedContactNotes[index].note!==row.note){verifiedContactNotes[index]={key:row.key,note:row.note};added++;}
    }
    type Moment=CheckPhoneChatPayload["momentsFeed"][number];
    type Comment=Moment["comments"][number];
    const momentsFeed=[...(old?.momentsFeed??[])];
    const commentIds=new Set(momentsFeed.flatMap(row=>(row.comments??[]).map(c=>c.id)));
    const momentPayloadKey=(r:Moment,day:string)=>JSON.stringify([historicalNameKey(r.authorLabel),day,r.body.normalize("NFKC").trim(),(r.photoDescription||r.mediaLabel||"").normalize("NFKC").trim()]);
    const commentKey=(r:Comment,day:string)=>JSON.stringify([historicalNameKey(r.authorLabel),day,r.text.normalize("NFKC").trim()]);
    const authorizeComment=(r:Comment)=>policy.allowNpcName(r.authorLabel)||policy.isOwnerName(r.authorLabel);
    for(const row of n.momentsFeed??[]){
      if(!row.id||protectedCommunicationId(row.id)||row.authorId||!row.authorLabel?.trim()||!policy.allowNpcName(row.authorLabel)||
        !row.body?.trim()){rejected++;continue;}
      const day=explicitCommunicationDay(row.timeLabel||"");
      if(!inRange(day)){rejected++;continue;}
      const sig=momentPayloadKey(row,day);
      const matches=momentsFeed.map((r,i)=>({r,i})).filter(({r})=>typeof r.authorLabel==="string"&&typeof r.body==="string"&&
        momentPayloadKey(r,checkPhoneEventDay(r,r.timeLabel))===sig&&sameClockOrUnknown(r.timeLabel,row.timeLabel));
      // A matching real post is never an entry point for synthetic comments.
      if(matches.length>1||matches.some(({r})=>protectedCommunicationId(r.id)||!!r.authorId)){rejected++;continue;}
      const priorMoment=matches[0]?.r;
      const previousComments=priorMoment?.comments??[];
      const id=priorMoment?.id??reserve(`history-simulation:${day}:chat:moment:${row.id}`,ids);
      const freshComments:Comment[]=[];
      const authorLabels=new Set(previousComments.map(c=>historicalNameKey(c.authorLabel)));
      const keys=new Map<string,string[]>();
      const register=(sig:string,time:string)=>keys.set(sig,[...(keys.get(sig)??[]),time]);
      for(const c of previousComments)register(commentKey(c,checkPhoneEventDay(c,c.timeLabel)),c.timeLabel);
      const parentTime=historicalStoredTime(row.timeLabel,day);
      const parentRank=checkPhoneRecordDate(priorMoment?.timeLabel||parentTime).order;
      for(const c of row.comments??[]){
        if(!c.id||!c.text?.trim()||!c.authorLabel?.trim()||protectedCommunicationId(c.id)||!authorizeComment(c)){rejected++;continue;}
        const commentDay=explicitCommunicationDay(c.timeLabel||"");
        if(!inRange(commentDay)||commentDay<day){rejected++;continue;}
        const timeLabel=historicalStoredTime(c.timeLabel,commentDay);
        const rank=checkPhoneRecordDate(timeLabel).order;
        const sig=commentKey(c,commentDay);
        if((historicalClockKnown(c.timeLabel)&&parentRank!==null&&rank!==null&&rank<parentRank)||
          keys.get(sig)?.some(time=>sameClockOrUnknown(time,c.timeLabel))){rejected++;continue;}
        register(sig,timeLabel);
        const replyToLabel=c.replyToLabel&&authorLabels.has(historicalNameKey(c.replyToLabel))?c.replyToLabel:undefined;
        authorLabels.add(historicalNameKey(c.authorLabel));
        freshComments.push({id:reserve(`history-simulation:${commentDay}:chat:moment-comment:${id}:${c.id}`,commentIds),authorLabel:c.authorLabel,timeLabel,
          text:c.text,replyToLabel,...(historicalClockKnown(c.timeLabel)?{historicalClockKnown:true}:{})});
      }
      if(priorMoment){
        if(!freshComments.length){rejected++;continue;}
        const comments=[...previousComments,...freshComments].sort((a,b)=>sortLabels(a.timeLabel,b.timeLabel));
        const priorCount=Number(priorMoment.commentCountLabel?.match(/\d+/)?.[0]||0);
        momentsFeed[matches[0].i]={...priorMoment,comments,commentCountLabel:`${Math.max(comments.length,priorCount+freshComments.length)} 评论`};
        added+=freshComments.length;
      } else {
        const comments=freshComments.sort((a,b)=>sortLabels(a.timeLabel,b.timeLabel));
        momentsFeed.push({id,authorLabel:row.authorLabel,authorAccent:row.authorAccent,
          timeLabel:parentTime,body:row.body,mediaLabel:row.mediaLabel,photoDescription:row.photoDescription,
          likeCountLabel:row.likeCountLabel,commentCountLabel:`${Math.max(comments.length,Number(row.commentCountLabel?.match(/\d+/)?.[0]||0))} 评论`,comments,
          ...(historicalClockKnown(row.timeLabel)?{historicalClockKnown:true}:{})});
        added+=1+comments.length;
      }
    }
    // No blanket reordering on existing contact/real rows. Recalled Moments
    // are inserted once, and displayed latest first by their explicit labels.
    const momentRank=(row:Moment)=>checkPhoneRecordDate(row.timeLabel||"",current?.updatedAt).order;
    momentsFeed.sort((a,b)=>{
      const x=momentRank(a),y=momentRank(b);
      return x===null?(y===null?0:1):y===null?-1:y-x;
    });
    return {payload:{...(old??{headerTitle:"聊天",headerSubtitle:"真实互动与补充内容"}),conversations,groups:newGroups,
      contacts,momentsFeed,...(verifiedContactNotes.length?{verifiedContactNotes}:{})},added,rejected};
  }
  if(app==="messages"){
    const old=current?.payload as CheckPhoneMessagesPayload|undefined,n=incoming as CheckPhoneMessagesPayload;
    const prior=old?.threads??[];
    const ids=new Set(prior.map(r=>r.id)),messageIds=new Set(prior.flatMap(r=>r.messages.map(m=>m.id)));
    const threads=mergeThreads(prior,n.threads??[],"sms",r=>r.sender,
      r=>!r.avatarPersonId&&policy.allowNpcName(r.sender)&&!!r.kind?.trim(),
      (r,id,messages)=>({id,sender:r.sender,kind:r.kind,unread:r.unread,muted:r.muted,messages,preview:messages.at(-1)!.text,timeLabel:messages.at(-1)!.timeLabel}),
      ()=>true,ids,messageIds,undefined,undefined,
      r=>JSON.stringify([historicalNameKey(r.sender),smsKindKey(r.kind)]));
    return {payload:{...(old??{headerTitle:"信息",headerSubtitle:"通知与短信"}),threads},added,rejected};
  }
  if(app==="telegram"){
    const old=current?.payload as CheckPhoneTelegramPayload|undefined,n=incoming as CheckPhoneTelegramPayload;
    type Thread=CheckPhoneTelegramPayload["threads"][number];
    type Message=Thread["messages"][number];
    const threads=[...(old?.threads??[])];
    const ids=new Set(threads.map(r=>r.id)),messageIds=new Set(threads.flatMap(r=>r.messages.map(m=>m.id)));
    const safe=(t:Thread,m:Message)=>{
      if(protectedCommunicationId(m.id)||!m.authorName)return false;
      if(t.kind==="saved")return m.direction==="outgoing"&&policy.isOwnerName(m.authorName);
      if(t.kind==="channel")return m.direction==="incoming"&&policy.allowNpcName(m.authorName)&&nameMatches(m.authorName,t.title);
      if(m.direction==="outgoing")return policy.isOwnerName(m.authorName);
      return m.direction==="incoming"&&policy.allowNpcName(m.authorName)&&(t.kind!=="direct"||nameMatches(m.authorName,t.title));
    };
    const threadSafe=(t:Thread)=>!protectedCommunicationId(t.id)&&
      (t.kind==="saved" ? /^(?:saved messages|收藏消息|已保存消息|收藏)$/i.test(t.title.trim()) :
        policy.allowNpcName(t.title)&&policy.allowGroupName(t.title))&&
      (!t.handle||policy.allowNpcName(t.handle))&&
      (t.kind==="saved"||t.messages.some(m=>m.direction==="incoming"&&safe(t,m)));
    const sort=(a:Message,b:Message)=>sortLabels(a.createdAt,b.createdAt);
    for(const t of n.threads??[]){
      const matches=threads.map((r,i)=>({r,i})).filter(({r})=>
        (r.kind===t.kind&&nameMatches(r.title,t.title))||r.kind==="saved"&&t.kind==="saved");
      if(!threadSafe(t)||matches.length>1){rejected+=t.messages.length||1;continue;}
      const prev=matches[0]?.r;
      if(prev&&(!threadSafe(prev)||!prev.messages.every(m=>safe(prev,m))||prev.kind!==t.kind||
         (t.kind==="group"&&!prev.messages.some(m=>m.direction==="incoming"&&t.messages.some(v=>v.direction==="incoming"&&nameMatches(m.authorName,v.authorName)))))){
        rejected+=t.messages.length||1;continue;
      }
      const signature=(m:Message,day:string)=>JSON.stringify([day,m.direction,historicalNameKey(m.authorName),m.messageType??"text",
        m.text.normalize("NFKC").trim(),m.voiceTranscript??"",m.voiceDuration??""]);
      const keys=new Map<string,string[]>();
      const register=(sig:string,time:string)=>keys.set(sig,[...(keys.get(sig)??[]),time]);
      for(const m of prev?.messages??[])register(signature(m,checkPhoneEventDay(m,m.createdAt)),m.createdAt);
      const fresh:Message[]=[];
      for(const m of t.messages){
        const day=explicitCommunicationDay(m.createdAt),sig=signature(m,day);
        const type=m.messageType??"text";
        if(!inRange(day)||!safe(t,m)||!["text","voice","thinking"].includes(type)||
          (!m.text.trim()&&(type!=="voice"||!m.voiceDuration&&!m.voiceTranscript))||
          keys.get(sig)?.some(time=>sameClockOrUnknown(time,m.createdAt))){rejected++;continue;}
        const createdAt=historicalStoredTime(m.createdAt,day);
        register(sig,createdAt);
        fresh.push({id:reserve(`history-simulation:${day}:tg:message:${m.id}`,messageIds),authorName:m.authorName,text:m.text,
          createdAt,direction:m.direction,messageType:type,replyTitle:m.replyTitle,replyText:m.replyText,
          voiceDuration:m.voiceDuration,voiceTranscript:m.voiceTranscript,
          ...(historicalClockKnown(m.createdAt)?{historicalClockKnown:true}:{})});
      }
      if(!fresh.length)continue;
      if(t.kind!=="saved"&&!prev&&!fresh.some(m=>m.direction==="incoming")){rejected+=fresh.length;continue;}
      added+=fresh.length;
      if(prev)threads[matches[0].i]={...prev,...(advanceState?{handle:t.handle??prev.handle,about:t.about??prev.about,avatarLabel:t.avatarLabel??prev.avatarLabel,unreadCount:t.unreadCount,pinned:t.pinned,muted:t.muted,online:t.online,lastStatus:t.lastStatus}:{}),messages:[...prev.messages,...fresh].sort(sort)};
      else threads.push({id:reserve(`history-simulation:${checkPhoneEventDay(fresh[0],fresh[0].createdAt)}:tg:thread:${t.id}`,ids),
        title:t.title,kind:t.kind,handle:t.handle,about:t.about,avatarLabel:t.avatarLabel,verified:t.verified,isBot:t.isBot,
        unreadCount:t.unreadCount,pinned:t.pinned,muted:t.muted,online:advanceState&&t.online===true,lastStatus:t.lastStatus,messages:fresh.sort(sort)});
    }
    return {payload:{...(old??{headerTitle:"Telegram",headerSubtitle:"Chats"}),threads},added,rejected};
  }
  const old=current?.payload as CheckPhonePhonePayload|undefined,n=incoming as CheckPhonePhonePayload,prior=old?.recents??[];
  const ids=new Set([...prior,...(old?.contacts??[]),...(old?.voicemails??[])].map(r=>r.id));
  const signature=(r:CheckPhonePhonePayload["recents"][number],day:string)=>JSON.stringify([historicalNameKey(r.name),day,r.direction,r.summary.normalize("NFKC").trim()]);
  const clocks = new Map<string, Set<string>>();
  for(const row of prior)rememberHistoricalClock(clocks,signature(row,checkPhoneEventDay(row,row.createdAt)),historicalClockKey(row,row.createdAt));
  const fresh:CheckPhonePhonePayload["recents"]=[];
  for(const row of n.recents??[]){
    const day=explicitCommunicationDay(row.createdAt),sig=signature(row,day);
    if(!inRange(day)||protectedCommunicationId(row.id)||!policy.allowNpcName(row.name)||!row.summary.trim()||!["incoming","outgoing","missed"].includes(row.direction)||duplicateHistoricalClock(clocks,sig,historicalClockKey(row,row.createdAt))){
      rejected++;continue;
    }
    rememberHistoricalClock(clocks,sig,historicalClockKey(row,row.createdAt));
    const id=reserve(`history-simulation:${day}:phone:${row.id}`,ids);
    fresh.push({id,name:row.name,createdAt:historicalStoredInstant(row.createdAt,day),direction:row.direction,
      ...(historicalClockKnown(row.createdAt)?{historicalClockKnown:true}:{}),
      durationLabel:row.durationLabel || (row.direction==="missed"?"未接通":"未记录时长"),summary:row.summary,innerThought:row.innerThought||""});
  }
  // Contacts are undated directory entries, not real people added to the
  // phone. Only append missing NPC names; do not overwrite current notes.
  const oldContacts=old?.contacts??[];
  const contactNames=new Map(oldContacts.flatMap((row,index)=>typeof row.name==="string"?[[historicalNameKey(row.name),index] as const]:[]));
  const updatedContacts=[...oldContacts];
  let contactUpdates=0;
  const freshContacts:CheckPhonePhonePayload["contacts"]=[];
  for(const row of n.contacts??[]){
    if(!row.id||typeof row.name!=="string"||!row.name.trim()||protectedCommunicationId(row.id)||
      !policy.allowNpcName(row.name)||!row.tagLabel?.trim()||!row.note?.trim()){
      rejected++;continue;
    }
    const name=historicalNameKey(row.name),index=contactNames.get(name);
    if(index!==undefined){
      const previous=updatedContacts[index];
      if(advanceState&&previous?.id?.startsWith("history-period:")&&!protectedCommunicationId(previous.id)){
        const next={...previous,tagLabel:row.tagLabel,note:row.note,accentLabel:row.accentLabel||row.tagLabel};
        if(JSON.stringify(next)!==JSON.stringify(previous)){updatedContacts[index]=next;contactUpdates++;}
        else rejected++;
      }else rejected++;
      continue;
    }
    contactNames.set(name,oldContacts.length+freshContacts.length);
    freshContacts.push({id:reserve(`history-period:${period.start}:${period.end}:phone:contact:${row.id}`,ids),
      name:row.name,tagLabel:row.tagLabel,note:row.note,accentLabel:row.accentLabel||row.tagLabel});
  }
  // Voice mail is likewise a local simulation with a date-only timestamp.
  const oldVoicemails=old?.voicemails??[];
  const voicemailSignature=(row:CheckPhonePhonePayload["voicemails"][number],day:string)=>
    JSON.stringify([historicalNameKey(row.name),day,row.transcript.normalize("NFKC").trim()]);
  const voicemailSeen=new Map<string,Set<string>>();
  for(const row of oldVoicemails)if(typeof row.name==="string"&&typeof row.transcript==="string"&&typeof row.createdAt==="string")
    rememberHistoricalClock(voicemailSeen,voicemailSignature(row,checkPhoneEventDay(row,row.createdAt)),historicalClockKey(row,row.createdAt));
  const freshVoicemails:CheckPhonePhonePayload["voicemails"]=[];
  for(const row of n.voicemails??[]){
    if(!row.id||typeof row.name!=="string"||!row.name.trim()||typeof row.createdAt!=="string"||
      typeof row.transcript!=="string"||!row.transcript.trim()||protectedCommunicationId(row.id)||!policy.allowNpcName(row.name)){
      rejected++;continue;
    }
    const day=explicitCommunicationDay(row.createdAt),sig=voicemailSignature(row,day);
    if(!inRange(day)||duplicateHistoricalClock(voicemailSeen,sig,historicalClockKey(row,row.createdAt))){rejected++;continue;}
    rememberHistoricalClock(voicemailSeen,sig,historicalClockKey(row,row.createdAt));
    freshVoicemails.push({id:reserve(`history-simulation:${day}:phone:voicemail:${row.id}`,ids),
      name:row.name,createdAt:historicalStoredInstant(row.createdAt,day),
      ...(historicalClockKnown(row.createdAt)?{historicalClockKnown:true}:{}),
      durationLabel:row.durationLabel||"未记录时长",transcript:row.transcript});
  }
  const recents=[...prior,...fresh].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const contacts=freshContacts.length||contactUpdates?[...updatedContacts,...freshContacts]:oldContacts;
  const voicemails=freshVoicemails.length?[...oldVoicemails,...freshVoicemails].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)):oldVoicemails;
  return {payload:{...(old??{headerTitle:"电话",headerSubtitle:"最近联络与未接来电"}),recents,contacts,voicemails},
    added:fresh.length+freshContacts.length+freshVoicemails.length+contactUpdates,rejected};
}

export function appendCheckPhoneHistoricalRun(
  app: CheckPhoneHistoricalApp, current: CheckPhoneSnapshot | null, incoming: unknown,
  period: CheckPhoneHistoricalPeriod,
  communicationPolicy?: CheckPhoneHistoricalCommunicationPolicy,
): {payload: unknown; added: number; rejected: number; historicalStateAt:string|null} {
  const advanceState=canAdvanceCheckPhoneHistoricalState(current,period);
  const result=appendHistoricalRecords(app,current,incoming,period,communicationPolicy,advanceState);
  if(advanceState&&result.payload&&result.payload!==current?.payload&&typeof result.payload==="object"&&incoming&&typeof incoming==="object"){
    const target={...result.payload} as Record<string,unknown>,source=incoming as Record<string,unknown>;
    // Profiles, counters and other single-valued simulated state describe the
    // latest recalled period; older rows remain in their own collections.
    for(const field of ["profile","messageOverview","stats"]){
      const value=source[field];
      if(!value||typeof value!=="object"||Array.isArray(value))continue;
      const previous=target[field];
      const state=Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined&&v!==null&&v!==""));
      if(!Object.keys(state).length)continue;
      // Missing metadata normalizes to empty/default values. Do not erase a
      // previously useful profile/count just because the model omitted it.
      if(previous&&field==="profile"){
        const placeholder=/^(?:玩家|豆友|音乐|抖音|Instagram|小红书|微博|生活、电影和书籍。)$/;
        if(!Object.values(state).some(v=>typeof v==="string"&&v.trim()&&!placeholder.test(v)))continue;
        if(typeof previous==="object")for(const [key,value] of Object.entries(state)){
          if(typeof value==="string"&&placeholder.test(value)&&typeof (previous as Record<string,unknown>)[key]==="string"&&(previous as Record<string,string>)[key].trim())delete state[key];
        }
      }
      if(previous&&field==="messageOverview"&&!Object.values(state).some(v=>typeof v==="number"&&v>0))continue;
      if(field==="stats"&&Array.isArray(target.cartItems))state.cartCount=target.cartItems.filter(row=>row&&typeof row==="object"&&!(row as {historicalCartArchive?:boolean}).historicalCartArchive).length;
      const next={...(previous&&typeof previous==="object"?previous:{}),...state};
      if(JSON.stringify(next)!==JSON.stringify(previous)){
        target[field]=next;
        if(!result.added)result.added=1;
      }
    }
    result.payload=target;
    if(!result.added&&JSON.stringify(target)!==JSON.stringify(current?.payload))result.added=1;
  }
  return {...result,historicalStateAt:advanceState?period.end:historicalStateBoundary(current)||null};
}
function appendHistoricalRecords(
  app:CheckPhoneHistoricalApp,current:CheckPhoneSnapshot|null,incoming:unknown,period:CheckPhoneHistoricalPeriod,
  communicationPolicy:CheckPhoneHistoricalCommunicationPolicy|undefined,advanceState:boolean,
):{payload:unknown;added:number;rejected:number} {
  if(isHistoricalCommunicationApp(app))return appendHistoricalCommunications(app,current,incoming,period,communicationPolicy,advanceState);
  if(app==="assets")return {payload:current?.payload??null,added:0,rejected:1};
  const inRange = (day: string) => !!day && day >= period.start && day <= period.end;
  let rejected = 0;
  const isBeforeKnownClock=(earlier:string,later:string)=>{
    if(!historicalClockKnown(earlier)||!historicalClockKnown(later))return false;
    const a=checkPhoneRecordDate(historicalStoredTime(earlier,explicitCommunicationDay(earlier))).order;
    const b=checkPhoneRecordDate(historicalStoredTime(later,explicitCommunicationDay(later))).order;
    return a!==null&&b!==null&&a<b;
  };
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
        !row.status?.trim()||seen.has(sig)){rejected++;continue;}
      seen.add(sig);
      let id=`history-simulation:${day}:takeout:${row.id}`;while(ids.has(id))id+="_";ids.add(id);
      fresh.push({...row,id,createdAt:historicalStoredTime(row.createdAt,day),...{historicalClockKnown:historicalClockKnown(row.createdAt)}});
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
      const day = explicitCommunicationDay(row.updatedLabel);
      const fingerprint = key(row.title,row.body);
      if (!inRange(day) || keys.has(fingerprint)) { rejected++; continue; }
      keys.add(fingerprint);
      let id = "history-simulation:" + day + ":" + row.id;
      while (ids.has(id)) id += "_";
      ids.add(id);
      added.push({ ...row,id,updatedLabel:historicalStoredTime(row.updatedLabel,day),...{historicalClockKnown:historicalClockKnown(row.updatedLabel)} });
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
    const keys = new Map<string,Set<string>>();
    for(const row of prior) {
      const raw=stamp?.(row)??"";
      rememberHistoricalClock(keys,fingerprintOf(row,distinctDays&&stamp?checkPhoneEventDay(row,raw):""),distinctDays&&stamp?historicalClockKey(row,raw):"");
    }
    const added:T[]=[];
    for (const row of rows) {
      const raw=stamp?.(row)??"";
      const day = stamp ? explicitCommunicationDay(raw) : "";
      const fingerprint = fingerprintOf(row,day);
      const clock=distinctDays&&stamp?historicalClockKey(row,raw):"";
      if (!row.id || protectedCommunicationId(row.id) || (stamp && !inRange(day)) || duplicateHistoricalClock(keys,fingerprint,clock)) { rejected++; continue; }
      rememberHistoricalClock(keys,fingerprint,clock);
      let id = stamp ? "history-simulation:" + day + ":" + row.id : `history-period:${period.start}:${period.end}:${row.id}`;
      while (reserved.has(id)) id += "_";
      reserved.add(id);
      const next=transform(row,id,day);
      added.push(stamp ? next : {...next,historicalPeriod:{...period}});
    }
    return added;
  }
  if (app === "photos") {
    const old = current?.payload as CheckPhonePhotosPayload | undefined;
    const next = incoming as CheckPhonePhotosPayload;
    const prior = old?.photos ?? [];
    const albums = old?.albums ?? [];
    const albumIds = new Set(albums.map(a=>a.id));
    const modelAlbums = new Map((next.albums ?? []).map(a=>[a.id,a]));
    const groups = new Map<string,CheckPhonePhotosPayload["albums"][number]>();
    const photoIds=new Map<string,string>();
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
        photoIds.set(p.id,id);
        if(modelAlbums.get(p.albumId)?.coverPhotoId===p.id)group.coverPhotoId=id;
        if (day > group.updatedLabel) group.updatedLabel=day;
        return {...p,id,albumId:group.id,shotAtLabel:historicalStoredTime(p.shotAtLabel,day),historicalClockKnown:historicalClockKnown(p.shotAtLabel)};
      }, new Set(), true);
    const grouped = [...groups.values()];
    for(const photo of next.photos??[])if(!photoIds.has(photo.id)){
      const matches=prior.filter(p=>p.title===photo.title&&p.description===photo.description&&checkPhoneEventDay(p,p.shotAtLabel)===explicitCommunicationDay(photo.shotAtLabel));
      if(matches.length===1)photoIds.set(photo.id,matches[0].id);
    }
    const featured=photoIds.get(next.featuredPhotoId??"")??added[0]?.id;
    return {payload:{...(old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle}),
      albums:[...albums,...grouped],photos:[...prior,...added],
      ...(advanceState&&featured?{featuredPhotoId:featured}:{})},added:added.length,rejected};
  }
  if (app === "reddit") {
    const old = current?.payload as CheckPhoneRedditPayload | undefined;
    const next = incoming as CheckPhoneRedditPayload;
    const posts=old?.posts ?? [],comments=old?.comments ?? [];
    const reserved=new Set([...posts,...comments].map(row=>row.id));
    const freshPosts=appendRows(posts,next.posts ?? [],r=>r.createdAt,r=>[r.title,r.body],
      (r,id,day)=>({...r,id,createdAt:historicalStoredInstant(r.createdAt,day),historicalClockKnown:historicalClockKnown(r.createdAt)}),reserved,true);
    const freshComments=appendRows(comments,next.comments ?? [],r=>r.createdAt,r=>[r.postTitle,r.body],
      (r,id,day)=>({...r,id,createdAt:historicalStoredInstant(r.createdAt,day),historicalClockKnown:historicalClockKnown(r.createdAt)}),reserved,true);
    const base=old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle,profile:next.profile};
    return {payload:{...base,posts:[...posts,...freshPosts],comments:[...comments,...freshComments]},
      added:freshPosts.length+freshComments.length,rejected};
  }
  if (app === "douban") {
    const old = current?.payload as CheckPhoneDoubanPayload | undefined;
    const next = incoming as CheckPhoneDoubanPayload;
    const activities = old?.activities ?? [],groups=old?.myGroups??[],replied=old?.repliedTopics??[],published=old?.publishedTopics??[];
    const ids=new Set([...activities,...groups,...replied,...published].map(r=>r.id));
    const added=appendRows(activities,next.activities ?? [],r=>r.createdAt,r=>[r.title,r.body],
      (r,id,day)=>({...r,id,createdAt:historicalStoredInstant(r.createdAt,day),historicalClockKnown:historicalClockKnown(r.createdAt)}),ids,true);
    const freshGroups=appendRows(groups,next.myGroups??[],r=>r.updatedAt,r=>[r.name,""],(r,id,day)=>({...r,id,updatedAt:historicalStoredInstant(r.updatedAt,day),historicalClockKnown:historicalClockKnown(r.updatedAt)}),ids);
    const addTopics=(prior:NonNullable<CheckPhoneDoubanPayload["repliedTopics"]>,rows:NonNullable<CheckPhoneDoubanPayload["repliedTopics"]>)=>
      appendRows(prior,rows,r=>r.createdAt,r=>[r.groupName+"\n"+r.title,r.body],(r,id,day)=>({...r,id,createdAt:historicalStoredInstant(r.createdAt,day),historicalClockKnown:historicalClockKnown(r.createdAt),comments:(r.comments??[]).flatMap((comment,i)=>{
        const d=explicitCommunicationDay(comment.createdAt);
        if(!inRange(d)||d<day||protectedCommunicationId(comment.id)||isBeforeKnownClock(comment.createdAt,r.createdAt)){rejected++;return [];}
        return [{...comment,id:`history-simulation:${d}:${id}:comment:${i+1}`,createdAt:historicalStoredInstant(comment.createdAt,d),historicalClockKnown:historicalClockKnown(comment.createdAt)}];
      })}),ids,true);
    const freshReplied=addTopics(replied,next.repliedTopics??[]),freshPublished=addTopics(published,next.publishedTopics??[]);
    const base=old ?? {headerTitle:next.headerTitle,headerSubtitle:next.headerSubtitle,profile:next.profile};
    return {payload:{...base,activities:[...activities,...added],myGroups:[...groups,...freshGroups],repliedTopics:[...replied,...freshReplied],publishedTopics:[...published,...freshPublished]},
      added:added.length+freshGroups.length+freshReplied.length+freshPublished.length,rejected};
  }
  // Nested comments preserve only valid dates on/after their parent, with new
  // IDs and no reply to a filtered/missing target. Undated social rows have a
  // period marker only, and do not invent or retain ambiguous interaction chains.
  function nested<T extends {id:string;createdAt:string;replyToCommentId?:string}>(rows: readonly T[],parentId:string,parentDay:string,parentTime:string) {
    const valid = rows.filter(r=>inRange(explicitCommunicationDay(r.createdAt)) && explicitCommunicationDay(r.createdAt)>=parentDay && !protectedCommunicationId(r.id)&&!isBeforeKnownClock(r.createdAt,parentTime));
    rejected+=rows.length-valid.length;
    const commentId=(r:T,i:number)=>`history-simulation:${explicitCommunicationDay(r.createdAt)}:${parentId}:comment:${i+1}`;
    const ids = new Map<string,number>();
    const ambiguous=new Set<string>();
    valid.forEach((r,i)=>{if(ids.has(r.id))ambiguous.add(r.id);else ids.set(r.id,i);});
    return valid.map((r,i)=>{
      const target=r.replyToCommentId&&!ambiguous.has(r.replyToCommentId)?ids.get(r.replyToCommentId):undefined;
      const targetId=target!==undefined&&target<i&&explicitCommunicationDay(valid[target].createdAt)<=explicitCommunicationDay(r.createdAt)&&!isBeforeKnownClock(r.createdAt,valid[target].createdAt)?commentId(valid[target],target):undefined;
      return {...r,id:commentId(r,i),createdAt:historicalStoredInstant(r.createdAt,explicitCommunicationDay(r.createdAt)),historicalClockKnown:historicalClockKnown(r.createdAt),
        ...("replyToCommentId" in r ? {replyToCommentId:targetId,...(!targetId ? {replyTo:undefined} : {})} : {})};
    });
  }
  const dateRow = <T extends {id:string;createdAt:string}>(r:T,id:string,day:string) => ({...r,id,createdAt:historicalStoredInstant(r.createdAt,day),historicalClockKnown:historicalClockKnown(r.createdAt)});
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
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle,profile:incoming.profile}),watchHistory:[...history,...watched],watchLater:[...later,...saved],likedVideos:[...liked,...likes]},added:watched.length+saved.length+likes.length,rejected};
  }
  if (app==="steam") {
    const old=current?.payload as CheckPhoneSteamPayload | undefined, incoming=nextAs<CheckPhoneSteamPayload>();
    const prior=old?.recentlyPlayed??[], library=old?.library??[], wish=old?.wishlist??[];
    const ids=new Set([...prior,...library,...wish].map(r=>r.id));
    // A game naturally appears in both Recent and Library. Distinct historical
    // play days are events; existing library and wishlist rows remain unchanged.
    const played=appendRows(prior,incoming.recentlyPlayed??[],r=>r.lastPlayedAt,r=>[r.title,""],
      (r,id,day)=>({...r,id,lastPlayedAt:historicalStoredInstant(r.lastPlayedAt,day),historicalClockKnown:historicalClockKnown(r.lastPlayedAt)}),ids,true);
    const owned=appendRows(library,incoming.library??[],r=>r.lastPlayedAt,r=>[r.title,""],
      (r,id,day)=>({...r,id,lastPlayedAt:historicalStoredInstant(r.lastPlayedAt,day),historicalClockKnown:historicalClockKnown(r.lastPlayedAt)}),ids);
    const wishes=appendRows(wish,incoming.wishlist??[],null,r=>[r.title,""],periodRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,profile:incoming.profile}),recentlyPlayed:[...prior,...played],library:[...library,...owned],wishlist:[...wish,...wishes]},added:played.length+owned.length+wishes.length,rejected};
  }
  if (app==="reading") {
    const old=current?.payload as CheckPhoneReadingPayload | undefined, incoming=nextAs<CheckPhoneReadingPayload>();
    const notes=old?.notes??[],highlights=old?.highlights??[],previousLibrary=old?.libraryBooks??[],previousCurrent=old?.currentBooks??[];
    const moveReading=advanceState&&!!incoming.currentBooks?.length;
    const library=moveReading?[...previousLibrary,...previousCurrent.filter(book=>!previousLibrary.some(r=>r.id===book.id))]:previousLibrary;
    const currentBooks=moveReading?[]:previousCurrent;
    const existing=[...previousCurrent,...previousLibrary];
    const initializeReading=existing.length+notes.length+highlights.length===0;
    const byIdentity = new Map<string,CheckPhoneReadingPayload["libraryBooks"][number]>();
    for(const book of existing){const identity=key(book.title,book.author);if(!byIdentity.has(identity))byIdentity.set(identity,book);}
    const ids=new Set([...existing,...notes,...highlights].map(b=>b.id));
    const addedBooks:CheckPhoneReadingPayload["libraryBooks"]=[],addedCurrent:CheckPhoneReadingPayload["currentBooks"]=[];
    const knownRefs=new Map<string,string>();
    // Preserve valid model progress on missing books. Existing current-books
    // state is authoritative; historical current books join the library when
    // a snapshot already exists, not the live current-reading section.
    for(const [section,books] of [["current",incoming.currentBooks??[]],["library",incoming.libraryBooks??[]]] as const){
      for(const book of books){
        const identity=key(book.title,book.author);
        let current=byIdentity.get(identity);
        if(moveReading&&section==="current"){
          let id=`history-period:${period.start}:${period.end}:book:${book.id}`;
          while(ids.has(id))id+="_";
          ids.add(id);
          current={...book,id,historicalPeriod:{...period}} as CheckPhoneReadingPayload["currentBooks"][number];
          byIdentity.set(identity,current);addedCurrent.push(current);
        }else if(!current){
          let id=`history-period:${period.start}:${period.end}:book:${book.id}`;
          while(ids.has(id))id+="_";
          ids.add(id);
          current={...book,id,historicalPeriod:{...period}} as CheckPhoneReadingPayload["libraryBooks"][number];
          byIdentity.set(identity,current);
          if(advanceState&&section==="current")addedCurrent.push(current);else addedBooks.push(current);
        } else if(advanceState&&initializeReading&&section==="library"&&!addedBooks.some(b=>b.id===current!.id)) {
          // In an empty App a book may appear both on the current-reading
          // shelf and in the library, as in the ordinary payload.
          addedBooks.push(current);
        }
        knownRefs.set(book.id,current.id);
      }
    }
    const bookRef=(id:string)=>knownRefs.get(id)??existing.find(b=>b.id===id)?.id;
    const validNotes=(incoming.notes??[]).flatMap(n=>{const bookId=bookRef(n.bookId);return bookId?[{...n,bookId}]:[];});
    const validHighlights=(incoming.highlights??[]).flatMap(h=>{const bookId=bookRef(h.bookId);return bookId?[{...h,bookId}]:[];});
    rejected+=(incoming.notes?.length??0)-validNotes.length+(incoming.highlights?.length??0)-validHighlights.length;
    const resolved=appendRows(notes,validNotes,n=>n.updatedLabel,n=>[n.bookId+"\n"+n.title,n.body],(n,id,day)=>({...n,id,updatedLabel:historicalStoredTime(n.updatedLabel,day),historicalClockKnown:historicalClockKnown(n.updatedLabel)}),ids);
    const excerpts=appendRows(highlights,validHighlights,null,h=>[h.bookId+"\n"+h.quote,h.chapterLabel+"\n"+h.note],periodRow,ids);
    return {payload:{...(old??{headerTitle:incoming.headerTitle,headerSubtitle:incoming.headerSubtitle,currentBooks:[],profile:incoming.profile}),
      currentBooks:[...currentBooks,...addedCurrent],libraryBooks:[...library,...addedBooks],notes:[...notes,...resolved],highlights:[...highlights,...excerpts]},added:addedCurrent.length+addedBooks.length+resolved.length+excerpts.length,rejected};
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
    return {payload:{...(old??{headerTitle:incoming.headerTitle,profile:incoming.profile}),
      ...(advanceState&&incoming.nowPlayingTrackId&&refs.has(incoming.nowPlayingTrackId)?{nowPlayingTrackId:refs.get(incoming.nowPlayingTrackId)}:{}),
      recentTracks:[...recent,...tracks],likedTracks:[...liked,...likes],playlists:[...lists,...playlists]},added:tracks.length+likes.length+playlists.length,rejected};
  }
  if (app==="douyin") {
    const old=current?.payload as CheckPhoneDouyinPayload | undefined,n=nextAs<CheckPhoneDouyinPayload>();
    const sections=["works","savedVideos","likedVideos"] as const;
    const ids=new Set(sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)));
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:n.profile,works:[],savedVideos:[],likedVideos:[]} as CheckPhoneDouyinPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],r=>r.createdAt,r=>[r.title,r.caption],(r,id,day)=>{const comments=nested(r.comments??[],id,day,r.createdAt);return {...dateRow(r,id,day),comments,commentCount:commentTotal(r.commentCount,comments)};},ids,k==="works");
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    return {payload,added:total,rejected};
  }
  if (app==="instagram") {
    const old=current?.payload as CheckPhoneInstagramPayload | undefined,n=nextAs<CheckPhoneInstagramPayload>();
    const prior=old?.posts??[];
    const rows=appendRows(prior,n.posts??[],r=>r.createdAt,r=>[r.caption,r.imageDescription??""],(r,id,day)=>{
      const comments=nested(r.comments??[],id,day,r.createdAt);
      return {...dateRow(r,id,day),comments,commentCount:commentTotal(r.commentCount,comments)};
    },new Set((old?.highlights??[]).map(r=>r.id)),true);
    const highlights=old?.highlights??[];
    const saved=appendRows(highlights,n.highlights??[],null,r=>[r.title,r.description],periodRow,new Set([...prior,...rows].map(r=>r.id)));
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:n.profile}),posts:[...prior,...rows],highlights:[...highlights,...saved]},added:rows.length+saved.length,rejected};
  }
  // Social inboxes are local simulated records, just like the ordinary
  // generator. Append each dated message; never write a real chat or replace
  // an existing conversation/read status. Reject uncertain real identities.
  type SocialThread=CheckPhoneXiaohongshuPayload["messageThreads"][number]|CheckPhoneWeiboPayload["messageThreads"][number];
  function socialThreads<T extends SocialThread>(prior:readonly T[],incoming:readonly T[],profileName:string,ids:Set<string>){
    const threads=[...prior];
    let count=0;
    const msgIds=new Set(prior.flatMap(r=>(r.messages??[]).map(m=>m.id)));
    const who=(name:string)=>historicalNameKey(name);
    const owner=(name:string)=>!!communicationPolicy&&(communicationPolicy.isOwnerName(name)||
      (!!profileName&&who(name)===who(profileName)&&communicationPolicy.allowNpcName(name)));
    const npc=(name:string)=>!!communicationPolicy&&communicationPolicy.allowNpcName(name)&&!owner(name);
    const signature=(m:SocialThread["messages"][number],d:string)=>JSON.stringify([who(m.authorName),m.direction,d,m.text.normalize("NFKC").trim()]);
    for(const row of incoming){
      const validName=!!row.name?.trim()&&(row.type==="group"?communicationPolicy?.allowGroupName(row.name):row.type==="direct"&&npc(row.name));
      if(!row.id||protectedCommunicationId(row.id)||!validName||!Array.isArray(row.messages)){
        rejected+=row.messages?.length||1;continue;
      }
      const matches=threads.map((r,i)=>({r,i})).filter(({r})=>r.name&&who(r.name)===who(row.name)&&r.type===row.type);
      if(matches.length>1||matches.some(({r})=>protectedCommunicationId(r.id)||!r.messages?.every(m=>!protectedCommunicationId(m.id)))){
        rejected+=row.messages.length||1;continue;
      }
      const previous=matches[0]?.r,seen=new Map<string,Set<string>>();
      for(const m of previous?.messages??[])rememberHistoricalClock(seen,signature(m,checkPhoneEventDay(m,m.timeLabel)),historicalClockKey(m,m.timeLabel));
      const fresh:SocialThread["messages"]=[];
      for(const msg of row.messages){
        const day=explicitCommunicationDay(msg.timeLabel);
        if(!msg.id||protectedCommunicationId(msg.id)||!msg.authorName?.trim()||!msg.text?.trim()||!inRange(day)||
          !(msg.direction==="outgoing"?owner(msg.authorName):msg.direction==="incoming"&&npc(msg.authorName)&&(row.type==="group"||who(msg.authorName)===who(row.name)))||
          duplicateHistoricalClock(seen,signature(msg,day),historicalClockKey(msg,msg.timeLabel))){rejected++;continue;}
        let id=`history-simulation:${day}:social-message:${msg.id}`;while(msgIds.has(id))id+="_";msgIds.add(id);rememberHistoricalClock(seen,signature(msg,day),historicalClockKey(msg,msg.timeLabel));
        fresh.push({id,authorName:msg.authorName,text:msg.text,timeLabel:historicalStoredTime(msg.timeLabel,day),direction:msg.direction,...{historicalClockKnown:historicalClockKnown(msg.timeLabel)}});
      }
      if(!fresh.length)continue;
      const sort=(a:SocialThread["messages"][number],b:SocialThread["messages"][number])=>(checkPhoneRecordDate(a.timeLabel).order??Infinity)-(checkPhoneRecordDate(b.timeLabel).order??Infinity);
      if(previous){threads[matches[0].i]={...previous,messages:[...previous.messages,...fresh].sort(sort)};}
      else {
        const day=explicitCommunicationDay(fresh[0].timeLabel);
        let id=`history-simulation:${day}:social-thread:${row.id}`;while(ids.has(id))id+="_";ids.add(id);
        threads.push({...row,id,messages:fresh.sort(sort)});
      }
      count+=fresh.length;
    }
    return {threads,count};
  }
  if (app==="xiaohongshu") {
    const old=current?.payload as CheckPhoneXiaohongshuPayload | undefined,n=nextAs<CheckPhoneXiaohongshuPayload>();
    const sections=["homeNotes","videoNotes","myNotes"] as const;
    const ids=new Set([...sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)),...(old?.messageThreads??[]).map(r=>r.id)]);
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:n.profile,homeNotes:[],videoNotes:[],myNotes:[],messageOverview:n.messageOverview,messageThreads:[]} as CheckPhoneXiaohongshuPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],null,r=>[r.authorName+"\n"+r.title,r.body],(r,id)=>{const comments=periodComments(r.comments??[],id);return {...r,id,comments,commentCount:commentTotal(r.commentCount,comments)};},ids);
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    const inbox=socialThreads(old?.messageThreads??[],n.messageThreads??[],n.profile?.name??"",ids);
    payload.messageThreads=inbox.threads;
    return {payload,added:total+inbox.count,rejected};
  }
  if (app==="weibo") {
    const old=current?.payload as CheckPhoneWeiboPayload | undefined,n=nextAs<CheckPhoneWeiboPayload>();
    const sections=["homePosts","myPosts"] as const;
    const ids=new Set([...sections.flatMap(k=>(old?.[k]??[]).map(r=>r.id)),...(old?.messageThreads??[]).map(r=>r.id),...(old?.trendingTopics??[]).map(r=>r.id)]);
    const payload=old ? {...old} : {headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,profile:n.profile,homePosts:[],myPosts:[],messageOverview:n.messageOverview,messageThreads:[],trendingTopics:[]} as CheckPhoneWeiboPayload;
    let total=0;
    for(const k of sections){
      const prior=old?.[k]??[];
      const rows=appendRows(prior,n[k]??[],null,r=>[r.authorName,r.body],(r,id)=>{const comments=periodComments(r.comments??[],id);return {...r,id,comments,commentCount:commentTotal(r.commentCount,comments)};},ids);
      payload[k]=[...prior,...rows];total+=rows.length;
    }
    const inbox=socialThreads(old?.messageThreads??[],n.messageThreads??[],n.profile?.name??"",ids);
    payload.messageThreads=inbox.threads;
    const refs=new Map<string,Set<string>>();
    for(const k of sections)for(const row of n[k]??[]){
      const matches=payload[k].filter(p=>key(p.authorName,p.body)===key(row.authorName,row.body));
      if(matches.length!==1)continue;
      const values=refs.get(row.id)??new Set<string>();values.add(matches[0].id);refs.set(row.id,values);
    }
    const topics=old?.trendingTopics??[];
    const freshTopics=appendRows(topics,n.trendingTopics??[],null,r=>[r.title,r.summary],(r,id)=>({...r,id,relatedPostIds:[...new Set((r.relatedPostIds??[]).flatMap(key=>{
      const matches=refs.get(key);return matches?.size===1?[...matches]:[];
    }))]}),ids);
    payload.trendingTopics=[...topics,...freshTopics];
    return {payload,added:total+inbox.count+freshTopics.length,rejected};
  }
  if (app==="email") {
    const old=current?.payload as CheckPhoneEmailPayload | undefined,n=nextAs<CheckPhoneEmailPayload>();
    const prior=old?.emails??[];
    const inbox=(n.emails??[]).filter(r=>!/(?:验证码|登录密码|找回密码|付款链接|verification code|password reset)/i.test(r.subject+"\n"+r.body));
    rejected+=(n.emails?.length??0)-inbox.length;
    const fictional=(address:string)=>{
      const match=address.match(/^([a-z0-9._%+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i);
      if(!match)return "";
      return /^(?:example\.(?:com|net|org)|(?:[a-z0-9-]+\.)+(?:example|test|invalid))$/i.test(match[2])
        ? address : match[1]+"@"+match[2]+".example";
    };
    const redact=(text:string)=>text.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,value=>fictional(value)||"[模拟地址]");
    const rows=appendRows(prior,inbox.map(r=>({...r,body:redact(r.body),subject:redact(r.subject),preview:redact(r.preview??"")})),r=>r.timeLabel,r=>[r.subject,r.body],
      (r,id,day)=>({...r,id,timeLabel:historicalStoredTime(r.timeLabel,day),historicalClockKnown:historicalClockKnown(r.timeLabel),senderAddress:fictional(r.senderAddress??""),recipientLabel:redact(r.recipientLabel||"本地收件箱"),attachmentLabel:r.attachmentLabel?redact(r.attachmentLabel):undefined}),new Set(),true);
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle}),emails:[...prior,...rows]},added:rows.length,rejected};
  }
  if (app==="shopping") {
    const old=current?.payload as CheckPhoneShoppingPayload | undefined,n=nextAs<CheckPhoneShoppingPayload>();
    const viewed=old?.recentlyViewed??[],saved=old?.savedItems??[],recommended=old?.recommendations??[],orders=old?.orders??[];
    const ids=new Set([...viewed,...saved,...recommended,...(old?.cartItems??[]),...orders].map(r=>r.id));
    const browse=appendRows(viewed,n.recentlyViewed??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    const favorites=appendRows(saved,n.savedItems??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    const recommendations=appendRows(recommended,n.recommendations??[],null,r=>[r.title,r.merchantLabel],periodRow,ids);
    const priorCart=old?.cartItems??[];
    const validCart=(n.cartItems??[]).filter(r=>r.title?.trim()&&r.merchantLabel?.trim()&&r.quantityLabel?.trim()&&!protectedCommunicationId(r.id));
    const moveCart=advanceState&&validCart.length>0;
    const cart=moveCart?priorCart.map(row=>row.historicalCartArchive===true?row:{...row,historicalCartArchive:true}):priorCart;
    const cartRows=appendRows(moveCart?[]:cart,validCart,null,r=>[r.title,r.merchantLabel],(r,id)=>({...r,id,...(!advanceState?{historicalCartArchive:true}:{})}),ids);
    // Historical orders are local shopping records only, at their simulated status.
    // They never receive recipient, delivery, payment, account or transaction references.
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
      if(!inRange(day)||!order.id||!order.statusLabel?.trim()||!order.merchantLabel?.trim()||!order.totalLabel?.trim()||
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
      freshOrders.push({id,timeLabel:historicalStoredTime(order.timeLabel,day),...{historicalClockKnown:historicalClockKnown(order.timeLabel)},statusLabel:order.statusLabel,totalLabel:order.totalLabel,merchantLabel:order.merchantLabel,
        summary:order.summary,note:order.note,items});
    }
    rejected+=(n.cartItems??[]).filter(r=>!r.title?.trim()||!r.merchantLabel?.trim()||!r.quantityLabel?.trim()||protectedCommunicationId(r.id)).length;
    return {payload:{...(old??{headerTitle:n.headerTitle,headerSubtitle:n.headerSubtitle,searchHint:n.searchHint,
      stats:{pendingCount:n.stats?.pendingCount??0,cartCount:n.stats?.cartCount??cartRows.length,savedCount:n.stats?.savedCount??favorites.length},cartItems:[]}),
      recentlyViewed:[...viewed,...browse],savedItems:[...saved,...favorites],recommendations:[...recommended,...recommendations],cartItems:[...cart,...cartRows],orders:[...orders,...freshOrders]},
      added:browse.length+favorites.length+recommendations.length+cartRows.length+freshOrders.length,rejected};
  }
  function nextAs<T>() {return incoming as T;}
  const old = current?.payload as CheckPhoneBrowserPayload | undefined;
  const next = incoming as CheckPhoneBrowserPayload;
  const prior = old?.history ?? [], bookmarks = old?.bookmarks ?? [];
  const ids = new Set([...prior,...bookmarks].map(row=>row.id));
  const browserFingerprint=(row:CheckPhoneBrowserPayload["history"][number],day:string)=>JSON.stringify([key(row.title,row.content),recalledBrowserUrlLabel(row.urlLabel),day]);
  const keys = new Map<string,Set<string>>();
  for(const row of prior)rememberHistoricalClock(keys,browserFingerprint(row,checkPhoneEventDay(row,row.createdAt)),historicalClockKey(row,row.createdAt));
  const added: CheckPhoneBrowserPayload["history"] = [];
  for (const row of next.history ?? []) {
    const day = explicitCommunicationDay(row.createdAt);
    const fingerprint = browserFingerprint(row,day);
    if (!inRange(day) || !row.id || protectedCommunicationId(row.id) || duplicateHistoricalClock(keys,fingerprint,historicalClockKey(row,row.createdAt))) { rejected++; continue; }
    rememberHistoricalClock(keys,fingerprint,historicalClockKey(row,row.createdAt));
    let id = "history-simulation:" + day + ":" + row.id;
    while(ids.has(id)) id += "_";
    ids.add(id);
    // Date precision remains independent of the ordinary, locally simulated
    // site identity. Do not erase the model's site name/address.
    added.push({...row,id,createdAt:historicalStoredInstant(row.createdAt,day),...{historicalClockKnown:historicalClockKnown(row.createdAt)},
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
