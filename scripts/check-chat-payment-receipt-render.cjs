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
const { WalletTransactionReceipt } = load("components/chat/wallet-transaction-receipt.tsx", {"@/lib/wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),
  "@/lib/wallet-slip": slip, "@/lib/wallet-storage": storage, "@/lib/bilingual-text": load("lib/bilingual-text.ts"),
  "@/components/checkphone/checkphone-bilingual-text": { CheckPhoneBilingualText: ({text}) => React.createElement("span", null, text) }
});
const transaction = { id: "synthetic-tx", kind: "payment", title: "示例付款", amount: -520, currency: "CNY", createdAt: "2026-12-14T10:28:14Z", category: "示例", detail: "未投影的说明" };
function render(payment, overrides = {}, accountName = "日常账户") {
  return renderToStaticMarkup(React.createElement(WalletTransactionReceipt, {
    transaction: { ...transaction, ...overrides }, accountName, defaultCurrency:"CNY", onClose(){}, chatPayment: payment
  }));
}
const displayed = html => html.replace(/<[^>]+>/g,"");
const transfer = render({type: "transfer", sender: "周行", recipient: "林宁", note: "请你喝杯热奶茶"});
const packet = render({type: "red_packet", sender: "周行", recipient: "林宁", note: "平安喜乐。"});
const sparse = render({type: "transfer"});
const group = render({type:"red_packet", sender:"An extraordinarily long sender name — 姓名", recipient:"연락처 이름", groupName:"测试群聊", note:"祝福。".repeat(70),status:"待领取"}, {amount:1234567890123,currency:"USD"}, "很长的账户名称".repeat(4));
const krw = render({type:"transfer",recipient:"收款人"}, {amount:5000,currency:"KRW"});
for (const html of [transfer,packet,sparse,group,krw]) {
  assert.match(html, /role="dialog"/);
  assert.match(html, /交易单号/);
  assert.doesNotMatch(html, /<svg|barcode|未投影的说明/);
}
assert.match(transfer,/transferSlip/); assert.match(transfer,/周行/); assert.match(transfer,/给林宁，/); assert.match(transfer,/林宁/); assert.match(transfer,/请你喝杯热奶茶/); assert.match(displayed(transfer),/−¥520.00/);
assert.match(packet,/packetSlip/); assert.match(packet,/林宁，/); assert.match(packet,/class="signature">周行</); assert.match(packet,/平安喜乐。/);
assert.doesNotMatch(sparse,/transferParties|transferNote|packetLetter|待领取|→/);
assert.match(group,/测试群聊/); assert.match(group,/待领取/); assert.match(displayed(group),/\+\$1,234,567,890,123.00/);
assert.match(krw,/给收款人，/); assert.match(displayed(krw),/\+₩5,000/);
const converted = render({type:"transfer",sender:"付款人甲",recipient:"收款人乙"}, {amount:-73.6,currency:"USD",originalAmount:520,originalCurrency:"CNY",exchangeRate:0.1415});
assert.match(displayed(converted),/−\$73\.60/);
assert.match(converted,/原币金额/); assert.match(converted,/¥520\.00/); assert.match(converted,/参考汇率/); assert.match(converted,/0\.1415/);
assert.doesNotMatch(transfer,/原币金额|参考汇率/);
const groupClaimConverted = render({type:"red_packet",sender:"赠送人甲",recipient:"领取人乙",status:"已领取"}, {amount:9450,currency:"KRW",originalAmount:50,originalCurrency:"CNY",exchangeRate:189});
assert.match(displayed(groupClaimConverted),/\+₩9,450/);
assert.match(groupClaimConverted,/¥50\.00/); assert.match(groupClaimConverted,/已领取/);
assert.doesNotMatch(displayed(groupClaimConverted),/¥520\.00/,"group receipt must not display the envelope total");
const generic = render(undefined, { title:"转账给林宁", detail:"不应由标题猜测" });
assert.doesNotMatch(generic,/personalSlip/);
assert.match(generic, /不应由标题猜测/);
const allowance = { source:"generated", kind:"transfer_in", category:"零花钱", title:"妈妈", detail:"本月生活费", amount:800 };
const pocket = render(undefined, allowance);
assert.match(pocket,/transferSlip/);
assert.match(pocket,/妈妈/);
assert.match(pocket,/本月生活费/);
assert.doesNotMatch(pocket,/已领取|待领取|红包/);
for (const other of [{source:"app"},{category:"报销"},{amount:-1},{relatedOrderId:"id"},{historicalDay:"2026-12-15"},{receipt:{type:"interest"}}]) {
  assert.doesNotMatch(render(undefined, {...allowance,...other}), /personalSlip/);
}
const sample = (type, title, amount, fields={}, extra={}) => render(undefined, {
  title, amount, receipt:{type,...fields}, detail:"独立记录说明原文", category:title, ...extra
});
for (const type of Object.keys(slip.slipFields)) {
  const incoming=["income","interest","fundReturn","dividend","bond","maturity"].includes(type);
  const html=sample(type,"独立项目",incoming?520:-520);
  assert.equal((html.match(/独立记录说明原文/g)||[]).length,1,type);
  assert.match(html,/交易单号/);
  assert.match(html,/日常账户/);
}
for(const [amount, direction] of [[-8125,"买入"],[9490,"卖出"]]){
  const html=sample("trade","证券"+direction+"交割",amount,{product:"城市交通",quantity:"400 股",fee:"¥5"});
  assert.ok(html.includes("证券交割单<span>"+direction+"</span>"));
  assert.equal((html.match(/城市交通/g)||[]).length,1);
  assert.doesNotMatch(html,/证券买入交割|证券卖出交割/);
}
const fx=sample("exchange","货币兑换",-720,{}, {kind:"currency_exchange",exchangeToCurrency:"USD",exchangeToAmount:100,exchangeRate:0.1389});
assert.match(fx,/换出<b>¥720\.00.*换入<b>\$100\.00/);
assert.match(fx,/参考汇率/);
const trip=sample("income","交通费",700,{from:"财务部",method:"银行转账"},{category:"差旅报销"});
assert.match(trip,/差旅报销单.*交通费.*财务部.*银行转账.*实收金额/);
assert.doesNotMatch(sample("income","收入",300),/报销单/);
assert.match(sample("service","冬衣洗护",-58,{project:"冬装 2 件",orderNo:"0726",pickup:"12月18日"}),/服务单号.*0726.*取件时间.*送洗衣物/);
assert.match(sample("dining","面馆",-64,{items:[{name:"鸡丝面",qty:2,unitPrice:32}]}),/鸡丝面.*¥64.00.*合计 2 件/);
assert.match(sample("repayment","信用卡还款",-50,{to:"信用卡"}),/本次还款合计.*还款对象/);
// The letter text hierarchy is the only visual change. Keep the established
// envelope fold, paper texture, amount and footer layout intact.
for (const html of [transfer, packet, group]) {
  assert.match(html, /class="personalLetter"/);
  assert.match(html, /class="personalNote"/);
  assert.match(html, /class="personalSignoff"/);
}
const letterCss = fs.readFileSync(path.join(root,"components/chat/wallet-transaction-receipt.module.css"),"utf8");
assert.match(letterCss, /\.personalNote\s*\{[^}]*text-align:left;[^}]*font-size:19px/);
assert.match(letterCss, /\.personalBody\s*\{[^}]*padding:18px 18px 29px;[^}]*linear-gradient\(178deg,transparent 54%,#59442e09 60%,#fff9 61%,transparent 67%\)/);
assert.match(letterCss, /\.personalFooter\s*\{[^}]*margin-top:-25px;[^}]*clip-path:polygon\(0 0,50% 22px,100% 0,100% 100%,0 100%\)/);
console.log("Chat payment receipt projection rendering and generic fallback: PASS");

if (process.argv.includes("--browser")) (async () => {
  const { chromium } = require("playwright");
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined,args:["--no-sandbox"]});
  try {
    const css = fs.readFileSync(path.join(root,"styles/wallet-slips.css"),"utf8") +
      fs.readFileSync(path.join(root,"components/chat/wallet-transaction-receipt.module.css"),"utf8").replace(/:global\(([^)]+)\)/g,"$1");
    const page = await browser.newPage();
    for (const width of [280,320,393]) {
      await page.setViewportSize({width,height:620});
      for (const [label, html] of Object.entries({transfer,packet,sparse,group,krw})) {
        await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box} body{margin:0} '+css+'</style>'+html);
        const box = await page.locator(".personalSlip").evaluate(el => {
          const amount=el.querySelector(".personalAmount"), footer=el.querySelector(".personalFooter"), body=el.querySelector(".personalBody");
          const rect=el.getBoundingClientRect(), bodyRect=body.getBoundingClientRect(), footerRect=footer.getBoundingClientRect();
          return {w:rect.width,h:rect.height,scrollW:el.scrollWidth,amountW:amount.clientWidth,amountScrollW:amount.scrollWidth,bodyEnd:el.querySelector(".signature")?.getBoundingClientRect().bottom||bodyRect.top,footerStart:footerRect.top};
        });
        assert.ok(box.w<=320 && box.w<=width-36, JSON.stringify({width,label,box}));
        assert.ok(box.h>0 && box.scrollW<=Math.ceil(box.w) && box.amountScrollW<=box.amountW && box.bodyEnd<=box.footerStart, JSON.stringify({width,label,box}));
        if(width===393 && ["transfer","packet"].includes(label)) assert.ok(box.h>300 && box.h<460, JSON.stringify({width,label,box}));
        if (process.env.RECEIPT_SCREENSHOT_DIR && width===393 && ["transfer","packet"].includes(label)) {
          await page.screenshot({path:path.join(process.env.RECEIPT_SCREENSHOT_DIR,label+".png")});
        }
      }
    }
    console.log("15 Chromium responsive geometry checks: PASS");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
