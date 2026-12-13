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
  bundle:true, platform:"node", write:false,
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
api.persistChatPlugin(letters.manifest,"old");
api.writeChatPluginData(LETTERS_ID,store);
api.updateChatPluginSettings(LETTERS_ID,{maxHistory:17});
api.setNativeLetters(true);
api.uninstallChatPlugin(LETTERS_ID);
assert.equal(api.getInstalledChatPlugin(LETTERS_ID).settings.maxHistory,17);
assert.deepEqual(api.readChatPluginData(LETTERS_ID),store);
assert.equal(api.loadChatPlugins().filter(p=>p.manifest.id===LETTERS_ID).length,1);
assert.equal(api.lettersEnabled(),true);
api.setNativeLetters(false);
assert.equal(api.lettersEnabled(),false);
const on=(name,fn)=>handlers[name]=fn;
letters.setup({
  hooks:{on,transform:on},ui:{slot:noop,toast:noop},prompts:{clear:noop},
  data:{sessions:{get:()=>({id:"s",contactId:"c"}),list},contacts:{list},characters:{get:noop,list},messages:{list}},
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
console.log("PASS: migration, single owner, request correlation, timestamps, private bubbles, status, public isolation");

}
run().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
