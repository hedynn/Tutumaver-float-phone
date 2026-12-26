// Real wallet-storage and pure settlement using isolated in-memory KV; no live requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');let checks=0;
function check(label,value){assert(value,label);checks++;}
function load(file,mocks={}){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id=>{if(id in mocks)return mocks[id];throw Error(file+' missing '+id);},m,m.exports);return m.exports;}
const rules=load('lib/wallet-fixed-rules.ts');const identities=[{id:'user',name:'小嘉',bio:'学生'}];const chars=[{id:'role',name:'程野',persona:'普通职员'},{id:'peer',name:'陈某',persona:'同事'},{id:'fresh',name:'新角色',persona:'普通职员'}];
const settings={loadWorldBooks:()=>[],loadBindingConfig:()=>({globalDefaults:{userIdentityId:'user'}}),loadUserIdentities:()=>identities,resolveUserIdentity:()=>identities[0],loadApiConfigs:()=>[{id:'api'}],loadPresets:()=>[],resolveBinding:()=>({apiConfigId:'api'})};
const memory=new Map();let writes=0;const kv={kvGet:k=>memory.get(k)||null,kvSet:(k,v)=>{writes++;memory.set(k,v)},isKvHydrated:()=>true,kvCommitIfUnchanged:async(k,expected,v)=>{assert.equal(memory.get(k),expected);writes++;memory.set(k,v)},kvRemove:k=>memory.delete(k),registerDynamicPrefix(){},registerKvMigration(){}};
global.window={dispatchEvent(){}};global.CustomEvent=class{constructor(t,o){this.type=t;this.detail=o?.detail;}};
const slip=load('lib/wallet-slip.ts');
const storage=load('lib/wallet-storage.ts',{"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),'./wallet-slip':slip,'./wallet-bank-labels':load('lib/wallet-bank-labels.ts'),'./wallet-fixed-rules':rules,'./kv-db':kv,'./settings-storage':settings});
const session={id:'s',contactId:'role',characterRemarkForUser:'嘉嘉',alias:'小野'};let network=0,withdrawal=0;
const life=load('lib/wallet-life-generation.ts',{"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),"./llm-prompt-assembler":{isWorldBookEntryActivated(){throw Error("Unexpected worldbook activation in unbound fixture");}},'./wallet-slip':slip,'./wallet-storage':storage,'./wallet-fixed-rules':rules,'./settings-storage':settings,'./character-storage':{loadCharacters:()=>chars},'./chat-storage':{loadChatSessions:()=>[session],loadChatContacts:()=>[{nickname:'同伴甲'}],loadChatMessages:()=>[],getChatMessagePreview:()=>''},'./calendar-storage':{loadCalendarWeekPlan:()=>({items:[]})},'./calendar-utils':{getWeekStartIso:()=>''},'./ytb-runtime':{withdrawYtbIncome(){withdrawal++}},'./chat-engine':{sendLLMRequest:async()=>{network++;throw Error('unexpected API')}}});
const read=()=>storage.loadWalletState('role');
const day=n=>{const d=new Date();d.setDate(d.getDate()+n);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const at=d=>new Date(d+'T12:00:00').toISOString();
const period={start:day(-8),end:day(-2)},previousDay=day(-6),initial=read(),defaultCardId=initial.defaultCardId;
const settlementRule={id:'salary',title:'固定工资',kind:'income',currency:'CNY',amount:10000,day:1,startMonth:'2020-01',enabled:true};
const fixedRuleState={salary:{status:'pending',amount:10000,at:at(day(-7))}};
const savings={...initial.cards[0],id:'savings',title:'备用储蓄',currency:'CNY',balance:200,accountKind:'savings'};
const existingTx={id:'native_existing',cardId:defaultCardId,kind:'payment',accountType:'card',title:'面馆午餐',amount:-20,currency:'CNY',category:'餐饮',createdAt:at(previousDay),detail:'旧账不动',source:'app',balanceAfter:780,relatedOrderId:'orderold'};
storage.saveWalletState({...initial,balance:1000,currencyBalances:{USD:200},primaryCurrency:'CNY',displayCurrency:'CNY',cards:[...initial.cards,savings],transactions:[existingTx],creditEnabled:true,creditDebts:{CNY:5},roleAssetsInitialized:true,lastLivingRefreshAt:at(day(-1)),fixedRules:[settlementRule],fixedSettlements:fixedRuleState},'role');
const before=read(),peerBefore=JSON.stringify(storage.loadWalletState('peer')),userBefore=JSON.stringify(storage.loadWalletState());
const row=(extra={})=>({direction:'expense',accountId:defaultCardId,currency:'CNY',amount:30,title:'独立商家午餐',detail:'自己到餐馆用餐，向商家支付',category:'餐饮',day:day(-5),counterparty:'祥和餐馆',counterpartyType:'merchant',...extra});
const prepare=(range=period)=>life.prepareCheckPhoneWalletHistoricalBatch('role',range);
const apply=(p,rows)=>p.apply(JSON.stringify({entries:rows}));
(async()=>{
assert.throws(()=>life.prepareCheckPhoneWalletHistoricalBatch('fresh',period),/初始化/);checks++;
for(const invalid of [{start:'2026-02-30',end:period.end},{start:period.end,end:period.start},{start:period.start,end:day(0)},{start:'oops',end:period.end}]){assert.throws(()=>prepare(invalid),/日期/);checks++;}
const oldText=JSON.stringify(read()),oldWrites=writes;
const invalidOnly=prepare();
await assert.rejects(()=>invalidOnly.apply('bad'),/格式/);checks++;
await assert.rejects(()=>invalidOnly.apply(JSON.stringify({entries:[],baseAmount:999999})),/只.*追加|不允许/);checks++;
check('malformed results leave persisted ledger unchanged',JSON.stringify(read())===oldText&&writes===oldWrites);
const rows=[
 row({day:previousDay,title:'面食午饭',amount:20}), // native ledger amount duplicate
 row({day:previousDay,title:'面馆午餐',amount:25}), // old title duplicate
 row({day:day(-4),title:'商场咖啡',receipt:{type:'dining',orderNo:'001',items:[{name:'拿铁',qty:1,unitPrice:10}]},amount:10,detail:'与同事陈某喝咖啡，自己向店家付款',counterparty:'咖啡店'}), // ordinary social context, self expense
 row({day:day(-4),title:'雇佣项目报酬',direction:'income',amount:70,detail:'企业付清项目工作报酬',category:'劳动收入',counterparty:'科技公司',counterpartyType:'employer'}),
 row({day:day(-3),title:'银行利息',direction:'income',accountId:'savings',amount:11,category:'利息',detail:'银行活期结息',counterparty:'城市银行',counterpartyType:'bank'}),
 row({day:day(-3),title:'公交车费',amount:3,category:'交通',detail:'公交卡单次乘车',counterparty:'市公交公司',counterpartyType:'institution'}),
 row({day:day(-3),title:'信用卡餐厅消费',accountId:'wallet_credit_card',amount:50,detail:'信用卡向餐厅支付',counterparty:'餐厅'}),
 row({day:day(-5),title:'私下给朋友汇款',amount:100,detail:'转账给好友',counterparty:'商店'}), // disguised transfer
 row({day:day(-5),counterparty:'小嘉',title:'付款',amount:21}),
 row({day:day(-5),counterparty:'嘉嘉',title:'付款',amount:21}),
 row({day:day(-5),counterparty:'陈某',title:'付款',amount:21}),
 row({day:day(-5),counterparty:'个人朋友',title:'付款',amount:21}),
 row({day:day(-5),title:'伪装消费',receipt:{type:'repayment',to:'信用卡'}}),
 row({day:day(-5),title:'另一笔消费',receipt:{type:'retail',items:[{name:'私人汇款',qty:1,unitPrice:30}]}}),
 row({day:day(-5),title:'假借餐饮',receipt:{type:'dining',note:'给朋友转账'}}),
 row({day:day(-5),title:'付 款',detail:'偷偷转\u200b账',amount:22}),
 row({day:day(-5),counterparty:'同伴甲',title:'付款',amount:21}),
 row({day:day(-5),counterpartyType:'individual',title:'付款',amount:21}),
 row({day:day(-5),title:'给陈某',amount:10}),
 row({day:day(-5),title:'余额不足',amount:999999}),
 row({day:day(-5),title:'未知账户',accountId:'other-account'}),
 row({day:day(-5),title:'储蓄币种不匹配',accountId:'savings',currency:'USD'}),
 row({day:day(-5),title:'信用卡收入',accountId:'wallet_credit_card',direction:'income',counterpartyType:'bank'}),
 row({day:day(-5),direction:'income',title:'固定工资',category:'工资',detail:'补工资',counterparty:'企业',counterpartyType:'employer',amount:10000}),
 row({day:day(-5),title:'补订单',relatedOrderId:'old'}),
 row({day:day(-5),title:'零元',amount:0}),
 row({day:day(-5),title:'负数',amount:-10}),
 row({day:day(-5),title:'未支持币种',currency:'YYY'}),
 row({day:day(-5),title:'错误格式',amount:'1e6'}),
 row({day:day(-5),title:'普通独立消费',amount:35}),
 row({day:day(-5),title:'普通独立消费',amount:35}), // same batch duplicate
 row({day:day(-1),title:'时段外'}),
 row({day:day(-5)+'T08:15:00Z',title:'虚构准确时刻'}),
 row({day:'2026-02-30',title:'不存在日期'}),
];
const prep=prepare();check('prompt requests independent date-only income and expenses in existing accounts',prep.prompt.includes('day=YYYY-MM-DD')&&prep.prompt.includes('已有账单')&&prep.prompt.includes('不允许用户与角色'));
const out=await apply(prep,rows);
check('six distinct legal settlements only',out.count===6&&out.skipped===rows.length-6);
const after=read();
check('net debit, external income and credit debt are settled once',after.balance===1033&&after.creditDebts.CNY===55&&storage.getWalletAccountBalance(after,'savings','CNY')===211);
check('no other wallet touched',JSON.stringify(storage.loadWalletState('peer'))===peerBefore&&JSON.stringify(storage.loadWalletState())===userBefore);
check('existing transaction unchanged',JSON.stringify(after.transactions.find(x=>x.id===existingTx.id))===JSON.stringify(before.transactions.find(x=>x.id===existingTx.id)));
check('fixed rules and settlements and refresh clock unchanged',JSON.stringify(after.fixedRules)===JSON.stringify(before.fixedRules)&&JSON.stringify(after.fixedSettlements)===JSON.stringify(before.fixedSettlements)&&after.lastLivingRefreshAt===before.lastLivingRefreshAt);
const added=after.transactions.filter(x=>x.historicalDay);
check('date only marker persists and old native row not changed',added.length===6&&added.every(x=>x.id.startsWith('history_wallet_')&&x.historicalDay>=period.start&&x.historicalDay<=period.end));
check('recall preserves supported receipt details without inventing order IDs',added.some(x=>x.title==='商场咖啡'&&x.receipt?.items?.[0].name==='拿铁'&&!x.receipt.orderNo));
check('recall requests itemized slips and excludes repayment presets',prep.prompt.includes('必填的中文记录说明')&&!prep.prompt.includes('"repayment":'));
const laterRecall=prepare({start:day(-2),end:day(-2)});
check('subsequent wallet recall sees earlier settled simulated transactions without settling again',laterRecall.prompt.includes('此前已补记并结算')&&laterRecall.prompt.includes('普通独立消费')&&laterRecall.prompt.includes('不能再为同一消费结算'));
const backwardsRecall=prepare({start:day(-8),end:day(-7)});
check('earlier recall does not receive future simulated transactions',!backwardsRecall.prompt.includes('此前已补记并结算')&&!backwardsRecall.prompt.includes('普通独立消费'));
await assert.rejects(()=>apply(prep,rows),/变化|覆盖/);checks++;
const repeat=prepare();const repeatBefore=JSON.stringify(read()),repeatWrites=writes;
const replay=await apply(repeat,[row({day:day(-4),title:'再来不同支出',amount:101}),row({day:day(-3),title:'重复回忆当天但改了金额',amount:19})]);
check('overlapping date even with changed content never charges again',replay.count===0&&replay.skipped===2&&JSON.stringify(read())===repeatBefore&&writes===repeatWrites);
assert.throws(()=>prepare({start:day(-3),end:day(-3)}),/已回忆/);checks++;
const aliasCapture=prepare();
session.characterRemarkForUser="新备注";
const aliasResult=await apply(aliasCapture,[row({day:day(-7),counterparty:"嘉嘉",title:"旧备注收款",amount:12}),row({day:day(-7),counterparty:"新备注",title:"新备注收款",amount:12})]);
check('captured and newly changed aliases both rejected',aliasResult.count===0&&aliasResult.skipped===2);
session.characterRemarkForUser="嘉嘉";
const stale=prepare();
storage.recordWalletCredit({ownerId:'role',currency:'CNY',amount:30,title:'当日工资',relatedMessageId:'newcurrent'});
const liveBefore=JSON.stringify(read());await assert.rejects(()=>apply(stale,[row({day:day(-7),title:'旧账'})]),/变化|覆盖/);checks++;
check('changed wallet revision preserved',JSON.stringify(read())===liveBefore);
const beforeReset=read();storage.saveWalletState({...beforeReset,financeEpoch:'new_epoch',resetAt:at(day(-5))},'role',undefined,true);
assert.throws(()=>prepare(period),/重置/);checks++;
assert.throws(()=>prepare({start:day(-5),end:day(-5)}),/重置/);checks++;
// Auto-convert income retains original currency, supports dedup and correct net amount.
storage.saveWalletState({...read(),balance:1000,currencyBalances:{USD:200},transactions:[],autoConvertReceived:true,resetAt:undefined,creditEnabled:false},'role',undefined,true);
const conversion=await apply(prepare(),[row({day:day(-5),direction:'income',title:'外币工作收入',amount:2,currency:'USD',detail:'公司外币报酬',category:'外部收入',counterparty:'科技公司',counterpartyType:'employer'}),row({day:day(-4),title:'未开信用卡',accountId:'wallet_credit_card'})]);
const converted=read().transactions.find(x=>x.historicalDay);
check('auto-converted external income and disabled credit guard',conversion.count===1&&conversion.skipped===1&&read().balance===1014.2&&converted.originalAmount===2&&converted.originalCurrency==='USD'&&converted.currency==='CNY');
// Normal shared refresh sees and refuses a paraphrase with the same date and amount.
const normal=life.prepareCheckPhoneWalletBatch('role');
check('ordinary generator sees previously recalled dates',normal.prompt.includes('过去日期的普通流水')&&normal.prompt.includes(day(-5)));
const duplicate=normal.apply(JSON.stringify({entries:[
  {direction:'income',title:'企业项目奖金',amount:2,currency:'USD',accountId:defaultCardId,createdAt:at(day(-5))},
  {direction:'expense',title:'完全改名的其他金额',amount:19,currency:'CNY',accountId:defaultCardId,createdAt:at(day(-5))},
  {direction:'expense',title:'后续真实日期普通开销',amount:5,currency:'CNY',accountId:defaultCardId,createdAt:at(day(-4))}
]}));
check('normal later generation cannot double settle recalled day even changed title/amount, new date works',/2 条流水/.test(duplicate||'')&&!read().transactions.some(x=>x.title==='企业项目奖金'||x.title==='完全改名的其他金额')&&read().transactions.some(x=>x.title==='后续真实日期普通开销'&&!x.historicalDay));
check('no separate API or withdrawal is triggered by historical or mocked shared preparation',network===0&&withdrawal===0);
const panel=fs.readFileSync(path.join(root,'components/chat/wallet-panel.tsx'),'utf8'),receipt=fs.readFileSync(path.join(root,'components/chat/wallet-transaction-receipt.tsx'),'utf8');
check('date-only list and receipt markers present',panel.includes('tx.historicalDay ? "回忆入账"')&&receipt.includes('transaction.historicalDay ||')&&receipt.includes('回忆补记 · 已结算'));
console.log(`PASS wallet historical recall: ${checks} guards and ledger round-trip, one atomic settlement, no network or withdrawals.`);

})().catch(e=>{console.error(e);process.exitCode=1});
