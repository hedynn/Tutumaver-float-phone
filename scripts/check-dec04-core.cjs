const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),kv=new Map(),assetsDeleted=[],chars=[{id:'a',name:'甲'},{id:'b',name:'乙'},{id:'c',name:'丙'}];
const cache={},mocks={
 './kv-db':{kvGet:k=>kv.get(k),kvSet:(k,v)=>kv.set(k,v),registerKvMigration(){},registerDynamicPrefix(){}},
 './settings-storage':{resolveUserIdentity:()=>({id:'u',name:'用户'})},
 './character-storage':{loadCharacters:()=>chars},
 './calendar-master':{reconcileCalendarMaster(){},calendarWeverseKey:i=>i.externalId||i.sharedGroupId||i.id},
 './schedule-public-content':{schedulePublicContentSuffix:()=>''},
 './theme-storage':{deleteThemeAsset:async id=>assetsDeleted.push(id),getThemeAssetMap:async ids=>Object.fromEntries(ids.map(id=>[id,'data:'+id]))},
 './generation-batch-result':{withBatchReport:(rows,report)=>Object.assign(rows,{report})},
};
function load(name){if(cache[name])return cache[name];const exp={};cache[name]=exp;let source=fs.readFileSync(path.join(root,'lib',name+'.ts'),'utf8');if(name==='calendar-engine')source+='\nexports.__parse = parseRangeScheduleResponse;';const box={exports:exp,require:id=>mocks[id]||(id.startsWith('./')&&fs.existsSync(path.join(root,'lib',id.slice(2)+'.ts'))&&name!=='calendar-engine'?load(id.slice(2)):new Proxy({},{get:()=>()=>[]})),window:{dispatchEvent(){}},Event,EventTarget,CustomEvent:class extends Event{constructor(type,options){super(type);this.detail=options?.detail;}},Date,Intl,Math,Map,Set,console,setTimeout,clearTimeout};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,box,{filename:name});return exp;}
(async()=>{
 const stickers=load('custom-sticker-storage');
 const pack=stickers.createStickerPack('私有');stickers.setStickerPackUsers(pack.id,['u']);
 stickers.addStickerByUrlToPack(pack.id,'收到','https://example.com/a.gif');stickers.addStickerByUrlToPack(pack.id,'未发过','https://example.com/b.gif');
 assert.equal(stickers.loadStickerPacksForUser(['a'],'u').length,1);assert.equal(stickers.loadStickerPacksForUser(['a'],'other').length,0);assert.equal(stickers.loadCustomStickers('a').length,0);
 stickers.rememberReceivedSticker(['a'],'收到','https://example.com/a.gif');
 assert.equal(stickers.loadCustomStickers('a').length,1);assert.equal(stickers.loadCustomStickers('a')[0].name,'收到');assert.equal(stickers.loadCustomStickers('b').length,0);
 const exclusive=stickers.createStickerPack('角色专用');stickers.setStickerPackUsers(exclusive.id,[]);stickers.togglePackAssignment(exclusive.id,'b');stickers.addStickerByUrlToPack(exclusive.id,'专用','https://example.com/c.gif');assert(!stickers.loadStickerPacksForUser(['b'],'u').some(p=>p.id===exclusive.id));assert(stickers.loadCustomStickers('b').some(s=>s.name==='专用'));
 const legacy=stickers.createStickerPack('旧组');stickers.togglePackAssignment(legacy.id,'c');assert(stickers.loadStickerPacksForUser(['c'],'u').some(p=>p.id===legacy.id));
 const cal=load('calendar-storage'),perspective=load('calendar-shared-perspective');
 const names=new Map(chars.map(c=>[c.id,c.name]));const date='2026-12-07',week=date;
 cal.upsertCalendarScheduleItem('character','a',week,{id:'dinner',date,startTime:'18:00',endTime:'19:00',title:'和乙、丙一起吃饭',location:'餐厅',source:'manual',visibility:'private'});
 const item=cal.loadOwnerCalendarPlans('character','a')[0].items[0];cal.syncCalendarScheduleItemToCharacters('a',item,['b','c']);
 let b=cal.loadOwnerCalendarPlans('character','b')[0].items[0],c=cal.loadOwnerCalendarPlans('character','c')[0].items[0];assert.equal(b.title,'和甲、丙一起吃饭');assert.equal(c.title,'和乙、甲一起吃饭');
 const bid=b.id;b={...b,title:'和甲、丙一起吃晚饭',startTime:'19:00',endTime:'20:00'};cal.updateLinkedCalendarScheduleItem(b.sharedGroupId,b,'b');assert.equal(cal.loadOwnerCalendarPlans('character','b')[0].items[0].id,bid);assert.equal(cal.loadOwnerCalendarPlans('character','a')[0].items[0].title,'和乙、丙一起吃晚饭');
 mocks['./calendar-storage']=cal;mocks['./calendar-utils']=load('calendar-utils');mocks['./calendar-shared-perspective']=perspective;
 const rows=load('calendar-engine').__parse(JSON.stringify({characters:[{characterId:'a',items:[]}],sharedItems:[{participantIds:['a','b','c'],date,startTime:'13:00',endTime:'14:00',title:'聚餐'}]}),{characterIds:['a'],fromDate:date,toDate:date,mode:'separate',sharedPairs:[]},[chars[0]]);
 assert.equal(rows.length,3);assert(rows.find(r=>r.ownerId==='a').items[0].title.includes('乙、丙'));
 cal.upsertCalendarScheduleItem('character','b',week,{id:'private',date,startTime:'10:00',endTime:'11:00',title:'独立工作',location:'',source:'generated',visibility:'private'});
 cal.applyGeneratedCalendarRange(rows,date,date,'replan',undefined,['a']);assert(cal.loadOwnerCalendarPlans('character','b')[0].items.some(i=>i.id==='private'));
 const conflict=rows.map(row=>({...row,items:row.items.map(i=>({...i,id:i.id+'conflict',sharedGroupId:'conflict',startTime:'10:30',endTime:'11:30'}))}));const result=cal.applyGeneratedCalendarRange(conflict,date,date,'supplement');assert.equal(result.pending,1);assert.equal(result.saved,0);
 const target=new EventTarget(),refresh=load('chat-message-refresh'),stored=[],main=[],mini=[];let count=0;
 const cleanMain=refresh.subscribeChatMessageRefresh('s',()=>{main.splice(0,main.length,...stored);count++;},target),cleanMini=refresh.subscribeChatMessageRefresh('s',()=>mini.splice(0,mini.length,...stored),target);
 function push(id){const message={id,sessionId:'s'};stored.push(message);const event=new Event('chat-message-pushed');event.detail={message};target.dispatchEvent(event);mini.push(message);}
 push('1');push('2');push('3');await new Promise(r=>setTimeout(r,10));assert.equal(main.length,3);assert.equal(mini.length,3);assert.equal(count,1);cleanMain();cleanMini();push('4');await new Promise(r=>setTimeout(r,10));assert.equal(main.length,3);
 console.log('PASS: mini/main refresh without duplicates; User/character/legacy sticker access and single received sticker; reciprocal/multi-party schedules, stable edit IDs, non-target replan preservation and conflict review.');
})().catch(error=>{console.error(error);process.exitCode=1;});
