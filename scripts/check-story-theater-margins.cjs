// Real renderer/CSS regression: built-in text and custom canvas must use different margins.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const fixture = `
import React from 'react';
import { StoryHtmlRenderer } from './components/ui/story-html-renderer';
import { STORY_DEFAULT_THEATER_SCHEME, STORY_DEFAULT_FURRY_THEATER_SCHEME, STORY_DEFAULT_THEATER_RENDER, STORY_DEFAULT_STATUS_RENDER } from './lib/story-storage';
const custom = '<main style="background:#111;color:white;padding:8px"><b>{{d1}}</b></main>';
const longshot = '<!--RHR-FOLD:theater-->\\n\\x60\\x60\\x60html\\n<html><body>独立正则卡</body></html>\\n\\x60\\x60\\x60\\n<!--/RHR-FOLD-->';
const fold = (kind, raw) => '<!--RHR-FOLD:' + kind + '-->\\n' + raw + '\\n<!--/RHR-FOLD-->';
const base = '普通正文不应被改变。\\n\\n' + fold('story_status','时间｜今天') + '\\n\\n' + fold('think','思维折叠内容');
export const variants = ['default', 'furry', 'custom', 'modified', 'plain', 'none', 'longshot', 'othercaller'];
export function Case({kind}) {
 const html=kind==='default'?STORY_DEFAULT_THEATER_SCHEME.renderHtml:kind==='furry'?STORY_DEFAULT_FURRY_THEATER_SCHEME.renderHtml:kind==='modified'?STORY_DEFAULT_THEATER_RENDER.replace('padding:2px 0','padding:2px 8px'):kind==='plain'?'':custom;
 const content=base+(kind==='none'?'':kind==='longshot'?'\\n\\n'+longshot:'\\n\\n'+fold('story_theater',kind==='custom'||kind==='othercaller'?'d1=弹幕样例':'这是普通小剧场正文。'));
 return <div className="story-stage"><div className="story-stage-inner"><div className="story-row" data-role="assistant"><div className="story-bubble-wrap"><div className="story-bubble">
   <StoryHtmlRenderer content={content} messageId="m1" statusRenderHtml={STORY_DEFAULT_STATUS_RENDER} theaterRenderHtml={html} {...(kind==='othercaller'?{}:{theaterCanvasFullWidth:html!==STORY_DEFAULT_THEATER_RENDER})}/>
 </div></div></div></div></div>;
}
`;
const bundle = (suffix, platform) => buildSync({
 stdin: { contents: fixture+suffix, resolveDir: root, loader:'tsx' },
 platform,bundle:true,write:false,format:platform==='node'?'cjs':'iife',jsx:'automatic',
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[], // actual component, no mock renderer; browser network is blocked below
}).outputFiles[0].text;
const code = bundle(`import {renderToStaticMarkup} from 'react-dom/server'; export const markup=kind=>renderToStaticMarkup(<Case kind={kind}/>);`, 'node');
const m = {exports:{}};
new Function('module','exports','require',code)(m,m.exports,require);
for (const kind of m.exports.variants) {
 const wide = /data-custom-theater=""/.test(m.exports.markup(kind));
 assert.equal(wide,['custom','modified','othercaller'].includes(kind),kind+' marker');
}
assert.match(read('components/story/story-app-base.tsx'),/theaterCanvasFullWidth=\{(?:activeTheaterRenderHtml|tailRender\.theaterRenderHtml) !== STORY_DEFAULT_THEATER_RENDER\}/,'Story app supplies exact template identity');
console.log('PASS Story theater actual renderer markup marker: default/furry/native/LongShot vs custom/modified/default-caller');
const { chromium } = require('playwright');
const chromeBin = process.env.CHROME_BIN || [chromium.executablePath(),'/usr/lib/chromium/chromium'].find(p=>fs.existsSync(p));
// Verify the real CSS cascade on the actual renderer markup, even when no
// graphical browser binary is installed. JSDOM does not provide layout;
// the dimensions here are box-model arithmetic, not measured geometry.
const { JSDOM } = require('jsdom');
for (const width of [320,393,430]) for (const kind of m.exports.variants) {
 const dom = new JSDOM('<!doctype html><style>'+read('styles/story.css')+'</style><div style="width:'+width+'px">'+m.exports.markup(kind)+'</div>');
 try {
  const d=dom.window.document, q=s=>d.querySelector(s), css=s=>dom.window.getComputedStyle(q(s));
  const rootCss=css('.story-richtext'), statusCss=css('.story-fold-block[data-fold-tag="状态栏"]>.story-fold-block__content');
  const wide=['custom','modified','othercaller'].includes(kind);
  const sum=(v)=>parseFloat(v)||0;
  const logical=(style,property,physical)=>sum(style[property]||style[physical]);
  const rootLeft=logical(rootCss,'marginInline','marginLeft')+logical(rootCss,'paddingInline','paddingLeft');
  const regular=logical(statusCss,'paddingInline','paddingLeft');
  assert.equal(rootLeft,0,'prose and all other fold margins unchanged '+kind);
  assert.equal(regular,6,'regular fold padding');
  const theater=q('.story-fold-block[data-fold-tag="小剧场"]>.story-fold-block__content');
  if(theater) {
    const theaterCss=dom.window.getComputedStyle(theater);
    const inset=logical(theaterCss,'marginInline','marginLeft')+logical(theaterCss,'paddingInline','paddingLeft');
    assert.equal(inset,wide?-14:6,kind);
    // Paper side 14 px + reading padding 22 px; content starts at x=36.
    const textWidth=width-2*(14+22+inset);
    assert.equal(textWidth,wide?width-44:width-84);
  }
 } finally {dom.window.close();}
}
console.log('PASS actual renderer markup + production CSS computed margins 320/393/430: default 6px, custom -14px, prose and other folds unchanged');
if (!chromeBin) { console.log('SKIP Story theater measured browser geometry: Chromium binary unavailable'); process.exit(0); }
const browserCode = bundle(`import {createRoot} from 'react-dom/client'; const app=createRoot(document.querySelector('#app')); window.renderCase=kind=>app.render(<Case key={kind} kind={kind}/>);`, 'browser');
const near=(a,b,n=1)=>assert(Math.abs(a-b)<=n,`${a} vs ${b}`);
(async()=>{
 const browser = await chromium.launch({executablePath:chromeBin,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({viewport:{width:393,height:852},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await page.route(/^https?:\/\//,r=>r.abort());
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>*,*::before,*::after{box-sizing:border-box}body{margin:0;padding:0}</style><div id="app"></div>');
  await page.addStyleTag({content:read('styles/story.css')});
  await page.addScriptTag({content:browserCode});
  const measure=()=>page.evaluate(()=>{ const q=s=>document.querySelector(s), bounds=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}}, fold=label=>q('.story-fold-block[data-fold-tag="'+label+'"]>.story-fold-block__content'); const theater = fold('小剧场'), status=fold('状态栏'), thinking=fold('think'), frame=theater?.querySelector('iframe'), statusFrame=status.querySelector('iframe'), s=theater&&getComputedStyle(theater); return {body:bounds(q('.story-richtext>p')),statusContent:bounds(status),statusFrame:bounds(statusFrame),thinking:bounds(thinking),frame:frame?bounds(frame):null,pad:s?.paddingInlineStart,margin:s?.marginInlineStart,wide:q('.story-richtext').hasAttribute('data-custom-theater'),scrollX:document.documentElement.scrollWidth,viewport:innerWidth};});
  for(const width of [320,393,430]){
   await page.setViewportSize({width,height:852});
   let defaultBox;
   for(const kind of ['default','furry','custom','modified','plain','none','longshot','othercaller']){
    await page.evaluate(k=>window.renderCase(k),kind);
    await page.locator('.story-richtext').waitFor();
    await page.waitForTimeout(40);
    await page.evaluate(()=>document.querySelectorAll('.story-fold-block').forEach(d=>d.open=true));
    await page.locator('iframe[title="剧情状态栏"]').waitFor();
    if(!['plain','none','longshot'].includes(kind)) await page.locator('iframe[title="剧情小剧场"]').waitFor();
    const m=await measure();
    const wide=['custom','modified','othercaller'].includes(kind);
    assert.equal(m.wide,wide,kind); assert(m.scrollX<=m.viewport,'no horizontal overflow');
    if(kind==='default'){
      defaultBox=m; assert.equal(m.pad,'6px');assert.equal(m.margin,'0px');near(m.frame.left,m.statusFrame.left);near(m.frame.right,m.statusFrame.right);
    } else {
      for(const key of ['body','statusContent','statusFrame','thinking'])for(const prop of ['left','right','width'])near(m[key][prop],defaultBox[key][prop]);
      if(m.frame&&wide){
        assert.equal(m.pad,'0px');assert.equal(m.margin,'-14px');near(m.frame.left,defaultBox.frame.left-20);near(m.frame.right,defaultBox.frame.right+20);
      } else if(m.frame){assert.equal(m.pad,'6px');assert.equal(m.margin,'0px');near(m.frame.left,m.statusFrame.left);near(m.frame.right,m.statusFrame.right);}
    }
   }
   console.log('PASS Story theater real Chromium geometry',width,'px: default/status aligned, unchanged prose and thinking, custom 40px wider');
  }
 } finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
