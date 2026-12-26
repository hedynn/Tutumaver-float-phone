// Exercise production storage against disposable IndexedDB databases and ZIPs.
require("fake-indexeddb/auto");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const Dexie = require("dexie");
const Zip = require("jszip");
const { window } = new JSDOM("", { url: "https://storage.invalid/" });
Object.assign(global, { window, document: window.document, localStorage: window.localStorage, CustomEvent: window.CustomEvent });
window.indexedDB = indexedDB;
const bundle = require("esbuild").buildSync({
  stdin: { resolveDir: process.cwd(), contents: [
    "kv-db", "settings-db", "chat-db", "moments-db", "moments-storage",
    "data-management/backup", "data-management/idb", "data-management/modules", "local-data-fs",
  ].map(file => `export * from "./lib/${file}";`).join("\n") },
  bundle: true, platform: "node", packages: "external", write: false, jsx: "automatic",
});
const mod = { exports: {} };
new Function("module", "require", bundle.outputFiles[0].text)(mod, require);
const api = mod.exports;
const fail = async () => { throw new Error("simulated storage failure"); };

async function checkMigration() {
  const db = api.chatDb;
  const seed = () => {
    for (const [name, row] of Object.entries({
      messages: { id: "m", sessionId: "s", content: "old" },
      sessions: { id: "s", contactId: "c" }, contacts: { id: "c" },
    })) localStorage.setItem(`ai_phone_chat_${name}_v1`, JSON.stringify([row]));
  };
  seed();
  const original = db.sessions.bulkPut;
  db.sessions.bulkPut = fail;
  await assert.rejects(api.initChatDb(), /simulated/);
  assert.equal(await db.messages.count(), 0);
  assert.equal(localStorage.getItem("ai_phone_idb_migrated_v1"), null);
  assert.ok(localStorage.getItem("ai_phone_chat_messages_v1"));
  db.sessions.bulkPut = original;
  for (let i = 0; i < 2; i++) {
    const data = await api.initChatDb();
    assert.deepEqual([data.messages.length, data.sessions.length, data.contacts.length], [1, 1, 1]);
  }
  // Simulate old releases that marked migration complete after only one table.
  seed();
  await db.messages.update("m", { content: "new" });
  await db.sessions.clear();
  await db.sessions.put({ id: "later", contactId: "later" });
  await db.contacts.clear();
  const repaired = await api.initChatDb();
  assert.equal(repaired.messages[0].content, "new");
  assert.deepEqual(repaired.sessions.map(s => s.id).sort(), ["later", "s"]);
  assert.equal(repaired.contacts[0].id, "c");
}

async function checkReads() {
  const db = new Dexie("AiPhoneSettingsDB");
  db.version(1).stores({ presets: "id", worldBooks: "id", regexes: "id" });
  for (const table of db.tables) await table.put({ id: "original" });
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(db.regexes));
  const read = proto.toArray;
  proto.toArray = function (...args) {
    return this.name === "regexes" ? fail() : read.apply(this, args);
  };
  await assert.rejects(api.hydrateSettingsDb(), /simulated/);
  assert.equal(api.isSettingsHydrated(), false);
  await assert.rejects(api.writePresetsCacheAsync([]));
  proto.toArray = read;
  await api.hydrateSettingsDb();
  for (const rows of [api.readPresetsCache(), api.readWorldBooksCache(), api.readRegexesCache()]) {
    assert.equal(rows[0].id, "original");
  }
  db.close();
  const moments = api.momentsDb;
  await moments.posts.put({ id: "p", createdAt: "2026-12-01" });
  await moments.comments.put({ id: "co", postId: "p" });
  const get = moments.comments.toArray;
  moments.comments.toArray = fail;
  await api.hydrateMomentsStorage();
  moments.comments.toArray = get;
  await api.hydrateMomentsStorage();
  assert.equal(api.loadMomentPosts()[0].id, "p");
  assert.equal(api.loadMomentComments("p")[0].id, "co");
}

async function checkRetry() {
  const db = new Dexie("AiPhoneKvDB");
  await db.open();
  const entries = db.table("entries");
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(entries));
  const put = proto.put;
  proto.put = fail;
  for (const key of ["remove", "replace"]) {
    api.registerKvMigration(key);
    await assert.rejects(api.kvSetAsync(key, "stale"));
  }
  proto.put = put;
  api.kvRemove("remove");
  await api.kvSetAsync("replace", "new");
  await api.flushKvWrites();
  assert.equal(await entries.get("remove"), undefined);
  assert.equal(localStorage.getItem("remove"), null);
  assert.equal((await entries.get("replace")).value, "new");
  db.close();
}

async function checkAppOwnership() {
  const owners = new Map();
  for (const module of api.PRIMARY_DATA_MODULES) {
    for (const source of module.sources) {
      const keys = source.dbName ? [source.dbName] : [...source.keys ?? [], ...source.prefixes ?? []];
      for (const key of keys) {
        const token = source.type + ":" + key;
        assert(!owners.has(token), "duplicate backup source " + token);
        owners.set(token, module.id);
      }
    }
  }
  assert.equal(new Set(api.APP_DATA.map(item => item.id)).size, api.APP_DATA.length);
  for (const item of api.APP_DATA) {
    const app = api.getAppExport(item.id);
    assert.equal(app.label, item.label);
    for (const source of app.sources) {
      assert(!source.includeAll);
      for (const key of source.dbName ? [source.dbName] : [...source.keys ?? [], ...source.prefixes ?? []]) {
        assert.equal(owners.get(source.type + ":" + key), app.id);
      }
    }
  }
  assert.throws(() => api.getAppExport("unknown"));
  assert.equal(owners.get("kv:music-search-cache:"), "library");
  assert.equal(owners.get("localStorage:ai_phone_qa_page_chars"), "settings");
  assert.equal(owners.get("kv:story-last-active-target-v1"), "creative");
  const music = api.getAppExport("music").sources.find(source => source.type === "kv");
  assert(!music.keys.includes("ai_phone_netease_cookie_v1"));
  const story = api.getAppExport("story").sources.find(source => source.type === "kv");
  assert(!story.keys.includes("checkphone-settings"));
}

async function checkBackups() {
  const records = ["ai_phone_checkphone_app_selection_c", "ai_phone_story_groups_v1",
    "ai_phone_wallet_custom_currencies_v1", "ai_phone_wallet_legacy_owner_v1"];
  for (const key of records) await api.kvSetAsync(key, "original");
  for (const id of ["creative", "apps"]) {
    const source = api.getDataModule(id).sources.find(s => s.type === "kv");
    const exported = await api.exportSource(source);
    assert.equal(exported.records.filter(r => records.includes(r.key)).length, 2);
  }
  // One disk cursor per job, preserving module boundaries and the cache overlay.
  const modules = api.getBackupModules(["creative", "apps"]);
  const sources = modules.flatMap(m => m.sources).filter(s => s.type === "kv");
  const expected = await Promise.all(sources.map(source => api.exportSource(source)));
  const open = IDBObjectStore.prototype.openCursor;
  let scans = 0;
  IDBObjectStore.prototype.openCursor = function (...args) {
    if (this.transaction.db.name === "AiPhoneKvDB") scans++;
    return open.apply(this, args);
  };
  try {
    const read = api.createKvReader(modules);
    const actual = await Promise.all(sources.map(source => api.exportSource(source, undefined, false, undefined, read)));
    assert.deepEqual(actual, expected);
    assert.equal(scans, 1);
    await api.kvSetAsync(records[0], "new");
    const next = api.createKvReader(modules);
    const fresh = (await Promise.all(sources.map(next))).flat();
    assert.equal(fresh.find(r => r.key === records[0]).value, "new");
    assert.equal(scans, 2);
    await api.kvSetAsync(records[0], "original");
  } finally {
    IDBObjectStore.prototype.openCursor = open;
  }
  await api.clearModules(["cache"]);
  for (const key of records) assert.equal(api.kvGet(key), "original");

  const key = "ai_phone_characters_v1";
  const original = JSON.stringify([{ id: "c", avatar: "original" }]);
  const makeZip = async (version, value, count = 1) => {
    const zip = new Zip();
    zip.file("manifest.json", JSON.stringify({
      format: "ai-phone-backup", version, createdAt: new Date().toISOString(), totalBytes: 200,
      totalRecords: count, modules: [{ id: "characters", label: "角色", records: count, bytes: 200 }],
    }));
    if (value !== null) zip.file(version === 1 ? "modules/characters.json" : "modules/characters/000.json",
      JSON.stringify({ moduleId: "characters", sources: [{ type: "kv", records: [{ key, value }] }] }));
    return zip.generateAsync({ type: "uint8array" });
  };
  const restore = bytes => api.importBackupBlob(bytes, ["characters"], { overwrite: true });
  await api.kvSetAsync(key, original);
  await assert.rejects(restore(await makeZip(2, null)), /备份不完整/);
  await assert.rejects(restore(await makeZip(2, "invalid", 2)), /备份不完整/);
  const broken = JSON.stringify([{ id: "c", avatar: { __aiPhoneMediaRef: true, ref: "missing", encoding: "dataurl" } }]);
  const result = await restore(await makeZip(2, broken));
  assert.ok(result.errors.length);
  assert.equal(result.overwritten, 0);
  assert.equal(api.kvGet(key), original);
  for (const version of [1, 2]) {
    const value = JSON.stringify([{ id: "c", version }]);
    assert.equal((await restore(await makeZip(version, value))).overwritten, 1);
    assert.equal(api.kvGet(key), value);
  }
}

async function checkHistoricalClearConflict() {
  const key = "ai_phone_character_wallet_v1_race_test";
  const unrelated = "historical-clear-unrelated";
  const source = { type: "kv", prefixes: ["ai_phone_character_wallet_v1_race_"] };
  const db = new Dexie("AiPhoneKvDB");
  db.version(1).stores({ entries: "key" });
  const table = db.table("entries"), proto = Object.getPrototypeOf(Object.getPrototypeOf(table));
  const put = proto.put, bulkDelete = proto.bulkDelete;
  const raw = '{"balance":100}', settled = '{"balance":80,"historicalDay":"2026-01-01"}';
  const rawBackup = { type:"indexeddb", dbName:"AiPhoneKvDB", stores:[{name:"entries",keyPath:"key",autoIncrement:false,records:[{key,value:{key,value:raw}}]}] };
  try {
    await api.kvSetAsync(key, raw);
    await api.kvSetAsync(unrelated, "protected");
    let entered, release;
    const gate = new Promise(r => release = r), started = new Promise(r => entered = r);
    proto.put = function(row,...args) {
      if (this.db.name === "AiPhoneKvDB" && row.key === key && row.value === settled) {
        entered();
        return Dexie.waitFor(gate).then(() => put.call(this,row,...args));
      }
      return put.call(this,row,...args);
    };
    const recall = api.kvCommitIfUnchanged(key, raw, settled);
    await started;
    const clear = await api.clearSource(source);
    assert.equal(clear.removed, 0);
    assert.match(clear.errors[0], /确认保存/);
    const restore = await api.importSource({type:"kv",records:[{key,value:raw}]},true);
    assert.equal(restore.overwritten,0);
    assert.match(restore.errors[0],/确认保存/);
    assert.equal((await api.importSource(rawBackup,true)).errors.length,1);
    assert.equal((await api.clearSource({type:"indexeddb",dbName:"AiPhoneKvDB"})).errors.length,1);
    release();
    await recall;
    proto.put=put;
    assert.equal((await table.get(key)).value,settled);
    assert.equal(api.kvGet(key),settled);

    // Clear reservation starts synchronously, before transaction/discovery awaits.
    // A historical CAS can neither run at that early point nor mid-delete.
    let deletionEntered, deletionRelease;
    const deletionGate = new Promise(r => deletionRelease = r), deletionStarted = new Promise(r => deletionEntered = r);
    proto.bulkDelete = function(keys,...args) {
      if(this.db.name==="AiPhoneKvDB" && keys.includes(key)) {
        deletionEntered();
        return Dexie.waitFor(deletionGate).then(()=>bulkDelete.call(this,keys,...args));
      }
      return bulkDelete.call(this,keys,...args);
    };
    const deleting=api.clearSource(source);
    await assert.rejects(api.kvCommitIfUnchanged(key,settled,raw),/清除/);
    await deletionStarted;
    await assert.rejects(api.kvCommitIfUnchanged(key,settled,raw),/清除/);
    await assert.rejects(api.kvSetAsync(key, raw),/清除/);
    deletionRelease();
    assert.deepEqual(await deleting,{removed:1,errors:[]});
    proto.bulkDelete=bulkDelete;
    assert.equal(await table.get(key),undefined);
    assert.equal(api.kvGet(key),null);
    assert.equal(api.kvGet(unrelated),"protected");
    // On failure, both cache and disk remain unchanged, and normal operations resume.
    await api.kvSetAsync(key,raw);
    proto.bulkDelete=async function(keys,...args) {
      if(this.db.name==="AiPhoneKvDB" && keys.includes(key)) {
        await bulkDelete.call(this,keys,...args);
        throw Error("injected bulk delete abort");
      }
      return bulkDelete.call(this,keys,...args);
    };
    const failed=await api.clearSource(source);
    assert.equal(failed.removed,0);
    assert.match(failed.errors[0],/abort/);
    assert.equal((await table.get(key)).value,raw);
    assert.equal(api.kvGet(key),raw);
    proto.bulkDelete=bulkDelete;
    assert.deepEqual(await api.clearSource(source),{removed:1,errors:[]});
  } finally {
    proto.put=put;
    proto.bulkDelete=bulkDelete;
    db.close();
  }
}

async function checkWalletJournalExclusion() {
  const source={type:"indexeddb",dbName:"AiPhoneChatDB"};
  const journal={id:"fixture-private-journal",edits:[{key:"ai_phone_character_wallet_v1_test",expected:null,value:"fixture-secret-wallet"}]};
  const table=api.chatDb.walletRetryJournal;
  await table.put(journal);
  try {
    const exported=await api.exportSource(source);
    assert.deepEqual(exported.stores.map(store=>store.name).sort(),["contacts","messages","sessions"]);
    assert.ok(!JSON.stringify(exported).includes("fixture-secret-wallet"));
    assert.ok((await api.inspectSource(source)).details.every(row=>!row.id.includes("walletRetryJournal")));
    const hiddenPath="/chat/indexeddb/AiPhoneChatDB/walletRetryJournal";
    await assert.rejects(api.readLocalDataFile({path:hiddenPath}), /不在该模块/);
    await assert.rejects(api.readLocalDataRecord({path:hiddenPath,key:journal.id}), /不在该模块/);
    assert.ok(!JSON.stringify(await api.listLocalDataDirectory({path:"/chat/indexeddb/AiPhoneChatDB"})).includes("walletRetryJournal"));
    const forged={...source,stores:[{name:"walletRetryJournal",keyPath:"id",autoIncrement:false,records:[{key:"forged",value:{...journal,id:"forged"}}]}]};
    assert.match((await api.importSource(forged,true)).errors[0],/内部聊天结算记录/);
    await assert.rejects(api.replaceAppSources([source],[forged],async()=>undefined),/范围不明确/);
    assert.deepEqual(await api.clearSource({...source,stores:["walletRetryJournal"]}),{removed:0,errors:[]});

    const zip=new Zip();
    zip.file("manifest.json",JSON.stringify({
      format:"ai-phone-backup",version:2,createdAt:new Date().toISOString(),totalBytes:200,totalRecords:2,
      modules:[{id:"characters",label:"角色",records:1,bytes:100},{id:"chat",label:"聊天",records:1,bytes:100}],
    }));
    const testKey="fixture-maintenance-not-written";
    zip.file("modules/characters/000.json",JSON.stringify({moduleId:"characters",sources:[{type:"kv",records:[{key:testKey,value:"other source"}]}]}));
    zip.file("modules/chat/000.json",JSON.stringify({moduleId:"chat",sources:[forged]}));
    const bytes=await zip.generateAsync({type:"uint8array"});
    await assert.rejects(api.importBackupBlob(bytes,["characters","chat"],{overwrite:true}),/内部聊天结算记录/);
    assert.equal(api.kvGet(testKey),null,"a forged journal rejects the complete ZIP before writing any source");
    assert.deepEqual(await table.toArray(),[journal]);
    await api.clearSource(source);
    assert.equal(await api.chatDb.messages.count(),0);
    assert.deepEqual(await table.toArray(),[journal],"full chat clear never touches the private journal");
  } finally {await table.delete(journal.id);}
}

(async () => {
  const legacy = ["ai_phone_black_market_state_v1", "ai_phone_black_market_user_id_v1",
    "ai_phone_black_market_scene_sessions_v1", "ai_phone_black_market_theater_events_example"];
  for (const key of legacy) localStorage.setItem(key, "legacy");
  await api.hydrateKvDb();
  for (const key of legacy) assert.equal(api.kvGet(key), "legacy");
  await checkMigration();
  await checkReads();
  await checkRetry();
  await checkAppOwnership();
  await checkBackups();
  await checkHistoricalClearConflict();
  await checkWalletJournalExclusion();
  console.log("PASS atomic chat migration, settings and Moments recovery, retry ordering, cache ownership and ZIP import");
})().catch(error => { console.error(error); process.exitCode = 1; });
