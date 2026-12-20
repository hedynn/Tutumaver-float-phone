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
imports["./checkphone-history"] = compile(read("lib/checkphone-history.ts"));
imports["./bilingual-prompt-defaults"] = {};
imports["./checkphone-settings"] = compile(read("lib/checkphone-settings.ts"));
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
  // Series IDs are local to one generation, including the message IDs.
  const draft = (appId, payload) => ({ id: "d:" + appId, characterId: "d", appId, payload });
  const bubble = (text, timeLabel = "09:10") => ({ id: "msg_1", text, timeLabel, direction: "incoming" });
  const chat = (name, messages) => ({
    conversations: [{ id: "supp_conv_1", name, messages, preview: messages.at(-1).text }],
    contacts: [{ id: "supp_contact_1", name }], groups: [], momentsFeed: [],
  });
  const firstChat = draft("chat",chat("甲",[bubble("在吗")]));
  await storage.savePhoneSnapshot(firstChat);
  await storage.savePhoneSnapshot(draft("chat",chat("乙",[bubble("晚上好")])), true);
  const latest = draft("chat",chat("甲",[bubble("在吗"),{...bubble("新回复"),id:"msg_2"}]));
  await storage.savePhoneSnapshot(latest);
  assert.equal(latest.payload.contacts.length,2);
  const [alpha,beta] = latest.payload.conversations;
  assert.notEqual(alpha.id,beta.id);
  assert.equal(alpha.messages.map(m=>m.text).join(),"在吗,新回复");
  assert.equal(firstChat.payload.conversations[0].messages.length,1);
  assert.equal(await storage.deleteGeneratedItem(firstChat,{section:"conversations",id:alpha.id}),null);
  const edited = await storage.deleteGeneratedItem(latest,{section:"conversations",id:alpha.id,child:"messages",childId:"msg_2"});
  assert.equal(edited.payload.conversations[0].preview,"在吗");
  assert.equal(edited.payload.conversations[1].name,"乙");
  const { mergePhoneHistory, deletePhoneItem, relevantPhoneHistory } = imports["./checkphone-history"];
  const oldMemo = {id:"n", title:"演出准备", body:"带上芭蕾舞鞋", pinned:true};
  const sources = [{label:"备忘录",payload:{notes:[
    ...Array.from({length:25},(_,i)=>({id:String(i),title:"买菜",body:"买苹果"})),
    {id:"real_1",title:"芭蕾舞鞋",body:"真实内容"},oldMemo,
  ]}}];
  const selected = relevantPhoneHistory("记得收拾芭蕾舞鞋",sources);
  assert.match(selected,/演出准备/);
  assert.doesNotMatch(selected,/真实内容|苹果/);
  assert.equal(relevantPhoneHistory("去海边晒太阳",sources),"");
  const more = {notes:[{id:"n",title:"续记·演出准备",body:"再带发夹"}]};
  const continued = mergePhoneHistory({notes:[oldMemo]},more);
  assert.equal(continued.notes[0].body,"带上芭蕾舞鞋\n\n再带发夹");
  assert.equal(continued.notes[0].pinned,true);
  assert.deepEqual(mergePhoneHistory(continued,more),continued);
  assert.equal(mergePhoneHistory({notes:[oldMemo,{...oldMemo,id:"n2"}]},more).notes.length,3);
  const order = {id:"1",shopName:"甲",createdAt:"12:00",amount:10,items:[{name:"面",icon:"A"}],status:"制作"};
  const delivery = mergePhoneHistory({orders:[order]},{orders:[{...order,id:"2",items:[{name:"面",icon:"B"}],status:"送达"}]});
  assert.equal(delivery.orders.length,1);
  assert.equal(delivery.orders[0].status,"送达");
  assert.equal(delivery.orders[0].items[0].icon,"A");
  assert.equal(mergePhoneHistory(delivery,{orders:[{...order,createdAt:"18:00"}]}).orders.length,2);
  const book = {id:"a",title:"长夜",author:"甲",progressLabel:"20%"};
  const updated = mergePhoneHistory({currentBooks:[book]},{currentBooks:[{...book,id:"b",progressLabel:"30%"}]});
  assert.equal(updated.currentBooks.length,1);
  assert.equal(updated.currentBooks[0].progressLabel,"30%");
  for (const id of ["real_conv_a","real_group_a","real_moment_a","sms:1","native:1","shared:phone:alpha:beta","native-live:1","native-work:1"]) {
    const data = {threads:[{id,messages:[bubble("真实记录")]}]};
    assert.equal(deletePhoneItem("messages",data,{section:"threads",id}),data);
    assert.equal(deletePhoneItem("messages",data,{section:"threads",id,child:"messages",childId:"msg_1"}),data);
  }
  const photos = title => ({albums:[{id:"alpha",title,coverPhotoId:"p"}],photos:[{id:"p",albumId:"alpha",title}],featuredPhotoId:"p"});
  const both = mergePhoneHistory(photos("旧"),photos("新"));
  assert.equal(both.albums.length,2);
  assert.notEqual(both.albums[0].id,both.albums[1].id);
  assert.equal(both.albums[0].coverPhotoId,both.photos[0].id);
  assert.equal(both.photos[0].albumId,both.albums[0].id);
  assert.equal(both.featuredPhotoId,both.photos[0].id);
  const left = deletePhoneItem("photos",both,{section:"albums",id:both.albums[0].id});
  assert.equal(left.photos.length,1);
  assert.equal(left.featuredPhotoId,"p");
  const post = comments => ({homePosts:[{id:"post1",body:"正文",authorName:"甲",comments}]});
  const chain = mergePhoneHistory(post([{id:"c",text:"旧评论"}]),post([{id:"c",text:"新评论"},{id:"reply",replyToCommentId:"c",text:"接话"}]));
  const replies = chain.homePosts[0].comments;
  assert.equal(replies.length,3);
  assert.notEqual(replies[0].id,replies[1].id);
  assert.equal(replies[2].replyToCommentId,replies[1].id);
  kv.set("checkphone-settings",JSON.stringify({accumulate:false}));
  await storage.savePhoneSnapshot(draft("chat",chat("丙",[bubble("覆盖") ])),true);
  assert.equal(get("d","chat").contacts.length,1);
  assert.equal(get("d","chat").contacts[0].name,"丙");
  console.log("PASS accumulating, overwrite, ID reuse, threaded replies, stale edit, child delete, native protection, linked albums");
  console.log("PASS Check Phone: remount dedup, single completion + native writes, role isolation, reverse-order overlap, external update/clear, explicit retry");
})().catch(error => { console.error(error); process.exitCode = 1; });
