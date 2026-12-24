import { kvGet, kvCommitIfUnchanged, registerKvMigration } from "./kv-db";
import { loadCharacters } from "./character-storage";
import { characterChatFriends, loadCharacterWorldGroups } from "./character-world-storage";
import { loadUserIdentities, resolveUserIdentity } from "./settings-storage";
import { loadChatContacts, loadChatSessions } from "./chat-storage";
import { resolveChatCharacterDisplayName } from "./chat-profile-storage";
import { loadSms } from "./sms-storage";
import type { CheckPhoneCommitCollector, CheckPhoneChatConversation, CheckPhoneMessageThread, CheckPhoneCallLog } from "./checkphone-config";
const KEY="ai_phone_shared_communications_v1";
registerKvMigration(KEY);
export const COMMUNICATIONS_UPDATED_EVENT="checkphone-communications-updated";
type Kind="chat"|"sms"|"phone";
type Row=CheckPhoneChatConversation|CheckPhoneMessageThread|CheckPhoneCallLog;
type Event={id:string;kind:Kind;owner:string;peer:string;row:Row};
function parseEvents(raw:string|null):Event[]{
 const value:unknown=JSON.parse(raw??"[]");
 if(!Array.isArray(value))throw new Error("共享通信记录格式损坏，未同步");
 return value as Event[];
}
function read():Event[]{try{return parseEvents(kvGet(KEY));}catch{return [];}}
const norm=(s:string)=>s.normalize("NFKC").replace(/[\s+()（），,]/g,"").toLowerCase();
export function isUserCommunicationName(owner:string,name:string):boolean {
 const sms=loadSms();
 const labels=["用户","user","{{user}}","我","你","您",...loadUserIdentities().map(i=>i.name),resolveUserIdentity(owner,"chat")?.name||"",resolveUserIdentity(owner,"checkphone")?.name||"",sms.realNumber,...sms.identities.map(i=>i.number),...loadChatSessions().filter(s=>s.contactId===owner&&!s.isGroup).map(s=>s.characterRemarkForUser||"")].filter(Boolean).map(norm);
 const label=norm(name);
 return labels.some(value=>label===value || (value.length>=2 && label.startsWith(value) && /^[（(【\[]/.test(name.slice(value.length).trim())));
}
/** Historical simulations are local NPC content only, never shared/native communication.
 * Capture before and after the response so a changed alias or real group cannot be bypassed.
 * No current communication bodies are loaded or disclosed to the model here.
 */
export function buildCheckPhoneHistoricalCommunicationPolicy(owner:string) {
 const chars=loadCharacters();
 const sessions=loadChatSessions();
 const contacts=loadChatContacts();
 const sms=loadSms();
 const userIdentities=loadUserIdentities();
 const identityKey=(s:string)=>s.normalize("NFKC").replace(/[\p{P}\p{Z}\s]/gu,"").toLowerCase();
 const keys=(values:Array<string|undefined|null>)=>new Set(values.filter((v):v is string=>!!v?.trim()).map(identityKey).filter(Boolean));
 const blockedUsers=keys(["用户","user","{{user}}","我","你","您","本人",
  ...userIdentities.flatMap(i=>[i.name,i.id]),
  sms.realNumber,...sms.identities.map(i=>i.number),...sms.threads.flatMap(t=>[t.number,t.alias,t.characterNumber]),
  ...Object.values(sms.contactAliases??{}),...Object.values(sms.characterNumbers??{}),
  ...sessions.flatMap(s=>[s.characterRemarkForUser])]);
 const characterLabels=(id:string)=>[
  ...chars.filter(c=>c.id===id).flatMap(c=>[c.id,c.name,c.wechatID,resolveChatCharacterDisplayName(c)]),
  ...contacts.filter(c=>c.characterId===id).map(c=>c.nickname),
  ...sessions.filter(s=>!s.isGroup&&s.contactId===id).map(s=>s.alias),
 ];
 const blockedCharacters=keys(chars.flatMap(c=>characterLabels(c.id)));
 const ownerLabels=keys(characterLabels(owner));
 const groupNames=keys(sessions.filter(s=>s.isGroup).flatMap(s=>[s.groupName||"群聊",s.id]));
 const groupTextBlocked=keys(["用户",...userIdentities.map(i=>i.name)]);
 // Recognise aliases followed by bracketed qualifiers, or embedded as bracketed names.
 const matches=(set:Set<string>,name:string)=>[name,...name.split(/[（()）【】\[\]{}:：/|]/)].some(v=>set.has(identityKey(v)));
 const safeName=(name:string)=>!!identityKey(name)&&!/^\+?[\d（）() -]{5,}$/.test(name.trim());
 const allowNpcName=(name:string)=>safeName(name)&&!matches(blockedUsers,name)&&!matches(blockedCharacters,name);
 return {
  allowNpcName,
  allowGroupName:(name:string)=>allowNpcName(name)&&!matches(groupNames,name),
  // The existing group projection does not show groups containing the user name
  // in a preview or message. Reject those at append time rather than saving invisible records.
  allowGroupText:(text:string)=>![...groupTextBlocked].some(name=>identityKey(text).includes(name)),
  isOwnerName:(name:string)=>matches(ownerLabels,name)&&!matches(blockedUsers,name),
 };
}

function counterpart(owner:string,name:string){
 const chars=loadCharacters(); const group=loadCharacterWorldGroups().find(g=>g.memberIds.includes(owner));
 const matches=chars.filter(c=>group?.memberIds.includes(c.id)&&norm(c.name)===norm(name));
 if(matches.length!==1)return null;
 const peer=matches[0];
 if(peer.id===owner||!characterChatFriends(owner,peer.id))return null;
 return peer;
}
export function allowedCheckPhoneContact(owner:string,name:string):boolean {
 const matches=loadCharacters().filter(c=>norm(c.name)===norm(name));
 return !matches.length || (matches.length===1&&characterChatFriends(owner,matches[0].id));
}
function sourceName(kind:Kind,row:Row):string {
 return kind==="sms"?(row as CheckPhoneMessageThread).sender:(row as CheckPhoneChatConversation|CheckPhoneCallLog).name;
}
function invert(direction:string){return direction==="incoming"?"outgoing":"incoming";}
function project(event:Event,owner:string):Row {
 const peerId=event.owner===owner?event.peer:event.owner;
 const name=loadCharacters().find(c=>c.id===peerId)?.name||"角色";
 const row=event.row;
 const mirrored=owner!==event.owner;
 if(event.kind==="phone") {
  const call=row as CheckPhoneCallLog;
  // A missed incoming call is an unconnected outgoing call at the other end.
  return {...call,id:event.id,name,direction:mirrored?(call.direction==="missed"?"outgoing":(call.direction === "outgoing" && /未接|未通|未接通/.test(call.durationLabel) ? "missed" : invert(call.direction)) as CheckPhoneCallLog["direction"]):call.direction,innerThought:"",summary:call.summary};
 }
 const thread=row as CheckPhoneChatConversation|CheckPhoneMessageThread;
 const messages=thread.messages.map(m=>({...m,direction:mirrored?invert(m.direction) as "incoming"|"outgoing":m.direction}));
 return event.kind==="chat"?{...(row as CheckPhoneChatConversation),id:event.id,name,messages}:{...(row as CheckPhoneMessageThread),id:event.id,sender:name,messages};
}
/** Build a local projection against one ledger snapshot; never write storage. */
function prepareSharedRows<T extends Row>(owner:string,kind:Kind,rows:T[],events:Event[],includeIncoming:boolean):{rows:T[];changed:boolean}{
 const chars=loadCharacters();let changed=false;
 const unrelated:T[]=[];
 for(const row of rows){
  if(row.id.startsWith("shared:"))continue;
  const name=sourceName(kind,row);
  if(isUserCommunicationName(owner,name))continue;
  const peer=counterpart(owner,name);
  if(!peer){if(!chars.some(c=>norm(c.name)===norm(name)))unrelated.push(row);continue;}
  if(!includeIncoming)continue;
  const pair=[owner,peer.id].sort().join(":");
  const signature=kind==="phone"?`${(row as CheckPhoneCallLog).createdAt}:${(row as CheckPhoneCallLog).durationLabel}`:"thread";
  const id=`shared:${kind}:${pair}:${signature}`;
  const existing=events.find(e=>e.id===id);
  if(existing){
   if(kind!=="phone"){
    const previous=project(existing,owner) as CheckPhoneChatConversation|CheckPhoneMessageThread;
    const incoming=row as CheckPhoneChatConversation|CheckPhoneMessageThread;
    const same=(a:typeof previous.messages[number],b:typeof previous.messages[number])=>a.text===b?.text&&a.direction===b?.direction&&a.timeLabel===b?.timeLabel;
    const prefix=previous.messages.every((m,i)=>same(m,incoming.messages[i]));
    const appended=prefix?incoming.messages.slice(previous.messages.length):incoming.messages.filter(m=>!previous.messages.some(old=>same(old,m)));
    if(appended.length){
     const extended=[...(existing.row as CheckPhoneChatConversation|CheckPhoneMessageThread).messages,...appended.map(m=>({...m,direction:owner===existing.owner?m.direction:invert(m.direction) as "incoming"|"outgoing"}))];
     existing.row={...existing.row,messages:extended,preview:incoming.preview,timeLabel:incoming.timeLabel} as Row;changed=true;
    }
   }
   continue;
  }
  events.push({id,kind,owner,peer:peer.id,row});changed=true;
 }
 const shared=events.filter(e=>e.kind===kind&&(e.owner===owner||e.peer===owner)&&chars.some(c=>c.id===e.owner)&&chars.some(c=>c.id===e.peer)).map(e=>project(e,owner) as T);
 return {rows:[...shared,...unrelated],changed};
}

/** Read-only projection for normal viewing; cached shared IDs are reprojected
 * from the durable ledger. Generating/persisting a draft never mirrors it. */
export function sharedCommunicationRows<T extends Row>(owner:string,kind:Kind,rows:T[],_readOnly?:false):T[]{
 return prepareSharedRows(owner,kind,rows,read(),false).rows;
}

let commitQueue:Promise<void>=Promise.resolve();
export type SharedCommunicationPlan<T extends Row> = {
 rows:T[];
 /** Call only after the owning app snapshot has durably committed. */
 commit:(stillCurrent?:()=>boolean)=>Promise<void>;
};
export function planSharedCommunicationRows<T extends Row>(owner:string,kind:Kind,rows:T[]):SharedCommunicationPlan<T>{
 // Keep the original incoming rows, not projected shared IDs. They are plain
 // serializable app records; later mutation of the preview cannot affect sync.
 const original=JSON.parse(JSON.stringify(rows)) as T[];
 const projected=prepareSharedRows(owner,kind,JSON.parse(JSON.stringify(original)) as T[],read(),true).rows;
 // Identify exactly the formal peers represented in this preview. A later
 // rename, new card or newly accepted friendship must not turn an NPC draft
 // into a cross-role write that was never present in the saved snapshot.
 const candidates=original.flatMap(row=>{
   if(row.id.startsWith("shared:"))return [];
   const name=sourceName(kind,row);
   if(isUserCommunicationName(owner,name))return [];
   const peer=counterpart(owner,name);
   return peer?[{row,peerId:peer.id}]:[];
 });
 return {rows:projected,commit(stillCurrent=()=>true){
   const task=commitQueue.then(async()=>{
     // A queued plan is not authority: confirm ownership AFTER acquiring the
     // single writer, recalculate against the latest durable-value cache, and
     // recheck the current card/friend policy before emitting side effects.
     if(!stillCurrent())throw new Error("查手机回复已被更新，未同步旧共享通信");
     const authorized=candidates.filter(({row,peerId})=>!isUserCommunicationName(owner,sourceName(kind,row))&&counterpart(owner,sourceName(kind,row))?.id===peerId).map(({row})=>row);
     if(!authorized.length)return;
     const expected=kvGet(KEY);
     const events=parseEvents(expected);
     const {changed}=prepareSharedRows(owner,kind,authorized,events,true);
     if(!changed)return;
     if(!stillCurrent())throw new Error("查手机回复已被更新，未同步旧共享通信");
     await kvCommitIfUnchanged(KEY,expected,JSON.stringify(events),"共享通信记录已更新，请刷新后重试同步",stillCurrent);
     if(typeof window!=="undefined")window.dispatchEvent(new Event(COMMUNICATIONS_UPDATED_EVENT));
   });
   commitQueue=task.catch(()=>undefined);
   return task;
 }};
}

/** One selector for Chat/SMS/Phone: read on display, stage during generation. */
export function stageSharedCommunicationRows<T extends Row>(owner:string,kind:Kind,rows:T[],collect?:CheckPhoneCommitCollector):T[]{
 if(!collect)return sharedCommunicationRows(owner,kind,rows);
 const plan=planSharedCommunicationRows(owner,kind,rows);
 collect(plan.commit);
 return plan.rows;
}

export function sharedCommunicationsPrompt(owner:string):string {
 const friends=loadCharacters().filter(c=>characterChatFriends(owner,c.id)).map(c=>c.name);
 return "已确认互为Chat好友的正式角色（仅这些角色可新增私人通信）："+(friends.join("、")||"无")+"\n"+read().filter(e=>e.owner===owner||e.peer===owner).map(e=>{const row=project(e,owner);return `${e.kind}: ${JSON.stringify(e.kind==="phone"?row:{...row,messages:(row as CheckPhoneChatConversation|CheckPhoneMessageThread).messages.slice(-10)})}`;}).join("\n");
}
