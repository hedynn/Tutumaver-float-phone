const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript'),React=require('react');const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');const root=path.resolve(__dirname,'..'),dom=new JSDOM('<div id="root"></div>',{url:'http://localhost',pretendToBeVisual:true});global.window=dom.window;global.document=dom.window.document;global.HTMLElement=dom.window.HTMLElement;global.navigator=dom.window.navigator;global.IS_REACT_ACT_ENVIRONMENT=true;const {createRoot}=require('react-dom/client');
function load(file,mocks){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(id=>id in mocks?mocks[id]:['react','react/jsx-runtime','lucide-react'].includes(id)?require(id):(()=>{throw Error(file+' missing '+id)})(),m,m.exports);return m.exports;}
const css=new Proxy({},{get:(_,k)=>k==='__esModule'?false:k==='default'?css:k});const rules=load('lib/wallet-fixed-rules.ts',{}),fixed=[];const wallet={balance:1000,cards:[{id:'card',maskedNumber:'0000',bankLabel:'银行',cardStyle:'graphite'}],transactions:[],defaultCardId:'card',currencyBalances:{},primaryCurrency:'CNY',displayCurrency:'CNY',fixedRules:[],updatedAt:'2026-11-27',creditDebts:{}};
let targetId='',resetCalls=[],receiptWallet=null,receiptDeferred=null,legacyDetailCalls=0;const manualEntries=[];const exchanges=[];const storage={WALLET_CURRENCIES:['CNY','KRW'],WALLET_UPDATED_EVENT:'wallet-change',getActiveUserWalletIdentityId:()=> 'user-one',loadWalletState:()=>receiptWallet||wallet,saveWalletState:x=>x,formatCurrencyAmount:(n,c)=>`${n} ${c}`,getWalletCurrencyBalance:w=>w.balance,getWalletAccountBalance:(w,id,currency)=>id===w.defaultCardId?w.balance-w.cards.filter(card=>card.id!==id&&card.currency===currency).reduce((sum,card)=>sum+card.balance,0):w.cards.find(card=>card.id===id).balance,getWalletVisibleCurrencies:()=>['CNY'],getWalletAssetEstimate:w=>w.balance,getWalletExchangeTargets:(_,from)=>['CNY','KRW'].filter(currency=>currency!==from),exchangeWalletAmount:amount=>amount*200,convertWalletCurrency:input=>{exchanges.push(input);return {ok:true,state:wallet};},recordWalletManual:input=>{manualEntries.push(input);return {ok:true,state:wallet};}};
const life={settleWalletFixedRules:()=>wallet,refreshWalletLiving:async()=>({count:0,skipped:0}),suggestWalletBase:async()=>({amount:100,currency:'CNY'}),captureWalletTarget:ownerId=>ownerId?{ownerId}:{userIdentityId:'user-one'},resetWalletAccount:async t=>{resetCalls.push(t);return wallet;}};
const editor=load('components/chat/wallet-fixed-rule-editor.tsx',{'@/lib/wallet-fixed-rules':rules,'@/lib/wallet-storage':storage,'./wallet-tools.module.css':css});
const reset=load('components/chat/wallet-reset-control.tsx',{'@/lib/wallet-life-generation':life,'@/lib/wallet-storage':storage,'./wallet-tools.module.css':css});
const banks=load('lib/wallet-bank-labels.ts',{});
const bankCard=load('components/chat/wallet-bank-card.tsx',{'./wallet-bank-card.module.css':css});
const customCurrency=load('lib/wallet-custom-currency.ts',{'./wallet-slip':load('lib/wallet-slip.ts',{})});
const custom=load('components/chat/wallet-custom-currencies.tsx',{'./wallet-bank-card':bankCard,'./wallet-custom-currencies.module.css':css,'@/lib/wallet-custom-currency':customCurrency,'@/lib/wallet-currency-recommendations':{getWalletCurrencySuggestions:()=>({suggestions:[],boundBookCount:0,hasConflicts:false,hasUnsupportedPrecision:false})},'@/lib/wallet-storage':storage});
const role=load('components/chat/wallet-role-setup.tsx',{'@/lib/wallet-bank-labels':banks,'@/lib/wallet-life-generation':life,'@/lib/wallet-storage':storage,'./wallet-fixed-rule-editor':editor,'./wallet-custom-currencies':custom});
const receipt=load('components/chat/wallet-transaction-receipt.tsx', {
  '@/styles/wallet-slips.css':{}, '@/lib/wallet-slip':load('lib/wallet-slip.ts',{}),
  '@/lib/bilingual-text':load('lib/bilingual-text.ts',{}),
  '@/lib/wallet-storage':storage,'@/lib/wallet-custom-currency':customCurrency,
  '@/components/checkphone/checkphone-bilingual-text':{CheckPhoneBilingualText:({text})=>React.createElement('span',null,text)},
  './wallet-transaction-receipt.module.css':css,
});
const paymentReceipt=load('lib/chat-payment-receipt.ts',{'./wallet-storage':{roundWalletMoney:(n,c)=>Math.round(n*100)/100}});
const panel=load('components/chat/wallet-panel.tsx',{'@/lib/chat-storage':{projectLegacyChatPaymentDetail:async tx=>{legacyDetailCalls++;return tx.detail;},projectChatPaymentReceipt:async tx=>receiptDeferred?await receiptDeferred:paymentReceipt.chatPaymentReceiptKind(tx)?{type:paymentReceipt.chatPaymentReceiptKind(tx)}:undefined},'@/lib/chat-payment-receipt':paymentReceipt,'@/lib/settings-storage':{peekGlobalWalletIdentityId:()=> 'user-one'},'./wallet-card-snap':load('components/chat/wallet-card-snap.ts',{}),'@/lib/wallet-bank-labels':banks,'./wallet-transaction-receipt':receipt,'./wallet-ledger.module.css':css,'./wallet-bank-card':bankCard,'./wallet-custom-currencies':custom,'./wallet-bank-card.module.css':css,'@/lib/wallet-life-generation':life,'@/lib/wallet-storage':storage,'@/lib/character-storage':{CHARACTERS_UPDATED_EVENT:'chars',loadCharacters:()=>[{id:'a',name:'角色A'}]},'@/lib/ytb-runtime':{withdrawYtbIncome(){}},'./wallet-role-setup':role,'./wallet-fixed-rule-editor':editor,'./wallet-reset-control':reset});
const app=createRoot(document.getElementById('root'));const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text);const click=el=>React.act(()=>el.click());
(async()=>{
 React.act(()=>app.render(React.createElement(panel.WalletPanel,{onBack(){}})));click(document.querySelector('[aria-label="钱包设置"]'));
 const settings=document.querySelector('[aria-label="钱包设置"][role="dialog"]');assert(settings);const buttons=[...settings.querySelectorAll('button')];assert(buttons.indexOf(button('重置余额与流水'))>buttons.indexOf(button('完成')),'Reset is below Done');assert(settings.textContent.indexOf('固定收支规则')>settings.textContent.indexOf('收入来源'),'Rules are below income source');
 const select=settings.querySelector('select');React.act(()=>{select.value='a';select.dispatchEvent(new window.Event('change',{bubbles:true}));});assert(settings.textContent.includes('角色A'));
 click(button('重置余额与流水'));const confirm=document.querySelector('[aria-label="重置余额与流水"][role="dialog"]');assert(confirm.textContent.includes('角色A'));
 await React.act(async()=>{button('确认重新生成').click();await Promise.resolve();});assert.deepEqual(resetCalls,[{ownerId:'a'}],'Only selected char resets');
 React.act(()=>{select.value='';select.dispatchEvent(new window.Event('change',{bubbles:true}));});click(button('重置余额与流水'));await React.act(async()=>{button('确认重新生成').click();await Promise.resolve();});assert.deepEqual(resetCalls[1],{userIdentityId:'user-one'},'User reset captures identity');
 assert(!settings.textContent.includes('设置 角色A 的用币习惯'),'Switching back to user removes the old role setup');click(document.querySelector('section.rules .heading button'));assert(button('保存规则'));click(button('保存规则'));assert(document.querySelector('[role="alert"]'),'Incomplete rule validation stays in editor');click(button('取消'));assert(!button('保存规则'));
 // The native round checkbox rule applies outside dialogs but leaves switches/hidden proxies alone.
 const sheet=fs.readFileSync(path.join(root,'styles/components.css'),'utf8');const marker=sheet.slice(sheet.indexOf('/* Visible native checkboxes'));const checkboxRules=[];require('postcss').parse(marker).walkRules(rule=>{if(rule.selector.includes(':root input'))checkboxRules.push(rule)});
 const selector=marker.match(/(:root input[^\n{]+)\s*\{/)[1].trim();
 for(const attrs of ['', 'class="ui-checkbox-accent"','class="settings-check"']){const node=document.createElement('div');node.innerHTML=`<input type="checkbox" ${attrs}>`;document.body.append(node);assert(node.firstChild.matches(selector));node.remove();}
 for(const attrs of ['role="switch"','class="switch-input"','class="sr-only"','class="peer"','class="opacity-0"','class="settingToggleInput"','hidden']){const node=document.createElement('div');node.innerHTML=`<input type="checkbox" ${attrs}>`;document.body.append(node);assert(!node.firstChild.matches(selector),attrs);node.remove();}
 assert(marker.includes('border-radius:50%')&&marker.includes('background:#1e1e1e'));assert(checkboxRules.length>=2);assert(checkboxRules.every(rule=>!rule.nodes.some(n=>n.type==='decl'&&n.prop==='font-size')),'Checkbox sizing does not alter label fonts');
 const storedCards=wallet.cards,storedTransactions=wallet.transactions;
 wallet.cards=[{...storedCards[0],title:'日常账户',accountKind:'cash'},{...storedCards[0],id:'savings',title:'储备账户',accountKind:'savings',currency:'CNY',balance:250}];
 wallet.transactions=[{id:'debit-row',cardId:'card',title:'日常消费',amount:-50,currency:'CNY',createdAt:'2026-12-09T12:00:00'},{id:'savings-row',cardId:'savings',title:'储备流水',amount:100,currency:'CNY',createdAt:'2026-12-09T12:00:00',category:'入账',detail:'本月转入'}];
 global.requestAnimationFrame=callback=>{queueMicrotask(callback);return 1;};
 global.cancelAnimationFrame=()=>{};
 React.act(()=>app.render(React.createElement(panel.WalletPanel,{key:'char',ownerId:'a',readOnly:true,onBack(){}})));
 const strip=document.querySelector('[aria-label="银行卡"]');
 const [debit,savings]=strip.children;
 assert.equal(strip.children.length,2);
 const currencyButton=document.querySelector('button.currency');
 click(currencyButton);
 const currencySheet=document.querySelector('[aria-label="币种余额操作"]');
 assert.match(currencySheet.textContent,/当前余额750 CNY/);
 assert(!currencySheet.textContent.includes('取消'));
 click(currencySheet.querySelector('h2'));
 assert(currencySheet.isConnected);
 click(currencySheet.parentElement);
 assert(!currencySheet.isConnected);
 click(currencyButton);
 click(button('兑换成外币'));
 const exchange=document.querySelector('[aria-label="兑换成外币"]');
 const target=exchange.querySelector('select');
 assert.equal(target.value,'');
 assert.deepEqual([...target.options].map(option=>option.value),['','KRW']);
 assert(exchange.querySelector('button[type=submit]').disabled);
 React.act(()=>{target.value='KRW';target.dispatchEvent(new window.Event('change',{bubbles:true}));});
 click(button('全部余额'));
 assert.equal(exchange.querySelector('input').value,'750');
 assert.match(exchange.querySelector('.exchangeEstimate').textContent,/150000 KRW/);
 click(button('确认兑换'));
 assert(!exchange.isConnected);
 assert.deepEqual(exchanges.map(({ownerId,from,to,amount})=>[ownerId,from,to,amount]),[['a','CNY','KRW',750]]);

 assert(document.querySelector('.billGroup h3').textContent.includes('12月9日'));
 assert(document.body.textContent.includes('日常消费'));
 assert(!document.body.textContent.includes('储备流水'));
 Object.defineProperty(strip,'clientWidth',{value:300});Object.defineProperty(strip,'scrollWidth',{value:600});Object.defineProperty(strip,'scrollLeft',{value:300,writable:true});
 [debit,savings].forEach((card,index)=>{Object.defineProperty(card,'offsetLeft',{value:300*index});Object.defineProperty(card,'offsetWidth',{value:300});});
 await React.act(async()=>{
   strip.dispatchEvent(new window.Event('scroll'));
   await new Promise(resolve=>window.requestAnimationFrame(resolve));
 });
 assert(savings.querySelector('[data-card-kind]').dataset.active==='true'&&document.body.textContent.includes('储备流水')&&!document.body.textContent.includes('日常消费'));
 const transactionRow=[...document.querySelectorAll('button')].find(row=>row.textContent.includes('储备流水'));
 transactionRow.focus();
 click(transactionRow);
 const paper=document.querySelector('[role="dialog"].paper');
 assert.match(paper.textContent,/储备流水入账合计\+100 CNY交易时间.*关联账户储备账户记录说明本月转入交易单号\s*10\d+/);
 assert(paper.querySelector('svg.barcode rect'),'Receipt prints a transaction barcode');
 click(paper.querySelector('h2'));
 assert(paper.isConnected,'Clicking the receipt keeps it open');
 click(paper.parentElement);
 assert(!paper.isConnected,'Clicking outside dismisses the receipt');
 assert.equal(document.activeElement,transactionRow,'Closing returns focus to the transaction');

 React.act(()=>app.render(React.createElement(panel.WalletPanel,{key:'user-receipt',onBack(){}})));
 click([...document.querySelectorAll('button.billRow')].find(row=>row.textContent.includes('日常消费')));
 const ownReceipt=document.querySelector('[role="dialog"].paper');
 assert.match(ownReceipt.textContent,/日常消费.*关联账户日常账户/);
 assert(!ownReceipt.querySelector('button'),'No visible receipt dismiss button');
 click(ownReceipt.parentElement);

 wallet.creditEnabled=true;
 React.act(()=>app.render(React.createElement(panel.WalletPanel,{key:'user-entry',onBack(){}})));
 const submitEntry=(label,cardId)=>{
   click(button(label));
   const form=document.querySelector('form.entrySheet');
   const account=form.querySelector('select');
   assert.equal(account.value,'card');
   React.act(()=>{account.value=cardId;account.dispatchEvent(new window.Event('change',{bubbles:true}));});
   const amount=form.querySelector('input[type=number]');
   const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
   React.act(()=>{setter.call(amount,'42');amount.dispatchEvent(new window.Event('input',{bubbles:true}));});
   React.act(()=>form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));
   assert(!form.isConnected);
 };
 submitEntry('银行卡入账','savings');
 submitEntry('银行卡支出','savings');
 submitEntry('银行卡支出','wallet_credit_card');
 assert.deepEqual(manualEntries.map(entry=>[entry.direction,entry.accountId,entry.currency,entry.amount,entry.credit]),[
   ['in','savings','CNY',42,false],
   ['out','savings','CNY',42,false],
   ['out','wallet_credit_card','CNY',42,true],
 ]);

 wallet.cards=storedCards;wallet.transactions=storedTransactions;
 // A delayed projection must never revive a removed receipt or cross owners.
 const chatDebit={id:"linked-chat-debit",cardId:wallet.defaultCardId,title:"发转账",category:"转账",kind:"payment",source:"app",amount:-20,currency:"CNY",detail:"original",createdAt:"2026-12-25T12:00:00"};
 wallet.transactions=[chatDebit];
 let finishProjection;
 receiptDeferred=new Promise(resolve=>{finishProjection=resolve});
 React.act(()=>app.render(React.createElement(panel.WalletPanel,{key:"receipt-regression",ownerId:"a",readOnly:true,onBack(){}})));
 const previousLegacyCalls=legacyDetailCalls;
 click(document.querySelector(".billRow"));
 assert(document.querySelector('[role="dialog"]'));
 assert.equal(legacyDetailCalls,previousLegacyCalls,"Chat receipt does not run legacy detail lookup");
 receiptWallet={...wallet,transactions:[]};
 React.act(()=>window.dispatchEvent(new window.Event(storage.WALLET_UPDATED_EVENT)));
 assert(!document.querySelector('[role="dialog"]'),"Removed ledger entry closes receipt");
 await React.act(async()=>{finishProjection({type:"transfer",sender:"旧角色"});await Promise.resolve()});
 assert(!document.querySelector('[role="dialog"]'),"Late projection cannot reopen removed receipt");
 receiptDeferred=null;receiptWallet=null;wallet.transactions=storedTransactions;
 React.act(()=>app.unmount());dom.window.close();console.log('PASS wallet UI: rule/reset positions, selected user/char target, confirmation, empty-rule validation/cancel; round black native checkbox coverage and switch/hidden exclusions.');
})().catch(e=>{console.error(e);process.exitCode=1;});
