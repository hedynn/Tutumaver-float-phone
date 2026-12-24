// Test exclusive CSS resolution and live import lifecycle with real React components.
// JSDOM doesn't load external stylesheet links unless resources are explicitly enabled.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const React=require("react"),{JSDOM}=require("jsdom");
const root=path.resolve(__dirname,".."),read=f=>fs.readFileSync(path.join(root,f),"utf8");
function load(file,imports={}){
 const m={exports:{}},code=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function("module","exports","require",code)(m,m.exports,id=>Object.hasOwn(imports,id)?imports[id]:/^react(?:-dom)?(?:\/|$)/.test(id)?require(id):{});
 return m.exports;
}
const css=load("lib/css-scoper.ts");
const {SessionCustomCSS}=load("components/ui/session-custom-css.tsx",{"@/lib/css-scoper":css});
const {BUILTIN_CHAT_CSS_SCHEMES:skins}=load("lib/builtin-chat-css.ts");
const {resolveChatRoomCustomCSS:choose,scopeSessionCSS}=css;
const [glass,flat]=skins.map(s=>s.css);
assert.equal(choose(flat,glass),flat);
assert.equal(choose(glass,flat),glass);
assert.equal(choose("",glass),glass);
assert.equal(choose(" \n\t",flat),flat);
assert.equal(choose(" \n \t "," "), "");
assert.equal(choose(" :root{--x:1} ",flat)," :root{--x:1} ");
const scoped=scopeSessionCSS(choose(flat,glass),".session-fixture");
assert.match(scoped,/--ii-kkt-flat-quote:\s*1/);
assert.doesNotMatch(scoped,/--ii-kkt-flat-quote:\s*0/);
const scopedFallback=scopeSessionCSS(choose(" ",glass),".session-fixture");
assert.match(scopedFallback,/--ii-kkt-flat-quote:\s*0/);
assert.doesNotMatch(scopedFallback,/--ii-kkt-flat-quote:\s*1/);
const room=read("components/chat/chat-room.tsx");
assert.match(room,/resolveChatRoomCustomCSS\(liveCSS, chatSettings\.globalChatCustomCSS\)/);
assert.match(room,/<SessionCustomCSS css=\{effectiveChatCSS\} scope=\{.*\} transientImports importsEnabled=\{isActive\}/);
assert.doesNotMatch(room,/<SessionCustomCSS css=\{(?:liveCSS|globalChatCSS)\}/);
const dom=new JSDOM('<div id="app"></div>',{pretendToBeVisual:true,url:"https://fixture.invalid"});
const win=dom.window,doc=win.document;
for(const k of ["window","document","HTMLElement","Event","CustomEvent"])global[k]=win[k];
global.IS_REACT_ACT_ENVIRONMENT=true;
let globalCSS='@import url("https://fixture.invalid/global.css"); :root{--global-only:1;--ii-kkt-chat-header:1}';
const individualA='@import url("https://fixture.invalid/a.css"); :root{--private-a:1;--ii-kkt-flat-quote:1}';
const individualB='@import url("https://fixture.invalid/b.css"); :root{--private-b:2}';
const sessionA={id:"a",customCSS:individualA};
const sessionB={id:"b",customCSS:""};
const EVENT="chat-app-settings-updated";
const {PhoneSkin}=load("components/story/story-phone.tsx",{
 "@/lib/css-scoper":css,
 "@/components/ui/session-custom-css":{SessionCustomCSS},
 "@/lib/chat-storage":{loadChatAppSettings:()=>({globalChatCustomCSS:globalCSS}),resolveChatBackgroundImage:()=>"",CHAT_APP_SETTINGS_UPDATED_EVENT:EVENT},
});
const h=React.createElement, app=require("react-dom/client").createRoot(doc.getElementById("app"));
const roomFixture=(session,active)=>h("div",{className:"session-"+session.id,id:session.id,hidden:!active},h(SessionCustomCSS,{css:choose(session.customCSS,globalCSS),scope:".session-"+session.id,transientImports:true,importsEnabled:active}));
const renderRooms=(a,b,active)=>React.act(()=>app.render(h(React.Fragment,null,roomFixture(a,active==="a"),roomFixture(b,active==="b"))));
const imports=()=>[...doc.querySelectorAll("link[rel=stylesheet]")].map(x=>x.href);
const rules=id=>doc.querySelector("#"+id+" style")?.textContent||"";
const renderPhone=session=>React.act(()=>app.render(h("div",{className:"story-phone-room",id:"phone"},h(PhoneSkin,{session}))));
try {
 renderRooms(sessionA,sessionB,"a");
 assert.match(rules("a"),/private-a/);assert.doesNotMatch(rules("a"),/global-only/);
 assert.match(rules("b"),/global-only/);assert.deepEqual(imports(),["https://fixture.invalid/a.css"]);
 renderRooms(sessionA,sessionB,"b");
 assert.deepEqual(imports(),["https://fixture.invalid/global.css"],"hidden room cannot retain a global import");
 renderRooms(sessionA,{...sessionB,customCSS:individualB},"b");
 assert.match(rules("b"),/private-b/);assert.doesNotMatch(rules("b"),/global-only/);
 assert.deepEqual(imports(),["https://fixture.invalid/b.css"]);
 renderRooms(sessionA,{...sessionB,customCSS:"  \n"},"b");
 assert.match(rules("b"),/global-only/);assert.deepEqual(imports(),["https://fixture.invalid/global.css"]);
 // Real PhoneSkin subscribes to settings and personal edit events while open.
 renderPhone(sessionA);
 assert.match(rules("phone"),/private-a/);assert.doesNotMatch(rules("phone"),/global-only/);
 assert.deepEqual(imports(),["https://fixture.invalid/a.css"]);
 const emit=(id,s)=>React.act(()=>win.dispatchEvent(new win.CustomEvent("chat-session-css-updated",{detail:{sessionId:id,css:s}})));
 emit("b","");assert.match(rules("phone"),/private-a/);
 globalCSS='@import url("https://fixture.invalid/new-global.css"); :root{--updated-global:2}';
 React.act(()=>win.dispatchEvent(new win.CustomEvent(EVENT)));
 assert.match(rules("phone"),/private-a/);assert.doesNotMatch(rules("phone"),/updated-global/);
 emit("a"," ");assert.match(rules("phone"),/updated-global/);
 assert.deepEqual(imports(),["https://fixture.invalid/new-global.css"]);
 emit("a",individualB);assert.match(rules("phone"),/private-b/);
 assert.deepEqual(imports(),["https://fixture.invalid/b.css"]);
 renderPhone(sessionB);assert.match(rules("phone"),/updated-global/);
 assert.deepEqual(imports(),["https://fixture.invalid/new-global.css"]);
 assert.equal(sessionA.customCSS,individualA);assert.equal(sessionB.customCSS,"");
 console.log("PASS exclusive private/global CSS, old Kakao markers, kept-alive active imports, floating phone live settings/clearing and session filtering");
} finally {
 React.act(()=>app.unmount());assert.deepEqual(imports(),[]);win.close();
}
