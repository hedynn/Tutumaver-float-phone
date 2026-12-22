const assert = require("node:assert/strict");
const {JSDOM} = require("jsdom");
const esbuild = require("esbuild");
require("fake-indexeddb/auto");

const dom = new JSDOM("<main></main>", {url:"https://sample.invalid/"});
for (const k of ["window","document","localStorage","CustomEvent","StorageEvent","Event"]) {
  global[k] = k === "window" ? dom.window : dom.window[k];
}
window.indexedDB = global.indexedDB;
window.IDBKeyRange = global.IDBKeyRange;
const fixture = String.raw`
export {createLettersEngine} from "./lib/time-letters";
export {connectLetters} from "./lib/time-letters-events";
export {saveStatusRegionConfig} from "./lib/chat-status-region";
export {hydrateKvDb} from "./lib/kv-db";
export {saveBindingConfig,loadBindingConfig,saveApiConfigs} from "./lib/settings-storage";
export {saveCharacters} from "./lib/character-storage";
export {saveChatSessions,loadChatMessages,pushChatMessage} from "./lib/chat-storage";
export {sendLLMStreamRequest,sendLLMToolStreamRequest} from "./lib/chat-engine";
export {requestBackgroundChatReply} from "./lib/follow-up-service";
`;
const out = esbuild.buildSync({
  stdin:{contents:fixture,resolveDir:process.cwd()},jsx:"automatic",bundle:true,platform:"node",write:false,
});
const m = {exports:{}};
new Function("module","require",out.outputFiles[0].text)(m,require);
const a = m.exports;
const config = {
  id:"api",provider:"custom",apiKey:"not-a-real-key",baseUrl:"https://provider.invalid/v1",defaultModel:"synthetic",
  enableNativeTools:false,enableImageRecognition:false,enableImageGeneration:false,
};
const key = "character-time-state-v2", id = "session", characterId = "character", store = {};
const text = "我到家了。", panel = "[状态栏]\n心情=平静\n[/状态栏]";
const first = "考虑当前上下文和角色状态：";
const rest = "\n检查规则：\n不使用卡片。\n\n组织聊天消息正文：\n草稿。\n\n最终回复：\n" + panel + "\n" + text;
const request = [{role:"user",content:"到家了吗？"}];
const waitFor = async predicate => {
  const end = Date.now()+2000;
  while (!predicate()) {
    assert.ok(Date.now()<end,"expected stream activity arrived before EOF");
    await new Promise(resolve=>setImmediate(resolve));
  }
};

let mockFetchCalls = 0;
function pausedProvider() {
  let markOpened, controller;
  const opened = new Promise(resolve => {markOpened=resolve;});
  const encoder = new TextEncoder();
  global.fetch = async (url, init) => {
    assert.match(String(url),/^https:\/\/provider\.invalid\//);
    assert.equal(JSON.parse(init.body).stream,true);
    mockFetchCalls++;
    return new Response(new ReadableStream({
      start(stream) {controller=stream;markOpened();},
    }),{headers:{"content-type":"text/event-stream"}});
  };
  return {
    opened,
    push(delta) {
      controller.enqueue(encoder.encode("data: "+JSON.stringify({choices:[{delta}]})+"\n\n"));
    },
    close() {
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  };
}

(async()=>{
  const stamp = new Date(Date.now()-60_000).toISOString();
  await a.hydrateKvDb();
  a.saveCharacters([{id:characterId,name:"样本",persona:"自然聊天。",avatar:null,createdAt:stamp,updatedAt:stamp}]);
  a.saveApiConfigs([config]);
  a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:config.id}},false);
  const session = {id,contactId:characterId,name:"样本",createdAt:stamp,updatedAt:stamp,isGroup:false,streamOnline:true};
  a.saveChatSessions([session]);
  a.saveStatusRegionConfig(id,{mode:"custom",contract:"填写[状态栏]字段[/状态栏]",renderHtml:"<p>{{字段}}</p>",previewRaw:""});
  a.pushChatMessage({sessionId:id,role:"user",content:"到家了吗？",createdAt:stamp});
  const engine=a.createLettersEngine({
    signal:new AbortController().signal,isRoomOffline:()=>false,toast:()=>{},
    getChatDirectory:()=>({sessions:[session],contacts:[]}),loadCharacters:()=>[{id:characterId,name:"样本"}],
    loadChatMessages:a.loadChatMessages,delay:()=>{},every:()=>{},
    read:k=>store[k],write:(k,v)=>{store[k]=v;},settings:()=>({}),setSetting:()=>{},
    recognize:async()=>{throw Error("unexpected recognition");},
  });
  a.connectLetters(engine);
  const pending = () => store[key].pendingNativeReplies[id];
  const queue = (requestId, verify = false) => {
    store[key] = {
      events:[],pendingNativeReplies:{[id]:{
        type:"proactive",requestId,requestedAt:Date.now(),scheduledAt:Date.now()-1000,
        baselineMessageIds:a.loadChatMessages(id).map(item=>item.id),streamChunkCount:0,
      }},
    };
    if (verify) engine.beforeRequest({sessionId:id,purpose:"chat",lettersRequestId:requestId,messages:[]});
  };
  const options = lettersRequestId => ({appId:"chat",debugSessionId:id,lettersRequestId});
  const activity = () => [pending().requestId,pending().streamChunkCount,pending().lastStreamAt];
  const plainRequest = (requestId,callbacks={}) => a.sendLLMStreamRequest(
    config,null,request,[],{characterName:"样本"},options(requestId),callbacks,
  );
  const toolRequest = (requestId,callbacks={}) => a.sendLLMToolStreamRequest(
    config,null,request,[],[],{characterName:"样本"},options(requestId),callbacks,
  );

  // The normal background entry must register buffered activity before it
  // has a preview or saved bubble, and must still persist the proper reply.
  {
    queue("background-current");
    const provider=pausedProvider(), result=a.requestBackgroundChatReply(id,"background-current");
    await provider.opened;
    provider.push({content:first});
    await waitFor(()=>pending().streamChunkCount===1);
    assert.equal(a.loadChatMessages(id).some(item=>item.lettersRequestId==="background-current"),false);
    provider.push({content:rest});provider.close();
    assert.deepEqual(await result,{ok:true});
    const written=a.loadChatMessages(id).filter(item=>item.lettersRequestId==="background-current");
    assert.deepEqual(written.map(item=>item.content),[text]);
  }

  // Pausing the real transport and starting the replacement through the
  // host's request-verification hook proves the late EOF cannot credit B.
  for (const transport of ["background","native"]) {
    const old=transport+"-old", replacement=transport+"-replacement";
    queue(old);
    const provider=pausedProvider();
    let preview="";
    const result=transport==="background"
      ? a.requestBackgroundChatReply(id,old)
      : toolRequest(old,{onDelta:text=>{preview+=text;}});
    await provider.opened;
    provider.push({content:first});
    await waitFor(()=>pending().streamChunkCount===1);
    assert.equal(preview,"");
    queue(replacement,true);
    const before=activity();
    provider.push({content:rest});provider.close();
    if (transport==="background") {
      assert.deepEqual(await result,{ok:false,skipped:"letters_reply_rejected"});
      assert.equal(a.loadChatMessages(id).some(item=>item.lettersRequestId===old),false);
    } else {
      assert.equal((await result).content,panel+"\n"+text);
    }
    assert.deepEqual(activity(),before,transport+" stale EOF must not change replacement activity");
  }

  // Neither ordinary chat nor any untagged stream may keep a pending Letters
  // request alive, even when it has enough visible output to bypass buffering.
  {
    queue("ordinary-neighbor",true);
    const before=activity();
    const provider=pausedProvider(), result=plainRequest(undefined);
    await provider.opened;
    provider.push({content:text.repeat(30)});provider.close();
    assert.equal((await result).content,text.repeat(30));
    assert.deepEqual(activity(),before);
  }

  // Native tool arguments without any provider text are real activity too,
  // but do not go through preview or require executing the tool.
  {
    queue("native-tools-only");
    const provider=pausedProvider();
    let previews=0, starts=0;
    const result=toolRequest("native-tools-only",{
      onDelta:()=>{previews++;},onToolCallStart:()=>{starts++;},
    });
    await provider.opened;
    provider.push({tool_calls:[{index:0,id:"synthetic-call",function:{name:"mock_tool",arguments:"{}"}}]});
    await waitFor(()=>pending().streamChunkCount===1 && starts===1);
    assert.equal(previews,0);
    provider.close();
    const response=await result;
    assert.equal(response.content,"");
    assert.equal(response.toolCalls[0]?.name,"mock_tool");
  }
  assert.equal(mockFetchCalls,5);
  console.log("PASS: request-scoped Letters heartbeat before EOF, stale background/native EOF isolation, ordinary chat isolation, tool-only activity");
  dom.window.close();
  process.exit(0);
})().catch(error=>{console.error(error);process.exit(1);});
