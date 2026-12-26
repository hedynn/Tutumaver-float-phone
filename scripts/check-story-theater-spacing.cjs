// Render-only adaptation of the exact persisted stock HTML. Mount the actual
// StoryTheaterFrame/CustomStatusFrame source and execute only its own stock
// script in a local JSDOM; no custom template execution or API requests.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {buildSync}=require("esbuild");
const {JSDOM}=require("jsdom");
const {outputFiles}=buildSync({stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
  import React from "react";
  import {renderToStaticMarkup} from "react-dom/server";
  import { StoryTheaterFrame } from "./components/story/story-theater-frame";
  export { STORY_DEFAULT_THEATER_RENDER, prepareStoryTheaterDisplayHtml } from "./lib/story-theater-default-render";
  export { STORY_DEFAULT_THEATER_SCHEME, STORY_DEFAULT_FURRY_THEATER_SCHEME, snapshotStoryTailRender } from "./lib/story-storage";
  export function markup(html:string, raw:string, preview=false){
    return renderToStaticMarkup(<StoryTheaterFrame html={html} raw={raw} preview={preview}/>);
  }
`},loader:{".tsx":"tsx"},jsx:"automatic",bundle:true,platform:"node",write:false,format:"cjs"});
const m={exports:{}};new Function("module","require",outputFiles[0].text)(m,require);
const { STORY_DEFAULT_THEATER_RENDER:stock, STORY_DEFAULT_THEATER_SCHEME:defaultScheme, STORY_DEFAULT_FURRY_THEATER_SCHEME:furry,
 prepareStoryTheaterDisplayHtml:adapt, snapshotStoryTailRender, markup }=m.exports;
assert.equal(defaultScheme.renderHtml,stock);assert.equal(furry.renderHtml,stock);
const oldSnapshot=snapshotStoryTailRender({status:null,theater:furry});
assert.equal(oldSnapshot.theater.renderHtml,stock);
const expectedPersisted=`<style>
:root{--text:#3e3934}
@media(prefers-color-scheme:dark){:root{--text:#e7e1d8}}
*{box-sizing:border-box}body{margin:0;background:transparent;color:var(--text);font:13px/1.8 Georgia,"Songti SC",serif}
.theater{padding:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}
</style>
<div id="text" class="theater"></div>
<script>document.getElementById('text').textContent=window.STORY_RAW||''</script>`;
assert.equal(stock,expectedPersisted,"stored default remains byte-identical");
const adapted=adapt(stock);
assert(adapted.includes("font:13px/1.8 Georgia"));
assert(adapted.includes("padding:2px 0;white-space:pre-wrap;overflow-wrap:anywhere"));
assert(adapted.includes(".theater>p{margin:0;font:inherit}.theater>p+p{margin-top:.7em}"));
assert.equal(adapt(stock+" "),stock+" ","even a one-byte custom change is not interpreted as stock");
for(const custom of ["",stock.replace("13px/1.8","15px/1.65"),'<div>{{d1}}</div>',"<div>旧HTML卡片</div><script>window.custom=true</script>"]){
 assert.equal(adapt(custom),custom,"custom code/fields/layout untouched");
}
function mountFrame(html,raw,preview=false){
 const outer=new JSDOM(markup(html,raw,preview));
 const iframe=outer.window.document.querySelector("iframe");
 assert.equal(iframe.getAttribute("sandbox"),"allow-scripts");
 const inner=new JSDOM(iframe.getAttribute("srcdoc"),{runScripts:"dangerously",pretendToBeVisual:true,beforeParse(window){window.requestAnimationFrame=()=>1;window.cancelAnimationFrame=()=>{}}});
 return {outer,inner};
}
const cases=[
 ["一段\n第二行\n\n下一段",["一段\n第二行","下一段"]],
 ["一段\r\n第二行\r\n\r\n下一段",["一段\n第二行","下一段"]],
 ["先说\n \t\n\n\n  新段落",["先说","  新段落"]],
 ["\n一段\n",["\n一段\n"]],
 ["甲\r乙\r\r丙",["甲\n乙","丙"]],
 ["<script>window.poisoned=true</script>\n\n原样保留 <div>字面标签</div>",["<script>window.poisoned=true</script>","原样保留 <div>字面标签</div>"]]
];
for(const [raw,parts] of cases)for(const [template,preview] of [[defaultScheme.renderHtml,false],[oldSnapshot.theater.renderHtml,false],[furry.renderHtml,true]]){
 const {outer,inner}=mountFrame(template,raw,preview);
 const root=inner.window.document.getElementById("text"),paras=[...root.querySelectorAll(":scope>p")];
 assert.deepEqual(paras.map(p=>p.textContent),parts);
 assert.equal(root.querySelector("script,div"),null,"raw remains inert text");
 assert.equal(inner.window.poisoned,undefined);
 assert.equal(inner.window.STORY_RAW,raw,"original raw bytes unchanged");
 const css=inner.window.getComputedStyle(root);
 assert.equal(css.whiteSpace,"pre-wrap");assert.equal(css.paddingTop,"2px");
 assert.equal(inner.window.getComputedStyle(paras[0]).marginTop,"0px");
 if(paras.length>1)assert.equal(inner.window.getComputedStyle(paras[1]).marginTop,"0.7em");
 inner.window.close();outer.window.close();
}
const renderedCustom=markup('<div>{{d1}}</div>','d1=测试弹幕');
assert(!renderedCustom.includes('theater&gt;p+p'));
const src=fs.readFileSync("components/story/story-app-base.tsx","utf8");
assert.match(src,/theaterCanvasFullWidth=\{tailRender.theaterRenderHtml !== STORY_DEFAULT_THEATER_RENDER\}/);
console.log("PASS exact stock/default/furry/snapshot paragraph gap .7em, single newline/CRLF/literal text, true custom unchanged, unchanged font/line height/padding and width marker. No stored template rewrite or browser pixel claim.");
