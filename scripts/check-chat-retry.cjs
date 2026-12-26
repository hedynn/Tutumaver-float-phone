// Use the room's real retry handlers, request builder and IndexedDB transaction.
// Only the transport, component state setters and device effects are mocked.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");
require("fake-indexeddb/auto");
const { window } = new JSDOM("<main/>", { url: "https://fixture.invalid/" });
Object.assign(globalThis, { window });
for (const name of ["document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) global[name] = window[name];
Object.assign(window, { indexedDB, IDBKeyRange });
const fixture = `
export * from "./lib/chat-retry";
export { chatDb, isChatWalletRetryBusy, waitForChatWalletRetry } from "./lib/chat-db";
export { hydrateKvDb, WalletRetryRecoveryRequiredError } from "./lib/kv-db";
export { saveCharacters } from "./lib/character-storage";
export { ensureSettingsStorageHydrated, saveApiConfigs, saveBindingConfig, loadBindingConfig, createPreset, savePresets } from "./lib/settings-storage";
export { buildChatPromptMessages, generateChatCompletion, flattenCompletionResult, UnresolvedChatDraftError } from "./lib/chat-engine";
export { saveStatusRegionConfig } from "./lib/chat-status-region";
export { parseAIResponse } from "./lib/rich-message-parser";
export { isChatCustomMoneyData } from "./lib/chat-custom-money";
export { hydrateChatStorage, loadChatMessages, pushChatMessageWithCustomWallet, commitChatRetry, createResponseBatchId, getLatestCharacterStateValues, isSessionStreamingEnabled } from "./lib/chat-storage";`;
const mod = { exports: {} };
new Function("module", "require", esbuild.buildSync({
  stdin: { contents: fixture, resolveDir: process.cwd() }, jsx: "automatic", bundle: true, platform: "node", write: false,
}).outputFiles[0].text)(mod, require);
const a = mod.exports;
const source = fs.readFileSync("components/chat/chat-room.tsx", "utf8");
const segment = (from, to) => {
  const start = source.indexOf("    const " + from + " ="), end = source.indexOf("    " + to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
};
const handlers = esbuild.transformSync([
  segment("saveRetryDrafts", "// Helper: process group"),
  segment("splitAndSaveAIMessages", "// Helper: handle AI-triggered"),
  segment("runManagedGeneration", "// Helper: trigger one AI reply"),
  segment("handleRetry", "const handleRetractMessage ="),
].join("\n"), { loader: "ts" }).code;
(async () => {
  await a.hydrateKvDb();
  await a.ensureSettingsStorageHydrated();
  const stamp = new Date().toISOString();
  const session = { id: "retry", contactId: "a", streamOnline: false, updatedAt: stamp };
  const character = { id: "a", name: "甲", persona: "普通角色", createdAt: stamp, updatedAt: stamp };
  a.saveCharacters([character]);
  const preset = { ...a.createPreset("标签模式"), online_thinking_enabled: true, online_thinking_tag: "私考" };
  preset.prompts = [{ identifier: "chatHistory", name: "聊天记录", marker: true, enabled: true, role: "system", content: "" }];
  preset.prompt_order = [{ identifier: "chatHistory", enabled: true }];
  a.savePresets([preset]);
  a.saveApiConfigs([{ id: "api", apiKey: "fixture", provider: "OpenAI", defaultModel: "deepseek-reasoner",
    baseUrl: "https://fixture.invalid/v1", preventEmptyGenerateRambling: true }]);
  a.saveBindingConfig({ ...a.loadBindingConfig(), globalDefaults: { apiConfigId: "api", presetId: preset.id } }, false);
  const panel = "[状态栏]\n天气=晴\n心情=放松\n心声=想见你\n[/状态栏]";
  a.saveStatusRegionConfig(session.id, { mode: "custom", renderHtml: "<p>{{RAW}}</p>", contract: panel });
  const rows = ["早安", "前一轮", "到家了吗", "旧气泡一", "旧气泡二", "旧气泡三"].map((content, order) => ({
    id: String(order), order, content, sessionId: session.id, createdAt: new Date(Date.now() - 10000 + order).toISOString(),
    role: order === 0 || order === 2 ? "user" : "assistant", status: "sent",
    ...(order >= 3 && { responseBatchId: "batch", rawResponseText: "旧气泡一\n\n旧气泡二\n\n旧气泡三" }),
  }));
  await a.chatDb.sessions.put(session);
  await a.chatDb.messages.bulkPut(rows);
  await a.hydrateChatStorage();
  for (const id of ["3", "4", "5"]) {
    const retry = a.planChatRetry(rows, id, false);
    assert.deepEqual(retry.history, rows.slice(0, 3));
    assert.deepEqual(retry.excludedIds, ["3", "4", "5"]);
  }
  const group = rows.map(r => r.order < 3 ? r : { ...r, responseBatchId: r.id, responseRoundId: "round" });
  assert.deepEqual(a.planChatRetry(group, "5", true).history, rows.slice(0, 3));
  assert.equal(a.planChatRetry(rows, "1", false).last.id, "1");
  assert.equal(a.planChatRetry(rows, "2", false), undefined);
  const prefix = rows.slice(0, 2);
  const prompt = async retry => JSON.stringify((await a.buildChatPromptMessages(session, prefix, { appTags: ["chat", "text"], retry })).llmMessages);
  assert.match(await prompt(), /本次请求由你主动联系用户/);
  assert.doesNotMatch(await prompt(a.planChatRetry(prefix.concat(rows.slice(3)), "4", false)), /本次请求由你主动联系用户/);

  const pre = "查一下当前时间和上下文。\n当前系统时间：2030年1月2日21:55。\n上一条角色的回复时间是20:36。\n需要注意的规则：\n先核对状态栏字段。\n拟定聊天正文：\n[照片:草稿样例]\n";
  const requests = [], notices = [], followUps = [];
  let blocked = true, mode = "fail";
  global.fetch = async (url, init) => {
    assert.match(String(url), /^https:\/\/fixture\.invalid/);
    requests.push(init.body);
    if (mode === "fail") throw Error("模拟超时");
    const message = { role: "assistant", reasoning_content: "独立字段返回的中文思考", content: mode === "empty" ? panel : pre + panel + "\n到家了。" };
    return Response.json({ choices: [{ message, finish_reason: "stop" }] });
  };
  const noop = () => {};
  const scope = {
    ...a, session, character, userIdentity: {}, customStatusActive: true, theaterMode: false,
    commitChatRetry: (...args) => {
      if (mode === "recovery") throw new a.WalletRetryRecoveryRequiredError();
      return a.commitChatRetry(...args);
    },
    activeGenerationRuns: new Map(), isGeneratingRef: { current: false }, mountedRef: { current: true },
    pendingReplyRequestRef: { current: null }, isBackgroundReplyGenerating: () => blocked,
    setActiveMessageId: noop, triggerReply: noop, setIsGenerating: noop, setGenerationLock: noop, clearGenerationLock: noop,
    createGenerationRun: () => ({ runId: "r", controller: new AbortController() }), isGenerationRunActive: () => true,
    finishGenerationRun: () => true, clearOnlineStreamPreview: noop, throwIfGenerationStopped: noop,
    stripInvalidStickerParts: x => x, canCarryFoldedPanel: () => true, buildAssistantMessageDraft: (_p, d) => d,
    isPendingChatGeneratedImageMessage: () => false, syncMessagesFromStorage: noop, handleCallTrigger: noop,
    scheduleFollowUp: id => followUps.push(id), isAbortLikeError: () => false, showChatToast: text => notices.push(text),
    wrapperRef: { current: null }, isChatRoomElementVisible: () => false,
  };
  const retry = new Function(...Object.keys(scope), handlers + "\nreturn handleRetry;")(...Object.values(scope));
  await retry("4");
  assert.equal(requests.length, 0);
  blocked = false;
  for (mode of ["fail", "empty"]) {
    await retry("4");
    assert.match(notices.at(-1), /原回复已保留/);
    assert.deepEqual(a.loadChatMessages(session.id), rows);
    assert.equal(followUps.length, 0);
  }
  mode = "recovery";
  await retry("4");
  assert.match(notices.at(-1), /钱包结算待恢复/);
  assert.doesNotMatch(notices.at(-1), /原回复已保留/);
  assert.equal(followUps.length, 0);
  mode = "ok";
  await retry("4");
  assert.equal(requests.length, 4, JSON.stringify(notices));
  for (const body of requests) {
    assert.match(body, /到家了吗/);
    assert.doesNotMatch(body, /旧气泡|本次请求由你主动联系用户/);
  }
  const saved = a.loadChatMessages(session.id);
  assert.equal(saved.length, 4, JSON.stringify(notices));
  assert.deepEqual(saved.slice(0, 3), rows.slice(0, 3));
  assert.equal(saved[3].content, "到家了。");
  assert.equal(saved[3].reasoningText, "独立字段返回的中文思考");
  assert.equal(saved[3].recoveredDraftText.trim(), pre.trim());
  assert.ok(saved[3].statusPanel.includes("心声=想见你"));
  assert.doesNotMatch(saved[3].rawResponseText, /草稿样例|当前系统时间/);
  assert.deepEqual(followUps, [session.id]);
  console.log("PASS private retry from middle bubble, provider fallback, Chinese draft, history, empty, blocked and timeout");
})().catch(error => { console.error(error); process.exitCode = 1; });
