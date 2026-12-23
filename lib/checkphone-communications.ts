import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { loadCharacters } from "./character-storage";
import { characterChatFriends, loadCharacterWorldGroups } from "./character-world-storage";
import { loadUserIdentities, resolveUserIdentity } from "./settings-storage";
import { loadChatContacts, loadChatSessions } from "./chat-storage";
import { resolveChatCharacterDisplayName } from "./chat-profile-storage";
import { loadSms } from "./sms-storage";
import type { CheckPhoneChatConversation, CheckPhoneMessageThread, CheckPhoneCallLog } from "./checkphone-config";
const KEY="ai_phone_shared_communications_v1";
registerKvMigration(KEY);
export const COMMUNICATIONS_UPDATED_EVENT="checkphone-communications-updated";
type Kind="chat"|"sms"|"phone";
type Row=CheckPhoneChatConversation|CheckPhoneMessageThread|CheckPhoneCallLog;
type Event={id:string;kind:Kind;owner:string;peer:string;row:Row};
function read():Event[]{try{return JSON.parse(kvGet(KEY)||"[]");}catch{return [];}}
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
/** Only refresh commits generated records. Viewing caches never creates a second event. */
export function sharedCommunicationRows<T extends Row>(owner:string,kind:Kind,rows:T[],commit=false):T[]{
 const chars=loadCharacters();let events=read();let changed=false;
 const unrelated:T[]=[];
 for(const row of rows){
  if(row.id.startsWith("shared:"))continue;
  const name=kind==="sms"?(row as CheckPhoneMessageThread).sender:(row as CheckPhoneChatConversation|CheckPhoneCallLog).name;
  if(isUserCommunicationName(owner,name))continue;
  const peer=counterpart(owner,name);
  if(!peer){if(!chars.some(c=>norm(c.name)===norm(name)))unrelated.push(row);continue;}
  if(!commit)continue;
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
 if(changed){kvSet(KEY,JSON.stringify(events));window.dispatchEvent(new Event(COMMUNICATIONS_UPDATED_EVENT));}
 const shared=events.filter(e=>e.kind===kind&&(e.owner===owner||e.peer===owner)&&chars.some(c=>c.id===e.owner)&&chars.some(c=>c.id===e.peer)).map(e=>project(e,owner) as T);
 return [...shared,...unrelated];
}

export function sharedCommunicationsPrompt(owner:string):string {
 const friends=loadCharacters().filter(c=>characterChatFriends(owner,c.id)).map(c=>c.name);
 return "已确认互为Chat好友的正式角色（仅这些角色可新增私人通信）："+(friends.join("、")||"无")+"\n"+read().filter(e=>e.owner===owner||e.peer===owner).map(e=>{const row=project(e,owner);return `${e.kind}: ${JSON.stringify(e.kind==="phone"?row:{...row,messages:(row as CheckPhoneChatConversation|CheckPhoneMessageThread).messages.slice(-10)})}`;}).join("\n");
}
