const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),{JSDOM}=require('jsdom');
const dom=new JSDOM('<div id="root"></div>',{url:'https://recents-test.invalid',pretendToBeVisual:true});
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
let removed=[],opened=0,closed=0,desktopTaps=0;
function preview(){const node=document.createElement('div');node.setAttribute('data-recent-frozen','');node.style.setProperty('visibility','visible','important');const child=document.createElement('div');child.textContent='页面底部内容';child.style.setProperty('visibility','visible','important');node.append(child);return {node,width:400,scrolls:[]};}
function Harness(){
 const [apps,setApps]=React.useState([{id:'theme',preview:preview()},{id:'music',preview:preview()}]);
 const [show,setShow]=React.useState(true);
 return React.createElement('div',{onClick:()=>desktopTaps++},
  React.createElement('button',{id:'desktop-app'},'桌面应用'),
  show&&React.createElement(DesktopRecents,{apps,label:()=> '主题',renderIcon:()=> '图标',onOpen:()=>opened++,onClose:()=>{closed++;setShow(false);},onRemove:id=>{removed.push(id);setApps(a=>a.filter(x=>x.id!==id));}})
 );
}
const root=createRoot(document.getElementById('root'));
const event=(el,type,x,y)=>React.act(()=>el.dispatchEvent(new window.MouseEvent(type,{bubbles:true,button:0,detail:type==="click"?1:0,clientX:x,clientY:y})));
async function settle(){await React.act(async()=>new Promise(r=>setTimeout(r,270)));}
(async()=>{try{
 React.act(()=>root.render(React.createElement(Harness)));
 const first=document.querySelector('.recent-slot[data-recent-id=theme]');
 const second=document.querySelector('.recent-slot[data-recent-id=music]');
 const shot=first.querySelector('.recent-shot');
 const lift=()=>first.firstElementChild.style.transform;
 const distance=()=>Number(first.style.transform.match(/calc\(-50% \+ (-?[.\d]+)px\)/)[1])/(400*.78);
 const tick=()=>React.act(async()=>new Promise(r=>setTimeout(r,20)));
 const assertSinglePreview=()=>{
  assert.equal(document.querySelectorAll('[data-recent-frozen]').length,2);
  assert.equal(document.querySelector('.recent-slot[data-recent-id=theme]'),first);
  assert(!document.querySelector('.recent-drag-ghost, .recent-transition-ghost'));
 };
 event(shot,'pointerdown',200,300);event(shot,'pointermove',200,270);
 assert.match(lift(),/translate3d\(0,-[.\d]+px,0\)/);
 assertSinglePreview();
 event(shot,'pointerup',200,270);
 assert.equal(lift(),'');assert.deepEqual(removed,[]);
 event(shot,'pointerdown',200,300);event(shot,'pointermove',338,299);await tick();
 assert(distance()>0);
 event(shot,'pointercancel',338,299);await settle();
 assert.equal(distance(),0);assert(first.hasAttribute('data-front'));
 event(shot,'pointerdown',200,300);event(shot,'pointermove',338,299);await tick();event(shot,'pointerup',338,299);
 await React.act(async()=>new Promise(r=>setTimeout(r,35)));
 const inFlight=Number(distance());
 assert(inFlight>0&&inFlight<1,'release interpolates through the in-flight position');
 event(shot,'pointerdown',200,300);event(shot,'pointermove',216,300);await tick();
 assert(Math.abs(Number(distance())-inFlight-.0625)<.01,'drag resumes from the visible position');
 event(shot,'pointercancel',216,300);await settle();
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
 event(otherShot,'click',200,300);
 assert.equal(opened,1);
 event(otherShot,'pointerdown',200,300);event(otherShot,'pointermove',200,180);event(otherShot,'pointerup',200,180);
 await settle();
 assert.deepEqual(removed,['theme','music']);
 assert.equal(document.querySelector('.desktop-recents').textContent,'');
 assert.equal(document.querySelectorAll('.desktop-recents button, .desktop-recents svg').length,0);
 const stage=document.querySelector('.recent-strip');
 event(stage,'pointerdown',200,300);event(stage,'pointerup',200,300);
 assert.equal(closed,1);
 const desktopApp=document.querySelector('#desktop-app');
 event(desktopApp,'click',200,300);
 assert.equal(desktopTaps,0,'the synthesized click must be consumed before reaching the desktop');
 event(desktopApp,'pointerdown',200,300);event(desktopApp,'pointerup',200,300);event(desktopApp,'click',200,300);
 assert.equal(desktopTaps,1,'the next independent tap still opens the desktop app');
 React.act(()=>root.render(null));
 React.act(()=>root.render(React.createElement(Harness)));
 const blank=document.querySelector('.recent-strip');
 event(blank,'pointerdown',0,300);event(blank,'pointerup',0,300);
 const nextApp=document.querySelector('#desktop-app');
 event(nextApp,'pointerdown',200,300);event(nextApp,'pointerup',200,300);event(nextApp,'click',200,300);
 assert.equal(desktopTaps,2,'a second tap works even when the first touch produced no compatibility click');
 console.log('PASS desktop recents: continuous drag, single-card dismiss, and click consumed before returning to desktop.');
 }finally{React.act(()=>root.unmount());dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
