import { isUserCommunicationName, stageSharedCommunicationRows } from "./checkphone-communications";
import type { CheckPhoneCommitCollector, CheckPhoneMessagesPayload, CheckPhoneMessageThread } from "./checkphone-config";
import { loadSms } from "./sms-storage";
import { resolveUserIdentity } from "./settings-storage";
import { checkPhoneRecordDate, sortCheckPhoneRecords } from "./checkphone-record-date";

export function mergeSmsIntoCheckPhone(characterId: string, payload: CheckPhoneMessagesPayload, collect?: CheckPhoneCommitCollector): CheckPhoneMessagesPayload {
  const state = loadSms();
  const virtual = state.threads.filter(t => t.characterId === characterId && t.identityId !== "real" && state.messages.some(m => m.threadId === t.id && m.delivered))
    .sort((a,b) => b.updatedAt-a.updatedAt);
  const real = state.threads.find(t => t.characterId === characterId && t.identityId === "real" && state.messages.some(m => m.threadId === t.id && m.delivered));
  const selected = [...(real ? [real] : []), ...virtual];
  const projected: CheckPhoneMessageThread[] = selected.map(t => {
    const records = state.messages.filter(m => m.threadId === t.id && m.delivered);
    const last = records.at(-1)!;
    const label = t.identityId === "real" ? resolveUserIdentity(characterId, "chat")?.name || state.realNumber || "用户" : t.number || "陌生号码";
    return { id: `sms:${t.id}`, avatarPersonId: t.identityId === "real" ? "user" : undefined, sender: label, preview: last.original, timeLabel: new Date(last.createdAt).toLocaleString("zh-CN", {month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}), kind: "personal", messages: records.map(m => ({ id:m.id, text:m.original, translated:m.direction==="incoming" && m.translated!==m.original ? m.translated : undefined, timeLabel:new Date(m.createdAt).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit"}), direction: m.direction === "outgoing" ? "incoming" : "outgoing" })) };
  });
  const generated = stageSharedCommunicationRows(characterId,"sms",payload.threads.filter(t => !t.id.startsWith("sms:") && !isUserCommunicationName(characterId,t.sender)), collect);
  return { ...payload, threads: [...projected, ...generated], featuredThreadId: projected[0]?.id ?? generated[0]?.id };
}

/** Display limits apply at read time, after the full snapshot has been saved. */
export function checkPhoneSmsDisplay(threads: CheckPhoneMessageThread[], referenceIso?:string) {
  const native = new Map(loadSms().threads.map(thread => [`sms:${thread.id}`, thread]));
  const seen = new Set<string>();
  const normal: CheckPhoneMessageThread[] = [];
  const blocked: CheckPhoneMessageThread[] = [];
  let virtualCount = 0;
  const generatedCount = threads.filter(thread => !native.has(thread.id)).length;
  const activeVirtualLimit = 25 - Math.min(15, generatedCount);
  function timestamp(thread: CheckPhoneMessageThread) {
    const original = native.get(thread.id);
    if (original) {
      const date=new Date(original.updatedAt);
      return Number.isFinite(date.getTime()) ? Date.UTC(date.getFullYear(),date.getMonth(),date.getDate(),date.getHours(),date.getMinutes(),date.getSeconds(),date.getMilliseconds()) : null;
    }
    // Rank by the actual latest label, never a recalled thread's first-day ID.
    return checkPhoneRecordDate(thread.timeLabel,referenceIso).order;
  }
  for (const thread of sortCheckPhoneRecords(threads,timestamp)) {
    const source = native.get(thread.id);
    const key = source?.identityId !== "real" && source?.number ? `virtual:${source.number}` : thread.id;
    if (seen.has(key)) continue;
    seen.add(key);
    if (source && source.identityId !== "real") {
      if (source.blockedByCharacter) {
        blocked.push(thread);
        continue;
      }
      // Keep some ordinary conversation slots available even with many active virtual numbers.
      if (virtualCount >= activeVirtualLimit) continue;
      virtualCount++;
    }
    normal.push(thread);
  }
  const visible = normal.slice(0, blocked.length ? 24 : 25);
  return { normal: visible, more: normal.slice(visible.length), blocked: blocked.slice(0, 25 - visible.length) };
}
