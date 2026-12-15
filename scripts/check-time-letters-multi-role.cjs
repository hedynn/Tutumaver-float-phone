const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const esbuild=require(path.join(process.cwd(),'node_modules/esbuild'));
require(path.join(process.cwd(),'node_modules/fake-indexeddb/auto'));
(async()=>{
 const built=await esbuild.build({stdin:{contents:'export {createLettersEngine} from "./lib/time-letters";export {hydrateKvDb,kvGet,kvSet} from "./lib/kv-db";export {openLettersRoom,updateLettersMode,noteLettersOfflineInteraction,getLettersOfflineInteraction} from "./lib/time-letters-events";',resolveDir:process.cwd()},bundle:true,platform:'node',write:false,jsx:'automatic',plugins:[{name:'test-entry',setup(build){build.onLoad({filter:/\/lib\/time-letters\.js$/},args=>{const raw=fs.readFileSync(args.path,'utf8');return {contents:raw.replace('return { mount, openRoom, changeMode, beforeRequest, beforePersist, persisted, updated, deleted, stream };','return { mount, openRoom, changeMode, beforeRequest, beforePersist, persisted, updated, deleted, stream, drainUnifiedTaskQueue, completeNativeReply };'),loader:'js'};});}}]});
 const module={exports:{}};new Function('module','require',built.outputFiles[0].text)(module,require);
 const api=module.exports;
 process.env.TZ='UTC';
 const realNow=Date.now;
 const at=t=>Date.parse('2026-12-15T'+t+':00Z');
 let fakeNow=at('11:00');Date.now=()=>fakeNow;
 global.window=new EventTarget();window.indexedDB=global.indexedDB;window.localStorage=global.localStorage={getItem:()=>null,setItem(){},removeItem(){},length:0,key(){}};
 global.CustomEvent=class extends Event{constructor(type,opts={}){super(type,opts);this.detail=opts.detail}};
 await api.hydrateKvDb();
 const scenario=(ids)=>{
  const rounds=[],mode=new Set(),sessions=ids.map(id=>({id,contactId:id+'char',isGroup:false})),settings={enableCommitments:false,enableContextFollowups:false},messages={};
  const store={'character-time-state-v2':{activeProactiveSessionId:ids[2],sessions:{},roleSettings:{}}};
  const data=()=>store['character-time-state-v2'];
  for(const [i,id] of ids.entries()){
   const base=at(i<2?'06:00':'05:00'), hours=i===1?3:2;
   messages[id]=[{id:id+'-u',sessionId:id,role:'user',content:'你好',createdAt:new Date(base-60_000).toISOString()},{id:id+'-a',sessionId:id,role:'assistant',content:'早',createdAt:new Date(base).toISOString()}];
   data().roleSettings['character:'+id+'char']={enabled:i!==2,proactiveIntervalRange:hours+'-'+hours};
   data().sessions[id]={lastUserActivity:base-60_000,lastAssistantActivityAt:base,lastConversationActivityAt:base,lastConversationActivityMessageId:id+'-a',lastConversationActivityRole:'assistant',proactiveBaseAt:base,proactiveRangeKey:hours+'-'+hours,proactiveDelayMs:hours*3_600_000,nextProactiveAt:base+hours*3_600_000,lastProactiveAt:base};
  }
  const engine=api.createLettersEngine({
    signal:new AbortController().signal, isRoomOffline:id=>mode.has(id),toast:()=>{},settings:()=>settings,setSetting:(k,v)=>settings[k]=v,
    getChatDirectory:()=>({sessions,contacts:[]}),loadCharacters:()=>sessions.map(s=>({id:s.contactId,name:s.id})),
    loadChatMessages:id=>messages[id]||[],read:k=>structuredClone(store[k]),write:(k,v)=>{store[k]=structuredClone(v)},
    delay:()=>()=>{},every:()=>()=>{},recognize:async()=>{throw Error('unexpected paid request')},
  });
  const listener=e=>{
    const d=e.detail;if(!ids.includes(d.sessionId))return;
    d.handled=true;
    const request=data().pendingNativeReplies[d.sessionId];
    assert.equal(Object.keys(data().pendingNativeReplies).length,1);
    const payload=engine.beforeRequest({purpose:'chat',sessionId:d.sessionId,lettersRequestId:d.requestId,messages:[{role:'user',content:'样本'}]});
    assert.match(payload.messages[0].content,/按平时聊天习惯自然分条/);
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
  }
  const roomClosers = new Map();
  function setOffline(id,on){
    if (!roomClosers.has(id)) roomClosers.set(id,api.openLettersRoom(id,false,api.kvGet("chat-offline-mode:"+id)==="1"));
    on?mode.add(id):mode.delete(id);api.kvSet('chat-offline-mode:'+id,on?'1':'0');
    api.updateLettersMode(id,on);
    return engine.changeMode({sessionId:id,isGroup:false,offline:on});
  }
  return {engine,data,rounds,complete,setOffline,closeRoom:id=>{mode.delete(id);roomClosers.get(id)?.();roomClosers.delete(id);},close:()=>{
    window.removeEventListener('chat-request-reply',listener);
    for(const close of roomClosers.values())close();
  }};
 };
 const one=scenario(['A','B','disabled']);
 const drain=one.engine.drainUnifiedTaskQueue;
 one.data().events=[{id:'backoff',sessionId:'A',type:'context_followup',status:'pending',dueAt:at('07:00'),retryAfter:at('13:00'),createdAt:at('07:00')}];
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
 quiet.complete('quietA');quiet.close();Date.now=realNow;
 console.log('PASS due order A/B/A, no parallel requests, disabled session no interference, per-session offline isolation, fresh countdown at offline exit, archive-only visit preserves clock, quiet-window ordering, retry backoff');
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
