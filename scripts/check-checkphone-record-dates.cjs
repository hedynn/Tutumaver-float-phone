// Exercise the saved note list/detail page against an immutable archive like
// IMG_7870; no real user records, dates, network, generated text, or writes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const {JSDOM} = require("jsdom");
const dom = new JSDOM("<div id='root'></div>", {url:"https://fixture.invalid"});
for (const key of ["window","document","HTMLElement","Event"]) global[key] = dom.window[key] || dom.window;
global.IS_REACT_ACT_ENVIRONMENT = true;
const {createRoot} = require("react-dom/client"), {act} = React;
function load(path, inject = {}) {
  const m = {exports:{}};
  const js = ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  new Function("require","module","exports",js)(key => key in inject ? inject[key] : require(key),m,m.exports);
  return m.exports;
}
const date = load("lib/checkphone-record-date.ts");
const ref = new Date(2026,11,24,1,32).toISOString();
const read = (raw, r=ref) => date.checkPhoneRecordDate(raw, r);
assert.equal(read("2026-12-09").label,"12月9日");
assert.equal(read("2025/12/31").label,"2025年12月31日");
assert.equal(read("12月20日 22:10").label,"12月20日 22:10");
assert.equal(read("2026-02-29").order,null);
assert.equal(read("2月1日 25:61").order,null);
assert.equal(read("2026-12-20T24:00:00Z").order,null);
assert.equal(read("2026-12-20T15:00:00.000Z").order, date.checkPhoneRecordDate("2026-12-20T23:00:00+08:00").order);
assert.equal(read("2026-12-20T15:00:00.150Z").order-read("2026-12-20T15:00:00.075Z").order,75);
assert.equal(read("待定").label,"待定");
assert.equal(read("12月20日",new Date(2027,0,1).toISOString()).order,read("2026-12-20").order);
assert.equal(read("昨天 23:05").order,read("2026-12-23 23:05").order);
assert.equal(read("1天前").order,read("2026-12-23").order);
assert.equal(read("1小时前").order,read("2026-12-24 00:32").order);
assert.equal(read("刚刚").order,read("2026-12-24 01:32").order);
assert.equal(read("前天").label,"前天");
assert.equal(date.checkPhoneRecordDate("昨天").order,null);
const labels=["12月20日 22:10","12月21日 21:15","2026-12-09","2026-11-24","2026-12-03","2026-11-29","2026-12-01","2026-12-10","12月21日 21:15","很久以前","2026-11-15"];
const notes=Object.freeze(labels.map((updatedLabel,i) => Object.freeze({id:String(i),updatedLabel,title:"笔记"+i,preview:"原始预览",body:"11月20日这只是正文里的日期",pinned:i===10})));
const snapshot=Object.freeze({id:"c:notes",characterId:"c",appId:"notes",payload:Object.freeze({notes}),updatedAt:ref,generatedAt:ref});
const before=JSON.stringify(snapshot);
const noteCss=fs.readFileSync("styles/checkphone.css","utf8");
const detailRules=[...noteCss.matchAll(/\.cp-notes-detail-date\s*\{([^}]+)\}/g)];
assert.equal(detailRules.length,1,"detail date has one source rule");
assert.match(detailRules[0][1],/font-variant-numeric:\s*normal/);
assert.doesNotMatch(detailRules[0][1],/tabular-nums|monospace/);

let actualRows=[];
const {CheckPhoneNotesPage} = load("components/checkphone/checkphone-notes-page.tsx",{
  "@/lib/checkphone-record-date":date,
  "./checkphone-history":{usePhoneHistory:()=>({row:(section,row,button)=>{actualRows.push(row);return button},panel:null})},
  "@/lib/checkphone-refresh-tracker":{useCheckPhoneRefresh:()=>[false,()=>{}]},
  "@/components/checkphone/checkphone-bilingual-text":{CheckPhoneBilingualText:({text})=>text},
  "@/components/checkphone/checkphone-debug-error-card":{}, "@/components/ui":{}, "@/lib/checkphone-engine":{},
  "@/lib/checkphone-storage":{loadPhoneSnapshot:async()=>snapshot,savePhoneSnapshot:()=>assert.fail("unexpected write")},
});
(async()=>{
  const root=createRoot(document.getElementById("root"));
  await act(async()=>root.render(React.createElement(CheckPhoneNotesPage,{character:{id:"c"},onBack:()=>{}})));
  const rows=()=>[...document.querySelectorAll(".cp-notes-native-row")];
  const order=()=>rows().map(row=>row.dataset.listItem);
  const expected=["10","1","8","0","7","2","4","6","5","3","9"];
  assert.deepEqual(order(),expected);
  assert.equal(rows()[4].querySelector(".cp-notes-row-time").textContent,"12月10日");
  assert(actualRows.every(row => notes.includes(row)));  // history actions receive original identity, not display copies
  act(()=>rows()[4].click());
  assert.equal(document.querySelector(".cp-notes-detail-date").textContent,"12月10日");
  assert.equal(document.querySelector(".cp-notes-detail-body").textContent,notes[7].body);
  act(()=>document.querySelector(".cp-notes-back").click());
  const input=document.querySelector(".cp-notes-native-search input");
  const setter=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set;
  act(()=>{setter.call(input,"笔记1");input.dispatchEvent(new Event("input",{bubbles:true}));});
  assert.deepEqual(order(),["10","1"]);
  act(()=>root.unmount());
  assert.equal(JSON.stringify(snapshot),before);
  console.log("PASS immutable Notes page date ordering, pin, equal dates, search, list/detail formatting, year rollover, relative dates and no fake clocks");
})().catch(e=>{console.error(e);process.exitCode=1});
