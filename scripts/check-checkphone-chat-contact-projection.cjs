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
const user = {id:"identity",name:"用户身份"};
const world = {memberIds:characters.map(c=>c.id),relations:[{fromCharacterId:"mother",toCharacterId:"owner",label:"母亲"},{fromCharacterId:"father",toCharacterId:"owner",label:"父亲"}]};
const {projectCheckPhoneChatContacts} = load(fs.readFileSync("lib/checkphone-chat-contacts.ts","utf8"),{
  "./character-storage":{loadCharacters:()=>characters},
  "./character-world-storage":{characterChatFriends:(_,id)=>friends.has(id),getCharacterWorldGroup:()=>world},
  "./chat-profile-storage":{resolveChatCharacterDisplayName:c=>c.alias??c.name},
  "./chat-storage":{loadChatContacts:()=>contacts,loadChatSessions:()=>sessions},
  "./settings-storage":{resolveUserIdentity:()=>user},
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
const removed={...payload,contacts:[],conversations:[direct]};
assert.deepEqual(projectCheckPhoneChatContacts("owner",removed).map(r=>r.name),["用户备注","妈妈","爸爸"]);
friends.delete("mother");contacts.length=0;
assert.deepEqual(projectCheckPhoneChatContacts("owner",payload).map(r=>r.name),["NPC甲","爸爸","NPC乙"]);
const empty={contacts:[],conversations:[],groups:[],momentsFeed:[]};
characters.push({id:"collision",name:"旧昵称"});
assert(!projectCheckPhoneChatContacts("owner",{...empty,contacts:[row("collision-row","旧昵称")]}).some(r=>r.name==="旧昵称"));
assert.deepEqual(projectCheckPhoneChatContacts("owner",empty).map(r=>r.name),["爸爸"]);
assert.match(fn.getText(source), /contacts:\s*projectCheckPhoneChatContacts\(characterId, projected\)/);
const history=fs.readFileSync("lib/checkphone-history.ts","utf8");assert.match(history,/real\[:_-\]/);
console.log("Check Phone contact projection: live user/friends, nickname dedup, explicit deletion + derived read-only private chat, no group/Moments-only, unfriend and no mutation passed");
