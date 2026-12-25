// Use the real iOS viewport hook, actual built-in plugin and both emitted CSS selectors.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');
const postcss = require('postcss');
const root = path.join(__dirname, '..');
function load(file, mocks = {}) {
  const m = { exports: {} };
  new Function('require', 'module', 'exports', ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(name => mocks[name] || require(name), m, m.exports);
  return m.exports;
}
const dom = new JSDOM('<div id="app"></div>', {pretendToBeVisual:true, url:'https://fixture.invalid'});
const {window: win} = dom;
for (const key of ['window','document','Element','HTMLElement','HTMLButtonElement','MutationObserver','CustomEvent','Event']) global[key] = win[key];
for (const key of ['getComputedStyle','requestAnimationFrame','cancelAnimationFrame']) global[key] = win[key].bind(win);
global.IS_REACT_ACT_ENVIRONMENT = true;
const {createRoot} = require('react-dom/client');
let ios = true;
const {useOnlineChatKeyboardInset} = load('components/chat/use-online-chat-keyboard-inset.ts', {'@/lib/download-utils':{isIOSBrowser:()=>ios}});
const {BUILTIN_KAKAO_PLUGIN_CODE} = load('lib/builtin-chat-plugin.ts');
const {BUILTIN_CHAT_CSS_SCHEMES} = load('lib/builtin-chat-css.ts');
const {scopeSessionCSS} = load('lib/css-scoper.ts');
const pluginModule = {exports:{}};
new Function('module','exports',ts.transpileModule(BUILTIN_KAKAO_PLUGIN_CODE,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(pluginModule, pluginModule.exports);
const stop = pluginModule.exports.default.setup({ui:{toast(){}}});
const viewport = new win.EventTarget();
Object.assign(viewport, {height:844, scale:1});
win.visualViewport = viewport;
Object.defineProperty(win,'innerHeight',{value:844,configurable:true});
const settle = async () => { for(let n=0;n<4;n++) await new Promise(r=>win.requestAnimationFrame(r)); };
const resize = async height => { viewport.height=height; viewport.dispatchEvent(new win.Event('resize')); await settle(); };
let room, input, sticker, trigger, send, clicks;
function Fixture({skin, group, generating=false, director=false}) {
  const ref=React.useRef(null);
  useOnlineChatKeyboardInset(ref, !group, skin !== 'native');
  return React.createElement('div',{className:'chat-app'}, React.createElement('div',{
    ref:el=>{ref.current=room=el;}, className:'chat-room-wrapper session-test',
    style:skin==='native'?{}:{'--ii-kkt-chat-header':'1','--ii-kkt-flat-quote':skin==='flat'?'1':'0'},
  }, React.createElement('div',{className:'chat-input-bar', 'data-ui':'input'},
    React.createElement('textarea',{className:'chat-input-textarea', ref:el=>input=el}),
    React.createElement('div',{className:'chat-input-actions'},
      React.createElement('button',{},'offline'), React.createElement('button',{},'emoji'),
      React.createElement('button',{ref:el=>sticker=el,disabled:director,onClick:()=>clicks.sticker++},'sticker'),
      React.createElement('button',{},'plus'),
      React.createElement('button',{'aria-label':generating?'停止本轮生成':'发送',ref:el=>send=el,onClick:()=>clicks.send++},'send'),
      !generating&&React.createElement('button',{title:director?'用这条导演指令生成下一轮':'触发 AI 主动回复',ref:el=>trigger=el,onClick:()=>clicks.trigger++},'trigger')
    )), React.createElement('input',{id:'other'})));
}
const app = createRoot(document.querySelector('#app'));
const displayRules = Object.fromEntries(BUILTIN_CHAT_CSS_SCHEMES.map(s=>{
  const kind=s.id.endsWith('group')?'flat':'glass';
  const selectors=[];
  postcss.parse(scopeSessionCSS(s.css,'.session-test')).walkRules(rule=>{
    if(rule.selector.includes('data-ii-kkt-generating') && rule.nodes.some(n=>n.prop==='display' && n.value==='inline-grid'))
      selectors.push(rule.selector);
  });
  return [kind,selectors];
}));
const action=(skin, expected)=>{
  const buttons=[...room.querySelectorAll('.chat-input-actions > button[data-ii-kkt-role]')];
  const shown=buttons.filter(b=>displayRules[skin].some(sel=>b.matches(sel))).map(b=>b.dataset.iiKktRole);
  assert.deepEqual(shown,[expected],skin+' expected '+expected);
};
const press=(button)=>{const event=new win.MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0});button.dispatchEvent(event);return event.defaultPrevented;};
(async()=>{
  let checks=0;
  for(const skin of ['flat','glass']) for(const group of [false,true]) {
    clicks={sticker:0,trigger:0,send:0};
    viewport.height=844;
    React.act(()=>app.render(React.createElement(Fixture,{key:skin+group,skin,group}))); await settle();
    action(skin,'trigger'); checks++;
    trigger.click(); assert.equal(clicks.trigger,1);
    input.focus(); await settle(); action(skin,'trigger'); // focus alone is not keyboard geometry
    await resize(530); action(skin,'sticker');
    assert.equal(room.hasAttribute('data-online-keyboard-open'),!group);
    input.value='有草稿'; await settle(); action(skin,'sticker');
    // iPhone can hide the keyboard with the textarea still focused; keep the draft and show send.
    await resize(844); action(skin,'trigger'); assert.equal(input.value,'有草稿'); assert.equal(document.activeElement,input);
    assert(press(trigger)); trigger.click(); assert.equal(clicks.trigger,2);
    await resize(530); action(skin,'sticker');
    assert(press(sticker),'sticker click must survive focus before dispatch'); sticker.click();
    assert.equal(clicks.sticker,1); assert.notEqual(document.activeElement,input);
    await settle(); action(skin,'sticker'); // keyboard still animating shut
    await resize(844); action(skin,'trigger');
    input.focus(); await resize(530); action(skin,'sticker');
    document.querySelector('#other').focus(); await settle(); action(skin,'trigger');
    await resize(844);
    // Stop remains visible even with the keyboard open; director button recognized when restored.
    React.act(()=>app.render(React.createElement(Fixture,{key:skin+group,skin,group,generating:true}))); await settle();
    action(skin,'send'); input.focus(); await resize(530); action(skin,'send'); send.click(); assert.equal(clicks.send,1);
    React.act(()=>app.render(React.createElement(Fixture,{key:skin+group,skin,group,director:true}))); await settle();
    action(skin,'trigger'); assert(sticker.disabled); trigger.click(); assert.equal(clicks.trigger,3); await resize(844); action(skin,'trigger');
    checks+=14;
  }
  // No skin: plugin does not alter controls; group has no viewport observer.
  React.act(()=>app.render(React.createElement(Fixture,{key:'native',skin:'native',group:true}))); await settle();
  assert.equal(room.querySelector('[data-ii-kkt-ready]'),null); assert.equal(room.hasAttribute('data-chat-composer-keyboard-state'),false);
  assert.equal(press(sticker),false);
  // Other viewport-capable platforms: hardware focus alone is not a soft keyboard.
  ios=false;
  React.act(()=>app.render(React.createElement(Fixture,{key:'desktop',skin:'flat',group:false}))); await settle();
  action('flat','trigger'); input.focus(); await settle(); action('flat','trigger');
  input.value='draft'; await resize(530); action('flat','sticker');
  assert.equal(room.hasAttribute('data-online-keyboard-open'),false);
  await resize(844); action('flat','trigger'); assert.equal(document.activeElement,input);
  input.blur(); await settle(); action('flat','trigger');
  // A browser without visualViewport still has the legacy focus fallback.
  win.visualViewport=undefined;
  React.act(()=>app.render(React.createElement(Fixture,{key:'fallback',skin:'glass',group:false}))); await settle();
  action('glass','trigger'); input.focus(); await settle(); action('glass','sticker');
  input.blur(); await settle(); action('glass','trigger');
  stop(); assert.equal(room.querySelector('[data-ii-kkt-ready]'),null);
  console.log('PASS Kakao composer: '+checks+' keyboard/skin checks, native isolation, desktop/Android geometry and fallback, click dispatch and cleanup');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{React.act(()=>app.unmount());dom.window.close();});
