// Disposable IDB, real chat/KV transactions, and a deterministic Web Locks shim.
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const Dexie = require("dexie");
const { createWalletLockFixture } = require("./chat-wallet-lock-fixture.cjs");
const nativeLocks = process.env.TEST_NATIVE_LOCKS === "1" ? global.navigator.locks : undefined;
if (process.env.TEST_NATIVE_LOCKS === "1") assert.ok(nativeLocks,"native Web Locks requested but unavailable");
const { window } = new JSDOM("", { url: "https://fixture.invalid/" });
Object.assign(global, { window, document:window.document, localStorage:window.localStorage, CustomEvent:window.CustomEvent });
window.indexedDB = indexedDB;
const { outputFiles } = require("esbuild").buildSync({
  stdin:{resolveDir:process.cwd(), contents:`export * from "./lib/chat-db"; export * from "./lib/kv-db"; export * from "./lib/data-management/idb"; export { withChatWalletStorageMaintenance, tryInitialChatWalletLease, withExclusiveChatWalletRetry } from "./lib/chat-wallet-retry-lock";`},
  bundle:true, platform:"node", packages:"external", write:false,
});
const getApp = () => {
  const mod = {exports:{}};
  new Function("module","require",outputFiles[0].text)(mod,require);
  return mod.exports;
};
const installLocks = locks => Object.defineProperty(global.navigator,"locks",{configurable:true,value:locks});
const keyA = "ai_phone_character_wallet_v1_synthetic-a", keyB = "ai_phone_character_wallet_v1_synthetic-b";
const redos = [{key:keyA,expected:"old-a",value:"new-a"},{key:keyB,expected:"old-b",value:"new-b"}];
const sessionId = "synthetic";
const old = {id:"old",sessionId,content:"old",role:"assistant",status:"sent",createdAt:"2026-01-01T00:00:00Z"};
const newRow = {...old,id:"new",content:"new"};
const preview = {lastMessageId:"new",lastMessagePreview:"new",updatedAt:old.createdAt};
const commit = (api, check, edits = redos, walletCards=true) =>
  api.dbCommitReplyEdit(sessionId,[old.id],[newRow],preview,{snapshot:[old],assertCurrent:check,walletCards},edits);
(async () => {
  // Two pages attempting a retry in the same tick must not both drop
  // their shared leases. Otherwise one commits behind the other's stale cache.
  installLocks(createWalletLockFixture());
  const pages = [getApp(), getApp()];
  await Promise.all(pages.map(page => page.tryInitialChatWalletLease()));
  let commits = 0;
  const retryBoth = () => Promise.allSettled(pages.map(page =>
    page.withExclusiveChatWalletRetry(async () => { commits++; })));
  for (let attempt = 0; attempt < 2; attempt++) {
    const outcomes = await retryBoth();
    assert.equal(commits, 0, "another open page must prevent both wallet commits");
    assert.ok(outcomes.every(result => result.status === "rejected" && /关闭其他/.test(result.reason.message)));
    assert.ok(pages.every(page => !page.isChatWalletRetryBusy()));
  }
  // Unsupported browsers still start normally and do nonfinancial replies.
  const oldChatDb=new Dexie("AiPhoneChatDB");
  oldChatDb.version(1).stores({messages:"id, sessionId, createdAt",sessions:"id, contactId",contacts:"id, characterId"});
  const legacy={...old,id:"legacy",sessionId:"v1 conversation"};
  await oldChatDb.table("messages").put(legacy);
  assert.equal(oldChatDb.isOpen(),true);
  installLocks(undefined);
  let app = getApp();
  await app.hydrateKvDb();
  assert.equal(app.isKvHydrated(),true);
  assert.equal(oldChatDb.isOpen(),false,"old Dexie connection closes on schema change");
  assert.deepEqual(await app.chatDb.messages.get(legacy.id),legacy,"v1 rows are not migrated or rewritten");
  await app.chatDb.sessions.put({id:sessionId,contactId:"a"});
  const resetChat = async () => {await app.chatDb.messages.clear(); await app.chatDb.messages.put(old);};
  await resetChat();
  await app.kvSetAsync(keyA,"old-a");
  await app.kvSetAsync(keyB,"old-b");
  await assert.rejects(commit(app,()=>{}), /无法安全/);
  await commit(app,()=>{},[],false);
  await resetChat();
  const locks=nativeLocks || createWalletLockFixture();
  let exclusiveRequests=0;
  installLocks({request(name,options,callback){
    if(options.mode==="shared") throw new Error("fixture: restricted Web Locks");
    exclusiveRequests++;
    return locks.request(name,options,callback);
  }});
  const restricted=getApp();
  await restricted.hydrateKvDb();
  assert.equal(restricted.isKvHydrated(),true);
  assert.ok((await restricted.initChatDb()).messages.some(row=>row.id===old.id));
  await assert.rejects(commit(restricted,()=>{}),/无法安全/);
  assert.equal(exclusiveRequests,0);
  await commit(restricted,()=>{},[],false);
  await resetChat();
  installLocks(locks);
  // New, leased page; previously unsupported realms cannot retry even if the
  // API appears later in their global context.
  await assert.rejects(commit(app,()=>{}),/无法安全/);
  app=getApp();
  await app.hydrateKvDb();
  assert.equal(app.isKvHydrated(),true);
  const db=new Dexie("AiPhoneKvDB");
  await db.open();
  const entries=db.table("entries");
  const wallet = async () => (await entries.bulkGet([keyA,keyB])).map(row=>row.value);
  const journalCount = () => app.chatDb.walletRetryJournal.count();

  // Active second page fails closed for payments, not for text.
  let finishOther;
  let entered;
  const otherEntered = new Promise(resolve=>{entered=resolve;});
  const other = locks.request("ai-phone-chat-wallet-retry",{mode:"shared"},() => {
    entered();
    return new Promise(resolve=>{finishOther=resolve;});
  });
  await otherEntered;
  await assert.rejects(commit(app,()=>{}),/关闭其他/);
  await assert.rejects(commit(app,()=>{},[]),/关闭其他/);
  assert.equal(await journalCount(),0);
  assert.deepEqual(await wallet(),["old-a","old-b"]);
  finishOther(); await other;

  let archiveStarted, finishArchive;
  const startedArchive = new Promise(resolve=>{archiveStarted=resolve;});
  const archive = app.withChatWalletStorageMaintenance(()=>new Promise(resolve=>{
    archiveStarted(); finishArchive=resolve;
  }));
  await startedArchive;
  await assert.rejects(commit(app,()=>{}), /存档正在处理/);
  finishArchive(); await archive;

  // Real IDB transaction abort (cancellation checked after journal add).
  let calls=0;
  await assert.rejects(commit(app,()=>{if (++calls===2) throw new app.StaleChatRetryError();}), /已停止/);
  assert.equal(await journalCount(),0);
  assert.ok(await app.chatDb.messages.get(old.id));
  assert.deepEqual(await wallet(),["old-a","old-b"]);

  // Disk-only external writer, while the current app still sees old cache.
  await entries.put({key:keyB,value:"concurrent"});
  await assert.rejects(commit(app,()=>{}),/其他页面已变更/);
  assert.equal(await journalCount(),0);
  assert.deepEqual(await wallet(),["old-a","concurrent"]);
  await entries.put({key:keyB,value:"old-b"});

  // Simulate page loss after the commit point: repeatedly fail settlement.
  const proto=Object.getPrototypeOf(Object.getPrototypeOf(entries));
  const bulkPut=proto.bulkPut;
  proto.bulkPut=function(rows,...args){
    if (this.name==="entries" && rows.some(row=>row.key===keyA && row.value==="new-a")) {
      return Promise.reject(new Error("fixture: interruption after chat commit"));
    }
    return bulkPut.call(this,rows,...args);
  };
  try {
    await assert.rejects(commit(app,()=>{
      assert.equal(app.isChatWalletRetryBusy(),true);
      assert.throws(()=>app.kvSet(keyA,"same-page write"),/正在确认保存/);
    }),app.WalletRetryRecoveryRequiredError);
  } finally {proto.bulkPut=bulkPut;}
  assert.equal(await journalCount(),1);
  assert.equal(await app.chatDb.messages.get(old.id),undefined);
  assert.ok(await app.chatDb.messages.get(newRow.id));
  assert.deepEqual(await wallet(),["old-a","old-b"]);
  assert.equal(app.isChatWalletRetryBusy(),true);
  assert.equal(app.isChatWalletRecoveryRequired(),true);
  await assert.rejects(app.waitForChatWalletRetry(),app.WalletRetryRecoveryRequiredError);
  await assert.rejects(app.initChatDb(),app.WalletRetryRecoveryRequiredError);

  // A separate app instance, same IDB: hydrate chat first, then wallet.
  installLocks({request(){return Promise.reject(new Error("fixture: pending redo, lock denied"));}});
  const blocked=getApp();
  await blocked.hydrateKvDb();
  assert.equal(blocked.isKvHydrated(),false);
  await assert.rejects(blocked.initChatDb(),/安全恢复/);
  assert.equal(await journalCount(),1);
  assert.deepEqual(await wallet(),["old-a","old-b"]);
  installLocks(locks);
  const reopened=getApp();
  reopened.registerDynamicPrefix("ai_phone_character_wallet_v1_");
  localStorage.setItem(keyA,"old-a"); // stale fallback must not undo recovery at hydration
  await reopened.initChatDb();
  await reopened.hydrateKvDb();
  assert.equal(reopened.isKvHydrated(),true);
  assert.deepEqual(await wallet(),["new-a","new-b"]);
  assert.equal(reopened.kvGet(keyB),"new-b");
  assert.equal(await journalCount(),0);

  // The wallet already committed, but the journal cleanup was interrupted.
  const nextJournal=[{key:keyA,expected:"new-a",value:"done-a"}];
  const remover=reopened.chatDb.walletRetryJournal.delete;
  reopened.chatDb.walletRetryJournal.delete=async()=>{throw new Error("fixture: interrupted cleanup");};
  try {
    await assert.rejects(reopened.commitChatWalletRetry(nextJournal,journal=>reopened.chatDb.walletRetryJournal.add(journal)),reopened.WalletRetryRecoveryRequiredError);
  } finally { reopened.chatDb.walletRetryJournal.delete=remover; }
  assert.deepEqual(await wallet(),["done-a","new-b"]);
  assert.equal(await journalCount(),1);
  const recovered=getApp();
  await recovered.hydrateKvDb();
  assert.equal(recovered.isKvHydrated(),true);
  assert.equal(recovered.kvGet(keyA),"done-a");
  assert.equal(await journalCount(),0);
  // Waiters must not run on the stale version before cache publication.
  const finalEdits=[{key:keyA,expected:"done-a",value:"last-a"}];
  let enteredCommit, releaseCommit;
  const commitEntered = new Promise(resolve=>{enteredCommit=resolve;});
  const held = new Promise(resolve=>{releaseCommit=resolve;});
  let published=false, waited=false;
  const action=recovered.commitChatWalletRetry(finalEdits,async journal=>{
    await recovered.chatDb.walletRetryJournal.add(journal);
    enteredCommit();
    await held;
  },()=>{ assert.equal(recovered.isChatWalletRetryBusy(),true); published=true; });
  await commitEntered;
  const source = {type:"indexeddb",dbName:"AiPhoneChatDB"};
  await assert.rejects(recovered.exportSource(source),/钱包正在保存/);
  await assert.rejects(recovered.clearSource(source),/钱包正在保存/);
  await assert.rejects(recovered.importSource({...source,stores:[]}),/钱包正在保存/);
  const wait=recovered.waitForChatWalletRetry().then(async()=>{
    assert.ok(published); waited=true;
    assert.equal(recovered.kvGet(keyA),"last-a");
    await recovered.kvSetAsync(keyA,"queued-ordinary-payment");
  });
  assert.equal(waited,false);
  releaseCommit(); await Promise.all([action,wait]);
  assert.equal(recovered.kvGet(keyA),"queued-ordinary-payment");
  assert.equal(await journalCount(),0);
  // Loss of the shared lease after an otherwise complete action cannot
  // be misreported as a cancellation that kept the previous state.
  let failShared = false;
  installLocks({request(name, options, callback){
    if(failShared && options.mode==="shared") return Promise.reject(new Error("fixture: lock lost after commit"));
    return locks.request(name,options,callback);
  }});
  const afterLease=[{key:keyA,expected:"queued-ordinary-payment",value:"done-and-durable"}];
  await assert.rejects(recovered.commitChatWalletRetry(afterLease,
    journal=>recovered.chatDb.walletRetryJournal.add(journal),()=>{failShared=true;}),recovered.WalletRetryRecoveryRequiredError);
  assert.equal((await wallet())[0],"done-and-durable");
  assert.equal(await journalCount(),0);
  assert.equal(recovered.isChatWalletRecoveryRequired(),true);
  console.log("PASS wallet retry journal: unsupported browser, multi-tab exclusion, cancellation, stale disk, same-page writes, crash redo and idempotent cleanup");
})().then(()=>{window.close();process.exit(0);},error=>{console.error(error);process.exit(1);});
