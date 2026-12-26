// Mount the actual shared editor JSX in real React/DOM. Verify actual source
// selectors and day/night palette (JSDOM lacks CSS variables/backdrop pixels,
// so resolve declared palette values before evaluating CSS declarations).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const postcss = require("postcss");
const {buildSync}=require("esbuild");
const {JSDOM}=require("jsdom");
const read=p=>fs.readFileSync(p,"utf8");
const dom=new JSDOM("<main></main>",{pretendToBeVisual:true,url:"https://fixture.invalid"});
for(const key of ["window","document","navigator","HTMLElement","HTMLTextAreaElement","Event","MouseEvent","MutationObserver","getComputedStyle"]) global[key]=key==="getComputedStyle"?dom.window.getComputedStyle.bind(dom.window):dom.window[key];
global.IS_REACT_ACT_ENVIRONMENT=true;
const React=require("react");
const {act}=React;
const {createRoot}=require("react-dom/client");
const {createPortal}=require("react-dom");
const bundle=buildSync({stdin:{contents:`
 export {ChatTextEditor} from "./components/chat/chat-text-editor";
 export {resolveReplyEditorHost} from "./components/chat/reply-editor-viewport";
 export {readKakaoQuoteSkin} from "./lib/chat-quote-preview";
 export {scopeSessionCSS} from "./lib/css-scoper";
 export {BUILTIN_CHAT_CSS_SCHEMES} from "./lib/builtin-chat-css";
`,resolveDir:process.cwd()},bundle:true,jsx:"automatic",platform:"node",format:"cjs",write:false,external:["react","react-dom","react/jsx-runtime"]});
const mod={exports:{}};
new Function("module","require",bundle.outputFiles[0].text)(mod,require);
const {ChatTextEditor,resolveReplyEditorHost,readKakaoQuoteSkin,scopeSessionCSS,BUILTIN_CHAT_CSS_SCHEMES}=mod.exports;
const parse=p=>postcss.parse(read(p));
const nativeRules=[];
parse("styles/chat.css").walkRules(rule=>{if(rule.selector.includes("[data-native-text-editor]"))nativeRules.push(rule);});
assert(nativeRules.length>=10);
// Match the app's established scaled-text steps rather than using the unscaled
// nominal sizes (e.g. ts-14 is actually 12.6px). Keep the original line pitch.
const editorFontSteps = [
  [".chat-text-editor-title", ".ts-16"],
  [".chat-text-editor-description", ".ts-12"],
  [".chat-text-editor-field", ".ts-14"],
  [".chat-text-editor-actions > .ui-btn", ".ts-13"],
];
const decl = (rule, property) => rule.nodes.find(d=>d.type==="decl"&&d.prop===property)?.value;
const normalized = css=>css.replace(/\s/g,"");
const baseSheet = parse("styles/base.css");
for(const [scope,utility] of editorFontSteps) {
  const expected = baseSheet.nodes.find(r=>r.type==="rule"&&r.selector===utility);
  const actual = nativeRules.find(r=>r.selector.endsWith(scope));
  assert(expected&&actual,scope);
  assert.equal(normalized(decl(actual,"font-size")),normalized(decl(expected,"font-size")),scope);
}
assert.equal(normalized(decl(nativeRules.find(r=>r.selector.endsWith(".chat-text-editor-field")),"line-height")),"calc(21px*var(--app-text-scale,1))");

const surfaceRule=nativeRules.find(r=>r.selector===" .chat-app .chat-room-layer > .chat-html-overlay[data-native-text-editor]".trim());
assert(surfaceRule);
const nightRule=nativeRules.find(r=>r.selector.includes('[data-chat-theme="dark"]')&&r.selector.endsWith("[data-native-text-editor]"));
function palette(theme){
 const vars={};
 for(const rule of [surfaceRule,...(theme==="dark"?[nightRule]:[])])for(const d of rule.nodes){if(d.type==="decl"&&d.prop.startsWith("--editor-"))vars[d.prop]=d.value;}
 return vars;
}
const nativeDay=palette("light");
assert.equal(nativeDay["--editor-panel"],"rgba(255,255,255,.96)");
assert.equal(nativeDay["--editor-field"],"#f7f7f8");assert.equal(nativeDay["--editor-ink"],"#48484f");
assert.equal(nativeDay["--editor-line"],"#e5e5e9");assert.equal(nativeDay["--editor-primary"],"#29292c");
const nativeTokens=parse("styles/tokens.css");
const oldVars={};let undefinedLightBorder=true;
nativeTokens.walkRules(rule=>{if(rule.selector===".chat-app")for(const d of rule.nodes){if(d.type==="decl")oldVars[d.prop]=d.value;}
 if(rule.selector===":root"||rule.selector===".chat-app")for(const d of rule.nodes){if(d.type==="decl"&&d.prop==="--c-border")undefinedLightBorder=false;}});
assert.equal(oldVars["--c-input"],"#EBEBEB");assert.equal(oldVars["--c-text"],"#797E85");assert.equal(oldVars["--c-card"],"#FFFFFF");assert(undefinedLightBorder);
let genericOverlay;
parse("styles/chat.css").walkRules(rule=>{if(rule.selector===".chat-html-overlay")genericOverlay=rule});
assert(genericOverlay.nodes.some(d=>d.prop==="background"&&d.value==="transparent"));
assert(!genericOverlay.nodes.some(d=>d.prop.includes("backdrop-filter")));
function resolvedCss(theme){
 const vars=palette(theme);
 return nativeRules.filter(r=>r!==nightRule).map(r=>{
   const clone=r.clone();clone.walkDecls(d=>{if(d.prop.startsWith("--editor-"))d.remove();else d.value=d.value.replace(/var\((--editor-[\w-]+)\)/g,(_,key)=>vars[key]);});
   return clone.toString();
 }).join("\n");
}
function matchedSkin(el,skin){
 let count=0;postcss.parse(scopeSessionCSS(skin.css,".session-test")).walkRules(r=>{if(r.parent.type==="atrule"&&r.parent.name==="keyframes")return;for(const selector of postcss.list.comma(r.selector)){try{if(el.matches(selector))count++;}catch{}}});return count;
}
const node=dom.window.document.querySelector("main");
const root=createRoot(node);
function fixture({theme,kind,mode,offline=false,hidden=false}){
 const wrapper=document.createElement("div");wrapper.className="chat-app";wrapper.dataset.chatTheme=theme;
 const host=document.createElement("div");host.className="chat-room-layer";if(hidden)host.style.display="none";wrapper.append(host);
 const room=document.createElement("div");room.className="chat-room-wrapper session-test";room.dataset.offlineMode=String(offline);
 if(kind){room.style.setProperty("--ii-kkt-chat-header","1");room.style.setProperty("--ii-kkt-flat-quote",kind==="flat"?"1":"0");}
 const composer=document.createElement("div");composer.className="chat-input-bar";const composerField=document.createElement("textarea");composerField.className="chat-input-textarea";composer.append(composerField);room.append(composer);
 const payment=document.createElement("div");payment.className="media-modal";room.append(payment);
 host.append(room);document.body.append(wrapper);
 const destination=resolveReplyEditorHost(room,readKakaoQuoteSkin(room),offline);
 let closed=0,saved=0,changed="";
 const title={reply:"编辑本次回复",message:"编辑消息",recovery:"恢复回复原文"}[mode];
 const editor=React.createElement(ChatTextEditor,{layerRef:()=>{},mode,nativeSurface:!!destination,title,description:"备注",value:"原文",onClose:()=>closed++,onChange:v=>changed=v},
   React.createElement("button",{className:"ui-btn ui-btn-outline",onClick:()=>closed++},"取消"),
   React.createElement("button",{className:"ui-btn ui-btn-primary",onClick:()=>saved++},"保存"));
 act(()=>root.render(createPortal(editor,destination||room)));
 const layer=wrapper.querySelector(".chat-html-overlay"),panel=wrapper.querySelector(".chat-text-editor-panel"),field=wrapper.querySelector(".chat-text-editor-field"),close=wrapper.querySelector(".chat-text-editor-close"),primary=wrapper.querySelector(".ui-btn-primary");
 assert.equal(layer.parentElement,destination||room);
 assert.equal(layer.hasAttribute("data-native-text-editor"),!!destination);
 assert.equal(panel.getAttribute("aria-label"),title);assert.equal(field.value,"原文");
 if(destination){
   const skin=BUILTIN_CHAT_CSS_SCHEMES.find(s=>kind==="flat"?s.id.endsWith("group"):s.id.endsWith("single"));
   for(const el of [layer,panel,field,primary])assert.equal(matchedSkin(el,skin),0,"actual saved session CSS must not target editor node");
   assert(nativeRules.some(r=>{try{return composerField.matches(r.selector);}catch{return false;}})===false);
   assert(nativeRules.some(r=>{try{return payment.matches(r.selector);}catch{return false;}})===false);
   const v=palette(theme),style=document.createElement("style");
   style.textContent=resolvedCss(theme);document.head.append(style);
   const cs=el=>getComputedStyle(el);
   assert.equal(cs(field).backgroundColor,theme==="dark"?"rgb(48, 48, 52)":"rgb(247, 247, 248)");
   assert.equal(cs(field).color,theme==="dark"?"rgb(216, 216, 220)":"rgb(72, 72, 79)");
   assert.equal(cs(field).borderColor,theme==="dark"?"rgb(65, 65, 70)":"rgb(229, 229, 233)");
   assert.equal(cs(field).borderRadius,"13px");
   assert.equal(cs(panel).borderRadius,"22px");
   assert.equal(cs(panel).backgroundColor,theme==="dark"?"rgba(37, 37, 41, 0.96)":"rgba(255, 255, 255, 0.96)");
   assert.equal(cs(primary).backgroundColor,theme==="dark"?"rgb(224, 224, 228)":"rgb(41, 41, 44)");
   assert.equal(cs(primary).boxShadow,"none");
   if(close){assert.equal(cs(close).width,"28px");assert.equal(cs(close).borderRadius,"50%");}
   assert(surfaceRule.nodes.some(d=>d.prop==="backdrop-filter"&&d.value.includes("blur(6px)")));
   assert(surfaceRule.nodes.some(d=>d.prop==="-webkit-backdrop-filter"&&d.value.includes("blur(6px)")));
   assert(nativeRules.some(r=>r.nodes.some(d=>d.prop==="width"&&d.value==="min(calc(100% - 32px),420px)")));
   assert(nativeRules.some(r=>r.selector.includes(".chat-reply-editor")&&r.nodes.some(d=>d.prop==="height"&&d.value==="min(74vh,100%)")));
   assert.equal(layer.closest(".chat-room-layer").style.display,hidden?"none":"");
   style.remove();
 }else{
   for(const el of [layer,panel,field,primary])assert(!nativeRules.some(r=>{try{return el.matches(r.selector);}catch{return false;}}),"ordinary/offline appearance must not change");
 }
 act(()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(field,"编辑后原文");
   field.dispatchEvent(new Event("input",{bubbles:true}));});
 assert.equal(changed,"编辑后原文","actual textarea change callback retained");
 act(()=>primary.dispatchEvent(new MouseEvent("click",{bubbles:true})));assert.equal(saved,1);assert.equal(closed,0);
 act(()=>panel.dispatchEvent(new MouseEvent("click",{bubbles:true})));assert.equal(closed,0);
 if(close){act(()=>close.dispatchEvent(new MouseEvent("click",{bubbles:true})));assert.equal(closed,1);}
 act(()=>layer.dispatchEvent(new MouseEvent("click",{bubbles:true})));assert.equal(closed,close?2:1);
 act(()=>root.render(null));wrapper.remove();
}
for(const theme of ["light","dark"])for(const kind of ["glass","flat"])for(const mode of ["reply","message","recovery"])fixture({theme,kind,mode,hidden:mode==="recovery"});
for(const mode of ["reply","message","recovery"]){fixture({theme:"light",kind:null,mode});fixture({theme:"light",kind:"flat",mode,offline:true});}
const source=read("components/chat/chat-room.tsx");
assert.equal((source.match(/<ChatTextEditor layerRef=\{editorViewport\}/g)||[]).length,3);
assert.equal((source.match(/nativeSurface=\{!!replyEditorHost\}/g)||[]).length,3);
assert.match(source,/handleEditMessageSave\(true\)/);assert.match(source,/onClick=\{handleEditResponseSave\}/);assert.match(source,/copyTextToClipboard\(activeDraftRecovery.text\)/);
assert.match(source,/mountReplyEditorViewport\(layer, field, wrapperRef.current\)/);
assert.match(source,/data-reply-editor-open=\{replyEditorOpen \? "" : undefined\}/);
act(()=>root.unmount());
dom.window.close();
console.log("PASS actual React editor DOM for reply/message/recovery, both CSS-selected skins day/night + ordinary/offline; exact app-scope palette and overlay/geometry declarations, callbacks, same portal host, hidden room and no composer/payment leakage. JSDOM is not an iPhone blur/keyboard renderer.");
