const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const esbuild=require(path.join(process.cwd(),'node_modules/esbuild'));
require(path.join(process.cwd(),'node_modules/fake-indexeddb/auto'));
(async()=>{
 const built=await esbuild.build({stdin:{contents:'export {createLettersEngine} from "./lib/time-letters";export {hydrateKvDb,kvGet,kvSet} from "./lib/kv-db";export {openLettersRoom,updateLettersMode,noteLettersOfflineInteraction,getLettersOfflineInteraction} from "./lib/time-letters-events";',resolveDir:process.cwd()},bundle:true,platform:'node',write:false,jsx:'automatic',plugins:[{name:'test-entry',setup(build){build.onLoad({filter:/\/lib\/time-letters\.js$/},args=>{const raw=fs.readFileSync(args.path,'utf8');return {contents:raw.replace(/return\s*\{\s*mount,\s*openRoom,/, 'return { scanHistoricalCommitments, setRoleSettingByKey, drainUnifiedTaskQueue, reconcilePendingNativeReply, completeNativeReply, releaseFailedNativeReply, hostChatGenerationSessions, mount, openRoom,'),loader:'js'};});}}]});
 const module={exports:{}};new Function('module','require',built.outputFiles[0].text)(module,require);
 const api=module.exports;
 process.env.TZ='UTC';
 const realNow=Date.now;
 const at=t=>Date.parse('2026-12-15T'+t+':00Z');
 let fakeNow=at('11:00');Date.now=()=>fakeNow;
 global.window=new EventTarget();window.indexedDB=global.indexedDB;window.localStorage=global.localStorage={getItem:()=>null,setItem(){},removeItem(){},length:0,key(){}};
 global.CustomEvent=class extends Event{constructor(type,opts={}){super(type,opts);this.detail=opts.detail}};
 await api.hydrateKvDb();
 const scenario=(ids,missFirst=false,bases=[],recognize=async()=>{throw Error('unexpected paid request')})=>{
  const timers=new Set();
  const rounds=[],mode=new Set(),sessions=ids.map(id=>({id,contactId:id+'char',isGroup:false})),settings={enableCommitments:false,enableContextFollowups:false},messages={};
  const store={'character-time-state-v2':{activeProactiveSessionId:ids[2],sessions:{},roleSettings:{}}};
  const data=()=>store['character-time-state-v2'];
  for(const [i,id] of ids.entries()){
   const base=at(bases[i]??(i<2?'06:00':'05:00')), hours=i===1?3:2;
   messages[id]=[{id:id+'-u',sessionId:id,role:'user',content:'你好',createdAt:new Date(base-60_000).toISOString()},{id:id+'-a',sessionId:id,role:'assistant',content:'早',createdAt:new Date(base).toISOString()}];
   data().roleSettings['character:'+id+'char']={enabled:i!==2,proactiveIntervalRange:hours+'-'+hours};
   data().sessions[id]={lastUserActivity:base-60_000,lastAssistantActivityAt:base,lastConversationActivityAt:base,lastConversationActivityMessageId:id+'-a',lastConversationActivityRole:'assistant',proactiveBaseAt:base,proactiveRangeKey:hours+'-'+hours,proactiveDelayMs:hours*3_600_000,nextProactiveAt:base+hours*3_600_000,lastProactiveAt:base};
  }
  const engine=api.createLettersEngine({
    signal:new AbortController().signal, isRoomOffline:id=>mode.has(id),toast:()=>{},settings:()=>settings,setSetting:(k,v)=>settings[k]=v,
    getChatDirectory:()=>({sessions,contacts:[]}),loadCharacters:()=>sessions.map(s=>({id:s.contactId,name:s.id})),
    loadChatMessages:id=>messages[id]||[],read:k=>structuredClone(store[k]),write:(k,v)=>{store[k]=structuredClone(v)},
    delay:(fn,ms)=>{const t={fn,ms};timers.add(t);return ()=>timers.delete(t)},every:()=>()=>{},recognize,
  });
  const captured=[];
  const listener=e=>{
    const d=e.detail;if(!ids.includes(d.sessionId))return;
    if(missFirst){missFirst=false;return;}
    d.handled=true;
    const request=data().pendingNativeReplies[d.sessionId];
    assert.equal(Object.keys(data().pendingNativeReplies).length,1);
    const payload=engine.beforeRequest({purpose:'chat',sessionId:d.sessionId,lettersRequestId:d.requestId,messages:[{role:'system',content:'当前系统时间：2026年12月15日18:53，星期二'},{role:'user',content:'样本'}]});
    captured.push({payload,request});
    rounds.push([d.sessionId,request.scheduledAt]);
  };
  window.addEventListener('chat-request-reply',listener);
  function complete(id){
    const pending=data().pendingNativeReplies[id];
    assert(pending,'request must be pending: '+id);
    const createdAt=new Date(pending.scheduledAt).toISOString();
    const message={id:id+'-generated-'+rounds.length,sessionId:id,role:'assistant',content:'新的聊天内容',createdAt,responseBatchId:'batch-'+rounds.length,lettersRequestId:pending.requestId};
    messages[id].push(message);
    assert(engine.completeNativeReply(message));
    engine.hostChatGenerationSessions.delete(id); // fake timers do not fire the normal chat-idle callback
  }
  const roomClosers = new Map();
  function setOffline(id,on){
    if (!roomClosers.has(id)) roomClosers.set(id,api.openLettersRoom(id,false,api.kvGet("chat-offline-mode:"+id)==="1"));
    on?mode.add(id):mode.delete(id);api.kvSet('chat-offline-mode:'+id,on?'1':'0');
    api.updateLettersMode(id,on);
    return engine.changeMode({sessionId:id,isGroup:false,offline:on});
  }
  async function flush(ms){
    for(const t of [...timers]) if(t.ms===ms && timers.delete(t)) t.fn();
    await new Promise(resolve=>setImmediate(resolve));
  }
  return {engine,data,rounds,complete,setOffline,messages,flush,closeRoom:id=>{mode.delete(id);roomClosers.get(id)?.();roomClosers.delete(id);},close:()=>{
    window.removeEventListener('chat-request-reply',listener);
    for(const {payload,request} of captured){
      assert.match(payload.messages[0].content,/按平时聊天习惯自然分条/);
      const clock=new Date(request.scheduledAt).toISOString().slice(11,16);
      assert(payload.messages.some(m=>m.role==='system'&&m.content.includes('当前系统时间：2026年12月15日'+clock)));
      assert.equal(payload.messages.filter(m=>m.content.includes('【主动联系时间】')).length,request.type==='proactive'?1:0);
    }
    for(const close of roomClosers.values())close();
  }};
 };
 const one=scenario(['A','B','disabled']);
 const drain=one.engine.drainUnifiedTaskQueue;
 one.data().events=[{id:'backoff',sessionId:'A',type:'context_followup',status:'pending',dueAt:at('10:45'),retryAfter:at('13:00'),createdAt:at('07:00')}];
 await one.engine.openRoom({sessionId:'disabled',isGroup:false,offline:false});
 await Promise.all([drain('resume'),drain('repeat')]);assert.deepEqual(one.rounds,[['A',at('08:00')]]);
 await drain();assert.equal(one.rounds.length,1);
 one.complete('A');await drain();assert.deepEqual(one.rounds[1],['B',at('09:00')]);
 one.complete('B');await drain();assert.deepEqual(one.rounds[2],['A',at('10:00')]);
 one.complete('A');await drain();assert.equal(one.rounds.length,3);one.close();
 const two=scenario(['offlineA','onlineB','disabled2']);
 fakeNow=at('07:30');await two.setOffline('offlineA',true);
 api.noteLettersOfflineInteraction('offlineA');
 assert.equal(api.getLettersOfflineInteraction('offlineA').startedAt,at('07:30'));
 two.closeRoom('offlineA'); // no mounted chat; the persisted per-session flag still applies
 fakeNow=at('10:20');await two.engine.drainUnifiedTaskQueue('tick');
 assert.deepEqual(two.rounds,[['onlineB',at('09:00')]]);
 two.complete('onlineB');
 fakeNow=at('10:30');await two.setOffline('offlineA',false);
 assert.equal(two.data().sessions.offlineA.nextProactiveAt,at('12:30'));
 assert.equal(two.data().sessions.onlineB.nextProactiveAt,at('12:00'));
 await two.engine.openRoom({sessionId:'offlineA',isGroup:false,offline:false});
 await two.engine.drainUnifiedTaskQueue();assert.equal(two.rounds.length,1);
 fakeNow=at('12:30');await two.engine.drainUnifiedTaskQueue();
 assert.deepEqual(two.rounds[1],['onlineB',at('12:00')]);
 two.complete('onlineB');await two.engine.drainUnifiedTaskQueue();
 assert.deepEqual(two.rounds[2],['offlineA',at('12:30')]);
 two.close();
 const browse=scenario(['browseA','browseB','disabledBrowse']);
 fakeNow=at('07:30');await browse.setOffline('browseA',true);
 fakeNow=at('07:45');await browse.setOffline('browseA',false);
 assert.equal(api.getLettersOfflineInteraction('browseA'),null);
 assert.equal(browse.data().sessions.browseA.nextProactiveAt,at('08:00'),'archive-only visit preserves original due time');
 fakeNow=at('08:00');await browse.engine.drainUnifiedTaskQueue();
 assert.deepEqual(browse.rounds,[['browseA',at('08:00')]]);
 browse.complete('browseA');browse.close();
 const quiet=scenario(['quietA','quietB','disabled3']);
 quiet.data().roleSettings['character:quietAchar'].enableQuietHours=true;
 quiet.data().roleSettings['character:quietAchar'].quietHoursStart='07:00';
 quiet.data().roleSettings['character:quietAchar'].quietHoursEnd='10:00';
 fakeNow=at('11:30');await quiet.engine.drainUnifiedTaskQueue('late-foreground');
 assert.deepEqual(quiet.rounds,[['quietB',at('09:00')]]);
 quiet.complete('quietB');await quiet.engine.drainUnifiedTaskQueue();
 assert.equal(quiet.rounds[1][0],'quietA');assert(quiet.rounds[1][1]>=at('10:00') && quiet.rounds[1][1]<=at('10:30'));
 quiet.complete('quietA');quiet.close();
 // 已逾期的计划在夜间被顺延。关闭免打扰应立即复核，且不能越过正在退避的同会话履约。
 fakeNow=at('22:33');
 for(const blocked of [false,true]){
  const id=blocked?'quietBlocked':'quietRelease',key='character:'+id+'char';
  const room=scenario([id],false,['20:37']);
  Object.assign(room.data().roleSettings[key],{enableQuietHours:true,quietHoursStart:'22:30',quietHoursEnd:'06:00',proactiveIntervalRange:'0-1'});
  await room.engine.drainUnifiedTaskQueue();
  const {quietDeferredFromAt,nextProactiveAt}=room.data().sessions[id];
  assert(nextProactiveAt>=at('06:00')+86400000 && quietDeferredFromAt<fakeNow);
  if(blocked)room.data().events.push({id:'earlier',sessionId:id,type:'commitment',status:'pending',dueAt:quietDeferredFromAt,retryAfter:at('23:00')});
  room.engine.setRoleSettingByKey(key,'enableQuietHours',false);
  await room.flush(-1);
  assert.equal(room.data().sessions[id].nextProactiveAt,quietDeferredFromAt);
  assert.deepEqual(room.rounds,blocked?[]:[[id,quietDeferredFromAt]]);
  await room.engine.drainUnifiedTaskQueue();
  assert.equal(room.rounds.length,blocked?0:1);
  room.close();
 }
 // A's earlier handoff times out while B has work and A has a context event.
 // A's pending 18:27 proactive clock must not jump ahead during the retry interval.
 fakeNow=at('18:53');
 const retry=scenario(['retryA','retryB','disabled4'],true,['16:27','15:00']);
 const state=retry.data();
 state.events=[
  {id:'later',sessionId:'retryA',type:'context_followup',status:'pending',dueAt:at('18:00')},
  {id:'first',sessionId:'retryA',type:'commitment',status:'pending',dueAt:at('17:30')},
 ];
 const run=retry.engine.drainUnifiedTaskQueue;
 await run();
 const first=retry.data().pendingNativeReplies.retryA;
 assert.equal(first.eventId,'first');
 fakeNow+=8000;
 assert(retry.engine.releaseFailedNativeReply('retryA',first,'未接管'));
 await run();
 assert.deepEqual(retry.rounds,[['retryB',at('18:00')]],'B unaffected by A backoff');
 retry.complete('retryB');
 fakeNow+=59999;
 await run();assert.equal(retry.rounds.length,1,'no later context before retry');
 fakeNow++;
 for(const time of ['17:30','18:00','18:00','18:30']){
  await run();
  assert.equal(retry.data().pendingNativeReplies.retryA?.scheduledAt,at(time));
  retry.complete('retryA');
 }
 await run();assert.equal(retry.rounds.length,5);retry.close();
 // A sent at 08:00 has a 08:30 follow-up; an 08:15 primary is still first.
 fakeNow=at('08:20');
 const timed=scenario(['timedA','timedB','disabled5'],false,['08:00']);
 timed.data().events=[
  {id:'parent',sessionId:'timedA',type:'commitment',status:'sent',dueAt:at('08:00')},
  {id:'middle',sessionId:'timedA',type:'commitment',status:'pending',dueAt:at('08:15')},
 ];
 await timed.engine.drainUnifiedTaskQueue();
 assert.deepEqual(timed.rounds,[['timedA',at('08:15')]]);
 timed.complete('timedA');fakeNow=at('08:50');
 timed.data().events.reverse(); // newest entry in storage is not necessarily next
 for(const time of ['08:30','08:45']){
  await timed.engine.drainUnifiedTaskQueue();
  assert.equal(timed.data().pendingNativeReplies.timedA?.scheduledAt,at(time));
  timed.complete('timedA');
 }
 timed.close();
 // Normal prose and unrelated errors are never failure signals, even during recovery polling.
 fakeNow=at('08:05');
 const talk=scenario(['talk']);
 await talk.engine.drainUnifiedTaskQueue();
 const talking=talk.data().pendingNativeReplies.talk.requestId;
 for(const [role,content] of [['user','我刚收到一个加载失败提示'],['assistant','我这边是请求失败'],['system','⚠️ 发送失败: Load failed'],['tool','Network error']]){
   const message={id:'example-'+role,sessionId:'talk',role,content,createdAt:new Date(fakeNow).toISOString()};
   talk.messages.talk.push(message);
   await talk.engine.persisted({message});
   await talk.engine.reconcilePendingNativeReply('talk','background-poll');
   assert.equal(talk.data().pendingNativeReplies.talk?.requestId,talking,role);
 }
 // A tool round may fail after this request has already written a normal visible bubble.
 const delivered={id:'real',sessionId:'talk',role:'assistant',content:'别急，加载失败了？',lettersRequestId:talking,createdAt:new Date(at('08:00')).toISOString()};
 talk.messages.talk.push(delivered);
 await talk.engine.persisted({message:delivered});
 talk.engine.replyFailed({sessionId:'talk',requestId:talking,errorMessageId:'late-tool'});
 assert.equal(talk.data().pendingNativeReplies.talk?.lastMessage?.id,delivered.id);
 fakeNow+=5100;
 await talk.flush(5100);await talk.flush(250);
 assert(!talk.data().pendingNativeReplies.talk);
 assert.equal(talk.rounds.length,1,'delivered reply must not be repeated');
 talk.close();

 // Only the matching callback releases the lane; A waits a minute but B can proceed.
 fakeNow=at('09:01');
 const failed=scenario(['failedA','readyB']);
 const schedule=failed.engine.drainUnifiedTaskQueue;
 await schedule();
 const fault={sessionId:'failedA',requestId:failed.data().pendingNativeReplies.failedA.requestId,errorMessageId:'api-500'};
 failed.engine.replyFailed({...fault,sessionId:'readyB'});
 failed.engine.replyFailed({...fault,requestId:'old'});
 assert.equal(failed.data().pendingNativeReplies.failedA?.requestId,fault.requestId);
 failed.engine.replyFailed(fault);
 assert(!failed.data().pendingNativeReplies.failedA);
 assert.equal(failed.data().sessions.failedA.proactiveRetryAfter,fakeNow+60000);
 fakeNow+=250;await failed.flush(250);
 assert.deepEqual(failed.rounds,[['failedA',at('08:00')],['readyB',at('09:00')]]);
 failed.complete('readyB');
 fakeNow+=59749;await failed.flush(250);await schedule();
 assert.equal(failed.rounds.length,2,'no immediate retry on queue release or poll');
 fakeNow++;await Promise.all([schedule(),schedule()]);
 assert.deepEqual(failed.rounds[2],['failedA',at('08:00')]);
 const next=failed.data().pendingNativeReplies.failedA.requestId;
 assert.notEqual(next,fault.requestId);
 failed.engine.replyFailed(fault);
 assert.equal(failed.data().pendingNativeReplies.failedA?.requestId,next);
 failed.complete('failedA');await failed.flush(250);await schedule();
 assert.equal(failed.rounds.length,3,'one recovery only');
 failed.close();

 fakeNow=at('08:05');
 const timeout=scenario(['unaccepted'],true);
 await timeout.engine.drainUnifiedTaskQueue();
 fakeNow+=8000;await timeout.flush(8000);
 assert(!timeout.data().pendingNativeReplies.unaccepted);
 fakeNow+=250;await timeout.flush(250);
 assert.equal(timeout.rounds.length,0,'missed handoff must also respect cooldown');
 fakeNow+=59750;await timeout.engine.drainUnifiedTaskQueue();
 assert.deepEqual(timeout.rounds,[['unaccepted',at('08:00')]]);
 timeout.complete('unaccepted');timeout.close();
 const promise='我晚上还有点事，大概九点多回屋，陪你聊一会儿。';
 for(const [label,content,time,mode,expected] of [
  ['late',promise,'21:50','event','21:55'],
  ['fallback',promise,'21:50','empty','21:55'],
  ['deferred',promise,'21:50','deferred','21:55'],
  ['ignored',promise,'21:50','ignored',null],
  ['expired',promise,'22:00','event',null],
  ['around','我今晚九点左右给你打电话。','21:05','event','21:08'],
  ['exact','我晚上九点整给你打电话。','20:40','event','21:00'],
  ['cancel','我晚上九点多不联系你了。','20:40','empty',null],
  ['slow',promise,'21:59','slow','21:59'],
  ['expiredFallback',promise,'22:10','empty',null],
  ['duplicate',promise,'20:40','repeat','21:30'],
  ['question','我晚上九点多回来陪你聊好吗？','20:40','empty',null],
  ['half','我晚上九点半给你打电话。','20:40','event','21:30'],
  ['numeric','我晚上9点多给你打电话。','20:40','event','21:30'],
 ]){
  fakeNow=at(time);
  let calls=0;
  const room=scenario([label],false,['20:37'],async()=>{
   calls++;
   if(mode==='slow')fakeNow+=120000;
   const result={events:[]};
   if(mode==='event'||mode==='slow')result.events.push({sourceIndex:0,title:'联系',action:'聊天',dueAt:new Date(at('21:00')).toISOString()});
   if(mode==='repeat')result.events=[0,1].map(i=>({sourceIndex:0,title:'约定',action:'聊天',dueAt:new Date(at(i?'21:40':'21:30')).toISOString()}));
   if(mode==='deferred'||mode==='ignored')result[mode]=[{sourceIndex:0,reason:'测试'}];
   return JSON.stringify(result);
  });
  room.data().roleSettings['character:'+label+'char'].enableCommitments=true;
  room.messages[label][1].content=content;
  await room.engine.scanHistoricalCommitments(label);
  await room.engine.scanHistoricalCommitments(label);
  assert.equal(calls,1,label);
  assert.deepEqual(room.data().events.map(e=>e.dueAt),expected?[at(expected)]:[],label);
  room.close();
 }
 Date.now=realNow;
 console.log('PASS approximate and exact commitments, due order A/B/A, no parallel requests, disabled session no interference, per-session offline isolation, fresh countdown at offline exit, archive-only visit preserves clock, quiet-window ordering, same-room retry order, threshold, host clock alignment, correlated API failures, prose isolation, retry cooldown and recovery');
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
