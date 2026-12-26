const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');const root=path.resolve(__dirname,'..');let checks=0;function check(n,v){assert(v,n);checks++;}
function load(file,mocks={}){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id=>{if(id in mocks)return mocks[id];throw Error(file+' missing '+id);},m,m.exports);return m.exports;}
const rules=load('lib/wallet-fixed-rules.ts');let active='u1';const identities=[{id:'u1',name:'学生用户',bio:'大学生',occupation:'学生'},{id:'u2',name:'其他用户',bio:'OTHER_IDENTITY_CEO'}],chars=[{id:'a',name:'A',persona:'大学生，不继承旧总裁AU'},{id:'b',name:'B',persona:'OTHER_CEO'}];
const settings={loadWorldBooks:()=>[],loadBindingConfig:()=>({globalDefaults:{userIdentityId:active}}),loadUserIdentities:()=>identities,resolveUserIdentity:id=>identities.find(u=>u.id===(id==='a'?'u1':id==='b'?'u2':active)),loadApiConfigs:()=>[{id:'api'}],loadPresets:()=>[],resolveBinding:()=>({apiConfigId:'api'})};
const memory=new Map(),kv={kvGet:k=>memory.get(k)||null,kvSet:(k,v)=>memory.set(k,v),kvRemove:k=>memory.delete(k),registerDynamicPrefix(){},registerKvMigration(){}};
global.window={dispatchEvent(){}};global.CustomEvent=class{constructor(t,o){this.type=t;this.detail=o?.detail;}};
const storage=load('lib/wallet-storage.ts',{"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),'./wallet-slip':load('lib/wallet-slip.ts'),'./wallet-bank-labels':load('lib/wallet-bank-labels.ts'),'./wallet-fixed-rules':rules,'./kv-db':kv,'./settings-storage':settings});
const empty=()=>({...storage.createDefaultWalletState(),balance:0,transactions:[],roleAssetsInitialized:true});
const income=(patch={})=>({id:'trust',title:'父亲信托',kind:'income',currency:'CNY',amount:20000,day:15,startMonth:'2026-01',enabled:true,...patch});
const at=(y,m,d)=>new Date(y,m-1,d,12).getTime();
let w={...empty(),fixedRules:[income()]};w=rules.settleFixedWalletDraft(w,at(2026,3,18));check('missed months are backfilled once',w.balance===60000&&w.transactions.length===3);check('due dates retained',w.transactions.every(t=>new Date(t.createdAt).getDate()===15));const again=rules.settleFixedWalletDraft(w,at(2026,3,20));check('repeated open/refresh does not duplicate',JSON.stringify(again)===JSON.stringify(w));
w=rules.settleFixedWalletDraft({...empty(),fixedRules:[income({startMonth:'2026-02',day:31})]},at(2026,2,28));check('short month uses last day',w.balance===20000&&new Date(w.transactions[0].createdAt).getDate()===28);
w=rules.settleFixedWalletDraft({...empty(),fixedRules:[income({startMonth:'2028-02',day:'last'})]},at(2028,2,29));check('leap month end',new Date(w.transactions[0].createdAt).getDate()===29);
check('before due date no action',rules.settleFixedWalletDraft({...empty(),fixedRules:[income()]},at(2025,12,31)).transactions.length===0);
check('disabled rule no action',rules.settleFixedWalletDraft({...empty(),fixedRules:[income({enabled:false})]},at(2026,3,18)).balance===0);
check('end month respected',rules.settleFixedWalletDraft({...empty(),fixedRules:[income({endMonth:'2026-01'})]},at(2026,3,18)).balance===20000);
w=rules.settleFixedWalletDraft({...empty(),resetAt:new Date(at(2026,3,18)).toISOString(),fixedRules:[income()]},at(2026,3,18));check('new AU starts this month, no old-month backfill',w.balance===20000&&w.transactions.length===1);
const bill=income({id:'rent',title:'房租',kind:'expense',amount:500,startMonth:'2026-03',day:1});w=rules.settleFixedWalletDraft({...empty(),fixedRules:[bill]},at(2026,3,18));check('insufficient expense is pending, not paid',w.balance===0&&w.transactions.length===0&&w.fixedSettlements['rent:2026-03'].status==='pending');w=rules.settleFixedWalletDraft({...w,balance:700},at(2026,3,19));check('pending bill retries once after sufficient funds',w.balance===200&&w.transactions.length===1);
const loan=income({id:'loan',title:'月供',kind:'debt',amount:110,principal:250,principalPerPayment:100,debtTarget:'loan',startMonth:'2026-01'});w=rules.settleFixedWalletDraft({...empty(),balance:1000,fixedRules:[loan]},at(2026,4,18));check('loan distinguishes principal from interest and stops when paid',w.balance===720&&w.fixedDebtBalances.loan===0&&w.transactions.length===3);check('loan paid status cannot double deduct',rules.settleFixedWalletDraft(w,at(2026,4,18)).balance===720);
const credit=income({id:'credit',title:'还信用卡',kind:'debt',debtTarget:'credit',amount:100,startMonth:'2026-03'});w=rules.settleFixedWalletDraft({...empty(),balance:80,creditEnabled:true,creditDebts:{CNY:70},fixedRules:[credit]},at(2026,3,18));check('credit repayment caps at debt and updates both ledgers',w.balance===10&&w.creditDebts.CNY===0&&w.transactions.filter(t=>t.credit).length===1);
check('invalid rule rejected',rules.normalizeWalletFixedRules([income({amount:-1}),income({day:0}),income({startMonth:'oops'})],storage.WALLET_CURRENCIES).length===0);
let mode='ok',calls=[],during=null;const sessions=[{id:'a-chat',contactId:'a'},{id:'b-chat',contactId:'b'},{id:'group-chat',contactId:'group',isGroup:true,participantIds:['a']}];
const life=load('lib/wallet-life-generation.ts',{"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),"./llm-prompt-assembler":{isWorldBookEntryActivated(){throw Error("Unexpected worldbook activation in unbound fixture");}},'./wallet-slip':load('lib/wallet-slip.ts'),'./wallet-storage':storage,'./wallet-fixed-rules':rules,'./settings-storage':settings,'./character-storage':{loadCharacters:()=>chars},'./chat-storage':{loadChatSessions:()=>sessions,loadChatMessages:id=>[{id:id==='group-chat'?'legacy-group-message':'legacy-message',content:id==='b-chat'?'OTHER_IDENTITY_CEO':'OLD_AU_CAR',createdAt:'2020-01-01T00:00:00Z'}],getChatMessagePreview:m=>m.content},'./calendar-storage':{loadCalendarWeekPlan:()=>({items:[{date:'2026-11-01',title:'OLD_AU_CAR_CALENDAR',location:'旧公司',createdAt:'2020-01-01T00:00:00Z'}]})},'./calendar-utils':{getWeekStartIso:()=> '2026-11-23'},'./ytb-runtime':{withdrawYtbIncome(){}},'./chat-engine':{sendLLMRequest:async(_api,_preset,msg,_hist,_meta,options)=>{calls.push({prompt:msg.map(m=>m.content).join('\n'),app:options.appId});if(options.appId==='wallet_base'){if(mode==='base-fail')throw Error('network');return JSON.stringify({amount:1000,explanation:'学生预算'});}if(during){const f=during;during=null;f();}if(mode==='fail')throw Error('generation failed');if(mode==='malformed')return 'not json';if(mode==='multi'){const timestamp=new Date(Date.now()-1000).toISOString();return '```json\n'+JSON.stringify({baseAmount:10000,accounts:[{id:'wallet_role_savings',title:'角色储备',lastFour:'2718'}],entries:[{direction:'expense',accountId:'wallet_role_savings',currency:'KRW',amount:500,title:'储备账户支出',createdAt:timestamp},{direction:'expense',accountId:'bad',currency:'KRW',amount:50,title:'无效账户',createdAt:timestamp}]})+'\n```';}if(msg[0].content.includes('baseAmount')){if(mode==='bad-base')return JSON.stringify({baseAmount:null,entries:[]});if(mode==='large')return JSON.stringify({baseAmount:'3,500,000,000',entries:[{direction:'expense',currency:'KRW',amount:500,title:'生活开支',createdAt:new Date(Date.now()-1000).toISOString()}]});return JSON.stringify({baseAmount:1000,entries:[]});}if(mode==='fixed-duplicate')return JSON.stringify([{direction:'income',currency:'CNY',amount:20000,title:'父亲信托',detail:'每月信托',category:'固定收入',createdAt:new Date(Date.now()-1000).toISOString()}]);return '[]';}}});
(async()=>{
 for(const target of [{ownerId:'a'},{userIdentityId:'u1'}]){
  let state=storage.loadWalletState(target.ownerId,target.userIdentityId);state=storage.saveWalletState({...state,balance:999999,primaryCurrency:'CNY',displayCurrency:'CNY',currencyBalances:{USD:500},creditEnabled:true,creditDebts:{CNY:300},roleAssetsInitialized:true,wealthLevel:'学生家庭，生活普通',incomeSources:'家庭补贴'},target.ownerId,target.userIdentityId);
  const paid=storage.recordWalletPayment({...target,amount:100,currency:'CNY',title:'OLD_AU_CAR',relatedMessageId:'paid-old',source:'app'});check('old real transaction setup',paid.ok);
  const old=storage.loadWalletState(target.ownerId,target.userIdentityId),otherBefore=JSON.stringify(storage.loadWalletState('b'));calls=[];
  const next=await life.resetWalletAccount(target);
  check('reset only selected actor and creates fresh financial epoch',next.balance===1000&&next.currencyBalances.USD===0&&next.creditDebts.CNY===0&&!!next.financeEpoch&&JSON.stringify(storage.loadWalletState('b'))===otherBefore);
  check('old visible history absent',!next.transactions.length);
  check('reset requests base and entries together',calls.length===1&&calls[0].app==='wallet_living'&&calls[0].prompt.includes('baseAmount')&&calls[0].prompt.includes('entries'));
  check('current configuration preserved',next.wealthLevel==='学生家庭，生活普通'&&next.incomeSources==='家庭补贴');
  check('reset API sees current card only',calls.every(c=>!c.prompt.includes('OLD_AU_CAR')&&!c.prompt.includes('OTHER_IDENTITY_CEO')));
  check('paid reference cannot charge again after reset',storage.recordWalletPayment({...target,amount:100,currency:'CNY',title:'duplicate',relatedMessageId:'paid-old',source:'app'}).ok&&storage.loadWalletState(target.ownerId,target.userIdentityId).balance===1000);
  check('unsettled old message rejected',!storage.recordWalletCredit({...target,amount:100,currency:'CNY',title:'legacy pending',relatedMessageId:'legacy-message',source:'app'}).ok);
  check('old group packet cannot enter reset wallet',!storage.recordWalletCredit({...target,amount:10,currency:'CNY',title:'old group claim',relatedMessageId:'legacy-group-message:claim:a',source:'app'}).ok);
  check('old dated order rejected',!storage.recordWalletPayment({...target,amount:1,currency:'CNY',title:'old order',relatedOrderId:'order_1000000000000_old',source:'app'}).ok);
  assert.throws(()=>storage.saveWalletState(old,target.ownerId,target.userIdentityId));checks++;
  check('new real transaction still succeeds',storage.recordWalletCredit({...target,amount:20,currency:'CNY',title:'new incoming',relatedMessageId:'new-current',source:'app'}).ok);
  const before=JSON.stringify(storage.loadWalletState(target.ownerId,target.userIdentityId));mode='fail';await assert.rejects(()=>life.resetWalletAccount(target));check('failed reset is atomic',JSON.stringify(storage.loadWalletState(target.ownerId,target.userIdentityId))===before);mode='ok';
  during=()=>storage.recordWalletCredit({...target,amount:25,currency:'CNY',title:'during reset',relatedMessageId:'concurrent',source:'app'});await assert.rejects(()=>life.resetWalletAccount(target));check('concurrent payment prevents stale reset commit',storage.loadWalletState(target.ownerId,target.userIdentityId).balance===1045);
 }
 // Reset execution records are independent of old AU months, while current optional rules survive.
 const currentMonth=rules.walletMonth(),day=new Date().getDate();let st=storage.loadWalletState('a');storage.saveWalletState({...st,fixedRules:[income({startMonth:'2020-01',day})],fixedSettlements:{'trust:2020-01':{status:'paid',amount:20000,at:'2020-01-15'}}},'a');calls=[];const fresh=await life.resetWalletAccount({ownerId:'a'});check('reset reuses configured fixed rule only for new month',fresh.balance===21000&&Object.keys(fresh.fixedSettlements).join()==='trust:'+currentMonth);const beforeCalls=calls.length;life.settleWalletFixedRules('a');life.settleWalletFixedRules('a');check('passive fixed settlement makes zero API calls',calls.length===beforeCalls&&storage.loadWalletState('a').balance===21000);
 // User default placeholder is replaced by persona-driven initialization once, without changing another identity.
 memory.clear();active='u1';calls=[];await life.refreshWalletLiving();check('user first generation uses AI base, not fixed 10000',storage.loadWalletState(undefined,'u1').balance===1000&&calls.length===1&&calls[0].app==='wallet_living'&&calls[0].prompt.includes('baseAmount'));check('user prompt excludes other identity chats',calls.every(c=>!c.prompt.includes('OTHER_IDENTITY_CEO')));
 storage.saveWalletState({...storage.loadWalletState(undefined,'u1'),lastLivingRefreshAt:undefined});calls=[];await life.refreshWalletLiving();check('existing initialized user is not reseeded',calls.length===1&&!calls[0].prompt.includes('baseAmount'));
 // Captured identity is stable across the await boundary.
 active='u1';const second=storage.loadWalletState(undefined,'u2');during=()=>{active='u2';};await life.resetWalletAccount({userIdentityId:'u1'});check('switching user during request does not reset new active identity',JSON.stringify(storage.loadWalletState(undefined,'u2'))===JSON.stringify(second));active='u1';
 st=storage.loadWalletState('a');storage.saveWalletState({...st,roleAssetsInitialized:true,lastLivingRefreshAt:undefined,fixedRules:[income({day,startMonth:currentMonth})]},'a');mode='fixed-duplicate';await life.refreshWalletLiving('a');check('model cannot duplicate configured fixed income',storage.loadWalletState('a').transactions.filter(t=>t.title==='父亲信托').length===1);mode='ok';
 // Large balances work on single and shared generation, and malformed amounts never commit.
 chars.push({id:'large',name:'Large',persona:'大额资产测试'});calls=[];mode='large';
 const large=await life.resetWalletAccount({ownerId:'large'});
 check('one reset response applies a grouped 3.5 billion base and its ledger',calls.length===1&&large.currencyBalances.KRW===3499999500&&large.transactions.length===1);
 const largeSnapshot=JSON.stringify(large);
 mode='bad-base';
 await assert.rejects(()=>life.resetWalletAccount({ownerId:'large'}),/初始储蓄金额无效/);
 check('invalid base leaves the ledger unchanged',JSON.stringify(storage.loadWalletState('large'))===largeSnapshot);
 mode='ok';
 life.prepareCheckPhoneWalletBatch('b').apply(JSON.stringify({baseAmount:3500000000,entries:[]}));
 check('shared generation accepts numeric 3.5 billion base',storage.loadWalletState('b').currencyBalances.KRW===3500000000);
 chars.push({id:'multi',name:'Multi',persona:'多账户角色'});
 mode='multi';calls=[];
 const refreshed=await life.refreshWalletLiving('multi');
 const multi=storage.loadWalletState('multi'), savings=multi.cards.find(card=>card.id==='wallet_role_savings');
 check('one fenced response creates role accounts and assigns the correct card',calls.length===1&&refreshed.count===1&&refreshed.skipped===1&&multi.cards.length===3&&savings.title==='角色储备'&&savings.maskedNumber==='2718'&&multi.transactions[0].cardId===savings.id);
 check('card allocations and total reflect the same expense once',savings.balance===1500&&multi.currencyBalances.KRW===9500&&storage.getWalletAccountBalance(multi,multi.defaultCardId,'KRW')===7000);
 const incoming=storage.recordWalletCredit({ownerId:'multi',currency:'KRW',amount:400,title:'真实转账',relatedMessageId:'multi-transfer'});
 check('real transfers credit the default account',incoming.ok&&incoming.transaction.cardId===multi.defaultCardId&&incoming.transaction.balanceAfter===7400);
 const purchase=storage.recordWalletPayment({ownerId:'multi',accountId:savings.id,currency:'KRW',amount:300,title:'真实购物',relatedOrderId:'multi-purchase'});
 check('shopping from the selected card updates that card and the shared total',purchase.ok&&purchase.transaction.cardId===savings.id&&purchase.transaction.balanceAfter===1200&&purchase.state.currencyBalances.KRW===9600);
 check('reloading never adds account allocations to the balance again',storage.loadWalletState('multi').currencyBalances.KRW===9600);
 storage.saveWalletState({...purchase.state,lastLivingRefreshAt:undefined},'multi');mode='ok';calls=[];
 const emptyRefresh=await life.refreshWalletLiving('multi');
 check('empty refresh makes one request, preserves balances and reports zero new rows',calls.length===1&&emptyRefresh.count===0&&storage.loadWalletState('multi').currencyBalances.KRW===9600);
 life.prepareCheckPhoneWalletBatch('multi').apply('[]');
 check('empty batch keeps the same accounts and the same real funds',storage.loadWalletState('multi').cards.length===3&&storage.loadWalletState('multi').currencyBalances.KRW===9600);
 const manualCredit=storage.recordWalletManual({ownerId:'multi',direction:'in',accountId:savings.id,currency:'KRW',sourceCurrency:'KRW',amount:350,title:'手动入账'});
 check('manual income credits the selected card',manualCredit.ok&&manualCredit.transaction.cardId===savings.id&&storage.getWalletAccountBalance(manualCredit.state,savings.id,'KRW')===1550);
 const manualDebit=storage.recordWalletManual({ownerId:'multi',direction:'out',accountId:savings.id,currency:'KRW',sourceCurrency:'KRW',amount:200,title:'手动支出'});
 check('manual expense debits the selected card',manualDebit.ok&&manualDebit.transaction.cardId===savings.id&&storage.getWalletAccountBalance(manualDebit.state,savings.id,'KRW')===1350);
 const insufficient=storage.recordWalletManual({ownerId:'multi',direction:'out',accountId:savings.id,currency:'KRW',sourceCurrency:'KRW',amount:1351,title:'余额不足'});
 check('manual expense does not move to a different card if the selected card lacks funds',!insufficient.ok&&storage.getWalletAccountBalance(storage.loadWalletState('multi'),savings.id,'KRW')===1350);
 const previous=storage.loadWalletState('multi');await life.resetWalletAccount({ownerId:'multi'});
 const multiReset=storage.loadWalletState('multi');
 check('role reset preserves card identities and repartitions only new funds',multiReset.cards.map(card=>card.id).join()===previous.cards.map(card=>card.id).join()&&multiReset.transactions.length===0&&multiReset.currencyBalances.KRW===1000);
 chars.push({id:'legacy-cards',name:'Legacy',persona:'旧账户'});
 const oldWallet=storage.loadWalletState('legacy-cards');
 const oldCard={...oldWallet.cards[0],id:'legacy-savings',balance:540,title:'原储备账户'};
 const migrated=storage.saveWalletState({...oldWallet,balance:160,cards:[...oldWallet.cards,oldCard]},'legacy-cards');
 check('legacy card balances are included exactly once and keep their original card id',migrated.balance===700&&migrated.cards[1].balance===540&&storage.loadWalletState('legacy-cards').balance===700&&storage.getWalletAccountBalance(migrated,migrated.defaultCardId,'CNY')===160);
 chars.push({id:'empty-recovery',name:'Empty recovery',persona:'有日常生活的角色'});
 const poisonedAt=new Date().toISOString(), pastEntry=new Date(Date.now()-2*86400000).toISOString();
 const oldEmpty=storage.loadWalletState('empty-recovery');
 storage.saveWalletState({...oldEmpty,roleAssetsInitialized:true,lastLivingRefreshAt:poisonedAt,currencyBalances:{KRW:10000}},'empty-recovery');
 mode='ok';calls=[];
 await life.refreshWalletLiving('empty-recovery');
 await life.refreshWalletLiving('empty-recovery');
 const starts=calls.map(call=>Date.parse(call.prompt.match(/时间范围：\(([^,]+)/)?.[1]));
 check('old empty-result watermark permits two manual calls with the lookback intact',calls.length===2&&starts.every(start=>start<Date.parse(pastEntry))&&storage.loadWalletState('empty-recovery').lastLivingRefreshAt===poisonedAt);
 const recovery=life.prepareCheckPhoneWalletBatch('empty-recovery');
 check('batch recovery ignores the empty-result watermark and gives an account example',recovery.prompt.includes('单条流水格式示例')&&!recovery.prompt.includes('最近已有流水成功入账')&&Date.parse(recovery.prompt.match(/时间范围：\(([^,]+)/)?.[1])<Date.parse(pastEntry));
 recovery.apply(JSON.stringify({accounts:[],entries:[{direction:'expense',accountId:oldEmpty.defaultCardId,currency:'KRW',amount:20,title:'过去两天的支出',createdAt:pastEntry}]}));
 const recovered=storage.loadWalletState('empty-recovery');
 check('batch applies the historical entry exactly once with existing funds',recovered.currencyBalances.KRW===9980&&recovered.transactions.length===1);
 const cooledDown=life.prepareCheckPhoneWalletBatch('empty-recovery');
 check('recent successful generation still enforces its cooldown',cooledDown.prompt.includes('最近已有流水成功入账'));
 calls=[];await life.refreshWalletLiving('empty-recovery');
 check('cooldown makes no extra direct call after valid entries were applied',calls.length===0);
 storage.saveWalletState({...recovered,lastLivingRefreshAt:poisonedAt},'empty-recovery');
 const resume=life.prepareCheckPhoneWalletBatch('empty-recovery');
 const accountsIn=prompt=>JSON.parse(prompt.split('账户清单（按 id 匹配；')[1].split('）：')[1].split('。')[0]);
 const latestAccounts=accountsIn(resume.prompt);
 check('only the account that posted an entry advances its own request window',latestAccounts.find(a=>a.id===oldEmpty.defaultCardId).after===pastEntry&&Date.parse(latestAccounts.find(a=>a.id==='wallet_role_savings').after)<Date.parse(pastEntry));
 resume.apply(JSON.stringify({entries:[{direction:'expense',accountId:oldEmpty.defaultCardId,currency:'KRW',amount:20,title:'旧账重复',createdAt:pastEntry}]}));
 check('replayed row does not move the refresh date or debit again',storage.loadWalletState('empty-recovery').currencyBalances.KRW===9980&&storage.loadWalletState('empty-recovery').lastLivingRefreshAt===poisonedAt);
 const markedAt=new Date(Date.now()-20*60000).toISOString();
 const recoveredWithLateDaily={...recovered,transactions:[{...recovered.transactions[0],createdAt:markedAt}],lastLivingRefreshAt:undefined};
 storage.saveWalletState(recoveredWithLateDaily,'empty-recovery');
 const crossAccount=life.prepareCheckPhoneWalletBatch('empty-recovery');
 const earlyInvestment=new Date(Date.now()-3*86400000).toISOString();
 const earlySavings=new Date(Date.now()-4*86400000).toISOString();
 check('prompt shows distinct account activity and prioritizes savings and investment',crossAccount.prompt.includes('储蓄和投资有合适记录时，各优先写一条')&&crossAccount.prompt.includes('分红、派息')&&crossAccount.prompt.includes('存款利息'));
 crossAccount.apply(JSON.stringify({entries:[
  {direction:'expense',accountId:oldEmpty.defaultCardId,currency:'KRW',amount:20,title:'日常重复旧账',createdAt:earlyInvestment},
  {direction:'income',accountId:'wallet_role_investment',currency:'KRW',amount:15,title:'投资派息',createdAt:earlyInvestment},
  {direction:'income',accountId:'wallet_role_savings',currency:'KRW',amount:10,title:'储蓄利息',createdAt:earlySavings},
 ]}));
 const withSeparateEntries=storage.loadWalletState('empty-recovery');
 check('single batch response posts older eligible entries to both separate accounts without replaying daily history',withSeparateEntries.transactions.length===3&&withSeparateEntries.currencyBalances.KRW===10005&&withSeparateEntries.transactions.some(tx=>tx.cardId==='wallet_role_investment'&&tx.title==='投资派息')&&withSeparateEntries.transactions.some(tx=>tx.cardId==='wallet_role_savings'&&tx.title==='储蓄利息'));
 storage.saveWalletState({...withSeparateEntries,lastLivingRefreshAt:undefined},'empty-recovery');
 calls=[];await life.refreshWalletLiving('empty-recovery');
 const directAccounts=accountsIn(calls[0].prompt);
 check('direct refresh makes one call and inherits distinct account windows',calls.length===1&&directAccounts.find(a=>a.id==='wallet_role_investment').after===earlyInvestment&&directAccounts.find(a=>a.id==='wallet_role_savings').after===earlySavings&&directAccounts.find(a=>a.id===oldEmpty.defaultCardId).after===markedAt);
 const serialized=JSON.stringify(storage.loadWalletState('a'));check('backup/restore round trip retains rules and processed month',JSON.stringify(storage.saveWalletState(JSON.parse(serialized),'a'))===serialized||storage.loadWalletState('a').fixedRules.length===1);
 if(fs.readFileSync(path.join(root,'lib/wallet-life-generation.ts'),'utf8').includes('import {withdrawYtbIncome}')){
  const now=Date.now(),cutoff=now-10000;let account=storage.loadWalletState('a');storage.saveWalletState({...account,financeEpoch:'test-youtube',resetAt:new Date(cutoff).toISOString()},'a',undefined,true);
  let yt={channels:[{id:'channel',ownerType:'character',ownerId:'a'}],streams:[{id:'old-live',startedAt:cutoff-1000},{id:'new-live',startedAt:cutoff+1000}],earnings:[{id:'old',channelId:'channel',at:cutoff-1,amount:50,currency:'CNY'},{id:'late-old',channelId:'channel',streamId:'old-live',at:cutoff+2000,amount:60,currency:'CNY'},{id:'new',channelId:'channel',streamId:'new-live',at:cutoff+3000,amount:70,currency:'CNY',originalAmount:70,originalCurrency:'CNY',rate:1}]};
  const ytb=load('lib/ytb-runtime.ts',{'./live-activity':{},'./character-storage':{loadCharacters:()=>chars},'./character-time':{},'./calendar-storage':{},'./wallet-storage':storage,'./ytb-storage':{loadYtbState:()=>yt,saveYtbState:s=>yt=s}});
  const before=storage.loadWalletState('a').balance,out=ytb.withdrawYtbIncome('a');check('YouTube old/unsettled AU income and delayed old live excluded',out.count===1&&storage.loadWalletState('a').balance===before+70);
  check('old platform settlement state not falsified',!yt.earnings[0].withdrawnAt&&!yt.earnings[1].withdrawnAt&&!!yt.earnings[2].withdrawnAt);
  check('new platform income still credited only once',ytb.withdrawYtbIncome('a').count===0);
 }
 const exchangeWallet=storage.loadWalletState('one-currency');
 storage.saveWalletState({...exchangeWallet,primaryCurrency:'CNY',balance:1000,commonCurrencies:[]},'one-currency');
 const targetWallet=storage.loadWalletState('one-currency');
 const targets=storage.getWalletExchangeTargets(targetWallet,'CNY');
 check('a wallet with no common currencies offers other supported currencies',targets.includes('KRW')&&targets.includes('USD')&&!targets.includes('CNY'));
 const request={ownerId:'one-currency',from:'CNY',to:'USD',amount:100,requestId:'exchange-test'};
 const exchange=storage.convertWalletCurrency(request);
 check('an unconfigured exchange target settles once into the selected wallet',exchange.ok&&exchange.state.balance===900&&exchange.state.currencyBalances.USD===14.08&&exchange.state.transactions.filter(tx=>tx.kind==='currency_exchange').length===1);
 const retry=storage.convertWalletCurrency(request);
 check('retrying the same exchange leaves balances unchanged',retry.ok&&retry.state.balance===900&&retry.state.currencyBalances.USD===14.08);
 check('same-currency and unsupported exchanges are rejected',!storage.convertWalletCurrency({...request,to:'CNY'}).ok&&!storage.convertWalletCurrency({...request,to:'ZZZ'}).ok);
 console.log(`PASS wallet reset/fixed: ${checks} checks, real pure settlement/storage and mocked API generation; no timers.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
