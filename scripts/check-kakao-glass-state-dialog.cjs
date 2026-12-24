// Real React + Chromium layout/scroll test; no network, user data or API calls.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const {build}=require('esbuild');
const {chromium}=require('playwright');
const chromeBin=process.env.CHROME_BIN || (fs.existsSync(chromium.executablePath()) ? chromium.executablePath() : fs.existsSync('/usr/lib/chromium/chromium') ? '/usr/lib/chromium/chromium' : '');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const mod={exports:{}};
new Function('module','exports','require',ts.transpileModule(read('components/chat/message-bubble.tsx'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(mod,mod.exports,id=>id==='@/lib/rich-message-parser'?{isInvisibleOrWhitespaceOnly:s=>!s.trim()}: /^react(?:-dom)?(?:\/|$)/.test(id)?require(id):{});
const own=mod.exports.chatStatusHasOwnSurface;
for(const text of ['普通状态栏\n心情=平静','普通<br>状态','**心情**=平静','`<div style="color:red">sample</div>`','```text\n<div>示例</div>\n```'])assert.equal(own(text),false,text);
for(const text of ['<div style="background:red">自定义</div>','<style>.card{color:red}</style>\n<section>卡片</section>','```html\n<div>卡片</div>\n```','前面正文\n```html\n<div>卡片</div>\n```','<status class="custom">自定义</status>'])assert.equal(own(text),true,text);
const entry=`
import React,{useRef} from 'react';import {createRoot} from 'react-dom/client';
import {ChatStateTrigger} from './components/chat/chat-state-dialog';
import {CustomStatusFrame} from './components/chat/custom-status-frame';
const viewport = new EventTarget(); Object.assign(viewport,{offsetTop:0,height:852});
Object.defineProperty(window,'visualViewport',{value:viewport,configurable:true});
window.setViewport=(offsetTop,height)=>{Object.assign(viewport,{offsetTop,height});viewport.dispatchEvent(new Event('resize'));viewport.dispatchEvent(new Event('scroll'));};
const app=createRoot(document.querySelector('#app'));
function Fixture({kind='',offline=false,stale=false,scale=1,width=393,tall=false,format='own'}){
 const host=useRef(null);
 const content=()=>format==='thought'?<div className="chat-thought-card"><div className="chat-thought-tape-left"/><p id="inner" style={{height:tall?1100:130}}>思绪</p></div>:
  <div className="chat-status-bare" data-chat-status-surface={format==='plain'?'plain':'own'}>{format==='iframe'?<CustomStatusFrame html={'<div style="height:'+(tall?1150:140)+'px;background:#fafafa;border-radius:12px">测试自定义内容</div>'} raw="测试状态栏"/>:<div id="inner" style={{height:tall?1100:130,background:format==='own'?'#fefefe':'transparent',borderRadius:12,boxShadow:format==='own'?'0 2px 6px #0002':'none'}}>真实测试内容</div>}</div>;
 return <div className="chat-app"><div id="room" ref={host} className="chat-room-wrapper page-shell" data-chat-kakao-skin={kind||undefined} data-ii-kkt-style={stale?'glass':undefined} data-offline-mode={offline?'true':'false'} style={{position:'relative',width,height:852,transform:'scale('+scale+')',transformOrigin:'top left',overflow:'hidden',background:'#fff'}}>
 <header data-ui="header" className="page-header" style={{height:104}}>页眉</header>
 <div className="page-body" style={{position:'absolute',top:0,bottom:0}}><ChatStateTrigger container={host} renderCard={content}>{(open,expanded)=><button id="open" aria-expanded={expanded} onClick={open} style={{position:'absolute',top:160,left:20}}>查看心声</button>}</ChatStateTrigger></div>
 <div className="chat-input-bar chat-room-main-pane" data-ui="input" style={{height:66,bottom:10}}>输入栏</div></div></div>;
}
window.renderCase=props=>app.render(<Fixture {...props}/>);
`;
function near(a,b,tolerance=1.2){assert(Math.abs(a-b)<=tolerance,`${a} vs ${b}`)}
(async()=>{
 const built=await build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'mock-back',setup(b){b.onResolve({filter:/^@\/lib\/back-navigation$/},()=>({path:'fake',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function useAppBack(){}'}));}}]});
 if(!chromeBin){console.log('SKIP real Chromium layout: browser binary unavailable; run check-kakao-glass-state-dialog-dom.cjs for mounted regression');return;}
 const browser=await chromium.launch({executablePath:chromeBin,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:393,height:852},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await page.route(/^https?:\/\//,r=>r.abort());
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;} :root{--c-panel:#fff;--c-text:#222;--c-overlay:rgba(0,0,0,.35);--app-text-scale:1;--safe-area-top:48px;--safe-area-bottom:34px}</style><div id="app"></div>');
  await page.addStyleTag({content:read('styles/chat.css')});
  await page.addScriptTag({content:built.outputFiles[0].text});
  const state=async props=>{await page.evaluate(p=>window.renderCase(p),props);await page.waitForTimeout(45);};
  const open=async()=>{if(!await page.locator('.chat-state-dialog').count())await page.locator('#open').click();await page.locator('.chat-state-dialog').waitFor();await page.waitForTimeout(40);};
  const measure=()=>page.evaluate(()=>{const q=s=>document.querySelector(s),r=e=>{const x=e.getBoundingClientRect();return {top:x.top,left:x.left,bottom:x.bottom,right:x.right,height:x.height,width:x.width}};const s=e=>getComputedStyle(e);const dialog=q('.chat-state-dialog'),mask=q('.chat-state-dialog-mask'),back=q('.chat-state-dialog-backdrop'),status=q('.chat-status-bare');return {room:r(q('#room')),header:r(q('header')),footer:r(q('[data-ui=input]')),mask:r(mask),back:r(back),dialog:r(dialog),maskBg:s(mask).backgroundColor,backBg:s(back).backgroundColor,dialogBg:s(dialog).backgroundColor,dialogShadow:s(dialog).boxShadow,dialogPad:s(dialog).paddingTop,statusBg:status?s(status).backgroundColor:null,statusPad:status?s(status).paddingTop:null,safeTop:parseFloat(s(mask).paddingTop),safeBottom:parseFloat(s(mask).paddingBottom),scroll:dialog.scrollHeight,client:dialog.clientHeight,zMask:s(mask).zIndex,zHeader:s(q('header')).zIndex,zFooter:s(q('[data-ui=input]')).zIndex};});
  for(const [kind,offline,stale] of [['',false,true],['flat',false,false],['glass',true,false]]){
   await state({kind,offline,stale});await open();const m=await measure();near(m.mask.top,m.header.bottom);near(m.mask.bottom,m.footer.top);assert.equal(m.backBg,'rgba(0, 0, 0, 0)');assert.equal(m.maskBg,'rgba(0, 0, 0, 0.35)');assert.equal(m.dialogBg,'rgb(255, 255, 255)');assert.equal(m.dialogPad,'16px');
  }
  // Live switch existing mounted portal without replacing the message/dialog.
  await state({kind:'glass'});let m=await measure();near(m.mask.top,m.room.top);near(m.mask.bottom,m.room.bottom);near(m.back.height,m.room.height);assert.equal(m.backBg,'rgba(0, 0, 0, 0.24)');assert.equal(m.maskBg,'rgba(0, 0, 0, 0)');assert.equal(m.dialogBg,'rgba(0, 0, 0, 0)');assert.equal(m.dialogShadow,'none');assert.equal(m.dialogPad,'8px');assert.equal(m.statusBg,'rgba(0, 0, 0, 0)');assert.equal(m.statusPad,'0px');assert.equal(m.safeTop,48);assert.equal(m.safeBottom,34);near((m.dialog.top+m.dialog.bottom)/2,(m.mask.top+m.safeTop+m.mask.bottom-m.safeBottom)/2);assert(+m.zMask>+m.zHeader&&+m.zMask>+m.zFooter);
  await page.locator('#inner').click();assert.equal(await page.locator('.chat-state-dialog').count(),1,'content tap remains open');
  await page.mouse.click(5,20);assert.equal(await page.locator('.chat-state-dialog').count(),0,'top bar is covered and tap outside closes');
  for(const width of [320,393]){
   await page.setViewportSize({width,height:852});await state({kind:'glass',width,tall:true,format:'own'});await open();m=await measure();assert(m.dialog.width<=width-24+1);assert(m.dialog.height<=m.mask.height-m.safeTop-m.safeBottom+1);assert(m.dialog.top>=m.mask.top+m.safeTop-1);assert(m.dialog.bottom<=m.mask.bottom-m.safeBottom+1);assert(m.scroll>m.client);await page.locator('.chat-state-dialog').evaluate(el=>el.scrollTop=el.scrollHeight);assert(await page.locator('.chat-state-dialog').evaluate(el=>el.scrollTop)>0);await page.mouse.click(5,840);assert.equal(await page.locator('.chat-state-dialog').count(),0,'footer tap closes');
  }
  await state({kind:'glass',format:'iframe',tall:true});await open();await page.waitForFunction(()=>document.querySelector('iframe')?.getBoundingClientRect().height>1000);m=await measure();assert(m.scroll>m.client);assert.equal(m.statusBg,'rgba(0, 0, 0, 0)');assert.equal(m.dialogBg,'rgba(0, 0, 0, 0)');await page.locator('.chat-state-dialog').evaluate(el=>el.scrollTop=el.scrollHeight);assert(await page.locator('.chat-state-dialog').evaluate(el=>el.scrollTop)>0);await page.mouse.click(5,20);
  await state({kind:'glass',format:'plain'});await open();m=await measure();assert.equal(m.statusBg,'rgb(255, 255, 255)');assert.equal(m.statusPad,'14px');assert.equal(m.dialogBg,'rgba(0, 0, 0, 0)');
  await state({kind:'glass',format:'thought'});m=await measure();assert.equal(m.dialogBg,'rgba(0, 0, 0, 0)');assert.match(await page.locator('.chat-thought-card').evaluate(el=>getComputedStyle(el).backgroundImage),/gradient/);
  await state({kind:'glass',scale:.8,format:'own',tall:true});await page.evaluate(()=>window.setViewport(80,410));await page.waitForTimeout(45);m=await measure();near(m.mask.top,80);near(m.mask.bottom,490);near(m.back.height,m.room.height);assert(m.dialog.bottom<=490+1);assert(m.scroll>m.client);
  await page.evaluate(()=>window.setViewport(0,852));await page.waitForTimeout(45);m=await measure();near(m.mask.top,m.room.top);near(m.mask.bottom,m.room.bottom);
  await state({kind:'flat',scale:.8});m=await measure();near(m.mask.top,m.header.bottom);near(m.mask.bottom,m.footer.top);assert.equal(m.dialogPad,'16px');assert.equal(m.backBg,'rgba(0, 0, 0, 0)');
  console.log('PASS real Chromium React portal, full glass dim, native/flat/stale/offline, 320/393 width, iframe growth and long scrolling, tap outside, keyboard viewport and scale, plain/own/thought surfaces');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
