process.env.TZ="Asia/Shanghai";
const path=require("node:path"),assert=require("node:assert/strict");
const req=x=>require(path.join(process.cwd(),"node_modules",x));
req("fake-indexeddb/auto");
const {JSDOM}=req("jsdom"),esbuild=req("esbuild");
const dom=new JSDOM("<main></main>",{url:"https://sample.invalid/"});
for(const k of ["window","document","localStorage","CustomEvent","StorageEvent","Event"]) global[k]=k==="window"?dom.window:dom.window[k];
const fixture=String.raw`
export {createLettersEngine} from "./lib/time-letters";
export {connectLetters} from "./lib/time-letters-events";
export {saveStatusRegionConfig} from "./lib/chat-status-region";
export {hydrateSettingsDb} from "./lib/settings-db";
export {hydrateKvDb} from "./lib/kv-db";
export {saveBindingConfig,loadBindingConfig,saveApiConfigs,loadPresets,savePresets} from "./lib/settings-storage";
export {replaceCalendarWeekItems} from "./lib/calendar-storage";
export {saveCharacters} from "./lib/character-storage";
export {saveChatSessions,loadChatMessages,pushChatMessage} from "./lib/chat-storage";
export {MacroEngine} from "./lib/macro-engine";
export {requestBackgroundChatReply} from "./lib/follow-up-service";
`;
const build=esbuild.buildSync({stdin:{contents:fixture,resolveDir:process.cwd()},jsx:"automatic",bundle:true,platform:"node",write:false});
const m={exports:{}};new Function("module","require",build.outputFiles[0].text)(m,require);const a=m.exports;
let calls=[],output="";
global.fetch=async (url,init)=>{
 const body=JSON.parse(init.body);
 calls.push([String(url),body]);
 assert.match(String(url),/^https:\/\/provider\.invalid\//);
 if(body.stream){
 const chunks=output.match(/[\s\S]{1,11}/g).map(content=>"data: "+JSON.stringify({choices:[{delta:{content}}]})+"\n\n").join("");
 return new Response(chunks+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
 }
 return new Response(JSON.stringify({choices:[{message:{content:output,reasoning_content:"另有独立分析"},finish_reason:"stop"}]}),{headers:{"content-type":"application/json"}});
};
(async()=>{
  window.indexedDB=indexedDB; await a.hydrateKvDb(); await a.hydrateSettingsDb();
  const when=Date.parse("2020-12-23T22:47:00+08:00"), stamp=new Date(when).toISOString(), id="fixture-s";
  a.saveCharacters([{id:"fixture-c",name:"样本",persona:"自然交谈。",avatar:null,createdAt:stamp,updatedAt:stamp}]);
  a.saveApiConfigs([{id:"api",provider:"custom",apiKey:"dummy-no-network",baseUrl:"https://provider.invalid/v1",defaultModel:"test",enableNativeTools:false,enableImageRecognition:false,enableImageGeneration:false}]);
  const presets=a.loadPresets();
  const base=presets.find(p=>p.builtIn);
  const probePrompt={identifier:"fixture-clock-macros",name:"fixture-clock-macros",role:"system",content:"fixture clock={{time}}; weekday={{weekday}}; iso={{timestamp}}; formatted={{timestamp:YYYY-MM-DD HH:mm:ss}}",enabled:true,injection_position:0,injection_depth:0};
  const probe={...base,id:"fixture-preset",name:"fixture",builtIn:false,prompts:[...base.prompts,probePrompt],prompt_order:[...base.prompt_order,{identifier:probePrompt.identifier,enabled:true}]};
  a.savePresets([...presets,probe]);
  a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:"api",presetId:probe.id}},false);
  const session={id,contactId:"fixture-c",name:"样本",createdAt:stamp,updatedAt:stamp,isGroup:false,streamOnline:false};
  a.saveChatSessions([session]);
  
  const storage={}, key="character-time-state-v2";
  const engine=a.createLettersEngine({signal:new AbortController().signal,isRoomOffline:()=>false,toast:()=>{},getChatDirectory:()=>({sessions:[session],contacts:[]}),loadCharacters:()=>[{id:"fixture-c",name:"样本"}],loadChatMessages:a.loadChatMessages,delay:()=>{},every:()=>{},read:k=>storage[k],write:(k,v)=>{storage[k]=v},settings:()=>({}),setSetting:()=>{},recognize:async()=>{throw Error("unexpected recognition")}});
  a.connectLetters(engine);
  const morning=Date.parse("2020-12-24T06:17:00+08:00");
  const night="2020-12-23T22:47:00+08:00";
  const sid=id;
  a.replaceCalendarWeekItems("character","fixture-c","2020-12-21",[
    {id:"planned-schedule",title:"回归清晨日程",date:"2020-12-24",weekday:"周四",startTime:"06:00",endTime:"07:00",location:"样本",colorKey:"blue",source:"manual",createdAt:night,updatedAt:night},
    {id:"wake-schedule",title:"回归醒后日程",date:"2020-12-24",weekday:"周四",startTime:"07:00",endTime:"08:00",location:"样本",colorKey:"blue",source:"manual",createdAt:night,updatedAt:night},
    {id:"future-public",title:"晚些公开",date:"2020-12-24",weekday:"周四",startTime:"09:00",endTime:"10:00",location:"样本",colorKey:"blue",source:"manual",visibility:"public",contentDescription:"ROLE_FUTURE_SECRET",publicAt:"2020-12-24T09:00:00+08:00",createdAt:night,updatedAt:night}
  ]);
  a.replaceCalendarWeekItems("user","self","2020-12-21",[
    {id:"user-future",title:"用户公开日程样本",date:"2020-12-24",weekday:"周四",startTime:"09:00",endTime:"10:00",location:"样本",colorKey:"blue",source:"manual",visibility:"public",contentDescription:"USER_FUTURE_SECRET",publicAt:"2020-12-24T09:00:00+08:00",createdAt:night,updatedAt:night}
  ]);
  a.saveStatusRegionConfig(sid,{mode:"custom",contract:"填写[状态栏]字段[/状态栏]",renderHtml:"<p>{{字段}}</p>",previewRaw:""});
  a.pushChatMessage({sessionId:sid,role:"user",content:"晚安",createdAt:night});
  const old=a.pushChatMessage({sessionId:sid,role:"assistant",content:"昨晚的一句晚安。",createdAt:night,responseBatchId:"old-night"});
  const queue=(name)=>{storage[key]={events:[],sessions:{[sid]:{proactiveBaseAt:Date.parse(night),nextProactiveAt:morning}},pendingNativeReplies:{[sid]:{type:"proactive",requestId:name,requestedAt:Date.now(),scheduledAt:morning,timestampOverride:morning,proactiveAnchorAt:Date.parse(night),baselineMessageIds:a.loadChatMessages(sid).map(m=>m.id)}}}};
  // Correlation is mandatory and non-daily tasks keep their original prompt assembly.
  queue("probe");
  assert.deepEqual(engine.replyPromptPlan({sessionId:sid,requestId:"probe"}),{type:"proactive",scheduledAt:morning});
  assert.equal(engine.replyPromptPlan({sessionId:sid,requestId:"stale"}),null);
  assert.equal(engine.replyPromptPlan({sessionId:"other",requestId:"probe"}),null);
  storage[key].pendingNativeReplies[sid].type="commitment";
  assert.deepEqual(engine.replyPromptPlan({sessionId:sid,requestId:"probe"}),{type:"commitment",scheduledAt:morning});
  for(const [name,body] of [["morning","早上好。\n\n刚吃完早饭。"],["wrong-body","早点睡。\n\n我把手机收起来了，明早再找你。"]]){
    // Even a wrong-time model answer is not rewritten or auto-regenerated.
    output=(name==="wrong-body"?"(2020-12-23 22:50)\n":"")+"[状态栏]\n心情=平静\n[/状态栏]\n"+body;
    session.streamOnline=name==="wrong-body";
    a.saveChatSessions([session]);
    queue(name);
    assert.deepEqual(await a.requestBackgroundChatReply(sid,name),{ok:true});
    const rows=a.loadChatMessages(sid);
    assert.equal(rows.find(m=>m.id===old.id).createdAt,night);
    const delivered=rows.filter(m=>m.lettersRequestId===name);
    assert.deepEqual(delivered.map(m=>m.content),body.split("\n\n"));
    assert(delivered.every(m=>Date.parse(m.createdAt)===morning));
    const prompt=calls.at(-1)[1].messages.map(m=>typeof m.content==="string"?m.content:JSON.stringify(m.content)).join("\n");
    assert.match(prompt,/本轮唯一的现在是 2020年12月24日06:17/);
    assert.match(prompt,/上一轮计时基准：2020年12月23日22:47/);
    assert.match(prompt,/当前正在进行的日程：06:00-07:00 @样本 回归清晨日程/);
    assert.match(prompt,/fixture clock=2020年12月24日06:17; weekday=星期四; iso=2020-12-23T22:17:00.000Z; formatted=2020-12-24 06:17:00/);
    assert.match(prompt,/晚些公开/);
    assert.match(prompt,/用户公开日程样本/);
    assert.doesNotMatch(prompt,/ROLE_FUTURE_SECRET|USER_FUTURE_SECRET/);

    const assistantHistory=calls.at(-1)[1].messages.filter(m=>m.role==="assistant").map(m=>m.content).join("\n");
    assert.match(assistantHistory,/昨晚的一句晚安/);
    assert.doesNotMatch(assistantHistory,/\(2020-12-23 22:47/,"historical assistant timestamp is not an example of reply body");
    assert.match(prompt,/历史角色回复时间：2020-12-23 22:47/);
    console.log("PASS",name,"prompt and saved time 06:17; old timestamp unchanged; text stored as received");
  }
  // Force the accepted daily request to be promoted in the pre-provider assembly gap.
  // Re-render only the synchronous base; the old history and asynchronous inputs are retained.
  queue("promoted");
  const wakeAt=morning+3600000;
  const readPlan=engine.replyPromptPlan;
  let planReads=0;
  engine.replyPromptPlan=(payload)=>{
    if(payload.requestId==="promoted" && ++planReads===2){
      const pending=storage[key].pendingNativeReplies[sid];
      pending.type="personal_routine_wakeup";
      pending.scheduledAt=wakeAt;
      pending.timestampOverride=wakeAt;
      pending.instruction="本次醒后联系计划：2020年12月24日07:17";
    }
    return readPlan(payload);
  };
  session.streamOnline=false;
  a.saveChatSessions([session]);
  output="[状态栏]\n心情=平静\n[/状态栏]\n我醒了。";
  assert.deepEqual(await a.requestBackgroundChatReply(sid,"promoted"),{ok:true});
  const promotedPrompt=calls.at(-1)[1].messages.map(m=>typeof m.content==="string"?m.content:JSON.stringify(m.content)).join("\n");
  assert.match(promotedPrompt,/fixture clock=2020年12月24日07:17; weekday=星期四/);
  assert.match(promotedPrompt,/当前正在进行的日程：07:00-08:00 @样本 回归醒后日程/);
  assert.doesNotMatch(promotedPrompt,/当前正在进行的日程：06:00-07:00/);
  assert.match(promotedPrompt,/本次醒后联系计划：2020年12月24日07:17/);
  const promotedRows=a.loadChatMessages(sid).filter(m=>m.lettersRequestId==="promoted");
  assert.equal(promotedRows.length,1);
  assert.equal(promotedRows[0].content,"我醒了。");
  assert.equal(Date.parse(promotedRows[0].createdAt),wakeAt);
  assert.equal(calls.length,3,"one provider call per actual task");
  console.log("PASS: same-ID promotion uses updated macros, calendar and saved clock in one provider call");
  // Every correlated delivery uses the same immutable planned clock. The
  // scheduler chooses it; prompt assembly must not silently substitute now.
  for(const type of ["commitment","commitment_followup","commitment_recovery","context_followup","personal_routine_wakeup"]){
    const name="planned-"+type;queue(name);
    const pending=storage[key].pendingNativeReplies[sid];
    pending.type=type;pending.instruction="TASK_"+type+" 2020-12-24 06:17";
    output="[状态栏]\n心情=平静\n[/状态栏]\n我来了。";
    const callCount=calls.length;
    assert.deepEqual(await a.requestBackgroundChatReply(sid,name),{ok:true});
    assert.equal(calls.length,callCount+1);
    const prompt=calls.at(-1)[1].messages.map(m=>typeof m.content==="string"?m.content:JSON.stringify(m.content)).join("\n");
    assert.match(prompt,new RegExp("TASK_"+type));
    assert.match(prompt,/fixture clock=2020年12月24日06:17; weekday=星期四/);
    assert.match(prompt,/当前查看周起始日期：2020-12-21/);
    assert.match(prompt,/当前正在进行的日程：06:00-07:00 @样本 回归清晨日程/);
    assert.doesNotMatch(prompt,/ROLE_FUTURE_SECRET|USER_FUTURE_SECRET/);
    assert.equal(Date.parse(a.loadChatMessages(sid).find(m=>m.lettersRequestId===name).createdAt),morning);
  }
  // A same-ID tool continuation builds a fresh provider payload. The stored
  // promptInjected flag cannot suppress the actual instruction in that payload.
  queue("continued");
  storage[key].pendingNativeReplies[sid].type="commitment";
  storage[key].pendingNativeReplies[sid].instruction="TASK_MULTISTEP";
  const transform=messages=>engine.beforeRequest({sessionId:sid,requestId:"continued",lettersRequestId:"continued",purpose:"chat",messages});
  for(const messages of [[{role:"system",content:"BASE"}],[{role:"system",content:"BASE"}],[{role:"system",content:"TASK_MULTISTEP"},{role:"system",content:"BASE"}]]){
    const sent=transform(messages);
    assert.equal(sent.messages.filter(m=>m.role==="system"&&m.content==="TASK_MULTISTEP").length,1);
  }
  console.log("PASS all planned task types consistent macros, calendar, storage; fresh same-ID tool payload injects instruction exactly once");
  dom.window.close();
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
