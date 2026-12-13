import { chatMemoryRawVersion } from "./memory-classification";
import { loadChatMessages, loadChatSessions } from './chat-storage';
import { loadCharacters } from './character-storage';
import { resolveUserIdentity, resolveAuxiliaryApiConfig } from './settings-storage';
import { canHearCallMessage } from './call-participation';
import { simpleLLMCall } from './api-helpers';
import { loadMemoryConfig } from './memory-storage';
import { DEFAULT_SUMMARIZATION_PROMPT, type MemoryEntry } from './memory-types';

export type ChatMemoryRow = { id: string; sessionId: string; at: string; speaker: string; text: string; isUser: boolean; rawKey: string; rawVersion: string };
export function memorySelectionSessions(characterId: string) {
  return loadChatSessions().filter(s => s.isGroup ? s.participantIds?.includes(characterId) : s.contactId === characterId);
}
export function chatMemoryRows(characterId: string, sessionId: string): ChatMemoryRow[] {
  if (!memorySelectionSessions(characterId).some(s => s.id === sessionId)) return [];
  const names = new Map(loadCharacters().map(c => [c.id, c.name]));
  const session = loadChatSessions().find(s => s.id === sessionId)!;
  const user = resolveUserIdentity(characterId, 'chat')?.name || '用户';
  return loadChatMessages(sessionId).filter(m => !m.isRetracted && m.status !== 'failed' && m.status !== 'sending'
    && (m.role === 'user' || m.role === 'assistant') && canHearCallMessage(m, characterId)
    && !['tool_notice', 'tool_result', 'tool_call', 'memory_write_request'].includes(m.mediaType || '')
    && !(m.mediaType === 'app_card' && m.mediaData?.appName === 'reverse_phone'))
    .map(m => ({ id: m.id, sessionId, at: m.createdAt, isUser: m.role === 'user', rawKey: session.isGroup ? `chat:group:${session.id}:${m.id}` : `chat:direct::${m.id}`, rawVersion: chatMemoryRawVersion(m),
      speaker: m.role === 'user' ? user : m.senderName || names.get(m.senderCharacterId || session.contactId) || '角色',
      text: [m.mediaType ? `[${m.mediaType === 'audio' ? '语音' : m.mediaType === 'image' ? '图片' : m.mediaType}]` : '', m.content || m.mediaData?.label || ''].filter(Boolean).join(' '),
    })).filter(m => m.text.trim()).sort((a,b) => a.at.localeCompare(b.at));
}
export function localChatDay(at: string) {
  const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function filterChatMemoryRows(rows: ChatMemoryRow[], from: string, to: string, dates: string[] = []) {
  const start = from ? new Date(from).getTime() : -Infinity;
  const end = to ? new Date(to).getTime() + (to.length === 16 ? 59999 : 0) : Infinity;
  if (Number.isNaN(start) || Number.isNaN(end) || start > end) return [];
  return rows.filter(r => new Date(r.at).getTime() >= start && new Date(r.at).getTime() <= end && (!dates.length || dates.includes(localChatDay(r.at))));
}
/** Exactly one summary call. No embedding, counters, watermark, deduplication, or persistence. */
export async function draftChatMemory(characterId: string, rows: readonly ChatMemoryRow[]): Promise<MemoryEntry> {
  if (!rows.length) throw Error('所选范围没有有效消息');
  const api = resolveAuxiliaryApiConfig('memorySummaryApiConfigId');
  if (!api) throw Error('请在辅助 API 绑定中配置记忆总结 API');
  const name = loadCharacters().find(c => c.id === characterId)?.name || '角色';
  const events = rows.map(r => `[${r.at}] ${r.speaker}：${r.text}`).join('\n');
  const prompt = (loadMemoryConfig().summarizationPrompt || DEFAULT_SUMMARIZATION_PROMPT)
    .replace(/\{\{char\}\}/gi, name).replace(/\{\{earliest\}\}/gi, rows[0].at)
    .replace(/\{\{latest\}\}/gi, rows.at(-1)!.at).replace(/\{\{events\}\}/gi, events);
  const result = await simpleLLMCall(api, [{role:'user',content:prompt}], {appId:"memory",temperature:.3,label:`手动选择提炼·${name}`});
  if (!result.content?.trim() || result.wasTruncated || result.error) throw Error(result.error || '总结为空或被截断，请缩小范围重试');
  const now = new Date().toISOString();
  return {id:`mem_manual_${crypto.randomUUID()}`,characterId,sourceApp:'chat',type:'long_term',content:result.content.trim(),importance:.8,createdAt:now,updatedAt:now,sourceMessageIds:rows.map(r=>r.id),
    metadata:{origin:'user_manual',manualSelection:true,rawCoverage:Object.fromEntries(rows.map(r=>[r.rawKey,r.rawVersion])),manualSourceKeys:rows.map(r=>`${r.sessionId}:${r.id}`),occurredFrom:localChatDay(rows[0].at),occurredTo:localChatDay(rows.at(-1)!.at),sourceSessionIds:[...new Set(rows.map(r=>r.sessionId))]}};
}
