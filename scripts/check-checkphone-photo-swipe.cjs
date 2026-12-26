// Exercise the actual photo detail component and generated-content long press
// with synthetic snapshots. No AI requests or real storage writes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const { JSDOM } = require("jsdom");
const { act, createElement: h } = React;
const dom = new JSDOM('<div id="app"></div>', { pretendToBeVisual: true, url: "https://fixture.invalid" });
const win = dom.window, doc = win.document;
for (const key of ["window", "document", "HTMLElement", "MouseEvent", "Event"]) global[key] = win[key];
global.IS_REACT_ACT_ENVIRONMENT = true;

function load(file, resolve = require) {
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const mod = { exports: {} };
  new Function("module", "exports", "require", source)(mod, mod.exports, resolve);
  return mod.exports;
}
const dates = load("lib/checkphone-record-date.ts");
const historyRules = load("lib/checkphone-history.ts", id => {
  if (id === "@/lib/checkphone-record-date" || id === "./checkphone-record-date") return dates;
  return require(id);
});
const photo = (id, albumId, day) => ({
  id, albumId, title: id, shotAtLabel: "2026-12-" + day, locationLabel: "位置" + id,
  description: "照片描述" + id, tone: "silver", previewIcon: "📷",
});
const photos = [photo("a", "first", "01"), photo("b", "second", "04"), photo("c", "first", "03"), photo("d", "first", "02")];
const album = (id, coverPhotoId, count) => ({id, title:id, coverPhotoId, count, updatedLabel:"2026-12-04", moodLabel:"测试"});
const snapshot = {id:"fixture:photos",characterId:"fixture",appId:"photos",generatedAt:"2026-12-04T12:00:00Z",updatedAt:"2026-12-04T12:00:00Z",summary:"fixture",
  payload:{headerTitle:"相册",headerSubtitle:"测试",featuredPhotoId:"a",photos,albums:[album("first","c",3),album("second","b",1)]}};
let current = snapshot, writes = 0, externalUpdate;
const storage = { loadPhoneSnapshot: async () => current, savePhoneSnapshot: async () => { writes++; },
  clearPhoneSnapshot: async () => { writes++; }, deleteGeneratedItems: async () => { writes++; } };
const ui = { BottomSheet: ({title,children,onClose}) => h("div",{className:"test-sheet"},title,h("button",{onClick:onClose},"关闭"),children), ConfirmDialog: () => null };
const history = load("components/checkphone/checkphone-history.tsx", id => {
  if (id === "@/components/ui") return ui;
  if (id === "@/components/ui/swipe-actions") return {useSwipeActions:()=>({close(){}}),SwipeActionRow:({children})=>children};
  if (id === "@/lib/checkphone-history") return historyRules;
  if (id === "@/lib/checkphone-storage") return storage;
  if (id === "@/lib/checkphone-refresh-tracker") return {isCheckPhoneRefreshing:()=>false};
  return require(id);
});
const {CheckPhonePhotosPage: Page} = load("components/checkphone/checkphone-photos-page.tsx", id => {
  if (id === "./checkphone-history") return history;
  if (id === "@/components/ui") return ui;
  if (id === "@/lib/checkphone-storage") return storage;
  if (id === "@/lib/checkphone-record-date") return dates;
  if (id === "@/lib/checkphone-engine") return { generateCheckPhonePhotos: async () => { throw Error("unexpected AI call"); } };
  if (id === "@/lib/checkphone-refresh-tracker") return { useCheckPhoneRefresh: (_,__,set) => {externalUpdate=set;return [false,()=>true];} };
  if (id === "@/components/checkphone/checkphone-bilingual-text") return {CheckPhoneBilingualText:({text})=>text};
  if (id === "@/components/checkphone/checkphone-debug-error-card") return {CheckPhoneDebugErrorCard:()=>null};
  return require(id);
});
const root = require("react-dom/client").createRoot(doc.querySelector("#app"));
const title = () => doc.querySelector(".cp-photo-detail-meta h3")?.textContent;
const frame = () => doc.querySelector(".cp-photo-detail-frame");
const button = name => Array.from(doc.querySelectorAll("button")).find(el => el.getAttribute("aria-label") === name || el.textContent.trim() === name);
const click = async node => {assert(node); await act(async()=>node.click());};
function pointer(node,type,x,y,time=0, pid=1, primary=true, pointerType="touch") {
  assert(node);
  const event = new win.MouseEvent("pointer"+type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});
  Object.defineProperties(event,{pointerId:{value:pid},isPrimary:{value:primary},pointerType:{value:pointerType},timeStamp:{value:time}});
  node.dispatchEvent(event);
}
async function swipe(dx,dy=0,expected,start=100) {
  const el=frame();
  await act(async()=>{pointer(el,"down",160,100,start);pointer(el,"move",160+dx*.5,100+dy*.5,start+50);pointer(el,"up",160+dx,100+dy,start+100);});
  assert.equal(title(),expected);
}
(async()=>{
  await act(async()=>root.render(h(Page,{character:{id:"fixture"},onBack(){throw Error("unexpected exit");}})));
  assert.deepEqual([...doc.querySelectorAll(".cp-photo-grid-item")].map(x=>x.getAttribute("aria-label")),["b","c","d","a"]);
  await click(button("b"));assert.equal(title(),"b");
  await swipe(100,0,"b"); // first boundary
  await swipe(-90,4,"c");
  assert.equal(doc.querySelector(".cp-unified-subtitle").textContent,"位置c");
  assert.equal(doc.querySelector(".cp-photo-detail-meta p").textContent,"照片描述c");
  await swipe(-90,0,"d");await swipe(-90,0,"a");await swipe(-90,0,"a");
  await swipe(90,0,"d");await swipe(25,0,"d");await swipe(25,90,"d");await swipe(90,80,"d");
  await act(async()=>{const el=frame();pointer(el,"down",160,100,100);pointer(el,"move",90,100,150);pointer(el,"cancel",90,100,160);pointer(el,"up",60,100,200);});
  assert.equal(title(),"d");
  await act(async()=>{const el=frame();pointer(el,"down",160,100,100);pointer(el,"move",90,100,150);pointer(el,"down",180,100,160,2,false);pointer(el,"up",60,100,200);});
  assert.equal(title(),"d");
  await act(async()=>{const el=frame();pointer(el,"down",160,100,100);pointer(el,"move",90,100,650);pointer(el,"up",60,100,700);});
  assert.equal(title(),"d");
  await act(async()=>{pointer(frame(),"down",160,100,100);await new Promise(r=>setTimeout(r,550));});
  assert(doc.querySelector(".test-sheet"),"long press still opens management");
  await act(async()=>{pointer(frame(),"move",90,100,650);pointer(frame(),"up",60,100,700);});
  assert.equal(title(),"d");await click(button("关闭"));
  await click(button("返回"));assert.equal(title(),undefined);
  await click(button("相簿"));
  await click([...doc.querySelectorAll(".cp-photo-album-card")].find(el=>el.textContent.includes("first")));
  assert.deepEqual([...doc.querySelectorAll(".cp-photo-grid-item")].map(x=>x.getAttribute("aria-label")),["c","d","a"]);
  await click(button("c"));await swipe(90,0,"c");await swipe(-90,0,"d");await swipe(-90,0,"a");await swipe(-90,0,"a");
  await click(button("返回"));assert(doc.querySelector(".cp-photo-album-hero"));await click(button("返回"));
  await click([...doc.querySelectorAll(".cp-photo-album-card")].find(el=>el.textContent.includes("second")));
  await click(button("b"));await swipe(-90,0,"b");await swipe(90,0,"b");await click(button("返回"));await click(button("返回"));
  await click(button("精选"));const featuredIds=[...doc.querySelectorAll(".cp-photo-mini-card")].map(x=>x.getAttribute("aria-label"));
  assert.deepEqual(featuredIds,["c","d"]);
  await click(button("打开精选照片"));await swipe(-90,0,"c");await swipe(-90,0,"d");await swipe(-90,0,"d");
  // Pending swipe cannot cross a concurrent data replacement even with reused IDs.
  await act(async()=>{pointer(frame(),"down",160,100,100);pointer(frame(),"move",230,100,150);});
  await act(async()=>externalUpdate({...snapshot,payload:{...snapshot.payload,photos:[...photos]}}));
  await act(async()=>pointer(frame(),"up",260,100,200));assert.equal(title(),"d");
  await click(button("返回"));assert(doc.querySelector(".cp-photo-feature"));
  assert.equal(writes,0,"navigation never writes storage");
  await act(async()=>root.unmount());
  console.log("Photo swipe: library/album/featured order, boundaries, gesture cancellation, long press, metadata, read-only navigation passed.");
})().catch(error=>{console.error(error);process.exitCode=1;});
