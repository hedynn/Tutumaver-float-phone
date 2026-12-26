// Exercise actual MessageBubble/QuoteReference rendering and installed plugin lifecycle.
// No network, file writes, stored CSS migration or wallet mutation.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),postcss=require("postcss");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server"),{JSDOM}=require("jsdom");
const root=path.resolve(__dirname,".."),read=f=>fs.readFileSync(path.join(root,f),"utf8");
function load(file,imports={}){
 const m={exports:{}},code=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function("module","exports","require",code)(m,m.exports,id=>Object.hasOwn(imports,id)?imports[id]:/^react(?:-dom)?(?:\/|$)/.test(id)?require(id):{});
 return m.exports;
}
const bilingual=load("lib/bilingual-text.ts");
const callTranscript=load("lib/call-transcript.ts",{"./bilingual-text":bilingual});
const custom=load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),customMoney=load("lib/chat-custom-money.ts",{"./wallet-custom-currency":custom});
const wallet=load("lib/wallet-storage.ts",{"./wallet-custom-currency":custom,"./kv-db":{kvGet:()=>null,registerKvMigration(){},registerDynamicPrefix(){}}});
const quotes=load("lib/chat-quote-preview.ts",{"./chat-custom-money":customMoney,"./bilingual-text":bilingual,"./call-transcript":callTranscript,"./wallet-storage":wallet});
const messages=[];
const {MessageBubble,QuoteReference}=load("components/chat/message-bubble.tsx",{
 "@/lib/chat-quote-preview":quotes, "@/lib/chat-custom-money":customMoney,
 "@/lib/bilingual-text":bilingual,
 "@/lib/rich-message-parser":{isInvisibleOrWhitespaceOnly:text=>!text.trim()},
 "@/lib/chat-storage":{loadChatMessages:()=>messages},
 "@/lib/media-cache-storage":{isMediaStoreRef:()=>false},
 "react-markdown":({children})=>React.createElement("p",null,children),
});
const {BUILTIN_KAKAO_PLUGIN_CODE,BUILTIN_KAKAO_PLUGIN_MANIFEST}=load("lib/builtin-chat-plugin.ts");
const {BUILTIN_CHAT_CSS_SCHEMES:skins}=load("lib/builtin-chat-css.ts");
const {scopeSessionCSS}=load("lib/css-scoper.ts");
assert.equal(BUILTIN_KAKAO_PLUGIN_CODE,read("design/chat-kkt/common.js"));
assert.equal(BUILTIN_KAKAO_PLUGIN_MANIFEST.version,"0.13.5");
const roomSource=read("components/chat/chat-room.tsx");
assert.match(roomSource,/setKakaoQuoteSkin\(readKakaoQuoteSkin\(room\)\)/);
assert.match(roomSource,/if \(app\) observer\.observe\(app, \{ attributes: true, attributeFilter: \["data-chat-theme"\] \}\)/);
assert.match(roomSource,/\}, \[session\.id, effectiveChatCSS, offlineMode\]\)/);
assert.match(roomSource,/attributeFilter: \["data-ii-kkt-style", "data-offline-notes", "data-offline-mode"\]/);
assert.match(roomSource,/renderMsg\.mediaType === "quote" && !kakaoQuoteSkin &&/);
assert.match(roomSource,/<MessageBubble separateQuote=\{!kakaoQuoteSkin\} kakaoQuoteSkin=\{kakaoQuoteSkin\}/);
const hostDom=new JSDOM('<div class="chat-app" data-chat-theme="light"><div id="room" class="chat-room-wrapper session-fixture"></div><div id="native" class="chat-room-wrapper"></div></div>',{pretendToBeVisual:true,url:"https://fixture.invalid"});
const win=hostDom.window,doc=win.document,room=doc.getElementById("room"),native=doc.getElementById("native");
for(const key of ["document","window","Element","HTMLElement","HTMLButtonElement","MutationObserver","CustomEvent","Event","getComputedStyle","requestAnimationFrame","cancelAnimationFrame"])global[key]=typeof win[key]==="function"&&["getComputedStyle","requestAnimationFrame","cancelAnimationFrame"].includes(key)?win[key].bind(win):win[key];
const props={charName:"角色名",userName:"我",quoteCharacterName:"角色备注",quoteUserName:"我的备注",characterId:"char",msg:{id:"quote",sessionId:"session",mediaType:"quote",role:"user",content:"回复正文",mediaData:{quoteRole:"assistant",quotePreview:"角色备注：Original | 中文译文"}}};
const markup=(Component,params)=>renderToStaticMarkup(React.createElement(Component,params));
function mountQuotes(host,skin){
 host.innerHTML="";
 for(const role of ["user","assistant"]) for(const group of [false,true]){
  const mediaData={...props.msg.mediaData,quoteRole:role==="user"?"assistant":"user",quotePreview:"Original | 中文译文",...(group?{quoteSenderName:"群内成员"}:{})};
  const item={...props,isGroup:group,msg:{...props.msg,role,mediaData}};
  const outside=skin?"":markup(QuoteReference,item);
  const bubble=markup(MessageBubble,{...item,separateQuote:!skin,kakaoQuoteSkin:skin});
  host.insertAdjacentHTML("beforeend",'<div class="chat-msg-wrapper" data-role="'+role+'"><div class="chat-msg-content-wrap">'+outside+'<div data-ui="'+(role==="user"?"bubble-user":"bubble-bot")+'">'+bubble+'</div></div></div>');
 }
}
function applySavedSkin(scheme){
 // JSDOM cannot parse cascade layers. Extract exact marker declarations from the
 // real CSS, already scoped by the app; run quote selectors separately against DOM.
 const scoped=scopeSessionCSS(scheme.css,".session-fixture");
 const flags=new Map();
 postcss.parse(scoped).walkRules(rule=>{if(rule.selector.includes(".session-fixture"))rule.walkDecls(/^--ii-kkt-(chat-header|flat-quote)$/,d=>flags.set(d.prop,d.value));});
 room.style.cssText=[...flags].map(([k,v])=>k+":"+v).join(";");
 assert.equal(flags.get("--ii-kkt-chat-header"),"1");
 return scoped;
}
function validateNative(host){
 assert.equal(quotes.readKakaoQuoteSkin(host),null);
 assert.equal(host.querySelectorAll(".chat-source-reference").length,4);
 assert.equal(host.querySelectorAll(".chat-quote-message").length,0);
 assert.equal(host.querySelectorAll(".chat-source-reference + [data-ui^='bubble-']").length,4);
 assert.equal(host.querySelectorAll(".chat-source-reference span[style*='-webkit-line-clamp:2']").length,4);
}
function validateSkin(css,kind){
 assert.equal(quotes.readKakaoQuoteSkin(room),kind);
 assert.equal(room.querySelectorAll(".chat-source-reference").length,0);
 const previews=room.querySelectorAll("[data-ui^='bubble-'] > .chat-quote-message > .chat-quote-preview");
 assert.equal(previews.length,4);
 assert.deepEqual([...previews].map(x=>x.querySelector("strong").textContent),["角色备注:","群内成员:","我的备注:","群内成员:"]);
 for(const p of previews){assert.match(p.textContent,/Original/);assert.doesNotMatch(p.textContent,/中文译文/);assert.match(p.nextElementSibling.textContent,/回复正文/);if(kind==="glass")assert(p.querySelector(":scope > span[style*='-webkit-line-clamp:2']"));else assert(p.querySelector(":scope > strong"));}
 const rules=[];
 postcss.parse(css).walkRules(r=>{if(r.selector.includes(".chat-quote-message")&&r.selector.includes(".chat-quote-preview"))rules.push(r);});
 assert(rules.some(r=>r.selector.split(",").some(s=>{try{return [...previews].some(p=>p.matches(s.trim()))}catch{return false}})));
 if(kind==="flat")assert(rules.some(r=>r.selector.includes("data-ii-kkt-reply-name")&&r.toString().includes("Reply to ")));
}
// Preserve actual mounted keyed components, as ChatRoom does while changing skins.
// Static HTML alone bypasses the React.memo comparator and cannot detect lost quotes.
async function validateLiveQuoteTransitions(){
 const {createRoot}=require("react-dom/client");
 const {act}=React;
 global.IS_REACT_ACT_ENVIRONMENT=true;
 const mount=doc.createElement("div");doc.body.appendChild(mount);
 const root=createRoot(mount);
 const rows=[];
 for(const role of ["user","assistant"])for(const group of [false,true]){
  const mediaData={quoteRole:role==="user"?"assistant":"user",quotePreview:"Saved quote text",...(group?{quoteSenderName:"Group source"}:{})};
  rows.push({...props,isGroup:group,msg:{...props.msg,id:role+"-"+group,role,mediaData}});
 }
 const saved=JSON.stringify(rows);
 function Room({skin,renamed=false}){
  return rows.map(row=>{
   const item=renamed?{...row,quoteCharacterName:"Renamed character",quoteUserName:"Renamed user"}:row;
   return React.createElement("div",{key:row.msg.id,"data-role":row.msg.role},
   !skin&&React.createElement(QuoteReference,item),
   React.createElement("div",{"data-ui":"bubble-"+row.msg.role},
    React.createElement(MessageBubble,{...item,separateQuote:!skin,kakaoQuoteSkin:skin})));
  });
 }
 try{
  for(const skin of [null,"glass","flat",null,"flat","glass",null]){
   await act(async()=>root.render(React.createElement(Room,{skin})));
   assert.equal(mount.querySelectorAll(".chat-source-reference").length,skin?0:4,"native references "+skin);
   const inner=mount.querySelectorAll(".chat-quote-message > .chat-quote-preview");
   assert.equal(inner.length,skin?4:0,"mounted quote references "+skin);
   for(const node of inner){
    assert.match(node.textContent,/Saved quote text/);
    assert.match(node.nextElementSibling.textContent,/回复正文/);
    assert.equal(!!node.querySelector(":scope > span"),skin==="glass","skin structure "+skin);
   }
   assert.equal(JSON.stringify(rows),saved,"no stored messages changed");
  }
  // A nickname update changes only quote display props, not the saved message.
  await act(async()=>root.render(React.createElement(Room,{skin:"flat"})));
  await act(async()=>root.render(React.createElement(Room,{skin:"flat",renamed:true})));
  assert.deepEqual([...mount.querySelectorAll(".chat-quote-preview strong")].map(n=>n.textContent),
   ["Renamed character:","Group source:","Renamed user:","Group source:"]);
  assert.equal(JSON.stringify(rows),saved);
 }finally{
  await act(async()=>root.unmount());mount.remove();
  delete global.IS_REACT_ACT_ENVIRONMENT;
 }
}
(async()=>{
 await validateLiveQuoteTransitions();
 const before=JSON.stringify(props.msg);
 mountQuotes(native,null);validateNative(native);
 for(const theme of ["light","dark"])for(const scheme of skins){
  room.closest(".chat-app").setAttribute("data-chat-theme",theme);
  const kind=scheme.id.endsWith("single")?"glass":"flat";
  const css=applySavedSkin(scheme);
  mountQuotes(room,quotes.readKakaoQuoteSkin(room));
  validateSkin(css,kind);assert.equal(room.hasAttribute("data-ii-kkt-style"),false,"CSS-only works without plugin");
  // Offline notes deliberately opt out of Kakao; JSDOM doesn't implement the
  // app's cascade layers, so use the actual offline override value.
  assert.match(read("styles/chat.css"),/--ii-kkt-chat-header:\s*0\s*!important/);
  room.setAttribute("data-offline-notes","true");
  room.style.setProperty("--ii-kkt-chat-header","0","important");
  mountQuotes(room,quotes.readKakaoQuoteSkin(room));validateNative(room);
  room.removeAttribute("data-offline-notes");applySavedSkin(scheme);
  mountQuotes(room,quotes.readKakaoQuoteSkin(room));validateSkin(css,kind);
  assert.equal(room.hasAttribute("data-ii-kkt-style"),false);
  const mod={exports:{}};
  new Function("module","exports",ts.transpileModule(BUILTIN_KAKAO_PLUGIN_CODE,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod,mod.exports);
  const stop=mod.exports.default.setup({ui:{toast(){}}});
  await new Promise(r=>win.requestAnimationFrame(()=>win.requestAnimationFrame(r)));
  assert.equal(room.getAttribute("data-ii-kkt-style"),kind);
  for(const strong of room.querySelectorAll(".chat-quote-preview > strong"))assert.equal(strong.getAttribute("data-ii-kkt-reply-name"),kind==="flat"?strong.textContent.replace(/:$/,""):null);
  // Switch theme and then skin in place under the same installed plugin.
  room.closest(".chat-app").setAttribute("data-chat-theme",theme==="light"?"dark":"light");
  await new Promise(r=>win.requestAnimationFrame(()=>win.requestAnimationFrame(r)));
  validateSkin(css,kind);
  const alternate=skins.find(x=>x.id!==scheme.id),alternateKind=kind==="glass"?"flat":"glass";
  const alternateCSS=applySavedSkin(alternate);
  mountQuotes(room,quotes.readKakaoQuoteSkin(room));
  win.dispatchEvent(new win.Event("chat-session-css-updated"));
  await new Promise(r=>win.requestAnimationFrame(()=>win.requestAnimationFrame(r)));
  validateSkin(alternateCSS,alternateKind);
  assert.equal(room.getAttribute("data-ii-kkt-style"),alternateKind);
  for(const strong of room.querySelectorAll(".chat-quote-preview > strong"))assert.equal(strong.getAttribute("data-ii-kkt-reply-name"),alternateKind==="flat"?strong.textContent.replace(/:$/,""):null);
  // Switch live to native; plugin cleans up the old marker without style changes elsewhere.
  room.removeAttribute("style");mountQuotes(room,quotes.readKakaoQuoteSkin(room));
  win.dispatchEvent(new win.Event("chat-session-css-updated"));
  await new Promise(r=>win.requestAnimationFrame(()=>win.requestAnimationFrame(r)));
  validateNative(room);assert.equal(room.hasAttribute("data-ii-kkt-style"),false);
  stop();validateNative(native);
 }
 // Existing source IDs/names and media data survive rendering. Kakao
 // retains its compact text-label style for rich media (not the native thumbnail).
 const cases=[
   {mediaType:"image",mediaUrl:"https://fixture.invalid/sample.png",want:/\[图片\]/,thumb:true},
   {mediaType:"media_file",mediaUrl:"https://fixture.invalid/sample.png",mediaData:{fileType:"image"},want:/\[图片\]/,thumb:true},
   {mediaType:"sticker",mediaData:{label:"样本贴纸",stickerUrl:"https://fixture.invalid/sticker.png"},want:/\[表情包\] 样本贴纸/,thumb:true},
   {mediaType:"audio",mediaData:{voiceDuration:12.1,label:"[soft] Hello from the voice | 中文译文"},want:/\[语音\] 13″ Hello from the voice/,not:/中文译文|\[soft\]/},
   {mediaType:"audio",mediaData:{voiceDuration:2,label:"[语音消息]"},want:/\[语音\] 2″/},
   {mediaType:"transfer",mediaData:{amount:200,currency:"CNY",label:"热奶茶"},want:/\[转账\] ¥200\.00 · 热奶茶/},
   {mediaType:"red_packet",mediaData:{amount:8.8,currency:"CNY",label:"恭喜"},want:/\[红包\] ¥8\.80 · 恭喜/},
   {mediaType:"payment_request",mediaData:{amount:123,currency:"KRW"},want:/\[代付请求\] ₩123/},
   {mediaType:"voice_call",mediaData:{label:"通话已结束"},want:/\[语音通话\]/},
   {mediaType:"video_call",mediaData:{label:"未接听"},want:/\[视频通话\]/},
   {mediaType:"media_file",mediaData:{fileType:"audio",fileName:"片段.mp3"},want:/\[音频\] 片段\.mp3/},
   {mediaType:"music_share",mediaData:{musicTitle:"曲目",musicArtist:"作者"},want:/\[音乐\] 曲目 · 作者/},
   {mediaType:"gift",mediaData:{label:"礼物样本"},want:/\[礼物\]/},
   {mediaType:"image",isRetracted:true,mediaUrl:"https://fixture.invalid/sample.png",want:/\[消息已撤回\]/,thumb:false},
   {mediaType:"audio",mediaData:{voiceDuration:200,label:"很长的语音转写".repeat(80)},want:/\[语音\] 200″ 很长的语音转写/,long:true},
 ];
 for(const media of cases){
  const {want,not,thumb,long,...source}=media;
  messages.splice(0,messages.length,{id:"source",sessionId:"session",role:"assistant",content:"",...source});
  const item={...props,msg:{...props.msg,mediaData:{...props.msg.mediaData,quoteMessageId:"source"}}};
  const beforeItem=JSON.stringify(item.msg),beforeSource=JSON.stringify(messages[0]);
  for(const skin of ["glass","flat"]){
   const fixture=new JSDOM(markup(MessageBubble,{...item,kakaoQuoteSkin:skin}));
   const node=fixture.window.document.querySelector(".chat-quote-preview");
   assert.match(node.textContent,want);if(not)assert.doesNotMatch(node.textContent,not);
   assert.equal(node.querySelector("strong").textContent,"角色备注:");
   assert.equal(node.querySelector("img, audio, button"),null,"quote is a compact preview, not a new media action");
   const clip=node.querySelector(":scope > span");
   if(skin==="glass"){
    assert(clip && clip.style.getPropertyValue("-webkit-line-clamp")==="2");
    assert.equal(clip.style.getPropertyValue("max-block-size"),"2lh");
    assert.equal(clip.style.overflow,"hidden");
   }else{assert.equal(clip,null,"flat preserves full wrapping and direct author for dashed reply style");assert(node.querySelector(":scope > strong"));}
   if(long)assert(node.textContent.length>500,"clipping is display-only, original content not shortened");
   assert.match(node.nextElementSibling.textContent,/回复正文/);
   fixture.window.close();
  }
  if(thumb!==undefined){
   const fixture=new JSDOM(markup(QuoteReference,item));
   const nativePreview=fixture.window.document.querySelector(".chat-source-reference");
   assert.equal(!!nativePreview.querySelector("img"),thumb,"native thumbnail unchanged");
   fixture.window.close();
  }
  assert.equal(JSON.stringify(item.msg),beforeItem);assert.equal(JSON.stringify(messages[0]),beforeSource);
 }
 // Missing source falls back to the saved media snapshot, including nested tag.
 messages.length=0;
 for(const skin of ["flat","glass"]){
  const item={...props,msg:{...props.msg,mediaData:{...props.msg.mediaData,quoteMessageId:"deleted",quotePreview:"[表情包] 已存贴纸"}}};
  const fixture=new JSDOM(markup(MessageBubble,{...item,kakaoQuoteSkin:skin}));
  assert.match(fixture.window.document.querySelector(".chat-quote-preview").textContent,/\[表情包\] 已存贴纸/);
  fixture.window.close();
 }
 assert.equal(JSON.stringify(props.msg),before);
 console.log("PASS upstream Kakao rendering: actual MessageBubble, both saved skins, native outline, user/assistant/group author, theme, plugin disabled/toggle, unchanged source data; media matrix and glass inner clipping");
 hostDom.window.close();
})().catch(e=>{console.error(e);process.exitCode=1;hostDom.window.close()});
