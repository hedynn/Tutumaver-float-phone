// Actual batch request and prompt assembly boundaries; no model/network or user records.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("lib/checkphone-engine.ts", "utf8");
function cut(start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return source.slice(i, j);
}
function compile(src, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(src, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText, {exports, ...globals});
  return exports;
}
const cfg = compile(fs.readFileSync("lib/checkphone-config.ts", "utf8"));
const requests = [], assembled = [], notesCalls = [];
let contactRoster=[];
const ast=ts.createSourceFile("engine.ts",source,ts.ScriptTarget.Latest,true);
const fn=n=>{const f=ast.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text===n);assert(f,n);return f.getText(ast);};
let response = "", memory = null, bilingualSettings = {};
const globals = {
  ...cfg,
  loadCharacters:()=>[{id:"c",name:"test"}], resolveUserIdentity:()=>null,
  loadCheckPhoneSettings:()=>({accumulate:true,...bilingualSettings}), DEFAULT_CHECKPHONE_BILINGUAL_PROMPT:"default", loadMemoryConfig:()=>({}),
  prepareShortTermContext:()=>({recentBlocks:[],wbActivationContext:"fixture",unifiedRecentItems:[]}),
  retrieveMemoriesForPrompt:async()=>memory, retrieveCoreMemoriesForPrompt:async()=>memory,
  formatCoreMemories:()=>"",formatLongTermMemories:()=>"",
  buildCalendarScheduleMarker:()=>"",getWeekStartIso:()=>"",
  buildCheckPhoneBilingualInstruction:()=>"",relevantPhoneHistory:()=>"",readPhoneSnapshotCache:()=>null,
  readerPrompt:"reader fixture",readerHeadlinePrompt:"headline fixture",
  sharedCommunicationsPrompt:()=>"known friends fixture",
  assemblePromptPayload:input=>{assembled.push(input);return input.appTags.slice(1).map(id=>({role:"system",content:id+" single app contract including own quantities and only output own block"}));},
  resolveCheckPhoneConfigs:()=>({apiConfig:{}}),loadPhoneSnapshot:async()=>null,formatSnapshotSummary:()=>"",
  sendLLMRequest:async(_api,_preset,msgs)=>{requests.push(msgs);return response;},
  parseCheckPhoneBatchAppOutput:(id,payload)=>({appId:id,payload:id==="chat"?{fixture:payload}:payload,summary:""}),
  captureYoutubeNativeCandidates:()=>[], canAdvanceCheckPhoneHistoricalState:()=>true, captureContactNoteRoster:()=>contactRoster, contactNotePrompt:r=>"VERIFIED NOTES "+r[0].slot,
  mergeVerifiedContactNotes:(_owner,previous,roster,ret)=>{notesCalls.push({previous,roster,ret});return ret.length?ret.map(r=>({key:r.slot,note:r.note})):previous?.verifiedContactNotes??[];},
  stripJsonWrapperNoise:s=>s, buildRealCheckPhoneChatPayload:()=>({contacts:[],conversations:[],groups:[],momentsFeed:[]}),
  formatRealChatSnapshotForPrompt:()=>"", parseChatBlockPayload:()=>({parsed:{}}),normalizeChatPayload:p=>p,mergeChatPayload:r=>r,
  validateCheckPhoneHistoricalPeriod:()=>{}, supportsCheckPhoneHistoricalRun:()=>true,
  checkPhoneHistoricalBounds:()=>({beforeTimestamp:"2020-01-02T23:59:59Z"}),buildCharacterTimeContext:(_zone,now)=>({now:now.toISOString()}), interpretCheckPhoneHistoricalMemory:()=>true,
  summarizeCheckPhoneHistoricalContinuity:()=>"",historicalPhoneSections:{notes:"notes",chat:"chat"},
};
const {generateCheckPhoneAppBatch:run,generateCheckPhoneChat:singleRun}=compile(
  cut("function uniqueAppIds(","function normalizeManifest(")+
  cut("async function buildCheckPhoneAppMessages(","function normalizeNotesPayload(")+
  cut("export async function generateCheckPhoneAppBatch(","export function projectCheckPhoneChat(")+
  fn("parseTakeoutTaggedFields")+fn("extractTopLevelTaggedBlocks")+fn("readReturnedContactNotes")+fn("stageCheckPhoneGeneration")+fn("generateCheckPhoneChat"),
  globals);
const block=id=>`<<<APP:${id}>>>fixture ${id}<<<END_APP>>>`;
(async()=>{
  for(const ids of [["chat","notes","email","phone","messages","browser"],["chat","shopping","assets","notes","takeout","email","messages","browser"]]){
    for(const complete of [true,false]){
      response=(complete?ids:["chat"]).map(block).join("\n");
      const before=requests.length;
      const out=await run("c",ids,{assets:"wallet native contract"});
      assert.equal(requests.length,before+1);
      const messages=requests.at(-1),wrapper=messages.at(-1).content;
      assert.match(wrapper,/每个 END_APP 只结束当前应用/);
      assert.match(wrapper,/正常遵守各应用的内容丰富度和条数要求/);
      assert.doesNotMatch(wrapper,/各区只写少量/);
      assert.deepEqual([...wrapper.matchAll(/<<<APP:([a-z]+)>>>/g)].map(x=>x[1]),ids);
      assert(messages.at(-2).content.startsWith("通信约束"));
      assert.equal(assembled.at(-1).phoneAppId,"chat");
      assert.equal(assembled.at(-1).phoneAppLabel,ids.map(id=>cfg.CHECKPHONE_APP_SPECS[id].label).join("、"));
      assert.equal(out.items.filter(x=>x.payload!==null).length,complete?ids.length:1);
      if(!complete) assert(out.items.slice(1).every(x=>x.error.includes("返回中缺少")));
    }
  }
  response=block("chat");await run("c",["chat"],{});
  const single=requests.at(-1);assert(single.at(-1).content.startsWith("通信约束"));
  assert(single.some(m=>m.content.includes("各区只写少量新内容")));
  const period={start:"2020-01-01",end:"2020-01-02"};
  for(const ids of [["chat","notes","browser"],["chat","shopping","assets","notes","messages","browser"]]){
    for(const complete of [true,false]){
      response=(complete?ids:ids.slice(0,1)).map(block).join("\n");
      const before=requests.length;
      const out=await run("c",ids,{assets:"wallet native contract"},period);
      assert.equal(requests.length,before+1);
      const messages=requests.at(-1), wrapper=messages.at(-1).content;
      assert.match(wrapper,/每个 END_APP 只结束当前应用/);
      assert.match(wrapper,/正常遵守各应用的内容丰富度和条数要求/);
      assert(messages.some(m=>m.content.includes("回忆就是在限定时段内进行一次普通查手机生成")));
      assert.doesNotMatch(wrapper,/各区只写少量/);
      assert.deepEqual([...wrapper.matchAll(/<<<APP:([a-z]+)>>>/g)].map(x=>x[1]),ids);
      assert(messages.at(-2).content.startsWith("以下历史通信限制仅适用于"));
      assert(messages.some(m=>m.content.includes("2020-01-01 至 2020-01-02")));
      assert.equal(out.items.filter(x=>x.payload!==null).length,complete?ids.length:1);
      if(!complete) assert(out.items.slice(1).every(x=>x.error.includes("返回中缺少")));
    }
  }
  response=block("chat")+"<<<APP:notes>>><<<END_APP>>>";
  const empty=await run("c",["chat","notes"],{},period);
  assert.match(empty.items[1].error,/分区为空/);
  response=block("chat");await run("c",["chat"],{},period);
  assert(requests.at(-1).at(-1).content.startsWith("历史通信仅在本机模拟"));
  assert(!requests.at(-1).some(m=>m.content.includes("每个 END_APP 只结束当前应用")));
  for(const [settings, expected] of [[{},false],[{bilingualTranslationEnabled:true},true],[{bilingualTranslationEnabled:true,bilingualTranslationPrompt:"default"},true],[{bilingualTranslationEnabled:true,bilingualTranslationPrompt:"custom"},false],[{bilingualTranslationEnabled:false,bilingualTranslationPrompt:"default"},false]]){
    bilingualSettings=settings;await run("c",["chat"],{},period);
    assert.equal(requests.at(-1).some(m=>m.content.includes("沿用当前查手机双语规则")),expected);
  }
  bilingualSettings={};
  contactRoster=[{slot:"R1",key:"test",name:"verified",personId:"user",relation:""}];
  const body="#补充联系人1\n[名称]NPC\n[备注]old\n#真实联系人备注1\n[联系人键]R1\n[备注]new\n";
  response=body;let n=requests.length;
  const direct=await singleRun("c",{verifiedContactNotes:[{key:"R1",note:"old"}]});
  assert.equal(requests.length,n+1);
  assert.deepEqual(JSON.parse(JSON.stringify(notesCalls.at(-1).ret)),[{slot:"R1",note:"new"}]);
  assert.equal(direct.payload.verifiedContactNotes[0].note,"new");
  assert(requests.at(-1).some(m=>m.content.includes("VERIFIED NOTES")));
  response="<<<APP:chat>>>"+body+"<<<END_APP>>>"+block("notes");
  n=requests.length;const prior=notesCalls.length;
  const batch=await run("c",["chat","notes"],{});
  assert.equal(requests.length,n+1);assert.equal(notesCalls.length,prior+1);
  assert.equal(batch.items[0].payload.verifiedContactNotes[0].note,"new");
  assert.equal(typeof batch.items[1].payload,"string");
  n=notesCalls.length;
  await run("c",["chat","notes"],{},{start:"2020-01-01",end:"2020-01-02"});
  assert.equal(notesCalls.length,n+1);assert(requests.at(-1).some(m=>m.content.includes("VERIFIED NOTES")));
  response="";const noteEmpty=await singleRun("c",{verifiedContactNotes:[{key:"R1",note:"old"}]});
  assert.equal(noteEmpty.payload.verifiedContactNotes[0].note,"old");
  console.log("PASS actual batch prompt 6/8 apps, complete/partial, normal and historical; verified contact metadata single and batch");
})().catch(e=>{console.error(e);process.exitCode=1});
