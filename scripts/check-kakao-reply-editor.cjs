// Exact scoped selector/DOM regression; JSDOM does not render blur or an OS keyboard.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const postcss = require("postcss");
const {JSDOM} = require("jsdom");
const read = file => fs.readFileSync(file, "utf8");
function load(file) {
  const m={exports:{}};
  new Function("module","exports",ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports);
  return m.exports;
}
const {scopeSessionCSS}=load("lib/css-scoper.ts");
const {BUILTIN_CHAT_CSS_SCHEMES:skins}=load("lib/builtin-chat-css.ts");
const {resolveReplyEditorHost}=load("components/chat/reply-editor-viewport.ts");
const markup = '<div class="chat-room-layer absolute inset-0" id="host"><div class="session-test chat-room-wrapper page-shell inset-0 flex flex-col z-20" data-offline-mode="false" data-reply-editor-open><section class="page-body">behind text</section><div class="chat-input-bar chat-room-main-pane" data-ui="input" data-ii-kkt-ready="true"><textarea class="chat-input-textarea"></textarea></div><div class="chat-html-overlay chat-reply-editor" style="--reply-editor-space:852px;--reply-editor-start:0px"><div role="dialog" aria-modal="true" aria-label="编辑本次回复" class="g-card w-[min(84vw,420px)] p-4 gap-3"><div class="flex items-center justify-between gap-3"><div class="flex flex-col gap-1"><span class="menu-label">编辑本次回复</span><span class="menu-desc !mt-0">保存只更新回复文字，照片保留</span></div><button class="ui-bare-btn text-[var(--c-icon)] ts-18 leading-none">✕</button></div><textarea class="w-full min-h-0 resize-none rounded-2xl border border-[var(--c-border)] bg-[var(--c-input)] px-4 py-3 ts-14 text-[var(--c-text)] outline-none">previous response</textarea><div class="flex justify-end gap-2"><button class="ui-btn ui-btn-outline">取消</button><button class="ui-btn ui-btn-primary">保存</button></div></div></div></div></div>';
// Old/custom saved skin rules can target settings-style controls too.
const legacy = ':root .g-card{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;background:#dddddd!important;border-radius:90px!important}:root textarea{border:5px solid #121212!important;border-radius:999px!important}:root .menu-label{font-size:8px!important}:root .ui-btn{background:#888!important;color:#fff!important}';

const properties = new Set(["background","background-color","backdrop-filter","-webkit-backdrop-filter","border","border-radius","border-width","border-color","box-shadow","font-size","font-weight","color","height","width","padding","padding-top","display","grid-template-rows","overflow-y"]);
function rules(css) {
  const list=[];
  postcss.parse(css).walkRules(r=>{
    if(r.parent.type==="atrule" && r.parent.name.endsWith("keyframes"))return;
    if (!/g-card|chat-html-overlay|reply-editor|menu-label|menu-desc|ui-btn|textarea|button|\*|\[role|\[aria|:root/i.test(r.selector)) return;
    const declarations = r.nodes.filter(n=>n.type==="decl" && properties.has(n.prop)).map(n=>n.toString());
    if(declarations.length)list.push({selector:r.selector,parts:postcss.list.comma(r.selector),declarations});
  });
  return list;
}
function matches(el,r){
  return r.parts.some(selector=>{
    try{return el.matches(selector);}catch{return false;}
  });
}
const nativeRules=["styles/components.css","styles/chat.css","styles/base.css","styles/chat-night.css"].flatMap(file=>rules(read(file)));
const nativeCard=nativeRules.find(r=>r.parts.includes(".g-card") && r.declarations.some(d=>d.startsWith("backdrop-filter")));
assert.ok(nativeCard);
assert.ok(nativeCard.declarations.some(d=>d.includes("blur(var(--ui-blur))")),"native glass primitive retained");
const fixtureSource=read("components/chat/chat-room.tsx");
assert.match(fixtureSource,/resolveReplyEditorHost\(wrapperRef.current, kakaoQuoteSkin, offlineMode\)/);
assert.match(fixtureSource,/!activeDraftRecovery && \(editingResponseBatchId \|\| editingResponseRoundId\) && mountReplyEditor\(/);
assert.match(fixtureSource,/mountReplyEditorViewport\(layer, field, wrapperRef.current\)/);
assert.match(read("components/chat/phone-chat-app.tsx"),/display: activeSession\?\.id === sess\.id \? undefined : 'none'[^\n]+chat-room-layer absolute inset-0/);
const cachedRules=new Map();
function run(kind,extra="",offline=false,theme="light"){
  const dom=new JSDOM('<div class="chat-app" data-chat-theme="'+theme+'">'+markup+'</div>',{pretendToBeVisual:true});
  const doc=dom.window.document, room=doc.querySelector(".session-test"),layer=doc.querySelector(".chat-reply-editor"),host=doc.getElementById("host");
  room.dataset.offlineMode=String(offline);
  // No plugin marker: actual skin recognition has to work on saved CSS alone.
  const skin=kind&&skins.find(s=>kind==="flat"?s.id.endsWith("group"):!s.id.endsWith("group"));
  const scoped=scopeSessionCSS((skin?.css||"")+extra,".session-test");
  const key=String(kind)+extra;
  const selected=cachedRules.get(key) || rules(scoped);
  cachedRules.set(key,selected);
  const nodes=[layer,...layer.querySelectorAll("*")];
  const sig=(rs,elts=nodes)=>elts.map(el=>rs.filter(r=>matches(el,r)).map(r=>r.selector+" "+r.declarations.join(";")));
  const original=sig(selected),beforeComposer=sig(selected,[room.querySelector(".chat-input-textarea")]);
  const baseline=sig(nativeRules);
  const destination=resolveReplyEditorHost(room,kind,offline);
  if(destination)destination.appendChild(layer);
  const nativeAfter=sig(nativeRules), after=sig(selected), afterComposer=sig(selected,[room.querySelector(".chat-input-textarea")]);
  assert.deepEqual(afterComposer,beforeComposer);
  assert.deepEqual(nativeAfter,baseline,"native matched declarations must remain the same after isolation");
  assert.equal(layer.parentElement===host,!!destination);
  assert.equal(layer.closest(".chat-app")?.getAttribute("data-chat-theme"),theme);
  host.style.display="none";
  assert.equal(layer.closest(".chat-room-layer").style.display,"none");
  const result={original,after};dom.window.close();return result;
}
for(const theme of ["light","dark"]){
  for(const kind of ["flat","glass"]){
    const current=run(kind,"",false,theme);
    assert.ok(current.after.every(a=>a.length===0),"no selected skin rule can match the portaled dialog");
    const saved=run(kind,legacy,false,theme);
    assert.ok(saved.original.flat().some(rule=>rule.includes("999px")),"old broad rule visibly contaminated the editor before isolation");
    assert.ok(saved.original.flat().some(rule=>rule.includes("backdrop-filter:none")));
    assert.ok(saved.after.every(a=>a.length===0));
  }
}
const normal=run(null,legacy);assert.deepEqual(normal.original,normal.after,"ordinary custom CSS untouched");
const offline=run("flat",legacy,true);assert.deepEqual(offline.original,offline.after,"offline editor untouched");
console.log("PASS exact native/skin cascade selector matches, both variants day/night, saved legacy rules without plugin, hidden parent and unchanged composer. No OS keyboard or blur pixel rendering.");
