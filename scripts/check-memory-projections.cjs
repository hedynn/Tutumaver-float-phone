const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), ts = require('typescript');
const cfg = {automaticRawRetention:1, manualRawRetention:1};
const mocks = {
  'icity-store': {loadCity:()=>({accounts:[],entries:[]}), cityEntries:()=>[]},
  'memory-storage': {loadMemoryConfig:()=>cfg},
  'character-world-storage': {getCharacterWorldGroup:()=>null},
};
function load(id) {
  const n = id.replace(/^\.\//,'');
  if (mocks[n]) return mocks[n];
  if (!['memory-classification','memory-projection-retention','memory-raw-retention','icity-history-policy','icity-history'].includes(n)) return {};
  const source = fs.readFileSync(path.join(__dirname,'../lib',n+'.ts'),'utf8');
  const js = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m = {exports:{}};
  new Function('require','module','exports',js+(n==='icity-history'?'\nexports.ref=references;':''))(load,m,m.exports);
  return mocks[n]=m.exports;
}
const {retainedBlockText,retainedTimeline}=load('memory-projection-retention')
const {rawCoverageForTimeline}=load('memory-classification')
const {ref}=load('icity-history')
const event=(id,day,extra={})=>({id,timestamp:'2026-12-'+day+'T09:00:00',content:id,sourceApp:'chat',sourceDetail:'direct',...extra})
const old=event('old',10),edited=event('edited',11),recent=event('recent',12),shared=event('shared',12,{shared:true,timestamp:'2026-12-12T08:00:00'}),all=[old,edited,recent]
const memo={type:'long_term',content:'summary',createdAt:'2026-12-12T10:00:00',metadata:{rawCoverage:rawCoverageForTimeline(all)}}
edited.content='new revision'
const block={retentionEntries:all,content:all.map(e=>e.content).join('\n\n')}
for(const app of ['question_box','calendar','ytb']){
 const view=(entries,actor='a')=>retainedBlockText([block],actor,entries,cfg,app,'\n')
 assert.equal(view([memo]),'new revision\n\nrecent')
 assert.equal(view([]),block.content)
 assert.equal(view([{...memo,metadata:{...memo.metadata,sourceRevoked:true}}]),block.content)
 old.knownByCharacterIds=['a','b'];assert.equal(view([memo]),block.content);delete old.knownByCharacterIds
 assert.equal(retainedTimeline(all,'a',[memo],{...cfg,automaticRawRetention:5},app).size,3)
}
const w={from:'2026-12-12',start:0,end:Date.parse('2026-12-13T00:00:00')}
const context=(memories,extras=[])=>ref('a',w,{timeline:[...all,shared,event('future',13),event('private',12,{knownByCharacterIds:['b']}),...extras],character:{},calendar:[],events:[],books:[],memories})
const view=context([memo])
assert.deepEqual(view.recentContext.map(e=>e.text),['new revision'])
assert.deepEqual(view.dayContext.map(e=>e.text),['recent','shared'])
assert.equal(view.dayContext[1].shared,true)
assert.equal(view.sharedContext.length,0)
assert.equal(view.longTermMemories[0].text,'summary')
assert.equal(context([]).recentContext.length,2)
const part={...memo,metadata:{...memo.metadata,summarySegments:[{content:'known',occurredTo:'2026-12-11'},{content:'future',occurredTo:'2026-12-14'}]}}
assert.equal(context([part]).recentContext.length,2)
assert.equal(context([part]).longTermMemories[0].text,'known')
assert.equal(context([{...memo,content:'s'.repeat(12001)}]).recentContext.length,2)
const many=Array.from({length:66},(_,i)=>event('e'+i,11))
const wide=context([], [...many,event('extra',10,{shared:true})])
assert.equal(wide.sharedContext[0].text,'extra')
assert.equal(context([memo,...Array(24).fill({...memo,metadata:{}})]).recentContext.length,2)
console.log('Projection, history cutoff, sharing, omitted summary, actor coverage, version and retention tests passed')
