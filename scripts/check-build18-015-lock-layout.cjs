const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const clock=read('components/phone-lock-clock.tsx'),css=read('components/phone-lock.css'),theme=read('components/phone-theme-app.tsx'),chat=read('components/chat/global-chat-info-settings.tsx'),settings=read('components/chat/phone-lock-settings.tsx');
assert(theme.indexOf('Lock Screen</h3>')<theme.indexOf('System Settings</h3>'));assert(theme.includes('<PhoneLockSettings standalone/>'));assert(!chat.includes('PhoneLockSettings'));
assert(settings.includes('clockStretch')&&settings.includes('clockOffsetY')&&settings.includes('clockStretch:100,clockOffsetY:0'));
assert(css.includes(':has(.lock-music-wrap) .phone-lock-clock[data-clock-custom=true] time'));
const out={};vm.runInNewContext(ts.transpileModule(clock,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports:out,require:id=>id==='react'?{useEffect:()=>{},useRef:()=>({current:null}),useState:v=>[v,()=>{}]}:id==='react/jsx-runtime'?{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})}:{formatPhoneLockDate:()=>'',lockClockFont:()=>'',lockClockWeight:()=>600}});
const walk=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(walk)];
const render=config=>out.PhoneLockClock({clock:new Date(2026,0,1,18,16),config});
let normal=render({});assert.equal(normal.props['data-clock-custom'],'true');assert.equal(walk(normal).find(x=>x.type==='svg').props.preserveAspectRatio,'none');assert.equal(walk(normal).find(x=>x.type==='svg').props.viewBox,'-180 58 360 87');
let tall=render({clockStretch:250,clockOffsetY:45});assert.equal(tall.props['data-clock-custom'],'true');assert.equal(tall.props.style['--lock-clock-offset'],'45px');assert.equal(walk(tall).find(x=>x.type==='svg').props.preserveAspectRatio,'none');assert.equal(walk(tall).filter(x=>x.type==='text').map(x=>x.props.children).join(''),'18:16');
let bounded=render({clockStretch:999,clockOffsetY:999});assert.equal(bounded.props.style['--lock-clock-offset'],'120px');assert.equal(bounded.props.style['--lock-clock-ratio'],360/(87*4.5));
console.log('PASS lock layout: top anchored viewbox, vertical stretch, bounds, digits, and settings migration. Visual check still required.');

assert.equal(walk(normal).find(x=>x.type==='svg').props.viewBox,walk(tall).find(x=>x.type==='svg').props.viewBox);assert.equal(walk(normal).filter(x=>x.type==='text').length,1);assert.equal(walk(normal).find(x=>x.type==='text').props.fill,'#fff');assert(clock.includes('actualBoundingBoxAscent'));assert(settings.includes('lock-style-group'));assert(!settings.includes('lock-wallpaper-reset'));assert.equal(walk(normal).find(x=>x.props?.className==='phone-lock-date').props.children,walk(tall).find(x=>x.props?.className==='phone-lock-date').props.children);

const globalClock=render({clockFollowGlobalFont:true});assert.equal(globalClock.props["data-clock-font"],"global");assert.equal(normal.props["data-clock-font"],"apple");assert.equal(globalClock.props.style["--lock-clock-family"],"var(--app-font-family,system-ui,sans-serif)");assert.equal(globalClock.props.style["--lock-clock-ratio"],normal.props.style["--lock-clock-ratio"]);assert(settings.includes("clockFollowGlobalFont:v"));assert(css.includes('[data-clock-font="global"] svg text'));
