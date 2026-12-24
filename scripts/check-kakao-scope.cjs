// Real plugin DOM lifecycle + emitted CSS selector/declaration audit, without network or wallet writes.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),postcss=require("postcss");
const {JSDOM}=require("jsdom");
const root=path.resolve(__dirname,"..");
function load(file){const m={exports:{}};new Function("module","exports",ts.transpileModule(fs.readFileSync(path.join(root,file),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports);return m.exports;}
const {BUILTIN_KAKAO_PLUGIN_CODE:plugin,BUILTIN_KAKAO_PLUGIN_MANIFEST:manifest}=load("lib/builtin-chat-plugin.ts");
const {BUILTIN_CHAT_CSS_SCHEMES:skins}=load("lib/builtin-chat-css.ts"),{scopeSessionCSS}=load("lib/css-scoper.ts");
assert.equal(plugin,fs.readFileSync(path.join(root,"design/chat-kkt/common.js"),"utf8"));
assert.equal(manifest.version,"0.13.4");
const chrome='<header class="page-header"><div class="page-header-right"><button aria-label="更多">原版</button></div></header><div class="chat-input-bar" data-ui="input"><textarea class="chat-input-textarea"></textarea><div class="chat-input-actions"><button>线下</button><button>Emoji</button><button>表情</button><button>加号</button><button aria-label="发送">发送</button><button title="触发 AI 主动回复">召唤</button></div></div>';
const quote='<div class="chat-quote-message"><div class="chat-quote-preview"><strong>样本：</strong></div></div>';
const money='<div class="modal-overlay"><div class="media-modal"><div class="media-modal-header bg-transfer-gradient"></div><div class="media-modal-body"><div class="media-modal-actions"><button class="ui-btn ui-btn-transfer">收款</button><button class="ui-btn ui-btn-outline">退回</button></div></div></div></div>';
const dom=new JSDOM('<div class="chat-app"><div id="native" class="chat-room-wrapper session-native" data-ii-kkt-style="glass">'+chrome+quote+money+'</div><div id="glass" class="chat-room-wrapper session-glass" style="--ii-kkt-chat-header:1;--ii-kkt-flat-quote:0">'+chrome+quote+money+'</div><div id="flat" class="chat-room-wrapper session-flat" style="--ii-kkt-chat-header:1;--ii-kkt-flat-quote:1">'+chrome+quote+money+'</div></div>',{pretendToBeVisual:true,url:"https://fixture.invalid"});
const win=dom.window,doc=win.document;
for(const key of ["document","window","Element","HTMLElement","HTMLButtonElement","MutationObserver","CustomEvent","Event","getComputedStyle","requestAnimationFrame","cancelAnimationFrame"])global[key]=typeof win[key]==="function"&&["getComputedStyle","requestAnimationFrame","cancelAnimationFrame"].includes(key)?win[key].bind(win):win[key];
const mod={exports:{}};new Function("module","exports",ts.transpileModule(plugin,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod,mod.exports);
const pluginContext={ui:{toast(){}}};
const stop=mod.exports.default.setup(pluginContext);
const sync=()=>new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve)));
const skinOf=id=>doc.getElementById(id).getAttribute("data-ii-kkt-style");
const labelOf=id=>doc.querySelector("#"+id+" strong").getAttribute("data-ii-kkt-reply-name");
const shared=fs.readFileSync(path.join(root,"styles/chat-shared-cards.css"),"utf8");
const native=fs.readFileSync(path.join(root,"styles/components.css"),"utf8");
function paymentRules(css){const out=[];postcss.parse(css).walkRules(r=>{if(!r.selector.includes(".media-modal"))return;for(const selector of postcss.list.comma(r.selector))out.push({selector,decl:r.nodes.filter(n=>n.type==="decl")});});return out;}
(async()=>{
 await sync();
 assert.equal(skinOf("native"),null,"enabled key plugin must not mark a native room as glass");
 assert.equal(skinOf("glass"),"glass");
 assert.equal(skinOf("flat"),"flat");
 assert.equal(labelOf("native"),null);
 assert.equal(labelOf("glass"),null);
 assert.equal(labelOf("flat"),"样本");
 assert.equal(doc.querySelectorAll("#native [data-ii-kkt-header-call], #native [data-ii-kkt-voice]").length,0);
 assert.equal(doc.querySelectorAll("#glass [data-ii-kkt-header-call]").length,2);
 assert.equal(doc.querySelectorAll("#flat [data-ii-kkt-voice]").length,1);
 const sharedRules=paymentRules(shared);
 assert(sharedRules.length>0);
 const sharedNativeSafety=new Map([
  [".media-modal .media-modal-list-row>span:first-child",["min-width","overflow-wrap"]],
  [".media-modal .media-modal-list-amt",["flex","text-align","font-variant-numeric"]]
 ]);
 for(const r of sharedRules){
  if(sharedNativeSafety.has(r.selector)){
   assert.deepEqual(r.decl.map(d=>d.prop),sharedNativeSafety.get(r.selector),"non-skin accessibility safety stays shared");
  }else{
   assert(!Array.from(doc.querySelectorAll(r.selector)).some(el=>el.closest("#native")),"native payment detail must not match Kakao overrides: "+r.selector);
  }
 }
 for(const [selector,properties] of sharedNativeSafety){
  assert(sharedRules.some(r=>r.selector===selector&&properties.every(p=>r.decl.some(d=>d.prop===p))),"shared accessibility constraints preserved");
 }
 const nativeScroll=paymentRules(native).find(r=>r.selector===".media-modal");
 assert(nativeScroll.decl.some(d=>d.prop==="max-height"&&d.value==="80%"));
 assert(nativeScroll.decl.some(d=>d.prop==="overflow"&&d.value==="auto"),"native scroll safety is in unlayered source, not overridden by hidden overflow");
 for(const id of ["glass","flat"]){
  const rootEl=doc.getElementById(id);
  for(const sel of [".media-modal-body",".media-modal-actions"]){
   const node=rootEl.querySelector(sel);
   assert(sharedRules.some(r=>node.matches(r.selector)&&r.decl.some(d=>d.prop==="background"&&d.value==="transparent"&&d.important)),"older copied skin gets the background correction");
  }
  assert(sharedRules.some(r=>rootEl.querySelector(".media-modal").matches(r.selector)&&r.decl.some(d=>d.prop==="width")),"Kakao retains payment modal geometry");
 }
 for(const scheme of skins){
  const actual=scopeSessionCSS(scheme.css,".session-"+(scheme.id.endsWith("single")?"glass":"flat"));
  const rules=paymentRules(actual);
  for(const el of [".media-modal-actions",".media-modal-body"]){
   const rule=rules.find(r=>r.selector.endsWith(el)&&r.decl.some(d=>d.prop==="background"));
   assert(rule&&rule.decl.some(d=>d.prop==="background"&&d.value==="transparent"&&d.important),"both released skins have transparent payment wrappers");
   // Saved older built-in had the same scoped selector but a forced surface color.
   // CSS scoper uses the actual per-session class (not an ID); the earlier palette
   // layer is the same for both, so the additional host style marker is decisive.
   assert.match(rule.selector,/^\.session-(?:glass|flat) \.media-modal \.media-modal-(?:body|actions)$/);
   const id=scheme.id.endsWith("single")?"glass":"flat";
   const winner=sharedRules.find(r=>doc.querySelector("#"+id+" "+el).matches(r.selector)&&r.decl.some(d=>d.prop==="background"&&d.important));
   assert.equal(winner.selector,'.chat-room-wrapper:is([data-ii-kkt-style="flat"],[data-ii-kkt-style="glass"]) .media-modal :is(.media-modal-body,.media-modal-actions)');
   assert(winner.decl.some(d=>d.parent.parent?.type==="atrule"&&d.parent.parent.name==="layer"&&d.parent.parent.params==="ii-kkt-room-palette"));
   assert(rule.decl.some(d=>d.parent.parent?.type==="atrule"&&d.parent.parent.name==="layer"&&d.parent.parent.params==="ii-kkt-room-palette"));

  }
 }
 const ordinary=postcss.parse(native);
 const baseSurfaces=new Map();
 ordinary.walkRules(r=>{if([".media-modal",".media-modal-body",".media-modal-actions",".media-modal-status"].includes(r.selector)){const backgrounds=r.nodes.filter(n=>n.type==="decl"&&/^background(?:-color)?$/.test(n.prop));if(backgrounds.length)baseSurfaces.set(r.selector,backgrounds.map(n=>n.value));}});
 assert.deepEqual([...baseSurfaces],[[".media-modal",["var(--c-panel)"]]],"native payment panel paints once; inherited skin surfaces do not get a second white rectangle");
 // Check nested payment surface inheritance on an unmarked custom room, where
 // the previous Kakao-only regression never exercised the original white box.
 // JSDOM lacks CSS variables/layers; evaluate the exact native surface rules
 // with the real theme token substituted, then preserve explicit skin colors.
 for(const panel of ["#ffffff","#252527"]){
  const bareRules=ordinary.nodes.filter(r=>r.type==="rule"&&r.selector.startsWith(".media-modal")).map(r=>r.toString()).join("\n").replaceAll("var(--c-panel)",panel);
  const fixture=new JSDOM(`<style>${bareRules}</style><div id="plain">${money}</div><div id="custom">${money}</div><div id="customBody">${money}</div><div id="intentional">${money}</div><style>#custom .media-modal,#customBody .media-modal,#intentional .media-modal{background:#fafafa;padding:22px}#customBody .media-modal-body{background:transparent}#intentional .media-modal-actions{background:#decaf0}</style>`);
  const d=fixture.window.document, color=(id,q)=>fixture.window.getComputedStyle(d.querySelector(`#${id} ${q}`)).backgroundColor;
  const clear="rgba(0, 0, 0, 0)";
  for(const id of ["plain","custom","customBody","intentional"]){
   const body=d.querySelector(`#${id} .media-modal-body`);const status=d.createElement("div");status.className="media-modal-status";body.append(status);
   assert.equal(color(id,".media-modal-body"),clear);
   assert.equal(color(id,".media-modal-status"),clear);
   assert.equal(color(id,".media-modal-actions"),id==="intentional"?"rgb(222, 202, 240)":clear);
   assert.equal(color(id,".media-modal"),id==="plain"?(panel==="#ffffff"?"rgb(255, 255, 255)":"rgb(37, 37, 39)"):"rgb(250, 250, 250)");
  }
  fixture.window.close();
 }
 // Toggle an existing flat room back to native then glass; no stale marker or quote label.
 const flat=doc.getElementById("flat");flat.removeAttribute("style");win.dispatchEvent(new win.Event("chat-session-css-updated"));await sync();
 assert.equal(skinOf("flat"),null);assert.equal(labelOf("flat"),null);
 flat.setAttribute("style","--ii-kkt-chat-header:1;--ii-kkt-flat-quote:0");win.dispatchEvent(new win.Event("chat-session-css-updated"));await sync();
 assert.equal(skinOf("flat"),"glass");assert.equal(labelOf("flat"),null);
 // Queue all plugin syncs, then stop before the scheduled frame executes.
 win.dispatchEvent(new win.Event("chat-session-css-updated"));stop();await sync();
 assert.equal(skinOf("glass"),null);assert.equal(skinOf("flat"),null);
 assert.equal(doc.querySelectorAll("[data-ii-kkt-header-call],[data-ii-kkt-voice],[data-ii-kkt-ready],[data-ii-kkt-generating]").length,0);
 for(const room of doc.querySelectorAll(".chat-room-wrapper"))assert.equal(room.querySelector('[aria-label="更多"]').textContent,"原版");

 console.log("PASS Kakao skin isolation: native + glass + flat, stale marker, switching, plugin cleanup, shared payment body/actions and both compiled skins");
 dom.window.close();
})().catch(e=>{console.error(e);process.exitCode=1;dom.window.close()});
