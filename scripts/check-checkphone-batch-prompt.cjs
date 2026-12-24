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
const requests = [], assembled = [];
let response = "", memory = null;
const globals = {
  ...cfg,
  loadCharacters:()=>[{id:"c",name:"test"}], resolveUserIdentity:()=>null,
  loadCheckPhoneSettings:()=>({accumulate:true}), loadMemoryConfig:()=>({}),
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
  parseCheckPhoneBatchAppOutput:(id,payload)=>({appId:id,payload,summary:""}),
  validateCheckPhoneHistoricalPeriod:()=>{}, supportsCheckPhoneHistoricalRun:()=>true,
  checkPhoneHistoricalBounds:()=>({beforeTimestamp:1}), interpretCheckPhoneHistoricalMemory:()=>true,
  summarizeCheckPhoneHistoricalContinuity:()=>"",historicalPhoneSections:{notes:"notes",chat:"chat"},
};
const {generateCheckPhoneAppBatch:run}=compile(
  cut("function uniqueAppIds(","function normalizeManifest(")+
  cut("async function buildCheckPhoneAppMessages(","function normalizeNotesPayload(")+
  cut("export async function generateCheckPhoneAppBatch(","export function projectCheckPhoneChat("),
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
  response=[block("chat"),block("notes")].join("\n");
  await run("c",["chat","notes"],{},{start:"2020-01-01",end:"2020-01-02"});
  const historical=requests.at(-1);
  assert(historical.at(-1).content.startsWith("历史通信仅在本机模拟"));
  assert(historical.some(m=>m.content.includes("按历史内容的相关性取材")));
  assert(!historical.some(m=>m.content.includes("每个 END_APP 只结束当前应用")));
  console.log("PASS actual batch prompt 6/8 apps, complete/partial, final ordering, single and recall behavior preserved");
})().catch(e=>{console.error(e);process.exitCode=1});
