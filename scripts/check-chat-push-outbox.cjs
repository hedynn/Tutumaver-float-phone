// Actual browser outbox merge into real fake-IDB chat storage. Only transport
// and delivery acknowledgement are mocked; no network or real archives.
const assert=require("node:assert/strict"),{build}=require("esbuild"),{JSDOM}=require("jsdom");
require("fake-indexeddb/auto");
const {schemaNames,schemaAnswer,schemaPlan,contextNames,proactivePrefix,proactiveRaw,plannedAnswer,plannedFencedDraft,positiveHandoff}=require("./chat-planned-rehearsal-fixtures.cjs");
const dom=new JSDOM("<main></main>",{url:"https://fixture.invalid"});
for(const key of ["window","document","localStorage","CustomEvent","StorageEvent","Event"])global[key]=key==="window"?dom.window:dom.window[key];
window.indexedDB=indexedDB;
const fixture=String.raw`
export {consumeServerOutbox} from "./lib/push-outbox-client";
export {hydrateKvDb} from "./lib/kv-db";
export {hydrateSettingsDb} from "./lib/settings-db";
export {saveCharacters} from "./lib/character-storage";
export {hydrateChatStorage,saveChatSessions,loadChatMessages,pushChatMessage,saveFollowUpSchedule,loadFollowUpSchedule} from "./lib/chat-storage";
export {loadFollowUpConfig,saveFollowUpConfig} from "./lib/settings-storage";
export {saveStatusRegionConfig} from "./lib/chat-status-region";
export {getApiLogs} from "./lib/api-log-store";
`;
const mocked={
 "./push-client":"export const hasAccountPushSubscription=async()=>true;",
 "./personal-push-cloud":"export const isPersonalPushCloudActive=()=>true;export const personalPushFetch=(...args)=>globalThis.__testOutbox(...args);",
 "./push-recovery":"export const delivered=(id,write)=>{if(write)globalThis.__delivered.add(id);return globalThis.__delivered.has(id)};"
};
(async()=>{
const bundle=await build({stdin:{contents:fixture,resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false,jsx:"automatic",
 plugins:[{name:"fixture-transport",setup(build){
   build.onResolve({filter:/^\.\/(?:push-client|personal-push-cloud|push-recovery)$/},args=>args.importer.endsWith("/push-outbox-client.ts")?{path:args.path,namespace:"fixture"}:null);
   build.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocked[args.path],loader:"js"}));
 }}]});
const mod={exports:{}};new Function("require","module","exports",bundle.outputFiles[0].text)(require,mod,mod.exports);const a=mod.exports;
 await a.hydrateKvDb();await a.hydrateSettingsDb();await a.hydrateChatStorage();
 a.saveFollowUpConfig({...a.loadFollowUpConfig(),enabled:false});
 const stamp=new Date().toISOString();
 const ids=["legacy","new","blocked","blocked-other","normal-match","normal-other","legacy-v1-untouched","legacy-v1-proactive","legacy-v1-planned"];
 a.saveCharacters(ids.map(id=>({id:"char-"+id,name:"样本-"+id,avatar:null,persona:"",createdAt:stamp,updatedAt:stamp})));
 a.saveChatSessions(ids.map(id=>({id,contactId:"char-"+id,name:"样本-"+id,isGroup:false,createdAt:stamp,updatedAt:stamp})));
 const anchors={};for(const id of ids){
   a.saveStatusRegionConfig(id,{mode:"custom",contract:"按字段输出",renderHtml:"<p>{{心情}}</p>",previewRaw:""});
   anchors[id]=a.pushChatMessage({sessionId:id,role:"user",content:"你好。",createdAt:stamp}).id;
 }
 const panel="[状态栏]\n心情=平静\n[/状态栏]",answer=panel+"\n我到了。";
 const head="Thinking process:\n示例不发。\n[邀请见面]\n\n";
 const raw=head+"Final answer:\n"+answer,blocked="Thinking process:\n[邀请见面]\n";
 // At foreground resume, the cloud follow-up already spent its model call.
 // Quarantining its draft must consume the exact matching local schedule too.
 const schedules=[
   ["blocked",0,1],["blocked-other",1,1],
   // prevCount 9 reaches the normal outbox cap after this valid reply, so
   // the matching-clear behavior is observable without rescheduling a round.
   ["normal-match",9,10],["normal-other",8,10],
 ];
 for(const [id,count] of schedules)a.saveFollowUpSchedule({sessionId:id,count,fireAt:Date.now()-1000});
 let entries=ids.map(id=>{
   const isBlocked=id.startsWith("blocked"),follow=schedules.find(item=>item[0]===id);
   return {id,session_id:id,trigger_key:follow?`followup:${id}:${follow[2]}`:"reply:"+id,raw_text:id==="legacy"?raw:isBlocked?"":answer,
    created_at:stamp,meta:{sessionId:id,replyAfterLocalMessageId:anchors[id],characterName:"样本",...(id!=="legacy"?{replyStatusMode:"custom"}:{}),
      ...(follow?{followUpIndex:follow[2],prevCount:id.startsWith("normal")?9:0}:{}),
      ...(id==="legacy"?{}:isBlocked?{replyBoundaryV1:true,rawProviderText:blocked,replyBoundaryUnresolved:true}:
      {replyBoundaryV1:true,rawProviderText:raw,recoveredDraftText:head,reasoningText:id==="normal-match"?undefined:"单独推理",providerReasoningText:"供应商原生推理"})}};
 });
 // A V1 worker already ran the older boundary code but left an unknown
 // draft in raw_text. Re-check before display/action parsing, without changing
 // any existing separated/unresolved records.
 const oldV1=entries.find(e=>e.id==="legacy-v1-untouched");
 oldV1.raw_text=schemaPlan+schemaAnswer;
 oldV1.meta={sessionId:oldV1.session_id,replyAfterLocalMessageId:anchors[oldV1.session_id],replyBoundaryV1:true,replyStatusMode:"custom",replyStatusFields:schemaNames,rawProviderText:oldV1.raw_text,...contextNames};
 const proactive=entries.find(e=>e.id==="legacy-v1-proactive");
 proactive.trigger_key="idle:fixture:1";proactive.raw_text=proactiveRaw;
 proactive.meta={sessionId:proactive.session_id,replyAfterLocalMessageId:anchors[proactive.session_id],replyBoundaryV1:true,replyStatusMode:"custom",replyStatusFields:schemaNames,rawProviderText:proactiveRaw};
 const planned=entries.find(e=>e.id==="legacy-v1-planned");
 planned.trigger_key="timedwake:fixture";planned.raw_text=plannedFencedDraft+positiveHandoff+plannedAnswer;
 planned.meta={sessionId:planned.session_id,replyAfterLocalMessageId:anchors[planned.session_id],replyBoundaryV1:true,replyStatusMode:"custom",rawProviderText:planned.raw_text};
 global.__delivered=new Set();
 global.__testOutbox=async(_,init)=>{
   if(init?.method==="POST"){const removed=JSON.parse(init.body).ids;entries=entries.filter(e=>!removed.includes(e.id));return new Response('{"ok":true}');}
   return new Response(JSON.stringify({ok:true,entries}));
 };
 await a.consumeServerOutbox({force:true,silent:true});
 assert.equal(entries.length,0);assert.equal(global.__delivered.size,ids.length);
 for(const id of ["legacy","new","normal-match","normal-other"]){
   const rows=a.loadChatMessages(id).filter(m=>m.role==="assistant");
   assert.equal(rows.length,1);assert.equal(rows[0].content,"我到了。");
   assert.match(rows[0].recoveredDraftText,/^Thinking process/);assert.equal(rows[0].rawResponseText,answer);
   assert.equal(rows[0].statusPanel,"心情=平静");assert(!rows[0].mediaType);
   if(id==="new")assert.equal(rows[0].reasoningText,"单独推理");
   if(id==="normal-match")assert.equal(rows[0].reasoningText,"供应商原生推理");
 }
 const oldRows=a.loadChatMessages("legacy-v1-untouched").filter(m=>m.role==="assistant");
 assert.equal(oldRows.length,3);
 assert.equal(oldRows[0].recoveredDraftText,schemaPlan);
 assert.equal(oldRows[0].rawResponseText,schemaAnswer);
 assert.equal(oldRows[0].statusPanel,schemaAnswer.split("[/状态栏]")[0].split("[状态栏]")[1].trim());
 assert.deepEqual(oldRows.map(m=>m.mediaType||m.content),["我已经到书店了。","要不要一起来挑书？","sticker"]);
 const proactiveRows=a.loadChatMessages("legacy-v1-proactive").filter(m=>m.role==="assistant");
 assert.equal(proactiveRows.length,3);assert.equal(proactiveRows[0].recoveredDraftText,proactivePrefix);
 assert.equal(proactiveRows[0].rawResponseText,schemaAnswer);
 assert.deepEqual(proactiveRows.map(m=>m.mediaType||m.content),["我已经到书店了。","要不要一起来挑书？","sticker"]);
 const plannedRows=a.loadChatMessages("legacy-v1-planned").filter(m=>m.role==="assistant");
 assert.equal(plannedRows.length,3);assert.equal(plannedRows[0].recoveredDraftText,plannedFencedDraft+positiveHandoff);
 assert.equal(plannedRows[0].rawResponseText,plannedAnswer);
 assert.deepEqual(plannedRows.map(m=>m.mediaType||m.content),["我已经到站了。","sticker","记得带伞。"]);
 for(const id of ["blocked","blocked-other"])assert.equal(a.loadChatMessages(id).filter(m=>m.role==="assistant").length,0);
 assert.equal(a.loadFollowUpSchedule("blocked"),null,"quarantined completed same round cannot fire again locally");
 assert.equal(a.loadFollowUpSchedule("blocked-other").count,1,"different pending round stays scheduled");
 assert.equal(a.loadFollowUpSchedule("normal-match"),null,"valid completed same round still clears");
 assert.equal(a.loadFollowUpSchedule("normal-other").count,8,"valid different round remains unchanged");
 assert(a.getApiLogs().some(log=>log.rawResponse===blocked));assert(a.getApiLogs().some(log=>log.rawResponse===raw && log.reasoning==="供应商原生推理"));
 await a.consumeServerOutbox({force:true,silent:true});
 assert.equal(a.loadChatMessages("legacy").filter(m=>m.role==="assistant").length,1);
 console.log("PASS actual old/new push outbox: recovered drafts attach once, blocked raw is read-only log, no invite, ack/dedup, matching follow-up consumed for valid and quarantined replies, different round intact, real local chat storage");
 dom.window.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
