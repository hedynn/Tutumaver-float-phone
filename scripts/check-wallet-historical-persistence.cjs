// Disposable real IndexedDB through fake-indexeddb; tests actual KV, wallet storage,
// and historical settlement across failure/reload/concurrent writes. No network.
require("fake-indexeddb/auto");
const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript"),Dexie=require("dexie");
const {window}=new(require("jsdom").JSDOM)("",{url:"https://wallet-history.invalid/"});
window.indexedDB=indexedDB;
Object.assign(global,{window,document:window.document,localStorage:window.localStorage,CustomEvent:window.CustomEvent});
let notices=0,events=0;
window.addEventListener("wallet-state-updated",()=>events++);
window.addEventListener("local-storage-failure",()=>notices++);
function load(file,mocks){const m={exports:{}};new Function("require","module","exports",ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(id=>Object.hasOwn(mocks,id)?mocks[id]:require(id),m,m.exports);return m.exports;}
let apiCalls=0, withdrawals=0;
const names=[{id:"role",name:"程野",persona:"独立虚构账户"}];
const settings={loadWorldBooks:()=>[],loadBindingConfig:()=>({globalDefaults:{userIdentityId:"user"}}),loadUserIdentities:()=>[{id:"user",name:"小嘉"}],resolveUserIdentity:()=>({id:"user",name:"小嘉"}),loadApiConfigs:()=>[],loadPresets:()=>[],resolveBinding:()=>({})};
const kvBundle=require("esbuild").buildSync({stdin:{resolveDir:process.cwd(),contents:'export * from "./lib/kv-db";'},bundle:true,platform:"node",packages:"external",write:false}).outputFiles[0].text;
function instance(){
  const kvModule={exports:{}};
  new Function("module","require",kvBundle)(kvModule,require);
  const kv=kvModule.exports,rules=load("lib/wallet-fixed-rules.ts",{}),slip=load("lib/wallet-slip.ts",{});
  const storage=load("lib/wallet-storage.ts",{"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),"./wallet-slip":slip,"./wallet-bank-labels":load("lib/wallet-bank-labels.ts",{}),"./wallet-fixed-rules":rules,"./kv-db":kv,"./settings-storage":settings});
  const life=load("lib/wallet-life-generation.ts",{"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),"./llm-prompt-assembler":{isWorldBookEntryActivated(){throw Error("Unexpected worldbook activation in unbound fixture");}},"./wallet-slip":slip,"./wallet-storage":storage,"./wallet-fixed-rules":rules,"./settings-storage":settings,"./character-storage":{loadCharacters:()=>names},"./chat-storage":{loadChatSessions:()=>[],loadChatContacts:()=>[],loadChatMessages:()=>[],getChatMessagePreview:()=>""},"./calendar-storage":{loadCalendarWeekPlan:()=>({items:[]})},"./calendar-utils":{getWeekStartIso:()=>""},"./ytb-runtime":{withdrawYtbIncome(){withdrawals++}},"./chat-engine":{sendLLMRequest(){apiCalls++;throw Error("unexpected network")}}});
  return {kv,storage,life};
}
const day=n=>{const dt=new Date();dt.setDate(dt.getDate()+n);return [dt.getFullYear(),String(dt.getMonth()+1).padStart(2,"0"),String(dt.getDate()).padStart(2,"0")].join("-");};
const period={start:day(-7),end:day(-2)};
const key="ai_phone_character_wallet_v1_role";
const db=new Dexie("AiPhoneKvDB");db.version(1).stores({entries:"key"});
const table=db.table("entries");
const disk=async()=>(await table.get(key))?.value;
const proto=Object.getPrototypeOf(Object.getPrototypeOf(table)),put=proto.put;
const putFor=(title,fn)=>{proto.put=function(row,...args){if(this.db.name==="AiPhoneKvDB"&&row?.key===key&&row.value.includes(title))return fn.call(this,row,...args);return put.call(this,row,...args);}};
(async()=>{
  const a=instance();
  const first=a.storage.createDefaultWalletState();
  const raw=JSON.stringify({...first,balance:1000,transactions:[],roleAssetsInitialized:true});
  await table.put({key,value:raw});
  assert.throws(()=>a.life.prepareCheckPhoneWalletHistoricalBatch("role",period),/读取/);
  assert.equal(await disk(),raw,"pre-hydration historical preparation never rewrites disk");
  await a.kv.hydrateKvDb();
  assert(a.kv.isKvHydrated());
  const loaded=a.storage.loadWalletState("role");
  const section=(title,d,amount=25)=>JSON.stringify({entries:[{direction:"expense",currency:"CNY",accountId:loaded.defaultCardId,amount,title,detail:"自己直接向商家付款",category:"餐饮",day:d,counterparty:"祥和餐馆",counterpartyType:"merchant"}]});
  const prep=a.life.prepareCheckPhoneWalletHistoricalBatch("role",period);
  const original=a.kv.kvGet(key);const initialEvents=events;
  // Let the real put happen inside the transaction and then throw; IndexedDB
  // must abort rather than committing or staging optimistic financial bytes.
  putFor("应中止付款",async function(...args){await put.apply(this,args);throw Error("injected transaction abort after put");});
  await assert.rejects(()=>prep.apply(section("应中止付款",day(-6))),/abort/);
  proto.put=put;
  assert.equal(a.kv.kvGet(key),original);
  assert.equal(await disk(),original);
  assert.equal(events,initialEvents);
  assert(notices>0);
  await a.kv.flushKvWrites();
  assert.equal(await disk(),original,"failed historical write cannot be replayed by generic flush");
  const recovered=instance();await recovered.kv.hydrateKvDb();
  assert.equal(recovered.kv.kvGet(key),original,"new startup reads unchanged balance and no historical marker");
  const retry=await prep.apply(section("应中止付款",day(-6)));
  assert.deepEqual(retry,{count:1,skipped:0});
  assert.equal(JSON.parse(await disk()).balance,975);
  assert.equal(a.kv.kvGet(key),await disk());
  assert.equal(events,initialEvents+1);
  const reloaded=instance();await reloaded.kv.hydrateKvDb();
  assert.equal(reloaded.storage.loadWalletState("role").balance,975);
  assert.throws(()=>reloaded.life.prepareCheckPhoneWalletHistoricalBatch("role",{start:day(-6),end:day(-6)}),/已回忆/);
  assert.equal(JSON.parse(await disk()).transactions.filter(tx=>tx.historicalDay===day(-6)).length,1);

  // During the awaited transaction the cache is still the original revision.
  // Neither ordinary synchronous wallet edits nor generic writes/deletes can
  // stage a competing write to this key. An unrelated key isn't blocked.
  const beforePending=a.kv.kvGet(key),second=a.life.prepareCheckPhoneWalletHistoricalBatch("role",period);
  let signal,release;const entered=new Promise(r=>{signal=r}),gate=new Promise(r=>{release=r});
  putFor("等待持久化",function(...args){signal();return Dexie.waitFor(gate).then(()=>put.apply(this,args));});
  const committing=second.apply(section("等待持久化",day(-5)));
  await entered;
  assert.equal(a.kv.kvGet(key),beforePending);
  assert.throws(()=>a.storage.recordWalletCredit({ownerId:"role",currency:"CNY",amount:99,title:"并发转账"}),/确认保存/);
  assert.throws(()=>a.kv.kvSet(key,"wrong"),/确认保存/);
  await assert.rejects(()=>a.kv.kvSetAsync(key,"wrong"),/确认保存/);
  assert.throws(()=>a.kv.kvRemove(key),/确认保存/);
  const unrelated=a.kv.kvSetAsync("unrelated-key","ok");
  release();
  assert.deepEqual(await committing,{count:1,skipped:0});
  await unrelated;
  proto.put=put;
  assert.equal(JSON.parse(await disk()).balance,950);
  assert.equal(a.kv.kvGet(key),await disk());
  assert.equal(a.kv.kvGet("unrelated-key"),"ok");

  // An ordinary write staged just before recall must be persisted first.
  a.storage.saveWalletState({...a.storage.loadWalletState("role"),balance:980},"role");
  const pendingBefore=a.life.prepareCheckPhoneWalletHistoricalBatch("role",period);
  assert.deepEqual(await pendingBefore.apply(section("普通写入后补记",day(-4),10)),{count:1,skipped:0});
  assert.equal(JSON.parse(await disk()).balance,970);
  assert.equal(a.kv.kvGet(key),await disk());

  // A different tab or direct storage operation changed the durable version
  // after preparation, but this tab's cache is stale: reject the CAS.
  const prior=a.life.prepareCheckPhoneWalletHistoricalBatch("role",period);
  const cached=a.kv.kvGet(key);
  const external=JSON.stringify({...JSON.parse(cached),balance:1200});
  await table.put({key,value:external});
  await assert.rejects(()=>prior.apply(section("旧缓存回忆",day(-3))),/其他页面/);
  assert.equal(a.kv.kvGet(key),cached);
  assert.equal(await disk(),external);
  await a.kv.flushKvWrites();
  assert.equal(await disk(),external);
  const latest=instance();await latest.kv.hydrateKvDb();
  assert.equal(latest.storage.loadWalletState("role").balance,1200);
  assert.equal(latest.storage.loadWalletState("role").transactions.some(tx=>tx.title==="旧缓存回忆"),false);
  assert.equal(apiCalls,0);assert.equal(withdrawals,0);
  console.log("PASS historical wallet durable CAS: prehydration block, transaction abort rollback, no dirty retry, new startup, exactly-once date marker, concurrent writer lock, pending-write flush, cross-tab conflict, confirmed disk and cache.");
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{proto.put=put;db.close();window.close()});
