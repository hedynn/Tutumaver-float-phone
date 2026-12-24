const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
function load(src, stubs) {
  const module = {exports:{}};
  new Function("require","module","exports",ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id => {
    assert(id in stubs, "unknown import: " + id);
    return stubs[id];
  },module,module.exports);
  return module.exports;
}
const characters = [
  {id:"owner",name:"本人"},
  {id:"mother",name:"妈妈",alias:"母亲昵称"},
  {id:"father",name:"爸爸",alias:"父亲昵称"},
  {id:"unfriend",name:"已解除",alias:"旧昵称",wechatID:"旧朋友账号"},
  {id:"outside",name:"无关角色"},
  {id:"group",name:"仅群聊"},
];
const friends = new Set(["mother","father"]);
const contacts = [{characterId:"owner"}];
const sessions = [{id:"session",contactId:"owner",characterRemarkForUser:"用户备注"}];
let user = {id:"identity",name:"用户身份"};
let tier = "close";
const world = {memberIds:characters.map(c=>c.id),relations:[{fromCharacterId:"mother",toCharacterId:"owner",label:"母亲"},{fromCharacterId:"father",toCharacterId:"owner",label:"父亲"}]};
const {projectCheckPhoneChatContacts,captureContactNoteRoster,mergeVerifiedContactNotes} = load(fs.readFileSync("lib/checkphone-chat-contacts.ts","utf8"),{
  "./character-storage":{loadCharacters:()=>characters},
  "./character-world-storage":{characterChatFriends:(_,id)=>friends.has(id),getCharacterWorldGroup:()=>world},
  "./chat-profile-storage":{resolveChatCharacterDisplayName:c=>c.alias??c.name},
  "./chat-storage":{loadChatContacts:()=>contacts,loadChatSessions:()=>sessions},
  "./settings-storage":{resolveUserIdentity:()=>user},
  "./user-knowledge":{userKnowledgeLevel:()=>tier},
  "./relation-policy":{userRelationNode:id=>"user:"+id},
  "./checkphone-communications":{isUserCommunicationName:(_,n)=>["用户身份","用户备注","用户"].includes(n)},
  "./checkphone-history":{isGeneratedRow: id=>!!id && !/^(?:real[:_-]|native[:_-]|sms:|shared:|play:|playthread:|reconcile:)/i.test(id)}
});
const e=fs.readFileSync("lib/checkphone-engine.ts","utf8");
const source=ts.createSourceFile("engine.ts",e,ts.ScriptTarget.Latest,true);
const fn=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==="projectCheckPhoneChat");
assert(fn);
const direct={id:"real_conv_session",name:"用户身份",timeLabel:"今天",messages:[{id:"1"}]};
let readCalls=0;
let actualMoments;
const entry=load(`import { buildRealCheckPhoneChatPayload, projectReconciliations, projectPlayChats, mergeChatPayload, projectCheckPhoneChatContacts } from "deps";
${fn.getText(source)}`,{deps:{
  buildRealCheckPhoneChatPayload:(_,includeMoments)=>{readCalls++; actualMoments=includeMoments;return {contacts:[],conversations:[direct],groups:[],momentsFeed:[]}},
  mergeChatPayload:(real,supplemental)=>({...supplemental,conversations:[...real.conversations,...supplemental.conversations.filter(c=>c.id!==direct.id)]}),
  projectPlayChats:(_,data)=>data,projectReconciliations:(_,data)=>data,projectCheckPhoneChatContacts,
}}).projectCheckPhoneChat;
function row(id,name,info={}) { return {id,name,tagLabel:"同事",relationLabel:"",recentLabel:"昨天",note:"",...info}; }
function conversation(id,name) { return {id,name,tagLabel:"聊天",timeLabel:"昨天",messages:[{id:"m"}]}; }
const payload={contacts:[row("gen1","母亲昵称",{note:"已生成备注"}),row("gen2","已解除"),row("gen3","旧昵称"),row("gen4","无关角色"),row("gen5","NPC甲",{note:"保留记录"}),row("gen6","用户备注"),row("gen7","本人"),row("gen8","unfriend"),row("gen9","旧朋友账号"),row("play:generated","不应复用投影")],conversations:[direct,conversation("npc2","NPC乙"),conversation("npc3","NPC甲"),conversation("shared:1","已解除")],groups:[{name:"群",messages:[{authorLabel:"仅群聊"}]}],momentsFeed:[{authorLabel:"仅动态"}]};
const before=JSON.stringify(payload);
const rows=projectCheckPhoneChatContacts("owner",payload);
assert.equal(JSON.stringify(payload),before);
const projected=entry("owner",payload,false,null);
assert.deepEqual(projected.contacts,rows);assert.equal(readCalls,1);assert.equal(actualMoments,false);assert.equal(JSON.stringify(payload),before);
assert.deepEqual(rows.map(r=>r.name),["用户备注","妈妈","NPC甲","爸爸","NPC乙"]);
assert.deepEqual(rows[0],{id:"real_contact_user",personId:"user",name:"用户备注",tagLabel:"真实联系人",relationLabel:"",recentLabel:"今天",note:""});
assert.equal(rows[1].id,"real_contact_character:mother"); assert.equal(rows[1].note,"已生成备注");assert.equal(rows[1].personId,"mother");assert.equal(rows[1].relationLabel,"母亲");
assert(rows[3].id.startsWith("real_contact_"));assert(rows[4].id.startsWith("real_contact_"));
const roster=captureContactNoteRoster("owner"),us=roster.find(r=>r.personId==="user").slot,ms=roster.find(r=>r.personId==="mother").slot;
const metadata=mergeVerifiedContactNotes("owner",payload,roster,[{slot:us,note:"已知用户备注"},{slot:ms,note:"母亲丰富备注"},{slot:"R999",note:"禁止新增"}]);
const saved={...payload,verifiedContactNotes:metadata};
assert.equal(projectCheckPhoneChatContacts("owner",saved).find(r=>r.personId==="user").note,"已知用户备注");
assert.equal(entry("owner",saved,false,null).contacts.find(r=>r.personId==="mother").note,"母亲丰富备注");
assert.equal(mergeVerifiedContactNotes("owner",saved,roster,[{slot:ms,note:"重复一"},{slot:ms,note:"重复二"}]).find(r=>r.key===roster.find(x=>x.slot===ms).key).note,"母亲丰富备注");
assert.equal(JSON.stringify(payload),before);
tier="stranger";
assert.equal(projectCheckPhoneChatContacts("owner",saved).find(r=>r.personId==="user").note,"");
assert(!mergeVerifiedContactNotes("owner",saved,roster,[{slot:us,note:"旧权限不允许"},{slot:ms,note:"旧权限好友备注"}]).some(r=>roster.some(x=>x.key===r.key)));
tier="close";user={id:"other",name:"另一身份"};
assert.equal(projectCheckPhoneChatContacts("owner",saved).find(r=>r.personId==="user").note,"");
user={id:"identity",name:"用户身份"};
friends.delete("mother");
assert(!mergeVerifiedContactNotes("owner",saved,roster,[{slot:ms,note:"旧好友不允许"}]).some(r=>r.key===roster.find(x=>x.slot===ms).key));
friends.add("mother");
const removed={...payload,contacts:[],conversations:[direct]};
assert.deepEqual(projectCheckPhoneChatContacts("owner",removed).map(r=>r.name),["用户备注","妈妈","爸爸"]);
friends.delete("mother");contacts.length=0;
assert.deepEqual(projectCheckPhoneChatContacts("owner",payload).map(r=>r.name),["NPC甲","爸爸","NPC乙"]);
const empty={contacts:[],conversations:[],groups:[],momentsFeed:[]};
characters.push({id:"collision",name:"旧昵称"});
assert(!projectCheckPhoneChatContacts("owner",{...empty,contacts:[row("collision-row","旧昵称")]}).some(r=>r.name==="旧昵称"));
assert.deepEqual(projectCheckPhoneChatContacts("owner",empty).map(r=>r.name),["爸爸"]);
assert.match(fn.getText(source), /contacts:\s*projectCheckPhoneChatContacts\(characterId, \{ \.\.\.projected, verifiedContactNotes: cached.verifiedContactNotes \}\)/);
// Use the actual existing backup merger, with the sidecar kept separate from
// normal rows. Merge is keyed; overwrite is still exact and uses its own path.
const {mergeCheckPhoneSnapshot}=load(fs.readFileSync("lib/data-management/checkphone-merge.ts","utf8"),{"../sha256-stream":{}});
const noteA={key:JSON.stringify(["user","identity","close"]),note:"本机备注"};
const noteB={key:JSON.stringify(["character","mother","identity","close"]),note:"归档备注"};
const snapshot=(notes,owner="owner")=>({id:owner+":chat",characterId:owner,appId:"chat",payload:{conversations:[],contacts:[],groups:[],momentsFeed:[],verifiedContactNotes:notes}});
for(const local of [snapshot([]),snapshot([noteA])]){
  const archive=snapshot([{...noteA,note:"旧备注"},noteB]);
  const merged=mergeCheckPhoneSnapshot(local.id,local,archive);
  assert.equal(merged.payload.verifiedContactNotes[0].note,local.payload.verifiedContactNotes.length?"本机备注":"旧备注");
  assert.equal(merged.payload.verifiedContactNotes[1].note,"归档备注");
  assert.equal(mergeCheckPhoneSnapshot(local.id,merged,archive),undefined);
  assert.throws(()=>mergeCheckPhoneSnapshot(local.id,local,snapshot([noteB],"other")));
}
assert.throws(()=>mergeCheckPhoneSnapshot("owner:chat",snapshot([noteA]),snapshot([{key:"unknown",note:"错误身份"}])),/身份键无效/);
assert.throws(()=>mergeCheckPhoneSnapshot("owner:chat",snapshot([noteA]),snapshot([noteB,noteB])),/身份重复/);
const legacySnapshot=snapshot([]);delete legacySnapshot.payload.verifiedContactNotes;
assert.deepEqual(mergeCheckPhoneSnapshot("owner:chat",legacySnapshot,snapshot([noteB])).payload.verifiedContactNotes,[noteB]);
const history=fs.readFileSync("lib/checkphone-history.ts","utf8");assert.match(history,/real\[:_-\]/);
console.log("Check Phone contact projection: live user/friends, nickname dedup, explicit deletion + derived read-only private chat, no group/Moments-only, unfriend and no mutation passed");
