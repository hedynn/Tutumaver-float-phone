require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const src = esbuild.buildSync({
  stdin: { contents: `
    export {default as letters} from "./lib/time-letters";
    export {parseMomentsResponse} from "./lib/moments-engine";
    export {parseAIResponse} from "./lib/rich-message-parser";
    export {hydrateKvDb} from "./lib/kv-db";
    export {saveApiConfigs,saveBindingConfig,loadBindingConfig,resolveAuxiliaryApiConfig} from "./lib/settings-storage";
    export * from "./lib/chat-plugin-storage";
  `, resolveDir: process.cwd() },
  jsx:"automatic", bundle:true, platform:"node", write:false,
}).outputFiles[0].text;
const mod = {exports:{}};
new Function("module", "require", src)(mod, require);
const api = mod.exports;
const {letters,parseMomentsResponse,parseAIResponse,LETTERS_ID}=api;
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
assert.equal(letters.manifest.version,"3.3.9");
global.window = new EventTarget();
global.CustomEvent ??= class extends Event {};
const stateKey="character-time-state-v2", pending = {requestId:"one",instruction:"八点叫你",type:"commitment",scheduledAt:Date.now()-10000,hostHandled:true};
const store = {[stateKey]:{pendingNativeReplies:{s:pending}}};
const settings={}, handlers={}, noop=()=>{}, list=()=>[];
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
api.persistChatPlugin(letters.manifest,"old");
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
const on=(name,fn)=>handlers[name]=fn;
const mount=letters.setup({
  hooks:{on,transform:on},ui:{slot:on,toast:noop},prompts:{clear:noop},
  data:{sessions:{get:()=>({id:"s",contactId:"c"}),list:()=>[{id:"s",contactId:"c"}]},contacts:{list},characters:{get:noop,list:()=>[{id:"c",name:"Alice"},{id:"d",name:"Bob"}]},messages:{list}},
  system:{log:noop,timers:{setTimeout:noop,setInterval:noop},
    storage:{get:k=>store[k],set:(k,v)=>store[k]=v},settings:{all:()=>settings,get:k=>settings[k],set:(k,v)=>settings[k]=v}},
});
const request = id => handlers["llm.request"]({sessionId:"s",purpose:"chat",pluginRequestId:id,messages:[]});
assert.equal(request(undefined).messages.length,0);
assert.equal(request("wrong").messages.length,0);
assert.equal(request("one").messages[0].content,pending.instruction);
const save = id => handlers["message.beforePersist"]({message:{id:"m",sessionId:"s",role:"assistant",createdAt:"original",pluginRequestId:id}}).message;
assert.equal(save(undefined).createdAt,"original");
assert.equal(save("one").createdAt,new Date(pending.scheduledAt).toISOString());
const dom = new (require("jsdom").JSDOM)("<main></main>");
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
await tick();
assert.equal(host.childElementCount,0);
dom.window.close();
console.log("PASS: native settings, role isolation, logs, records, scan availability");
console.log("PASS: migration, single owner, request correlation, timestamps, private bubbles, status, public isolation");

}
run().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
