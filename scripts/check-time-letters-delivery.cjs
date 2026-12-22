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
export {hydrateKvDb} from "./lib/kv-db";
export {saveBindingConfig,loadBindingConfig,saveApiConfigs} from "./lib/settings-storage";
export {saveCharacters} from "./lib/character-storage";
export {saveChatSessions,loadChatMessages,pushChatMessage} from "./lib/chat-storage";
export {generateChatCompletion,sendLLMToolRequest,sendLLMToolStreamRequest} from "./lib/chat-engine";
export {requestBackgroundChatReply} from "./lib/follow-up-service";
`;
const build=esbuild.buildSync({stdin:{contents:fixture,resolveDir:process.cwd()},jsx:"automatic",bundle:true,platform:"node",write:false});
const m={exports:{}};new Function("module","require",build.outputFiles[0].text)(m,require);const a=m.exports;
const bad="仔细核对一下当前状态和指令要求！\n看系统提示：\n本次追问计划时间：18:00\n\n检查各字段字数：\n\n开始调用 append_chunk。\n\n下课了吗？";
const good="[状态栏]心情=放心[/状态栏]\n\n来啦。\n\n第一段。\n\n第二段。\n\n第三段。\n\n第四段。";
let calls=[],output=bad,onFetch=()=>{};
global.fetch=async (url,init)=>{
 const body=JSON.parse(init.body);
 calls.push([String(url),body]);
 onFetch();
 if(output===null) return new Response(JSON.stringify({error:{message:"service unavailable"}}),{status:500});
 if(body.stream){
 const chunks=output.match(/[\s\S]{1,11}/g).map(content=>"data: "+JSON.stringify({choices:[{delta:{content}}]})+"\n\n").join("");
 return new Response(chunks+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
 }
 return new Response(JSON.stringify({choices:[{message:{content:output,reasoning_content:"另有独立分析"},finish_reason:"stop"}]}),{headers:{"content-type":"application/json"}});
};
(async()=>{
  window.indexedDB=indexedDB; await a.hydrateKvDb();
  const when=Date.now()-600000, stamp=new Date(when).toISOString(), id="fixture-s";
  a.saveCharacters([{id:"fixture-c",name:"样本",persona:"自然交谈。",avatar:null,createdAt:stamp,updatedAt:stamp}]);
  a.saveApiConfigs([{id:"api",provider:"custom",apiKey:"dummy-no-network",baseUrl:"https://provider.invalid/v1",defaultModel:"test",enableNativeTools:false,enableImageRecognition:false,enableImageGeneration:false}]);
  a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:"api"}},false);
  const session={id,contactId:"fixture-c",name:"样本",createdAt:stamp,updatedAt:stamp,isGroup:false,streamOnline:false};
  a.saveChatSessions([session]);
  a.saveStatusRegionConfig(id,{mode:"custom",contract:"填写[状态栏]字段[/状态栏]",renderHtml:"<p>{{字段}}</p>",previewRaw:""});a.pushChatMessage({sessionId:id,role:"user",content:"下午见",createdAt:stamp});
  const storage={}, key="character-time-state-v2";
  const engine=a.createLettersEngine({signal:new AbortController().signal,isRoomOffline:()=>false,toast:()=>{},getChatDirectory:()=>({sessions:[session],contacts:[]}),loadCharacters:()=>[{id:"fixture-c",name:"样本"}],loadChatMessages:a.loadChatMessages,delay:()=>{},every:()=>{},read:k=>storage[k],write:(k,v)=>{storage[k]=v},settings:()=>({}),setSetting:()=>{},recognize:async()=>{throw Error("unexpected recognition")}});
  a.connectLetters(engine);
  const set=(name)=>{
    storage[key]={events:[{sessionId:id,type:"commitment",status:"sending",id:"due"}],pendingNativeReplies:{[id]:{requestId:name,type:"commitment",eventId:"due",scheduledAt:when+1000,requestedAt:Date.now(),instruction:"按平时聊天习惯自然分条"}}};
  };
  set("one");
  const delivered=await a.requestBackgroundChatReply(id,"one");
  assert.equal(delivered.ok,true);
  assert.equal(calls.length,1);
  assert.ok(a.loadChatMessages(id).some(message=>message.role==="assistant" && message.content.includes("看系统提示")));
  assert.equal(storage[key].events[0].replyOutputBlockedAt,undefined);
  session.streamOnline=true; a.saveChatSessions([session]); set("stream");
  const deltas=[],parts=[];
  await a.generateChatCompletion(session,a.loadChatMessages(id),{lettersRequestId:"stream",appTags:["chat","text"]},{onStreamDelta:t=>deltas.push(t),onTextPart:t=>parts.push(t)});
  assert.equal(calls.length,2);assert.equal(calls[1][1].stream,true);assert.equal(deltas.length,0);assert.equal(parts[0],bad);
  deltas.length=parts.length=0;
  output=good;set("clean");
  await a.generateChatCompletion(session,a.loadChatMessages(id),{lettersRequestId:"clean",appTags:["chat","text"]},{onStreamDelta:t=>deltas.push(t),onTextPart:t=>parts.push(t)});
  assert.equal(calls.length,3);assert.equal(deltas.length,0);assert.equal(parts[0],good);
  session.streamOnline=false; a.saveChatSessions([session]); output=null;
  set("failure");
  const started=Date.now();
  const failed=await a.requestBackgroundChatReply(id,"failure");
  assert.deepEqual(failed,{ok:false});
  assert.equal(calls.length,4);
  assert.equal(a.loadChatMessages(id).at(-1).role,"system");
  assert(!storage[key].pendingNativeReplies[id]);
  const event=storage[key].events[0];
  assert.equal(event.status,"pending");
  assert(event.retryAfter>=started+60000);
  assert.ok(calls.every(([url])=>url.includes("provider.invalid")),JSON.stringify(calls.map(c=>c[0])));
  const setupProactive=(requestId)=>{
    const requestedAt=Date.now(), anchorAt=requestedAt-7200000, scheduledAt=requestedAt-3600000;
    storage[key]={sessions:{[id]:{proactiveBaseAt:anchorAt, nextProactiveAt:scheduledAt}},events:[],
      pendingNativeReplies:{[id]:{type:"proactive",requestId,proactiveAnchorAt:anchorAt,requestedAt,scheduledAt,
        baselineMessageIds:a.loadChatMessages(id).map(message=>message.id)}}};
    return scheduledAt;
  };
  const ordinaryReply=(text,sessionId=id)=>a.pushChatMessage({sessionId,role:"assistant",content:text});
  const noSystemWarning=()=>assert.equal(a.loadChatMessages(id).filter(message=>message.role==="system").length,1);
  output="这是一条过期的主动联系。";
  setupProactive("queued-stale"); ordinaryReply("先生成的普通回复");
  assert.deepEqual(await a.requestBackgroundChatReply(id,"queued-stale"),{ok:false,skipped:"letters_reply_rejected"});
  assert.equal(calls.length,4,"new ordinary reply while queued must stop before provider fetch");
  assert.equal(storage[key].pendingNativeReplies[id],undefined);
  assert.ok(storage[key].sessions[id].nextProactiveAt>Date.now(),"new reply runs the regular clock reset");
  assert.equal(storage[key].sessions[id].proactiveRetryAfter,0,"supersession is not failure");
  noSystemWarning();

  setupProactive("generating-stale");
  onFetch=()=>ordinaryReply("生成期间成功的新回复");
  assert.deepEqual(await a.requestBackgroundChatReply(id,"generating-stale"),{ok:false,skipped:"letters_reply_rejected"});
  assert.equal(calls.length,5,"in-flight call happened once and did not retry");
  assert.equal(storage[key].pendingNativeReplies[id],undefined);
  assert.ok(!a.loadChatMessages(id).some(message=>message.content===output),"old in-flight text cannot be saved");
  noSystemWarning();

  setupProactive("stale-after-output");
  onFetch=()=>{};
  await assert.rejects(a.generateChatCompletion(session,a.loadChatMessages(id),{lettersRequestId:"stale-after-output",appTags:["chat","text"]},{onTextPart:text=>{
    ordinaryReply("输出验证通过后、写入前才出现的新回复");
    a.pushChatMessage({sessionId:id,role:"assistant",content:text,lettersRequestId:"stale-after-output"});
  }}),{name:"TimeLettersReplyRejectedError"});
  assert.equal(calls.length,6);
  assert.ok(!a.loadChatMessages(id).some(message=>message.content===output));
  noSystemWarning();

  const due=setupProactive("catchup");
  ordinaryReply("别的角色的新回复","other-session");
  a.pushChatMessage({sessionId:id,role:"user",content:"用户新消息本身不是正常角色回复"});
  a.pushChatMessage({sessionId:id,role:"assistant",content:"",nativeToolCalls:[{id:"tool",name:"fixture",arguments:"{}"}]});
  a.pushChatMessage({sessionId:id,role:"assistant",content:"中间工具提示不是正常回复",mediaType:"tool_notice"});
  output="无人聊天时仍然补发。";
  assert.deepEqual(await a.requestBackgroundChatReply(id,"catchup"),{ok:true});
  assert.equal(calls.length,7);
  const caughtUp=a.loadChatMessages(id).find(message=>message.content===output);
  assert.ok(caughtUp);
  assert.equal(caughtUp.lettersRequestId,"catchup");
  assert.ok(Date.parse(caughtUp.createdAt)>=due,"old display plan still uses existing user timeline floor");

  setupProactive("failed-ordinary");
  output="普通回复失败后仍然补发。";
  a.pushChatMessage({sessionId:id,role:"system",content:"模拟普通回复失败"});
  assert.deepEqual(await a.requestBackgroundChatReply(id,"failed-ordinary"),{ok:true});
  assert.equal(calls.length,8);
  assert.ok(a.loadChatMessages(id).some(message=>message.content===output));

  for(const task of ["commitment","commitment_followup"]){
    set(task);
    storage[key].pendingNativeReplies[id].type=task;
    ordinaryReply("正常回复不抢履约任务");
    output="保留-"+task;
    assert.deepEqual(await a.requestBackgroundChatReply(id,task),{ok:true});
    assert.ok(a.loadChatMessages(id).some(message=>message.content===output));
  }
  assert.equal(calls.length,10);
  // Mock provider transcript: the shared reply boundary runs before any
  // draft card/action can be interpreted, including on the Letters background path.
  const panel="[状态栏]\n自定义栏=平静\n[/状态栏]";
  const mixed="考虑当前上下文和角色状态：\n检查规则：\n不生成卡片。\n\n组织聊天消息正文：\n"+
    "[照片:这是示例]\n[邀请见面]说明=这也是示例[/邀请见面]\n[资料更新]\n\n"+
    panel+"\n旧草稿。\n\n让我们连续发出两个 \x60append_chunk\x60 调用。\n"+
    panel+"\n新正文。\n\n还有一条。";
  for(const streaming of [false,true]){
    session.streamOnline=streaming;
    a.saveChatSessions([session]);
    const name=streaming?"transcript-stream":"transcript-json";
    setupProactive(name);
    output=mixed;
    assert.deepEqual(await a.requestBackgroundChatReply(id,name),{ok:true});
    const persisted=a.loadChatMessages(id).filter(message=>message.lettersRequestId===name);
    assert.deepEqual(persisted.map(message=>message.content),["新正文。","还有一条。"]);
    assert.equal(persisted[0].statusPanel,"自定义栏=平静");
    assert.ok(persisted.every(message=>!message.mediaType));
    assert.equal(Boolean(calls.at(-1)[1].stream),streaming);
    if(streaming) assert.ok(storage[key].pendingNativeReplies[id]?.streamChunkCount>0,"buffered tokens must count as provider activity before delivery");
  }
  assert.equal(calls.length,12);
  // Native-tool transport receives the same content shape as the reported reply,
  // with no actual tool calls. Test raw logging, output, and preview separately.
  const config={id:"provider",provider:"custom",apiKey:"dummy-no-network",baseUrl:"https://provider.invalid/v1",defaultModel:"test"};
  const request=[{role:"user",content:"现在有空吗？"}];
  for(const streaming of [false,true]){
    let preview="";
    const args=[config,null,request,[],[],{characterName:"样本"},{appId:"chat",debugSessionId:id}];
    const result=streaming
      ? await a.sendLLMToolStreamRequest(...args,{onDelta:text=>{preview+=text}})
      : await a.sendLLMToolRequest(...args);
    assert.equal(result.content,panel+"\n新正文。\n\n还有一条。");
    assert.equal(JSON.parse(result.rawResponse).content,mixed);
    assert.deepEqual(result.toolCalls,[]);
    if(streaming) assert.equal(preview,result.content);
  }
  assert.equal(calls.length,14);

  // A successful provider request with no trustworthy final text is neither
  // a delivery nor a network error. It does not write draft cards or reroll.
  const beforeBlocked=a.loadChatMessages(id).filter(message=>message.role==="assistant").length;
  const dueBlocked=setupProactive("unresolved-draft");
  output='Thinking process:\nExample tags: [照片:示例], [邀请见面], [资料更新]. No final answer.';
  assert.deepEqual(await a.requestBackgroundChatReply(id,"unresolved-draft"),{ok:false,skipped:"unresolved_draft"});
  assert.equal(calls.length,15);
  assert.equal(storage[key].pendingNativeReplies[id],undefined);
  assert.ok(storage[key].sessions[id].nextProactiveAt>dueBlocked);
  assert.equal(storage[key].sessions[id].proactiveRetryAfter,0);
  assert.equal(a.loadChatMessages(id).filter(message=>message.role==="assistant").length,beforeBlocked);
  console.log("PASS: stale proactive work makes zero API calls before generation and leaves no stale bubbles after generation or just before storage; catchup, other-role isolation, failed normal replies, fulfillment, follow-up and editable mixed content remain intact");
  dom.window.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)})
