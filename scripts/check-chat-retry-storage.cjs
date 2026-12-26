const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");
require("fake-indexeddb/auto");
Object.defineProperty(global.navigator, "locks", {configurable:true,value:require("./chat-wallet-lock-fixture.cjs").createWalletLockFixture()});

const dom = new JSDOM("<main></main>", { url: "https://fixture.invalid/" });
global.window = dom.window;
for (const name of ["document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) global[name] = window[name];
window.indexedDB = indexedDB;

const fixture = `
export { chatDb } from "./lib/chat-db";
export { removeCharacterChatReferences } from "./lib/character-chat-cleanup";
export { mergeDuplicateSessionGroup } from "./lib/chat-session-merge";
export { withExclusiveChatWalletRetry } from "./lib/chat-wallet-retry-lock";
export { claimGroupPacket } from "./lib/group-red-packet";
export { parseAndSaveResponse, handleFollowUpMediaAction } from "./lib/follow-up-service";
export { isCanceledChatWalletCard, recordWalletPayment, recordWalletCredit, saveWalletState, walletResetReceipts, setWalletCurrencyBalance, loadWalletState, getWalletCurrencyBalance, createChatRetryWalletPlan } from "./lib/wallet-storage";
export { hydrateKvDb } from "./lib/kv-db";
export { saveCharacters } from "./lib/character-storage";
export { saveUserIdentities, saveBindingConfig, loadBindingConfig } from "./lib/settings-storage";
export { planChatRetry, isHistoricalChatRetry } from "./lib/chat-retry";
export { connectLetters } from "./lib/time-letters-events";
export { projectLegacyChatPaymentDetail, hydrateChatStorage, pushChatMessage, upsertImportedChatMessage, updateMessageMediaData, loadChatMessages, loadChatSessions, saveChatSessions, deleteChatMessage, retractChatMessage, isChatWalletSessionCommitBusy, commitChatRetry, editChatMessage, replaceResponseBatchWithParts, replaceGroupResponseRound } from "./lib/chat-storage";`;
const { outputFiles } = esbuild.buildSync({
  stdin: { contents: fixture, resolveDir: process.cwd() }, jsx: "automatic", bundle: true, platform: "node", write: false,
});
const mod = { exports: {} };
new Function("module", "require", outputFiles[0].text)(mod, require);
const api = mod.exports;
const { messages, sessions } = api.chatDb;

(async () => {
  await api.hydrateKvDb();
  const stamp=new Date().toISOString();
  api.saveCharacters([
    {id:"gift-test-char",name:"测试甲",persona:"fixture",createdAt:stamp,updatedAt:stamp},
    {id:"A",name:"甲",persona:"fixture",createdAt:stamp,updatedAt:stamp},
    {id:"B",name:"乙",persona:"fixture",createdAt:stamp,updatedAt:stamp},
    {id:"tail-char",name:"普通角色",persona:"fixture",createdAt:stamp,updatedAt:stamp},
  ]);
  const fixtureIdentity=(id,name)=>({id,name,bio:"",gender:"",age:"",occupation:"",customSettings:""});
  api.saveUserIdentities([fixtureIdentity("global","其他用户"),fixtureIdentity("chat-bound","测试乙")]);
  api.saveBindingConfig({...api.loadBindingConfig(),globalDefaults:{userIdentityId:"global"},
    characterBindings:[{characterId:"gift-test-char",defaults:{},appOverrides:{chat:{userIdentityId:"chat-bound"}}}]},false);
  const keys = ["private", "group", "cancel", "write", "cache", "disk", "tail", "money", "history-money", "gift-test", "paid", "claimed", "partial", "order", "groupmoney", "tools", "notice", "foreign"];
  for (const key of keys) {
    const group = ["group","partial","groupmoney"].includes(key);
    await sessions.put({ id: key, contactId: key + "-char", unreadCount: 0, isPinned: false,
      ...(group ? { isGroup: true, groupName: "群", participantIds: ["A", "B"] } : {}) });
    const row = (suffix, order, role, fields = {}) => ({
      id: key + suffix, sessionId: key, role, content: suffix, order, status: "sent",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, order)).toISOString(), ...fields,
    });
    await messages.bulkPut([
      row("user", 0, "user"),
      row("first", 1, "assistant", {
        ...(key === "paid" && {mediaType:"payment_request", mediaData:{status:"paid",paymentWalletTransactionId:"settled"}}),
        ...(key === "claimed" && {mediaType:"transfer", mediaData:{status:"received",walletDepositTransactionId:"settled"}}),
        ...(key === "partial" && {mediaType:"red_packet", mediaData:{status:"pending",packetClaims:[{recipientId:"u",amount:1,transactionId:"settled"}]}}),
        ...(key === "order" && {mediaType:"gift", mediaData:{takeoutOrderId:"order"}}),
        ...(key === "money" && { mediaType: "transfer", mediaData: { walletTransactionId: "already-paid", amount: 10 } }), responseBatchId: "old", ...(group && { responseRoundId: "round" }) }),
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
    }], active, key + "last"), /初始化角色资产|核对原扣款/);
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
  // Simulated money only. Replace a historic pure-text reply by a gift, then
  // reroll that gift into a smaller transfer, then text: exact charges/refunds.
  const owner = "gift-test-char";
  api.setWalletCurrencyBalance("CNY", 100, owner);
  const balance = () => api.getWalletCurrencyBalance(api.loadWalletState(owner), "CNY");
  const draft = (type, amount) => ({sessionId:"gift-test",role:"assistant",content:"test",responseBatchId:"fresh",
    ...(type && {mediaType:type,mediaData:{amount,currency:"CNY",...(type==="gift" && {giftName:"书",giftDeliveredAt:new Date().toISOString()})}})});
  const run = (first,last,d) => api.commitChatRetry("gift-test",snapshot("gift-test"),first,[d],active,last);
  const [gift] = await run("gift-testfirst","gift-testlast",draft("gift",40));
  assert.ok(gift.mediaData.walletTransactionId);
  const giftTx=api.loadWalletState(owner).transactions.find(tx=>tx.id===gift.mediaData.walletTransactionId);
  assert.equal(giftTx.detail,"测试甲向测试乙送出礼物（¥40.00）");
  const legacyGift={...giftTx,detail:"Chat 发给用户 40"};
  // No saved identity = no confident historic recipient. The currently bound
  // persona is intentionally not guessed for legacy records.
  assert.equal(await api.projectLegacyChatPaymentDetail(legacyGift,owner),"送出礼物（¥40.00）");
  api.updateMessageMediaData("gift-testuser",{userIdentityId:"chat-bound"});
  const bindingBeforeSwitch=structuredClone(api.loadBindingConfig());
  api.saveBindingConfig({...bindingBeforeSwitch,characterBindings:[{
    characterId:owner,defaults:{},appOverrides:{chat:{userIdentityId:"global"}},
  }]},false);
  assert.equal(await api.projectLegacyChatPaymentDetail(legacyGift,owner),giftTx.detail);
  api.saveBindingConfig(bindingBeforeSwitch,false);
  assert.equal(await api.projectLegacyChatPaymentDetail({...legacyGift,relatedMessageId:"orphaned"},owner),"送出礼物（¥40.00）");
  assert.equal(legacyGift.detail,"Chat 发给用户 40");
  assert.deepEqual(api.loadWalletState(owner).transactions.find(tx=>tx.id===giftTx.id),giftTx);
  assert.equal(balance(),60);
  const [transfer] = await run(gift.id,gift.id,draft("transfer",15));
  assert.equal(balance(),85);
  const afterGift=api.loadWalletState(owner);
  assert(!afterGift.transactions.some(tx=>tx.relatedMessageId===gift.id||tx.relatedMessageId===gift.id+":refund"));
  assert.equal(afterGift.processedReferences["payment:message:"+gift.id].id,gift.mediaData.walletTransactionId);
  assert.equal(afterGift.processedReferences["credit:message:"+gift.id+":refund"].amount,40);
  assert.equal(afterGift.transactions.filter(tx=>tx.relatedMessageId===transfer.id).length,1);
  assert.equal(afterGift.transactions.find(tx=>tx.relatedMessageId===transfer.id).detail,"测试甲向测试乙转账（¥15.00）");
  const afterGiftBeforeReplay=structuredClone(afterGift);
  assert(api.isCanceledChatWalletCard(owner,gift.id));
  assert(!api.recordWalletPayment({ownerId:owner,currency:"CNY",amount:40,title:"stale replay",relatedMessageId:gift.id}).ok);
  assert(!api.recordWalletCredit({ownerId:owner,currency:"CNY",amount:40,title:"stale refund",relatedMessageId:gift.id+":refund",kind:"refund"}).ok);
  assert.deepEqual(api.loadWalletState(owner),afterGiftBeforeReplay);
  const replay=api.pushChatMessage(gift);
  assert.equal(replay.mediaType,undefined);
  assert.equal(api.getWalletCurrencyBalance(api.loadWalletState(owner),"CNY"),85);
  api.deleteChatMessage(replay.id);

  assert.ok(transfer.mediaData.walletTransactionId);
  // Independent wallet operations remain byte-for-byte the same when the
  // older chat card is canceled (including their original running balances).
  const independentDebit=api.recordWalletPayment({ownerId:owner,currency:"CNY",amount:5,title:"日常",relatedOrderId:"fixture-order"}).transaction;
  const independentCredit=api.recordWalletCredit({ownerId:owner,currency:"CNY",amount:5,title:"工资",relatedMessageId:"fixture-income"}).transaction;
  // Failed preparation/failed disk commit cannot refund or debit early.
  const beforeFailure=snapshot("gift-test"), walletBeforeFailure=structuredClone(api.loadWalletState(owner));
  await assert.rejects(run(transfer.id,transfer.id,draft("transfer",5000)), /余额/);
  const invalidGift=draft("gift",5);invalidGift.mediaData.currency="FAKE";
  await assert.rejects(run(transfer.id,transfer.id,invalidGift),/扣款信息无效/);
  const invalidTakeout=draft("gift",5);invalidTakeout.mediaData.takeoutOrderId="unsupported-order";
  await assert.rejects(run(transfer.id,transfer.id,invalidTakeout),/新卡片无法生成|关联订单/);
  assert.deepEqual(snapshot("gift-test"),beforeFailure);
  assert.deepEqual(api.loadWalletState(owner),walletBeforeFailure);
  const updatePreview=sessions.update;
  sessions.update=async function(){throw new Error("fixture: abort wallet reroll")};
  try { await assert.rejects(run(transfer.id,transfer.id,draft(null))); }
  finally { sessions.update=updatePreview; }
  assert.deepEqual(await disk("gift-test"),beforeFailure);
  assert.deepEqual(api.loadWalletState(owner),walletBeforeFailure);
  const [plain] = await run(transfer.id,transfer.id,draft(null));
  assert.equal(balance(),100);
  const afterTransfer=api.loadWalletState(owner);
  assert(!afterTransfer.transactions.some(tx=>tx.relatedMessageId===transfer.id||tx.relatedMessageId===transfer.id+":refund"));
  for (const id of [independentDebit.id,independentCredit.id]) {
    assert.deepEqual(afterTransfer.transactions.find(tx=>tx.id===id),walletBeforeFailure.transactions.find(tx=>tx.id===id));
  }
  assert.equal(afterTransfer.processedReferences["credit:message:"+transfer.id+":refund"].amount,15);
  assert.ok((await disk("gift-test")).some(row=>row.id===plain.id));
  assert.equal((await disk("gift-test")).at(-1).id,"gift-testlater");
  const [request] = await run(plain.id,plain.id,draft("payment_request",20));
  assert.equal(balance(),100);
  const [requestText] = await run(request.id,request.id,draft(null));
  assert.equal(balance(),100);
  const [newGift] = await run(requestText.id,requestText.id,draft("gift",8));
  const [text] = await run(newGift.id,newGift.id,draft(null));
  assert.equal(balance(),100);
  assert(!api.loadWalletState(owner).transactions.some(tx=>tx.relatedMessageId===newGift.id||tx.relatedMessageId===newGift.id+":refund"));
  // A pending card can be stale after a crash between a recipient ledger
  // credit and chat status save. Never refund the sender on that evidence.
  const [interrupted] = await run(text.id,text.id,draft("transfer",10));
  assert(api.recordWalletCredit({userIdentityId:"fixture-recipient",currency:"CNY",amount:10,title:"领取",relatedMessageId:interrupted.id}).ok);
  const interruptedRows=snapshot("gift-test");
  await assert.rejects(run(interrupted.id,interrupted.id,draft(null)), /已有领取/);
  assert.deepEqual(await disk("gift-test"),interruptedRows);
  assert.equal(balance(),90);
  // Reset receipts must protect an already settled card even after ledger clear.
  const recipient=api.loadWalletState(undefined,"fixture-recipient");
  api.saveWalletState({...recipient, transactions:[], processedReferences:api.walletResetReceipts(recipient)},undefined,"fixture-recipient");
  await assert.rejects(run(interrupted.id,interrupted.id,draft(null)), /已有领取/);
  assert.equal(balance(),90);
  // The refund uses the actual debited currency, never the nominal sticker price.
  const fxOwner="FX-character";
  api.setWalletCurrencyBalance("CNY",100,fxOwner);
  const charged=api.recordWalletPayment({ownerId:fxOwner,currency:"USD",amount:5,title:"gift",relatedMessageId:"fx-gift"});
  assert.ok(charged.ok);
  assert.equal(charged.transaction.currency,"CNY");
  const plan=api.createChatRetryWalletPlan();
  plan.refund(fxOwner,"fx-gift",charged.transaction.id);
  const staged=JSON.parse(plan.edits()[0].value), refund=staged.processedReferences["credit:message:fx-gift:refund"];
  assert(!staged.transactions.some(tx=>tx.relatedMessageId==="fx-gift"||tx.relatedMessageId==="fx-gift:refund"));
  assert.equal(staged.processedReferences["payment:message:fx-gift"].id,charged.transaction.id);
  assert(!Object.hasOwn(refund,"title"));
  assert(!Object.hasOwn(refund,"detail"));
  assert.equal(refund.kind,"refund"); assert.equal(refund.cardId,charged.transaction.cardId);
  assert.equal(refund.currency,charged.transaction.currency); assert.equal(refund.amount,-charged.transaction.amount);
  assert.equal(api.getWalletCurrencyBalance(staged,"CNY"),100);
  assert.ok(api.getWalletCurrencyBalance(api.loadWalletState(fxOwner),"CNY")<100);
  for (const key of ["paid","claimed","partial","order"]) {
    const old = snapshot(key);
    await assert.rejects(commit(key,old),/已处理的交易或关联订单/);
    assert.deepEqual(await disk(key),old);
  }
  // Two group presenters' separate wallets settle in one reroll.
  for (const id of ["A","B"]) api.setWalletCurrencyBalance("CNY",100,id);
  const packets=await api.commitChatRetry("groupmoney",snapshot("groupmoney"),"groupmoneyfirst",
    ["A","B"].map((id,index)=>({sessionId:"groupmoney",role:"assistant",senderCharacterId:id,content:"",
      mediaType:"red_packet",mediaData:{amount:10*(1+index),currency:"CNY",count:2,status:"pending"},
      responseBatchId:id+"-batch",responseRoundId:"group-round"})), active,"groupmoneylast");
  assert.deepEqual(["A","B"].map(id=>api.getWalletCurrencyBalance(api.loadWalletState(id),"CNY")),[90,80]);
  assert.equal(api.loadWalletState("A").transactions.find(tx=>tx.relatedMessageId===packets[0].id).detail,"甲在群发送红包（¥10.00）");
  assert.equal(api.loadWalletState("B").transactions.find(tx=>tx.relatedMessageId===packets[1].id).detail,"乙在群发送红包（¥20.00）");
  await api.commitChatRetry("groupmoney",snapshot("groupmoney"),packets[0].id,
    [{sessionId:"groupmoney",role:"assistant",content:"ok"}],active,packets[1].id);
  assert.deepEqual(["A","B"].map(id=>api.getWalletCurrencyBalance(api.loadWalletState(id),"CNY")),[100,100]);
  for(const packet of packets) {
    const ledger=api.loadWalletState(packet.senderCharacterId);
    assert(!ledger.transactions.some(tx=>tx.relatedMessageId===packet.id||tx.relatedMessageId===packet.id+":refund"));
  }
  // Restoring an old chat-only packet cannot create a ghost credit: a
  // sender-side cancellation marker remains even if the old card is visible.
  const restoredPacket=api.upsertImportedChatMessage(packets[0]).message;
  assert.equal(restoredPacket.id,packets[0].id);
  assert.equal(api.claimGroupPacket(restoredPacket,{id:"B",characterId:"B",name:"乙"}).error,"红包已失效");
  assert.equal(api.getWalletCurrencyBalance(api.loadWalletState("B"),"CNY"),100);
  api.deleteChatMessage(restoredPacket.id);
  const currentGroup=snapshot("groupmoney").find(row=>row.role==="assistant");
  const [groupPacket]=await api.commitChatRetry("groupmoney",snapshot("groupmoney"),currentGroup.id,[{
    sessionId:"groupmoney",role:"assistant",senderCharacterId:"A",content:"",mediaType:"red_packet",
    mediaData:{amount:20,currency:"CNY",count:2,status:"pending"},responseBatchId:"interrupted",responseRoundId:"interrupted-round",
  }],active,currentGroup.id);
  assert(api.recordWalletCredit({ownerId:"B",currency:"CNY",amount:7,title:"群红包",relatedMessageId:groupPacket.id+":claim:B"}).ok);
  const groupInterrupted=snapshot("groupmoney");
  await assert.rejects(api.commitChatRetry("groupmoney",groupInterrupted,groupPacket.id,
    [{sessionId:"groupmoney",role:"assistant",content:"ok"}],active,groupPacket.id),/已有领取/);
  assert.deepEqual(await disk("groupmoney"),groupInterrupted);
  assert.equal(api.getWalletCurrencyBalance(api.loadWalletState("A"),"CNY"),80);
  // Try same-session mutations after replacement + journal are committed,
  // before wallet acknowledgement and before publishing the replacement cache.
  const owner2="history-money-char";api.setWalletCurrencyBalance("CNY",100,owner2);
  const [oldCard]=await api.commitChatRetry("history-money",snapshot("history-money"),"history-moneyfirst",[{
    sessionId:"history-money",role:"assistant",content:"",mediaType:"transfer",mediaData:{amount:20,status:"pending",currency:"CNY"},
  }],active,"history-moneylast");
  const oldRows=snapshot("history-money");
  let acknowledge,ready;
  const acknowledgeGate=new Promise(resolve=>acknowledge=resolve),readyGate=new Promise(resolve=>ready=resolve);
  const journalDelete=api.chatDb.walletRetryJournal.delete;
  api.chatDb.walletRetryJournal.delete=async function(...args){ready();await acknowledgeGate;return journalDelete.apply(this,args);};
  const commitPending=api.commitChatRetry("history-money",oldRows,oldCard.id,[{sessionId:"history-money",role:"assistant",content:"new"}],active,oldCard.id);
  await readyGate;
  assert(api.isChatWalletSessionCommitBusy("history-money"));
  assert.throws(()=>api.deleteChatMessage(oldCard.id),/正在保存/);
  assert.throws(()=>api.editChatMessage(oldCard.id,"edit"),/正在保存/);
  assert.throws(()=>api.retractChatMessage(oldCard.id),/正在保存/);
  await assert.rejects(api.removeCharacterChatReferences(owner2),/正在保存/);
  assert.throws(()=>api.mergeDuplicateSessionGroup({sessions:[
    api.loadChatSessions().find(row=>row.id==="private"),
    api.loadChatSessions().find(row=>row.id==="group"),
    api.loadChatSessions().find(row=>row.id==="history-money"),
  ]}),/正在保存/);

  const sessionsBefore=structuredClone(api.loadChatSessions());
  assert.throws(()=>api.saveChatSessions(sessionsBefore.map(row=>row.id==="history-money"?{...row,lastMessagePreview:"wrong"}:row)),/正在保存/);
  // An unrelated session edit must not restore original persisted preview.
  api.saveChatSessions(sessionsBefore.map(row=>row.id==="private"?{...row,isPinned:true}:row));
  assert.deepEqual(snapshot("history-money"),oldRows);
  acknowledge();const [newCard]=await commitPending;
  api.chatDb.walletRetryJournal.delete=journalDelete;
  assert(!api.isChatWalletSessionCommitBusy("history-money"));
  assert.deepEqual(await disk("history-money"),snapshot("history-money"));
  assert((await disk("history-money")).some(row=>row.id===newCard.id));
  assert.equal(api.getWalletCurrencyBalance(api.loadWalletState(owner2),"CNY"),100);
  assert((await sessions.get("private")).isPinned);
  // Background reply waits instead of dropping payment cards or billing while
  // the reroll owns the ledger lease; a stale context cannot settle a closed card.
  const bgOwner="tail-char";
  api.setWalletCurrencyBalance("CNY",100,bgOwner);
  const userTransfer=api.pushChatMessage({sessionId:"tail",role:"user",mediaType:"transfer",content:"",
    mediaData:{amount:5,currency:"CNY",status:"pending"}});
  const context=snapshot("tail");
  let unlock, enter;
  const gate=new Promise(resolve=>unlock=resolve), entered=new Promise(resolve=>enter=resolve);
  const exclusive=api.withExclusiveChatWalletRetry(async()=>{enter();await gate;});
  await entered;
  const delayed=api.parseAndSaveResponse("[接受转账]\n\n[转账:10:午饭]", "tail",0,undefined,context,{silent:true});
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.deepEqual(snapshot("tail"),context);
  assert.equal(api.getWalletCurrencyBalance(api.loadWalletState(bgOwner),"CNY"),100);
  unlock();await exclusive;await delayed;
  assert.equal(snapshot("tail").find(row=>row.id===userTransfer.id).mediaData.status,"received");
  assert.equal(api.getWalletCurrencyBalance(api.loadWalletState(bgOwner),"CNY"),95);
  const backgroundCard=snapshot("tail").find(row=>row.role==="assistant"&&row.mediaType==="transfer");
  assert.equal(api.loadWalletState(bgOwner).transactions.find(tx=>tx.relatedMessageId===backgroundCard.id).detail,"普通角色向其他用户转账（¥10.00）");
  const bgRows=snapshot("tail");
  api.handleFollowUpMediaAction("accept_transfer","tail",context);
  assert.deepEqual(snapshot("tail"),bgRows);
  assert.equal(api.getWalletCurrencyBalance(api.loadWalletState(bgOwner),"CNY"),95);
  const directGroup=api.pushChatMessage({sessionId:"groupmoney",role:"assistant",senderCharacterId:"A",senderName:"错误缓存姓名",content:"",mediaType:"transfer",
    mediaData:{amount:3,currency:"CNY",status:"pending",recipientName:"乙"}});
  const groupTx=api.loadWalletState("A").transactions.find(tx=>tx.relatedMessageId===directGroup.id);
  assert.equal(groupTx.detail,"甲向乙转账（¥3.00）");
  assert.equal(await api.projectLegacyChatPaymentDetail({...groupTx,detail:"Chat 发给用户 3"},"A"),groupTx.detail);
  const editedParts = [{ content: "edited first" }, { content: "edited second" }];
  const privateEdit = await api.replaceResponseBatchWithParts("private", "new-batch", "edited", editedParts, { metaPartIndex: 1 });
  assert.deepEqual(privateEdit.map(m => m.reasoningText), [undefined, "saved reasoning"]);
  const groupEdit = await api.replaceGroupResponseRound("group", "new-round", "edited", editedParts);
  assert.deepEqual(groupEdit.map(m => m.reasoningText), ["saved reasoning", undefined]);
  console.log("PASS retry transaction: rollback, cancellation, concurrent cache/disk updates, selected private/group batch only, preview, ordering and replay suppression.");
})().then(() => { dom.window.close(); process.exit(0); }).catch(error => { console.error(error); process.exit(1); });
