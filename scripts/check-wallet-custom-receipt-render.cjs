const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const root = path.join(__dirname, "..");
function load(file, mocks = {}) {
  const module = { exports: {} };
  new Function("require", "module", "exports", ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText)((id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === "react" || id === "react/jsx-runtime") return require(id);
    if (id.endsWith(".module.css")) return new Proxy({}, { get: (_target, key) => key === "__esModule" ? false : key });
    if (id.endsWith(".css")) return {};
    throw Error(file + " missing " + id);
  }, module, module.exports);
  return module.exports;
}
const slip = load("lib/wallet-slip.ts");
const storage = load("lib/wallet-storage.ts", {"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),
  "./wallet-slip": slip, "./wallet-bank-labels": load("lib/wallet-bank-labels.ts"),
  "./wallet-fixed-rules": load("lib/wallet-fixed-rules.ts"), "./settings-storage": {},
  "./kv-db": { kvGet: () => null, kvSet(){}, kvRemove(){}, registerDynamicPrefix(){}, registerKvMigration(){} },
});
const { WalletCustomEntryReceipt } = load("components/chat/wallet-transaction-receipt.tsx", {"@/lib/wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),
  "@/lib/wallet-slip": slip, "@/lib/wallet-storage": storage, "@/lib/bilingual-text": load("lib/bilingual-text.ts"),
  "@/components/checkphone/checkphone-bilingual-text": { CheckPhoneBilingualText: ({text}) => React.createElement("span", null, text) }
});
const currency = {id:"custom_test",name:"星币",unit:"★",side:"before",digits:2,rate:null,balanceMinor:0,entries:[]};
const base = {id:"entry-a",amountMinor:-123456,createdAt:"2026-12-14T10:28:14Z",note:"原始流水说明",title:"发红包",category:"红包"};
function render(entry, account=currency){return renderToStaticMarkup(React.createElement(WalletCustomEntryReceipt,{entry,account,onClose(){}}))}
const displayed = html=>html.replace(/<[^>]+>/g,"");
const snapshot = {name:"星币",unit:"★",side:"before",digits:2,accountId:"custom_test",amountMinor:123456,payer:"role:r",recipient:"user:u"};
const packet = render({...base,chat:{messageId:"m",action:"send",mediaType:"red_packet",payerName:"角色甲",recipientName:"测试人乙",money:snapshot,note:"祝你快乐"}},{...currency,unit:"X"});
assert.match(packet,/packetSlip/); assert.match(packet,/给测试人乙，/);assert.match(packet,/角色甲/);assert.match(packet,/祝你快乐/);assert.match(displayed(packet),/−★1,234.56/);assert.doesNotMatch(packet,/¥|CNY|X1,234/);assert.match(packet,/已支出/);
const claim = render({...base,amountMinor:123456,chat:{messageId:"m",action:"claim",mediaType:"transfer",money:snapshot}});
assert.match(claim,/transferSlip/);assert.match(claim,/已收款/);assert.match(displayed(claim),/\+★1,234.56/);assert.doesNotMatch(claim,/给.+，|角色甲|测试人乙/);
const refund=render({...base,amountMinor:123456,chat:{messageId:"m",action:"refund",mediaType:"transfer",money:snapshot}});assert.match(refund,/已退回/);
const groupMoney={...snapshot,recipient:undefined,groupId:"group-test",groupRecipients:["user:u","role:other"],groupCount:2};const groupBase={...base,chat:{messageId:"group-m",action:"send",mediaType:"red_packet",money:groupMoney,payerName:"角色甲",recipientName:"测试群"}};
const partial=render({...groupBase,chat:{...groupBase.chat,groupAwards:[{party:"user:u",entryId:"award-a",amountMinor:456,name:"实际领取人"}]}});assert.match(partial,/部分领取/);assert.match(displayed(partial),/−★1,234.56/);
const returned=render({...groupBase,chat:{...groupBase.chat,groupAwards:[{party:"user:u",entryId:"award-a",amountMinor:456,name:"实际领取人"}],groupReturned:{entryId:"returned-b",amountMinor:123000}}});assert.match(returned,/余额已退回/);
const complete=render({...groupBase,chat:{...groupBase.chat,groupAwards:[{party:"user:u",entryId:"award-a",amountMinor:456,name:"实际领取人"},{party:"role:other",entryId:"award-b",amountMinor:123000,name:"另一位领取人"}]}});assert.match(complete,/已领取/);
const actualAward=render({...base,amountMinor:456,chat:{messageId:"group-m",action:"claim",mediaType:"red_packet",money:groupMoney,recipientName:"实际领取人"}});assert.match(displayed(actualAward),/\+★4.56/);assert.doesNotMatch(displayed(actualAward),/1,234.56/);
const generated=render({...base,source:"generated",historicalDay:"2026-12-07",title:"工资收入",category:"工资",amountMinor:15000});assert.match(generated,/工资收入/);assert.match(generated,/2026-12-07/);assert.match(generated,/原始流水说明/);assert.doesNotMatch(generated,/personalSlip|¥|CNY|10:28/);assert.match(displayed(generated),/\+★150.00/);
const withMetadata=render({...base,source:"generated",receipt:{type:"fuel",issuer:"测试加油站",grade:"95号"},detail:"已验证的详情"});assert.match(withMetadata,/测试加油站/);assert.match(withMetadata,/已验证的详情/);assert.doesNotMatch(withMetadata,/¥|CNY/);
console.log("PASS: custom receipt verified chat evidence, frozen denomination and precision, claims/refunds, generic truthful historical receipt; no fiat fabrication");
