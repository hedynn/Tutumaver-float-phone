// Production parser, storage, wallet and reroll on synthetic IndexedDB only.
const assert = require('node:assert/strict');
const {JSDOM}=require('jsdom');
require('fake-indexeddb/auto');
Object.defineProperty(global.navigator,'locks',{configurable:true,value:require('./chat-wallet-lock-fixture.cjs').createWalletLockFixture()});
const win=new JSDOM('',{url:'https://fixture.invalid/'}).window;
win.indexedDB=indexedDB;
Object.assign(global,{window:win,document:win.document,localStorage:win.localStorage,CustomEvent:win.CustomEvent,StorageEvent:win.StorageEvent,Event:win.Event});
const mod={exports:{}};
const {outputFiles}=require('esbuild').buildSync({stdin:{resolveDir:process.cwd(),contents:`
  export * from './lib/wallet-storage'; export * from './lib/chat-storage'; export * from './lib/chat-db';
  export * from './lib/kv-db'; export * from './lib/character-storage'; export * from './lib/settings-storage';
  export * from './lib/rich-message-parser'; export * from './lib/chat-custom-money';
  export {handleFollowUpMediaAction,parseAndSaveResponse} from './lib/follow-up-service';
  export {formatRichMediaForHistory} from './lib/llm-prompt-assembler';
`},platform:'node',bundle:true,packages:'external',write:false,loader:{'.css':'empty'}});
new Function('module','require',outputFiles[0].text)(mod,require);
const api=mod.exports;
const send=(draft,isActive)=>api.pushChatMessageWithCustomWallet(draft,isActive);
const draft={name:'星币',unit:'枚',side:'after',digits:2,rate:2};
const wallet=(ownerId,userIdentityId)=>api.loadWalletState(ownerId,userIdentityId);
const account=(id,identity)=>wallet(id,identity).customAccounts?.[0];
const message=(sessionId,role,type,id,amount)=>({sessionId,role,content:'',mediaType:type,mediaData:{status:'pending',customCurrencyId:id,amount},responseBatchId:'batch-'+Math.random()});
function settle(m,receiver,action='claim') {return api.settleCustomMoneyCard(m,receiver,action,receiver.ownerId?'程野':'清嘉');}
const money=(session,amount,accountId,type='transfer')=>message(session,'assistant',type,accountId,amount);
const balances=()=>[account('char')?.balanceMinor,account(undefined,'chat-user')?.balanceMinor];
const last=(room)=>api.loadChatMessages(room).at(-1);
const reroll=(room,card,drafts)=>api.commitChatRetry(room,structuredClone(api.loadChatMessages(room)),card.id,drafts,()=>true,card.id);
async function main(){
  await api.hydrateKvDb();
  const now=new Date().toISOString();
  api.saveCharacters(['char','conflict','group-member'].map(id=>({id,name:id==='char'?'程野':id,persona:'fixture',createdAt:now,updatedAt:now})));
  api.saveUserIdentities(['chat-user','global','other'].map((id,i)=>({id,name:i===0?'清嘉':'同名用户',bio:'',gender:'',age:'',occupation:'',customSettings:''})));
  api.saveBindingConfig({...api.loadBindingConfig(),globalDefaults:{userIdentityId:'global'},characterBindings:[
    {characterId:'char',defaults:{},appOverrides:{chat:{userIdentityId:'chat-user'}}},
    {characterId:'conflict',defaults:{},appOverrides:{chat:{userIdentityId:'chat-user'}}},
  ]},false);
  await api.chatDb.sessions.bulkPut([
    {id:'private',contactId:'char',unreadCount:0},
    {id:'wrong',contactId:'conflict',unreadCount:0},
    {id:'group',contactId:'group-member',unreadCount:0,isGroup:true,groupName:'群',participantIds:['char','group-member']},
  ]);
  await api.hydrateChatStorage();
  assert(api.saveWalletCustomCurrency(draft,'char').ok);
  const role=account('char').id;
  assert(api.recordWalletCustomEntry(role,'100','fixture','char').ok);
  assert(api.setWalletCustomPreference(role,'char').ok);
  assert(api.saveWalletCustomCurrency({...draft,name:'空账户'},'group-member').ok);
  assert(api.setWalletCustomPreference(account('group-member').id,'group-member').ok);
  assert.match(api.chatCustomMoneyPrompt(wallet('group-member')),/余额不足或为零就不发卡片/);
  const roleFiat=wallet('char').transactions;
  const userFiat=wallet(undefined,'chat-user').transactions;
  assert.match(api.chatCustomMoneyPrompt(wallet('char')),new RegExp(role));
  assert.equal(api.chatCustomMoneyPrompt(wallet('conflict')),'');
  await assert.rejects(send({...money('private',1,role),mediaData:{status:'pending',customCurrencyId:role,amount:1,walletExpectedIdentity:'other'}}),/身份已切换/);
  assert.deepEqual(balances(),[10000,undefined]);
  await api.parseAndSaveResponse(`[转账:${role} 1:旧云端]\n\n普通聊天保留。`,'private',0,undefined,[],{silent:true,rejectUnboundWallet:true});
  assert.equal(last('private').content,'普通聊天保留。');
  assert.equal(api.loadChatMessages('private').find(m=>m.content.includes('云端回复')).mediaType,undefined);
  assert.deepEqual(balances(),[10000,undefined]);

  const parts=api.parseAIResponse(`[红包:${role} 1.23:节日快乐]`,[]).parts;
  assert.equal(parts[0].mediaType,'red_packet');assert.equal(parts[0].mediaData.customCurrencyId,role);assert.equal(parts[0].mediaData.currency,undefined);
  // Raw text from the shared headless/scheduled route uses the same parser and debit.
  await api.parseAndSaveResponse(`[红包:${role} 1.23:节日快乐]`,'private',0,undefined,[],{silent:true,senderCharacterId:'char'});
  const packet=last('private');
  if(!packet.mediaData)throw new Error(JSON.stringify(packet));
  assert.equal(packet.mediaData.walletCustomMoney.payer,'role:char');
  assert.equal(packet.mediaData.walletCustomMoney.recipient,'user:chat-user');
  assert.equal(api.chatCustomMoneyAmountLabel(packet.mediaData),'1.23 枚');
  assert.match(api.formatRichMediaForHistory(packet,'清嘉','程野'),/1.23 枚/);
  assert.deepEqual(balances(),[9877,undefined]);
  assert(!(await settle(packet,{userIdentityId:'global'})).message);
  assert.equal(account(undefined,'global'),undefined);
  assert((await settle(packet,{userIdentityId:'chat-user'})).message);
  assert.deepEqual(balances(),[9877,123]);
  assert.equal(account(undefined,'chat-user').rate,null,'explicit lookup rate is not adopted');
  assert.notEqual(account(undefined,'chat-user').id,role);
  assert.deepEqual((({mediaType,payerName,recipientName,note})=>({mediaType,payerName,recipientName,note}))(account(undefined,'chat-user').entries[0].chat),{
    mediaType:'red_packet',payerName:'程野',recipientName:'清嘉',note:'节日快乐',
  });
  assert(!(await settle(packet,{userIdentityId:'chat-user'})).message);
  assert.equal(account(undefined,'chat-user').entries.length,1);

  // Backend acceptance + refund use the same recipient and exact denomination.
  const user=account(undefined,'chat-user').id;
  const userPay=await send(message('private','user','transfer',user,0.02));
  assert.equal(userPay.mediaData.walletCustomMoney.payer,'user:chat-user');
  await api.handleFollowUpMediaAction('accept_transfer','private',api.loadChatMessages('private'));
  assert.deepEqual(balances(),[9879,121]);
  assert.equal(api.loadChatMessages('private').find(m=>m.id===userPay.id).mediaData.status,'received');
  const userRefund=await send(message('private','user','red_packet',user,0.21));
  await api.handleFollowUpMediaAction('decline_red_packet','private',api.loadChatMessages('private'));
  assert.deepEqual(balances(),[9879,121]);
  assert.equal(api.loadChatMessages('private').find(m=>m.id===userRefund.id).mediaData.status,'declined');

  const incomingRefund=await send(money('private',4,role));
  assert((await settle(incomingRefund,{userIdentityId:'chat-user'},'refund')).message);
  assert.deepEqual(balances(),[9879,121]);
  const low=await send(money('private',1000,role));
  assert.equal(low.mediaType,undefined);assert.match(low.content,/余额不足/);
  const wrong=await send(money('private',1,user));
  assert.equal(wrong.mediaType,undefined);assert.match(wrong.content,/未配置/);
  const precise=await send(money('private',0.001,role));
  assert.equal(precise.mediaType,undefined);assert.match(precise.content,/小数位/);
  const bare=await send({sessionId:'private',role:'assistant',...api.parseAIResponse('[转账:2:没有明确指定币种]',[]).parts[0]});
  assert.equal(bare.mediaType,undefined);assert.match(bare.content,/明确币种/);
  const explicit=api.parseAIResponse('[转账:CNY 2:明确指定人民币]',[]).parts[0];
  assert.equal(explicit.mediaData.currency,'CNY');assert(!explicit.mediaData.currencyUnspecified);
  assert.deepEqual(balances(),[9879,121]);

  assert(api.saveWalletCustomCurrency({...draft,unit:'张'},'conflict').ok);
  assert(api.recordWalletCustomEntry(account('conflict').id,'10','fixture','conflict').ok);
  const conflict=await send(money('wrong',2,account('conflict').id));
  assert.match((await settle(conflict,{userIdentityId:'chat-user'})).error,/同名/);
  assert.equal(last('wrong').mediaData.status,'pending');
  assert((await settle(conflict,{userIdentityId:'chat-user'},'refund')).message);
  assert.equal(account('conflict').balanceMinor,1000);

  // Product example: A/B/C/D retry versions leave only current pending debit.
  let card=await send(money('private',1,role));
  const replaced=[];
  for(const next of [2,3,4]){
    replaced.push(card);
    [card]=await reroll('private',card,[money('private',next,role)]);
    assert.equal(balances()[0],9879-next*100);
    for(const old of replaced) {
      assert(!account('char').entries.some(entry=>entry.id===old.mediaData.walletTransactionId));
      assert(api.isCanceledChatWalletCard('char',old.id,old.mediaData.walletTransactionId));
      assert(!(await settle(old,{userIdentityId:'chat-user'})).message);
    }
  }
  const stateBefore=wallet('char'), before=structuredClone(api.loadChatMessages('private'));
  await assert.rejects(reroll('private',card,[money('private',1000,role)]),/余额不足/);
  assert.deepEqual(api.loadChatMessages('private'),before);assert.deepEqual(wallet('char'),stateBefore);
  assert((await settle(card,{userIdentityId:'chat-user'})).message);
  await assert.rejects(reroll('private',card,[money('private',5,role)]),/已处理/);

  // Simulate interrupted message write: ledger settled, visible status still pending.
  const interrupted=await send(money('private',1,role));
  const receiver={userIdentityId:'chat-user'};
  const receiverKey='ai_phone_user_wallet_v1_chat-user';
  const prior=JSON.parse(api.kvGet(receiverKey));
  const result={entryId:'custom_chat_fixture_old_claim'};
  prior.customAccounts[0].entries.unshift({id:result.entryId,amountMinor:100,note:'legacy',createdAt:now,
    chat:{action:'claim',messageId:interrupted.id,debitId:interrupted.mediaData.walletTransactionId,claimant:'user:chat-user'}});
  prior.customAccounts[0].balanceMinor+=100;
  api.kvSet(receiverKey,JSON.stringify(prior));
  assert.equal(last('private').mediaData.status,'pending');
  await assert.rejects(reroll('private',interrupted,[money('private',2,role)]),/领取、退款/);
  const healthy=JSON.parse(api.kvGet(receiverKey));
  const broken=structuredClone(healthy);
  delete broken.customAccounts[0].entries.find(e=>e.id===result.entryId).chat;
  api.kvSet(receiverKey,JSON.stringify(broken));
  await assert.rejects(reroll('private',interrupted,[money('private',2,role)]),/凭据异常/);
  assert.match((await settle(interrupted,receiver,'refund')).error,/凭据异常/);
  api.kvSet(receiverKey,JSON.stringify(healthy));
  const reset={...healthy,resetAt:new Date().toISOString(),processedReferences:api.walletResetReceipts(healthy),customAccounts:healthy.customAccounts.map(c=>({...c,entries:[],balanceMinor:0}))};
  api.kvSet(receiverKey,JSON.stringify(reset));
  await assert.rejects(reroll('private',interrupted,[money('private',2,role)]),/领取、退款/);
  assert.match((await settle(interrupted,receiver,'refund')).error,/领取凭据/);
  assert.match((await settle(interrupted,receiver)).error,/重置前|凭据|已领取/,'a legacy pre-journal interrupted claim never pays twice');
  assert.equal(account(undefined,'chat-user').balanceMinor,0);
  assert.deepEqual(wallet('char').transactions,roleFiat);assert.deepEqual(wallet(undefined,'chat-user').transactions,userFiat);
  // Group: three actors contest one frozen four-share packet, including a repeated claimant.
  const packetGroup=await send({...money('group',0.04,role,'red_packet'),senderCharacterId:'char',
    mediaData:{status:'pending',customCurrencyId:role,amount:0.04,count:4}});
  const claims=await Promise.all([
    api.settleGroupCustomMoneyCard(packetGroup,{ownerId:'group-member'},'claim','同名'),
    api.settleGroupCustomMoneyCard(packetGroup,{ownerId:'char'},'claim','同名'),
    api.settleGroupCustomMoneyCard(packetGroup,{ownerId:'group-member'},'claim','同名'),
    api.settleGroupCustomMoneyCard(packetGroup,{userIdentityId:'global'},'claim','用户'),
  ]);
  assert.equal(claims.filter(c=>c.message).length,3);assert(claims[2].error);
  assert.equal(claims.reduce((sum,row)=>sum+Math.round((row.amount||0)*100),0),3);
  assert.equal(last('group').mediaData.status,'pending');
  assert.equal(last('group').mediaData.packetClaims.length,3);
  assert.equal(new Set(last('group').mediaData.packetClaims.map(c=>c.recipientId)).size,3);
  await assert.rejects(reroll('group',last('group'),[money('group',1,role)]),/已处理/);
  assert.equal((await api.settleGroupCustomMoneyCard(packetGroup,{ownerId:'char'},'refund','程野')).amount,.01);
  assert.equal(last('group').mediaData.status,'declined');
  assert.equal((await api.settleGroupCustomMoneyCard(packetGroup,{ownerId:'char'},'refund','程野')).message,undefined);
  const groupLedger=account('char').entries.find(e=>e.id===packetGroup.mediaData.walletTransactionId).chat;
  assert.equal(groupLedger.groupReturned.amountMinor,1);
  assert.equal(groupLedger.groupAwards.reduce((sum,c)=>sum+c.amountMinor,0),3);
  const transfer=await send({...money('group',0.07,role),senderCharacterId:'char',
    mediaData:{status:'pending',customCurrencyId:role,amount:0.07,recipientName:'group-member'}});
  assert.equal(transfer.mediaData.walletCustomMoney.recipient,'role:group-member');
  assert(!(await api.settleGroupCustomMoneyCard(transfer,{userIdentityId:'global'},'claim','用户')).message);
  assert.equal((await api.settleGroupCustomMoneyCard(transfer,{ownerId:'group-member'},'claim','群成员')).amount,.07);
  assert.equal(last('group').mediaData.status,'received');
  const originalAdd=api.chatDb.messages.add;
  const originalBalance=account('char').balanceMinor, originalCount=api.loadChatMessages('group').length;
  api.chatDb.messages.add=async function(...args) {await originalAdd.apply(this,args);throw Error('fixture insert failed');};
  try {
    await assert.rejects(send({...money('group',1,role,'red_packet'),senderCharacterId:'char'}),/fixture insert failed/);
  } finally {api.chatDb.messages.add=originalAdd;}
  assert.equal(account('char').balanceMinor,originalBalance);
  assert.equal(api.loadChatMessages('group').length,originalCount);
  assert.equal(await api.chatDb.messages.where('sessionId').equals('group').count(),originalCount);
  console.log('PASS exact virtual wallet debit/claim/refund, private parser and late background actions, denomination isolation, 4 retry versions, durable reset/corruption/failure protections');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{api.chatDb.close();win.close();});
