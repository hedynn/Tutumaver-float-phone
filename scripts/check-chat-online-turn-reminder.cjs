const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const esbuild = require("esbuild");
require("fake-indexeddb/auto");
const dom = new JSDOM("", {url:"https://fixture.invalid/"});
for (const k of ["window","document","localStorage","CustomEvent","StorageEvent","Event"]) global[k] = k === "window" ? dom.window : dom.window[k];
window.indexedDB = global.indexedDB; window.IDBKeyRange = global.IDBKeyRange;
let network = 0; global.fetch = async () => { network++; throw Error("Unexpected network request"); };
const fixture = `
export {hydrateSettingsDb} from "./lib/settings-db";
export {hydrateKvDb} from "./lib/kv-db";
export {saveCharacters} from "./lib/character-storage";
export {saveBindingConfig,loadBindingConfig,saveApiConfigs} from "./lib/settings-storage";
export {loadChatAppSettings,saveChatAppSettings} from "./lib/chat-storage";
export {buildChatPromptMessages} from "./lib/chat-engine";
export {buildCharacterTimeContext} from "./lib/character-time";
export {addOnlineTurnReminder,saveStatusRegionConfig,ONLINE_STATUS_MARKER} from "./lib/chat-status-region";
export {buildProviderRequest,toLlmRequestMessages} from "./lib/llm-provider-adapter";`;
const m = {exports:{}};
new Function("module","require",esbuild.buildSync({stdin:{contents:fixture,resolveDir:process.cwd()},bundle:true,platform:"node",jsx:"automatic",write:false}).outputFiles[0].text)(m,require);
const a=m.exports, contract="按以下规则填写：\n[状态栏]\n天气=描述当天的天气\n书名=正在看的书\n[/状态栏]";
const custom={mode:"custom", contract,renderHtml:"<p>自定义</p>",previewRaw:"不可注入的预览"};
const customLead="先按当前自定义状态栏契约完整输出本轮状态栏，再自然回复聊天正文。仅调用工具的中间步骤除外。";
const turn="只回复当前这一轮，不补写过去、不跳到稍后，也不假定用户已行动。";
(async()=>{
  await a.hydrateKvDb(); await a.hydrateSettingsDb();
  const stamp=new Date().toISOString(), zone="Pacific/Honolulu", c="test-character", session={id:"test-chat",contactId:c,isGroup:false};
  a.saveCharacters([{id:c,name:"读者",persona:"自然交流",timeZone:zone,createdAt:stamp,updatedAt:stamp}]);
  a.saveApiConfigs([{id:"fixture",provider:"OpenAI",apiKey:"fixture",defaultModel:"fixture"}]);
  a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:"fixture"}},false);
  const opts={onlineStatusReminder:true,appId:"chat",appTags:["chat","text"],toolsAllowed:false};
  const msg={id:"m",role:"user",sessionId:session.id,content:"你好。",createdAt:stamp};
  for(const cfg of [custom,{...custom,mode:"native"},{...custom,renderHtml:""},{...custom,mode:"off"}]) {
    a.saveStatusRegionConfig(session.id,cfg);
    for(const timeAware of [true,false]) for(const sticker of [false,true]) {
      a.saveChatAppSettings({...a.loadChatAppSettings(),timeAware});
      const input=sticker?{...msg,content:"",mediaType:"sticker",mediaData:{label:"挥手"}}:msg;
      const {llmMessages}=await a.buildChatPromptMessages(session,[input],opts);
      const last=llmMessages.at(-1);
      assert.equal(last.role,"system"); assert.equal(last.systemPlacement,"top-level");
      assert.equal(last._debugMeta?.marker,cfg.mode==="off"?undefined:a.ONLINE_STATUS_MARKER);
      assert.equal(last.content.includes("角色当前当地时间为"),timeAware);
      if(cfg===custom) {
        const current=a.buildCharacterTimeContext(zone), previous=a.buildCharacterTimeContext(zone,new Date(Date.now()-60000));
        assert.ok([current,previous].some(x=>last.content===customLead+"\n"+(timeAware?"角色当前当地时间为"+x.characterTime+"。":"")+turn),last.content);
        assert.equal(llmMessages.filter(x=>typeof x.content==="string"&&x.content.includes(contract)).length,1);
        for(const provider of ["OpenAI","Anthropic","Google"]){
          const {body,providerKind}=a.buildProviderRequest({provider,apiKey:"fixture",defaultModel:"fixture"},null,a.toLlmRequestMessages(llmMessages));
          const system=providerKind==="gemini"?body.systemInstruction.parts.map(p=>p.text).join("\n"):providerKind==="anthropic"?body.system:body.messages.filter(x=>x.role==="system").map(x=>x.content).join("\n");
          assert(system.includes(last.content),provider+" missing reminder");assert.equal(system.split(customLead).length,2,provider);
        }
      } else if(cfg.mode==="off") {
        assert(!last.content.includes("状态"));assert(last.content.endsWith("不输出时间戳。"));
      } else {
        assert(last.content.includes("[内心]")); assert.equal(last.content.includes("用户最后发的是表情包"),sticker);
      }
    }
  }
  const noMacro=[{role:"user",content:contract}];a.addOnlineTurnReminder(noMacro,custom,false,"");
  assert.equal(noMacro.at(-1).content,"## 状态栏\n"+contract+"\n"+customLead+"\n"+turn);
  a.saveStatusRegionConfig(session.id,custom);
  for(const [sess,opt] of [[session,{...opts,lettersRequestId:"letter"}],[{...session,isGroup:true},opts],[session,{...opts,appTags:["offline"]}],[session,{...opts,onlineStatusReminder:false}],[session,{...opts,callFormatInstruction:"电话测试"}],[session,{...opts,appId:"story"}]]) {
    const {llmMessages}=await a.buildChatPromptMessages(sess,[msg],opt);
    assert(!llmMessages.some(x=>x._debugMeta?.marker===a.ONLINE_STATUS_MARKER||String(x.content).includes(customLead)));
  }
  assert.equal(network,0); console.log("PASS ordinary chat assembly: custom/native/incomplete/off, sticker/text, time on/off, actual OpenAI/Google/Anthropic payloads, fallback, excluded routes; no network.");
})().catch(e=>{console.error(e);process.exitCode=1;});
