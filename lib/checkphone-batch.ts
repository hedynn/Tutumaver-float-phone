import type { Character } from "./character-types";
import { CHECKPHONE_APP_SPECS, type CheckPhoneAppId } from "./checkphone-config";
import { generateCheckPhoneAppBatch } from "./checkphone-engine";
import { runCheckPhoneBatch } from "./checkphone-refresh-tracker";
import {
  readPhoneSnapshotCache, savePhoneSnapshot, loadCheckPhoneUnreadAppIds, saveCheckPhoneUnreadAppIds,
} from "./checkphone-storage";
import { prepareCheckPhoneTwitterBatch } from "./twitter-checkphone-bridge";
import { prepareCheckPhoneWalletBatch } from "./wallet-life-generation";

export function generateCheckPhoneSelection(activeCharacter: Character, selectedBatchAppIds: CheckPhoneAppId[]) {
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
              }, true);
              if (!saved) throw new Error("未保存，请在数据管理中重试本地保存");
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
