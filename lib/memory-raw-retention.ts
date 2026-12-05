import type { MemoryEntry, MemoryConfig } from "./memory-types";
import type { UnifiedRecentItem } from "./short-term-assembler";
import type { ChatMessage } from "./chat-storage";
import { chatMemoryRawVersion, isAutomaticMemorySource } from "./memory-classification";

type ActorRecall = {id:string; entries: readonly MemoryEntry[]};
type Coverage = {auto: Map<string, Set<string>>; manual: Map<string, Set<string>>};
function coverage(entries: readonly MemoryEntry[]): Coverage {
    const result: Coverage = {auto:new Map(),manual:new Map()};
    const completeGroups=new Map<string,{parts:Set<number>;total:number;raw:unknown;entry:MemoryEntry}>();
    for(const entry of entries){
        if(entry.metadata?.sourceRevoked)continue;
        const records=[entry.metadata?.splitCoverage,...(Array.isArray(entry.metadata?.splitCoverages)?entry.metadata.splitCoverages:[])] as ({group:string;part:number;total:number;rawCoverage:unknown;manualSelection?:boolean}|undefined)[];
        for(const c of records){if(!c||typeof c.group!=="string"||!Number.isInteger(c.part)||!Number.isInteger(c.total)||c.part<0||c.part>=c.total)continue;
          const manual=c.manualSelection??!!entry.metadata?.manualSelection,key=JSON.stringify([c.group,manual,c.total,c.rawCoverage]);
          const g=completeGroups.get(key)||{parts:new Set<number>(),total:c.total,raw:c.rawCoverage,entry:{...entry,metadata:{...entry.metadata,manualSelection:manual}}};
          g.parts.add(c.part);completeGroups.set(key,g);
        }
    }
    const covered:MemoryEntry[]=[...entries,...[...completeGroups.values()].filter(g=>g.parts.size===g.total).map(g=>({...g.entry,metadata:{...g.entry.metadata,rawCoverage:g.raw}}))];
    for (const entry of covered) {
        if (entry.type !== "long_term" || entry.metadata?.sourceRevoked) continue;
        const rows = entry.metadata?.rawCoverage;
        if (!rows || typeof rows !== "object" || Array.isArray(rows)) continue;
        const map = entry.metadata?.manualSelection ? result.manual : result.auto;
        for (const [key,value] of Object.entries(rows)) {
            if (typeof value !== "string") continue;
            const versions = map.get(key) || new Set<string>(); versions.add(value); map.set(key, versions);
        }
    }
    return result;
}
type RawItem = {key?:string;version?:string;daily:boolean;group?:string;stream?:string;side?:string;units:number;actors:string[];protected?:boolean};
function newestWindow(records: RawItem[], eligible: boolean[], limit: number): Set<number> {
    const keep = new Set<number>();
    const last = new Map<string,{side:string;keep:boolean}>();
    const groups=new Map<string,boolean>();
    let count = 0;
    for (let i=records.length-1;i>=0;i--) {
        if (!eligible[i]) continue;
        const r=records[i];if(r.group){if(groups.has(r.group)){if(groups.get(r.group))keep.add(i);continue;}const within=count<limit;groups.set(r.group,within);if(within)keep.add(i);count+=Math.max(1,r.units);continue;}
        const previous = r.stream && r.side ? last.get(r.stream) : undefined;
        if (previous && previous.side===r.side) { if(previous.keep)keep.add(i); continue; }
        const within = count < limit;
        if (within) keep.add(i);
        count += Math.max(1,r.units);
        if (r.stream && r.side) last.set(r.stream,{side:r.side,keep:within});
    }
    return keep;
}
/** Only omit a raw item when the exact revision is covered by a summary actually recalled
 * for every actor who knew that item. No deletions, network calls, or guessing legacy provenance. */
export function pruneSummarizedRaw(items: UnifiedRecentItem[], history: ChatMessage[], recalls: ActorRecall[], config: MemoryConfig, appId: string): UnifiedRecentItem[] {
    if (!items.length || !recalls.length) return items;
    const actors=recalls.map(r=>r.id), maps=new Map(recalls.map(r=>[r.id,coverage(r.entries)]));
    const lastHistory = [...items].reverse().find(i=>i.kind==="history");
    const rows: RawItem[] = items.map(item=>{
        if(item.kind==="event") return {key:item.rawKey,version:item.rawVersion,daily:item.daily??isAutomaticMemorySource(item.sourceApp),group:item.memoryCountGroup||item.memoryEventGroup,stream:item.memoryStream,side:item.memorySide,units:item.memoryUnits||1,actors:item.knownByCharacterIds?.length?item.knownByCharacterIds:actors};
        const m=history[item.historyIndex];
        const isChat=appId==="chat"||appId==="group_chat";
        return {key:isChat&&m?(appId==="group_chat"?`chat:group:${m.sessionId}:${m.id}`:`chat:direct::${m.id}`):undefined,version:m?chatMemoryRawVersion(m):undefined,
          daily:isChat,stream:m?`chat:${m.sessionId}`:undefined,side:m?.role,units:1,actors,protected:item===lastHistory||!m||m.role==="system"||Boolean(m.mediaType?.startsWith('tool_')||m.nativeToolResult)};
    });
    const has=(r:RawItem,mode:"auto"|"manual")=>!!r.key&&!!r.version&&r.actors.length>0&&r.actors.every(id=>maps.get(id)?.[mode].get(r.key!)?.has(r.version!));
    const auto=rows.map(r=>has(r,"auto")), manual=rows.map(r=>has(r,"manual"));
    const keepAuto=newestWindow(rows,rows.map(r=>r.daily),Math.max(0,config.automaticRawRetention??200));
    const keepManual=newestWindow(rows,rows.map((r,i)=>!r.daily||manual[i]),Math.max(0,config.manualRawRetention??40));
    return items.filter((_,i)=>rows[i].protected||(!auto[i]&&!manual[i])||(auto[i]&&keepAuto.has(i))||(manual[i]&&keepManual.has(i)));
}
