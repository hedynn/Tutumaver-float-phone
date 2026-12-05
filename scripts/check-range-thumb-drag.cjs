const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),ts=require('typescript');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
const dom=new JSDOM('<div id="root"></div>',{url:'https://test.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
const React=require('react'),{createRoot}=require('react-dom/client');
const box={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(process.cwd()+'/lib/range-thumb-drag.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:99}}).outputText,box);
let changes=0;function App(){const [v,setV]=React.useState(50);return React.createElement('input',{type:'range',min:0,max:100,step:5,value:v,onChange:e=>{changes++;setV(Number(e.target.value))}})}
const root=createRoot(document.getElementById('root'));React.act(()=>root.render(React.createElement(App)));const input=document.querySelector('input');input.getBoundingClientRect=()=>({left:0,top:0,width:200,height:24,right:200,bottom:24});Object.defineProperty(input,'offsetWidth',{value:200});
const computed=window.getComputedStyle.bind(window);window.getComputedStyle=(el)=>computed(el);
const cleanup=box.exports.installRangeThumbDrag(document);
function pointer(type,x,y=12,id=1){const e=new window.MouseEvent(type,{clientX:x,clientY:y,button:0,bubbles:true,cancelable:true});Object.defineProperties(e,{pointerId:{value:id},isPrimary:{value:true}});React.act(()=>input.dispatchEvent(e));return e;}
assert(pointer('pointerdown',180).defaultPrevented);pointer('pointermove',195);pointer('pointerup',195);assert.equal(input.value,'50');assert.equal(changes,0,'track never seeks');
pointer('pointerdown',100);assert.equal(input.value,'50','pressing thumb does not seek');pointer('pointermove',136.4);assert.equal(input.value,'70');assert.equal(changes,1,'controlled React onChange receives drag');pointer('pointerup',136.4);
pointer('pointerdown',136.4);pointer('pointermove',138,40);pointer('pointerup',138,40);assert.equal(input.value,'70','vertical swipe does not adjust');
pointer('pointerdown',136.4);pointer('pointermove',90,12,2);assert.equal(input.value,'70','other pointer ignored');pointer('pointercancel',136.4);pointer('pointermove',90);assert.equal(input.value,'70');
const key=new window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true});input.dispatchEvent(key);assert(!key.defaultPrevented,'keyboard retained');
pointer('pointerdown',136.4);pointer('pointermove',999);pointer('pointerup',999);assert.equal(input.value,'100');
input.style.direction='rtl';pointer('pointerdown',9);pointer('pointermove',45.4);pointer('pointerup',45.4);assert.equal(input.value,'80','RTL drag follows direction');
cleanup();assert(!pointer('pointerdown',180).defaultPrevented,'cleanup removes listeners');React.act(()=>root.unmount());
console.log('PASS track tap/drag blocked; thumb press stable; controlled React drag + step/clamp; vertical swipe; multitouch; cancel; keyboard; RTL; cleanup');
