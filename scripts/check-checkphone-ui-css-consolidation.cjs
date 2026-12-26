#!/usr/bin/env node
/* Source cascade regression for actual Notes/Email/Access Log/manager markup.
 * Optional argv[2]: compare an earlier checkout, excluding intentionally restored
 * Access Log appearance. This is a CSS/DOM contract test, not device layout. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const postcss = require("postcss");
const { JSDOM } = require("jsdom");

const source = process.cwd();
const dom = new JSDOM(`
<div class="phone-shell"><div class="cp-fullscreen-inner has-embedded-app">
<div class="cp-notes-native" data-view="list" id="notes-list">
<header class="cp-notes-native-toolbar" id="list-toolbar">
<button class="cp-notes-back" id="list-back"><svg id="back-icon"></svg></button>
<div class="cp-notes-toolbar-actions"><button id="list-action"><svg id="action-icon"></svg></button></div></header>
<div class="cp-notes-native-scroll" id="list-scroll">
<div class="cp-notes-native-heading"><h1 id="list-heading">备忘录</h1></div>
<div class="cp-notes-native-list" id="note-list-surface"><button class="cp-notes-native-row" id="note-row">
<div class="cp-notes-row-copy"><strong id="note-title">题目</strong><span class="cp-notes-row-preview" id="note-preview">正文</span>
<span class="cp-notes-row-meta" id="note-meta"><span class="cp-notes-row-time" id="note-time">12月24日</span><span class="cp-notes-row-tag" id="row-tag">生活</span></span></div>
<svg class="cp-notes-row-pin" id="row-pin"></svg>
</button></div></div></div>
<div class="cp-notes-native" data-view="detail" id="notes-detail">
<header class="cp-notes-native-toolbar" id="detail-toolbar"><button class="cp-notes-back" id="detail-back"><svg></svg></button>
<div class="cp-notes-toolbar-actions cp-notes-detail-actions" id="detail-actions"><span id="detail-action"><svg id="detail-icon"></svg></span></div></header>
<div class="cp-notes-native-scroll" id="detail-scroll"><article class="cp-notes-native-detail" id="detail-paper"><p class="cp-notes-detail-date" id="detail-date">12月24日</p><h1 id="detail-title">题目</h1><div class="cp-notes-detail-body" id="detail-body">正文</div><div class="cp-notes-detail-meta"><span class="cp-notes-detail-pinned" id="detail-pin">置顶</span><span class="cp-notes-detail-tag" id="detail-tag">生活</span></div></article></div>
<footer class="cp-notes-detail-bottom" id="detail-bottom"><span id="bottom-action"><svg id="bottom-icon"></svg></span></footer></div>
<div class="cp-email-module"><div class="cp-email-search-bar" id="email-search"><input></div><div class="cp-email-item-header"><strong class="cp-email-item-sender" id="email-sender"><span class="cp-email-item-sender-name" id="email-name">发件人</span></strong><span class="cp-email-item-time" id="email-time">昨天</span></div></div>
<div class="cp-history-overlay"><div class="cp-history-modal"><div class="cp-history-body"><div class="cp-history-group"><div class="cp-history-entry" id="access-row"><span class="cp-history-entry-text" id="access-label">访问记录</span><button class="cp-history-entry-delete" id="access-delete">删除</button></div></div></div></div></div>
<div class="modal-sheet"><div class="modal-header"><button class="modal-header-btn cp-history-delete-action" id="manager-delete">删除</button></div><div class="modal-body"><div class="cp-history-panel"><div class="cp-history-tabs" id="manager-tabs"><button>类别</button></div><div class="cp-history-list" id="manager-list"><div class="cp-history-management-row" data-selected="true" id="manager-row"><button class="cp-history-select-row" aria-pressed="true" id="manager-select"><span class="cp-history-select-label" id="manager-label">生成内容</span></button></div></div></div></div></div>
</div></div>`);

// All altered selectors are ordinary classes/attributes, so these can be
// compared by matching actual fixture elements and CSS specificity + priority.
// Retain generic rules in the same stylesheet as potential competing rules.
function specificity(selector) {
  let count = [0, 0, 0];
  const add = v => count = count.map((n, i) => n + v[i]);
  const rank = (a,b) => a[0]-b[0] || a[1]-b[1] || a[2]-b[2];
  selector = selector.replace(/\[[^\]]*\]/g, () => {count[1]++;return "";});
  // Functional pseudos take the greatest argument specificity, except :where.
  while (true) {
    const m = selector.match(/:(is|where|not|has)\(([^()]*)\)/);
    if (!m) break;
    if (m[1] !== "where") add(postcss.list.comma(m[2]).map(specificity).sort(rank).at(-1));
    selector = selector.replace(m[0], " ");
  }
  selector = selector.replace(/#[\w-]+/g, () => {count[0]++;return "";});
  selector = selector.replace(/\.[\w-]+/g, () => {count[1]++;return "";});
  selector = selector.replace(/::[\w-]+/g, () => {count[2]++;return "";});
  selector = selector.replace(/:[\w-]+(?:\([^)]*\))?/g, () => {count[1]++;return "";});
  count[2] += selector.split(/[\s>+~]+/).filter(s => /^[a-z]/i.test(s)).length;
  return count;
}
const rank = (a,b) => a.important-b.important || a.spec[0]-b.spec[0] || a.spec[1]-b.spec[1] || a.spec[2]-b.spec[2] || a.order-b.order;
const clean = v => v.replace(/\s*,\s*/g,",").replace(/\s+/g," ").trim();
const elements = [...dom.window.document.querySelectorAll("[id]")];
function collect(root) {
  const ast = postcss.parse(fs.readFileSync(path.join(root,"styles/checkphone.css"),"utf8"));
  const winners = new Map(elements.map(el => [el.id, new Map()]));
  let order = 0;
  ast.walkRules(rule => {
    if (rule.parent.type !== "root") return; // edited rules are unconditional
    for (const s of postcss.list.comma(rule.selector)) {
      if (s.includes("::") || /:(?:active|focus|hover|visited|checked)\b/.test(s)) continue;
      let matched;
      try {matched = elements.filter(el => el.matches(s));} catch {continue;}
      if (!matched.length) continue;
      const spec = specificity(s);
      for (const n of rule.nodes) {
        if (n.type !== "decl") continue;
        const candidate = { value:clean(n.value), important:Number(!!n.important),spec,order:++order };
        for (const el of matched) {
          const map = winners.get(el.id);
          if (!map.has(n.prop) || rank(candidate,map.get(n.prop)) > 0) map.set(n.prop,candidate);
        }
      }
    }
  });
  return {ast,winners};
}
const { ast, winners } = collect(source);
const value = (id, prop) => winners.get(id).get(prop)?.value;
const expected = [
  ["notes-list","background","#f2f2f7"],["notes-detail","background","#f2f2f7"],
  ["list-toolbar","background","#f2f2f7"],["detail-toolbar","background","#fff"],
  ["detail-scroll","background","#fff"],["detail-paper","background","#fff"],
  ["list-back","color","#d6a21d"],["list-action","color","#d6a21d"],
  ["detail-actions","color","#d6a21d"],["detail-action","color","#d6a21d"],
  ["list-heading","color","#1c1c1e"],["note-list-surface","background","#fff"],
  ["note-row","background","#fff"],["note-row","min-height","82px"],
  ["note-meta","display","flex"],["note-meta","gap","8px"],["note-time","color","#aeaeb2"],
  ["row-tag","background","transparent"],["detail-tag","background","transparent"],
  ["detail-tag","padding","0"],["detail-tag","border-radius","5px"],
  ["row-tag","color","#d6a21d"],["detail-tag","color","#d6a21d"],["detail-pin","color","#d6a21d"],
  ["row-pin","stroke","#d6a21d"],["detail-icon","stroke","#d6a21d"],
  ["detail-bottom","background","#fff"],["detail-bottom","border-top","0"],["detail-bottom","box-shadow","none"],
  ["detail-date","font-variant-numeric","normal"],["detail-date","letter-spacing","normal"],
  ["email-search","height","40px"],["email-name","text-overflow","ellipsis"],
  ["email-time","flex","0 0 auto"],
  ["access-row","align-items","flex-start"],["access-row","padding","8px 10px"],
  ["access-delete","color","rgba(255,255,255,0.45)"],
  ["manager-row","border-radius","0"],["manager-row","background","rgba(128,128,128,.12)"],
  ["manager-tabs","scrollbar-width","none"],["manager-tabs","overflow-x","auto"],
  ["manager-list","overflow-y","auto"],["manager-label","overflow-wrap","anywhere"],
  ["manager-select","flex","1"],
];
for(const [id,prop,expectedValue] of expected)assert.equal(value(id,prop),expectedValue,id+" "+prop);
assert.equal(value("access-row","min-height"),undefined);
assert.equal(value("access-label","padding"),undefined);

// No obsolete manager entry override or secondary Notes/email visual pass.
const selectors = [];
ast.walkRules(r => selectors.push(r.selector.replace(/\s+/g," ").trim()));
assert.equal(selectors.filter(s => s === ".cp-email-search-bar").length,1);
assert.equal(selectors.filter(s => s === ".cp-history-entry").length,1);
assert(!selectors.some(s=>s.includes(".cp-history-panel .cp-history-entry") || s.includes('.cp-history-entry[data-focused')));
const noteRules = [];
ast.walkRules(r=>{if(r.selector.trim().startsWith(".cp-notes-") && /^(?:\.cp-notes-(?:native|row-|detail-|back|toolbar-actions))/.test(r.selector.trim()))noteRules.push(r.source.start.line);});
assert(Math.max(...noteRules)-Math.min(...noteRules)<250,"Notes surfaces live in a single contiguous section");

if(process.argv[2]){
 const old=collect(process.argv[2]).winners;let count=0;
 for(const [id,map] of winners){
   if(id.startsWith("access-"))continue;
   const oldMap=old.get(id);
   for(const property of new Set([...map.keys(),...oldMap.keys()])){
     const before=oldMap.get(property)?.value,after=map.get(property)?.value;
     assert.equal(after,before,id+" "+property+" changed");
     count++;
   }
 }
 console.log("PASS before/after matching declaration equivalence:",count,"properties (Access Log intentionally restored)");
}
console.log("PASS consolidated Notes/Email/Access Log/management style contract:",expected.length,"checks");
dom.window.close();
