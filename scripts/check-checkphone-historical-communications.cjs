// Real append policy + read projections; no network, no native/shared writes.
const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
const source=(path)=>fs.readFileSync(path,"utf8");
function load(path,imports={}){
  const exports={};
  const js=ts.transpileModule(source(path),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function("exports","require",js)(exports,id=>{assert.ok(id in imports,id);return imports[id];});
  return exports;
}
const dateHelper=load("lib/checkphone-record-date.ts");
const historical=load("lib/checkphone-historical-run.ts",{"./checkphone-record-date":dateHelper});
const chars=[{id:"role",name:"程野",wechatID:"wx-owner"},{id:"peer",name:"周沉",wechatID:"wx-peer"}];
const sessions=[{id:"real-session",contactId:"role",alias:"哥哥",characterRemarkForUser:"小嘉"},{id:"real-group-id",isGroup:true,groupName:"真实群",participantIds:["role"]},{id:"peer-session",contactId:"peer",alias:"老周"}];
const contacts=[{id:"c-peer",characterId:"peer",nickname:"好友周"}];
const sms={realNumber:"12345678901",identities:[{number:"12345678902"}],threads:[{id:"real-sms",characterId:"role",identityId:"real",number:"12345678901",updatedAt:1000},{id:"virtual-sms",characterId:"role",identityId:"virtual",number:"12345678903",alias:"虚拟号码备注",characterNumber:"55555555555",updatedAt:2000}],messages:[{id:"m-sms",threadId:"real-sms",delivered:true,original:"真实短信",createdAt:Date.parse("2026-11-29"),direction:"outgoing"},{id:"m-virtual",threadId:"virtual-sms",delivered:true,original:"真实虚拟号短信",createdAt:Date.parse("2026-11-28"),direction:"outgoing"}],contactAliases:{"12345678903":"虚拟别名"},characterNumbers:{role:"98765432101"}};
const blockedShared={id:"shared:chat:peer:role:thread",kind:"chat",owner:"role",peer:"peer",row:{id:"old-shared",name:"周沉",messages:[{id:"sh1",text:"正式角色共享通信",direction:"incoming",timeLabel:"2026-11-20"}],preview:"正式角色共享通信",timeLabel:"2026-11-20",tagLabel:"补充会话"}};
let sharedWrites=0;
const readOnly={
  "./kv-db":{kvGet:()=>JSON.stringify([blockedShared]),kvSet:()=>{sharedWrites++;throw Error("historical communication must not write shared state");},registerKvMigration(){}},
  "./character-storage":{loadCharacters:()=>chars},
  "./character-world-storage":{characterChatFriends:(a,b)=>a!==b,loadCharacterWorldGroups:()=>[{memberIds:["role","peer"]}]},
  "./settings-storage":{loadUserIdentities:()=>[{id:"uid",name:"苏清嘉"}],resolveUserIdentity:()=>({name:"苏清嘉"})},
  "./chat-storage":{loadChatSessions:()=>sessions,loadChatContacts:()=>contacts},
  "./chat-profile-storage":{resolveChatCharacterDisplayName:c=>c.id==="peer"?"周教官":"程队"},
  "./sms-storage":{loadSms:()=>sms},
};
const comm=load("lib/checkphone-communications.ts",readOnly);
const policy=comm.buildCheckPhoneHistoricalCommunicationPolicy("role");
for(const label of ["苏清嘉","小嘉（用户）","周沉","周教官","好友周","老周","程队","12345678901","12345678902","12345678903","虚拟号码备注","虚拟别名","wx-peer","98765432101","用户","USER","{{user}}","我"])assert.equal(policy.allowNpcName(label),false,label);
assert(policy.allowNpcName("纸艺好友"));
assert(!policy.allowGroupName("真实群（工作）"));assert(!policy.allowGroupName("real-group-id"));
assert(policy.isOwnerName("程野"));assert(policy.isOwnerName("程队"));assert(!policy.isOwnerName("我"));

const period={start:"2026-11-01",end:"2026-11-30"};
const day="2026-11-10",future="2026-12-01";
const bubble=(id,text,timeLabel=day,direction="incoming",authorLabel)=>({id,text,timeLabel,direction,authorLabel});
const conversation=(id,name,messages,tagLabel="补充会话")=>({id,name,messages,preview:messages.at(-1)?.text,timeLabel:messages.at(-1)?.timeLabel,tagLabel});
const group=(id,name,messages)=>({...conversation(id,name,messages),memberCountLabel:"3",activityLabel:messages.at(-1)?.timeLabel});
const nativeConversation=conversation("real_conv_1","苏清嘉",[bubble("native-message","真实私聊")],"真实会话");
const nativeGroup=group("real_group_real-group-id","真实群",[bubble("native-group-message","真实群聊",day,"incoming","周沉")]);
const existing=conversation("existing-npc","纸艺好友",[bubble("old-dated","旧日期","2026-11-15"),bubble("old-relative","近期真实模拟内容","刚刚")]);
const existingGroup=group("existing-group","纸艺群",[bubble("old-group","群内新话题","昨天","incoming","纸艺好友")]);
const ambiguous={...conversation("dup-a","同名",[bubble("a","旧消息")])};
const priorChat={headerTitle:"旧聊天",headerSubtitle:"旧副标题",conversations:[nativeConversation,existing,ambiguous,{...ambiguous,id:"dup-b"}],groups:[nativeGroup,existingGroup],contacts:[{id:"original-contact"}],momentsFeed:[{id:"original-moment"}]};
const incomingChat={
 conversations:[
  conversation("c1","纸艺好友",[bubble("same","更早的话题","2026-11-10 17:03"),bubble("f","未来",future),bubble("relative","没日期","昨天"),bubble("dup","更早的话题","2026-11-10"),bubble("plain","本地另条消息",day,"outgoing"),bubble("native:forged","不能复用原生ID")]),
  conversation("c2","苏清嘉",[bubble("x","冒充用户")]),conversation("c3","好友周",[bubble("x","冒充正式角色")]),conversation("c4","同名",[bubble("x","混入歧义")]),conversation("real_conv_injected","未知NPC",[bubble("x","伪造原生ID")]),
  conversation("c5","陌生NPC",[bubble("same","不同NPC同模型序号")]),
 ],
 groups:[
  group("g1","真实群",[bubble("x","冒充实际群",day,"incoming","纸艺好友")]),
  group("g2","虚拟群",[bubble("x","虚构用户参与",day,"incoming","苏清嘉"),bubble("y","NPC消息：今天遇见苏清嘉",day,"incoming","纸艺好友")]),
  group("g3","虚拟角色群",[bubble("x","冒充正式角色",day,"incoming","周教官")]),
  group("g4","独立纸艺群",[bubble("same","拥有者讲话",day,"outgoing","程野"),bubble("same","NPC讲话",day,"incoming","纸艺好友")]),
  group("g5","纸艺群",[bubble("x","不同成员，不接到已有同名群",day,"incoming","另一个NPC")]),
  group("g6","纸艺群",[bubble("x","同名且明确相同成员",day,"incoming","纸艺好友")]),
  group("g7","仅自己",[bubble("x","没有NPC",day,"outgoing","程野")]),
 ],
 contacts:[{id:"forged-contact"}],momentsFeed:[{id:"forged-moment"}],
};
const merge=(app,old,inc)=>historical.appendCheckPhoneHistoricalRun(app,old?{payload:old}:null,inc,period,policy);
const baseline=JSON.stringify(priorChat);
let q=merge("chat",priorChat,incomingChat);
assert.equal(JSON.stringify(priorChat),baseline);
assert.deepEqual(q.payload.conversations.map(c=>c.name),["苏清嘉","纸艺好友","同名","同名","陌生NPC"]);
assert.equal(q.payload.conversations[0],nativeConversation);
assert.equal(q.payload.conversations[1].preview,"近期真实模拟内容");
assert.equal(q.payload.conversations[1].timeLabel,"刚刚");
assert.equal(q.payload.conversations[1].messages[0].timeLabel,day);
assert.equal(q.payload.conversations[1].messages[0].text,"本地另条消息");
assert.equal(q.payload.conversations[1].messages[1].text,"更早的话题");
assert.equal(q.payload.conversations[1].messages[1].timeLabel,"2026-11-10 17:03");
assert(!q.payload.conversations[1].messages.some(m=>m.text==="不能复用原生ID"));
assert.equal(q.payload.conversations[1].messages.at(-1).id,"old-relative");
assert(q.payload.conversations[1].messages.some(m=>m.id.startsWith("history-simulation:")));
assert.equal(q.payload.groups[0],nativeGroup);
assert.equal(q.payload.groups[1].messages[0].text,"同名且明确相同成员");
assert(q.payload.groups.some(g=>g.name==="独立纸艺群"));
assert.equal(q.payload.groups.length,4);
assert.deepEqual(q.payload.groups.find(g=>g.name==="虚拟群").messages.map(m=>m.text),["NPC消息：今天遇见苏清嘉"]);
assert.deepEqual(q.payload.contacts,priorChat.contacts);assert.deepEqual(q.payload.momentsFeed,priorChat.momentsFeed);
const allIds=q.payload.conversations.concat(q.payload.groups).flatMap(c=>c.messages.filter(m=>m.id.startsWith("history-simulation:")).map(m=>m.id));
assert.equal(new Set(allIds).size,allIds.length);
assert.equal(merge("chat",q.payload,incomingChat).added,0);
assert.equal(historical.appendCheckPhoneHistoricalRun("chat",null,incomingChat,period).added,0);
const chatResult=q.payload;

// Actual user-facing projection consumes both preserved native rows and the new local rows.
const realPayload={headerTitle:"聊天",headerSubtitle:"",conversations:[nativeConversation],groups:[nativeGroup],contacts:[],momentsFeed:[]};
const engineAst=ts.createSourceFile("lib/checkphone-engine.ts",source("lib/checkphone-engine.ts"),ts.ScriptTarget.Latest,true);
const fn=n=>engineAst.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(engineAst).replace(/^export /,"");
const code=ts.transpileModule(["normalizeEntityName","mergeCheckPhoneMoments","mergeChatPayload","projectCheckPhoneChat"].map(fn).join("\n"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
const contactsProjection=load("lib/checkphone-chat-contacts.ts",{
  "./character-storage":readOnly["./character-storage"],
  "./character-world-storage":{...readOnly["./character-world-storage"],getCharacterWorldGroup:()=>({memberIds:["role","peer"],relations:[]})},
  "./chat-profile-storage":readOnly["./chat-profile-storage"],
  "./chat-storage":readOnly["./chat-storage"],
  "./settings-storage":readOnly["./settings-storage"],
  "./checkphone-communications":comm,
  "./user-knowledge":{userKnowledgeLevel:()=>"known"},
  "./relation-policy":{userRelationNode:id=>"user:"+id},
  "./checkphone-history":{isGeneratedRow:id=>typeof id==="string"&&!!id&&!/^(?:real[:_-]|native[:_-]|sms:|shared:|play:|playthread:|reconcile:)/i.test(id)},
});
const env={
  ...contactsProjection,
  loadCharacters:readOnly["./character-storage"].loadCharacters,
  resolveUserIdentity:readOnly["./settings-storage"].resolveUserIdentity,
  ...comm,
  buildRealCheckPhoneChatPayload:()=>realPayload,
  projectPlayChats:(_,payload)=>payload,projectReconciliations:(_,payload)=>payload,
};
const project=new Function(...Object.keys(env),code+";return projectCheckPhoneChat;")(...Object.values(env));
const projected=project("role",chatResult,false);
assert.equal(projected.conversations.find(r=>r.name==="苏清嘉").messages.length,1);
assert.equal(projected.conversations.find(r=>r.name==="纸艺好友").messages.length,4);
assert.equal(projected.conversations.find(r=>r.name==="周沉").messages[0].text,"正式角色共享通信");
assert.equal(projected.groups.filter(g=>g.name==="真实群").length,1);
assert(projected.groups.some(g=>g.name==="独立纸艺群"));
assert.equal(sharedWrites,0);

// SMS append preserves purely simulated service/bank/codes; true sender aliases stay out.
const realThread={id:"sms:real-sms",sender:"苏清嘉",kind:"personal",preview:"真实短信",timeLabel:"2026-11-29",messages:[bubble("m-sms","真实短信")]};
const oldSms={threads:[realThread,{id:"old-npc-sms",sender:"纸艺好友",kind:"personal",preview:"近期短信",timeLabel:"昨天",messages:[bubble("prior","近期短信","昨天")]}],featuredThreadId:"sms:real-sms"};
const inSms={threads:[
 {id:"s",sender:"纸艺好友",kind:"personal",messages:[bubble("x","之前问活动"),bubble("otp","验证码123456"),bubble("bad","未来",future)]},
 {id:"s2",sender:"苏清嘉",kind:"personal",messages:[bubble("x","假用户短信")]},
 {id:"s3",sender:"虚拟别名",kind:"personal",messages:[bubble("x","假虚拟号短信")]},
 {id:"s4",sender:"另一NPC",kind:"service",messages:[bubble("x","不允许服务短信")]},
 {id:"s5",sender:"周教官",kind:"personal",messages:[bubble("x","冒充正式角色")]},
]};
q=merge("messages",oldSms,inSms);
assert.equal(q.added,3);
assert.equal(q.payload.featuredThreadId,"sms:real-sms");
assert.equal(q.payload.threads[0],realThread);
assert.equal(q.payload.threads[1].preview,"近期短信");
assert.equal(q.payload.threads[1].messages[0].text,"之前问活动");
const smsProjection=load("lib/sms-checkphone.ts",{"./checkphone-communications":comm,"./sms-storage":readOnly["./sms-storage"],"./settings-storage":readOnly["./settings-storage"],"./checkphone-record-date":dateHelper});
const shownSms=smsProjection.mergeSmsIntoCheckPhone("role",q.payload);
assert.equal(shownSms.threads.find(r=>r.id==="sms:real-sms").messages.length,1);
assert.equal(shownSms.threads.find(r=>r.sender==="纸艺好友").messages.length,3);
assert(shownSms.threads.some(r=>r.sender==="另一NPC"&&r.kind==="service"));
assert.equal(shownSms.threads.filter(r=>r.id.startsWith("sms:")).length,2);
assert.equal(sharedWrites,0);

// Local calls, address book and voice mail: keep date without fabricating clock/duration; never write native communications.
const realCall={id:"native:actual-call",name:"苏清嘉",createdAt:"2026-11-21T09:00:00Z",direction:"incoming",summary:"真实通话",durationLabel:"10分",innerThought:"真实"};
const contact=(id,name,note="纸艺社常联系的朋友")=>({id,name,tagLabel:"朋友",note,accentLabel:"常联系"});
const voice=(id,name,createdAt=day,transcript="请收到后回电")=>({id,name,createdAt,durationLabel:"0:20",transcript});
const oldPhone={recents:[realCall],contacts:[contact("kept-contact","旧联系人","保留当前备注")],voicemails:[voice("kept-voice","旧联系人","2026-11-21T09:00:00Z")]};
const call=(id,name,createdAt=day)=>({id,name,createdAt,durationLabel:"5分28秒",direction:"incoming",summary:"聊纸艺",innerThought:"当时的想法"});
const inPhone={recents:[call("c","纸艺好友","2026-11-10T20:12:00+08:00"),call("c2","纸艺好友",day),call("native:fake","新NPC"),call("bad","苏清嘉"),call("peer","周沉"),call("future","纸艺好友",future)],contacts:[contact("n1","纸艺好友"),contact("n2","旧联系人","不得覆盖"),contact("n3","陌生NPC"),contact("n4","苏清嘉"),contact("n5","周沉"),contact("native:fake","另一个NPC"),{id:"forged"}],
 voicemails:[voice("vm1","纸艺好友"),voice("vm2","纸艺好友",day),voice("vm3","纸艺好友","2026-11-11"),voice("vm4","苏清嘉"),voice("vm5","周沉"),voice("vm6","新NPC",future),voice("native:fake","另一个NPC"),{id:"forged"}]};
q=merge("phone",oldPhone,inPhone);
assert.equal(q.added,5);
assert.equal(q.payload.recents[0],realCall);
assert.equal(historical.checkPhoneHistoricalDayFromId(q.payload.recents[1].id),day);
assert.equal(q.payload.recents[1].durationLabel,"5分28秒");
assert.equal(q.payload.recents[1].createdAt,"2026-11-10T20:12:00+08:00");
assert.equal(q.payload.recents[1].historicalClockKnown,true);
assert.deepEqual(q.payload.contacts.map(c=>c.name),["旧联系人","纸艺好友","陌生NPC"]);
assert.equal(q.payload.contacts[0],oldPhone.contacts[0]);
assert.equal(q.payload.contacts[0].note,"保留当前备注");
assert(q.payload.contacts[1].id.startsWith("history-period:"));
assert.equal(q.payload.voicemails.length,3);
assert.equal(q.payload.voicemails[0],oldPhone.voicemails[0]);
assert.deepEqual(q.payload.voicemails.slice(1).map(v=>historical.checkPhoneHistoricalDayFromId(v.id)),["2026-11-11",day]);
assert(q.payload.voicemails.slice(1).every(v=>v.durationLabel==="0:20"));
assert.equal(merge("phone",q.payload,inPhone).added,0);
assert.equal(merge("phone",null,{recents:[],contacts:[contact("only","新NPC")],voicemails:[]}).added,1);
assert.equal(merge("phone",null,{recents:[],contacts:[],voicemails:[voice("only","新NPC")]}).added,1);
const phoneProjection=load("lib/phone-checkphone.ts",{"./checkphone-communications":comm,"./phone-storage":{loadPhoneState:()=>({calls:[{id:"actual-call",characterId:"role",direction:"outgoing",status:"completed",transcript:[],startedAt:Date.parse(realCall.createdAt),durationSec:10}]})},"./settings-storage":readOnly["./settings-storage"]});
const shownPhone=phoneProjection.mergeNativePhoneIntoCheckPhone("role",q.payload);
assert.equal(shownPhone.recents.length,2);
assert.equal(shownPhone.recents.filter(r=>r.id.startsWith("native:")).length,1);
assert(shownPhone.recents.some(r=>r.name==="纸艺好友"&&r.id.startsWith("history-simulation:")));
assert.equal(shownPhone.contacts.length,3);
assert.equal(shownPhone.voicemails.length,3);
const continuity=historical.summarizeCheckPhoneHistoricalContinuity([{appId:"phone",payload:q.payload}],period);
assert(continuity.includes("请收到后回电"));
assert(!continuity.includes("保留当前备注"));
assert.equal(sharedWrites,0);
console.log("PASS NPC-only append + projection: real user and same-name native groups, formal role/user/SMS aliases, ambiguity, invalid/relative/future dates, prior preview/metadata, no native/shared writes, no invented times");

// A date-only recalled message must never become later than existing same-day
// records with a known clock, including midnight. Preserve preview/time metadata.
for (const [app,section,oldThread,newThread] of [
 ["chat","conversations",conversation("samechat","纸艺好友",[bubble("old-midnight","当天午夜","2026-11-10 00:00"),bubble("old-evening","当天稍晚","2026-11-10 20:30")]),conversation("newchat","纸艺好友",[bubble("sim","同日无时分")])],
 ["chat","groups",group("samegroup","纸艺群",[bubble("old-midnight","群内午夜","2026-11-10 00:00","incoming","纸艺好友"),bubble("old-evening","群内稍晚","2026-11-10 20:30","incoming","纸艺好友")]),group("newgroup","纸艺群",[bubble("sim","同日群聊",day,"incoming","纸艺好友")])],
 ["messages","threads",{id:"samesms",sender:"纸艺好友",kind:"personal",preview:"短信稍晚",timeLabel:"2026-11-10 20:30",messages:[bubble("old-midnight","短信午夜","2026-11-10 00:00"),bubble("old-evening","短信稍晚","2026-11-10 20:30")]},{id:"newsms",sender:"纸艺好友",kind:"personal",messages:[bubble("sim","同日短信")]}],
]) {
  const old=app==="chat"?{conversations:[],groups:[],contacts:[],momentsFeed:[],[section]:[oldThread]}:{[section]:[oldThread]};
  const next=app==="chat"?{conversations:[],groups:[],contacts:[],momentsFeed:[],[section]:[newThread]}:{[section]:[newThread]};
  const merged=merge(app,old,next).payload[section][0];
  assert.equal(merged.messages[0].timeLabel,day);
  assert.equal(merged.messages[1].id,"old-midnight");
  assert.equal(merged.messages[2].id,"old-evening");
  assert.equal(merged.preview,oldThread.preview);
  assert.equal(merged.timeLabel,oldThread.timeLabel);
}

// Sort thread lists by latest label, not the first date encoded in historical ID.
// Rank yearless legacy month/day against saved snapshot, not Date.parse's default year.
const reference="2026-12-01T12:00:00Z";
const threadsForSort=[
 {id:"history-simulation:2026-11-01:sms:thread:first",timeLabel:"2026-11-29"},
 {id:"history-simulation:2026-11-20:sms:thread:second",timeLabel:"2026-11-20"},
 {id:"old-month-day",timeLabel:"11/28 09:15"},
 {id:"old-unknown",timeLabel:"不明确"},
];
const oldTZ=process.env.TZ;process.env.TZ="America/Los_Angeles";
assert.deepEqual(smsProjection.checkPhoneSmsDisplay(threadsForSort,reference).normal.map(r=>r.id),
 [threadsForSort[0].id,"old-month-day",threadsForSort[1].id,"old-unknown"]);
const pageAst=(path)=>ts.createSourceFile(path,source(path),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const pageFunctions=(path,names)=>{
 const ast=pageAst(path);return ts.transpileModule(names.map(n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast)).join("\n"),
 {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
};
const formatSms=new Function("checkPhoneRecordDate","formatChatUiTime",pageFunctions("components/checkphone/checkphone-messages-page.tsx",["formatMessageTime"])+";return formatMessageTime;")(dateHelper.checkPhoneRecordDate,()=>{throw Error("date-only must not use clock formatter");});
assert.equal(formatSms("2026-11-29",reference),"11月29日");
assert.equal(formatSms("11/28",reference),"11月28日");
assert.equal(formatSms("11/28 09:15",reference),"11月28日 09:15");
const chatSort=new Function("checkPhoneRecordDate","sortCheckPhoneRecords",pageFunctions("components/checkphone/checkphone-chat-page.tsx",["isRealDirectConversation","parseCheckPhoneTimeRank","checkPhoneThreadTimeRank","sortCheckPhoneGroupsByRecent","sortCheckPhoneConversations"])+";return {sortCheckPhoneGroupsByRecent,sortCheckPhoneConversations};")(dateHelper.checkPhoneRecordDate,dateHelper.sortCheckPhoneRecords);
const listRows=threadsForSort.map(r=>({...r,messages:[bubble("earliest","历史早期消息","2026-11-01")]}));
const expected=[threadsForSort[0].id,"old-month-day",threadsForSort[1].id,"old-unknown"];
assert.deepEqual(chatSort.sortCheckPhoneGroupsByRecent(listRows,reference).map(r=>r.id),expected);
assert.deepEqual(chatSort.sortCheckPhoneConversations(listRows,reference).map(r=>r.id),expected);
if(oldTZ===undefined)delete process.env.TZ;else process.env.TZ=oldTZ;
console.log("PASS date-only precedence, preserved known same-day latest preview, thread.timeLabel sorting and SMS date display in negative UTC offset");
const tgMessage=(id,authorName,text,createdAt=day,direction="incoming")=>({id,authorName,text,createdAt,direction,messageType:"text"});
const tgThread=(id,title,kind,messages,extra={})=>({id,title,kind,messages,unreadCount:0,...extra});
const tgExisting=tgThread("generated-local-id","纸艺好友","direct",[
 tgMessage("tg-mid","纸艺好友","当日零点","2026-11-10 00:00"),
 tgMessage("tg-night","程野","当天晚间","2026-11-10 21:00","outgoing"),
],{pinned:true,muted:true,lastStatus:"read",unreadCount:2});
const tgNative=tgThread("real:group","真实群","group",[tgMessage("m","纸艺好友","实际群消息")]);
const tgPrior={threads:[tgExisting,tgNative],headerTitle:"原 Telegram",headerSubtitle:"保留"};
const tgNext={threads:[
 tgThread("1","纸艺好友","direct",[tgMessage("a","纸艺好友","当日回忆"),tgMessage("b","纸艺好友","当日回忆"),tgMessage("c","纸艺好友","将来",future),tgMessage("d","纸艺好友","无时刻","昨天")]),
 tgThread("2","真实群","group",[tgMessage("a","纸艺好友","群不应生成")]),
 tgThread("3","苏清嘉","direct",[tgMessage("a","苏清嘉","实际用户不生成")]),
 tgThread("4","周教官","direct",[tgMessage("a","周教官","实际角色不生成")]),
 tgThread("5","虚拟频道","channel",[tgMessage("a","虚拟频道","频道文章")],{handle:"@fiction",online:true,unreadCount:50}),
 tgThread("6","虚拟纸艺群","group",[tgMessage("a","纸艺好友","收到消息"),tgMessage("b","程野","发出消息",day,"outgoing")]),
 tgThread("7","假群","group",[tgMessage("a","苏清嘉","不允许用户")]),
 tgThread("8","Saved Messages","saved",[tgMessage("a","程野","自己的备忘",day,"outgoing")]),
 tgThread("9","机器人","direct",[tgMessage("a","机器人","服务通知")],{isBot:true}),
 tgThread("10","真实账户","direct",[tgMessage("a","真实账户","正式账户")],{handle:"周教官"}),
]};
let tgOut=merge("telegram",tgPrior,tgNext);
assert.equal(tgOut.added,6);
assert.equal(tgOut.payload.threads[0].messages[0].text,"当日回忆");
assert.equal(tgOut.payload.threads[0].messages.at(-1).id,"tg-night");
assert.equal(tgOut.payload.threads[0].pinned,true);
assert.equal(tgOut.payload.threads[0].lastStatus,"read");
assert.equal(tgOut.payload.threads[0].unreadCount,2);
assert.equal(tgOut.payload.threads[1],tgNative);
assert.equal(tgOut.payload.threads[2].handle,"@fiction");
assert.equal(tgOut.payload.threads[2].online,false);
assert.equal(tgOut.payload.threads[2].unreadCount,50);
assert.deepEqual(tgOut.payload.threads.map(x=>x.title),["纸艺好友","真实群","虚拟频道","虚拟纸艺群","Saved Messages","机器人"]);
assert.equal(merge("telegram",tgOut.payload,tgNext).added,0);
assert.equal(sharedWrites,0);
const tgDisplay=new Function("checkPhoneRecordDate",pageFunctions("components/checkphone/checkphone-telegram-page.tsx",["formatTelegramTime","formatTelegramClockTime","getLastMessage","sortThreadMessages","sortThreads"])+";return {formatTelegramTime,formatTelegramClockTime,getLastMessage,sortThreadMessages,sortThreads};")(dateHelper.checkPhoneRecordDate);
assert.equal(tgDisplay.getLastMessage(tgOut.payload.threads[0]).id,"tg-night");
assert.equal(tgDisplay.sortThreads(tgOut.payload.threads)[0].id,"generated-local-id");
process.env.TZ="America/Los_Angeles";
assert.equal(tgDisplay.formatTelegramClockTime(day),"2026年11月10日");
assert.equal(tgDisplay.formatTelegramTime(day),"2026年11月10日");
if(oldTZ===undefined)delete process.env.TZ;else process.env.TZ=oldTZ;
const order=(id,createdAt,status="已完成",shopName="小茶馆")=>({id,createdAt,status,shopName,category:"饮品",items:[{name:"茶",icon:"茶"}],amount:15,icon:"茶",scenario:"午后",innerVoice:"喝茶"});
const existingActive=order("actual-order","2026-12-10","待配送"),existingPrecise=order("precise","2026-11-10 21:10","已完成","另一家店");
const oldTake={orders:[existingActive,existingPrecise]};
const newTake={orders:[order("a",day),order("b",day),order("f",future,"已取消"),order("c",day,"配送中"),order("d","昨天"),order("e",day,"已取消","茶摊")]};
const take=merge("takeout",oldTake,newTake);
assert.equal(take.added,2);assert.equal(take.rejected,4);
assert.equal(take.payload.orders[0],existingActive);assert.equal(take.payload.orders[1],existingPrecise);
assert.equal(take.payload.orders[2].createdAt,day);
assert.equal(merge("takeout",take.payload,newTake).added,0);
assert.equal(oldTake.orders.length,2);
console.log("PASS Telegram NPC direct/group/channel/saved, no shared/native writes, active metadata retained, duplicate and protected identity guards; Takeout local append (all ordinary states), known chronology and dedup");
