// Real normal single- and multi-app request functions, mocked network and storage.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const source = fs.readFileSync("lib/checkphone-engine.ts","utf8");
const ast = ts.createSourceFile("lib/checkphone-engine.ts",source,ts.ScriptTarget.Latest,true);
function fn(name) {
  const node=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name);
  assert.ok(node,name);
  return node.getText(ast).replace(/^export /,"");
}
const keys = ["notes","browser","assets","chat","messages","phone","x","email","shopping","takeout","telegram"];
const specs = Object.fromEntries(keys.map((id,i)=>[id,{label:["备忘录","浏览器","资产","聊天","信息","电话","X","邮箱","购物","外卖","Telegram"][i]}]));
const requests=[];
const assembled=[];
const configs = [];
const context=[];
const preset={id:"user-custom-preset"};
const compilerOptions={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS};
const date={};new Function("exports",ts.transpileModule(fs.readFileSync("lib/checkphone-record-date.ts","utf8"),{compilerOptions}).outputText)(date);
const historicalLib={};new Function("exports","require",ts.transpileModule(fs.readFileSync("lib/checkphone-historical-run.ts","utf8"),{compilerOptions}).outputText)(historicalLib,id=>{assert.equal(id,"./checkphone-record-date");return date;});
const datedMemory = {content:"曾在秋天喜欢整理旧票根",createdAt:"2021-01-01T00:00:00Z",metadata:{occurredFrom:"2020-11-22",occurredTo:"2020-11-25"}};
const unrelated = {content:"后来完全无关的新事件",createdAt:"2021-01-21T00:00:00Z",metadata:{occurredFrom:"2021-01-13",occurredTo:"2021-01-15"}};
const crossing = {content:"跨过历史范围后的混合摘要",createdAt:"2021-01-09T00:00:00Z",metadata:{occurredFrom:"2020-11-30",occurredTo:"2021-01-01"}};
const legacy = {content:"当时已保存的无日期背景",createdAt:"2020-11-20T00:00:00Z"};
const freshCore = {content:"最近才保存的未知日期核心",createdAt:"2021-01-01T00:00:00Z"};
const rebuiltOldCore = {content:"后来总结的十一月纸艺主题",createdAt:"2021-01-12T00:00:00Z",
  metadata:{coreBuildMode:"incremental",occurredFrom:"2020-11-10T00:00:00.000Z",occurredTo:"2020-11-29T00:00:00.000Z",timeSpan:"2020-11-10T00:00:00.000Z ~ 2020-11-29T00:00:00.000Z"}};
const oldLegacyRange={createdAt:"2021-01-01T00:00:00Z",content:"后来总结但旧日期完整的范围",metadata:{timeSpan:"2020-11-11 ~ 2020-12-19"}};
const crossingLegacy={createdAt:"2020-12-20T00:00:00Z",content:"跨入未来的旧格式摘要",metadata:{timeSpan:"2020-11-28T00:00:00.000Z ~ 2020-12-28T00:00:00.000Z"}};
const badLegacy={createdAt:"2021-01-01T00:00:00Z",content:"错误日期的旧格式摘要",metadata:{timeSpan:"2020-11-31 ~ 2020-12-20"}};

const select=(entries,scope)=>scope ? entries.filter(scope.includeEntry) : entries;
const opts={
  ...historicalLib,
  buildCharacterTimeContext:()=>({characterTime:"2021-02-01 12:00"}),
  captureContactNoteRoster:()=>[],
  CHECKPHONE_APP_SPECS:specs, isCheckPhoneAppId:id=>keys.includes(id),
  resolveCheckPhoneConfigs:()=>({apiConfig:{id:"mock-provider"},preset,worldBooks:[],regexes:[]}),
  loadCharacters:()=>[{id:"role",name:"角色"}], resolveUserIdentity:()=>({name:"用户"}),
  loadCheckPhoneSettings:()=>({accumulate:false}), loadMemoryConfig:()=>({vectorRecallEnabled:true}),
  prepareShortTermContext:(id,app,dates)=>{
    const rows=[["近期准备收拾书桌","2021-02-01T12:00:00Z"],["当时练过纸张装订","2020-11-14T12:00:00Z"]];
    const kept=dates.afterTimestamp ? rows.filter(([,at])=>at>dates.afterTimestamp&&at<=dates.beforeTimestamp) : rows.slice(0,1);
    return {wbActivationContext:kept.map(r=>r[0]).join(),recentBlocks:kept.map(([content])=>({content})),unifiedRecentItems:[]};
  },
  retrieveMemoriesForPrompt:async(id,query,cfg,scope)=>{configs.push(cfg);context.push(query);return select([datedMemory,unrelated,crossing,legacy,oldLegacyRange,crossingLegacy,badLegacy],scope);},
  retrieveCoreMemoriesForPrompt:async(id,cfg,scope)=>select([{...legacy,content:"喜欢纸本记录"},freshCore,rebuiltOldCore],scope),
  formatLongTermMemories:x=>x.map(i=>i.content).join(","),formatCoreMemories:x=>x.map(i=>i.content).join(","),
  assemblePromptPayload:input=>{assembled.push(input);return [{role:"system",content:input.scheduleSummary},{role:"system",content:"原自定义预设："+input.preset.id},{role:"system",content:input.recentBlocks[0].content},{role:"system",content:input.longTermMemories},{role:"system",content:input.coreMemories}];},
  getCheckPhonePromptTags:id=>["checkphone",id],buildCalendarScheduleMarker:()=>"本周日程示例",getWeekStartIso:()=>"",buildCheckPhoneBilingualInstruction:()=>"",
  resolveBinding:()=>({worldBookIds:["browser-only"]}),loadBindingConfig:()=>({}),loadWorldBooks:()=>[{id:"browser-only"}],
  readerPrompt:"单项网页规则",readerHeadlinePrompt:"网页标题规则",
  youtubeNativePrompt:()=>"CURRENT-NATIVE-POOL",
  sharedCommunicationsPrompt:()=>"真实通信保护占位",
  loadPhoneSnapshot:async(_id,appId)=>({appId,payload:{title:"现在的快照内容不能倒灌",...(appId==="notes"?{notes:[
    {id:"history-simulation:2020-10-30:a",title:"此前完成票根收纳",body:"开始按演出场地分类"},
    {id:"history-simulation:2020-11-20:b",title:"本次期间已记旧票根",body:"买了纸质收纳袋"},
    {id:"history-simulation:2020-12-24:c",title:"未来回忆禁止倒灌"},
    {id:"native:private",title:"真实记录禁止倒灌"},
  ]}:appId==="browser"?{bookmarks:[
    {id:"history-period:2020-10-20:2020-10-30:b",title:"旧书签历史主题"},
    {id:"history-period:2020-12-15:2020-12-31:c",title:"跨期书签禁止倒灌"},
  ]}:{})},updatedAt:"2021-02-02T00:00:00Z"}),formatSnapshotSummary:payload=>payload.title,
  sendLLMRequest:async(api,p,m,r,ctx,meta)=>{requests.push({api,p,m,meta});return "<<<APP:browser>>>网页<<<END_APP>>>\n<<<APP:notes>>>备忘录<<<END_APP>>>\n<<<APP:assets>>>原资产区<<<END_APP>>>\n<<<APP:chat>>>原聊天区<<<END_APP>>>";}
};
const code=ts.transpileModule(["uniqueAppIds","buildCheckPhoneAppMessages","generateCheckPhoneNotes","generateCheckPhoneBrowser","generateCheckPhoneAppBatch"].map(fn).join("\n"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
const entry=new Function(...Object.keys(opts),code+";return { generateCheckPhoneNotes,generateCheckPhoneBrowser,generateCheckPhoneAppBatch,buildCheckPhoneAppMessages };")(...Object.values(opts));
const text=(i)=>requests[i].m.map(x=>x.content).join("\n");
const marker=/【仅本次模拟历史】/g;
const sim={start:"2020-11-01",end:"2020-12-22"};
(async()=>{
  await entry.generateCheckPhoneNotes("role");
  await entry.generateCheckPhoneBrowser("role");
  await entry.generateCheckPhoneAppBatch("role",["notes","browser"],{},sim);
  await entry.generateCheckPhoneAppBatch("role",["notes","browser","assets","chat"],{assets:"只用原资产格式"});
  await entry.generateCheckPhoneAppBatch("role",["chat","messages","phone","x","email","shopping","takeout","telegram","assets"]);
  await entry.generateCheckPhoneAppBatch("role",["chat","messages","phone"],{},sim);
  assert.equal(requests.length,6,"no new generation request");
  for(const i of [0,1,2,3,4]){
    assert.equal(text(i).match(marker)?.length ?? 0,i===2?1:0);
    for (const phrase of [(i===2?"当时练过纸张装订":"近期准备收拾书桌"),"曾在秋天喜欢整理旧票根","喜欢纸本记录","原自定义预设：user-custom-preset"]) assert.ok(text(i).includes(phrase),phrase);
    assert.equal(requests[i].p,preset);
  }
  for(const phrase of ["2020-11-01","2020-12-22","从当时的视角","不写成今天回忆旧事","浏览器使用普通原格式","网页正文直接写真实感页面内容","不更改现有真实聊天","沿用每个所选APP原有的完整分区、字段、格式、内容丰富度和条数要求","本次日期范围内","单项网页规则","网页标题规则"]) assert.ok(text(2).includes(phrase),phrase);
  assert.doesNotMatch(text(2),/近期准备收拾书桌|本周日程示例|现在的快照内容不能倒灌|后来完全无关的新事件|跨过历史范围后的混合摘要|最近才保存的未知日期核心|跨入未来的旧格式摘要|错误日期的旧格式摘要/);
  assert.match(text(2),/【已有历史回忆，仅作连续性参考】/);
  assert.match(text(2),/此前 2020-10-30.*此前完成票根收纳/);
  assert.match(text(2),/本次时段已有 2020-11-20.*本次期间已记旧票根/);
  assert.match(text(2),/旧书签历史主题/);
  assert.doesNotMatch(text(2),/未来回忆禁止倒灌|真实记录禁止倒灌|跨期书签禁止倒灌/);
  assert.doesNotMatch(text(3),/【已有历史回忆，仅作连续性参考】/);
  assert.match(text(2),/后来总结的十一月纸艺主题/);
  assert.match(text(2),/后来总结但旧日期完整的范围/);
  assert.match(text(2),/仅作背景；不能据此确定事件日期/);
  assert.match(text(0),/本周日程示例/);
  assert.match(text(3),/只用原资产格式/);
  assert.match(text(3),/现在的快照内容不能倒灌/);
  assert.match(context[2],/当时练过纸张装订/);

  assert.match(text(3),/真实通信保护占位/);
  assert.match(text(4),/真实通信保护占位/);
  assert.match(text(5),/历史通信仅在本机模拟/);
  assert.doesNotMatch(text(5),/真实通信保护占位|本周日程示例|现在的快照内容不能倒灌|近期准备收拾书桌/);
  assert.equal(assembled[1].worldBooks[0].id,"browser-only");
  assert.equal(configs[0].vectorRecallEnabled,true);
  assert.equal(configs[2].vectorRecallEnabled,false);
  assert.equal(configs[3].vectorRecallEnabled,false);
  assert.equal(context[0],"近期准备收拾书桌");
  console.log("PASS actual normal/single and one-time historical batch outgoing payloads: scoped by date and explicit flag, original presets and guards, no extra calls");
})().catch(e=>{console.error(e);process.exitCode=1});
