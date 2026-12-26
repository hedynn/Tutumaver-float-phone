const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function load(file, mocks = {}) {
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  new Function("require", "module", "exports", ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText)((id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === "react" || id === "react/jsx-runtime") return require(id);
    if (id.endsWith(".css")) return { barcode: "receipt-barcode", backdrop: "receipt-backdrop" };
    throw Error(file + " missing " + id);
  }, module, module.exports);
  return module.exports;
}

const slip = load("lib/wallet-slip.ts");
const fuel = { type: "fuel", issuer: "海湾能源", station: "环城北加油站", grade: "95号汽油", volume: "52.10 L", pump: "04号枪", method: "借记卡" };
assert.deepEqual(slip.parseSlip({ ...fuel, amount: 1, createdAt: "unknown", number: "unknown" }), fuel);
assert.deepEqual(slip.parseSlip({ type: "fuel", grade: "95号汽油" }), { type: "fuel", grade: "95号汽油" });
assert.equal(slip.parseSlip({ type: "market", issuer: fuel.issuer }).issuer, undefined);
assert.deepEqual(slip.resolveFuelReceiptHeading(fuel, "出行加油"), { heading: fuel.station, issuer: fuel.issuer });
assert.deepEqual(slip.resolveFuelReceiptHeading({ type: "fuel" }, "海湾能源（环城北加油站）"), { heading: fuel.station, issuer: fuel.issuer });
assert.deepEqual(slip.resolveFuelReceiptHeading({ type: "fuel" }, "加油费（环城北加油站）"), { heading: fuel.station, issuer: "" });
assert.deepEqual(slip.resolveFuelReceiptHeading({ type: "fuel" }, "加油（返程）"), { heading: "加油（返程）", issuer: "" });
assert.deepEqual(slip.resolveFuelReceiptHeading({ type: "fuel" }, "Bay Energy | 海湾能源（环城北加油站）"), { heading: "Bay Energy | 海湾能源（环城北加油站）", issuer: "" });
assert.deepEqual(slip.resolveFuelReceiptHeading({ type: "fuel", station: "东城站" }, "海湾能源（环城北加油站）"), { heading: "东城站", issuer: "" });

const characters = ["single", "batch"].map((id) => ({ id, name: id, persona: "通勤驾驶" }));
const settings = {loadWorldBooks:()=>[],
  loadBindingConfig: () => ({ globalDefaults: { userIdentityId: "u" } }),
  loadUserIdentities: () => [{ id: "u", name: "User" }],
  resolveUserIdentity: () => ({ id: "u", name: "User" }),
  loadApiConfigs: () => [{ id: "api" }], loadPresets: () => [], resolveBinding: () => ({ apiConfigId: "api" }),
};
const memory = new Map();
const kv = { kvGet: (k) => memory.get(k) || null, kvSet: (k, v) => memory.set(k, v), kvRemove: (k) => memory.delete(k), registerDynamicPrefix() {}, registerKvMigration() {} };
global.window = { dispatchEvent() {} };
global.CustomEvent = class {};
const rules = load("lib/wallet-fixed-rules.ts");
const storage = load("lib/wallet-storage.ts", {"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),
  "./wallet-slip": slip, "./wallet-bank-labels": load("lib/wallet-bank-labels.ts"),
  "./wallet-fixed-rules": rules, "./kv-db": kv, "./settings-storage": settings,
});
const { WalletTransactionReceipt } = load("components/chat/wallet-transaction-receipt.tsx", {"@/lib/wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),
  "@/lib/wallet-slip": slip, "@/lib/wallet-storage": storage,
  "@/lib/bilingual-text": load("lib/bilingual-text.ts"),
  "@/components/checkphone/checkphone-bilingual-text": {
    CheckPhoneBilingualText: ({ text }) => React.createElement("span", null, text),
  },
});
const when = new Date(Date.now() - 3000).toISOString();
const entry = { title: "通勤加油", detail: "返程前加注汽油", category: "交通出行", currency: "CNY", amount: 412.6, direction: "expense", createdAt: when, receipt: fuel };
const response = JSON.stringify({ baseAmount: 2000, entries: [entry] });
const calls = [];
const life = load("lib/wallet-life-generation.ts", {"./wallet-custom-currency":load("lib/wallet-custom-currency.ts",{"./wallet-slip":load("lib/wallet-slip.ts",{})}),"./llm-prompt-assembler":{isWorldBookEntryActivated(){throw Error("Unexpected worldbook activation in unbound fixture");}},
  "./wallet-slip": slip, "./wallet-storage": storage, "./wallet-fixed-rules": rules, "./settings-storage": settings,
  "./character-storage": { loadCharacters: () => characters },
  "./chat-storage": { loadChatSessions: () => [], loadChatMessages: () => [], getChatMessagePreview: () => "" },
  "./calendar-storage": { loadCalendarWeekPlan: () => null },
  "./calendar-utils": { getWeekStartIso: () => "" },
  "./ytb-runtime": { withdrawYtbIncome() {} },
  "./chat-engine": { sendLLMRequest: async (_api, _preset, messages) => { calls.push(messages[0].content); return response; } },
});

function testPrompt(prompt) {
  assert.match(prompt, /必填的中文记录说明/);
  assert.match(prompt, /差旅报销入账用 income/);
  assert.match(prompt, /买入用 expense，卖出用 income/);
  assert.ok(prompt.includes('"fuel":{"issuer":"加油品牌或经营单位","station":"加油站点","grade":"油品","volume":"加注量","pump":"油枪号","method":"支付方式"}'));
  assert.match(prompt, /未知则省略，不从实付金额推算升数、油价/);
}

function render(transaction) {
  return renderToStaticMarkup(React.createElement(WalletTransactionReceipt, {
    transaction, accountName: "日常账户", defaultCurrency: "CNY", onClose() {},
  }));
}

(async () => {
  for (const owner of ["single", "batch"]) {
    const state = storage.loadWalletState(owner);
    storage.saveWalletState({ ...state, primaryCurrency: "CNY", displayCurrency: "CNY" }, owner);
  }
  for (const [id, log] of [[undefined, undefined], ["single", "checkphone_assets"]]) {
    const count = calls.length;
    await life.refreshWalletLiving(id, log);
    assert.equal(calls.length, count + 1);
    testPrompt(calls[count]);
  }
  const batch = life.prepareCheckPhoneWalletBatch("batch");
  testPrompt(batch.prompt);
  const callsBeforeApply = calls.length;
  batch.apply(response);
  assert.equal(calls.length, callsBeforeApply, "hydrating the batch result must not request another model");
  for (const id of [undefined, "single", "batch"]) {
    const tx = storage.loadWalletState(id).transactions[0];
    assert.deepEqual(tx.receipt, fuel);
    assert.equal(tx.amount, -412.6);
    assert.equal(tx.createdAt, when);
    const html = render(tx);
    for (const text of [...Object.values(fuel).slice(1), "记录说明", "实付合计", "日常账户", "−¥412.60", "交易单号", "返程前加注汽油"]) {
      assert.ok(html.includes(text), text);
    }
    assert.ok(html.includes(new Date(when).toLocaleString("zh-CN", { hour12: false })));
    assert.match(html, /class="receipt-barcode bar"/);
    assert.ok(html.indexOf("支付方式") < html.indexOf("实付合计"));
    assert.match(html,/class="shopmark"/);
    assert.equal((html.match(/海湾能源/g) || []).length, 1);
    const legacy = { ...tx, title: "海湾能源（环城北加油站）", receipt: { type: "fuel", grade: "95号汽油" } };
    const legacyHtml = render(legacy);
    assert.match(legacyHtml, /海湾能源/);
    assert.match(legacyHtml, /环城北加油站/);
    assert.doesNotMatch(legacyHtml, /加注量|油枪号|支付方式/);
    assert.match(render({ ...legacy, receipt: undefined, title: "返程加油费" }), /返程加油费/);
    const retail = render({ ...tx, receipt: { type: "retail", branch: "市区百货" }, title: "百货购物" });
    assert.match(retail, /市区百货/);
    assert.doesNotMatch(retail, /fuel-machine/);
  }
  const sample = { ...entry, id: "receipt-heading-test", amount: -412.6 };
  const market = render({ ...sample, title: "青禾超市（河西店）", receipt: { type: "market", branch: "河西店" } });
  assert.match(market, /<h2[^>]*>.*青禾超市<\/span><\/h2>/);
  assert.equal((market.match(/河西店/g) || []).length, 1, "the branch appears only in the receipt details");
  const retailHeading = render({ ...sample, title: "远山百货冬季用品采购", receipt: { type: "retail" } });
  assert.match(retailHeading, /<h2[^>]*><span>远山百货<\/span><\/h2>/);
  assert.match(retailHeading, /class="receipt-subtitle">冬季用品采购/);
  assert.deepEqual(slip.getReceiptMasthead("Store | 远山百货", { type: "retail" }, true), { heading: "Store | 远山百货" });
  assert.deepEqual(slip.getReceiptMasthead("影院（周末）", { type: "service", branch: "周末" }), { heading: "影院（周末）" });
  console.log("PASS fuel preset/parser/storage/render: wallet, Check Phone single and batch; legacy, amount, timestamp, receipt number and other types");
})().catch((error) => { console.error(error); process.exitCode = 1; });
