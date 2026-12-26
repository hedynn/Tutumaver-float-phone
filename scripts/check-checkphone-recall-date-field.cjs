// Use the actual React date control; the visible text must never depend on the
// native input's WebKit layout. No real user storage or network.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const {JSDOM} = require("jsdom");
const React = require("react");
const dom = new JSDOM("<div id='root'></div>", {url:"https://fixture.invalid"});
for (const key of ["window","document","HTMLElement","Event","CustomEvent"]) global[key] = dom.window[key] || dom.window;
global.IS_REACT_ACT_ENVIRONMENT = true;
const {createRoot} = require("react-dom/client");
const {act} = React;
const source = fs.readFileSync("components/checkphone/checkphone-recall-date-field.tsx","utf8");
const m = {exports:{}};
new Function("require","module","exports",ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,m,m.exports);
const Field = m.exports.CheckPhoneRecallDateField;
const root = createRoot(document.getElementById("root"));
const changes=[];
function Form({busy=false}){
  const [start,setStart]=React.useState("2026-11-19");
  const [end,setEnd]=React.useState("");
  return React.createElement("div",{className:"cp-batch-dates"},
    React.createElement(Field,{label:"开始日期",value:start,disabled:busy,onChange:v=>{changes.push(["start",v]);setStart(v)}}),
    React.createElement(Field,{label:"结束日期",value:end,disabled:busy,onChange:v=>{changes.push(["end",v]);setEnd(v)}}));
}
act(()=>root.render(React.createElement(Form)));
const rows=()=>[...document.querySelectorAll(".cp-batch-date-row")];
const visible=row=>row.querySelector(".cp-batch-date-value").textContent;
assert.equal(rows()[0].querySelector(".cp-batch-date-label").textContent,"开始日期");
assert.equal(visible(rows()[0]),"2026年11月19日");
assert.equal(visible(rows()[1]),"选择日期");
const input=rows()[1].querySelector("input");
assert.equal(input.type,"date");
assert.equal(input.getAttribute("aria-label"),"结束日期");
assert.equal(input.value,"");
assert.equal(rows()[1].querySelector(".cp-batch-date-value").getAttribute("aria-hidden"),"true");
const set=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,"value").set;
act(()=>{set.call(input,"2026-12-10");input.dispatchEvent(new dom.window.Event("input",{bubbles:true}));input.dispatchEvent(new dom.window.Event("change",{bubbles:true}));});
assert.equal(visible(rows()[1]),"2026年12月10日");
assert.deepEqual(changes,[["end","2026-12-10"]]);
assert.equal(rows()[0].querySelector("input").value,"2026-11-19");
act(()=>{set.call(input,"");input.dispatchEvent(new dom.window.Event("change",{bubbles:true}));});
assert.equal(visible(rows()[1]),"选择日期");
act(()=>root.render(React.createElement(Form,{busy:true})));
assert(rows().every(row=>row.querySelector("input").disabled));
const css=fs.readFileSync("styles/checkphone.css","utf8");
const scoped=selector=>{const match=css.match(new RegExp("\\.modal-dialog\\.cp-batch-dialog \\."+selector+" \\{([^}]+)\\}"));assert(match,selector);return match[1]};
assert.match(scoped("cp-batch-date-row"),/align-items:\s*center/);
assert.match(scoped("cp-batch-date-value"),/font:\s*inherit/);
assert.match(scoped("cp-batch-date"),/position:\s*absolute/);
assert.match(scoped("cp-batch-date"),/opacity:\s*0/);
assert.match(scoped("cp-batch-date"),/height:\s*100%/);
assert.match(scoped("cp-batch-date"),/width:\s*100%/);
act(()=>root.unmount());
console.log("PASS controlled date selection/clear/disabled, independent rows, visible text alignment contract, native picker hit area.");
