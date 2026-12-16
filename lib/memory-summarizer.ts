import {memoryRunState,updateMemoryRunState,withMemoryRun,memoryRunFailed,memoryRunSucceeded,memoryRunSignal} from "./memory-runtime";
import {acknowledgeMemoryEvents} from "./memory-storage";
import { timelineEntryKey, isAutomaticMemoryEvent, rawCoverageForTimeline } from "./memory-classification";
import { memoryOccurredDay, type SummarySegment } from "./memory-event-meta";
// lib/memory-summarizer.ts
// Auto-summarization engine: summarizes short-term events into long-term memories.
// Trigger: every N events (configurable). Short-term events are NOT deleted after summarization.

import type { MemoryEntry } from "./memory-types";
import { DEFAULT_SUMMARIZATION_PROMPT } from "./memory-types";
import {
    loadMemoryConfig,
    loadMemoryEntries,
    saveMemoryEntry,
    deleteMemoryEntries,
    getEventCounter,
    getLastSummarizedTimestamp,
    setLastSummarizedTimestamp,
    incrementCoreMemoryCounter,
} from "./memory-storage";
import { resolveAuxiliaryApiConfig } from "./settings-storage";
import { loadNativeTimeline, formatTimelineForSummarization, filterTimelineByAllowedSources, type NativeTimelineEntry } from "./short-term-assembler";
import { simpleLLMCall } from "./api-helpers";
import { maybeRunCoreMemoryPipeline } from "./core-memory-builder";
import { estimateTokens, takeTokenBoundedPrefix } from "./token-counter";


// Providers sometimes emit real line breaks inside an otherwise complete
// JSON string. Escape just those characters; never invent missing delimiters.
function escapeSummaryJsonWhitespace(json: string): string {
    let inString = false;
    let escaped = false;
    let result = "";
    for (const char of json) {
        if (escaped) {
            result += char;
            escaped = false;
        } else if (inString && char === "\\") {
            result += char;
            escaped = true;
        } else if (char === '"') {
            result += char;
            inString = !inString;
        } else if (inString && (char === "\n" || char === "\r" || char === "\t")) {
            result += JSON.stringify(char).slice(1, -1);
        } else {
            result += char;
        }
    }
    return result;
}

function parseSummarySegments(text: string): unknown[] | null {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    const looksStructured = /^\s*(?:```(?:json)?\s*)?\{/i.test(text)
        || (start >= 0 && /^\{\s*"segments"\s*:/.test(text.slice(start)));
    if (start < 0 || end < start) return looksStructured ? [] : null;
    const candidate = text.slice(start, end + 1);
    let parsed: unknown;
    try {
        parsed = JSON.parse(candidate);
    } catch {
        if (!looksStructured) return null;
        try { parsed = JSON.parse(escapeSummaryJsonWhitespace(candidate)); }
        catch { return []; }
    }
    const segments = (parsed as { segments?: unknown } | null)?.segments;
    return Array.isArray(segments) ? segments : looksStructured ? [] : null;
}

/**
 * Check if summarization should run based on event counter, then execute.
 * Trigger: counter >= summarizationEventInterval.
 * API config is resolved from auxiliary binding (global, not per-character).
 */
export async function maybeRunSummarization(
    characterId: string,
    characterName: string
): Promise<void> {
    const config=loadMemoryConfig();
    const state=memoryRunState(characterId);
    if(!config.autoSummarizeEnabled){if(config.autoBuildCoreEnabled)await maybeRunCoreMemoryPipeline(characterId,characterName);return;}if(state.paused||(state.retryAfter||0)>Date.now())return;
    if(!state.baseline){updateMemoryRunState(characterId,{baseline:new Date().toISOString(),historyPending:true,error:'检测到旧历史，请在记忆库选择范围补总结'});acknowledgeMemoryEvents(characterId,getEventCounter(characterId));return;}
    if(getEventCounter(characterId)<config.summarizationEventInterval){
      if(config.autoBuildCoreEnabled)await maybeRunCoreMemoryPipeline(characterId,characterName);return;
    }
    const summaryResult = await runSummarizationPipeline(characterId,characterName,{automatic:true});
    // Summary and core rebuild share one per-character lock. Chain only after the
    // summary task has released it, so there is no overlapping or duplicate request.
    if (summaryResult.success && config.autoBuildCoreEnabled) {
        await maybeRunCoreMemoryPipeline(characterId,characterName);
    }
}

/**
 * Run the full summarization pipeline.
 * Reads events since last summarization, summarizes them, saves as long-term memory.
 * Does NOT delete short-term events — they are only trimmed by token budget elsewhere.
 * API config is resolved from auxiliary binding (global, not per-character).
 */
async function runSummarizationBatchUnlocked(
    characterId: string,
    characterName: string,
    options?: {
        force?: boolean;
        automatic?: boolean;
        selectedEntries?: NativeTimelineEntry[];
        draftOnly?: boolean;
        /** 手动指定总结起点（覆盖进度水位线）；force 为真时忽略 */
        sinceTimestamp?: string;
    }
): Promise<{ success: boolean; error?: string; draft?: MemoryEntry }> {
    const config = loadMemoryConfig();
    const counterAtStart=getEventCounter(characterId);
    const countBoundary=[memoryRunState(characterId).baseline,getLastSummarizedTimestamp(characterId)].filter(Boolean).sort().at(-1);

    // Resolve API from auxiliary binding
    const apiConfig = resolveAuxiliaryApiConfig("memorySummaryApiConfigId");
    if (!apiConfig) {
        return { success: false, error: "未配置记忆总结 API（请在绑定配置 → 辅助API绑定中设置）" };
    }

    // Read native app data (chat messages, moments) directly — no separate event log
    const afterTimestamp = options?.force
        ? undefined
        : options?.sinceTimestamp ?? (options?.automatic ? countBoundary : getLastSummarizedTimestamp(characterId));
    // 记忆来源开关同样作用于长期总结：被关掉的来源不进总结素材。
    // 进度水位线取「过滤后」最后一条的时间，因此关掉的来源不会把水位线推过头，
    // 但已被水位线越过的内容重新打开后也不会回补——这一点在设置里已注明。
    let allEntries = filterTimelineByAllowedSources(
        options?.selectedEntries ?? loadNativeTimeline(characterId, afterTimestamp ? { afterTimestamp, summaryWatermark: !options?.sinceTimestamp } : undefined),
        config.shortTermAllowedSources,
    ).filter(entry => Boolean(options?.selectedEntries) || isAutomaticMemoryEvent(entry)); // Independent events are available only through explicit selection.

    if (!options?.selectedEntries) {
        const already = new Set((await loadMemoryEntries(characterId)).flatMap(e => Array.isArray(e.metadata?.summarizedEntryKeys) ? e.metadata.summarizedEntryKeys as string[] : []));
        allEntries = allEntries.filter(e => !already.has(timelineEntryKey(e)) || (e.sourceApp==='moments'&&!!afterTimestamp&&e.timestamp>afterTimestamp)); // The watermark limits an old post to newly added comments/likes.
    }
    allEntries.sort((a,b) => a.timestamp.localeCompare(b.timestamp) || String(a.recordedAt||"").localeCompare(String(b.recordedAt||"")) || timelineEntryKey(a).localeCompare(timelineEntryKey(b)));
    if (allEntries.length < 1) {
        if (!options?.draftOnly && !options?.selectedEntries) acknowledgeMemoryEvents(characterId,counterAtStart);
        return { success: false, error: allEntries.length === 0 ? "没有可总结的事件" : "没有可总结的事件" };
    }

    // A manually selected draft is a user-owned snapshot. It must never advance
    // automatic counters/deduplication, call embedding, or split into hidden requests.
    if (options?.selectedEntries && options.draftOnly) {
        const formatted = formatTimelineForSummarization(allEntries);
        if (!formatted) return { success: false, error: "格式化事件数据失败" };
        const { eventsText, earliest, latest } = formatted;
        const template = config.summarizationPrompt?.trim() || DEFAULT_SUMMARIZATION_PROMPT;
        const prompt = template.replace(/\{\{char\}\}/gi, characterName)
            .replace(/\{\{earliest\}\}/gi, earliest).replace(/\{\{latest\}\}/gi, latest)
            .replace(/\{\{events\}\}/gi, eventsText);
        const result = await simpleLLMCall(apiConfig, [{ role: "user", content: prompt }], {appId:"memory",
            temperature: 0.3, signal:memoryRunSignal(characterId), label: `手动选择提炼·${characterName}`,
        });
        if (memoryRunSignal(characterId)?.aborted || result.error || !result.content?.trim() || result.wasTruncated) {
            return { success: false, error: result.error || "总结为空或被截断，未保存" };
        }
        const now = new Date().toISOString();
        return { success: true, draft: {
            id: `mem_manual_${crypto.randomUUID()}`, characterId,
            sourceApp: allEntries[0].sourceApp as MemoryEntry["sourceApp"],
            type: "long_term", content: result.content.trim(), importance: 0.8,
            createdAt: now, updatedAt: now,
            metadata: {
                origin: "user_manual", manualSelection: true,
                manualSourceKeys: allEntries.map(timelineEntryKey),
                rawCoverage: rawCoverageForTimeline(allEntries),
                sourceSessionIds: [...new Set(allEntries.map(e => e.sessionId || e.groupSessionId).filter(Boolean))],
                occurredFrom: memoryOccurredDay(allEntries[0].timestamp),
                occurredTo: memoryOccurredDay(allEntries.map(e => e.occurredTo || e.timestamp).sort().at(-1)!),
            },
        } };
    }

    // One chronological batch, bounded by locally estimated tokens rather than event count.
    // API model context metadata is not exposed by ApiConfig, so use a conservative adjustable budget.
    const available=allEntries;
    const promptOverhead=estimateTokens(config.summarizationPrompt?.trim()||DEFAULT_SUMMARIZATION_PROMPT)+1600;
    const calibrationModel=`${apiConfig.provider}:${apiConfig.defaultModel}`;
    const previousCalibration=memoryRunState(characterId);
    const tokenRatio=Math.min(2,Math.max(0.5,previousCalibration.tokenEstimateModel===calibrationModel?previousCalibration.tokenEstimateRatio||1:1));
    const targetEstimatedInput=Math.min(120000,Math.max(32000,Math.floor(64000/tokenRatio)));
    const batchBudget=Math.max(12000,targetEstimatedInput-promptOverhead-6000); // reserve output and safety margin
    const batch=takeTokenBoundedPrefix(available,e=>`[${e.timestamp}] ${e.content}`,batchBudget);
    const selected=batch.selected;
    if(!selected.length)return {success:false,error:'单条事件已超过本地总结 Token 预算，原文保留；请先拆分该事件'};
    allEntries=selected;
    const template=config.summarizationPrompt?.trim()||DEFAULT_SUMMARIZATION_PROMPT;
    const eventsTextForBatch=selected.map((e,i)=>`[e${i}] [${e.timestamp}] ${e.content}`).join("\n");
    const request=template.replace(/\{\{char\}\}/gi,characterName).replace(/\{\{earliest\}\}/gi,selected[0].timestamp).replace(/\{\{latest\}\}/gi,selected.at(-1)!.timestamp).replace(/\{\{events\}\}/gi,eventsTextForBatch)+
      '\n按完整事件/日期分段，保留关键事实，不按每句拆分。每段正文尽量不超过3000字；内容多时多段，不遗漏或截断。返回JSON {"segments":[{"entryIds":["e0"],"content":"事实总结"}]}，entryIds只能引用本批实际提供的编号，每段只能写所引用事件。字符串中的换行请用 \\n 转义，不要直接在双引号内换行。';
    updateMemoryRunState(characterId,{pending:available.length,rangeFrom:selected[0].timestamp,rangeTo:selected.at(-1)!.timestamp,activeTask:'summary'});
    const estimatedPromptTokens=estimateTokens(request)+4;
    const result=await simpleLLMCall(apiConfig,[{role:'user',content:request}],{appId:"memory",temperature:.3,signal:memoryRunSignal(characterId),label:`${options?.automatic?'自动记忆总结':'历史补总结'}·${characterName}·${selected.length}事件/${batch.usedTokens}估算Token`});
    if(result.usage?.prompt_tokens&&result.usage.prompt_tokens>0){const observed=result.usage.prompt_tokens/Math.max(1,estimatedPromptTokens);const old=memoryRunState(characterId).tokenEstimateRatio||observed;updateMemoryRunState(characterId,{tokenEstimateRatio:Math.min(2,Math.max(0.5,old*0.7+observed*0.3)),tokenEstimateModel:calibrationModel,lastPromptTokens:result.usage.prompt_tokens,lastEstimatedTokens:estimatedPromptTokens});}
    if(memoryRunSignal(characterId)?.aborted)return {success:false,error:"总结已暂停，原文与已有进度保留"};
    if(!result.content?.trim()||result.error||result.wasTruncated)return {success:false,error:result.error||'总结为空或被截断，未保存'};
    const structured = parseSummarySegments(result.content);
    if (structured && !structured.length) return {success:false,error:"总结 JSON 格式不完整或没有有效分段，原文和进度保留"};
    const segments:SummarySegment[]=[];const covered=new Set<string>();
    const rows=structured||[{entryIds:selected.map((_,i)=>`e${i}`),content:result.content.trim()}];
    for(const value of rows){if(!value||typeof value!=='object')continue;const row=value as {entryIds?:unknown;content?:unknown};if(typeof row.content!=='string'||!row.content.trim()||!Array.isArray(row.entryIds))continue;
      const entries=[...new Set(row.entryIds)].flatMap(id=>typeof id==='string'&&/^e\d+$/.test(id)&&selected[Number(id.slice(1))]?[selected[Number(id.slice(1))]]:[]).filter(e=>!covered.has(timelineEntryKey(e))).sort((a,b)=>selected.indexOf(a)-selected.indexOf(b));if(!entries.length)continue;
      entries.forEach(e=>covered.add(timelineEntryKey(e)));
      segments.push({sourceKeys:[...new Set(entries.flatMap(e=>e.sourceKeys||[]))],entryKeys:entries.map(timelineEntryKey),rawCoverage:rawCoverageForTimeline(entries),content:row.content.trim(),occurredFrom:memoryOccurredDay(entries[0].timestamp),occurredTo:memoryOccurredDay(entries.at(-1)!.occurredTo||entries.at(-1)!.timestamp)});
    }
    if(!segments.length)return {success:false,error:'没有有效的事件总结，原文和进度保留'};
    const processed=selected.filter(e=>covered.has(timelineEntryKey(e)));
    const summary=segments.map(s=>s.content).join("\n\n");
    // Keep lexical recall; segmentation never fans out embedding API calls.
    allEntries=processed;
    // Determine sourceApp: use the most common source among summarized entries
    const sourceCounts = new Map<string, number>();
    for (const e of allEntries) {
        sourceCounts.set(e.sourceApp, (sourceCounts.get(e.sourceApp) || 0) + 1);
    }
    let dominantSource = "chat";
    let maxCount = 0;
    for (const [src, count] of sourceCounts) {
        if (count > maxCount) { dominantSource = src; maxCount = count; }
    }
    const sourceSessionIds = Array.from(new Set(
        allEntries
            .map(entry => entry.sessionId)
            .filter((sessionId): sessionId is string => Boolean(sessionId)),
    ));

    // Save as long-term memory
    const now = new Date().toISOString();
    const longTermEntry: MemoryEntry = {
        id: `mem_lt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        characterId,
        sourceApp: dominantSource as MemoryEntry["sourceApp"],
        type: "long_term",
        content: summary,
        importance: 0.8,
        createdAt: now,
        updatedAt: now,
        metadata: {
            summaryBatchId: `summary:${characterId}:${allEntries[0].timestamp}:${allEntries.at(-1)!.timestamp}`,
            summarizedEvents: allEntries.length,
            summarizedEntryKeys: allEntries.map(timelineEntryKey),
            rawCoverage: rawCoverageForTimeline(allEntries),
            summarySegments: segments,
            embeddingModel: undefined,
            occurredFrom: memoryOccurredDay(allEntries[0].timestamp),
            occurredTo: memoryOccurredDay(allEntries.map(e => e.occurredTo || e.timestamp).sort().at(-1)!),
            timeSpan: `${selected[0].timestamp} ~ ${selected.at(-1)!.timestamp}`,
            sourceSessionIds,
        },
    };
    if (options?.draftOnly) return { success: true, draft: longTermEntry };
    await saveMemoryEntry(longTermEntry);

    if(!options?.selectedEntries){
      // Only a contiguous successfully covered prefix may advance the timestamp cursor.
      if(processed.length===selected.length){const watermark=selected.map(e=>e.recordedAt||e.timestamp).sort().at(-1)!;const previous=getLastSummarizedTimestamp(characterId);setLastSummarizedTimestamp(characterId,previous&&previous>watermark?previous:watermark);}
      acknowledgeMemoryEvents(characterId,Math.min(counterAtStart,processed.filter(e=>!countBoundary||(e.recordedAt||e.timestamp)>countBoundary).reduce((n,e)=>n+Math.max(1,e.memoryUnits||1),0)));
    }
    updateMemoryRunState(characterId,{pending:Math.max(0,available.length-processed.length),processedEvents:(memoryRunState(characterId).processedEvents||0)+processed.length,lastProgressAt:Date.now(),...(options?.force&&available.length===processed.length?{historyPending:false}:{})});
    // Retention is counted by logical batches and never includes core memories.
    const stored=(await loadMemoryEntries(characterId)).filter(e=>e.type==='long_term');const batches=[...new Set(stored.map(e=>String(e.metadata?.summaryBatchId||e.id)))];
    if(batches.length>config.maxLongTermEntries){const remove=new Set(batches.slice(0,batches.length-config.maxLongTermEntries));await deleteMemoryEntries(stored.filter(e=>remove.has(String(e.metadata?.summaryBatchId||e.id))).map(e=>e.id));}
    incrementCoreMemoryCounter(characterId); // Core work is deferred to another activity, never chained here.
    console.log(`[MemorySummarizer] Summarized ${allEntries.length} entries → long-term memory parts`);
    return { success: true };
}


/** A single user action drains the selected historical range in chronological batches.
 * Each batch is committed before the next request; failures stop without losing prior progress.
 */
async function runSummarizationUnlocked(
    characterId:string,
    characterName:string,
    options?:Parameters<typeof runSummarizationBatchUnlocked>[2],
):Promise<{success:boolean;error?:string;draft?:MemoryEntry}> {
    if(options?.draftOnly||options?.selectedEntries) return runSummarizationBatchUnlocked(characterId,characterName,options);
    let completed = false;
    let batches = 0;
    updateMemoryRunState(characterId,{completedBatches:0,processedEvents:0,activeTask:'summary'});
    while (batches < 10000) {
        if (memoryRunSignal(characterId)?.aborted) return {success:false,error:'总结已暂停，已完成批次保留'};
        const result = await runSummarizationBatchUnlocked(characterId,characterName,options);
        if (!result.success) {
            if (completed && /没有可总结的事件/.test(result.error||'')) break;
            return result;
        }
        completed = true;
        batches++;
        updateMemoryRunState(characterId,{completedBatches:batches,lastProgressAt:Date.now()});
        if (options?.automatic) {
            updateMemoryRunState(characterId, { activeTask: undefined });
            return result;
        }
        // An empty follow-up pass would acknowledge unrelated events received mid-request.
        if (memoryRunState(characterId).pending === 0) break;
        // The batch function advances the watermark/dedup keys. Reloading it on the next
        // iteration yields only the not-yet-covered chronological suffix.
    }
    if (!completed) return {success:false,error:'没有可总结的事件'};
    if (batches >= 10000) return {success:false,error:'本次连续处理达到安全批次数上限；已完成批次保留，可恢复后继续'};
    updateMemoryRunState(characterId,{pending:0,...(options?.force?{historyPending:false}:{}),activeTask:undefined});
    return {success:true};
}


export async function runSummarizationPipeline(characterId:string,characterName:string,options?:Parameters<typeof runSummarizationUnlocked>[2]):ReturnType<typeof runSummarizationUnlocked>{
 return withMemoryRun(characterId,async()=>{try{const result=await runSummarizationUnlocked(characterId,characterName,options);if(!options?.draftOnly&&!memoryRunSignal(characterId)?.aborted){if(result.success)memoryRunSucceeded(characterId);else memoryRunFailed(characterId,result.error||'总结失败');}return result;}catch(error){if(!options?.draftOnly)memoryRunFailed(characterId,String(error));throw error;}},{success:false,error:'该角色已有记忆任务进行中，请稍后继续'});
}

