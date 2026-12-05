import type {MemoryEntry} from './memory-types';
import type {SummarySegment} from './memory-event-meta';
export const memoryContentLimit=(type:MemoryEntry['type'])=>type==='core'?5000:3000;
/** Lossless local splitting. Prefer paragraphs, then complete sentences; never truncate. */
export function splitMemoryText(text:string,limit:number):string[]{
 const result:string[]=[];let rest=text;
 while(rest.length>limit){let cut=rest.lastIndexOf('\n\n',limit);if(cut<limit*.35)cut=rest.lastIndexOf('\n',limit);
 if(cut<limit*.35){cut=0;for(let i=limit-1;i>=Math.floor(limit*.35);i--)if(/[。！？.!?；;]/.test(rest[i])){cut=i+1;break;}}
 if(!cut)cut=limit;
 // Do not leave a whitespace-only final card after splitting a long event.
 if(cut<rest.length&&rest.slice(0,cut).trim()&&!rest.slice(cut).trim()){const earlier=rest.lastIndexOf("\n\n",Math.floor(cut*.8));cut=earlier>Math.floor(cut*.35)?earlier:Math.max(1,Math.floor(cut*.8));}
 if(cut<rest.length&&/[\uD800-\uDBFF]/.test(rest[cut-1]))cut--;
 result.push(rest.slice(0,cut));rest=rest.slice(cut);
 }if(rest)result.push(rest);return result;
}
type Meta=NonNullable<MemoryEntry['metadata']>;
type Raw=Record<string,string>;
type Coverage={group:string;part:number;total:number;rawCoverage?:Raw;manualSelection?:boolean};
type Unit={content:string;segments:SummarySegment[];covers:Coverage[];raw?:Raw;keys:string[];manual:boolean;owner:string;breakBefore?:boolean};
const strings=(x:unknown):string[]=>Array.isArray(x)?x.filter((v):v is string=>typeof v==='string'):[];
const raw=(x:unknown):Raw|undefined=>x&&typeof x==='object'&&!Array.isArray(x)?x as Raw:undefined;
const union=(xs:string[])=>[...new Set(xs)];
function recordUnion(xs:(Raw|undefined)[]):Raw|undefined{
 const result:Raw=Object.create(null), conflicts=new Set<string>();
 for(const x of xs)for(const [k,v] of Object.entries(x||{})){if(typeof v!=='string'||conflicts.has(k))continue;if(k in result&&result[k]!==v){delete result[k];conflicts.add(k);}else result[k]=v;}
 return Object.keys(result).length?result:undefined;
}
const hashText=(s:string)=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(36);};
const date=(e:MemoryEntry)=>String(e.metadata?.occurredFrom||String(e.metadata?.timeSpan||'').match(/^\d{4}-\d{2}-\d{2}/)?.[0]||e.createdAt);
export function compareMemoryChronology(a:MemoryEntry,b:MemoryEntry):number{
 const d=date(a).localeCompare(date(b));if(d)return d;
 if(sameSplit(a,b))return Number(a.metadata?.splitPart||0)-Number(b.metadata?.splitPart||0);
 return a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id);
}
function sameSplit(a:MemoryEntry,b:MemoryEntry):boolean{
 return !!a.metadata?.splitParentId&&a.metadata.splitParentId===b.metadata?.splitParentId&&a.metadata.summaryBatchId===b.metadata?.summaryBatchId&&a.metadata.splitTotal===b.metadata?.splitTotal;
}
/** Original summaries default to paragraph spacing. Exact split/merge units may have no separator. */
export function joinMemorySegments(segments:readonly SummarySegment[]):string{
 return segments.map((s,i)=>(i?(s.joinBefore??"\n\n"):"")+s.content).join('');
}
function segmentsOf(e:MemoryEntry):SummarySegment[]|undefined{
 const s=e.metadata?.summarySegments;
 if(!Array.isArray(s)||!s.length||!s.every(x=>typeof x?.content==='string'))return;
 const normalized=s.map(x=>({...x,sourceKeys:strings(x.sourceKeys)})) as SummarySegment[];
 const joined=joinMemorySegments(normalized);
 if(joined===e.content)return normalized;
 // Compatibility with the initial packer, which kept the inter-part separator on the card.
 if(joined+"\n\n"===e.content){const last=normalized.length-1;normalized[last]={...normalized[last],content:normalized[last].content+"\n\n"};return normalized;}
}
function existingCovers(e:MemoryEntry):Coverage[]{
 if(e.metadata?.sourceRevoked)return [];
 const list=[e.metadata?.splitCoverage,...(Array.isArray(e.metadata?.splitCoverages)?e.metadata.splitCoverages:[])];
 return list.filter((x):x is Coverage=>!!x&&typeof x==='object'&&typeof (x as Coverage).group==='string'&&Number.isInteger((x as Coverage).part)&&Number.isInteger((x as Coverage).total)&&(x as Coverage).part>=0&&(x as Coverage).part<(x as Coverage).total).map(c=>({...c,manualSelection:c.manualSelection??!!e.metadata?.manualSelection}));
}
function unitsOf(e:MemoryEntry,limit:number):Unit[]{
 const segments=segmentsOf(e), inherited=existingCovers(e), manual=!!e.metadata?.manualSelection;
 const rawEntry=e.metadata?.sourceRevoked?undefined:raw(e.metadata?.rawCoverage);
 const allKeys=strings(e.metadata?.summarizedEntryKeys);
 const originalSegments=Array.isArray(e.metadata?.summarySegments)?e.metadata.summarySegments:[];
 const legacySpan=String(e.metadata?.timeSpan||'').match(/\d{4}-\d{2}-\d{2}/g)||[];
 const source:SummarySegment[]=segments||[{content:e.content,sourceKeys:union(originalSegments.flatMap(s=>strings(s?.sourceKeys))),entryKeys:allKeys,occurredFrom:typeof e.metadata?.occurredFrom==='string'?e.metadata.occurredFrom:legacySpan[0],occurredTo:typeof e.metadata?.occurredTo==='string'?e.metadata.occurredTo:legacySpan.at(-1)}];
 // Preserve already split coverage as a single atomic unit when possible. Never claim a
 // fraction of such a unit covers its whole source if it has to be split again.
 if(inherited.length&&e.content.length<=limit)return [{content:e.content,segments:source.map(s=>({...s})),raw:rawEntry,covers:inherited,keys:allKeys,manual,owner:e.id}];
 const units:Unit[]=[];
 const keyCounts=new Map<string,number>();
 for(const s of source)for(const k of Object.keys(raw(s.rawCoverage)||{}))keyCounts.set(k,(keyCounts.get(k)||0)+1);
 source.forEach((s,index)=>{
  const text=s.content+(index<source.length-1?(source[index+1].joinBefore??"\n\n"):"");
  const pieces=splitMemoryText(text,limit);
  const exact=e.metadata?.sourceRevoked||inherited.length?undefined:recordUnion([Object.fromEntries(Object.entries(raw(s.rawCoverage)||{}).filter(([k])=>keyCounts.get(k)===1))]);
  const keys=union(s.entryKeys||allKeys);
  pieces.forEach((content,part)=>{
   const covers:Coverage[]=pieces.length>1&&exact?[{group:e.id+':segment:'+index,part,total:pieces.length,rawCoverage:exact,manualSelection:manual}]:[];
   const complete=pieces.length===1?exact:undefined;
   units.push({content,segments:[{...s,content,joinBefore:"",rawCoverage:complete}],keys,raw:complete,covers,manual,owner:e.id});
  });
 });
 // Parent-level raw coverage is valid only with the full original entry recalled. Avoid
 // changing the retention semantics of old memories with no per-event provenance.
 if(rawEntry&&units.length){
  const attributed=new Set(units.flatMap(u=>[...Object.keys(u.raw||{}),...u.covers.flatMap(c=>Object.keys(c.rawCoverage||{}))]));
  const remaining=recordUnion([Object.fromEntries(Object.entries(rawEntry).filter(([k])=>!attributed.has(k)))]);
  if(remaining)units.forEach((u,part)=>{if(units.length===1)u.raw=recordUnion([u.raw,remaining]);else u.covers.push({group:e.id+':entry',part,total:units.length,rawCoverage:remaining,manualSelection:manual});});
 }
 return units;
}
function appendSeparator(unit:Unit,separator:string){unit.content+=separator;const i=unit.segments.length-1;unit.segments[i]={...unit.segments[i],content:unit.segments[i].content+separator};}
function pack(units:Unit[],limit:number):Unit[][]{
 const groups:Unit[][]=[];let size=0;
 for(const u of units){if(!groups.length||size+u.content.length>limit||u.breakBefore){groups.push([]);size=0;}groups.at(-1)!.push(u);size+=u.content.length;}
 return groups;
}
function buildParts(base:MemoryEntry,units:Unit[],limit:number,batch:string):MemoryEntry[]{
 const groups=pack(units,limit),full=units.map(u=>u.content).join(''),hash=hashText(full);
 return groups.map((group,i)=>{
  const content=group.map(u=>u.content).join('');
  const summarySegments=group.flatMap(u=>u.segments.map((s,j)=>({...s,joinBefore:j===0?"":s.joinBefore})));
  const starts=summarySegments.map(s=>s.occurredFrom).filter((v):v is string=>!!v).sort(),ends=summarySegments.map(s=>s.occurredTo||s.occurredFrom).filter((v):v is string=>!!v).sort();
  const mixed=group.some(u=>u.manual!==group[0].manual);
  const covers=group.flatMap((u,j)=>[...u.covers,...(mixed&&u.raw?[{group:base.id+':merge:'+hash+':'+i+':'+j,part:0,total:1,rawCoverage:u.raw,manualSelection:u.manual}]:[])]);
  const keys=union(group.flatMap(u=>u.keys));
  const metadata:Meta={...base.metadata,summaryBatchId:batch,splitParentId:base.id,splitPart:i,splitTotal:groups.length,summarySegments,manualSelection:mixed?false:group[0].manual,rawCoverage:mixed?undefined:recordUnion(group.map(u=>u.raw)),splitCoverage:undefined,splitCoverages:covers.length?covers:undefined,summarizedEntryKeys:keys,occurredFrom:starts[0]||base.metadata?.occurredFrom,occurredTo:ends.at(-1)||base.metadata?.occurredTo,mergedSourceIds:union(group.map(u=>u.owner))};
  return {...base,id:i===0?base.id:base.id+'__split_'+hash+'_'+(i+1),content,embedding:undefined,metadata};
 });
}
export function splitMemoryEntry(entry:MemoryEntry):MemoryEntry[]{
 const limit=memoryContentLimit(entry.type);if(entry.content.length<=limit)return [entry];
 return buildParts(entry,unitsOf(entry,limit),limit,String(entry.metadata?.summaryBatchId||entry.id));
}
function completeSplit(entries:MemoryEntry[]):boolean{
 if(!entries.length||!entries.every(e=>sameSplit(e,entries[0])))return false;
 const total=Number(entries[0].metadata?.splitTotal);
 if(!Number.isInteger(total)||total!==entries.length||total<2)return false;
 return entries.map(e=>Number(e.metadata?.splitPart)).sort((a,b)=>a-b).every((n,i)=>n===i);
}
export function detectMemoryMergeGroups(entries:MemoryEntry[]):MemoryEntry[][]{
 const groups=new Map<string,MemoryEntry[]>();
 for(const e of entries){const m=e.metadata,p=m?.splitParentId;if(e.type!=='long_term'||typeof p!=='string'||!p||m?.sourceRevoked)continue;
  const key=JSON.stringify([e.characterId,p,m?.summaryBatchId,m?.splitTotal]);const g=groups.get(key)||[];g.push(e);groups.set(key,g);}
 return [...groups.values()].filter(g=>{
  if(!completeSplit(g))return false;
  // Existing edited-before-split batches are safe when every original hash still matches.
  const seq=[...g].sort((a,b)=>Number(a.metadata?.splitPart)-Number(b.metadata?.splitPart));
  const parent=String(seq[0].metadata?.splitParentId),hash=hashText(seq.map(e=>e.content).join("")); 
  if(seq[0].id!==parent||!seq.slice(1).every((e,i)=>e.id===parent+"__split_"+hash+"_"+(i+2)))return false;
  try{return planMemoryMerge(g).length<g.length;}catch{return false;}
 });
}
export function planMemoryMerge(entries:MemoryEntry[]):MemoryEntry[]{
 if(entries.length<2)throw new Error('至少选择两条记忆');
 const first=entries[0];if(entries.some(e=>e.characterId!==first.characterId||e.type!==first.type||e.metadata?.sourceRevoked))throw new Error('只能合并同一角色、同一类型且来源有效的记忆');
 if(new Set(entries.map(e=>e.id)).size!==entries.length)throw new Error('记忆重复');
 const ordered=[...entries].sort(completeSplit(entries)?(a,b)=>Number(a.metadata?.splitPart)-Number(b.metadata?.splitPart):compareMemoryChronology);
 const limit=memoryContentLimit(first.type),units:Unit[]=[];let forceBoundary=false;
 for(let i=0;i<ordered.length;i++){
  const e=ordered[i],next=ordered[i+1],own=unitsOf(e,limit);
  if(forceBoundary&&own.length){own[0].breakBefore=true;forceBoundary=false;}
  const contiguous=next&&sameSplit(e,next)&&Number(next.metadata?.splitPart)===Number(e.metadata?.splitPart)+1;
  if(next&&!contiguous&&own.length){
   const last=own.at(-1)!;
   if(last.content.length+2<=limit)appendSeparator(last,"\n\n");
   else forceBoundary=true;
  }
  units.push(...own);
 }
 const starts=ordered.map(e=>String(e.metadata?.occurredFrom||String(e.metadata?.timeSpan||"").match(/^\d{4}-\d{2}-\d{2}/)?.[0]||"")).filter(Boolean).sort(),ends=ordered.map(e=>String(e.metadata?.occurredTo||e.metadata?.occurredFrom||String(e.metadata?.timeSpan||"").match(/\d{4}-\d{2}-\d{2}/g)?.at(-1)||"")).filter(Boolean).sort();
 const metadata:Meta={...ordered[0].metadata,sourceSessionIds:union(ordered.flatMap(e=>strings(e.metadata?.sourceSessionIds))),manualSourceKeys:union(ordered.flatMap(e=>strings(e.metadata?.manualSourceKeys))),sourceRevoked:undefined,mergedFromIds:union(ordered.flatMap(e=>[e.id,...strings(e.metadata?.mergedFromIds)])),embeddingModel:undefined,occurredFrom:starts[0],occurredTo:ends.at(-1),timeSpan:undefined};
 const base={...ordered[0],sourceMessageIds:union(ordered.flatMap(e=>e.sourceMessageIds||[])),importance:Math.max(...ordered.map(e=>e.importance)),createdAt:ordered.map(e=>e.createdAt).sort()[0],updatedAt:ordered.map(e=>e.updatedAt).sort().at(-1)!,embedding:undefined,metadata};
 const batch=ordered[0].metadata?.summaryBatchId;
 return buildParts(base,units,limit,batch&&ordered.every(e=>e.metadata?.summaryBatchId===batch)?String(batch):'merge:'+base.id+':'+hashText(ordered.map(e=>e.id).join('|')));
}
