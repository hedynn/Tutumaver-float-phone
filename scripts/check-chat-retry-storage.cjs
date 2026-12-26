const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");
require("fake-indexeddb/auto");

const dom = new JSDOM("<main></main>", { url: "https://fixture.invalid/" });
global.window = dom.window;
for (const name of ["document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) global[name] = window[name];
window.indexedDB = indexedDB;

const fixture = `
export { chatDb } from "./lib/chat-db";
export { hydrateKvDb } from "./lib/kv-db";
export { planChatRetry, isHistoricalChatRetry } from "./lib/chat-retry";
export { connectLetters } from "./lib/time-letters-events";
export { hydrateChatStorage, loadChatMessages, loadChatSessions, commitChatRetry, editChatMessage, replaceResponseBatchWithParts, replaceGroupResponseRound } from "./lib/chat-storage";`;
const { outputFiles } = esbuild.buildSync({
  stdin: { contents: fixture, resolveDir: process.cwd() }, jsx: "automatic", bundle: true, platform: "node", write: false,
});
const mod = { exports: {} };
new Function("module", "require", outputFiles[0].text)(mod, require);
const api = mod.exports;
const { messages, sessions } = api.chatDb;

(async () => {
  await api.hydrateKvDb();
  const keys = ["private", "group", "cancel", "write", "cache", "disk", "tail", "money", "history-money", "tools", "notice", "foreign"];
  for (const key of keys) {
    const group = key === "group";
    await sessions.put({ id: key, contactId: key + "-char", unreadCount: 0, isPinned: false,
      ...(group ? { isGroup: true, groupName: "群", participantIds: ["A", "B"] } : {}) });
    const row = (suffix, order, role, fields = {}) => ({
      id: key + suffix, sessionId: key, role, content: suffix, order, status: "sent",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, order)).toISOString(), ...fields,
    });
    await messages.bulkPut([
      row("user", 0, "user"),
      row("first", 1, "assistant", { ...(key === "money" && { mediaType: "transfer", mediaData: { walletTransactionId: "already-paid", amount: 10 } }), responseBatchId: "old", ...(group && { responseRoundId: "round" }) }),
      row("last", 2, "assistant", { responseBatchId: group ? "old-b" : "old", ...(group && { responseRoundId: "round" }) }),
      ...(key === "tools" ? [
        row("call", 3, "assistant", { content: "", nativeToolCalls: [{ id: "call1", name: "lookup", args: {} }] }),
        row("result", 4, "tool", { mediaType: "tool_result", nativeToolResult: { toolCallId: "call1", name: "lookup", content: "done" } }),
        row("info", 5, "system", { mediaType: "tool_notice", responseBatchId: "old" }),
      ] : key === "notice" || key === "foreign"
        ? [row("extra", 3, "system", { mediaType: "tool_notice", ...(key === "foreign" && { responseBatchId: "unrelated" }) })]
        : ["tail", "money"].includes(key) ? [] : [row("later", 3, "user")]),
    ]);
  }
  await api.hydrateChatStorage();
  const removed = [], pushed = [], edited = [];
  api.connectLetters({ beforePersist: payload => payload, persisted: () => {}, deleted: payload => removed.push(payload) });
  window.addEventListener("chat-response-batch-replaced", e => edited.push(e.detail.sessionId));
  window.addEventListener("chat-message-pushed", e => pushed.push(e.detail.message.id));
  const snapshot = key => structuredClone(api.loadChatMessages(key));
  const disk = async key => (await messages.where("sessionId").equals(key).toArray()).sort((a, b) => a.order - b.order);
  const active = () => true;
  const commit = (key, expected, guard = active) => api.commitChatRetry(key, expected, key + "first",
    ["new first", "new middle", "new end"].map(content => ({
      sessionId: key, role: "assistant", content, responseBatchId: "new-batch", ...(content === "new first" && { reasoningText: "saved reasoning" }), ...(key === "group" && { responseRoundId: "new-round" }),
    })), guard, key + "last");

  for (const key of ["cancel", "write"]) {
    const before = snapshot(key), preview = await sessions.get(key);
    const original = sessions.update;
    let stopped = false;
    sessions.update = async function (...args) {
      const count = await original.apply(this, args);
      if (key === "write") throw new Error("simulated quota failure");
      stopped = true;
      return count;
    };
    try { await assert.rejects(commit(key, before, () => !stopped)); }
    finally { sessions.update = original; }
    assert.deepEqual(snapshot(key), before);
    assert.deepEqual(await disk(key), before);
    assert.deepEqual(await sessions.get(key), preview);
  }
  const beforeEdit = snapshot("cache");
  api.editChatMessage("cachelater", "concurrent edit");
  await assert.rejects(commit("cache", beforeEdit));
  assert.equal((await disk("cache")).at(-1).content, "concurrent edit");

  const beforeDiskEdit = snapshot("disk");
  await messages.update("diskfirst", { content: "from another tab" });
  await assert.rejects(commit("disk", beforeDiskEdit));
  assert.equal((await disk("disk"))[1].content, "from another tab");
  assert.deepEqual(removed, []);
  assert.deepEqual(pushed, []);

  for (const key of ["money", "history-money", "tail"]) {
    const before = snapshot(key);
    await assert.rejects(api.commitChatRetry(key, before, key + "first", [{
      sessionId: key, role: "assistant", content: "", mediaType: "transfer", mediaData: { amount: 10, currency: "CNY" },
    }], active, key + "last"), /原消息已保留/);
    assert.deepEqual(await disk(key), before);
    assert.deepEqual(snapshot(key), before);
  }

  for (const key of ["private", "group", "tail"]) {
    const before = snapshot(key);
    const generated = await commit(key, before);
    const saved = await disk(key);
    const historical = key !== "tail";
    assert.deepEqual(saved, snapshot(key));
    assert.deepEqual(saved.map(m => m.content), ["user", "new first", "new middle", "new end", ...(historical ? ["later"] : [])]);
    assert.deepEqual(before[0], saved[0]);
    if (historical) {
      assert.deepEqual(before.at(-1), saved.at(-1));
      assert.equal(saved[1].createdAt, before[1].createdAt);
      assert.ok(saved[3].createdAt <= before.at(-1).createdAt);
    }
    assert.deepEqual(saved.slice(1, 4), generated);
    assert.equal((await sessions.get(key)).lastMessageId, saved.at(-1).id);
  }
  assert.deepEqual(edited, ["private", "group"]);
  assert.deepEqual(pushed, snapshot("tail").slice(1).map(m => m.id));
  assert(removed.every(row => row.suppressReplay === true));
  assert(removed.some(row => row.id === "tailfirst"));
  assert(pushed.includes(snapshot("tail")[1].id));
  for (const key of ["tools", "notice", "foreign"]) {
    const before = snapshot(key), plan = api.planChatRetry(before, key + "last", false);
    assert.equal(plan.historical, key === "foreign");
    assert.equal(api.isHistoricalChatRetry(before, 2), plan.historical);
    const result = await commit(key, before);
    const saved = await disk(key);
    const expectedTail = key === "tools" ? [] : [key + "extra"];
    assert.deepEqual(saved.map(row => row.id), [key + "user", ...result.map(row => row.id), ...expectedTail]);
    assert.equal(edited.includes(key), key === "foreign");
  }
  const editedParts = [{ content: "edited first" }, { content: "edited second" }];
  const privateEdit = await api.replaceResponseBatchWithParts("private", "new-batch", "edited", editedParts, { metaPartIndex: 1 });
  assert.deepEqual(privateEdit.map(m => m.reasoningText), [undefined, "saved reasoning"]);
  const groupEdit = await api.replaceGroupResponseRound("group", "new-round", "edited", editedParts);
  assert.deepEqual(groupEdit.map(m => m.reasoningText), ["saved reasoning", undefined]);
  console.log("PASS retry transaction: rollback, cancellation, concurrent cache/disk updates, selected private/group batch only, preview, ordering and replay suppression.");
})().then(() => { dom.window.close(); process.exit(0); }).catch(error => { console.error(error); process.exit(1); });
