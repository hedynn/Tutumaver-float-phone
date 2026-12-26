// Editing must not orphan a custom debit or synthesize an unbacked payment.
// Exercise the actual editor and generic storage paths in an isolated database.
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
require('fake-indexeddb/auto');
const win = new JSDOM('', { url: 'https://fixture.invalid/' }).window;
win.indexedDB = indexedDB;
Object.assign(global, { window: win, document: win.document, localStorage: win.localStorage,
  CustomEvent: win.CustomEvent, StorageEvent: win.StorageEvent, Event: win.Event });
const { outputFiles } = require('esbuild').buildSync({ stdin: { resolveDir: process.cwd(), contents: `
  export * from './lib/chat-storage'; export * from './lib/chat-db'; export * from './lib/kv-db';
  export { parseAIResponse } from './lib/rich-message-parser';
` }, platform: 'node', bundle: true, packages: 'external', write: false, loader: { '.css': 'empty' } });
const mod = { exports: {} };
new Function('module', 'require', outputFiles[0].text)(mod, require);
const api = mod.exports;
const now = '2026-12-01T00:00:00.000Z';

(async () => {
  await api.hydrateKvDb();
  const privateSession = { id: 'private', contactId: 'char', unreadCount: 0 };
  const groupSession = { id: 'group', contactId: 'group', unreadCount: 0, isGroup: true, participantIds: ['char', 'other'] };
  await api.chatDb.sessions.bulkPut([privateSession, groupSession]);
  const base = { role: 'assistant', content: '', status: 'sent', createdAt: now, senderCharacterId: 'char' };
  const mediaData = { customCurrencyId: 'custom_fixture', amount: 1.23, status: 'pending', walletTransactionId: 'custom_chat_fixture',
    walletCustomMoney: { accountId: 'custom_fixture', amountMinor: 123, payer: 'role:char', recipient: 'user:default',
      name: '星币', unit: '枚', digits: 2, side: 'after' } };
  const privateCard = { ...base, id: 'private-card', sessionId: 'private', responseBatchId: 'paid-batch', order: 1, mediaType: 'transfer', mediaData };
  const groupCard = { ...base, id: 'group-card', sessionId: 'group', responseRoundId: 'paid-round', order: 1, mediaType: 'red_packet',
    mediaData: { ...mediaData, walletTransactionId: 'custom_chat_group', walletCustomMoney: { ...mediaData.walletCustomMoney,
      recipient: undefined, groupId: 'group', groupRecipients: ['role:char','role:other'], groupCount: 2 } } };
  const regular = { ...base, id: 'text', sessionId: 'private', responseBatchId: 'text-batch', order: 3, content: '原正文' };
  const groupText = { ...base, id: 'group-text', sessionId: 'group', responseRoundId: 'text-round', order: 3, content: '原群聊正文' };
  const incomplete = { ...base, id: 'incomplete', sessionId: 'private', responseBatchId: 'broken-batch', order: 4,
    mediaType: 'transfer', mediaData: { walletTransactionId: 'custom_chat_old_import', status: 'pending' } };
  await api.chatDb.messages.bulkPut([privateCard, groupCard, regular, groupText, incomplete]);
  await api.hydrateChatStorage();
  const debitKey = 'ai_phone_character_wallet_v1_char';
  await api.kvSetAsync(debitKey, JSON.stringify({ customAccounts: [{ id: 'custom_fixture', entries: [{ id:'custom_chat_fixture', amountMinor:-123 }] }] }));
  const ledger = api.kvGet(debitKey);
  const snapshot = () => structuredClone(['private','group'].map(room => api.loadChatMessages(room)));
  const before = snapshot();
  const stored = await api.chatDb.messages.toArray();
  const text = [{ content: '仅编辑邻近文本' }];
  const marker = api.parseAIResponse('[转账:custom_fixture 1.23:测试]', []).parts;
  assert.equal(marker[0].mediaData.customCurrencyId, 'custom_fixture');

  // Existing paid card cannot be deleted/re-keyed by editing a response.
  await assert.rejects(api.replaceResponseBatchWithParts('private', 'paid-batch', '新正文', text), /自定义货币卡片/);
  await assert.rejects(api.replaceGroupResponseRound('group', 'paid-round', '新正文', text), /自定义货币卡片/);
  await assert.rejects(api.replaceResponseBatchWithParts('private', 'broken-batch', '新正文', text), /自定义货币卡片/);
  // A regular text reply must not gain a pending custom card through editing.
  await assert.rejects(api.replaceResponseBatchWithParts('private', 'text-batch', '伪卡片', marker), /自定义货币卡片/);
  await assert.rejects(api.replaceGroupResponseRound('group', 'text-round', '伪卡片', marker), /自定义货币卡片/);
  assert.throws(() => api.replaceMessageWithParts(privateCard.id, text), /自定义货币卡片/);
  assert.throws(() => api.replaceMessageWithParts(regular.id, marker), /自定义货币卡片/);
  assert.throws(() => api.updateChatMessage(privateCard.id, { mediaType: undefined, mediaData: undefined }), /自定义货币卡片/);
  assert.throws(() => api.updateChatMessage(regular.id, { mediaType: 'transfer', mediaData }), /自定义货币卡片/);
  assert.throws(() => api.updateChatMessage(incomplete.id, { mediaData: {} }), /自定义货币卡片/);
  assert.throws(() => api.updateMessageMediaData(groupCard.id, { ...groupCard.mediaData, amount: 999 }), /自定义货币卡片/);
  assert.throws(() => api.updateMessageMediaStatus(privateCard.id, 'received'), /自定义货币卡片/);
  assert.throws(() => api.deleteChatMessage(privateCard.id), /未结算/);
  assert.throws(() => api.deleteChatMessagesFrom(privateCard.id), /未结算/);
  assert.throws(() => api.deleteChatMessagesByIds('private', [regular.id,privateCard.id]), /未结算/);
  assert.throws(() => api.retractChatMessage(groupCard.id), /未结算/);
  assert.throws(() => api.clearChatSessionMessages('group'), /未结算/);
  assert.throws(() => api.deleteChatSession('private'), /未结算/);
  assert(api.loadChatSessions().some(s => s.id === 'private'));
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(await api.chatDb.messages.toArray(), stored);
  assert.equal(api.kvGet(debitKey), ledger);

  // Non-financial edits remain available, and a payment's ordinary text
  // may be edited without changing its immutable original media data.
  api.updateChatMessage(privateCard.id, { content: '补充说明' });
  assert.deepEqual(api.loadChatMessages('private').find(m => m.id === privateCard.id).mediaData, mediaData);
  const replaced = await api.replaceResponseBatchWithParts('private', 'text-batch', '正常编辑', [{ content: '正常编辑' }]);
  assert.equal(replaced[0].content, '正常编辑');
  assert.equal(api.kvGet(debitKey), ledger);
  const claimed = { ...privateCard, id:'claimed-card', responseBatchId:undefined, order:5,
    mediaData:{...mediaData,status:'received',walletDepositTransactionId:'custom_chat_received'} };
  const refunded = { ...groupCard, id:'refunded-card', responseRoundId:undefined, order:5,
    mediaData:{...groupCard.mediaData,status:'declined',walletRefundTransactionId:'custom_chat_refund'} };
  const restoredReset = { ...privateCard, id:'reset-card', responseBatchId:undefined, order:6,
    mediaData:{...mediaData,walletTransactionId:'custom_chat_reset'} };
  for (const msg of [claimed,refunded,restoredReset]) api.upsertImportedChatMessage(msg);
  await api.flushPendingChatMessages();
  api.deleteChatMessage(claimed.id);
  api.retractChatMessage(refunded.id);
  assert.equal(api.kvGet(debitKey), ledger);
  assert.throws(() => api.deleteChatMessage(restoredReset.id), /未结算/);
  const resetLedger=JSON.stringify({customAccounts:[],resetAt:'2026-12-02T00:00:00.000Z',blockedMessageIds:['reset-card'],
    processedReferences:{'custom-send:message:reset-card':{id:'custom_chat_reset',cardId:'custom_fixture'}}});
  await api.kvSetAsync(debitKey, resetLedger);
  api.deleteChatMessage(restoredReset.id);
  assert.equal(api.kvGet(debitKey),resetLedger);
  assert(!api.loadChatMessages('private').some(m=>m.id===claimed.id||m.id===restoredReset.id));
  assert(api.loadChatMessages('group').find(m=>m.id===refunded.id).isRetracted);
  console.log('PASS custom payment edit/delete: pending debit and proof protected; completed/reset histories removable with ledger unchanged; normal text edit unchanged');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { api.chatDb.close(); win.close(); });
