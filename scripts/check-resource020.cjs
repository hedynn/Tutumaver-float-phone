const fs=require('fs'),vm=require('vm'),ts=require('typescript'),assert=require('assert');
const kv=new Map(),chars=[{id:'a',name:'A'},{id:'b',name:'B'}];let savedDiary=[],memory=[],requestCount=0;
const common={'./native-memory-update':{queueNativeMemoryUpdate(){}},'./kv-db':{kvGet:k=>kv.get(k),kvSet:(k,v)=>kv.set(k,v),registerKvMigration(){}},'./character-storage':{loadCharacters:()=>chars},'./settings-storage':{resolveUserIdentity:()=>({name:'U'}),resolveBinding:()=>({}),loadBindingConfig:()=>({}),loadWorldBooks:()=>[],loadApiConfigs:()=>[]},'./diary-entry-storage':{loadDiaryEntries:()=>savedDiary,saveDiaryEntries:v=>savedDiary=v,deleteDiaryEntry:id=>savedDiary=savedDiary.filter(e=>e.id!==id)},'./moments-storage':{loadMomentPosts:()=>[],loadAllMomentComments:()=>[]},'./memory-storage':{loadMemoryEntries:async()=>memory,deleteMemoryEntries:async ids=>{memory=memory.filter(m=>!ids.includes(m.id))},saveMemoryEntry:async e=>{memory=memory.map(m=>m.id===e.id?e:m)}}};
common['./icity-photo-description']=load('icity-photo-description');
common['./memory-entry-parts']=load('memory-entry-parts');
function load(name,extra={}){const ctx={exports:{},require:p=>{if(p in extra)return extra[p];if(p in common)return common[p];throw Error(p)},console,Date,Math,Set,Map,window:{dispatchEvent(){}},Event:class{},crypto:require('crypto').webcrypto};vm.createContext(ctx);vm.runInContext(ts.transpileModule(fs.readFileSync('lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,ctx);return ctx.exports;}
(async()=>{
const meta=load('memory-event-meta');common['./memory-event-meta']=meta;
const st=load('icity-store');common['./icity-store']=st;
let s=st.loadCity();assert.equal(s.entries.length,0);s.enrolled=['a','b'];st.saveCity(s);s=st.loadCity();assert(s.accounts.some(a=>a.id==='a'));
s.entries.push({id:'city-demo-moon',author:'npc:city-demo-moon',book:'x',text:'demo',createdAt:new Date().toISOString(),selected:[],visibility:'world'});st.saveCity(s);assert.equal(st.loadCity().entries.length,0);
let ex=st.createCityBook(st.loadCity(),'EX','exchange',['a']);assert.deepEqual(Array.from(ex.members),['user','a']);assert.equal(ex.invited.length,0);
st.addCityEntry(st.loadCity(),'a',ex.id,'DELETE_ME','private',[]);const entry=st.cityEntries(st.loadCity()).find(e=>e.text==='DELETE_ME');
memory=[{id:'mixed',metadata:{summarySegments:[{sourceKeys:['diary:'+entry.id],content:'delete diary'},{sourceKeys:['wvs:other'],content:'keep wvs'}]},content:'both'},{id:'only',metadata:{summarySegments:[{sourceKeys:['diary:'+entry.id],content:'remove'}]},content:'remove'}];
await st.removeCityBook(st.loadCity(),ex.id);assert(!st.loadCity().books.some(b=>b.id===ex.id));assert(!st.cityEntries(st.loadCity()).some(e=>e.id===entry.id));assert.equal(memory.length,1);assert.equal(memory[0].content,'keep wvs');
const be=load('bilingual-edit',{'jsonrepair':{jsonrepair:v=>v},'./content-translation':{resolveContentTranslationApiConfig:()=>({})},'./chat-engine':{sendLLMRequest:async()=>{requestCount++;return '{"items":[{"id":0,"text":"translated"}]}'}}});
const input={appId:'diary',beforeOriginal:['original'],beforeChinese:['中文'],original:['original'],chinese:['改中文'],bilingual:true};let result=await be.syncBilingualEdit(input);assert.equal(result.original[0],'translated');assert.equal(requestCount,1);
result=await be.syncBilingualEdit({...input,original:['edited foreign']});assert.equal(requestCount,1);assert.equal(result.original[0],'edited foreign');
result=await be.syncBilingualEdit({...input,chinese:['中文'],original:['changed']});assert.equal(requestCount,2);assert.equal(result.chinese[0],'translated');
result=await be.syncBilingualEdit({...input,bilingual:false,original:['中文正文']});assert.equal(requestCount,2);assert.equal(result.chinese[0],'中文正文');
// Generation, date scoping and atomic failures are exercised in check-icity-backfill.cjs.
const history=load('icity-history',Object.fromEntries(['memory-projection-retention','content-quantity','calendar-storage','worldline-storage','character-world-storage','short-term-assembler','icity-history-policy','icity-engine','settings-storage'].map(k=>['./'+k,{}])));
const w=history.cityHistoryWindow(new Date(2026,10,6,12));assert.equal(w.from,'2026-10-07');assert.equal(w.to,'2026-11-05');assert.throws(()=>history.validCityHistoricalTime('2026-11-06T00:00:00',w));assert.throws(()=>history.validCityHistoricalTime('2026-10-06T23:59:00',w));
console.log('PASS iCity migration, private book deletion, scoped memory cleanup, bilingual edits and history date bounds');
})().catch(e=>{console.error(e);process.exit(1)});
