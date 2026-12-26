// Real wallet storage, generated-asset entry points and guarded CAS, with isolated fake KV/model.
const fs=require('node:fs'),assert=require('node:assert/strict'),{transformSync}=require('esbuild');
function load(file,mocks={}){const m={exports:{}};new Function('require','module','exports',transformSync(fs.readFileSync(file,'utf8'),{loader:'ts',format:'cjs'}).code)(id=>{if(id in mocks)return mocks[id];throw Error(file+' missing '+id)},m,m.exports);return m.exports}
global.window={dispatchEvent(){}};global.CustomEvent=class{constructor(t,o){this.type=t;this.detail=o?.detail}};
const memory=new Map();const kv={kvGet:k=>memory.get(k)||null,kvSet:(k,v)=>memory.set(k,v),kvRemove:k=>memory.delete(k),registerDynamicPrefix(){},registerKvMigration(){},isKvHydrated:()=>true,kvCommitIfUnchanged:async(k,expected,value)=>{if((memory.get(k)||null)!==expected)throw Error('钱包版本已变化');memory.set(k,value)}};
const identities=[{id:'u1',name:'用户甲'},{id:'u2',name:'用户乙'}],characters=['role','unconfigured','reset','fresh','stale','zero','same-price','switch','fixed','malformed','legacy'].map(id=>({id,name:'角色'+id,persona:'研究星币文化'}));let active='u1';
const settings={loadBindingConfig:()=>({globalDefaults:{userIdentityId:active}}),loadUserIdentities:()=>identities,resolveUserIdentity:()=>identities.find(u=>u.id===active),loadApiConfigs:()=>[{id:'api'}],loadPresets:()=>[],resolveBinding:(_,owner)=>({worldBookIds:[owner||active],apiConfigId:'api'}),
loadWorldBooks:()=>[{id:'role',entries:[{constant:true,content:'已绑定：当地市场一枚果实定价。'},{constant:false,key:'钱包',content:'已激活：当地用星币。'},{disable:true,constant:true,content:'禁用内容不应出现'},{constant:false,key:'不匹配',content:'休眠内容不应出现'}]},{id:'u1',entries:[{constant:true,content:'用户甲书市场信息'}]},{id:'u2',entries:[{constant:true,content:'用户乙书市场信息'}]},{id:'other',entries:[{constant:true,content:'其他角色未绑定内容'}]}]};
const slip=load('lib/wallet-slip.ts'),custom=load('lib/wallet-custom-currency.ts',{'./wallet-slip':slip}),rules=load('lib/wallet-fixed-rules.ts');
const storage=load('lib/wallet-storage.ts',{'./wallet-custom-currency':custom,'./chat-custom-money':load('lib/chat-custom-money.ts',{'./wallet-custom-currency':custom}),'./wallet-slip':slip,'./wallet-bank-labels':load('lib/wallet-bank-labels.ts'),'./wallet-fixed-rules':rules,'./kv-db':kv,'./settings-storage':settings});
let calls=0,response='',prompt='',mutate,withdrawals=0;
const life=load('lib/wallet-life-generation.ts',{'./wallet-custom-currency':custom,'./llm-prompt-assembler':{isWorldBookEntryActivated:(e,ctx)=>e.constant||ctx.includes(e.key)},'./wallet-slip':slip,'./wallet-storage':storage,'./wallet-fixed-rules':rules,'./settings-storage':settings,'./character-storage':{loadCharacters:()=>characters},'./chat-storage':{loadChatSessions:()=>[],loadChatContacts:()=>[],loadChatMessages:()=>[],getChatMessagePreview:()=>''},'./calendar-storage':{loadCalendarWeekPlan:()=>({items:[]})},'./calendar-utils':{getWeekStartIso:()=>''},'./ytb-runtime':{withdrawYtbIncome(){withdrawals++}},'./chat-engine':{sendLLMRequest:async(_api,_preset,messages)=>{calls++;prompt=messages[0].content;if(mutate){const run=mutate;mutate=undefined;run()}return response}}});
function setup(owner,user,balance){
  const cfg={name:'星币',unit:'枚',side:'after',digits:2,rate:null};
  const created=storage.saveWalletCustomCurrency(cfg,owner,user);assert(created.ok,created.error);
  const id=created.state.customAccounts[0].id;
  assert(storage.setWalletCustomPreference(id,owner,user).ok);
  if(balance)assert(storage.recordWalletCustomEntry(id,String(balance),'手动存入',owner,user).ok);
  return id;
}
const read=(owner,user)=>storage.loadWalletState(owner,user),amount=(owner,user)=>read(owner,user).customAccounts[0].balanceMinor;
const day=n=>{const dt=new Date(Date.now()+n*86400000);return [dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-')};
const row=(id,patch)=>({accountId:id,currency:id,amount:'1.25',direction:'expense',title:'果实采购',detail:'市场买法定食材',category:'购物',counterparty:'农贸市场',counterpartyType:'merchant',createdAt:new Date(Date.now()-120000).toISOString(),...patch});
const hist=(id,n,patch)=>{const out=row(id,patch);delete out.createdAt;return {...out,day:day(n)}};
const fiat=w=>JSON.stringify({balance:w.balance,cards:w.cards,currencyBalances:w.currencyBalances,transactions:w.transactions,creditDebts:w.creditDebts});
(async()=>{
const id=setup('role',undefined,10);storage.setWalletCurrencyBalance('CNY',321,'role');const originalFiat=fiat(read('role'));
response=JSON.stringify({entries:[row(id,{receipt:{type:'market',branch:'市场店',items:[{name:'果实',qty:1,unitPrice:1.25}]}}),row(id,{currency:'CNY',title:'错误币种'}),row(id,{title:'转账朋友',counterparty:'朋友'}),row(id,{amount:'0.123',title:'错误精度'}),row(id,{title:'超出余额',amount:'10000'})]});
const normal=await life.refreshWalletLiving('role');assert.deepEqual(normal,{count:1,skipped:4});assert.equal(calls,1);assert.equal(amount('role'),875);assert.equal(fiat(read('role')),originalFiat);assert.equal(read('role').customAccounts[0].entries[0].detail,'市场买法定食材');assert.equal(read('role').customAccounts[0].entries[0].receipt.items[0].unitPrice,1.25);
assert(prompt.includes('已绑定：当地市场')&&prompt.includes('已激活：当地用星币')&&!prompt.includes('其他角色未绑定')&&!prompt.includes('禁用内容')&&!prompt.includes('休眠内容'));assert(prompt.includes(id)&&prompt.includes('"unit":"枚"'));
const batch=life.prepareCheckPhoneWalletBatch('role');assert(batch.prompt.includes('已绑定'));await batch.apply(JSON.stringify({entries:[row(id)]}));assert.equal(amount('role'),875,'ordinary duplicate');
const period={start:day(-4),end:day(-3)};const rec=life.prepareCheckPhoneWalletHistoricalBatch('role',period);assert(rec.prompt.includes(id)&&rec.prompt.includes('已绑定'));
const got=await rec.apply(JSON.stringify({entries:[hist(id,-4,{title:'工坊酬劳',direction:'income',counterparty:'手工工坊',counterpartyType:'employer',amount:'3.50'}),hist(id,-3,{title:'历史餐费',amount:'1.50',receipt:{type:'dining',note:'清淡',orderNo:'禁止编造号'}}),hist(id,-6,{title:'越界历史'}),hist(id,-3,{title:'私下红包',amount:'2'}),hist(id,-4,{currency:'USD',title:'法币历史'})]}));
assert.deepEqual(got,{count:2,skipped:3});assert.equal(amount('role'),1075);assert.equal(read('role').customAccounts[0].entries.find(e=>e.title==='历史餐费').receipt.orderNo,undefined);assert.equal(fiat(read('role')),originalFiat);assert.throws(()=>life.prepareCheckPhoneWalletHistoricalBatch('role',period),/已回忆/);assert.equal(calls,1);
const normalAgain=life.prepareCheckPhoneWalletBatch('role');await normalAgain.apply(JSON.stringify({entries:[row(id,{title:'替换历史',createdAt:new Date(Date.now()-4*86400000).toISOString()})]}));assert.equal(amount('role'),1075);
const stale=setup('stale',undefined,10);response=JSON.stringify({entries:[row(stale)]});mutate=()=>storage.recordWalletCustomEntry(stale,'2','生成期间手动记账','stale');await assert.rejects(life.refreshWalletLiving('stale'),/变更|变化/);assert.equal(amount('stale'),1200);
const fresh=setup('fresh');response=JSON.stringify({baseAmount:'9.50',entries:[row(fresh)]});await life.refreshWalletLiving('fresh');assert.equal(amount('fresh'),825);assert.equal(read('fresh').customAccounts[0].entries.filter(e=>e.id.startsWith('custom_opening_')).length,1);
const reset=setup('reset',undefined,10);response=JSON.stringify({baseAmount:'2.50',entries:[]});await life.resetWalletAccount({ownerId:'reset'});assert.equal(amount('reset'),250);assert.equal(read('reset').preferredCustomAccountId,reset);
const u1=setup(undefined,'u1',10),u2=setup(undefined,'u2',4);response=JSON.stringify({entries:[row(u1)]});mutate=()=>{active='u2'};await life.refreshWalletLiving();assert.equal(amount(undefined,'u1'),875);assert.equal(amount(undefined,'u2'),400);assert(prompt.includes('用户甲书')&&!prompt.includes('用户乙书'));
const unconfigured=storage.saveWalletCustomCurrency({name:'星币',unit:'枚',side:'after',digits:2,rate:null},'unconfigured');assert(unconfigured.ok);response=JSON.stringify({baseAmount:100,entries:[]});await life.refreshWalletLiving('unconfigured');assert(prompt.includes('默认币种KRW')&&!prompt.includes('币种账户配置'));assert.equal(amount('unconfigured'),0);assert.equal(storage.getWalletCurrencyBalance(read('unconfigured'),'KRW'),100);assert.equal(withdrawals,5);
const zero=setup('zero');response=JSON.stringify({baseAmount:0,entries:[]});await life.refreshWalletLiving('zero');assert.equal(amount('zero'),0);assert(read('zero').customAccounts[0].generationInitialized);
response=JSON.stringify({baseAmount:999,entries:[]});await assert.rejects(life.refreshWalletLiving('zero'),/不允许/);assert.equal(amount('zero'),0);assert(prompt.includes('不写 baseAmount'));
const same=setup('same-price',undefined,10);response=JSON.stringify({entries:[row(same,{title:'午饭',detail:'午饭豆腐套餐'}),row(same,{title:'交通车票',detail:'车票另付'}),row(same,{title:'午饭',detail:'午饭豆腐套餐'})]});const sameResult=await life.refreshWalletLiving('same-price');assert.deepEqual(sameResult,{count:2,skipped:1});assert.equal(amount('same-price'),750);
const first=setup('switch',undefined,10);response=JSON.stringify({entries:[row(first,{title:'上午购买果实',detail:'农贸市场买果实'})]});await life.refreshWalletLiving('switch');const secondRes=storage.saveWalletCustomCurrency({name:'灵石',unit:'块',side:'after',digits:2,rate:null},'switch');assert(secondRes.ok);const second=secondRes.state.customAccounts.find(c=>c.name==='灵石').id;assert(storage.recordWalletCustomEntry(second,'10','独立存款','switch').ok);assert(storage.setWalletCustomPreference(second,'switch').ok);
response=JSON.stringify({entries:[row(second,{title:'上午购买果实',detail:'农贸市场买果实',amount:'4.50'}),row(second,{title:'上午公交票',detail:'购买通勤公交票',amount:'1.25'})]});assert.deepEqual(await life.refreshWalletLiving('switch'),{count:1,skipped:1});assert.equal(read('switch').customAccounts.find(c=>c.id===second).balanceMinor,875);
assert(storage.setWalletCustomPreference(null,'switch').ok);response=JSON.stringify({baseAmount:100,entries:[{direction:'expense',currency:'KRW',amount:10,title:'上午购买果实',detail:'农贸市场买果实',accountId:read('switch').defaultCardId,createdAt:new Date(Date.now()-120000).toISOString()}]});const fiatRepeat=await life.refreshWalletLiving('switch');assert.equal(fiatRepeat.count,0);assert.equal(storage.getWalletCurrencyBalance(read('switch'),'KRW'),100);
const fixed=setup('fixed',undefined,10),wFixed=read('fixed');
storage.saveWalletState({...wFixed,fixedRules:[{id:'fixed-rule',title:'固定收入',kind:'income',currency:'CNY',amount:25,day:1,startMonth:day(0).slice(0,7),enabled:true}]},'fixed');
response=JSON.stringify({entries:[row(fixed)]});await life.refreshWalletLiving('fixed');assert(storage.getWalletCurrencyBalance(read('fixed'),'CNY')>=25);assert.equal(amount('fixed'),875);
// Invalid explicit preference must not silently switch the asset request to fiat
// or trigger even an independent payout before reporting the damaged setup.
const broken=setup('malformed',undefined,10),brokenKey='ai_phone_character_wallet_v1_malformed';
const goodRaw=JSON.parse(memory.get(brokenKey));
for(const changed of [{customAccounts:"malformed"},{preferredCustomAccountId:'custom_nonexistent'},{preferredCustomAccountId:['invalid_id']}]){
  const damaged=JSON.stringify({...goodRaw,...changed});memory.set(brokenKey,damaged);const beforeCalls=calls,beforeWithdrawals=withdrawals;
  await assert.rejects(life.refreshWalletLiving('malformed'),/自定义|货币|币种/);
  assert.throws(()=>life.prepareCheckPhoneWalletBatch('malformed'),/自定义|货币|币种/);
  assert.throws(()=>life.prepareCheckPhoneWalletHistoricalBatch('malformed',{start:day(-4),end:day(-3)}),/自定义|货币|币种/);
  await assert.rejects(life.resetWalletAccount({ownerId:'malformed'}),/自定义|货币|币种/);
  assert.equal(calls,beforeCalls);assert.equal(withdrawals,beforeWithdrawals);assert.equal(memory.get(brokenKey),damaged);
}
response=JSON.stringify({baseAmount:1234,entries:[]});
await life.refreshWalletLiving('legacy');assert.equal(storage.getWalletCurrencyBalance(read('legacy'),'KRW'),1234);assert(!prompt.includes('币种账户配置'));
console.log('PASS preferred custom assets: single model call; normal/batch/recall, precision/denomination/counterparty, duplicate and CAS, reset/initialization, owner identity, active-worldbook scope, unchanged fiat fallback.');
})().catch(e=>{console.error(e);process.exitCode=1});
