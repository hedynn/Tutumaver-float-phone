const assert=require("node:assert/strict");
const {JSDOM}=require("jsdom");
require("fake-indexeddb/auto");
const Dexie=require("dexie");
const {window}=new JSDOM("",{url:"https://fixture.invalid/"});
Object.assign(global,{window,document:window.document,localStorage:window.localStorage,CustomEvent:window.CustomEvent});
window.indexedDB=indexedDB;
Object.defineProperty(global.navigator,"locks",{configurable:true,value:require("./chat-wallet-lock-fixture.cjs").createWalletLockFixture()});
const code=require("esbuild").buildSync({stdin:{resolveDir:process.cwd(),contents:`
export * from "./lib/chat-wallet-legacy-repair";
export * from "./lib/wallet-storage";
export {hydrateKvDb,kvSetAsync,kvGet,flushKvWrites} from "./lib/kv-db";
export {chatDb,flushPendingChatMessages} from "./lib/chat-db";
export {hydrateChatStorage,upsertImportedChatMessage,updateMessageMediaData,updateChatMessage} from "./lib/chat-storage";`},bundle:true,platform:"node",packages:"external",write:false,jsx:"automatic"}).outputFiles[0].text;
const mod={exports:{}};
new Function("module","require",code)(mod,require);
const api=mod.exports;
(async()=>{
  await api.hydrateKvDb();
  await api.hydrateChatStorage();
  const owner="legacy-fixture",key="ai_phone_character_wallet_v1_"+owner;
  api.setWalletCurrencyBalance("CNY",1000,owner);
  function debit(id,amount,overrides={}) {
    const tx=api.recordWalletPayment({ownerId:owner,amount,currency:"CNY",title:"发红包",category:"红包",
      detail:`Chat 发给用户 ${amount}`,relatedMessageId:id,...overrides});
    assert.ok(tx.ok);
    return tx.transaction;
  }
  const orphan=debit("msg-orphan",25), orphan2=debit("msg-orphan2",30);
  const live=debit("msg-live",50),alias=debit("msg-alias",40);
  const received=debit("msg-received",60),group=debit("msg-group",20),refunded=debit("msg-refunded",15);
  const normal=debit("msg-modern",70,{detail:"角色向用户发送红包"});
  const order=debit("msg-order",8,{relatedOrderId:"order-1"});
  const wrong=debit("msg-wrong",5,{detail:"Chat 发给用户 99"});
  const payment=debit("msg-other",3,{title:"普通商家付款",category:"餐饮"});
  const otherRole=debit("msg-cross-owner",4);
  api.setWalletCurrencyBalance("CNY",100,"other-role");
  api.recordWalletPayment({ownerId:"other-role",amount:4,currency:"CNY",title:"same ref",relatedMessageId:otherRole.relatedMessageId});
  // Durable receipt, group claim and visible card controls.
  api.recordWalletCredit({ownerId:"recipient",amount:60,currency:"CNY",title:"test",relatedMessageId:received.relatedMessageId});
  api.recordWalletCredit({ownerId:"recipient",amount:10,currency:"CNY",title:"group",relatedMessageId:group.relatedMessageId+":claim:recipient"});
  api.recordWalletCredit({ownerId:owner,amount:15,currency:"CNY",title:"refund",relatedMessageId:refunded.relatedMessageId+":refund"});
  // A reset may hide credited transactions but leaves the minimal receipts.
  const recipient=api.loadWalletState("recipient");
  api.saveWalletState({...recipient,transactions:[],processedReferences:api.walletResetReceipts(recipient)},"recipient");
  await api.chatDb.messages.put({id:live.relatedMessageId,sessionId:"legacy-fixture-chat",role:"assistant",status:"sent",mediaType:"red_packet",mediaData:{walletTransactionId:live.id},createdAt:new Date().toISOString(),content:""});
  api.upsertImportedChatMessage({id:"other-id",sessionId:"legacy-fixture-chat",role:"assistant",status:"sent",mediaType:"red_packet",mediaData:{walletTransactionId:alias.id},createdAt:new Date().toISOString(),content:""});
  await api.flushPendingChatMessages();
  await api.flushKvWrites();
  const before=JSON.parse(api.kvGet(key));
  before.currencyBalances.XZZ=123.456;
  before.currencyBalances.USD=1.234;
  await api.kvSetAsync(key,JSON.stringify(before));
  const list=await api.inspectLegacyOrphanChatDebits(owner);
  assert.deepEqual(new Set(list.map(row=>row.id)),new Set([orphan.id,orphan2.id]));
  const pick=id=>api.loadWalletState(owner).transactions.find(tx=>tx.id===id);
  const selected=[list.find(tx=>tx.id===orphan.id),list.find(tx=>tx.id===orphan2.id)];
  // Same-ID revision changes before confirmation cannot silently authorize
  // another debit, even if that debit remains orphaned and eligible.
  for(const alteration of [
    {amount:-26,detail:"Chat 发给用户 26"},
    {currency:"USD"},
    {cardId:"foreign-card"},
  ]) {
    const mutated={...before,transactions:before.transactions.map(tx=>tx.id===orphan.id?{...tx,...alteration}:tx)};
    await api.kvSetAsync(key,JSON.stringify(mutated));
    await assert.rejects(api.repairLegacyOrphanChatDebits(owner,[selected[0]]),/未经本次核对/);
    assert.deepEqual(JSON.parse(api.kvGet(key)),mutated);
    await api.kvSetAsync(key,JSON.stringify(before));
  }
  await assert.rejects(api.repairLegacyOrphanChatDebits(owner,[selected[0],pick(live.id)]),/未经本次核对|仍存在|已存在/);
  assert.deepEqual(JSON.parse(api.kvGet(key)),before);
  await assert.rejects(api.repairLegacyOrphanChatDebits(owner,[selected[0],pick(received.id)]),/领取/);
  assert.deepEqual(JSON.parse(api.kvGet(key)),before);
  const kvDb = new Dexie("AiPhoneKvDB");
  await kvDb.open();
  const entries = kvDb.table("entries");
  const proto=Object.getPrototypeOf(Object.getPrototypeOf(entries)),put=proto.put;
  proto.put=async function(row,...args) {
    const res=await put.call(this,row,...args);
    if (this.name==="entries" && row.key===key && row.value.includes("canceled:message:"+orphan.relatedMessageId)) {
      assert.throws(()=>api.updateMessageMediaData("other-id",{walletTransactionId:orphan.id}),/旧款项正在核对/);
      assert.throws(()=>api.updateChatMessage("other-id",{mediaData:{walletTransactionId:orphan.id}}),/旧款项正在核对/);
      throw new Error("fixture: forced legacy correction abort");
    }
    return res;
  };
  try { await assert.rejects(api.repairLegacyOrphanChatDebits(owner,selected),/abort/); }
  finally { proto.put=put; }
  assert.deepEqual(JSON.parse(api.kvGet(key)),before);
  assert.deepEqual(JSON.parse((await entries.get(key)).value),before);
  const result=await api.repairLegacyOrphanChatDebits(owner,selected);
  kvDb.close();
  assert.equal(result.balance,before.balance+55);
  assert.deepEqual(result.currencyBalances,before.currencyBalances);
  assert.deepEqual(result.cards,before.cards);
  assert.deepEqual(result.transactions,before.transactions.filter(tx=>tx.id!==orphan.id&&tx.id!==orphan2.id));
  assert.equal(api.isCanceledChatWalletCard(owner,orphan.relatedMessageId,orphan.id),true);
  assert.equal(api.isCanceledChatWalletCard(owner,orphan2.relatedMessageId,orphan2.id),true);
  assert.equal((await api.inspectLegacyOrphanChatDebits(owner)).length,0);
  await assert.rejects(api.repairLegacyOrphanChatDebits(owner,[selected[0]]),/未经本次核对/);
  const replay=api.recordWalletPayment({ownerId:owner,amount:25,currency:"CNY",title:"again",relatedMessageId:orphan.relatedMessageId});
  assert.equal(replay.ok,false);
  assert.deepEqual(JSON.parse(api.kvGet(key)),result);
  // Late claim after inspection: the selected debit snapshot is unchanged,
  // but newly-durable receipt evidence makes the entire correction invalid.
  const late=debit("msg-late-claim",10);
  const lateSelected=(await api.inspectLegacyOrphanChatDebits(owner)).find(tx=>tx.id===late.id);
  api.recordWalletCredit({ownerId:"recipient",amount:10,currency:"CNY",title:"late claim",relatedMessageId:late.relatedMessageId});
  await api.flushKvWrites();
  const claimedBefore=api.kvGet(key);
  await assert.rejects(api.repairLegacyOrphanChatDebits(owner,[lateSelected]),/领取/);
  assert.equal(api.kvGet(key),claimedBefore);

  // Actual selected non-CNY and non-default account; prove no changes to
  // CNY, other currency keys, or any nonselected account metadata.
  const foreignOwner="legacy-fx",foreignKey="ai_phone_character_wallet_v1_"+foreignOwner;
  api.setWalletCurrencyBalance("CNY",500,foreignOwner);
  api.setWalletCurrencyBalance("USD",100,foreignOwner);
  const role=api.loadWalletState(foreignOwner);
  api.saveWalletState({...role,cards:[...role.cards,{...role.cards[0],id:"secondary",title:"Secondary bank",currency:"USD",balance:50}]},foreignOwner);
  const paid=api.recordWalletPayment({ownerId:foreignOwner,accountId:"secondary",amount:12,currency:"USD",title:"发转账",
    category:"转账",detail:"Chat 发给用户 12",relatedMessageId:"msg-foreign"}).transaction;
  const fxSelected=(await api.inspectLegacyOrphanChatDebits(foreignOwner)).find(tx=>tx.id===paid.id);
  assert.ok(fxSelected);
  const foreignBefore=JSON.parse(api.kvGet(foreignKey));
  // Simulate a read transaction completion error AFTER durable KV success.
  const txOriginal=api.chatDb.transaction;
  api.chatDb.transaction=async function(...args) {
    const output=await txOriginal.apply(this,args);
    if(args[0]==="r") throw new Error("fixture: readonly close failure after commit");
    return output;
  };
  let fxResult;
  try { fxResult=await api.repairLegacyOrphanChatDebits(foreignOwner,[fxSelected]); }
  finally { api.chatDb.transaction=txOriginal; }
  assert.equal(fxResult.balance,foreignBefore.balance);
  assert.equal(fxResult.currencyBalances.USD,foreignBefore.currencyBalances.USD+12);
  assert.deepEqual({...fxResult.currencyBalances,USD:foreignBefore.currencyBalances.USD},foreignBefore.currencyBalances);
  assert.equal(fxResult.cards.find(card=>card.id==="secondary").balance,50);
  assert.deepEqual(fxResult.cards.filter(card=>card.id!=="secondary"),foreignBefore.cards.filter(card=>card.id!=="secondary"));
  assert.deepEqual(JSON.parse(api.kvGet(foreignKey)),fxResult);
  console.log("PASS legacy orphan wallet: strict shape, live/aliased card, private receipts, group claim, mixed batches, exact survivors and idempotency");
})().then(()=>{window.close();process.exit(0)},error=>{console.error(error);process.exit(1)});
