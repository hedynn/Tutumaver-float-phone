import {kvGet,kvSet,registerDynamicPrefix} from './kv-db';
export type MemoryRunState={baseline?:string;historyPending?:boolean;retryAfter?:number;error?:string;lastAttempt?:number;failures?:number;pending?:number;paused?:boolean;rangeFrom?:string;rangeTo?:string;completedBatches?:number;totalBatches?:number;processedEvents?:number;lastProgressAt?:number;activeTask?:"summary"|"core";coreRebuildId?:string;coreRebuildCompletedIds?:string[];tokenEstimateRatio?:number;tokenEstimateModel?:string;lastPromptTokens?:number;lastEstimatedTokens?:number};
const PREFIX='ai_phone_memory_run_v2_';registerDynamicPrefix(PREFIX);
export function memoryRunState(id:string):MemoryRunState{try{return JSON.parse(kvGet(PREFIX+id)||'{}')}catch{return {}}}
export function updateMemoryRunState(id:string,patch:Partial<MemoryRunState>){kvSet(PREFIX+id,JSON.stringify({...memoryRunState(id),...patch}));if(typeof window!=='undefined')window.dispatchEvent(new Event('memory-run-updated'));}
const locks=new Set<string>();
const controllers=new Map<string,AbortController>();
export const memoryRunSignal=(id:string)=>controllers.get(id)?.signal;
export function pauseMemoryRun(id:string){updateMemoryRunState(id,{paused:true});controllers.get(id)?.abort();}
export function resumeMemoryRun(id:string){updateMemoryRunState(id,{paused:false,error:undefined,retryAfter:0});}
/** Shared by manual, automatic and core work; never queue hidden follow-up calls. */
export async function withMemoryRun<T>(id:string,run:()=>Promise<T>,busy:T):Promise<T>{if(locks.has(id))return busy;locks.add(id);controllers.set(id,new AbortController());try{return await run()}finally{locks.delete(id);controllers.delete(id)}}
export function memoryRunFailed(id:string,error:string){const n=(memoryRunState(id).failures||0)+1;updateMemoryRunState(id,{error,failures:n,retryAfter:Date.now()+Math.min(3600000,600000*2**Math.min(n-1,3))});}
export function memoryRunSucceeded(id:string){updateMemoryRunState(id,{error:undefined,failures:0,lastAttempt:Date.now(),retryAfter:0,activeTask:undefined});}
