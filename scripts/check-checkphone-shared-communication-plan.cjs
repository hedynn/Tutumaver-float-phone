// Pure shared-communication staging, with deterministic durable CAS/queue fixtures.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const source=ts.transpileModule(fs.readFileSync("lib/checkphone-communications.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const cards=[{id:"a",name:"甲"},{id:"b",name:"乙"},{id:"c",name:"丙"},{id:"d",name:"丁"}];
const pair=(a,b)=>[a,b].sort().join(":");
const friends=new Set(["a:b","c:d"]);
let raw=null,writes=0,updates=0,fail=false,hold=null;
const pending=[];
const stubs={
 "./kv-db":{registerKvMigration(){},kvGet:()=>raw,async kvCommitIfUnchanged(_key,expected,value){
    assert.equal(expected,raw,"compare current durable bytes");
    if(hold){pending.push(hold);await hold.promise;}
    if(fail)throw Error("fixture quota");
    assert.equal(expected,raw,"no lost concurrent writes");
    raw=value;writes++;
 }},
 "./character-storage":{loadCharacters:()=>cards},
 "./character-world-storage":{loadCharacterWorldGroups:()=>[{memberIds:["a","b","c","d"]}],characterChatFriends:(a,b)=>friends.has(pair(a,b))},
 "./settings-storage":{loadUserIdentities:()=>[{id:"user-id",name:"真实用户"}],resolveUserIdentity:()=>({name:"真实用户"})},
 "./chat-storage":{loadChatContacts:()=>[],loadChatSessions:()=>[]},
 "./chat-profile-storage":{resolveChatCharacterDisplayName:c=>c.name},
 "./sms-storage":{loadSms:()=>({realNumber:"12345",identities:[],threads:[]})}
};
const mod={exports:{}};
new Function("module","exports","require","window",source)(mod,mod.exports,key=>{
 assert(key in stubs,key);return stubs[key];
},{dispatchEvent(){updates++}});
const {planSharedCommunicationRows:plan,sharedCommunicationRows:read,stageSharedCommunicationRows:stage}=mod.exports;
const msg=(id,text,direction="incoming")=>({id,text,timeLabel:"10:00",direction});
const chat=(name,id,messages)=>({id,name,messages,preview:messages.at(-1).text,timeLabel:"10:00",tagLabel:"好友"});
const events=()=>JSON.parse(raw??"[]");
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
(async()=>{
 const original=chat("乙","raw-chat",[msg("1","first")]);
 const npc=chat("普通NPC","raw-npc",[msg("n","only local")]);
 const p=plan("a","chat",[original,npc,chat("真实用户","fake-user",[msg("u","forbidden")])]);
 assert.equal(raw,null);assert.equal(writes,0);assert.equal(updates,0);
 assert.deepEqual(p.rows.map(r=>r.id),["shared:chat:a:b:thread","raw-npc"]);
 assert.equal(read("b","chat",[]).length,0);
 assert.equal(stage("b","chat",[]).length,0);
 const stagedCommits=[];assert.deepEqual(stage("a","chat",[original],fn=>stagedCommits.push(fn)).map(x=>x.id),["shared:chat:a:b:thread"]);
 assert.equal(stagedCommits.length,1);assert.equal(writes,0);
 // Mutating the returned preview or original input never mutates the committed payload.
 p.rows[0].messages[0].text="mutated preview";p.rows[1].name="丙";original.messages[0].text="mutated input";
 assert.equal(writes,0);
 await p.commit(()=>true);
 assert.equal(writes,1);assert.equal(updates,1);
 assert.deepEqual(read("b","chat",[])[0].messages,[msg("1","first","outgoing")]);
 assert.equal(events().length,1);
 await p.commit();assert.equal(writes,1,"same plan idempotent");
 const append=plan("b","chat",[chat("甲","next-chat",[msg("1","first","outgoing"),msg("2","reply")])]);
 assert.equal(read("a","chat",[])[0].messages.length,1);
 await append.commit();
 assert.deepEqual(read("a","chat",[])[0].messages,[msg("1","first"),msg("2","reply","outgoing")]);
 // Queue multiple plans against the same initial ledger. Later computes against
 // latest committed ledger; stale before queue execution never commits.
 const gate=deferred();hold=gate;
 const ad=plan("c","chat",[chat("丁","cd",[msg("c","other pair")])]);
 const stale=plan("a","chat",[chat("乙","stale",[msg("s","old request")])]);
 const fresh=plan("a","chat",[chat("乙","fresh",[msg("f","new request")])]);
 let current=true;
 const first=ad.commit(),second=stale.commit(()=>current),third=fresh.commit();
 const staleRejected=assert.rejects(second,/回复已被更新/);
 await Promise.resolve();assert.equal(pending.length,1);
 current=false;hold=null;gate.resolve();
 await Promise.all([first,staleRejected,third]);
 assert.equal(events().length,2);assert(read("c","chat",[])[0].messages.some(m=>m.text==="other pair"));
 assert(!read("a","chat",[])[0].messages.some(m=>m.text==="old request"));
 assert(read("a","chat",[])[0].messages.some(m=>m.text==="new request"));
 const before=raw;
 fail=true;
 await assert.rejects(plan("a","chat",[chat("乙","failure",[msg("x","quota")])]).commit(),/quota/);
 assert.equal(raw,before);fail=false;
 // Friendship policy can tighten after generation; it cannot expand a staged
 // NPC record to shared data or reroute a renamed card.
 const unfriend=plan("a","chat",[chat("乙","after-unfriend",[msg("z","suppressed")])]);
 friends.delete("a:b");await unfriend.commit();assert.equal(raw,before);
 const notFriend=plan("a","chat",[chat("乙","previously-blocked",[msg("xx","new friend later")])]);
 friends.add("a:b");await notFriend.commit();assert.equal(raw,before);
 const npcThenCard=plan("a","chat",[chat("新NPC","npc-then-card",[msg("new","not shared")])]);
 cards.push({id:"e",name:"新NPC"});friends.add("a:e");await npcThenCard.commit();assert.equal(raw,before);
 const renamed=plan("a","chat",[chat("乙","rename",[msg("rename","must not reroute")])]);
 const former=cards.find(c=>c.id==="b"),replacement=cards.find(c=>c.id==="e");
 former.name="乙新";replacement.name="乙";
 await renamed.commit();assert.equal(raw,before);
 former.name="乙";replacement.name="新NPC";
 const sms=plan("a","sms",[{id:"s",sender:"乙",preview:"sms",timeLabel:"11:00",kind:"person",messages:[msg("s","sms")]}]);
 const call=plan("a","phone",[{id:"p",name:"乙",createdAt:"2026-01-01T00:00:00.000Z",durationLabel:"未接通",direction:"missed",summary:"未接",innerThought:"private"}]);
 await Promise.all([sms.commit(),call.commit()]);
 assert.equal(read("b","sms",[])[0].messages[0].direction,"outgoing");
 const mirrored=read("b","phone",[])[0];
 assert.equal(mirrored.id,"shared:phone:a:b:2026-01-01T00:00:00.000Z:未接通");assert.equal(mirrored.direction,"outgoing");assert.equal(mirrored.innerThought,"");
 assert.equal(writes,updates);
 console.log("PASS shared communication plan: no draft side effects, stale queue guard, durable CAS failure, revalidation, idempotence, pair isolation, chat/SMS/call mirroring");
})().catch(e=>{console.error(e);process.exitCode=1;});
