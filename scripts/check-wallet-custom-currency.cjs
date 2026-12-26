// Production entry points, synthetic disposable local storage and IndexedDB only.
require('fake-indexeddb/auto');
const assert=require('node:assert/strict'), {JSDOM}=require('jsdom');
const win=new JSDOM('',{url:'https://wallet-test.invalid/'}).window;
win.indexedDB=indexedDB;
Object.assign(global,{window:win,document:win.document,localStorage:win.localStorage,CustomEvent:win.CustomEvent});
const {outputFiles}=require('esbuild').buildSync({stdin:{resolveDir:process.cwd(),contents:
  'export * from "./lib/wallet-storage"; export * from "./lib/wallet-custom-currency"; export * from "./lib/wallet-currency-recommendations"; export * from "./lib/settings-storage"; export * from "./lib/kv-db";export * from "./lib/settings-db";export {createOrGetSession,upsertImportedChatMessage,hydrateChatStorage} from "./lib/chat-storage";'
},bundle:true,platform:'node',packages:'external',write:false,loader:{'.css':'empty'}});
function runtime(){const m={exports:{}};new Function('module','require',outputFiles[0].text)(m,require);return m.exports;}
(async()=>{
const r=runtime();await r.hydrateKvDb();await r.hydrateSettingsDb();await r.hydrateChatStorage();
const entry=(content, props={})=>({uid:content,key:'',comment:'',position:0,use_regex:false,constant:true,disable:false,content,...props});
const book=(id,entries)=>({...r.createWorldBook(id),id,entries});
r.saveWorldBooks([
  book('role',[entry('星港居民用星币结算，日常消费都以星币计价。\n单位：星币，写在数字后，保留 2 位小数。'),
    entry('通用货币：冲突币。单位：甲。'),entry('通用货币：冲突币。单位：乙。'),entry('货币：内部冲突币。单位：甲。单位：乙。'),entry('货币：内部冲突币。单位：丙。'),entry('货币：过精币。精度：3位。'),entry('货币：过精币。小数位：2。'),entry('货币：假币。',{disable:true}),entry('货币：无关币',{constant:false,key:'休眠测试'}),
    entry('通用货币是白银。单位：两，无小数。铜钱也是常用货币。',{constant:false,key:'钱包'}),
    entry('货币：火币。',{constant:false,key:'钱包',useProbability:true,probability:0})]),
  book('user',[entry('通用货币：月石。显示符号：☾，放在数字前。\n1 月石 = 2 人民币。')]),
  book('other',[entry('通用货币：秘密币。')])
]);
r.saveBindingConfig({globalDefaults:{},appDefaults:{chat:{worldBookIds:['user']}},characterBindings:[{characterId:'A',defaults:{},appOverrides:{checkphone:{worldBookIds:['role']}}}]});
const a=r.suggestWalletCurrencies('A');
assert.deepEqual(a.map(c=>c.name),['星币','无关币','白银','铜钱','月石']);assert.equal(a[2].unit,'两');assert.equal(a[2].digits,0);assert.equal(a[0].rate,null);
const b=r.suggestWalletCurrencies();assert.equal(b.length,1);assert.deepEqual([b[0].name,b[0].unit,b[0].side,b[0].rate],['月石','☾','before',2]);
assert.deepEqual(r.suggestWalletCurrencies('B').map(c=>c.name),['月石']);
const otherChat=r.createOrGetSession('B'), roleChat=r.createOrGetSession('A');
const addWord=(id,session)=>r.upsertImportedChatMessage({id,role:'user',sessionId:session.id,content:'休眠测试',status:'sent',createdAt:'2026-01-01T01:00:00Z'});
addWord('messageB',otherChat);assert(r.suggestWalletCurrencies('A').some(c=>c.name==='无关币'));
addWord('messageA',roleChat);assert.deepEqual(r.suggestWalletCurrencies('A'),a);
assert.deepEqual(r.identifyWalletCurrencies('用微信支付。用银行卡结算。使用手机支付。'),[]);
assert.deepEqual(r.identifyWalletCurrencies('通用货币是星币。星币已废止。'),[]);
assert.deepEqual(r.identifyWalletCurrencies('星币已废止。货币：星币。'),[]);
assert.deepEqual(r.identifyWalletCurrencies('货币：星币。星币目前已不再使用。'),[]);
assert.deepEqual(r.identifyWalletCurrencies('星币不可作为法定货币。'),[]);
assert.deepEqual(r.identifyWalletCurrencies('货币：星币。星币不可作为法定货币。'),[]);
for(const clause of ['不允许使用星币','无法使用星币','星币已经不是通用货币','星币不能流通','星币不可流通']) {
  assert.deepEqual(r.identifyWalletCurrencies(clause+'。货币：星币。'),[],clause);
}
assert.deepEqual(r.identifyWalletCurrencies('货币：金币、银币。货币单位：枚。').map(c=>c.name),['金币','银币']);
assert.equal(r.identifyWalletCurrencies('货币：星币。某餐厅不允许使用星币支付。')[0].name,'星币');
assert.equal(r.identifyWalletCurrencies('货币：星币，货币单位：✦，小数位：0。')[0].digits,0);
for(const phrase of ['小数位：3','保留三位小数','保留3位小数','decimal places: 3','小数点后四位'])assert.deepEqual(r.identifyWalletCurrencies('货币：星币。'+phrase+'。'),[],phrase);
assert.equal(r.identifyWalletCurrencies('货币：星币。小数位数：一。')[0].digits,1);
assert.equal(r.identifyWalletCurrencies('货币：星币。禁止使用星币纪念钞。')[0].name,'星币');
assert.equal(r.identifyWalletCurrencies('星币纪念钞已废止。货币：星币。')[0].name,'星币');
assert.equal(r.identifyWalletCurrencies('通用货币：星币。某店不接受星币付款。')[0].name,'星币');
for(const [phrase,want] of [['魔界以灵石作为唯一通用货币','灵石'],['货币单位统一为金币','金币'],['本世界以信用点（CP）结算','信用点'],['星币是这个世界的主要货币','星币']])assert.equal(r.identifyWalletCurrencies(phrase)[0]?.name,want,phrase);
assert.equal(r.identifyWalletCurrencies('本世界以信用点（CP）结算')[0].unit,'CP');
const multi=r.identifyWalletCurrencies('货币：星币、灵石。星币单位：枚。');assert.deepEqual(multi.map(d=>d.unit),['枚','灵石']);
assert.deepEqual(r.identifyWalletCurrencies('禁止使用星币结算。'),[]);
assert.deepEqual(r.identifyWalletCurrencies('通用货币：星币。1 星币=2人民币。1 星币=3人民币。'),[]);
assert.equal(r.identifyWalletCurrencies('通用货币：白银。单位：两。1 两=2人民币。')[0].rate,2);
assert.equal(r.identifyWalletCurrencies('通用货币：星币。1 星币 = 2 万人民币。')[0].rate,null);
// Recommendations identify explicit definitions in enabled untriggered bound
// entries without activating them for ordinary chat/asset generation, or writing any wallet.
const rec=r.getWalletCurrencySuggestions('A');assert.equal(rec.boundBookCount,2);assert(rec.hasConflicts);assert(rec.hasUnsupportedPrecision);
assert.equal(rec.suggestions.find(c=>c.name==='月石').sourceLabel,'聊天 · user');
assert.equal(rec.suggestions.find(c=>c.name==='无关币').sourceLabel,'查手机 · role');
assert(!rec.suggestions.some(c=>['假币','火币','秘密币','冲突币','内部冲突币','过精币'].includes(c.name)));
assert.equal(r.getWalletCurrencySuggestions().boundBookCount,1);
assert.equal(r.identifyWalletCurrencies('官方货币称为金加隆（G）')[0].unit,'G');
assert.equal(r.identifyWalletCurrencies('所有商品皆以灵珀为计价单位')[0].name,'灵珀');
assert.equal(r.identifyWalletCurrencies('货币体系包括金币、银币和铜币').length,3);
assert.equal(r.identifyWalletCurrencies('法定货币是白银。货币单位：两。两位小数。')[0].unit,'两');
assert.equal(r.identifyWalletCurrencies('Currency: Galactic Credits (GC). symbol: GC')[0].name,'Galactic Credits');
assert.equal(r.identifyWalletCurrencies('1 水晶 = 0.25 人民币')[0].rate,0.25);
assert.equal(r.identifyWalletCurrencies('货币：星币。1星币约等于2.5人民币。')[0].rate,2.5);
assert.deepEqual(r.identifyWalletCurrencies('她买了一份甜点，价格 20 星币。'),[]);
assert.deepEqual(r.identifyWalletCurrencies('货币：星币。符号：★。符号：◇。'),[]);
// Title-field definition is supported, but arbitrary descriptive content isn't a new currency.
const settingsBefore=r.loadBindingConfig(), booksBefore=r.loadWorldBooks();
r.saveWorldBooks([...booksBefore,book('titled',[entry('晶石、星券',{key:'货币名称',constant:false}),entry('商户都可以赊账',{comment:'货币名称'})])]);
r.saveBindingConfig({...settingsBefore,characterBindings:[...settingsBefore.characterBindings,{characterId:'Titled',defaults:{worldBookIds:['titled']},appOverrides:{}}]});
assert.deepEqual(r.suggestWalletCurrencies('Titled').map(c=>c.name),['晶石','星券']);
r.saveBindingConfig(settingsBefore);r.saveWorldBooks(booksBefore);
const base=r.loadWalletState('A');assert.equal(base.customAccounts,undefined);
let z=r.saveWalletCustomCurrency(a[0],'A');assert(z.ok);
const id=z.state.customAccounts[0].id;
const afterManual=r.kvGet('ai_phone_character_wallet_v1_A');r.getWalletCurrencySuggestions('A');assert.equal(r.kvGet('ai_phone_character_wallet_v1_A'),afterManual);
assert(r.setWalletCustomPreference(id,'A').ok);
assert.equal(r.loadWalletState('A').preferredCustomAccountId,id);
assert(!r.setWalletCustomPreference(id,'B').ok);
assert(!r.saveWalletCustomCurrency(a[0],'A').ok);
for(const name of ['CNY','港元','美金','日圆'])assert(!r.saveWalletCustomCurrency({...a[0],name},'A').ok);
for(const bad of [{side:['after']},{cardFinish:['green']}])assert(!r.saveWalletCustomCurrency({...a[0],...bad},'A').ok);
assert.equal(r.formatWalletCustomAmount(a[0],9007199254740989),'90,071,992,547,409.89 星币');
assert.equal(r.formatWalletCustomAmount(a[0],9007199254740990),'90,071,992,547,409.90 星币');
assert(!r.saveWalletCustomCurrency({...a[0],rate:0},'A').ok);
assert(!r.recordWalletCustomEntry(id,'0.001','错精度','A').ok);
assert(r.recordWalletCustomEntry(id,'12.34','曲奇','A').ok);
const savedAccount=r.loadWalletState('A').customAccounts[0];
const futureAccount={...savedAccount,cardFinish:'future-style'};
assert.equal(r.normalizeWalletCustomDraft(futureAccount),null);
assert.deepEqual(r.normalizeWalletCustomAccounts([futureAccount]),[{...savedAccount,cardFinish:'black'}]);
assert.deepEqual(r.normalizeWalletCustomAccounts([{...futureAccount,digits:7}]),[]);
assert(!r.recordWalletCustomEntry(id,'-12.35','超支','A').ok);
assert(!r.recordWalletCustomEntry(id,'1','不可跨角色','B').ok);
assert.equal(r.getWalletAssetEstimate(r.loadWalletState('A'),'CNY'),r.getWalletAssetEstimate(base,'CNY'));
assert(!r.WALLET_CURRENCIES.includes(id));
assert(!r.convertWalletCurrency({from:id,to:'CNY',amount:1,ownerId:'A'}).ok);
assert(!r.recordWalletPayment({title:'订单',ownerId:'A',currency:id,amount:1}).ok);
assert(!r.recordWalletCredit({title:'未知',ownerId:'A',currency:id,amount:1}).ok);
assert(!r.saveWalletCustomCurrency({...a[0],digits:0},'A',undefined,id).ok);
assert(!r.saveWalletCustomCurrency({...a[0],name:'新名称'},'A',undefined,id).ok);
assert(!r.saveWalletCustomCurrency({...a[0],unit:'坏'},'A',undefined,id).ok);
const ref={id:'sample',cardId:id,amount:0,kind:'adjustment'};
const keyA='ai_phone_character_wallet_v1_A',latest=r.loadWalletState('A');
r.kvSet(keyA,JSON.stringify({...latest,processedReferences:{'canceled:message:sample':ref,'custom-claim:message:sample':ref}}));
const stale={...base,displayCurrency:'USD'};r.saveWalletState(stale,'A');
assert.equal(r.loadWalletState('A').customAccounts[0].balanceMinor,1234);
for(const key of ['canceled:message:sample','custom-claim:message:sample'])assert.deepEqual(r.loadWalletState('A').processedReferences[key],ref);
z=r.saveWalletCustomCurrency({...a[0],rate:2,cardFinish:'green'},'A',undefined,id);assert(z.ok);
assert.equal(r.getWalletAssetEstimate(z.state,'CNY'),r.getWalletAssetEstimate(base,'CNY')+24.68);
assert.equal(r.formatWalletCustomAmount(z.state.customAccounts[0],1234),'12.34 星币');
const stored=JSON.parse(r.kvGet('ai_phone_character_wallet_v1_A'));
assert.equal(stored.customAccounts[0].balanceMinor,1234);
const realOnlyBase={cards:base.cards,transactions:base.transactions,balance:base.balance};
assert.deepEqual({cards:z.state.cards,transactions:z.state.transactions,balance:z.state.balance},realOnlyBase);
r.kvSet('ai_phone_character_wallet_v1_restore',JSON.stringify(stored));
assert.deepEqual(r.loadWalletState('restore').customAccounts,z.state.customAccounts);
assert.equal(r.loadWalletState('restore').preferredCustomAccountId,id);
r.kvSet('ai_phone_character_wallet_v1_bad',JSON.stringify({...stored,balance:8888,customAccounts:{broken:true},preferredCustomAccountId:'x'}));
const bad=r.loadWalletState('bad');assert.equal(bad.balance,8888);assert.equal(bad.customAccounts,undefined);assert.equal(bad.preferredCustomAccountId,undefined);
assert(!r.saveWalletCustomCurrency(a[0],'bad').ok);
r.saveWalletState({...bad,displayCurrency:'USD'},'bad');
assert.equal(r.loadWalletState('bad').balance,8888);
assert.deepEqual(JSON.parse(r.kvGet('ai_phone_character_wallet_v1_bad')).customAccounts,{broken:true});
assert(r.saveWalletCustomCurrency(b[0],undefined,'u1').ok);
assert.equal(r.loadWalletState(undefined,'u2').customAccounts,undefined);
assert.equal(r.loadWalletState('B').customAccounts,undefined);
// Corrupt custom chat debit metadata remains raw after a later ordinary fiat edit.
const broken=structuredClone(stored);
broken.customAccounts[0].entries.unshift({id:'custom_chat_broken',amountMinor:-1,createdAt:'2026-01-01T01:00:00Z',note:'missing debit proof',chat:{action:'send'}});
const badKey='ai_phone_character_wallet_v1_corruption';
r.kvSet(badKey,JSON.stringify(broken));
const badProjected=r.loadWalletState('corruption');
r.saveWalletState({...badProjected,displayCurrency:'JPY'},'corruption');
assert.deepEqual(JSON.parse(r.kvGet(badKey)).customAccounts,broken.customAccounts);
assert(!r.recordWalletCustomEntry(id,'1','cannot edit malformed proof','corruption').ok);
await assert.rejects(r.assertRetryCardsUnsettled([{id:'broken-card',mediaType:'red_packet',mediaData:{customCurrencyId:id,walletTransactionId:'custom_chat_broken'}}]),/凭据异常/);
assert.equal(r.parseWalletCustomMinor('－１２.３',2),-1230);
const pref=r.loadWalletState('A'),beforeModel=r.captureWalletRevision('A'),target=pref.customAccounts[0];
const generated={id:'generated_one',amountMinor:120,createdAt:'2026-01-03T16:00:00Z',source:'generated',title:'代写春联',historicalDay:'2026-01-03',category:'手作',note:'巷口商户',detail:'测试记录详细说明',receipt:{type:'market'}};
const proposal={...pref,customAccounts:[{...target,generationInitialized:true,entries:[generated,...target.entries],balanceMinor:target.balanceMinor+120}]};
const first=await r.saveGeneratedCustomWalletState(proposal,'A',undefined,beforeModel);
assert.deepEqual(first.customAccounts[0].entries[0],generated);
assert.equal(r.loadWalletState("A").customAccounts[0].generationInitialized,true);
const expected=r.captureWalletRevision('A');
assert(r.recordWalletCustomEntry(id,'1.00','并发手动入账','A').ok);
await assert.rejects(r.saveGeneratedCustomWalletState(proposal,'A',undefined,expected),/变更/);
assert.equal(r.loadWalletState('A').customAccounts[0].balanceMinor,target.balanceMinor+220);
const fiatBefore=r.loadWalletState('A');const switched=r.setWalletDefaultSettlementCurrency({standardCurrency:'JPY'},'A');
assert(switched.ok);assert.equal(switched.state.primaryCurrency,'JPY');assert.equal(switched.state.preferredCustomAccountId,undefined);assert.deepEqual(switched.state.customAccounts,fiatBefore.customAccounts);
assert.equal(r.setWalletDefaultSettlementCurrency({customId:id},'A').state.primaryCurrency,'JPY');
assert.equal(r.loadWalletState('A').preferredCustomAccountId,id);
assert(!r.setWalletDefaultSettlementCurrency({standardCurrency:'unknown'},'A').ok);
console.log('PASS custom currency: scoped recommendations, manual preference, account isolation, precision, dated ledger, backup restore, rates/estimates, unchanged fiat payments');
})().catch(e=>{console.error(e);process.exitCode=1;});
