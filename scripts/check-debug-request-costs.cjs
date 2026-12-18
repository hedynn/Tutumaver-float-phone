// No live API requests. Execute production stores/helpers with mocked transport and time.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(path,mocks={},extra={}){
 const exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,
 {exports,require:id=>{if(id in mocks)return mocks[id];throw Error(`Unmocked ${path}: ${id}`);},console,URL,AbortController,Event,DOMException,TextEncoder,crypto:globalThis.crypto,...extra});
 return exports;
}
const catalog=load('lib/debug-request-catalog.ts');
const store=load('lib/debug-store.ts',{'./debug-request-catalog':catalog,'./token-counter':{estimateTokens:t=>Math.ceil(t.length/3)}});
const snap=(id,appId='weverse',operation='generateWeverseLiveOpening')=>({id,appId,operation,timestamp:new Date().toISOString(),requestKind:'completion',provider:'Mock',providerKind:'openai',model:'test',messages:[{role:'user',content:'actual request'}]});
async function history(){
 const preview=snap('preview');store.setDebugPromptSnapshot(preview);
 assert.equal(store.getDebugRequestCounts().total,0,'Preview must not count as an API call');
 const first=snap('first');store.beginDebugTokenRound(first);store.beginDebugTokenRound(first);
 assert.equal(store.getDebugRequestCounts().total,1,'One request ID cannot count twice');
 store.failDebugTokenRound(first.id);assert.equal(store.getDebugTokenRounds()[0].status,'failed');
 store.beginDebugTokenRound(snap('retry'));assert.equal(store.getDebugRequestCounts().total,2,'Real retry counts separately');
 for(let n=0;n<90;n++)store.beginDebugTokenRound(snap('bulk'+n,'checkphone_browser','generateCheckPhoneBrowser'));
 assert.equal(store.getDebugTokenRounds().length,80);assert.equal(store.getDebugRequestCounts().total,92);
 assert.equal(store.getDebugRequestCounts().byApp.checkphone,90);
 const source=snap('city','diary');source.appTags=['icity'];assert.equal(catalog.debugRequestApp(source),'icity');
 const translated=snap('translate','content_translation','translation');translated.appTags=['ytb','translation'];
 assert(catalog.debugRequestMatchesApp(translated,'ytb'));assert(catalog.debugRequestMatchesApp(translated,'content_translation'));
 for(const [id]of catalog.DEBUG_REQUEST_APPS)assert.equal(catalog.debugRequestApp(snap('id',id)),id);
 for(const id of ['vn','cocreate'])assert.equal(catalog.debugRequestApp(snap('id',id)),'other');
 assert.equal(catalog.debugRequestApp(snap('g','group_chat')),'chat');
 console.log('PASS request history: previews uncounted, duplicate IDs ignored, retries counted, 80-record bound, cumulative app/task totals, every catalog app and translation source grouping');
}
async function embeddings(){
 let calls=0,now=1000,fail=false,release;
 const clock=class extends Date{static now(){return now;}};
 const config={provider:'OpenAI',defaultModel:'text-embedding-3-small',apiKey:'test',baseUrl:'https://mock.invalid'};
 const api=load('lib/memory-embedding.ts',{'./api-helpers':{determineBaseUrl:()=>config.baseUrl,buildRequestHeaders:()=>({})},'./debug-store':store},
 {Date:clock,window:{},fetch:async()=>{calls++;if(release)await release;if(fail)throw Error('offline');return {ok:true,json:async()=>({data:[{embedding:[1,2,3]}],usage:{prompt_tokens:2,total_tokens:2}})};}});
 const records=[{id:'x',content:'hello',createdAt:'2026-12-05'}];
 await api.searchMemories('hello',records,config,5);assert.equal(calls,0,'No stored vectors means zero embedding calls');
 let resolve;release=new Promise(r=>{resolve=r;});
 const a=api.generateEmbedding('same',config),b=api.generateEmbedding('same',config);await Promise.resolve();assert.equal(calls,1);
 resolve();await Promise.all([a,b]);release=null;await api.generateEmbedding('same',config);assert.equal(calls,1);
 await api.generateEmbedding('different',config);assert.equal(calls,2);
 now+=300001;await api.generateEmbedding('same',config);assert.equal(calls,3);
 fail=true;assert.equal(await api.generateEmbedding('bad',config),null);assert.equal(calls,4);
 assert.equal(await api.generateEmbedding('bad',config),null);assert.equal(calls,4,'Failure cooldown must stop repeated transport');
 await assert.rejects(()=>api.generateEmbedding('bad',config,{throwOnError:true}),/offline/);
 now+=60001;fail=false;await api.generateEmbedding('bad',config);assert.equal(calls,5);
 console.log('PASS embedding costs: empty-vector library makes no request, identical in-flight calls share, cached success, distinct input, TTL expiry, failure cooldown and explicit error propagation');
}
async function translations(){
 let requests=0,broken=false;
 const helper=load('lib/content-translation.ts',{
  jsonrepair:require('jsonrepair'),'./bilingual-text':{splitBilingualText:()=>null},
  './settings-storage':{loadApiConfigs:()=>[{id:'api'}],loadBindingConfig:()=>({}),resolveBinding:()=>({apiConfigId:'api'})},
  './chat-engine':{sendLLMRequest:async(config,preset,messages,regex,meta,options)=>{
    requests++;assert.equal(options.appId,'content_translation');assert.equal(options.appTags[0],'ytb');
    const texts=JSON.parse(messages[1].content).texts;
    return JSON.stringify({texts:broken?[]:texts.map(t=>'中文 '+t)});
  }},
 });
 const native=['已经是中文','', '  ','你好！😊'];assert.deepEqual(Array.from(await helper.translateContentTexts(native,'ytb')),native);assert.equal(requests,0);
 const texts=Array.from({length:60},(_,i)=>'hello '+i);const input=[...texts,texts[0],'已经是中文'];
 const out=await helper.translateContentTexts(input,'ytb');assert.equal(requests,1,'60 short strings must fit in a single bounded batch');
 assert.equal(out.length,input.length);assert.equal(out[0],out[60]);assert.equal(out[61],'已经是中文');
 await helper.translateContentTexts(['中文 Русский'],'ytb');assert.equal(requests,2,'Mixed non-Chinese scripts must not be skipped');
 broken=true;await assert.rejects(()=>helper.translateContentTexts(['new foreign text'],'ytb'),/不完整/);assert.equal(requests,3,'Malformed result must not trigger automatic retries');
 console.log('PASS translation costs: blanks/Chinese unchanged, duplicates restored in order, 60 short items use one request, mixed-language text translated, malformed results fail without retries');
}
async function summaries(){
 const kv=new Map(),runtime=load('lib/memory-runtime.ts',{'./kv-db':{kvGet:k=>kv.get(k),kvSet:(k,v)=>kv.set(k,v),registerDynamicPrefix(){}}});
 let count=1,calls=0,core=0,enabled=true,resolve;
 const saved=[],entry={id:'event',timestamp:'2026-12-05T00:00:00Z',sourceApp:'chat',content:'One committed event'};
 runtime.updateMemoryRunState('char',{baseline:'2026-12-01T00:00:00Z'});
 const pending=new Promise(r=>{resolve=r;});
 const api=load('lib/memory-summarizer.ts',{
 './token-counter':load('lib/token-counter.ts'),
 './memory-runtime':runtime,
 './memory-storage':{loadMemoryConfig:()=>({autoSummarizeEnabled:enabled,autoBuildCoreEnabled:true,summarizationEventInterval:2,maxLongTermEntries:50}),getEventCounter:()=>count,getLastSummarizedTimestamp:()=>null,acknowledgeMemoryEvents:(id,n)=>{count-=n;},loadMemoryEntries:async()=>saved,saveMemoryEntry:async e=>saved.push(e),deleteMemoryEntries:async()=>{},setLastSummarizedTimestamp(){},incrementCoreMemoryCounter(){core++;}},
 './memory-classification':{timelineEntryKey:e=>e.id,isAutomaticMemoryEvent:()=>true,rawCoverageForTimeline:()=>[]},
 './memory-event-meta':{memoryOccurredDay:s=>s.slice(0,10)},'./memory-types':{DEFAULT_SUMMARIZATION_PROMPT:'{{events}}'},
 './settings-storage':{resolveAuxiliaryApiConfig:()=>({})},
 './short-term-assembler':{loadNativeTimeline:()=>[entry],filterTimelineByAllowedSources:rows=>rows,formatTimelineForSummarization:()=>({eventsText:'event',earliest:entry.timestamp,latest:entry.timestamp})},
 './api-helpers':{simpleLLMCall:async()=>{calls++;return pending;}},
 './core-memory-builder':{maybeRunCoreMemoryPipeline:async()=>{}},
 });
 await api.maybeRunSummarization('char','Char');assert.equal(calls,0);
 count=2;enabled=false;await api.maybeRunSummarization('char','Char');assert.equal(calls,0);
 enabled=true;const first=api.maybeRunSummarization('char','Char'),second=api.maybeRunSummarization('char','Char');
 for(let i=0;i<5;i++)await Promise.resolve();assert.equal(calls,1,'Concurrent event notifications must not duplicate a summary');
 resolve({content:JSON.stringify({segments:[{entryIds:['e0'],content:'Facts'}]})});await Promise.all([first,second]);
 assert.equal(saved.length,1);assert.equal(core,1,'Core counter increments without chaining a core API call');
 await api.maybeRunSummarization('char','Char');assert.equal(calls,1,'Successful run cooldown must hold');
 runtime.memoryRunFailed('char','test failure');count=20;await api.maybeRunSummarization('char','Char');assert.equal(calls,1);
 console.log('PASS auto-memory costs: disabled/below-threshold make no call, concurrent notifications share a lock, one batch saves once, core extraction deferred, success and failure cooldowns');
}
async function viewer(){
 const opening=snap('viewer-open','weverse','generateWeverseLiveOpening');opening.characterName='角色A';opening.messages=[{role:'user',content:'Original opening input'}];
 const next=snap('viewer-next','weverse','generateWeverseLiveContinuation');next.characterName='角色B';next.messages=[{role:'user',content:'Actual later input'}];
 store.beginDebugTokenRound(opening);store.beginDebugTokenRound(next);
 const before=store.getDebugRequestCounts().total;
 let cursor=0;const slots=[];
 const react={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=i===0?false:i===1?true:typeof initial==='function'?initial():initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},useRef:value=>({current:value}),useEffect(){},useMemo:fn=>fn(),useCallback:fn=>fn,useSyncExternalStore:(_subscribe,get)=>get()};
 const emptyModule=new Proxy({},{get:()=>()=>[]});
 const mocks=new Proxy({
  react,'react/jsx-runtime':{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})},'lucide-react':{FileText:'icon',Tags:'icon',X:'icon'},
  '@/lib/debug-store':store,'@/lib/debug-request-catalog':catalog,
  '@/components/debug-prompt-registry':load('components/debug-prompt-registry.ts'),
  '@/lib/floating-dock-store':{getFloatingDockState:()=>({}),subscribeFloatingDockState(){}},
  '@/lib/checkphone-config':{CHECKPHONE_APP_SPECS:[]},
 },{has:()=>true,get:(o,key)=>o[key]||emptyModule});
 const mod=load('components/debug-prompt-panel.tsx',mocks,{window:{}});
 let tree;const render=()=>{cursor=0;tree=mod.DebugPromptPanel();};
 const nodes=node=>!node||typeof node!=='object'?[]:[node,...[node.props?.children].flat(Infinity).flatMap(nodes)];
 const button=text=>nodes(tree).find(node=>node.type==='button'&&node.props.children===text);
 const select=label=>nodes(tree).find(node=>node.type==='select'&&node.props['aria-label']===label);
 render();assert(button('WVS')&&button('YouTube')&&button('LYSN')&&button('记忆'));
 button('WVS').props.onClick();render();assert(select('生成位置'));assert(select('请求角色'));
 assert(nodes(tree).some(node=>node.props?.children==='Actual later input'));
 select('生成位置').props.onChange({target:{value:'generateWeverseLiveOpening'}});render();
 assert(nodes(tree).some(node=>node.props?.children==='Original opening input'));
 assert(!nodes(tree).some(node=>node.props?.children==='Actual later input'));
 button('YouTube').props.onClick();render();assert(!button('配置预览'),'New apps must not pretend a simulated preview is the sent request');
 assert.equal(store.getDebugRequestCounts().total,before,'Browsing categories/locations must issue zero API calls');
 console.log('PASS viewer events: all app categories, task/character/request selectors, original payload selection, no false preview for new apps, zero requests while browsing. Component tree only.');
}
(async()=>{await history();await viewer();await embeddings();await translations();await summaries();})().catch(e=>{console.error(e);process.exitCode=1;});
