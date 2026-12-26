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
const storage = load("lib/wallet-storage.ts", {
  "./wallet-slip": slip, "./wallet-bank-labels": load("lib/wallet-bank-labels.ts"),
  "./wallet-fixed-rules": load("lib/wallet-fixed-rules.ts"), "./settings-storage": {},
  "./kv-db": { kvGet: () => null, kvSet(){}, kvRemove(){}, registerDynamicPrefix(){}, registerKvMigration(){} },
});
const { WalletTransactionReceipt } = load("components/chat/wallet-transaction-receipt.tsx", {
  "@/lib/wallet-slip": slip, "@/lib/wallet-storage": storage, "@/lib/bilingual-text": load("lib/bilingual-text.ts"),
  "@/components/checkphone/checkphone-bilingual-text": { CheckPhoneBilingualText: ({text}) => React.createElement("span", null, text) }
});
const transaction = { id: "synthetic-tx", kind: "payment", title: "示例付款", amount: -520, currency: "CNY", createdAt: "2026-12-14T10:28:14Z", category: "示例", detail: "未投影的说明" };
function render(payment, overrides = {}, accountName = "日常账户") {
  return renderToStaticMarkup(React.createElement(WalletTransactionReceipt, {
    transaction: { ...transaction, ...overrides }, accountName, defaultCurrency:"CNY", onClose(){}, chatPayment: payment
  }));
}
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
assert.match(transfer,/transferSlip/); assert.match(transfer,/周行/); assert.match(transfer,/→/); assert.match(transfer,/林宁/); assert.match(transfer,/请你喝杯热奶茶/); assert.match(transfer,/−¥520.00/);
assert.match(packet,/packetSlip/); assert.match(packet,/林宁，/); assert.match(packet,/周行 赠/); assert.match(packet,/平安喜乐。/);
assert.doesNotMatch(sparse,/transferParties|transferNote|packetLetter|待领取|→/);
assert.match(group,/测试群聊/); assert.match(group,/待领取/); assert.match(group,/\+\$1,234,567,890,123.00/);
assert.match(krw,/给 收款人/); assert.match(krw,/\+₩5,000/);
const converted = render({type:"transfer",sender:"付款人甲",recipient:"收款人乙"}, {amount:-73.6,currency:"USD",originalAmount:520,originalCurrency:"CNY",exchangeRate:0.1415});
assert.match(converted,/−\$73\.60/);
assert.match(converted,/原币金额/); assert.match(converted,/¥520\.00/); assert.match(converted,/参考汇率/); assert.match(converted,/0\.1415/);
assert.doesNotMatch(transfer,/原币金额|参考汇率/);
const groupClaimConverted = render({type:"red_packet",sender:"赠送人甲",recipient:"领取人乙",status:"已领取"}, {amount:9450,currency:"KRW",originalAmount:50,originalCurrency:"CNY",exchangeRate:189});
assert.match(groupClaimConverted,/\+₩9,450/);
assert.match(groupClaimConverted,/¥50\.00/); assert.match(groupClaimConverted,/已领取/);
assert.doesNotMatch(groupClaimConverted,/¥520\.00/,"group receipt must not display the envelope total");
const generic = render(undefined, { title:"转账给林宁", detail:"不应由标题猜测" });
assert.doesNotMatch(generic,/personalSlip/);
assert.match(generic, /不应由标题猜测/);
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
          return {w:rect.width,h:rect.height,scrollW:el.scrollWidth,amountW:amount.clientWidth,amountScrollW:amount.scrollWidth,bodyEnd:bodyRect.bottom,footerStart:footerRect.top};
        });
        assert.ok(box.w<=284 && box.w<=width-36, JSON.stringify({width,label,box}));
        assert.ok(box.h>=310 && box.scrollW<=Math.ceil(box.w) && box.amountScrollW<=box.amountW && box.bodyEnd<=box.footerStart, JSON.stringify({width,label,box}));
        if(width===393 && label!=="group") assert.ok(box.h>=310 && box.h<=316, JSON.stringify({width,label,box}));
        if (process.env.RECEIPT_SCREENSHOT_DIR && width===393 && ["transfer","packet"].includes(label)) {
          await page.screenshot({path:path.join(process.env.RECEIPT_SCREENSHOT_DIR,label+".png")});
        }
      }
    }
    console.log("15 Chromium responsive geometry checks: PASS");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
