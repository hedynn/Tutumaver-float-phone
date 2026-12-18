import { retainedTimeline } from "./memory-projection-retention";
import {contentQuantity,quantityTarget} from "./content-quantity";
import {loadCity,saveCity,cityEntries,personalBook,cityId,areCityFriends,type CityEntry} from './icity-store';
import {loadCharacters} from './character-storage';
import {loadOwnerCalendarPlans} from './calendar-storage';
import {activeWorldline,worldlineEventsForCharacter,worldlineEnabledForApp} from './worldline-storage';
import {getCharacterWorldGroup} from './character-world-storage';
import {loadWorldBooks,loadBindingConfig,resolveBinding} from './settings-storage';
import {loadNativeTimeline} from './short-term-assembler';
import {loadMemoryEntries} from './memory-storage';
import {filterTimelineByAllowedSources} from './short-term-assembler';
import {loadMemoryConfig} from './memory-storage';
import {cityHistoricalMemory,cityHistoricalTimeline,countCityHistory,type HistoryScope} from './icity-history-policy';
import {askCity} from './icity-engine';
export function cityHistoryWindow(now=new Date()){
 const end=new Date(now.getFullYear(),now.getMonth(),now.getDate());
 const start=new Date(end);start.setDate(start.getDate()-30);
 const day=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
 const yesterday=new Date(end);yesterday.setDate(yesterday.getDate()-1);
 return {start:start.getTime(),end:end.getTime(),from:day(start),to:day(yesterday)};
}
export function validCityHistoricalTime(value:unknown,window:ReturnType<typeof cityHistoryWindow>){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value))throw Error('日记时间格式不正确，未保存');
 const t=Date.parse(value);if(!Number.isFinite(t)||t<window.start||t>=window.end)throw Error('日记日期超出最近30天至昨天的范围，未保存');
 return new Date(t).toISOString();
}
/** Read permitted sources once per author; each diary receives a date-bounded view. */
async function loadHistoricalSources(author:string,w:ReturnType<typeof cityHistoryWindow>){
 const character=loadCharacters().find(c=>c.id===author);if(!character)throw Error('角色不存在');
 const timeline=filterTimelineByAllowedSources(loadNativeTimeline(author),loadMemoryConfig().shortTermAllowedSources);
 const calendar=loadOwnerCalendarPlans('character',author).flatMap(p=>p.items).filter(i=>i.date>=w.from&&i.date<=w.to);
 const memories=await loadMemoryEntries(author),world=activeWorldline(),enabled=world&&worldlineEnabledForApp(world,'diary');
 const events=enabled?worldlineEventsForCharacter(author):[];
 const slot=resolveBinding(loadBindingConfig(),author,'diary'),books=loadWorldBooks().filter(b=>slot.worldBookIds?.includes(b.id));
 return {character,timeline,calendar,memories,world:enabled?world:null,events,books};
}
function references(author:string,w:ReturnType<typeof cityHistoryWindow>,sources:Awaited<ReturnType<typeof loadHistoricalSources>>){
 const {character:c,world}=sources,state=loadCity(),dayStart=new Date(w.from+'T00:00:00').getTime(),recentStart=Math.max(w.start,dayStart-14*86400000);
 const all=cityHistoricalTimeline(sources.timeline,author,w.end).filter(e=>Date.parse(e.timestamp)>=recentStart);
 const shared=(e:typeof all[number])=>!!(e.shared||e.groupSessionId||e.sourceDetail==='group'||e.sourceDetail==='worldline_shared_event');
 const brief=(e:typeof all[number])=>({date:e.timestamp,source:e.sourceApp,shared:shared(e),text:e.content.slice(0,2400)});
 const memory=sources.memories.flatMap(entry=>{
   const view=cityHistoricalMemory(entry,w.end);
   return view?[{entry,view}]:[];
 });
 const longTerm=memory.filter(m=>m.view.type==='long_term').slice(-24);
 // Only complete, uncut summaries in this author's dated view can replace originals.
 const covered=longTerm.filter(({entry,view})=>{
   const parts=entry.metadata?.summarySegments;
   if(Array.isArray(parts)&&parts.length) return parts.every(p=>typeof p?.content==="string"&&p.content.trim()) &&
     parts.map(p=>p.content).join("\n")===view.text;
   return !!view.text.trim() && entry.content===view.text;
 }).map(m=>m.entry);
 const day=all.filter(e=>Date.parse(e.timestamp)>=dayStart).slice(0,100);
 const prior=all.filter(e=>Date.parse(e.timestamp)<dayStart).slice(0,60);
 const sharedRows=all.filter(shared).slice(0,50);
 const selected=new Set([...day,...prior,...sharedRows]);
 const kept=retainedTimeline([...selected],author,covered,loadMemoryConfig(),"icity");
 const primary=new Set([...day,...prior]);
 const events=sources.events.filter(e=>{const t=Date.parse(e.event.occurredAt);return Number.isFinite(t)&&t>=recentStart&&t<w.end;}).map(e=>({occurredAt:e.event.occurredAt,title:e.event.title,detail:e.event.detail,perspective:e.perspective,access:e.access}));
 return {targetDate:w.from,cutoff:new Date(w.end).toISOString(),persona:{name:c.name,persona:c.persona,personality:c.personality},language:state.accounts.find(a=>a.id===author)?.language||'persona',
 dayCalendar:sources.calendar.filter(i=>i.date===w.from),calendarIsScheduleNotProof:true,
 dayContext:day.filter(e=>kept.has(e)).map(brief),dayEvents:events.filter(e=>Date.parse(e.occurredAt)>=dayStart),
 sharedContext:sharedRows.filter(e=>kept.has(e)&&!primary.has(e)).map(brief),
 recentContext:prior.filter(e=>kept.has(e)).map(brief),recentEvents:events.filter(e=>Date.parse(e.occurredAt)<dayStart),
 longTermMemories:longTerm.map(m=>m.view),coreMemories:memory.filter(m=>m.view.type==='core').slice(-16).map(m=>m.view),
 worldBackground:world&&Date.parse(world.updatedAt)<w.end?world.background:'',worldProgress:world?world.progressHistory.filter(p=>Date.parse(p.recordedAt)<w.end).slice(-5):[],
 characterWorldBackground:getCharacterWorldGroup(author)?.description||'',worldBooksBackground:sources.books,
 existing:cityEntries(state).filter(e=>e.author===author&&Date.parse(e.createdAt)<w.end).slice(0,45).map(e=>({date:e.createdAt,text:e.text.slice(0,1000),visibility:e.visibility}))};
}
let historyBusy=false;
export async function generateCityHistoryBatch(mode:'world'|'friends'|'private'|'mixed',selected:string[]=[],random=false){
 if(historyBusy)throw Error('正在补写日记，请稍候');historyBusy=true;
 try{
 const w=cityHistoryWindow(),state=loadCity();let ids=[...new Set(selected)].filter(id=>state.enrolled?.includes(id));
 if(mode!=='world'&&(random||!ids.length)){const all=[...(state.enrolled||[])].sort(()=>Math.random()-.5);ids=all.slice(0,Math.max(1,Math.ceil(Math.random()*Math.min(3,all.length))));}
 if(mode!=='world'&&!ids.length)throw Error('先引入一位角色');
 ids.sort(()=>Math.random()-.5);
 const pending:CityEntry[]=[],npcAccounts:typeof state.accounts=[];
 const groups = new Map<string, HistoryScope[]>();
 const rangeFor = (scope:HistoryScope) => contentQuantity(mode==='world'?'cityWorld':mode==='private'?'cityPrivateOnly':scope==='world'?'cityPublic':scope==='friends'?'cityFriends':'cityPrivate');
 let minimum=0;
 const allocate = (scope:HistoryScope,count:number,authors:string[]) => {
  if(!authors.length)return;
  minimum+=rangeFor(scope).min;
  for(let index=0;index<count;index++){
   const author=authors[index%authors.length];
   const scopes=groups.get(author)||[];
   scopes.push(scope);
   groups.set(author,scopes);
  }
 };
 if(mode==='mixed'){
  allocate('world',quantityTarget(contentQuantity('cityPublic')),ids);
  allocate('friends',quantityTarget(contentQuantity('cityFriends')),ids.filter(id=>areCityFriends(state,'user',id)));
  allocate('private',quantityTarget(contentQuantity('cityPrivate')),ids);
 }else{
  const count=quantityTarget(contentQuantity(mode==='private'?'cityPrivateOnly':mode==='world'?'cityWorld':'cityFriends'));
  allocate(mode==='private'?'private':mode==='friends'?'friends':'world',count,mode==='world'?['']:ids);
 }
 const batchesByApi = new Map<string, Array<{author:string;slots:Array<{id:string;date:string;scope:HistoryScope;dayEnd:number;repeatable:boolean}>;dailyContext:Record<string,unknown>}>>();
 for(const [author,scopes] of groups){
 const batch={author,count:scopes.length};
 const sources=batch.author?await loadHistoricalSources(batch.author,w):null;
 const slots=[];
 const dailyContext: Record<string, unknown> = {};
 for(let item=0;item<batch.count;item++){
 const scope=scopes[item];
 const evidenceDays=sources?[...new Set([...sources.calendar.map(i=>i.date),...cityHistoricalTimeline(sources.timeline,batch.author,w.end).map(e=>{const d=new Date(e.timestamp);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;})])].map(date=>new Date(date+'T00:00:00').getTime()).filter(t=>t>=w.start&&t<w.end):[];
 const randomDay=new Date(w.start);randomDay.setDate(randomDay.getDate()+Math.floor(Math.random()*30));
 const dayStart=evidenceDays.length&&Math.random()<.75?evidenceDays[Math.floor(Math.random()*evidenceDays.length)]:randomDay.getTime();
 const nextDay=new Date(dayStart);nextDay.setDate(nextDay.getDate()+1);const dayEnd=Math.min(w.end,nextDay.getTime());
 const localDay=new Date(dayStart);const date=`${localDay.getFullYear()}-${String(localDay.getMonth()+1).padStart(2,'0')}-${String(localDay.getDate()).padStart(2,'0')}`;
 const dayWindow={...w,end:dayEnd,from:date,to:date};
 slots.push({id:`diary-${batchesByApi.size}-${author || 'world'}-${item + 1}`,date,scope,dayEnd,repeatable:rangeFor(scope).max===null});
 if(!(date in dailyContext)){
 const recurring=state.accounts.filter(a=>a.kind==='npc').slice(-16).map(a=>({id:a.id,name:a.name,handle:a.handle,history:cityEntries(state).filter(e=>e.author===a.id&&Date.parse(e.createdAt)<dayEnd).slice(0,3).map(e=>({date:e.createdAt,text:e.text.slice(0,1200)}))}));
 dailyContext[date]=mode==='world'?{recurring,existing:state.entries.filter(e=>e.visibility==='world'&&Date.parse(e.createdAt)<dayEnd).slice(0,20).map(e=>({date:e.createdAt,text:e.text.slice(0,700)}))}:references(batch.author,dayWindow,sources!);
 }
 }
 const bindingId=resolveBinding(loadBindingConfig(),author||loadCharacters()[0]?.id||'','diary').apiConfigId || '';
 const cohort=batchesByApi.get(bindingId)||[];
 cohort.push({author,slots,dailyContext});
 batchesByApi.set(bindingId,cohort);
 }
 for(const cohort of batchesByApi.values()){
 const requested=cohort.flatMap(batch=>batch.slots.map(slot=>({...slot,author:batch.author})));
 const result=await askCity(
   '按 slots 为 iCity 批量补写历史日记。只返回 JSON {posts:[{id,text,title,translation,photos,npcId,name,handle}]}。逐篇原样返回对应 id，按该项日期和可见范围写，按该 writer 自己的 diaryStyle 写作，只使用该 writer 及该日期的 dailyContext，不得串用其他人的资料，不能把未来事实写进过去。repeatable 是 true 的槽允许多篇不同内容使用同一个 id，其余每个 id 只能用一次。日程是计划，不能当成已发生。私人信息只可用于私密日记，世界和好友可见日记使用网名，不暴露私密经历。外语正文和简体中文译文在同一次输出，中文正文无需重复翻译。配图选填，每篇最多 3 条中文画面描述。' +
   (mode==='world'?'写不同匿名网友的生活，语气和题材各异。可沿用该日资料中的 npcId，避免重复。':'始终按该角色人设、当天已知信息和语言写，私密日记可细写心绪。'),
   {writers:cohort.map(({author,slots,dailyContext})=>({author,diaryStyle:state.accounts.find(a=>a.id===author)?.diaryStyle||"",slots:slots.map(({id,date,scope,repeatable})=>({id,date,scope,repeatable})),dailyContext}))},cohort[0].author||undefined,
 );
 const accepted = new Set<string>();
 for(const p of Array.isArray(result.posts)?result.posts:[]){
 if(!p||typeof p.text!=='string'||!p.text.trim())continue;
 const slot=requested.find(item=>item.id===p.id);
 if(!slot||!slot.repeatable&&accepted.has(slot.id))continue;
 const {scope,dayEnd}=slot;
 const createdAt=new Date(dayEnd-1000).toISOString();
 let author=slot.author;
 if(mode==='world'){
 const existing=state.accounts.find(a=>a.kind==='npc'&&a.id===p.npcId)||npcAccounts.find(a=>a.id===p.npcId);
 author=existing?.id||'npc:'+cityId();
 if(!existing)npcAccounts.push({id:author,kind:'npc',name:String(p.name||'过路人').slice(0,30),handle:'visitor_'+cityId().slice(0,8),avatar:'/npc-default-avatar.png',background:'',bio:'',knownBy:[],defaultVisibility:'world',since:new Date().toISOString()});
 }
 if([...cityEntries(state),...pending].some(e=>e.author===author&&e.text.trim()===p.text.trim()))continue;
 const translation=typeof p.translation==='string'?p.translation.trim()||undefined:undefined;
 accepted.add(slot.id);
 pending.push({id:cityId(),author,book:personalBook(author),text:p.text.slice(0,6000),title:String(p.title||'').slice(0,80),translation,createdAt,visibility:scope,selected:[],photos:Array.isArray(p.photos)?p.photos.filter((v:unknown)=>typeof v==='string').slice(0,3).map((v:string)=>'text://'+encodeURIComponent(v)):[]});
 }
 }
 if(!pending.length)throw Error('本次没有生成有效日记。');
 const next=loadCity();if(ids.some(id=>!next.enrolled?.includes(id)))throw Error('角色已移出，本批未保存');
 if(mode==='mixed'&&pending.some(e=>e.visibility==='friends'&&!areCityFriends(next,'user',e.author)))throw Error('好友关系已改变，本批未保存，请重试');
 for(const author of ids)if(!next.books.some(b=>b.id===personalBook(author)))next.books.push({id:personalBook(author),kind:'personal',name:'日记本',owner:author,members:[author],invited:[]});
 next.accounts.push(...npcAccounts);for(const a of npcAccounts)next.books.push({id:personalBook(a.id),kind:'personal',name:'日记本',owner:a.id,members:[a.id],invited:[]});
 next.entries.push(...pending);saveCity(next);return {...countCityHistory(pending),minimum};
 }finally{historyBusy=false;}
}

/** Compatibility for explicit world/friends/private callers. */
export async function generateCityHistory(mode:'world'|'friends'|'private',selected:string[]=[],random=false){return (await generateCityHistoryBatch(mode,selected,random)).total;}
