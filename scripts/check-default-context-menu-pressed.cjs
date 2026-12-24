// Real shared React menu, actual CSS selectors/cascade (JSDOM, not measured device pixels).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),postcss=require('postcss'),React=require('react'),{JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
function load(file){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(m,m.exports,require);return m.exports;}
const {ChatContextMenuSurface,ChatContextMenuRow,ChatContextMenuButton}=load('components/chat/chat-context-menu-surface.tsx');
const {BUILTIN_CHAT_CSS_SCHEMES:skins}=load('lib/builtin-chat-css.ts'),{scopeSessionCSS}=load('lib/css-scoper.ts');
const menuRules=[];
postcss.parse(read('styles/chat.css')).walkRules(r=>{if(r.parent.type==='root'&&r.selector.includes('.ctx-menu'))menuRules.push(r);});
const props=selector=>Object.fromEntries(menuRules.find(r=>r.selector===selector).nodes.filter(n=>n.type==='decl').map(d=>[d.prop,d.value]));
assert.deepEqual(props('.ctx-menu .ctx-menu-btn:active'),{background:'var(--ctx-menu-pressed, #00000012)','border-radius':'0'});
assert.equal(props('.ctx-menu')['border-radius'],'10px');
assert.equal(props('.ctx-menu > .flex + .flex')['border-top'],'.5px solid var(--ctx-menu-line, #0003)');
assert.equal(props('.ctx-menu .ctx-menu-btn:not(:last-of-type)')['border-right'],'.5px solid var(--ctx-menu-line, #0003)');
assert.equal(props('.ctx-menu .ctx-menu-btn-danger').color,'#ff3b30');
assert.equal(props('.ctx-menu .ctx-menu-triangle')['clip-path'],'path("M0 0 H22 C16 0 14 7 11 7 S6 0 0 0 Z")');
// Replace only :active in the fixture; JSDOM cannot hold a pointer pseudo-state.
const fixtureCss=menuRules.map(r=>r.toString()).join('\n').replaceAll(':active','[data-fixture-active]');
const dom=new JSDOM('<style>'+fixtureCss+'</style><div id="app"></div>',{url:'https://fixture.invalid/',pretendToBeVisual:true});const win=dom.window,doc=win.document;
for(const k of ['window','document','HTMLElement','Element','Event','MouseEvent','CustomEvent','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])global[k]=['getComputedStyle','requestAnimationFrame','cancelAnimationFrame'].includes(k)?win[k].bind(win):win[k];
global.IS_REACT_ACT_ENVIRONMENT=true;
const app=require('react-dom/client').createRoot(doc.getElementById('app')),h=React.createElement;
let clicks=0;
function row(labels){return h(ChatContextMenuRow,{},labels.map((text,i)=>h(ChatContextMenuButton,{key:i,danger:text.startsWith('删除'),disabled:text==='禁用',onClick:()=>clicks++},text)));}
function Menu({kind='native',theme='light',surface='chat',below=false,custom=false}){
 const attrs={className:'chat-room-wrapper session-fixture','data-chat-kakao-skin':kind==='native'?undefined:kind,'data-offline-mode':'false'};
 const direct=surface==='reading'||surface==='annotation';
 let menu;
 if(direct)menu=h('div',{className:'ctx-menu '+(surface==='reading'?'chat-floating-ctx-menu reading-chat-context-menu flex':'reading-annotation-menu')},['复制','编辑','删除'].map((text,i)=>h('button',{key:i,className:'ctx-menu-btn'+(i===2?' ctx-menu-btn-danger':'')},text)),surface==='reading'&&h('div',{'data-menu-triangle':'',className:'ctx-menu-triangle'}));
 else if(surface==='story')menu=h('div',{className:'story-ctx-menu ctx-menu chat-floating-ctx-menu flex flex-col'},row(['复制','编辑','重试']),row(['删除','删除以下']),h('div',{'data-menu-triangle':'',className:'ctx-menu-triangle story-ctx-triangle'}));
 else menu=h(ChatContextMenuSurface,{dataRole:'assistant',className:surface==='call'?'call039-native-chat-menu':'',ariaLabel:'测试长按菜单'},row(['复制','编辑回复','重回本段']),surface!=='single'&&row(['引用','多选','删除','删除以下']),surface==='three'&&row(['插件选项','禁用']));
 return h('div',surface==='story'?{'data-story-theme':theme==='dark'?'night':'paper'}:{className:'chat-app','data-chat-theme':theme},h('div',attrs,menu));
}
const style=e=>win.getComputedStyle(e),query=s=>doc.querySelector(s),corner=(el,key)=>style(el)[key],setActive=(el)=>{doc.querySelectorAll('[data-fixture-active]').forEach(x=>x.removeAttribute('data-fixture-active'));el.setAttribute('data-fixture-active','');};
const hasInherit=(el,key)=>['inherit','10px'].includes(corner(el,key));
const set=(props)=>React.act(()=>app.render(h(Menu,props)));
const rowTest=(rows)=>{
 const shell=query('.ctx-menu');assert.equal(style(shell).borderRadius,'10px');assert.notEqual(style(shell).overflow,'hidden','arrow host cannot clip its tail');
 const first=rows[0],last=rows.at(-1);
 assert.equal(style(first).overflow,'hidden');assert.equal(style(last).overflow,'hidden');
 for(const k of ['borderTopLeftRadius','borderTopRightRadius'])assert(hasInherit(first,k),k+' top edge');
 for(const k of ['borderBottomLeftRadius','borderBottomRightRadius'])assert(hasInherit(last,k),k+' bottom edge');
 if(rows.length>1){assert(!hasInherit(first,'borderBottomLeftRadius'));assert(!hasInherit(last,'borderTopLeftRadius'));}
 if(rows.length===3)assert.notEqual(style(rows[1]).overflow,'hidden','interior row unchanged');
 for(const button of [...shell.querySelectorAll('button')]){setActive(button);assert.equal(parseFloat(style(button).borderRadius),0,'active cell itself is square');}
 const triangle=shell.querySelector('[data-menu-triangle]');assert(triangle);assert.equal(style(triangle).bottom,'-7px');shell.setAttribute('data-below','');assert.equal(style(triangle).top,'-7px');shell.removeAttribute('data-below');
};
// Built-in skins use actual scoped CSS. Verify that no skin rule declares a
// conflicting geometry/color on these menu nodes, including broader selectors.
const skinGeometry=new Set(['border-radius','border-top-left-radius','border-top-right-radius','border-bottom-left-radius','border-bottom-right-radius','overflow','overflow-x','overflow-y','background','background-color']);
for(const scheme of skins){const kind=scheme.id.endsWith('group')?'flat':'glass';set({kind,surface:'chat'});const shell=query('.ctx-menu');setActive(shell.querySelectorAll('button')[1]);const scoped=scopeSessionCSS(scheme.css,'.session-fixture');let matched=[];
 postcss.parse(scoped).walkRules(rule=>{
  if(!rule.nodes.some(d=>d.type==='decl'&&skinGeometry.has(d.prop)))return;
  const test=rule.selector.replaceAll(':active','[data-fixture-active]');
  for(const el of [shell,...shell.querySelectorAll('.flex,.ctx-menu-btn,.ctx-menu-triangle')]){try{if(el.matches(test))matched.push(rule.selector);}catch{}}
 });
 assert.deepEqual(matched,[],'built-in '+kind+' has no geometry override on the context menu');
}
for(const theme of ['light','dark']){
 for(const kind of ['native','flat','glass']){set({kind,theme});const rows=[...doc.querySelectorAll('.ctx-menu > .flex')];rowTest(rows);const shell=query('.ctx-menu');assert.equal(style(shell).getPropertyValue('--ctx-menu-pressed'),theme==='dark'?'#ffffff20':'');}
 for(const surface of ['story','call','single','three']){set({theme,surface});rowTest([...doc.querySelectorAll('.ctx-menu > .flex')]);const shell=query('.ctx-menu');assert.equal(style(shell).getPropertyValue('--ctx-menu-pressed'),theme==='dark'?'#ffffff20':'');}
 for(const surface of ['reading','annotation']){set({theme,surface});const shell=query('.ctx-menu'),buttons=[...shell.querySelectorAll('button')];
  setActive(buttons[1]);assert.equal(parseFloat(style(buttons[1]).borderRadius),0);
  if(surface==='reading'){assert.notEqual(style(shell).overflow,'hidden');setActive(buttons[0]);assert(hasInherit(buttons[0],'borderTopLeftRadius'));assert(!hasInherit(buttons[0],'borderTopRightRadius'));setActive(buttons[2]);assert(hasInherit(buttons[2],'borderBottomRightRadius'));assert(!hasInherit(buttons[2],'borderBottomLeftRadius'));}
  else assert.equal(style(shell).overflow,'hidden','a no-arrow menu can clip its own shell');
 }
}
// Standard user CSS retains normal cascade and can choose another active style.
set({kind:'glass'});const userCss=doc.createElement('style');userCss.textContent='.session-fixture .ctx-menu{border-radius:14px}.session-fixture .ctx-menu .ctx-menu-btn[data-fixture-active]{border-radius:5px}';doc.head.appendChild(userCss);const active=query('.ctx-menu > .flex > button:nth-child(2)');setActive(active);assert.equal(style(query('.ctx-menu')).borderRadius,'14px');assert.equal(style(active).borderRadius,'5px');userCss.remove();
set({surface:'three'});const before=clicks;React.act(()=>query('.ctx-menu button').click());assert.equal(clicks,before+1);const disabled=[...doc.querySelectorAll('.ctx-menu button')].find(x=>x.disabled);React.act(()=>disabled.click());assert.equal(clicks,before+1);
assert.match(read('components/story/story-app-base.tsx'),/className="story-ctx-menu ctx-menu chat-floating-ctx-menu flex flex-col"/);
assert.match(read('components/chat/call039-transcript.tsx'),/<ChatContextMenuSurface/);
assert.match(read('components/reading/reading-viewer.tsx'),/className="ctx-menu chat-floating-ctx-menu reading-chat-context-menu flex/);
assert.match(read('components/reading/reading-pdf-viewer.tsx'),/className = "ctx-menu reading-annotation-menu"/);
React.act(()=>app.unmount());win.close();
console.log('PASS actual shared React default active context menu square cells, outer row/arrow clipping, day/night native & Kakao, Story/Call/Reading, custom overrides and click/disabled');
