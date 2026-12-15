import { currentPhoneVisit, phoneVisits } from "./checkphone-access";
import { requestPhonePlay } from "./checkphone-engine";
import { addPlaySummonReply, getPlayThread } from "./checkphone-play";

export const PHONE_PLAY_SUMMON_CHANGED = "checkphone-play-summon-changed";

type SummonTask =
  | { state: "pending"; visitId: string; done: Promise<void> }
  | { state: "failed"; visitId: string; error: string };

// Persisted thread IDs already include the visit ID. Keep finished errors only
// during an open visit so reopening that conversation can still explain failures.
const jobs = new Map<string, SummonTask>();

export function getPhonePlaySummon(threadId: string): SummonTask | undefined {
  return jobs.get(threadId);
}

function notify() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PHONE_PLAY_SUMMON_CHANGED));
}

export function startPhonePlaySummon(threadId: string) {
  if (jobs.get(threadId)?.state === "pending") return;
  const thread = getPlayThread(threadId);
  const active = currentPhoneVisit();
  const visit = active && phoneVisits().find(row => row.id === active.id);
  if (!thread || !visit || visit.endedAt || visit.undone || visit.chatUndone || visit.settled
    || thread.visitId !== visit.id || thread.owner !== visit.owner || thread.committed || thread.removed) {
    throw new Error("本次聊天已结束");
  }
  if (thread.isUser) throw new Error("收件人为你自己；退出查手机后，在自己的 Chat 回复。");

  const { id: visitId, owner } = visit;
  const { peerId, peer } = thread;
  const messages = [...thread.base, ...thread.messages];
  const instruction = peerId
    ? `你是收件角色，正在和账号主人聊天。以下为实际消息，direction=outgoing是对方发来，incoming是你发出。你不知道实际操作者，可按语气产生怀疑但不凭空确认。只输出JSON：{"reply":"你在当前窗口的回复正文","askUser":"如果你怀疑是user代发，可发到你与user的Chat里试探的一句话，否则空串"}。不输出动作协议、总结或快照。\n${JSON.stringify(messages.slice(-50))}`
    : `模拟NPC ${peer}，根据以下聊天自然回复，只输出一句或一段回复正文：${JSON.stringify(messages.slice(-40))}`;

  const done = Promise.resolve().then(async () => {
    try {
      const reply = await requestPhonePlay(peerId || owner, instruction);
      let body = reply, ask = "";
      if (peerId) {
        try {
          const parsed = JSON.parse(reply.replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, ""));
          if (typeof parsed.reply === "string") {
            body = parsed.reply;
            ask = typeof parsed.askUser === "string" ? parsed.askUser : "";
          }
        } catch {}
      }
      addPlaySummonReply(threadId, visitId, owner, body, ask);
      jobs.delete(threadId);
    } catch (error) {
      const openVisit = currentPhoneVisit();
      const currentVisit = phoneVisits().find(row => row.id === visitId);
      const currentThread = getPlayThread(threadId);
      if (openVisit?.id === visitId && currentVisit && !currentVisit.undone && !currentVisit.chatUndone
        && !currentVisit.endedAt && currentThread && !currentThread.committed && !currentThread.removed) {
        jobs.set(threadId, { state: "failed", visitId, error: error instanceof Error ? error.message : String(error) });
      } else {
        jobs.delete(threadId);
      }
    } finally {
      notify();
    }
  });
  jobs.set(threadId, { state: "pending", visitId, done });
  notify();
}

export async function waitForPhonePlaySummons(visitId: string) {
  const waiting: Promise<void>[] = [];
  for (const [threadId, job] of jobs) {
    if (job.visitId !== visitId) continue;
    if (job.state === "pending") waiting.push(job.done);
    else jobs.delete(threadId);
  }
  await Promise.all(waiting);
}
