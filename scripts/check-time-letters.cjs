require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const src = esbuild.buildSync({
  stdin: { contents: `
    export {createLettersEngine} from "./lib/time-letters";
    export * from "./lib/time-letters-storage";
    export * from "./lib/time-letters-service";
    export * from "./lib/time-letters-events";
    export {parseMomentsResponse} from "./lib/moments-engine";
    export {parseAIResponse} from "./lib/rich-message-parser";
    export {parseProviderResponse,parseProviderStreamDelta} from "./lib/llm-provider-adapter";
    export {hydrateKvDb} from "./lib/kv-db";
    export {saveApiConfigs,saveBindingConfig,loadBindingConfig,resolveAuxiliaryApiConfig} from "./lib/settings-storage";
    export * from "./lib/chat-plugin-storage";
  `, resolveDir: process.cwd() },
  jsx:"automatic", bundle:true, platform:"node", write:false,
}).outputFiles[0].text;
const mod = {exports:{}};
new Function("module", "require", src)(mod, require);
const api = mod.exports;
const {createLettersEngine,parseMomentsResponse,parseAIResponse,LETTERS_ID}=api;
const parsed = parseMomentsResponse("公开文字[消息][好感度:70][内心]很担心[/内心]到了吗[/消息][私信]路上慢点[/私信]");
assert.equal(parsed.cleanText,"公开文字");
assert.equal(parsed.actions.length,1);
const chat = parseAIResponse(parsed.actions[0].content,[]);
assert.equal(chat.innerMonologue,"很担心");
assert.deepEqual(chat.parts.map(x=>x.content),["到了吗","路上慢点"]);
assert.equal(parseMomentsResponse("动态[消息]不应公开").cleanText,"动态");
assert.equal(parseMomentsResponse("[朋友圈]动态[内心]秘密[/内心][/朋友圈]").actions[0].content,"动态");
const custom = parseMomentsResponse("动态[消息][状态栏]天气晴[/状态栏]吃了吗[/消息]");
assert.equal(parseAIResponse(custom.actions[0].content,[]).statusPanel,"天气晴");

global.window = new EventTarget();
global.CustomEvent ??= class extends Event {};
const stateKey="character-time-state-v2", pending = {requestId:"one",instruction:"八点叫你",type:"commitment",scheduledAt:Date.now()-10000,hostHandled:true};
const store = {[stateKey]:{pendingNativeReplies:{s:pending}}};
const settings={}, noop=()=>{}, list=()=>[];
async function run() {
window.indexedDB=global.indexedDB;
window.localStorage=global.localStorage={getItem:()=>null,setItem(){},removeItem(){},length:0,key(){}};
await api.hydrateKvDb();
const field = "timeLettersApiConfigId";
const binding = {...api.loadBindingConfig(),globalDefaults:{apiConfigId:"main"}};
api.saveApiConfigs([{id:"main"},{id:"cheap"}]);
api.saveBindingConfig(binding,false);
assert.equal(api.resolveAuxiliaryApiConfig(field)?.id,"main");
api.saveBindingConfig({...binding,[field]:"cheap"},false);
assert.equal(api.resolveAuxiliaryApiConfig(field)?.id,"cheap");
api.saveApiConfigs([{id:"main"}]);
assert.equal(api.resolveAuxiliaryApiConfig(field),null);
const listedLetters = () => api.loadChatPlugins("manager").filter(p=>p.manifest.id===LETTERS_ID);
assert.equal(listedLetters().length,0);
api.persistChatPlugin({id:LETTERS_ID, name:"时间来信", apiVersion:1, version:"3.3.9"},"old");
api.writeChatPluginData(LETTERS_ID,store);
api.updateChatPluginSettings(LETTERS_ID,{maxHistory:17});
await api.prepareLetters();
assert.equal(api.getInstalledChatPlugin(LETTERS_ID).enabled,false);
await api.setNativeLetters(true);
assert.equal(listedLetters().length,1);
api.writeLettersData({});
assert.equal(api.uninstallChatPlugin(LETTERS_ID),false);
assert.deepEqual(api.readChatPluginData(LETTERS_ID),store);
api.writeLettersData(store);
assert.equal(api.uninstallChatPlugin(LETTERS_ID),true);
assert.equal(listedLetters().length,0);
// Earlier versions removed the install entry before the private copy.
api.writeChatPluginData(LETTERS_ID,store);
assert.equal(api.getInstalledChatPlugin(LETTERS_ID),null);
assert.equal(listedLetters().length,1);
assert.equal(api.uninstallChatPlugin(LETTERS_ID),true);
assert.equal(listedLetters().length,0);
assert.equal(api.lettersConfig().settings.maxHistory,17);
assert.deepEqual(api.readChatPluginData(LETTERS_ID),{});
assert.deepEqual(api.readLettersData(),store);
assert.equal(api.getInstalledChatPlugin(LETTERS_ID),null);
api.writeLettersData({...store,newRecord:1});
await api.prepareLetters();
assert.equal(api.readLettersData().newRecord,1);
assert.equal(api.loadChatPlugins().filter(p=>p.manifest.id===LETTERS_ID).length,0);
assert.equal(api.lettersEnabled(),true);
await api.setNativeLetters(false);
assert.equal(api.lettersEnabled(),false);
api.writeLettersData({...store,[stateKey]:{...store[stateKey],roleSettings:{a:{enabled:false},b:{maxHistory:14}}}, logs:["keep"]});
await api.resetLettersPreferences();
assert.deepEqual(api.lettersConfig().settings,{});
assert.deepEqual(api.readLettersData()[stateKey].roleSettings,{});
assert.deepEqual(api.readLettersData()[stateKey].pendingNativeReplies.s,pending);
assert.deepEqual(api.readLettersData().logs,["keep"]);
const logKey="diagnostic-logs-v2.5.0";
store[logKey]=[
  {version:"3.3.9",stage:"插件 setup 完成（v3.3.9）",detail:"{}"},
  {version:"3.3.9",stage:"Tutuma 聊天消息快照已刷新"},
  {version:"3.3.9",stage:"已请求宿主原生角色回复",detail:'{"type":"proactive"}'},
];
const engine=createLettersEngine({
  signal:new AbortController().signal, isRoomOffline:()=>false, toast:noop,
  getChatDirectory:()=>({sessions:[{id:"s",contactId:"c"}],contacts:[]}),
  loadCharacters:()=>[{id:"c",name:"Alice"},{id:"d",name:"Bob"}],loadChatMessages:list,
  delay:noop,every:noop,read:k=>store[k],write:(k,v)=>store[k]=v,
  settings:()=>settings,setSetting:(k,v)=>settings[k]=v,
});
const {mount}=engine;
const request = id => engine.beforeRequest({sessionId:"s",purpose:"chat",lettersRequestId:id,messages:[]});
assert.equal(request(undefined).messages.length,0);
assert.equal(request("wrong").messages.length,0);
assert.equal(request("one").messages[0].content,pending.instruction);
const save = id => engine.beforePersist({message:{id:"m",sessionId:"s",role:"assistant",createdAt:"original",lettersRequestId:id}}).message;
assert.equal(save(undefined).createdAt,"original");
assert.equal(save("one").createdAt,new Date(pending.scheduledAt).toISOString());
const dom = new (require("jsdom").JSDOM)("<main></main>",{url:"https://example.invalid/"});
global.window=dom.window;
global.document=window.document;
const host=document.querySelector("main");
const dispose=mount(host);
const tick=()=>new Promise(resolve=>setTimeout(resolve,40));
await tick();
const button = name => [...host.querySelectorAll("button")].find(b=>b.textContent.includes(name));
assert.ok(button("角色独立设置"));
const scan = host.querySelector(".letters-scan-row button");
assert.equal(scan.disabled,false);
let scans=0;
scan.addEventListener("click",()=>scans++);
host.querySelector(".letters-scan-row .menu-label").click();
assert.equal(scans,0);
assert.equal(scan.closest(".letters-scan-row").tagName,"DIV");
for(const name of ["角色独立设置","待履约","履约补救","全部履约记录","运行日志"]){
  button(name).click();
  await tick();
  assert.equal(button(name).getAttribute("aria-expanded"),"true");
}
assert.ok(button("复制全部日志"));
let copied="";
Object.defineProperty(global,"navigator",{configurable:true,value:{clipboard:{writeText:async value=>copied=value}}});
button("复制全部日志").click();
await tick();
for (const text of [host.textContent,copied]) {
  assert.doesNotMatch(text,/插件|宿主|Tutuma|3\.3\.9|版本/);
  assert.match(text,/聊天消息快照已刷新/);
  assert.match(text,/请求来源已核验/);
}
assert.match(host.textContent,/主动 1/);
assert.equal(store[logKey][0].version,"3.3.9");
const switches=()=>host.querySelectorAll('[role="switch"]');
assert.equal(switches().length,4);
switches()[1].click();
await tick();
assert.equal(store[stateKey].roleSettings["character:c"].enableQuietHours,true);
const role=host.querySelector("select");
role.value="character:d";
role.dispatchEvent(new window.Event("change",{bubbles:true}));
await tick();
assert.equal(host.querySelector(".letters-scan-row button").disabled,true);
assert.equal(switches()[1].getAttribute("aria-checked"),"false");
dispose();
const validate = (text, requestId = "one") => engine.validateGeneratedReply({sessionId:"s", requestId, text});
const natural = "[状态栏]心情=自在[/状态栏]\n\n一段\n\n二段\n\n三段\n\n四段\n\n第五段，今天想跟你多聊会儿。";
assert.deepEqual(validate(natural,"other"),{allowed:false,stale:true});
assert.equal(store[stateKey].pendingNativeReplies.s.requestId,"one");
assert.deepEqual(validate(natural),{allowed:true,text:natural});
assert.equal(parseAIResponse(natural,[]).parts.length,5);
assert.equal(parseAIResponse(natural,[]).statusPanel,"心情=自在");
assert.deepEqual(validate("<think>示例分析</think>\n"+natural),{allowed:true,text:natural});
assert.deepEqual(validate("我们检查一下各字段字数吧。"),{allowed:true,text:"我们检查一下各字段字数吧。"});
const typed = [{type:"reasoning",text:"不要发出这部分"},{type:"text",text:"今天见。"}];
const parsedTyped = api.parseProviderResponse("openai-compatible",{choices:[{message:{content:typed}}]});
assert.equal(parsedTyped.content,"今天见。");
assert.equal(parsedTyped.reasoning,"不要发出这部分");
const streamedTyped = api.parseProviderStreamDelta("openai-compatible",{choices:[{delta:{content:typed}}]});
assert.equal(streamedTyped.content,"今天见。");
assert.equal(streamedTyped.reasoning,"不要发出这部分");
store[stateKey].events=[{id:"fixture",type:"commitment",status:"sending",sessionId:"s"}];
store[stateKey].pendingNativeReplies.s.eventId="fixture";
const mixed = "仔细核对一下当前状态和指令要求！\n看系统提示：\n本次追问计划时间：18:00\n\n"+natural;
assert.deepEqual(validate(mixed),{allowed:false,stale:false});
assert.equal(store[stateKey].pendingNativeReplies.s,undefined);
assert.ok(store[stateKey].events[0].replyOutputBlockedAt);
assert.equal(store[stateKey].events[0].retryAfter,0);
assert.deepEqual(validate(natural),{allowed:false,stale:true});
await tick();
assert.equal(host.childElementCount,0);
global.CustomEvent=window.CustomEvent;
const teardown=api.startLetters();
await api.setNativeLetters(true);
await Promise.all([api.syncLetters(),api.syncLetters()]);
const singleton=api.currentLetters();
assert.ok(singleton);
await api.syncLetters();
assert.equal(api.currentLetters(),singleton);
assert.equal(listedLetters().length,0);
const closeRoom=api.openLettersRoom("s",false,true);
assert.equal(api.isRoomOffline("s"),true);
api.updateLettersMode("s",false);
api.updateLettersMode("s",false);
assert.equal(api.isRoomOffline("s"),false);
closeRoom();
await tick();
assert.equal(api.readLettersData()[logKey].filter(r=>r.stage==="返回线上模式，恢复检查到期任务").length,1);
await api.setNativeLetters(false);
assert.equal(api.currentLetters(),undefined);
await api.setNativeLetters(true);
await api.syncLetters();
assert.notEqual(api.currentLetters(),singleton);
teardown();
assert.equal(api.currentLetters(),undefined);
const saved=JSON.stringify(api.readLettersData());
await tick();
assert.equal(JSON.stringify(api.readLettersData()),saved,"no writes from stopped engine");
dom.window.close();
console.log("PASS: native settings, role isolation, logs, records, scan availability");
console.log("PASS: migration, single owner, request correlation, timestamps, private bubbles, status, public isolation");

}
run().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
