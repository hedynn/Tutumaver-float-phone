// Production pipeline, real IndexedDB and state; mocked model only. No network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
global.window={dispatchEvent(){}};global.indexedDB=require('fake-indexeddb').indexedDB;
const values=new Map(),kv={registerKvMigration(){},registerDynamicPrefix(){},kvGet:k=>values.get(k),kvSet:(k,v)=>values.set(k,v)};
let timeline=[],calls=0,response={content:'summary'},inside=()=>{},wait;
const mocks={
 './kv-db':kv,
 './settings-storage':{resolveAuxiliaryApiConfig:()=>({})},
 './api-helpers':{simpleLLMCall:async()=>{calls++;inside();if(wait)await wait;return response;}},
 './short-term-assembler':{filterTimelineByAllowedSources:e=>e,loadNativeTimeline:(_id,opt)=>timeline.filter(e=>!opt?.afterTimestamp||e.timestamp>opt.afterTimestamp),formatTimelineForSummarization:e=>e.length?{eventsText:e.map(e=>e.content).join('\n'),earliest:e[0].timestamp,latest:e.at(-1).timestamp}:null},
};const cache={};
function load(name){if(cache[name])return cache[name];const mod={exports:{}};cache[name]=mod.exports;const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',code)(id=>mocks[id]||load(id.replace(/^\.\//,'')),mod,mod.exports);return cache[name]=mod.exports;}
(async()=>{
 const storage=load('memory-storage'),runtime=load('memory-runtime'),parts=load('memory-entry-parts'),summary=load('memory-summarizer'),core=load('core-memory-builder');
 const entry={id:'split',characterId:'split',type:'long_term',sourceApp:'chat',importance:.8,createdAt:'2026-12-01',updatedAt:'2026-12-01',content:'甲。\n\n🙂한글'.repeat(1200),metadata:{rawCoverage:{raw:'v1'},sourceSessionIds:['session']}};
 const split=await storage.saveMemoryEntry(entry);assert(split.length>3);assert(split.every(e=>e.content.length<=3000));assert.equal(split.map(e=>e.content).join(''),entry.content);assert(split.every(e=>e.metadata.sourceSessionIds[0]==='session'));
 await storage.saveMemoryEntry({...split[0],content:'edited'});assert.equal((await storage.loadMemoryEntries('split')).length,split.length);
 const coreParts=parts.splitMemoryEntry({...entry,type:'core',content:'核'.repeat(11000)});assert.equal(coreParts.length,3);assert(coreParts.every(e=>e.content.length<=5000));
 const segmented={...entry,content:'一'.repeat(4000)+'\n\n'+'二'.repeat(4000),metadata:{summarySegments:[{content:'一'.repeat(4000),entryKeys:['a']},{content:'二'.repeat(4000),entryKeys:['b']}]}};assert.equal(parts.splitMemoryEntry(segmented).map(p=>p.content).join(''),segmented.content);

 // Regression: the old segment-per-card algorithm produced 30 tiny cards for ~8000 characters.
 const texts=Array.from({length:30},(_,i)=>('事件'+String(i).padStart(2,'0')+'：'+ '甲'.repeat(260)));
 const original=texts.join('\n\n');
 const segments=texts.map((content,i)=>({content,sourceKeys:['event:'+i],entryKeys:['key:'+i],rawCoverage:{['raw:'+i]:'v1'},occurredFrom:'2026-11-01',occurredTo:'2026-11-01'}));
 const long={...entry,id:'pack',characterId:'merge-test',content:original,metadata:{summaryBatchId:'batch',summarySegments:segments}};
 const packed=parts.splitMemoryEntry(long);
 assert.equal(packed.length,3);assert.equal(packed.map(e=>e.content).join(''),original);assert(packed.every(e=>e.content.length<=3000));
 assert.deepEqual(packed.flatMap(e=>e.metadata.summarySegments.flatMap(s=>s.sourceKeys)),segments.flatMap(s=>s.sourceKeys));
 assert(packed.every(e=>parts.joinMemorySegments(e.metadata.summarySegments)===e.content));
 let h=2166136261;for(let i=0;i<original.length;i++)h=Math.imul(h^original.charCodeAt(i),16777619);const hash=(h>>>0).toString(36);
 const fragments=segments.map((s,i)=>{const content=s.content+(i<29?'\n\n':'');return {...long,id:i?'pack__split_'+hash+'_'+(i+1):'pack',content,metadata:{...long.metadata,splitParentId:'pack',splitPart:i,splitTotal:30,summarySegments:[{...s,content}],rawCoverage:s.rawCoverage,summarizedEntryKeys:s.entryKeys}}});
 assert.equal(parts.detectMemoryMergeGroups(fragments).length,1);
 assert.equal(parts.detectMemoryMergeGroups(fragments.slice(1)).length,0);
 assert.equal(parts.detectMemoryMergeGroups([{...fragments[0],content:'changed'},...fragments.slice(1)]).length,0);
 const merged=parts.planMemoryMerge([...fragments].reverse());assert.equal(merged.length,3);assert.equal(merged.map(e=>e.content).join(''),original);
 for(const e of fragments)await storage.saveMemoryEntry(e);
 await storage.saveMemoryEntry({...long,id:'merge-core',type:'core',content:'core',metadata:{sourceLongTermIds:fragments.map(e=>e.id)}});
 const beforeMerge=storage.getCoreMemoryCounter('merge-test');
 await assert.rejects(storage.mergeLongTermMemoryGroups('merge-test',[[{...fragments[0],content:'stale'},...fragments.slice(1)]],true));
 assert.equal((await storage.loadMemoryEntriesByType('merge-test','long_term')).length,30);
 const storedMerge=await storage.mergeLongTermMemoryGroups('merge-test',[fragments],true);
 assert.equal(storedMerge.length,3);assert.equal((await storage.loadMemoryEntriesByType('merge-test','long_term')).map(e=>e.content).join(''),original);
 assert.deepEqual((await storage.loadMemoryEntriesByType('merge-test','core'))[0].metadata.sourceLongTermIds,storedMerge.map(e=>e.id));
 assert.equal(storage.getCoreMemoryCounter('merge-test'),beforeMerge);
 const early={...entry,id:'early',content:'早',metadata:{occurredFrom:'2026-11-01'}},late={...entry,id:'late',content:'晚',metadata:{occurredFrom:'2026-11-02'}};
 assert.equal(parts.planMemoryMerge([late,early])[0].content,'早\n\n晚');
 console.log('PASS memory merge: 30 fragments to three, exact text and sources, stale preview, core references and chronology.');
 // Initialize upgraded users without sweeping old history.
 await summary.maybeRunSummarization('legacy','角色');assert.equal(calls,0);assert(runtime.memoryRunState('legacy').historyPending);
 const start='2026-12-01T00:00:00.000Z';runtime.updateMemoryRunState('a',{baseline:start});
 timeline=Array.from({length:100},(_,i)=>({id:'event'+i,sourceApp:'chat',timestamp:new Date(Date.parse(start)+(i+1)*1000).toISOString(),content:'event '+i,rawVersion:'v1',sourceKeys:['event'+i]}));
 for(let i=0;i<100;i++)storage.incrementEventCounter('a');
 response={content:JSON.stringify({segments:[{entryIds:Array.from({length:80},(_,i)=>'e'+i),content:'长'.repeat(8000)}]})};
 inside=()=>{storage.incrementEventCounter('a');storage.incrementEventCounter('a');};
 const result=await summary.runSummarizationPipeline('a','角色',{automatic:true});assert(result.success);assert.equal(calls,1);assert.equal(storage.getEventCounter('a'),22);let saved=await storage.loadMemoryEntries('a');assert.equal(saved.length,3);assert(saved.every(e=>e.content.length<=3000));assert.equal(saved.map(e=>e.content).join(''),'长'.repeat(8000));
 await summary.maybeRunSummarization('a','角色');assert.equal(calls,1); // success cooldown
 inside=()=>{};response={error:'upstream failed'};runtime.updateMemoryRunState('a',{retryAfter:0});
 const failed=await summary.runSummarizationPipeline('a','角色',{force:true});assert(!failed.success);assert.equal(calls,2);assert.equal((await storage.loadMemoryEntries('a')).length,3);
 await summary.maybeRunSummarization('a','角色');assert.equal(calls,2);assert(runtime.memoryRunState('a').retryAfter>Date.now()+590000);
 // Continue exactly the uncovered 20; no repeat of first 80, no reset of concurrent counts.
 response={content:'remaining summary'};const continued=await summary.runSummarizationPipeline('a','角色',{force:true});assert(continued.success);assert.equal(calls,3);assert.equal(storage.getEventCounter('a'),2);assert.equal((await storage.loadMemoryEntries('a')).length,4);
 // Manual and automatic/core share the same lock; no second in-flight call.
 timeline.push({...timeline.at(-1),id:'next',timestamp:'2026-12-02T00:00:00Z'});let release;wait=new Promise(r=>release=r);const active=summary.runSummarizationPipeline('a','角色',{force:true});await new Promise(r=>setTimeout(r,10));const locked=await core.runCoreMemoryPipeline('a','角色',{force:true});assert(!locked.success);assert.match(locked.error,/进行中/);release();await active;wait=undefined;assert.equal(calls,4);
 response={content:'核心'.repeat(4000)};const coreResult=await core.runCoreMemoryPipeline('a','角色',{force:true});assert(coreResult.success);assert.equal(calls,5);const cores=await storage.loadMemoryEntriesByType('a','core');assert(cores.length>=2);assert(cores.every(e=>e.content.length<=5000));
 // Pause aborts the active call and never commits a late successful response.
 timeline.push({...timeline.at(-1),id:'cancel',timestamp:'2026-12-03T00:00:00Z'});const beforeCancel=(await storage.loadMemoryEntries('a')).length;
 wait=new Promise(r=>release=r);const cancelling=summary.runSummarizationPipeline('a','角色',{force:true});await new Promise(r=>setTimeout(r,10));runtime.pauseMemoryRun('a');assert(runtime.memoryRunSignal('a').aborted);release();assert(!(await cancelling).success);wait=undefined;assert.equal((await storage.loadMemoryEntries('a')).length,beforeCancel);assert(runtime.memoryRunState('a').paused);const callsPaused=calls;await summary.maybeRunSummarization('a','角色');assert.equal(calls,callsPaused);runtime.resumeMemoryRun('a');
 response={content:'{"segments":['};assert(!(await summary.runSummarizationPipeline('a','角色',{force:true})).success);assert.equal((await storage.loadMemoryEntries('a')).length,beforeCancel);
 // A complete structured response can contain literal line breaks in strings.
 // Preserve the prose and event associations, without a repair request.
 const makeTimeline = count => Array.from({length:count},(_,i)=>({
   id:'fixture'+i,sourceApp:'chat',timestamp:new Date(Date.parse(start)+(i+1)*1000).toISOString(),
   content:'fixture '+i,rawVersion:'v1',sourceKeys:['fixture:'+i],
 }));
 timeline=makeTimeline(345);
 const expected=['第一段：引号 "原样" 和反斜杠 \\ 原样。\n换行保留。','第二段。\r\n跨行\t保留。','第三段。','第四段。'];
 const ids=(a,b)=>Array.from({length:b-a+1},(_,i)=>'e'+(a+i));
 const reply=JSON.stringify({segments:[
   {entryIds:ids(0,1),content:expected[0]},
   {entryIds:ids(2,145),content:expected[1]},
   {entryIds:ids(146,334),content:expected[2]},
   {entryIds:ids(335,344),content:expected[3]},
 ]});
 const multiline=reply.replace(/\\[nrt]/g,x=>({n:'\n',r:'\r',t:'\t'})[x[1]]);
 assert.throws(()=>JSON.parse(multiline));
 response={content:'```json\n'+multiline+'\n```'};
 const beforeRecovery=calls;
 assert((await summary.runSummarizationPipeline('newlines','角色',{force:true})).success);
 assert.equal(calls,beforeRecovery+1);
 const recovered=await storage.loadMemoryEntries('newlines');
 assert.equal(recovered.map(e=>e.content).join(''),expected.join('\n\n'));
 assert.equal(new Set(recovered.flatMap(e=>e.metadata.summarizedEntryKeys)).size,345);
 assert.equal(storage.getLastSummarizedTimestamp('newlines'),timeline.at(-1).timestamp);
 const recoveredCount=recovered.length;
 const newEntry={...timeline.at(-1),id:'unprocessed',timestamp:'2026-12-03T00:00:00Z',sourceKeys:['fixture:next']};
 timeline=[...timeline,newEntry];
 const watermark=storage.getLastSummarizedTimestamp('newlines');
 const counter=storage.getEventCounter('newlines');
 for (const bad of [
   {content:multiline.slice(0,-2)},
   {content:multiline,wasTruncated:true},
   {content:'{"unexpected":"text"}'},
 ]) {
   response=bad;
   const before=calls;
   assert(!(await summary.runSummarizationPipeline('newlines','角色')).success);
   assert.equal(calls,before+1);
   assert.equal((await storage.loadMemoryEntries('newlines')).length,recoveredCount);
   assert.equal(storage.getLastSummarizedTimestamp('newlines'),watermark);
   assert.equal(storage.getEventCounter('newlines'),counter);
 }
 console.log('PASS structured memory summary: 345 IDs, literal whitespace repaired locally, truncation rejected, no extra API.');
 assert(parts.splitMemoryEntry({...entry,content:'长'.repeat(20000)}).length>=7);
 // Abort after the first new piece has been queued: old data and core references survive.
 const old={...entry,id:'rollback',characterId:'rollback',content:'old'};await storage.saveMemoryEntry(old);await storage.saveMemoryEntry({...old,id:'core-ref',type:'core',metadata:{sourceLongTermIds:['rollback']}});
 const Store=require('fake-indexeddb/lib/FDBObjectStore'),originalPut=Store.prototype.put;let writes=0,aborted=false;
 Store.prototype.put=function(value,...args){if(value.characterId==='rollback'&&value.type==='long_term'){writes++;if(writes>=2){if(!aborted){aborted=true;this.transaction.abort();}return {};}}return originalPut.call(this,value,...args);};
 try{await assert.rejects(storage.saveMemoryEntry({...old,content:'新'.repeat(23000)}));}finally{Store.prototype.put=originalPut;}
 const restored=await storage.loadMemoryEntries('rollback');assert.equal(restored.length,2);assert.equal(restored.find(e=>e.id==='rollback').content,'old');assert.deepEqual(restored.find(e=>e.type==='core').metadata.sourceLongTermIds,['rollback']);
 // Failed edits reject instead of marking saved or changing the existing data.
 const before=(await storage.loadMemoryEntries('a')).length;delete global.indexedDB;await assert.rejects(storage.saveMemoryEntry(entry),/尚未保存/);assert(before>0);
 console.log('PASS memory bounded: 3000/5000 lossless parts, legacy baseline, one call, durable checkpoints, cooldown, concurrent counters, shared lock, core split, failed-save rejection.');
})().catch(e=>{console.error(e);process.exitCode=1;});
