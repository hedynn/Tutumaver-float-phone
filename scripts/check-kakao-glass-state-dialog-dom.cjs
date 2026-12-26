// Real mounted React portal with synthetic layout rectangles; asserts the exact
// production CSS for the original white shell and glass-only full-room dim, not device pixels.
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript'),postcss=require('postcss'),React=require('react'),{JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
function load(file,imports={}){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(m,m.exports,id=>Object.hasOwn(imports,id)?imports[id]:/^react(?:-dom)?(?:\/|$)/.test(id)?require(id):{});return m.exports;}
const {ChatStateTrigger}=load('components/chat/chat-state-dialog.tsx',{'@/lib/back-navigation':{useAppBack(){}}});
const {CustomStatusFrame}=load('components/chat/custom-status-frame.tsx');
const ast=postcss.parse(read('styles/chat.css')),rules=[];ast.walkRules(r=>{if(r.parent.type==='root'&&r.selector.includes('.chat-state-dialog'))rules.push(r);});
const match=s=>rules.find(r=>r.selector===s),get=s=>Object.fromEntries(match(s).nodes.filter(n=>n.type==='decl').map(n=>[n.prop,n.value]));
const scope='.chat-room-wrapper[data-chat-kakao-skin="glass"][data-offline-mode="false"] > .chat-state-dialog-mask';
const baseMask=get('.chat-room-wrapper > .chat-state-dialog-mask'),baseCard=get('.chat-state-dialog-mask>.chat-state-dialog');
assert.equal(baseMask.padding,'12px 16px');assert.equal(baseMask.background,'var(--c-overlay,rgba(0,0,0,.35))');
assert.deepEqual([baseCard.width,baseCard['max-height'],baseCard.padding,baseCard.background,baseCard['border-radius'],baseCard['box-shadow'],baseCard['overflow-y']],['min(100%,360px)','100%','16px','var(--c-panel,#fff)','16px','0 8px 30px #0002','auto']);
assert.deepEqual(get(scope),{background:'transparent'});
assert.deepEqual(get(scope.replace(/mask$/,'backdrop')),{background:'rgba(0,0,0,.24)',animation:'chatStateMaskIn .16s ease-out'});
assert.equal(rules.filter(r=>r.selector.includes('[data-chat-kakao-skin="glass"]')).length,2,'glass cannot override card geometry or content surfaces');
const dom=new JSDOM('<style>:root{--c-panel:#fff;--c-text:#222;--c-overlay:rgba(0,0,0,.35);--safe-area-top:48px;--safe-area-bottom:34px}'+rules.map(r=>r.toString()).join('\n').replaceAll('var(--c-panel,#fff)','#fff').replaceAll('var(--c-overlay,rgba(0,0,0,.35))','rgba(0,0,0,.35)')+'</style><div id="app"></div>',{pretendToBeVisual:true,url:'https://fixture.invalid'});const win=dom.window,doc=win.document;
for(const key of ['window','document','HTMLElement','Element','MutationObserver','Event','CustomEvent','MessageEvent','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])global[key]=typeof win[key]==='function'&&['getComputedStyle','requestAnimationFrame','cancelAnimationFrame'].includes(key)?win[key].bind(win):win[key];
global.IS_REACT_ACT_ENVIRONMENT=true;
const viewport=new win.EventTarget();Object.assign(viewport,{offsetTop:0,height:852});win.visualViewport=viewport;global.ResizeObserver=class{observe(){}disconnect(){}};
const h=React.createElement,app=require('react-dom/client').createRoot(doc.getElementById('app'));let geom={scale:1,width:393,top:0}, host;
const rect=(x,y,w,height)=>({x,y,left:x,top:y,right:x+w,bottom:y+height,width:w,height});
function Fixture({kind='',offline=false,stale=false,format='own'}){const ref=React.useRef(null);const card=()=>format==='thought'?h('div',{className:'chat-thought-card'},h('p',{id:'inner'},'思绪')):h('div',{className:'chat-status-bare'},format==='iframe'?h(CustomStatusFrame,{html:'<div style="height:1150px">测试自定义</div>',raw:'测试状态'}):h('div',{id:'inner'},'文字'));
 return h('div',{className:'chat-room-wrapper',ref:el=>{ref.current=host=el;if(el){Object.defineProperty(el,'offsetHeight',{value:852,configurable:true});el.getBoundingClientRect=()=>rect(0,geom.top,geom.width*geom.scale,852*geom.scale);}},'data-chat-kakao-skin':kind||undefined,'data-ii-kkt-style':stale?'glass':undefined,'data-offline-mode':offline?'true':'false'},h('header',{'data-ui':'header',ref:el=>{if(el)el.getBoundingClientRect=()=>rect(0,geom.top,geom.width*geom.scale,104*geom.scale)}}),h(ChatStateTrigger,{container:ref,renderCard:card,children:(open,expanded)=>h('button',{id:'open',onClick:open,'aria-expanded':expanded},'心声')}),h('div',{'data-ui':'input',ref:el=>{if(el)el.getBoundingClientRect=()=>rect(0,geom.top+776*geom.scale,geom.width*geom.scale,66*geom.scale)}}));}
const flush=()=>new Promise(r=>win.requestAnimationFrame(()=>win.requestAnimationFrame(r)));
const render=async p=>{React.act(()=>app.render(h(Fixture,p)));await flush();};
const click=el=>React.act(()=>el.dispatchEvent(new win.MouseEvent('click',{bubbles:true})));const select=s=>doc.querySelector(s),mask=()=>select('.chat-state-dialog-mask'),dialog=()=>select('.chat-state-dialog'),back=()=>select('.chat-state-dialog-backdrop');const px=(el,k)=>parseFloat(el.style[k]);
const originalGeometry=()=>{assert.equal(px(mask(),'top'),104);assert.equal(px(mask(),'height'),672);assert.equal(win.getComputedStyle(mask()).zIndex,'65');assert.equal(back().style.zIndex,'64');assert.equal(back().style.inset,'0');assert.equal(win.getComputedStyle(dialog()).paddingTop,'16px');assert.equal(win.getComputedStyle(dialog()).borderRadius,'16px');assert.equal(win.getComputedStyle(dialog()).boxShadow,'0 8px 30px #0002');assert.equal(win.getComputedStyle(dialog()).overflowY,'auto');assert.equal(win.getComputedStyle(dialog()).backgroundColor,'rgb(255, 255, 255)');};
const normal=()=>{originalGeometry();assert.equal(win.getComputedStyle(back()).backgroundColor,'rgba(0, 0, 0, 0)');assert.equal(win.getComputedStyle(mask()).backgroundColor,'rgba(0, 0, 0, 0.35)');};
const glass=()=>{originalGeometry();assert.equal(win.getComputedStyle(back()).backgroundColor,'rgba(0, 0, 0, 0.24)');assert.equal(win.getComputedStyle(mask()).backgroundColor,'rgba(0, 0, 0, 0)');};
(async()=>{try{
 await render({stale:true});click(select('#open'));normal();
 await render({kind:'flat'});normal();await render({kind:'glass',offline:true});normal();await render({kind:'glass'});glass();
 // The same live portal changes only its dim layer; card taps stay open.
 assert.equal(win.getComputedStyle(select('.chat-status-bare')).backgroundColor,'rgba(0, 0, 0, 0)');click(select('#inner'));assert(dialog());click(dialog());assert(dialog());click(mask());assert.equal(dialog(),null);
 click(select('#open'));click(back());assert.equal(dialog(),null);
 await render({kind:'glass',format:'plain'});click(select('#open'));glass();assert.equal(win.getComputedStyle(select('.chat-status-bare')).backgroundColor,'rgba(0, 0, 0, 0)');
 await render({kind:'glass',format:'thought'});assert(select('.chat-thought-card'));glass();
 await render({kind:'glass',format:'iframe'});const frame=select('iframe');assert(frame);assert.match(frame.srcdoc,/height:1150px/);const id=frame.srcdoc.match(/var frameId="([^"]+)"/)[1];React.act(()=>win.dispatchEvent(new win.MessageEvent('message',{source:frame.contentWindow,data:{source:'chat-status-frame',type:'resize',id,height:1150}})));assert.equal(frame.style.height,'1150px');assert.equal(win.getComputedStyle(dialog()).overflowY,'auto');
 for(const width of [320,393]){geom.width=width;geom.scale=.8;geom.top=12;Object.assign(viewport,{offsetTop:80,height:410});viewport.dispatchEvent(new win.Event('resize'));await flush();assert(Math.abs(px(mask(),'top')-104)<.001);assert(Math.abs(px(mask(),'height')-493.5)<.001);assert.equal(back().style.inset,'0');assert.equal(mask().parentElement,host);
 await render({kind:'flat',format:'iframe'});assert(Math.abs(px(mask(),'top')-104)<.001);assert(Math.abs(px(mask(),'height')-493.5)<.001);
 await render({kind:'glass',format:'iframe'});assert(Math.abs(px(mask(),'height')-493.5)<.001);}
 geom.top=0;geom.scale=1;Object.assign(viewport,{offsetTop:0,height:852});viewport.dispatchEvent(new win.Event('scroll'));await flush();glass();await render({kind:'flat',format:'iframe'});normal();
 console.log('PASS mounted React glass status portal: original identical inter-bar/card geometry, white shell, full-room dim only for actual online glass, outside tap, 320/393 scale/keyboard and long custom iframe preserved');
 }finally{React.act(()=>app.unmount());win.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
