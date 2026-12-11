import {memoryRunState,updateMemoryRunState,withMemoryRun,memoryRunFailed,memoryRunSucceeded,memoryRunSignal} from "./memory-runtime";
import {acknowledgeCoreEvents} from "./memory-storage";
import { memoryDateLabel } from "./memory-event-meta";
import { estimateTokens, takeTokenBoundedPrefix } from "./token-counter";
import type { MemoryEntry } from "./memory-types";
import { DEFAULT_CORE_MEMORY_PROMPT } from "./memory-types";
import {
    loadMemoryConfig,
    loadMemoryEntriesByType,
    saveMemoryEntry,
    getCoreMemoryCounter,
} from "./memory-storage";
import { resolveAuxiliaryApiConfig } from "./settings-storage";
import { simpleLLMCall } from "./api-helpers";

type CoreTimelineItem = {
    id: string;
    timestamp: string;
    content: string;
    sourceApp: MemoryEntry["sourceApp"];
    sourceSessionIds: string[];
};

function eventTimestamp(entry: MemoryEntry): string {
    const value = String(entry.metadata?.occurredFrom || entry.metadata?.occurredTo || entry.createdAt);
    return value.length === 10 ? `${value}T00:00:00.000Z` : value;
}

function formatCoreTimelineForSummarization(entries: CoreTimelineItem[]) {
    if (!entries.length) return null;
    return {
        eventsText: entries.map(entry => `- [${entry.timestamp}] ${entry.content}`).join("\n"),
        earliest: entries[0].timestamp,
        latest: entries[entries.length - 1].timestamp,
    };
}

/**
 * Both automatic maintenance and the manual "summarize" action are incremental.
 * A long-term entry is pending exactly when no currently existing core entry
 * references its ID. This makes deleting one core entry naturally release its
 * source entries for a later summary, without touching the long-term records.
 * Clearing all core entries releases all long-term entries for a fresh rebuild.
 */
async function runCoreMemoryUnlocked(
    characterId: string,
    characterName: string,
    options?: { force?: boolean; automatic?: boolean },
): Promise<{ success: boolean; error?: string; rebuiltCount?: number }> {
    const config = loadMemoryConfig();
    const counterAtStart = getCoreMemoryCounter(characterId);
    const [allLongTermEntries, existingCoreEntries] = await Promise.all([
        loadMemoryEntriesByType(characterId, "long_term"),
        loadMemoryEntriesByType(characterId, "core"),
    ]);
    if (!allLongTermEntries.length) return { success: false, error: "没有可用于总结核心记忆的长期记忆" };

    // Recompute coverage from live core records every run. Do not rely on a
    // permanent watermark: deleting a core record must make its sources pending.
    const coveredIds = new Set<string>();
    for (const core of existingCoreEntries) {
        const ids = core.metadata?.sourceLongTermIds;
        if (Array.isArray(ids)) for (const id of ids) coveredIds.add(String(id));
    }

    const entries: CoreTimelineItem[] = allLongTermEntries
        .filter(entry => !coveredIds.has(entry.id))
        .map(entry => ({
            id: entry.id,
            timestamp: eventTimestamp(entry),
            content: `${memoryDateLabel(entry)} ${entry.content}`,
            sourceApp: entry.sourceApp,
            sourceSessionIds: Array.isArray(entry.metadata?.sourceSessionIds) ? entry.metadata.sourceSessionIds.map(String) : [],
        }))
        .sort((a,b) => a.timestamp.localeCompare(b.timestamp) || a.id.localeCompare(b.id));

    if (!entries.length) {
        acknowledgeCoreEvents(characterId, counterAtStart);
        updateMemoryRunState(characterId, { pending: 0, activeTask: undefined, lastProgressAt: Date.now() });
        return { success: true, rebuiltCount: 0 };
    }

    const apiConfig = resolveAuxiliaryApiConfig("memorySummaryApiConfigId");
    if (!apiConfig) return { success: false, error: "未配置记忆总结 API（请在绑定配置 → 辅助API绑定中设置）" };

    const promptTemplate = config.coreMemoryPrompt?.trim() || DEFAULT_CORE_MEMORY_PROMPT;
    const promptOverhead = estimateTokens(promptTemplate) + 1800;
    const calibrationModel = `${apiConfig.provider}:${apiConfig.defaultModel}`;
    const priorState = memoryRunState(characterId);
    const tokenRatio = Math.min(2,Math.max(0.5,priorState.tokenEstimateModel===calibrationModel?priorState.tokenEstimateRatio||1:1));
    const targetEstimatedInput = Math.min(120000,Math.max(32000,Math.floor(64000/tokenRatio)));
    const batchBudget = Math.max(12000,targetEstimatedInput-promptOverhead-6000);
    let savedCount = 0;

    updateMemoryRunState(characterId, {
        activeTask: "core",
        pending: entries.length,
        processedEvents: 0,
        completedBatches: 0,
        rangeFrom: entries[0].timestamp,
        rangeTo: entries[entries.length - 1].timestamp,
        lastProgressAt: Date.now(),
    });

    // The in-memory remaining list is a chronological prefix. Every successful
    // save commits sourceLongTermIds atomically with the core entry; after an
    // interruption the next invocation recalculates coverage from persisted data.
    while (entries.length) {
        if (memoryRunSignal(characterId)?.aborted) return {success:false,error:"核心记忆总结已暂停，已完成批次保留"};
        const batch = takeTokenBoundedPrefix(entries,e=>`[${e.timestamp}] ${e.content}`,batchBudget);
        if (!batch.selected.length) return {success:false,error:"单条长期记忆已超过核心总结 Token 预算，原文保留；请先拆分该条记忆"};
        const limited = batch.selected;
        const formatted = formatCoreTimelineForSummarization(limited);
        if (!formatted) return {success:false,error:"格式化核心记忆数据失败"};
        const prompt = promptTemplate
            .replace(/\{\{char\}\}/gi,characterName)
            .replace(/\{\{earliest\}\}/gi,formatted.earliest)
            .replace(/\{\{latest\}\}/gi,formatted.latest)
            .replace(/\{\{events\}\}/gi,formatted.eventsText)
            .replace(/\{\{longTermMemories\}\}/gi,formatted.eventsText)
            + "\n你正在把新增的长期记忆整理为更高层次的核心记忆。只总结本批长期记忆中新增的事实、发展和稳定信息；同一事件在多条素材中重复出现时应合并，不要重复叙述。不要把不同日期或存在冲突的事实擅自合并；保留可核实的时间、人物、关系变化、承诺和结果。";

        const estimatedPromptTokens = estimateTokens(prompt) + 4;
        const result = await simpleLLMCall(
            apiConfig,
            [{role:"user",content:prompt}],
            {appId:"memory",temperature:0.3,signal:memoryRunSignal(characterId),label:`${options?.automatic?"自动":"手动"}核心记忆·${characterName}·${limited.length}条/${batch.usedTokens}估算Token`},
        );
        if(result.usage?.prompt_tokens&&result.usage.prompt_tokens>0){const observed=result.usage.prompt_tokens/Math.max(1,estimatedPromptTokens);const old=memoryRunState(characterId).tokenEstimateRatio||observed;updateMemoryRunState(characterId,{tokenEstimateRatio:Math.min(2,Math.max(0.5,old*0.7+observed*0.3)),tokenEstimateModel:calibrationModel,lastPromptTokens:result.usage.prompt_tokens,lastEstimatedTokens:estimatedPromptTokens});}
        if (memoryRunSignal(characterId)?.aborted) return {success:false,error:"核心记忆总结已暂停，已完成批次保留"};
        if (result.error || !result.content?.trim() || result.wasTruncated) return {success:false,error:result.error || (result.wasTruncated ? "核心记忆结果疑似被截断，未保存" : "核心记忆总结结果为空")};

        const sourceCounts = new Map<string,number>();
        for (const entry of limited) sourceCounts.set(entry.sourceApp,(sourceCounts.get(entry.sourceApp)||0)+1);
        const dominantSource = [...sourceCounts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0] as MemoryEntry["sourceApp"] || "chat";
        const now = new Date().toISOString();
        const coreEntry: MemoryEntry = {
            id:`mem_core_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,
            characterId,sourceApp:dominantSource,type:"core",content:result.content.trim(),importance:0.95,createdAt:now,updatedAt:now,
            metadata:{
                coreBuildMode:"incremental",
                summarizedLongTermEntries:limited.length,
                sourceLongTermIds:limited.map(entry=>entry.id),
                occurredFrom:limited[0].timestamp,
                occurredTo:limited[limited.length-1].timestamp,
                timeSpan:`${formatted.earliest} ~ ${formatted.latest}`,
                sourceSessionIds:[...new Set(limited.flatMap(entry=>entry.sourceSessionIds))],
            },
        };
        await saveMemoryEntry(coreEntry);
        savedCount++;
        updateMemoryRunState(characterId, {
            pending: entries.length-limited.length,
            processedEvents: (memoryRunState(characterId).processedEvents||0)+limited.length,
            completedBatches: savedCount,
            rangeTo: limited[limited.length-1].timestamp,
            lastProgressAt: Date.now(),
        });
        entries.splice(0,limited.length);
    }

    acknowledgeCoreEvents(characterId, counterAtStart);
    updateMemoryRunState(characterId,{pending:0,activeTask:undefined,lastProgressAt:Date.now()});
    return {success:true,rebuiltCount:savedCount};
}

export async function maybeRunCoreMemoryPipeline(characterId:string,characterName:string):Promise<void>{
    const config=loadMemoryConfig();
    const state=memoryRunState(characterId);
    if(!config.autoBuildCoreEnabled||state.paused||(state.retryAfter||0)>Date.now())return;
    if(getCoreMemoryCounter(characterId)<config.coreSummarizationInterval)return;
    await runCoreMemoryPipeline(characterId,characterName,{automatic:true});
}

/** Manual and automatic core maintenance intentionally share incremental semantics. */
export async function runCoreMemoryPipeline(characterId:string,characterName:string,options?:{force?:boolean;automatic?:boolean}):ReturnType<typeof runCoreMemoryUnlocked>{
    return withMemoryRun(characterId,async()=>{
        try{
            const result=await runCoreMemoryUnlocked(characterId,characterName,options);
            if(memoryRunSignal(characterId)?.aborted)return result;
            if(result.success)memoryRunSucceeded(characterId);else memoryRunFailed(characterId,result.error||"核心提炼失败");
            return result;
        }catch(error){memoryRunFailed(characterId,String(error));throw error;}
    },{success:false,error:"该角色已有记忆任务进行中，请稍后继续"});
}
