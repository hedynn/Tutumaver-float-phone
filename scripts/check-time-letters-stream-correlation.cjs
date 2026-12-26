const assert = require("node:assert/strict");
const fs = require("node:fs");
const React = require("react");
const {createRoot} = require("react-dom/client");
const {renderToStaticMarkup} = require("react-dom/server");
const {Clock,ChevronRight,Languages,Loader2,X} = require("lucide-react");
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
export {saveChatSessions,loadChatMessages,pushChatMessage,replaceResponseBatchWithParts,hydrateChatStorage} from "./lib/chat-storage";
export {chatDb} from "./lib/chat-db";
export {buildChatPromptMessages,sendLLMStreamRequest,sendLLMToolStreamRequest} from "./lib/chat-engine";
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
const richFirst = "知悉当前系统时间：2030年1月2日18:05，星期三。";
const richDraft = richFirst + "\n对方最后几条消息时间：\n- 17:58 对方到站。\n- 18:00 对方问到了吗。\n- 检查【聊天输出格式】：\n只用短句。\n先构思状态栏内容：\n```text\n仅草稿：[照片:样张][邀请见面]。\n```\n核对字符数：\n这行是草稿。\n";
const richBody = panel + "\n[引用:到家了吗？]" + text + "\n\n[表情包:微笑]";
const genuine = "供应商单独返回的思考。";
const request = [{role:"user",content:"到家了吗？"}];
const waitFor = async predicate => {
  const end = Date.now()+2000;
  while (!predicate()) {
    assert.ok(Date.now()<end,"expected stream activity arrived before EOF");
    await new Promise(resolve=>setImmediate(resolve));
  }
};

let mockFetchCalls = 0;
let delivered;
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
  await a.hydrateChatStorage();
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
    config,null,request,[],{characterName:"样本"},{...options(requestId),recoverLocalDraft:true},callbacks,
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
    provider.push({content:richFirst});
    await waitFor(()=>pending().streamChunkCount===1);
    assert.equal(a.loadChatMessages(id).some(item=>item.lettersRequestId==="background-current"),false);
    provider.push({reasoning_content:genuine});
    provider.push({content:richDraft.slice(richFirst.length) + "开始调用 `append_chunk`。\n" + richBody});provider.close();
    assert.deepEqual(await result,{ok:true});
    const written=a.loadChatMessages(id).filter(item=>item.lettersRequestId==="background-current");
    assert.deepEqual(written.map(item=>item.mediaType),["quote","sticker"]);
    const [quote, sticker]=written;
    assert.equal(quote.content,text);
    assert.equal(quote.mediaData.quotePreview,"到家了吗？");
    assert.equal(quote.statusPanel,"心情=平静");
    assert.equal(quote.reasoningText,genuine);
    assert.equal(quote.recoveredDraftText,richDraft);
    assert.equal(quote.rawResponseText,richBody);
    assert.equal(sticker.mediaData.label,"微笑");
    assert.equal(sticker.recoveredDraftText,undefined);
    const disk = await a.chatDb.messages.get(quote.id);
    assert.equal(disk.recoveredDraftText,richDraft);
    assert.equal(disk.reasoningText,genuine);
    delivered=written;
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


  // Dec 24 report: prose orchestration, escaped partial status, one real
  // handoff. Keep provisional content out of the correlated Letters stream.
  {
    const req = "numbered-background";
    queue(req,true);
    const provider=pausedProvider();
    const status = "[状态栏]\n心情=平静(´･_･`)\n天气=晴\n[/状态栏]";
    const body = "已经吃过早餐。\n\n今天也记得带伞。\n\n[表情包:微笑]";
    const fence = value => "```\n" + value + "\n```";
    const escaped = value => "`" + value.replaceAll("\n", "\\n") + "`";
    const draft = ["I see! Look closely at the history:", "Let's carefully verify all constraints for THIS turn", "1. Current time: **2030年01月02日 08:01**.", "2. Time since baseline message (06:17): **1小时43分钟**.", "Let's double check the `[状态栏]` contract:", fence("[状态栏]\n心情=\n天气=\n[/状态栏]"), "Let's check all rules:", "Let's measure chunk lengths precisely!", "[表情包:样例表情]", "Chunk 1:", escaped("[状态栏]\n心情=平静(´･_･`)"), "Count characters of Chunk 1:", "Let's add the remaining status fields:", escaped("天气=晴"), escaped("[/状态栏]"), "Chunk 2:", escaped(body), ""].join("\n");
    const handoff = "Let's call `append_chunk` for Chunk 1 and Chunk 2 right now.\n";
    let preview="";
    const result=plainRequest(req,{onDelta:delta=>{preview+=delta;}});
    await provider.opened;
    provider.push({content:draft});
    await waitFor(()=>pending().streamChunkCount===1);
    assert.equal(preview,"","correlated draft must not appear before EOF");
    provider.push({content:handoff+status+"\n\n"+body});
    provider.close();
    const complete=await result;
    assert.equal(complete.content,status+"\n\n"+body);
    assert.equal(complete.recoveredDraft,draft);
    assert.equal(preview,complete.content);
    assert.doesNotMatch(preview,/样例表情|Count characters/);

    const writeReq="numbered-background-write";
    queue(writeReq);
    const writeProvider=pausedProvider(), writeResult=a.requestBackgroundChatReply(id,writeReq);
    await writeProvider.opened;
    writeProvider.push({content:draft});
    await waitFor(()=>pending().streamChunkCount===1);
    assert.equal(a.loadChatMessages(id).some(item=>item.lettersRequestId===writeReq),false);
    writeProvider.push({content:handoff+status+"\n\n"+body});
    writeProvider.close();
    assert.deepEqual(await writeResult,{ok:true});
    const rows=a.loadChatMessages(id).filter(item=>item.lettersRequestId===writeReq);
    assert.equal(rows.length,3);
    assert.equal(rows[0].recoveredDraftText,draft);
    assert.equal(rows[0].statusPanel,"心情=平静(´･_･`)\n天气=晴");
    assert.deepEqual(rows.map(row=>row.mediaType==="sticker"?row.mediaData.label:row.content),["已经吃过早餐。","今天也记得带伞。","微笑"]);
    assert.equal((await a.chatDb.messages.get(rows[0].id)).recoveredDraftText,draft);
    const assembled=await a.buildChatPromptMessages(session,a.loadChatMessages(id),{appTags:["chat","text"]});
    assert.doesNotMatch(JSON.stringify(assembled),/Count characters|样例表情/);

  }

  // Neither ordinary chat nor any untagged stream may keep a pending Letters
  // request alive, even when it has enough visible output to bypass buffering.
  {
    queue("ordinary-neighbor",true);
    const before=activity();
    let preview="";
    const provider=pausedProvider(), result=plainRequest(undefined,{onDelta:delta=>{preview+=delta;}});
    await provider.opened;
    // A normal status-first custom reply still previews before EOF;
    // unframed custom text is now deliberately held for boundary validation.
    const ordinary = "[状态栏]心情=平静[/状态栏]\n"+text.repeat(30);
    provider.push({content:ordinary});
    await waitFor(()=>preview.startsWith("[状态栏]"));
    provider.close();
    assert.equal((await result).content,ordinary);
    assert.equal(preview,ordinary);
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
  assert.equal(mockFetchCalls,7);

  // Render the actual room's trigger and drawer JSX against the delivered rows.
  const source = fs.readFileSync("components/chat/chat-room.tsx","utf8");
  const triggerStart=source.indexOf("{(renderMsg.reasoningText && msg.role");
  const normalBubble=source.indexOf('data-spaced-turn=',triggerStart);
  assert.ok(triggerStart>=0 && normalBubble>triggerStart);
  const trigger=source.slice(triggerStart,source.lastIndexOf("<div",normalBubble));
  const drawerStart=source.indexOf("{reasoningSheet && (");
  const drawerEnd=source.indexOf("{/* Red Packet / Transfer Detail Modal */}",drawerStart);
  assert.ok(drawerStart>=0 && drawerEnd>drawerStart);
  const drawer=source.slice(drawerStart,drawerEnd);
  const element = (fragment,names) => {
    const wrapped="function element("+names.join(",")+"){return <>"+fragment+"</>;}\nreturn element";
    return new Function("React",esbuild.transformSync(wrapped,{loader:"tsx",jsx:"transform"}).code)(React);
  };
  const view=element(trigger,["Clock","ChevronRight","msg","renderMsg","uiRole","setReasoningSheet","reasoningPreviewLine","session"]);
  const drawerView=element(drawer,["Languages","Loader2","X","reasoningSheet","setReasoningSheet","handleTranslateReasoning",
    "reasoningTranslation","reasoningTranslating","reasoningTranslateError","reasoningViewMode","setReasoningViewMode","BilingualTextBlock","session"]);
  global.IS_REACT_ACT_ENVIRONMENT=true;
  const root=createRoot(document.querySelector("main"));
  let selected;
  await React.act(async()=>root.render(delivered.map(row=>React.createElement(React.Fragment,{key:row.id},
    view(Clock,ChevronRight,row,row,()=>row.role,entry=>{selected=entry;},value=>value,session)))));
  const thought=document.querySelectorAll(".chat-reasoning-trigger");
  assert.equal(thought.length,1);
  assert.equal(thought[0].textContent,genuine);
  await React.act(async()=>thought[0].click());
  assert.deepEqual(selected,{reasoningText:genuine,recoveredDraftText:richDraft});
  const drawerHtml=renderToStaticMarkup(drawerView(Languages,Loader2,X,selected,()=>{},()=>{},null,false,null,"both",()=>{},
    ({text})=>React.createElement("div",null,text),session));
  assert.match(drawerHtml,/从正文分离的草稿/);
  assert.ok(drawerHtml.includes(genuine) && drawerHtml.includes("[照片:样张][邀请见面]"));
  assert.doesNotMatch(drawerHtml,/<img|<script/);
  // A Chinese draft without a native provider field must use the same clickable bubble.
  const draftOnly={...delivered[0],reasoningText:undefined,recoveredDraftText:richDraft};
  await React.act(async()=>root.render(view(Clock,ChevronRight,draftOnly,draftOnly,()=>draftOnly.role,
    entry=>{selected=entry;},value=>value.split("\n")[0],session)));
  const draftTrigger=document.querySelector(".chat-reasoning-trigger");
  assert.equal(draftTrigger.textContent,richFirst);
  await React.act(async()=>draftTrigger.click());
  assert.deepEqual(selected,{reasoningText:undefined,recoveredDraftText:richDraft});
  const draftHtml=renderToStaticMarkup(drawerView(Languages,Loader2,X,selected,()=>{},()=>{},null,false,null,"both",()=>{},
    ({text})=>React.createElement("div",null,text),session));
  assert.ok(draftHtml.includes(richFirst) && draftHtml.includes("[照片:样张][邀请见面]"));
  assert.doesNotMatch(draftHtml,/<img|<script/);
  await React.act(async()=>root.unmount());

  const beforeEdit=await a.buildChatPromptMessages(session,a.loadChatMessages(id),{appTags:["chat","text"]});
  assert.doesNotMatch(JSON.stringify(beforeEdit.llmMessages),/草稿不得进入聊天|仅草稿/);
  const edited=await a.replaceResponseBatchWithParts(id,delivered[0].responseBatchId,"手动改好的正文。",[{content:"手动改好的正文。"}],{
    reasoningText:genuine,statusPanel:"心情=平静",statusRegionMode:"custom",
  });
  assert.equal(edited.length,1);
  assert.equal(edited[0].recoveredDraftText,richDraft);
  assert.equal(edited[0].content,"手动改好的正文。");
  assert.equal((await a.chatDb.messages.get(edited[0].id)).recoveredDraftText,richDraft);
  assert.equal(mockFetchCalls,7);
  console.log("PASS: background draft survives disk and edit, real room renders one thought trigger, rich messages preserved and next prompt excludes the draft");
  console.log("PASS: request-scoped Letters heartbeat before EOF, stale background/native EOF isolation, ordinary chat isolation, tool-only activity");
  dom.window.close();
  process.exit(0);
})().catch(error=>{console.error(error);process.exit(1);});
