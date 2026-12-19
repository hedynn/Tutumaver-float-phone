// node scripts/check-checkphone-batch.cjs — no network, real batch/queue/storage code.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const imports = { react: require("react") };
const read = (path) => fs.readFileSync(path, "utf8");
function compile(source, globals = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, useDefineForClassFields: false },
  });
  vm.runInNewContext(outputText, {
    exports, require: (id) => { assert.ok(id in imports, id); return imports[id]; },
    window: {}, console, Error, ...globals,
  });
  return exports;
}
function section(source, start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return source.slice(i, j);
}

let rejectNotes = false;
const kv = new Map(), writes = [], requests = [], native = [];
imports.dexie = { default: class {
  version() { return { stores() {} }; }
  get snapshots() { return { get: async () => null, put: async row => {
    if (rejectNotes && row.appId === "notes") throw new Error("simulated storage failure");
    writes.push(row);
  }, delete: async () => {} }; }
} };
imports["./kv-db"] = {
  registerDynamicPrefix() {}, kvGet: key => kv.get(key),
  kvSet: (key, value) => kv.set(key, value), kvRemove: key => kv.delete(key),
};
for (const name of ["browser-video-share", "phone-reconcile", "reverse-phone-state", "secret-phone-inspection", "checkphone-play", "prompt-time"]) imports["./" + name] = {};
const config = imports["./checkphone-config"] = compile(read("lib/checkphone-config.ts"));
const storage = imports["./checkphone-storage"] = compile(read("lib/checkphone-storage.ts"));
const tracker = imports["./checkphone-refresh-tracker"] = compile(read("lib/checkphone-refresh-tracker.ts"));
const source = read("lib/checkphone-engine.ts");
imports["./checkphone-engine"] = compile(
  section(source, "function uniqueAppIds(", "function normalizeManifest(") +
  section(source, "export async function generateCheckPhoneAppBatch(", "export function projectCheckPhoneChat("),
  {
    ...storage, ...config,
    resolveCheckPhoneConfigs: () => ({ apiConfig: {} }), loadCharacters: () => [],
    buildCheckPhoneAppMessages: async (id, app, preset, worlds, regex, options) => options.batchAppIds,
    parseCheckPhoneBatchAppOutput: (appId, payload) => ({ appId, payload, summary: payload }),
    formatSnapshotSummary: String,
    sendLLMRequest: (api, preset, ids) => new Promise((resolve, reject) => {
      requests.push({ ids, reject, finish: value => resolve(ids.map(id =>
        `<<<APP:${id}>>>${value}<<<END_APP>>>`).join("\n")) });
    }),
  },
);
const prepare = app => () => ({ prompt: app, apply: section => { native.push([app, section]); } });
imports["./wallet-life-generation"] = { prepareCheckPhoneWalletBatch: prepare("assets") };
imports["./twitter-checkphone-bridge"] = { prepareCheckPhoneTwitterBatch: prepare("x") };
const batch = compile(read("lib/checkphone-batch.ts"));
const handler = section(read("components/checkphone/checkphone-app.tsx"), "async function handleBatchGenerate(", "const handleBack");
// Each mount gets fresh React state and shares only production modules.
function mount(id, selectedBatchAppIds) {
  const state = {};
  const { submit } = compile(handler + "\nexport const submit = handleBatchGenerate;", {
    ...batch, activeCharacter: { id }, selectedBatchAppIds, batchLoading: false,
    setBatchLoading: value => { state.loading = value; }, setBatchStatus: value => { state.status = value; },
  });
  return { submit, state };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const get = (id, app) => storage.readPhoneSnapshotCache(id, app)?.payload;

(async () => {
  const a = mount("a", ["notes", "assets", "x"]);
  const first = a.submit();
  const duplicate = mount("a", ["x", "notes", "assets"]).submit();
  const other = mount("b", ["notes"]).submit();
  const conflict = mount("a", ["assets", "phone"]);
  await conflict.submit();
  assert.equal(conflict.state.status.success, false);
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].ids.join(), "notes,assets,x");
  requests[1].finish("B"); requests[0].finish("A");
  await Promise.all([first, duplicate, other]);
  assert.deepEqual(native, [["assets", "A"], ["x", "A"]]);
  assert.equal(get("a", "notes"), "A");
  assert.equal(get("b", "notes"), "B");
  assert.equal(writes.length, 2);
  assert.equal(storage.loadCheckPhoneUnreadAppIds("a").join(), "notes,assets,x");

  const old = mount("a", ["notes", "photos"]).submit();
  const newer = mount("a", ["notes", "messages"]).submit();
  await tick();
  assert.equal(requests.length, 4);
  requests[3].finish("new");
  await newer;
  assert.equal(tracker.isCheckPhoneRefreshing("a:notes"), false);
  assert.equal(tracker.isCheckPhoneRefreshing("a:photos"), true);
  requests[2].finish("old");
  await old;
  assert.equal(get("a", "notes"), "new");
  assert.equal(get("a", "photos"), "old");
  assert.equal(get("a", "messages"), "new");
  assert.equal(writes.length, 5);

  const late = mount("a", ["notes", "photos"]).submit();
  await tick();
  const previous = storage.readPhoneSnapshotCache("a", "notes");
  await storage.savePhoneSnapshot({ ...previous, payload: "manual" });
  await storage.clearPhoneSnapshot("a", "photos");
  requests[4].finish("too late");
  await late;
  assert.equal(get("a", "notes"), "manual");
  assert.equal(get("a", "photos"), undefined);

  tracker.beginCheckPhoneRefresh("a:notes");
  await mount("a", ["notes"]).submit();
  assert.equal(requests.length, 5);
  tracker.endCheckPhoneRefresh("a:notes");
  const failure = mount("a", ["notes"]).submit();
  await tick();
  requests[5].reject(new Error("offline"));
  await failure;
  assert.equal(tracker.isCheckPhoneRefreshing("a:notes"), false);
  assert.equal(get("a", "notes"), "manual");
  const retry = mount("a", ["notes"]).submit();
  await tick();
  requests[6].finish("retry");
  await retry;
  assert.equal(get("a", "notes"), "retry");
  assert.equal(requests.length, 7);
  rejectNotes = true;
  const partial = mount("c", ["notes", "photos"]);
  const pending = partial.submit();
  await tick();
  requests[7].finish("partial");
  await pending;
  assert.equal(partial.state.status.success, false);
  assert.match(partial.state.status.message, /1\/2/);
  assert.equal(get("c", "notes"), undefined);
  assert.equal(storage.loadCheckPhoneUnreadAppIds("c").join(), "photos");
  rejectNotes = false;
  await storage.flushPhoneSnapshots();
  assert.equal(get("c", "notes"), "partial");
  assert.equal(storage.loadCheckPhoneUnreadAppIds("c").join(), "photos,notes");
  assert.equal(requests.length, 8, "retry must not call the model again");
  rejectNotes = true;
  const stale = mount("c", ["notes"]).submit();
  await tick();
  requests[8].finish("failed");
  await stale;
  assert.equal(get("c", "notes"), "partial");
  await storage.clearPhoneSnapshot("c", "notes");
  rejectNotes = false;
  await storage.flushPhoneSnapshots();
  assert.equal(get("c", "notes"), undefined);
  console.log("PASS Check Phone: remount dedup, single completion + native writes, role isolation, reverse-order overlap, external update/clear, explicit retry");
})().catch(error => { console.error(error); process.exitCode = 1; });
