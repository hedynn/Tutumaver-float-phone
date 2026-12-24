import {
  appendCheckPhoneHistoricalRun, supportsCheckPhoneHistoricalRun, validateCheckPhoneHistoricalPeriod, isHistoricalCommunicationApp,
  type CheckPhoneHistoricalPeriod,
} from "./checkphone-historical-run";
import type { Character } from "./character-types";
import { CHECKPHONE_APP_SPECS, type CheckPhoneAppId } from "./checkphone-config";
import { generateCheckPhoneAppBatch } from "./checkphone-engine";
import { isCheckPhoneRefreshing, runCheckPhoneBatch } from "./checkphone-refresh-tracker";
import {
  readPhoneSnapshotCache, savePhoneHistoricalSimulation, savePhoneSnapshot, loadCheckPhoneUnreadAppIds, saveCheckPhoneUnreadAppIds,
} from "./checkphone-storage";
import { prepareCheckPhoneTwitterBatch } from "./twitter-checkphone-bridge";
import { prepareCheckPhoneWalletBatch, prepareCheckPhoneWalletHistoricalBatch } from "./wallet-life-generation";
import { buildCheckPhoneHistoricalCommunicationPolicy } from "./checkphone-communications";

export function generateCheckPhoneSelection(activeCharacter: Character, selectedBatchAppIds: CheckPhoneAppId[], historicalPeriod?: CheckPhoneHistoricalPeriod) {
  if (historicalPeriod) return generateHistoricalRun(activeCharacter.id,selectedBatchAppIds,historicalPeriod);
  return runCheckPhoneBatch(activeCharacter.id, selectedBatchAppIds, async (owns) => {
    const characterId = activeCharacter.id;
    const updated: CheckPhoneAppId[] = [];
    const errors: string[] = [];
    try {
      const nativeSections = new Map<CheckPhoneAppId, {
        prompt: string;
        apply: (section: string) => string | void;
      }>();
      const runnable: CheckPhoneAppId[] = [];
      for (const id of selectedBatchAppIds) {
        try {
          if (id === "assets") nativeSections.set(id, prepareCheckPhoneWalletBatch(characterId));
          if (id === "x") nativeSections.set(id, prepareCheckPhoneTwitterBatch(activeCharacter));
          runnable.push(id);
        } catch (error) {
          errors.push(`${CHECKPHONE_APP_SPECS[id].label}：${error instanceof Error ? error.message : "无法生成"}`);
        }
      }

      if (runnable.length > 0) {
        const result = await generateCheckPhoneAppBatch(
          characterId,
          runnable,
          Object.fromEntries([...nativeSections].map(([id, section]) => [id, section.prompt])),
        );
        if (result.error) errors.push(result.error);
        const now = new Date().toISOString();
        for (const item of result.items) {
          const id = item.appId;
          if (item.payload === null) {
            errors.push(item.error || `${CHECKPHONE_APP_SPECS[id].label}未返回可用内容`);
            continue;
          }
          try {
            if (!owns(id)) throw new Error("已有更新的请求，跳过旧结果");
            const native = nativeSections.get(id);
            if (native) {
              if (typeof item.payload !== "string") throw new Error("返回格式有误");
              const warning = native.apply(item.payload);
              if (warning) errors.push(warning);
            } else {
              // Compare against the snapshot that actually supplied the prompt.
              // No await between this check and savePhoneSnapshot updating the cache.
              const previous = readPhoneSnapshotCache(characterId, id);
              if (previous !== item.source) throw new Error("生成期间内容已变更，跳过旧结果");
              const saved = await savePhoneSnapshot({
                id: `${characterId}:${id}`,
                characterId,
                appId: id,
                generatedAt: previous?.generatedAt ?? now,
                updatedAt: now,
                summary: item.summary,
                payload: item.payload,
              }, true, item.commit, () => owns(id));
              if (!saved) throw new Error("本地保存或共享同步未完成，请在数据管理中重试本地保存");
            }
            updated.push(id);
          } catch (error) {
            errors.push(`${CHECKPHONE_APP_SPECS[id].label}：${error instanceof Error ? error.message : "保存失败"}`);
          }
        }
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "批量生成失败");
    }
    if (updated.length) {
      saveCheckPhoneUnreadAppIds(characterId, [...loadCheckPhoneUnreadAppIds(characterId), ...updated]);
    }
    return {
      success: errors.length === 0,
      message: [`已更新 ${updated.length}/${selectedBatchAppIds.length} 个应用。`, ...errors].join(" "),
    };
  });
}

async function generateHistoricalRun(characterId: string, selected: CheckPhoneAppId[], period: CheckPhoneHistoricalPeriod) {
  validateCheckPhoneHistoricalPeriod(period);
  const ids = [...new Set(selected)];
  if (!ids.length || ids.some(id=>!supportsCheckPhoneHistoricalRun(id))) {
    return { success:false,message:"所选应用不支持历史模拟，未发送请求。" };
  }
  if (ids.some(id=>isCheckPhoneRefreshing(`${characterId}:${id}`))) {
    return { success:false,message:"所选应用正在生成，请稍后重试。" };
  }
  return runCheckPhoneBatch(characterId,ids,async owns=>{
    const errors:string[]=[];
    let wallet:ReturnType<typeof prepareCheckPhoneWalletHistoricalBatch>|undefined;
    if(ids.includes("assets")){
      try {wallet=prepareCheckPhoneWalletHistoricalBatch(characterId,period);}
      catch(error){errors.push("资产："+(error instanceof Error ? error.message : "无法补充历史账单"));}
    }
    let runnable=ids.filter(id=>id!=="assets"||wallet);
    let beforePolicy:ReturnType<typeof buildCheckPhoneHistoricalCommunicationPolicy>|undefined;
    if(runnable.some(isHistoricalCommunicationApp)){
      try {beforePolicy=buildCheckPhoneHistoricalCommunicationPolicy(characterId);}
      catch{errors.push("无法核对通信身份，已跳过历史通信。");runnable=runnable.filter(id=>!isHistoricalCommunicationApp(id));}
    }
    if(!runnable.length)return {success:false,message:errors.join(" ")||"没有可补的应用"};
    const result = await generateCheckPhoneAppBatch(characterId,runnable,wallet?{assets:wallet.prompt}:{},period);
    if(result.error)errors.push(result.error);
    let communicationPolicy:ReturnType<typeof buildCheckPhoneHistoricalCommunicationPolicy>|undefined;
    if(beforePolicy){
      try {
        const previous=beforePolicy,current=buildCheckPhoneHistoricalCommunicationPolicy(characterId);
        communicationPolicy={
          allowNpcName:name=>previous.allowNpcName(name)&&current.allowNpcName(name),
          allowGroupName:name=>previous.allowGroupName(name)&&current.allowGroupName(name),
          allowGroupText:text=>previous.allowGroupText(text)&&current.allowGroupText(text),
          isOwnerName:name=>previous.isOwnerName(name)&&current.isOwnerName(name),
        };
      }catch{errors.push("身份核对失败，未写入历史通信。");}
    }
    const updated: CheckPhoneAppId[]=[];
    let added=0,rejected=0;
    for(const item of result.items){
      const id=item.appId;
      if(!supportsCheckPhoneHistoricalRun(id)) continue;
      const label=CHECKPHONE_APP_SPECS[id].label;
      if(!item.payload){errors.push(item.error || `${label}没有可补的模拟记录`);continue;}
      if(id==="assets"){
        if(!owns(id)||!wallet||typeof item.payload!=="string"){errors.push("资产结果已过期或格式有误，未结算");continue;}
        try {
          const patch=await wallet.apply(item.payload);
          added+=patch.count;rejected+=patch.skipped;
          if(patch.count)updated.push(id);else errors.push("资产没有新的合规历史账单");
        } catch(error){errors.push("资产："+(error instanceof Error?error.message:"历史结算失败"));}
        continue;
      }
      if(!owns(id) || readPhoneSnapshotCache(characterId,id)!==item.source){
        errors.push(`${label}已有更新，未写入旧结果`);continue;
      }
      try {
        const patch=appendCheckPhoneHistoricalRun(id,item.source,item.payload,period,communicationPolicy);
        rejected+=patch.rejected;
        if(!patch.added) { errors.push(`${label}没有新的合规日期记录`); continue; }
        const now=new Date().toISOString();
        const saved=await savePhoneHistoricalSimulation({
          id:`${characterId}:${id}`,characterId,appId:id,payload:patch.payload,
          generatedAt:item.source?.generatedAt ?? now,updatedAt:item.source?.updatedAt ?? now,summary:item.source?.summary,
        },item.source);
        if(!saved) throw new Error("保存失败，未覆盖现有内容");
        updated.push(id);added+=patch.added;
      } catch(error){errors.push(`${label}：${error instanceof Error ? error.message : "写入失败"}`);}
    }
    if(updated.length) saveCheckPhoneUnreadAppIds(characterId,[...loadCheckPhoneUnreadAppIds(characterId),...updated]);
    const summary=added ? `已追加 ${added} 条历史模拟记录，未覆盖现有内容。` : "未追加新的历史模拟记录。";
    return {success:added>0 && errors.length===0,message:[summary,rejected ? `已忽略 ${rejected} 条不合规或重复内容。` : "",...errors].filter(Boolean).join(" ")};
  });
}
