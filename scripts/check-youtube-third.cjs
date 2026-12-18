require('./test-alias.cjs');
const ts=require('typescript'),fs=require('fs'),path=require('path'),Module=require('module'),assert=require('node:assert/strict');
const root=process.cwd(),cache=new Map();let relations=[],free=true,answer={};const prompts=[];
const mocks={
 'kv-db':{registerKvMigration(){},registerDynamicPrefix(){},kvGet:k=>cache.get(k)||null,kvSet:(k,v)=>cache.set(k,v)},
 'character-world-storage':{loadCharacterWorldGroups:()=>[{relations}]},
 'settings-storage':{resolveUserIdentity:()=>({id:'u',name:'SECRET_REAL_NAME',bio:'SECRET_PRIVATE_BIO'}),loadBindingConfig:()=>({}),resolveBinding:()=>({}),loadApiConfigs:()=>[{id:'api'}],loadPresets:()=>[],loadWorldBooks:()=>[],loadRegexes:()=>[]},
 'character-storage':{loadCharacters:()=>[{id:'a',name:'真实A',persona:'A人设'},{id:'b',name:'真实B',persona:'B人设'}]},
 'character-time':{buildCharacterTimeContext:()=>''},'calendar-storage':{buildCalendarScheduleMarker:()=>''},'calendar-utils':{getWeekStartIso:()=>''},'memory-storage':{loadMemoryConfig:()=>({})},
 'memory-service':{retrieveMemoriesForPrompt:async()=>[],retrieveCoreMemoriesForPrompt:async()=>[]},'memory-injector':{formatLongTermMemories:()=>'',formatCoreMemories:()=>''},'short-term-assembler':{prepareShortTermContext:()=>({recentBlocks:[]})},
 'wallet-storage':{WALLET_CURRENCIES:['USD']},'ytb-runtime':{ytbHistoricalLeader:()=>undefined,ytbContributionRank:()=>({rows:[]}),ytbAvailability:()=>({free,freeMinutes:180})},
 'llm-prompt-assembler':{assemblePromptPayload:input=>{prompts.push(input);return [{role:'system',content:JSON.stringify(input)}];}},
 'chat-engine':{sendLLMRequest:async(_a,_p,m)=>{prompts.push(m);return JSON.stringify(answer);}},
};
const orig=Module._load;Module._load=function(req,parent,...rest){const name=path.basename(req).replace(/\.tsx?$/,'');if(parent?.filename.startsWith(root+'/lib/')&&mocks[name])return mocks[name];return orig.call(this,req,parent,...rest);};
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const st=require('../lib/ytb-storage.ts'),policy=require('../lib/ytb-policy.ts'),mem=require('../lib/ytb-memory.ts'),engine=require('../lib/ytb-engine.ts'),summary=require('../lib/ytb-summary.ts');
const a=st.makeYtbChannel('a','character','频道A'),b=st.makeYtbChannel('b','character','频道B'),u=st.makeYtbChannel('u','user','小Q');let s=st.emptyYtbState();s.channels=[a,b,u];
assert(policy.ytbCanVisit(b,a));assert(!policy.ytbCanVisit(a,a));
b.disclosure='none';assert(!policy.ytbRecognizes(b,a),'visiting a channel does not reveal its owner');
b.disclosedTo=['a'];assert(policy.ytbRecognizes(b,a));a.disclosure='none';assert(!policy.ytbRecognizes(a,b),'披露有方向');
relations=[{fromCharacterId:'a',toCharacterId:'b'}];
u.disclosure='none';assert(!policy.ytbRecognizes(u,a));u.disclosedTo=['a'];assert(policy.ytbRecognizes(u,a));assert(!policy.ytbRecognizes(u,b));
let live={id:'live',channelId:b.id,title:'半场',theme:'',cover:'',status:'ended',saved:true,startedAt:10,endedAt:100,viewers:1,totalViewers:1,peakViewers:1,newSubscribers:0,lines:[{id:'before',kind:'speech',original:'入场前秘密',translated:'',at:20,speakerId:b.id},{id:'after',kind:'speech',original:'今天喝珍珠奶茶',translated:'',at:70,speakerId:b.id,replyTo:['answered']}],comments:[{id:'answered',name:'网友1',original:'喝什么',translated:'',at:60},{id:'ignored',name:'网友2',original:'无关刷屏',translated:'',at:65},{id:'user',channelId:u.id,name:u.name,original:'今晚吃饭吗',translated:'',at:75,readBy:{[a.id]:true}}],calls:[],watchedBy:[],leftBy:[]};
live=policy.ytbEnterStream(live,a,s,50);s.streams=[live];let source=mem.ytbMemorySources(s,'a')[0];assert(!source.text.includes('入场前秘密'));assert(source.text.includes('珍珠奶茶')&&source.text.includes('喝什么'));assert(source.text.includes('无关刷屏'),'观看期间的普通评论参与采样');assert(source.text.includes('用户（频道名小Q）'));
s.streams[0].memorySummaries={[source.cacheKey]:{fingerprint:source.fingerprint,content:'观看直播后得知B今天喝了珍珠奶茶。',at:100}};assert.equal(mem.projectYtbMemory(s,'a').length,1);s.streams[0].lines[1].original='改成咖啡';assert.notEqual(mem.ytbMemorySources(s,'a')[0].fingerprint,source.fingerprint,'编辑使生成缓存失效');assert.equal(mem.projectYtbMemory(s,'a')[0].content,'观看直播后得知B今天喝了珍珠奶茶。','保留已同步内容直到下一次同步');
let messages=[{id:'anon',senderId:u.id,name:u.name,avatar:'',original:'未回应匿名问题',translated:'',at:1,readBy:{[b.id]:false}},{id:'fan',senderId:'fan',name:'fan',avatar:'',original:'无关粉丝问题',translated:'',at:2,readBy:{[b.id]:false}},{id:'q',senderId:'fan2',name:'fan2',avatar:'',original:'喝什么',translated:'',at:3,readBy:{[b.id]:false}},{id:'reply',senderId:b.id,name:b.name,avatar:'',original:'珍珠奶茶',translated:'',at:4,replyTo:['q']},{id:'recognized',senderId:u.id,name:u.name,avatar:'',original:'已知用户未回复但已读',translated:'',at:5,readBy:{[b.id]:true}}];
s.groups=[{id:'g',channelId:b.id,userChannelId:u.id,name:'群',avatar:'',members:10,joined:true,messages}];source=mem.ytbMemorySources(s,'b').find(x=>x.kind==='group');assert(source.text.includes('已知用户未回复但已读'));assert(source.text.includes('喝什么'));assert(source.text.includes('未回应匿名问题')&&source.text.includes('无关粉丝问题'));assert(!source.text.includes('SECRET_PRIVATE_BIO'));
const many=Array.from({length:30},(_,i)=>({senderId:u.id,id:String(i)}));const read=policy.ytbReadMessages(many,a,s);assert(!read[0].readBy&&read[29].readBy[a.id]===true,'只标记实际进入模型上下文的消息');
const npc=st.makeYtbChannel('n','npc','陌生人');assert.equal(npc.avatar,st.YTB_STRANGER_AVATAR);st.saveYtbState({...s,channels:[{...a,avatar:'custom'},b,u,npc],deals:[{id:'declined',status:'declined'},{id:'pending',status:'pending'}]});assert.equal(st.loadYtbState().channels[0].avatar,'custom');assert.equal(st.loadYtbState().deals.length,1);
(async()=>{
 st.saveYtbState(s);answer={summary:'他在直播里提到了珍珠奶茶。'};await summary.summarizeYtbSources(()=>s,fn=>{s=fn(s);},'group','g');assert.equal(mem.projectYtbMemory(s,'b').filter(x=>x.id.includes(':group:')).length,messages.length);const count=prompts.length;await summary.summarizeYtbSources(()=>s,fn=>{s=fn(s);},'group','g');assert.equal(prompts.length,count,'相同内容不重复摘要调用');
 s.groups[0].messages=[];assert(!mem.projectYtbMemory(s,'b').some(x=>x.id.includes(':group:')),'清空会话撤销摘要');
 // With no disclosed identity, raw user persona must never reach prompt assembly.
 u.disclosedTo=[];st.saveYtbState(s);prompts.length=0;answer={messages:[{isHost:true,original:'こんばんは',translated:'晚上好',replyTo:['q']}]};const out=await engine.generateYtbMessages(b,messages,'私信');assert(out[0].replyTo.includes('q'));const assembled=prompts.find(x=>!Array.isArray(x));assert.equal(assembled.userIdentity,null);assert(!JSON.stringify(assembled).includes('SECRET_PRIVATE_BIO'));
 // Zero visitors is possible even for related, idle, disclosed characters.
 b.disclosedTo=['a'];s.channels=[a,b,u];st.saveYtbState(s);answer={segments:[{speakerId:b.id,kind:'speech',original:'继续推歌',translated:''}],comments:[],visitorModes:[]};const random=Math.random;Math.random=()=>.99;let round;try{round=await engine.generateYtbRound(b,{...live,status:'live',lines:[],comments:[],watchedBy:[],visits:{}},s);}finally{Math.random=random;}assert.deepEqual(round.watchedBy,[]);
 // Related characters can call each other, without becoming mandatory callers.
 b.disclosure='none';b.disclosedTo=['a'];a.disclosure='partial';s.streams=[];st.saveYtbState(s);answer={segments:[{speakerId:b.id,kind:'speech',original:'正在直播',translated:''}],comments:[],visitorModes:[{channelId:'viewer_1',mode:'call',accepted:true}]};Math.random=()=>.01;try{round=await engine.generateYtbRound(b,{...live,status:'live',lines:[],comments:[],calls:[],watchedBy:[],visits:{}},s);}finally{Math.random=random;}assert(round.watchedBy.includes(a.id));assert.equal(round.calls[0].channelId,a.id);assert.equal(round.calls[0].status,'waiting','连线申请须等待主播接听');
 // A deleted source cannot be restored by an in-flight summary response.
 s.groups=[{id:'g2',channelId:b.id,userChannelId:u.id,name:'临时群',messages:[{id:'h',senderId:b.id,name:b.name,original:'旧内容',at:1}]}];answer={summary:'旧内容摘要'};const originalSend=mocks['chat-engine'].sendLLMRequest;mocks['chat-engine'].sendLLMRequest=async()=>{s.groups=[];return JSON.stringify(answer)};await summary.summarizeYtbSources(()=>s,fn=>{s=fn(s);},'group','g2');assert.equal(s.groups.length,0);mocks['chat-engine'].sendLLMRequest=originalSend;
 console.log('PASS: 关系线、定向披露、匿名不关联、半途知情范围、已回应问题筛选、已读用户保留、摘要缓存/失效/删除、头像保留、婉拒迁移、匿名提示词、随机不来。');
})().catch(e=>{console.error(e);process.exitCode=1});
