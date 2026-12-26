const assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
function functionSource(file,name){const text=fs.readFileSync(file,'utf8');const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);const node=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name);assert(node,name);return ts.transpileModule(node.getText(ast).replace(/^export /,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;}
const resolveBinding=new Function(functionSource('lib/settings-storage.ts','resolveBinding')+';return resolveBinding')();
const config={globalDefaults:{worldBookIds:['global'],apiConfigId:'global-api'},appDefaults:{checkphone:{worldBookIds:['phone']},checkphone_browser:{worldBookIds:['browser']}},characterBindings:[{characterId:'a',defaults:{worldBookIds:['character'],apiConfigId:'char-api'},appOverrides:{}}]};
assert.deepEqual(resolveBinding(config,'a','checkphone').worldBookIds,['phone']);assert.deepEqual(resolveBinding(config,'a','checkphone_browser').worldBookIds,['browser']);assert.equal(resolveBinding(config,'a','checkphone').apiConfigId,'char-api');
config.characterBindings[0].appOverrides.checkphone={worldBookIds:['personal-phone']};assert.deepEqual(resolveBinding(config,'a','checkphone').worldBookIds,['personal-phone']);assert.deepEqual(resolveBinding(config,'a','checkphone_browser').worldBookIds,['browser']);
let captured;
let assembled=[];
const deps={readerPrompt:"browser reader",readerHeadlinePrompt:"browser headline",loadCharacters:()=>[{id:'a',name:'角色'}],resolveBinding,loadBindingConfig:()=>config,loadWorldBooks:()=>['phone','browser','personal-phone'].map(id=>({id})),resolveUserIdentity:()=>null,loadCheckPhoneSettings:()=>({}),loadMemoryConfig:()=>({}),prepareShortTermContext:()=>({recentBlocks:[],unifiedRecentItems:[],wbActivationContext:''}),retrieveMemoriesForPrompt:async()=>[],retrieveCoreMemoriesForPrompt:async()=>[],getCheckPhonePromptTags:id=>['checkphone',id],CHECKPHONE_APP_SPECS:{browser:{label:'浏览器'},notes:{label:'备忘录'},assets:{label:'资产'}},assemblePromptPayload:input=>{captured=input;return assembled.map(content=>({role:"system",content}))},getWeekStartIso:()=>'',buildCalendarScheduleMarker:()=>'',formatCoreMemories:()=>'',formatLongTermMemories:()=>'',buildCheckPhoneBilingualInstruction:()=>''};
const build=new Function(...Object.keys(deps),functionSource('lib/checkphone-engine.ts','buildCheckPhoneAppMessages')+';return buildCheckPhoneAppMessages')(...Object.values(deps));
(async()=>{const countRule=(messages,rule)=>messages.map(m=>m.content).join('\n').split(rule).length-1;
for (const presetRules of [[],['browser reader'],['browser reader','browser headline']]) {
  assembled=presetRules;
  for (const opts of [undefined,{batchAppIds:['browser','notes']}]) {
    const messages=await build('a','browser',null,[{id:'phone'}],[],opts);
    assert.equal(countRule(messages,'browser reader'),1);assert.equal(countRule(messages,'browser headline'),1);
    assert.equal(countRule(messages,'避免摘要和角色旁白'),presetRules.includes('browser reader')?0:1);
  }
}
assembled=[];
await build('a','browser',null,[{id:'phone'}],[]);assert.deepEqual(captured.worldBooks.map(b=>b.id),['browser']);const noteMessages=await build('a','notes',null,[{id:'personal-phone'}],[]);assert.equal(countRule(noteMessages,'browser headline'),0);assert.deepEqual(captured.worldBooks.map(b=>b.id),['personal-phone']);await build('a','assets',null,[],[],{batchAppIds:['assets','notes'],batchInstructions:{assets:'JSON entries only'}}).then(messages=>assert(messages.some(message=>message.content.includes('JSON entries only'))));assert.deepEqual(captured.appTags,['checkphone','notes']);await build('a','assets',null,[],[]);assert.deepEqual(captured.appTags,['checkphone','assets']);console.log('PASS Check Phone books and asset prompt scope: app-global books override generic character books, explicit character-app overrides win, Browser stays isolated in actual prompt builder, API precedence unchanged.');})().catch(e=>{console.error(e);process.exitCode=1});
