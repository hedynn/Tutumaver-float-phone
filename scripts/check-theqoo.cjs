const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),data=new Map();
function load(file,mocks={}){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;const req=id=>{if(id in mocks)return mocks[id];if(id.endsWith('kv-db'))return {kvGet:k=>data.get(k),kvSet:(k,v)=>data.set(k,v),registerKvMigration(){}};if(id.endsWith('worldline-event-time'))return {worldlineTimeLabel:e=>e.occurredAt};return require(id)};vm.runInNewContext(code,{module:m,exports:m.exports,require:req,fetch:async()=>({ok:false}),Date,Math,Set,Map,AbortController,setTimeout,clearTimeout,console});return m.exports;}
function extract(file,name,mocks){const source=fs.readFileSync(path.join(root,file),'utf8');const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name.text===name);const code=ts.transpileModule(fn.getText(ast).replace(/^export /,''),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const c={...mocks,Date,Math,Set,Intl};vm.runInNewContext(code,c);return c[name];}
(async()=>{
const prefs=load('lib/theqoo-prompt-settings.ts');assert(prefs.loadTheqooPrompt().includes('日常'));prefs.saveTheqooPrompt('自己的论坛风格');assert.equal(prefs.loadTheqooPrompt(),'自己的论坛风格');prefs.saveTheqooPrompt('');assert.equal(prefs.loadTheqooPrompt(),prefs.DEFAULT_THEQOO_PROMPT);
const world=load('lib/worldline-storage.ts');const now=new Date().toISOString();const w={id:'w',name:'测试',archive:[],events:[{title:'私密秘密',detail:'不能出现',visibility:'private',occurredAt:now},{title:'未来秘密',visibility:'public',occurredAt:'2099-01-01',detail:'未来内容'}],progressHistory:[{text:'更早'}, {text:'完全无词重叠的前情'}, {text:'当前状态'}]};let ctx=world.theqooWorldlineContext(w);assert(ctx.includes('完全无词重叠的前情'));assert(ctx.includes('当前状态'));assert(!ctx.includes('私密秘密'));assert(!ctx.includes('未来秘密'));
const material=load('lib/theqoo-materials.ts');const books=[{name:'作品',entries:[{comment:'早期作品',key:'A,电影',content:'A在早期作品中的蓝色雨伞细节',disable:false,constant:false},{comment:'禁用',key:'A',content:'禁用秘密',disable:true},{comment:'基础',content:'基础常识',constant:true,disable:false},{comment:'陌生旧事',key:'B',content:'B的旧事',disable:false}]}];const c=material.forumMaterialCandidates(books,'A 电影',()=>1);assert(c.some(e=>e.label.includes('早期作品')));assert(!c.some(e=>e.content.includes('禁用秘密')));assert(!c.some(e=>e.content.includes('B的旧事')));const sampled=material.forumMaterialCandidates(books,'',()=>0);assert(sampled.some(e=>e.content==='B的旧事'));assert(material.forumMaterialText(c,[],20).length<=20);
const publicItem={date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date()),title:'公开节目',visibility:'public'};const privateItem={...publicItem,title:'秘密约会',visibility:'private'};const schedule=extract('lib/theqoo-engine.ts','scheduleContext',{loadCharacters:()=>[{id:'A',name:'艺人',timeZone:'Asia/Seoul'}],loadOwnerCalendarPlans:(t,id)=>id==='A'?[{items:[publicItem,privateItem,...Array.from({length:50},(_,i)=>({...publicItem,title:'节目'+i}))]}]:[],isPublicCalendarItem:i=>i.visibility==='public',schedulePublicContentSuffix:()=> '解锁后正文',loadWeverseState:()=>({communities:[{id:'c',name:'艺人',memberCharacterIds:['A']}],schedules:[{...publicItem,communityId:'c',memberCharacterIds:['A'],startsAt:Date.now()}]}),calendarPublicClues:()=>[]});assert.equal(schedule({includeCalendar:false,includeWeverseSchedule:false}),'');ctx=schedule({includeCalendar:true,includeWeverseSchedule:true});assert(ctx.length<=2200);assert(!ctx.includes('秘密约会'));assert.equal(ctx.split('公开节目').length-1,1);
let calls=0;
const fakeApi={id:'api',apiKey:'test'};
const engine=load('lib/theqoo-engine.ts',{
 './theqoo-prompt-settings':prefs,
 './theqoo-materials':material,
 './social-publication':{},
 './content-quantity':{contentQuantity:key=>({min:1,max:key==='forumHot'?2:8}),quantityPrompt:r=>String(r.max)},
 './worldline-storage':{worldlineContextForApp:()=> '当前和前情'},
 './schedule-public-content':{schedulePublicContentSuffix:()=>''},
 './calendar-public-clues':{calendarPublicClues:()=>[]},
 './calendar-master':{isPublicCalendarItem:()=>false},
 './theqoo-storage':{theqooPostLanguage:()=> 'zh'},
 './social-worldbook-bindings':{boundSocialWorldBooks:()=>books,migrateSocialWorldBooks(){}},
 './settings-storage':{loadApiConfigs:()=>[fakeApi],loadBindingConfig:()=>({}),loadPresets:()=>[{id:'p',builtIn:true}],resolveBinding:()=>({apiConfigId:'api'})},
 './calendar-storage':{loadOwnerCalendarPlans:()=>[]},
 './character-storage':{loadCharacters:()=>[]},
 './social-post-time':{refreshPostTimes:(n,now)=>Array.from({length:n},()=>now),refreshCommentTimes:(at,n)=>Array.from({length:n},()=>at)},
 './chat-engine':{sendLLMRequest:async(_api,_preset,m)=>{calls++;const prompt=m[0].content;assert(prompt.includes('蓝色雨伞'));assert(!prompt.includes('禁用秘密'));assert(!prompt.includes('B的旧事'));const count=12;return JSON.stringify({posts:Array.from({length:count},(_,i)=>({title:'题'+calls+i,body:'普通网友生活内容',topicKey:'题'+calls+i,category:i<3?'HOT':'생활',comments:Array.from({length:10},()=>({text:'自然评论'}))}))});}},
});
const output=await engine.generateTheqooPosts([], 'A 电影',{includeCalendar:false,includeWeverseSchedule:false},false,[],'ja');assert.equal(calls,1);assert.equal(output.length,10);assert.equal(output.filter(p=>p.category==='HOT').length,2);
console.log('PASS forum preferences; previous-state continuity; private/future exclusion; retrieval beyond keyword-only activation; disabled entries; optional old candidates; one request with selected material and category limits; schedule switches/dedup/budget');
})().catch(e=>{console.error(e);process.exitCode=1});
