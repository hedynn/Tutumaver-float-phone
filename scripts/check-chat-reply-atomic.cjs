const assert = require("node:assert/strict");
const fs = require("node:fs");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");
require("fake-indexeddb/auto");

const dom = new JSDOM("<main></main>", { url: "https://fixture.invalid/" });
for (const name of ["window", "document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) global[name] = name === "window" ? dom.window : dom.window[name];
window.indexedDB = indexedDB;
global.fetch = () => { throw new Error("No provider calls in this test"); };
const fixture = `
export { chatDb } from "./lib/chat-db";
export { hydrateKvDb } from "./lib/kv-db";
export { isChatWalletSessionCommitBusy, hydrateChatStorage, loadChatMessages, loadChatSessions, replaceGroupResponseRound,
         replaceResponseBatchWithParts, compareChatMessages, upsertImportedChatMessage,
         editChatMessage, retractChatMessage, deleteChatMessage, reassignChatSessionMessages,
         updateMessageMediaData, replaceMessageWithParts, getLastVisibleSessionMessage } from "./lib/chat-storage";
export { isChatReplyPhoto, replyTextWithoutPhotoDirectives } from "./lib/chat-reply-photo";
export { parseAIResponse } from "./lib/rich-message-parser";
export { parseGroupChatResponse } from "./lib/group-chat-engine";`;
const compiled = esbuild.buildSync({
  stdin: { contents: fixture, resolveDir: process.cwd() },
  jsx: "automatic", bundle: true, platform: "node", write: false,
});
const mod = { exports: {} };
new Function("module", "require", compiled.outputFiles[0].text)(mod, require);
const api = mod.exports;

const source = fs.readFileSync("components/chat/chat-room.tsx", "utf8");
const editor = source.slice(source.indexOf("    const closeReplyEditor ="), source.indexOf("    const handleMessagePointerDown ="));
const editorJs = esbuild.transformSync(editor, { loader: "ts" }).code;
function createReplyEditor(session, {customStatusActive = false, bodyOnly = false} = {}) {
  const group = !!session.isGroup;
  const draft = bodyOnly ? "纯正文编辑" : group ? "[A]: [状态栏]心情=平静[/状态栏]\n\n新的正文\n\n[表情包:抱]\n\n新的结尾\n[B]: [状态栏]心情=开心[/状态栏]\n\n乙的结尾"
                      : "[状态栏]心情=安心[/状态栏]\n\n新的正文\n\n[表情包:抱]\n\n新的结尾";
  const state = { closed: 0, toasts: [], states: [], sync: 0, saving: { current: false } };
  let counter = 0;
  const scope = {
    ...api, session, customStatusActive, editingResponseContent: draft, editingResponseRoundId: group ? "round" : null,
    editingResponseBatchId: group ? null : "batch",
    savingEditedResponseRef: state.saving, setSavingEditedResponse: value => state.states.push(value), setActiveMessageId: () => {},
    setEditingResponseBatchId: () => {}, setEditingResponseRoundId: () => {},
    setEditingResponseContent: value => { if (!value) state.closed++; },
    showChatToast: text => state.toasts.push(text), syncMessagesFromStorage: () => state.sync++, applyEditTextRegex: text => text,
    groupCharacters: [{id:"A",name:"A"}, {id:"B",name:"B"}], hasKnownGroupSenderPrefix: () => true,
    getLatestCharacterStateValues: () => [], getLatestStateValues: () => [], createResponseBatchId: () => "new-" + (++counter),
    applyGroupSelfNicknameTag: (_s, _id, text) => text, FACE_SCENE_ID: "face-scene",
    stripInvalidStickerParts: parts => parts, normalizeEditedAssistantParts: parts => parts,
    canCarryFoldedPanel: part => !part.mediaType, resolveGroupQuoteMetadata: () => ({}), extractTextToolDirectiveText: () => "",
  };
  const controls = new Function(...Object.keys(scope), editorJs + "\nreturn {closeReplyEditor, handleEditResponseSave};")(...Object.values(scope));
  return { ...controls, state };
}

(async () => {
  await api.hydrateKvDb();
  const { messages, sessions } = api.chatDb;
  const sample = ["direct", "group"].map(id => ({ id, contactId: id === "direct" ? "char" : "group_id", updatedAt: "2026-01-01T00:00:00Z",
    ...(id === "group" ? { isGroup: true, groupName: "样本群", participantIds: ["A", "B"] } : {}) }));
  const originId = "letters-sample";
  for (const session of sample) {
    const group = !!session.isGroup;
    await sessions.put(session);
    await messages.bulkPut([
      row("user", 0, {role:"user",content:"用户消息"}),
      row("original", 1, {content:"旧正文",statusPanel:"心情=等候",statusRegionMode:"custom",recoveredDraftText:"只在思考弹窗保留的本轮草稿。"}),
      row("photo", 2, {content:"照片原描述",mediaType:"media_file",mediaData:{fileType:"image",label:"原照片"},mediaUrl:"asset://photo"}),
      row("sticker", 3, {content:"",mediaType:"sticker",mediaData:{label:"抱",stickerUrl:"asset://sticker"},mediaUrl:"asset://sticker"}),
      row("old-tail", 4, {content:"旧结尾"}),
      ...(group ? [row("old-b", 5, {content:"乙的旧结尾",statusPanel:"心情=开心",senderCharacterId:"B",responseBatchId:"batch-b"})] : []),
    ]);
    function row(id, order, extra) {
      return { id: session.id + "-" + id, sessionId: session.id, order, role:"assistant",
        createdAt:new Date(Date.UTC(2026,0,1,0,0,order)).toISOString(),
        ...(id === "user" ? {} : {responseBatchId:"batch", ...(group ? {responseRoundId:"round",senderCharacterId:"A"} : {lettersRequestId:originId})}),
        ...extra };
    }
  }
  const statusCases = [
    { original: {}, enabled: true, expected: "custom" },
    { original: {}, enabled: false, expected: undefined },
    { original: {statusPanel: "心情=旧面板"}, enabled: true, expected: undefined },
    { original: {statusPanel: "心情=旧面板", statusRegionMode: "custom"}, enabled: false, expected: "custom" },
    { original: {statusPanel: "心情=旧面板", statusRegionMode: "custom"}, enabled: true, bodyOnly: true, expected: undefined },
  ];
  for (const [index, scenario] of statusCases.entries()) {
    const privateSession = { ...sample[0], id: "status-" + index, contactId: "status-char-" + index };
    await sessions.put(privateSession);
    await messages.put({ id: privateSession.id + "-original", sessionId: privateSession.id, order: 1,
      role: "assistant", content: "旧正文", createdAt: "2026-01-01T00:01:00Z", responseBatchId: "batch", ...scenario.original });
  }
  await api.hydrateChatStorage();
  const stable = async session => ({
    disk: (await messages.where("sessionId").equals(session.id).toArray()).sort(api.compareChatMessages),
    preview: await sessions.get(session.id),
  });
  const poll = async test => {
    for (let i=0;i<100;i++) {
      if (test()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail("editor did not finish");
  };
  const replacementEvents = [];
  window.addEventListener("chat-response-batch-replaced", e => replacementEvents.push(e.detail));
  for (const session of sample) {
    const before = await stable(session);
    const cacheBefore = structuredClone(api.loadChatMessages(session.id));
    for (const [table, method] of [[messages,"bulkPut"], [sessions,"update"]]) {
      const original = table[method];
      table[method] = () => Promise.reject(new DOMException("simulated write failure", "QuotaExceededError"));
      const editor = createReplyEditor(session);
      editor.handleEditResponseSave();
      assert.equal(editor.state.saving.current, true);
      editor.handleEditResponseSave(); // Double tap while the commit is in flight.
      editor.closeReplyEditor(); // Backdrop tap must not close and drop the draft.
      assert.equal(editor.state.closed, 0);
      try {
        await poll(() => !editor.state.saving.current);
        assert.deepEqual(editor.state.states, [true,false]);
        assert.match(editor.state.toasts[0], /保存失败.*草稿已保留/);
        assert.equal(editor.state.closed, 0);
        assert.equal(editor.state.sync, 0);
        assert.deepEqual(api.loadChatMessages(session.id),cacheBefore);
        assert.deepEqual(await stable(session),before);
      } finally { table[method] = original; }
    }
    const editor = createReplyEditor(session);
    editor.handleEditResponseSave();
    await poll(() => !editor.state.saving.current);
    assert.equal(editor.state.closed,1);
    assert.equal(editor.state.sync,1);
    const after = await stable(session);
    const rows = after.disk;
    assert.equal(rows[0].id,session.id+"-user");
    assert(!rows.some(row => row.id===session.id+"-original"));
    assert.equal(rows[1].content,"新的正文");
    assert.deepEqual(rows.filter(row=>row.recoveredDraftText).map(row=>row.id),[rows[1].id]);
    assert.equal(rows[1].recoveredDraftText,"只在思考弹窗保留的本轮草稿。");
    assert.equal(rows[1].statusRegionMode,"custom","editing should preserve historical mode");
    assert.equal(rows[2].id,session.id+"-photo");
    assert.equal(rows[2].mediaData.label,"原照片");
    assert.equal(rows[2].mediaUrl,"asset://photo");
    assert.equal(rows[3].id,session.id+"-sticker");
    assert.equal(rows[3].mediaData.stickerUrl,"asset://sticker");
    assert.equal(rows[4].content,"新的结尾");
    assert.deepEqual(rows.map(row=>row.order),rows.map((_,i)=>i));
    assert.equal(after.preview.lastMessageId, rows.at(-1).id);
    assert.equal(after.preview.lastMessagePreview, session.isGroup ? "乙的结尾" : "新的结尾");
    assert.equal(api.loadChatSessions().find(row=>row.id===session.id).lastMessageId, rows.at(-1).id);
    assert.deepEqual(api.loadChatMessages(session.id),rows);
    if (session.isGroup) assert.equal(rows[5].statusRegionMode,undefined);
    else assert.equal(rows[1].lettersRequestId,originId);
  }
  assert.equal(replacementEvents.length, 1, "private replacement notification happens only after a successful commit; group unchanged");
  assert.equal(replacementEvents[0].messages[0].content,"新的正文");
  for (const [index, scenario] of statusCases.entries()) {
    const privateSession = { ...sample[0], id: "status-" + index, contactId: "status-char-" + index };
    const editor = createReplyEditor(privateSession, { customStatusActive: scenario.enabled, bodyOnly: scenario.bodyOnly });
    editor.handleEditResponseSave();
    await poll(() => !editor.state.saving.current);
    assert.equal(editor.state.closed, 1);
    const rows = (await stable(privateSession)).disk;
    assert.equal(rows[0].statusPanel, scenario.bodyOnly ? "" : "心情=安心");
    assert.equal(rows[0].statusRegionMode, scenario.expected);
    assert(rows.slice(1).every(row => !row.statusRegionMode));
  }
  // Consumers may mutate returned arrays. Every write path must refresh the shared index.
  const sessionId = "index-check";
  const read = () => api.loadChatMessages(sessionId);
  for (const order of [2, 0, 1]) api.upsertImportedChatMessage({
    id: "test-" + order, sessionId, order, content: "item" + order, role: "user",
  });
  read().reverse().pop();
  assert.deepEqual(read().map(m => m.order), [0, 1, 2]);
  api.editChatMessage("test-2", "edited");
  assert.equal(api.getLastVisibleSessionMessage(sessionId).content, "edited");
  api.updateMessageMediaData("test-2", { label: "updated" });
  assert.equal(read().at(-1).mediaData.label, "updated");
  api.retractChatMessage("test-2");
  assert.equal(read().at(-1).isRetracted, true);
  api.deleteChatMessage("test-2");
  assert.equal(read().length, 2);
  api.replaceMessageWithParts("test-1", [{content:"a"}, {content:"b"}]);
  assert.deepEqual(read().map(m => m.content), ["item0", "a", "b"]);
  api.reassignChatSessionMessages(sessionId, "target");
  assert.equal(read().length, 0);
  assert.equal(api.loadChatMessages("target", 2).length, 2);
  console.log("PASS: real private/group editor and IndexedDB; write/preview errors roll back, draft kept, double tap ignored, successful edit preserves photos, stickers, historical modes, order and preview");
})().then(()=>{dom.window.close();process.exit(0);}).catch(error=>{console.error(error);process.exit(1);});
