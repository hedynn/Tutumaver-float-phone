const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const moduleShim = { exports: {} };
new Function("require", "module", "exports", ts.transpileModule(fs.readFileSync(path.join(__dirname,"../lib/chat-payment-receipt.ts"),"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText)(id=>id==="./wallet-storage"?{roundWalletMoney:(value,currency)=>Math.round(value*(["JPY","KRW"].includes(currency)?1:100))/(["JPY","KRW"].includes(currency)?1:100)}:require(id),moduleShim,moduleShim.exports);
const { chatPaymentReceiptKind, buildChatPaymentReceipt: project } = moduleShim.exports;
function loadReal(file, mappings = {}) {
  const m = {exports:{}};
  new Function("require", "module", "exports", ts.transpileModule(fs.readFileSync(path.join(__dirname,"../",file),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id => Object.hasOwn(mappings,id) ? mappings[id] : require(id),m,m.exports);
  return m.exports;
}
const customMoney = loadReal("lib/chat-custom-money.ts",{"./wallet-custom-currency":loadReal("lib/wallet-custom-currency.ts",{"./wallet-slip":loadReal("lib/wallet-slip.ts")})});


const tx = { id:"debit", cardId:"original", title:"发转账", amount:-520, kind:"payment", category:"转账", currency:"CNY", relatedMessageId:"message", source:"app" };
const session = {id:"s", contactId:"character"};
const owner = {ownerId:"character"};
const recipient = {userIdentityId:"persona"};
const data = {walletTransactionId:"debit", amount:520, currency:"CNY", paymentParties:{senderId:"character",senderName:"原角色名",recipientId:"user:persona",recipientName:"原用户名"}, label:"热饮",status:"pending"};
const msg = {id:"message",sessionId:"s",role:"assistant",mediaType:"transfer",status:"sent",mediaData:data};
const credit = {...tx,id:"credit", title:"收款",amount:80,kind:"transfer_in",currency:"USD",originalCurrency:"CNY",originalAmount:520};
let reads = 0;
const none = () => { reads++; return []; };
const byOwner = o => o.userIdentityId === "persona" ? [credit] : [];
assert.deepEqual(project(tx,owner,msg,session,none),{type:"transfer",sender:"原角色名",recipient:"原用户名",note:"热饮",status:"待领取"});
assert.equal(reads,2);
assert.equal(project(tx,owner,msg,session,byOwner).status,undefined);
assert.equal(project(tx,owner,msg,session,() => undefined).status,undefined);
assert.equal(project(tx,owner,msg,session,o => o.ownerId?[{...tx,kind:"refund",amount:520,relatedMessageId:"message:refund"}]:[]).status,undefined);
const settled = {...msg,mediaData:{...data,status:"received",walletDepositTransactionId:"credit"}};
assert.deepEqual(project(tx,owner,settled,session,byOwner),{type:"transfer",sender:"原角色名",recipient:"原用户名",note:"热饮",status:"已领取"});
assert.equal(project(tx,owner,settled,session,none).status,undefined);
assert.equal(project(credit,recipient,settled,session,none).status,"已领取");
assert.deepEqual(project(tx,{ownerId:"other"},msg,session,none),{type:"transfer"});
assert.deepEqual(project({...credit,currency:"USD",originalCurrency:"EUR"},recipient,settled,session,none),{type:"transfer"});
assert.deepEqual(project({...tx,amount:-521},owner,msg,session,none),{type:"transfer"});
assert.equal(project(tx,owner,{...msg,mediaData:{...data,amount:520.001}},session,none).sender,"原角色名");
assert.deepEqual(project(tx,owner,{...msg,mediaData:{...data,walletTransactionId:"wrong"}},session,none),{type:"transfer"});
assert.deepEqual(project(tx,owner,undefined,undefined,none),{type:"transfer"});
assert.ok(!chatPaymentReceiptKind({...tx,source:"generated"}));
assert.ok(!chatPaymentReceiptKind({...tx,source:"manual"}));
assert.ok(!chatPaymentReceiptKind({...tx,historicalDay:"2026-12-01"}));
assert.ok(!chatPaymentReceiptKind({...tx,category:"礼物"}));
assert.ok(!chatPaymentReceiptKind({...tx,relatedOrderId:"order"}));
const packetTx = {...tx,title:"发红包",category:"红包",amount:-100,currency:"JPY"};
const packet = {...msg,mediaType:"red_packet",senderCharacterId:"character",mediaData:{...data,amount:100,currency:"JPY",count:2,status:"pending",recipientName:"不要假装收件人"}};
const group = {...session,isGroup:true,groupName:"现在群名"};
assert.deepEqual(project(packetTx,owner,packet,group,none),{type:"red_packet",sender:"原角色名",note:"热饮",status:"已发出"});
const claims = [{recipientId:"user:persona",name:"实际领款用户",amount:50,transactionId:"c1"},{recipientId:"other",name:"实际领款角色",amount:50,transactionId:"c2"}];
const c1 = {...packetTx,id:"c1",title:"领取群红包",amount:50,kind:"transfer_in",relatedMessageId:"message:claim:user:persona"};
const c2 = {...c1,id:"c2",relatedMessageId:"message:claim:other"};
const opened = {...packet,mediaData:{...packet.mediaData,status:"opened",packetClaims:claims}};
const groupLedger = o => o.userIdentityId==="persona"?[c1]:o.ownerId==="other"?[c2]:[];
assert.equal(project(packetTx,owner,opened,group,groupLedger).status,"已领取");
assert.equal(project(packetTx,owner,opened,group,o => o.userIdentityId==="persona"?[c1]:[]).status,undefined);
assert.deepEqual(project(c1,recipient,opened,group,none),{type:"red_packet",sender:"原角色名",recipient:"实际领款用户",note:"热饮",status:"已领取"});
assert.deepEqual(project(c1,{userIdentityId:"wrong"},opened,group,none),{type:"red_packet"});
// Older cards lacking snapshots preserve type but must not invent parties or status.
assert.deepEqual(project(tx,owner,{...msg,mediaData:{walletTransactionId:"debit",currency:"CNY",amount:520}},session,none),{type:"transfer"});
console.log("Chat payment receipts: exact linked transfer and group red-packet debit/credit, converted denominations, missing data and exclusions passed.");

// Render the actual payment sheet, then switch persona while it stays open.
// Exercise both receive and return without using a live wallet.
{
  const room = fs.readFileSync(path.join(__dirname,"../components/chat/message-bubble.tsx"),"utf8");
  const start = room.indexOf("export function MediaDetailModal(");
  const end = room.indexOf("\n}",start);
  assert.ok(start >= 0 && end > start);
  const modal = ts.transpileModule(room.slice(start,end+2).replace("export function","function"),{
    compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText;
  let activeId, error, current, touched;
  const write = () => touched++;
  const scope = {
    React:require("react"), useState:()=>["",value=>{error=value;}], PAY_UI:{},
    resolveUserIdentity:()=>({id:activeId}), chatContactDisplayName:()=>"原角色名",
    isChatWalletRetryBusy:()=>false, isCanceledChatWalletCard:()=>false, loadChatMessages:()=>[current],
    sameChatValue:Object.is, walletCurrency:x=>x, formatCurrencyAmount:String,
    chatCustomMoneyAmountLabel:customMoney.chatCustomMoneyAmountLabel,isChatCustomMoneyData:customMoney.isChatCustomMoneyData,
    updateMessageMediaData:write,updateMessageMediaStatus:write,
  };
  const show = new Function(...Object.keys(scope),modal+"\nreturn MediaDetailModal;")(...Object.values(scope));
  function buttons(node) {
    if (Array.isArray(node)) return node.flatMap(buttons);
    if (!node?.props) return [];
    return node.type === "button" ? [node.props.onClick] : buttons(node.props.children);
  }
  const actions = () => buttons(show({msg:current, characterId:"character", userName:"改名用户", onAccept:write}));
  for (const type of ["transfer","red_packet"]) {
    current={...msg,mediaType:type,mediaData:{...data,recipientName:"原用户名"}};
    activeId="wrong"; touched=0;
    assert.equal(actions().length,0);
    activeId="persona";
    const open=actions();
    assert.equal(open.length,2);
    activeId="wrong";
    for(const click of open)click();
    assert.equal(touched,0);
    assert.match(error,/身份已切换/);
    activeId="persona";
    actions()[0]();
    assert.equal(touched,2);
    current={...current,mediaData:{...data,paymentParties:undefined}};
    assert.equal(actions().length,2);
  }
  console.log("PASS private transfer and packet sheet: renamed, mismatched, switched and legacy identities");
}

// Real chat storage, indexed message lookup and actual ledger writes. No model call.
const esbuild=require("esbuild"), {JSDOM}=require("jsdom");
require("fake-indexeddb/auto");
const dom=new JSDOM("<main/>",{url:"https://fixture.invalid/"});
global.window=dom.window;global.document=dom.window.document;global.localStorage=window.localStorage;global.CustomEvent=window.CustomEvent;global.StorageEvent=window.StorageEvent;global.Event=window.Event;window.indexedDB=indexedDB;
Object.defineProperty(global.navigator,"locks",{configurable:true,value:require("./chat-wallet-lock-fixture.cjs").createWalletLockFixture()});
const fixture=`
export {chatDb} from "./lib/chat-db";
export {claimGroupPacket} from "./lib/group-red-packet";
export {hydrateKvDb} from "./lib/kv-db";
export {saveCharacters} from "./lib/character-storage";
export {saveUserIdentities,saveBindingConfig,loadBindingConfig} from "./lib/settings-storage";
export {hydrateChatStorage,pushChatMessage,projectChatPaymentReceipt,updateMessageMediaData} from "./lib/chat-storage";
export {setWalletCurrencyBalance,loadWalletState,recordWalletPayment,recordWalletCredit,saveWalletState} from "./lib/wallet-storage";
`;
const bundle=esbuild.buildSync({stdin:{contents:fixture,resolveDir:process.cwd()},bundle:true,platform:"node",jsx:"automatic",write:false}).outputFiles[0].text;
const apiModule={exports:{}};
new Function("module","require",bundle)(apiModule,require);
const api=apiModule.exports;
(async()=>{
  await api.hydrateKvDb();
  const now=new Date().toISOString();
  const char=(id,name)=>({id,name,persona:"fictional fixture",createdAt:now,updatedAt:now});
  const identity=(id,name)=>({id,name,bio:"",gender:"",age:"",occupation:"",customSettings:""});
  api.saveCharacters([char("character","原角色"),char("other","群成员甲")]);
  api.saveUserIdentities([identity("persona","原用户"),identity("wrong","其他用户")]);
  api.saveBindingConfig({...api.loadBindingConfig(),globalDefaults:{userIdentityId:"persona"},characterBindings:[]},false);
  await api.chatDb.sessions.bulkPut([
    {id:"s",contactId:"character",unreadCount:0,isPinned:false},
    {id:"g",contactId:"group",isGroup:true,groupName:"原群名",participantIds:["character","other"],unreadCount:0,isPinned:false},
  ]);
  await api.hydrateChatStorage();
  api.setWalletCurrencyBalance("CNY",1000,"character");
  api.loadWalletState(undefined,"persona");
  const money={amount:50,currency:"CNY",status:"pending",senderName:"模型误写甲",recipientName:"模型误写乙"};
  const privateCard=api.pushChatMessage({sessionId:"s",role:"assistant",content:"",mediaType:"transfer",mediaData:money});
  assert.deepEqual(privateCard.mediaData.paymentParties,{senderId:"character",senderName:"原角色",recipientId:"user:persona",recipientName:"原用户",groupName:undefined});
  const debitRow=api.loadWalletState("character").transactions.find(row=>row.id===privateCard.mediaData.walletTransactionId);
  assert.deepEqual(await api.projectChatPaymentReceipt(debitRow,"character"),{type:"transfer",sender:"原角色",recipient:"原用户",status:"待领取"});
  assert.deepEqual(await api.projectChatPaymentReceipt(debitRow,"other"),{type:"transfer"});
  const creditRow=api.recordWalletCredit({userIdentityId:"persona",amount:50,currency:"CNY",title:"收款",category:"转账",relatedMessageId:privateCard.id}).transaction;
  assert.ok(creditRow);
  api.updateMessageMediaData(privateCard.id,{...privateCard.mediaData,status:"received",walletDepositTransactionId:creditRow.id});
  assert.equal((await api.projectChatPaymentReceipt(debitRow,"character")).status,"已领取");
  assert.equal((await api.projectChatPaymentReceipt(creditRow,undefined,"persona")).status,"已领取");
  assert.deepEqual(await api.projectChatPaymentReceipt(creditRow,undefined,"wrong"),{type:"transfer"});
  const groupCard=api.pushChatMessage({sessionId:"g",role:"assistant",senderCharacterId:"character",senderName:"原角色",content:"",mediaType:"red_packet",mediaData:{...money,count:2}});
  assert.deepEqual(groupCard.mediaData.paymentParties,{senderId:"character",senderName:"原角色",recipientId:undefined,recipientName:undefined,groupName:"原群名"});
  const groupDebit=api.loadWalletState("character").transactions.find(row=>row.id===groupCard.mediaData.walletTransactionId);
  assert.deepEqual(await api.projectChatPaymentReceipt(groupDebit,"character"),{type:"red_packet",sender:"原角色",groupName:"原群名",status:"已发出"});
  const groupClaim1=api.claimGroupPacket(groupCard,{id:"user:persona",name:"原用户",userIdentityId:"persona"});
  assert.ok(groupClaim1.message,groupClaim1.error);
  const groupClaim2=api.claimGroupPacket(groupClaim1.message,{id:"other",name:"群成员甲",characterId:"other"});
  assert.ok(groupClaim2.message,groupClaim2.error);
  assert.equal((await api.projectChatPaymentReceipt(groupDebit,"character")).status,"已领取");
  const claim1=groupClaim1.message.mediaData.packetClaims[0];
  const claimRow=api.loadWalletState(undefined,"persona").transactions.find(row=>row.id===claim1.transactionId);
  assert.deepEqual(await api.projectChatPaymentReceipt(claimRow,undefined,"persona"),{type:"red_packet",sender:"原角色",recipient:"原用户",groupName:"原群名",status:"已领取"});
  // User outgoing ledger historically has no message reference; hydrated index
  // proves the unique linked debit without storage scanning.
  const userWallet=api.loadWalletState(undefined,"persona");
  api.saveWalletState({...userWallet,balance:1000},undefined,"persona");
  const userDebit=api.recordWalletPayment({userIdentityId:"persona",amount:20,currency:"CNY",title:"发转账",category:"转账"}).transaction;
  assert.ok(userDebit && !userDebit.relatedMessageId);
  const userCard=api.pushChatMessage({sessionId:"s",role:"user",content:"",mediaType:"transfer",mediaData:{...money,amount:20,walletTransactionId:userDebit.id}});
  assert.deepEqual(userCard.mediaData.paymentParties,{senderId:"user:persona",senderName:"原用户",recipientId:"character",recipientName:"原角色",groupName:undefined});
  assert.deepEqual(await api.projectChatPaymentReceipt(userDebit,undefined,"persona"),{type:"transfer",sender:"原用户",recipient:"原角色",status:"待领取"});
  assert.deepEqual(await api.projectChatPaymentReceipt(userDebit,undefined,"wrong"),{type:"transfer"});
  // Edits to current names/bindings cannot rewrite a prior receipt.
  api.saveCharacters([char("character","改名角色"),char("other","群成员甲")]);
  api.saveUserIdentities([identity("persona","改名用户"),identity("wrong","其他用户")]);
  assert.equal((await api.projectChatPaymentReceipt(debitRow,"character")).sender,"原角色");
  assert.equal((await api.projectChatPaymentReceipt(debitRow,"character")).recipient,"原用户");
  console.log("PASS real storage: private/group identity snapshots, user debit index, recipient ledger links, wrong-owner and renamed identity isolation.");
})().then(()=>{dom.window.close();process.exit(0)}).catch(e=>{console.error(e);process.exit(1)});
