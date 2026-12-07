const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),{JSDOM}=require('jsdom');
const dom=new JSDOM('<div id="root"></div>',{url:'https://recents-test.invalid'});
for(const key of ['window','document','HTMLElement','Element','Node'])global[key]=dom.window[key];
global.IS_REACT_ACT_ENVIRONMENT=true;global.ResizeObserver=class{observe(){}disconnect(){}};
window.matchMedia=()=>({matches:false});
HTMLElement.prototype.setPointerCapture=function(){};
Object.defineProperty(HTMLElement.prototype,'offsetWidth',{get:()=>400});
Object.defineProperty(HTMLElement.prototype,'offsetHeight',{get(){return this.classList.contains('desktop-recents')?800:450;}});
Object.defineProperty(HTMLElement.prototype,'clientWidth',{get:()=>300});
HTMLElement.prototype.getBoundingClientRect=function(){return {left:0,top:100,width:400,height:this.offsetHeight,right:400,bottom:100+this.offsetHeight};};
const React=require('react'),{createRoot}=require('react-dom/client');
const code=ts.transpileModule(fs.readFileSync('components/desktop-recents.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
const m={exports:{}};new Function('require','module','exports',code)(require,m,m.exports);const {DesktopRecents}=m.exports;
let removed=[],opened=0;
function preview(){const node=document.createElement('div');node.setAttribute('data-recent-frozen','');node.style.setProperty('visibility','visible','important');const child=document.createElement('div');child.textContent='页面底部内容';child.style.setProperty('visibility','visible','important');node.append(child);return {node,width:400,scrolls:[]};}
function Harness(){const [apps,setApps]=React.useState([{id:'theme',preview:preview()},{id:'music',preview:preview()}]);return React.createElement(DesktopRecents,{apps,label:()=> '主题',renderIcon:()=> '图标',onOpen:()=>opened++,onClose(){},onRemove:id=>{removed.push(id);setApps(a=>a.filter(x=>x.id!==id));}});}
const root=createRoot(document.getElementById('root'));
const event=(el,type,x,y)=>React.act(()=>el.dispatchEvent(new window.MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:y})));
async function settle(){await React.act(async()=>new Promise(r=>setTimeout(r,270)));}
(async()=>{try{
 React.act(()=>root.render(React.createElement(Harness)));
 const first=document.querySelector('.recent-slot[data-recent-id=theme]');
 const second=document.querySelector('.recent-slot[data-recent-id=music]');
 const shot=first.querySelector('.recent-shot');
 const lift=()=>first.style.getPropertyValue('--recent-lift');
 const distance=()=>first.style.getPropertyValue('--recent-ahead');
 const assertSinglePreview=()=>{
  assert.equal(document.querySelectorAll('[data-recent-frozen]').length,2);
  assert.equal(document.querySelector('.recent-slot[data-recent-id=theme]'),first);
  assert(!document.querySelector('.recent-drag-ghost, .recent-transition-ghost'));
 };
 event(shot,'pointerdown',200,300);event(shot,'pointermove',200,270);
 assert(Number.parseFloat(lift())<0);
 assertSinglePreview();
 event(shot,'pointerup',200,270);
 assert.equal(lift(),'');assert.deepEqual(removed,[]);
 event(shot,'pointerdown',200,300);event(shot,'pointermove',338,299);
 assert(Number(distance())>0);
 event(shot,'pointercancel',338,299);
 assert.equal(distance(),'0');assert(first.hasAttribute('data-front'));
 event(shot,'pointerdown',200,300);event(shot,'pointermove',338,299);event(shot,'pointerup',338,299);
 assert(second.hasAttribute('data-front'));assert.deepEqual(removed,[]);assert.equal(opened,0);
 event(shot,'pointerdown',200,300);event(shot,'pointermove',200,180);event(shot,'pointerup',200,180);
 assertSinglePreview();
 await settle();
 assert.deepEqual(removed,['theme']);
 assert.equal(document.querySelectorAll('[data-recent-frozen]').length,1);
 assert(second.hasAttribute('data-front'));
 const otherShot=second.querySelector('.recent-shot');
 event(otherShot,'pointerdown',200,300);event(otherShot,'pointerup',200,300);
 assert.equal(opened,1);
 event(otherShot,'pointerdown',200,300);event(otherShot,'pointermove',200,180);event(otherShot,'pointerup',200,180);
 await settle();
 assert.deepEqual(removed,['theme','music']);
 assert.equal(document.querySelector('.desktop-recents').textContent,'');
 assert.equal(document.querySelectorAll('.desktop-recents button, .desktop-recents svg').length,0);
 console.log('PASS desktop recents: original cards follow both axes, cancellation restores position, dismiss removes one preview, tap reopens.');
 }finally{React.act(()=>root.unmount());dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
