// Synthetic ZIPs only. Exercise the same export/import, IndexedDB and cache
// paths as Settings → Data management → CheckPhone.
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const { JSDOM } = require("jsdom");
const JSZip = require("jszip");
require("fake-indexeddb/auto");
const dom = new JSDOM("", { url: "https://fixture.invalid" });
dom.window.indexedDB = globalThis.indexedDB;
dom.window.IDBKeyRange = globalThis.IDBKeyRange;
for (const key of ["window", "document", "localStorage", "CustomEvent", "StorageEvent", "Event", "FileReader"]) {
    Object.defineProperty(globalThis, key, { configurable: true, value: key === "window" ? dom.window : dom.window[key] });
}
// Node's native Blob (used by the bundled ZIP writer) and JSDOM's Blob
// have different brands. Keep real JSDOM FileReader for its own Blob;
// bridge only a native Node Blob's byte/data-URL read in the fixture.
const DomReader=dom.window.FileReader;
class FixtureReader {
    constructor(){this.reader=new DomReader();}
    readAsArrayBuffer(blob){this.read(blob,false);}
    readAsDataURL(blob){this.read(blob,true);}
    read(blob,dataUrl){
        if(typeof blob.arrayBuffer==="function"){
            blob.arrayBuffer().then(buffer=>{
                this.result=dataUrl?"data:"+blob.type+";base64,"+Buffer.from(buffer).toString("base64"):buffer;
                this.onload?.({target:this});
            },error=>{this.error=error;this.onerror?.({target:this});});
            return;
        }
        this.reader.onload=()=>{this.result=this.reader.result;this.onload?.({target:this});};
        this.reader.onerror=()=>{this.error=this.reader.error;this.onerror?.({target:this});};
        if(dataUrl)this.reader.readAsDataURL(blob);else this.reader.readAsArrayBuffer(blob);
    }
}
Object.defineProperty(globalThis,"FileReader",{configurable:true,value:FixtureReader});
const source = [
    'export {createBackupBlob,importBackupBlob} from "./lib/data-management/backup";',
    'export {isCheckPhoneCharacterRefreshing,beginCheckPhoneRefresh,endCheckPhoneRefresh,runCheckPhoneBatch} from "./lib/checkphone-refresh-tracker";',
    'export {importSource} from "./lib/data-management/idb";',
    'export {hydrateKvDb,kvGet,kvSetAsync} from "./lib/kv-db";',
    'export {savePhoneSnapshot,savePhoneManifest,hydrateCheckPhoneStorage,clearPhoneDesktop,flushPhoneSnapshots,saveCheckPhoneUnreadAppIds,loadCheckPhoneUnreadAppIds,loadPhoneManifest,readPhoneManifestCache,readPhoneSnapshotCache,assertCheckPhoneReplacementReady,reserveCheckPhoneReplacement,clearPhoneSnapshot,loadPhoneSnapshot,deleteGeneratedItem} from "./lib/checkphone-storage";',
].join("\n");
const built = buildSync({ stdin: { resolveDir: process.cwd(), contents: source }, bundle: true, platform: "node", format: "cjs", write: false });
const moduleFixture = { exports: {} };
new Function("module", "exports", "require", built.outputFiles[0].text)(moduleFixture, moduleFixture.exports, require);
const f = moduleFixture.exports;
const cid = "fixture-role";
const different = "fixture-other-role";
const iso = day => `2030-06-${day}T19:00:00.000Z`;
const snapshot = (app, payload, day = "01", owner = cid) => ({
    id: owner + ":" + app, characterId: owner, appId: app, generatedAt: iso(day), updatedAt: iso(day), summary: "已有概要", payload,
});
const article = title => ({ id: "row1", title, urlLabel: "sample.invalid/a", createdAt: iso("01"), content: title });
const note = title => ({ id: "note1", title, body: title, preview: title, updatedLabel: "样本" });
const photo = (id, albumId, title) => ({ id, albumId, title, description: title });
const post = (id, body) => ({ id, body, authorName: "样本作者" });
const book = title => ({ id: "book1", title, author: "样本", progressLabel: "进度" });
const message = (id, text, timeLabel) => ({ id, text, timeLabel, direction: "incoming" });
const sharedMessage = message("shared", "连续的同一条记录", "18:00");
const layouts = allAppIds => ({ characterId: cid, dockAppIds: [], fixedAppIds: [], optionalAppIds: allAppIds, topAppIds: [], allAppIds, generatedAt: iso("01"), updatedAt: iso("02") });
const save = async row => assert.equal(await f.savePhoneSnapshot(row), true, row.id);
const get = async (app, owner = cid) => (await f.loadPhoneSnapshot(owner, app)).payload;
const eventKey = `ai_phone_checkphone_events_${cid}`;
const event = (id, content) => ({ id, content, appId: "browser", timestamp: iso("01") });
const protectedKey = "rabbit_inspection_permissions_v1";
const runningKey = "rabbit_phone_visits_v1";
const archiveRows = [
    snapshot("browser", { history: [article("旧网页")], bookmarks: [], unknownOld: "旧字段" }),
    snapshot("notes", { notes: [note("旧备忘")] }),
    snapshot("photos", { featuredPhotoId: "photo1", albums: [
        { id: "album1", title: "同名但不同相册", coverPhotoId: "photo1", count: 1 },
        { id: "album2", title: "同一本相册", coverPhotoId: "photo1-b", count: 2 },
    ], photos: [photo("photo1", "album1", "旧相册照片"), photo("overlap", "album2", "共享照片"), photo("photo1-b", "album2", "旧封面")] }),
    snapshot("chat", { conversations: [
        { id: "thread", name: "同一条会话", preview: "旧预览", messages: [message("m", "更早对话", "17:50"), sharedMessage] },
    ], groups: [], momentsFeed: [], contacts: [] }),
    snapshot("messages", { threads: [
        { id: "thread", sender: "同名联系人", kind: "person", avatarPersonId: "archive-person", messages: [sharedMessage] },
    ] }),
    snapshot("x", { posts: [post("x1", "旧帖")], replies: [post("x1", "旧回复")], media: [post("x1", "旧媒体")], likes: [post("x1", "旧点赞")] }),
    snapshot("reading", { currentBooks: [book("旧书")], libraryBooks: [book("旧书")],
        highlights: [{ id: "highlight", bookId: "book1", quote: "旧书划线" }],
        notes: [{ id: "note", bookId: "book1", body: "旧书笔记" }] }),
    snapshot("youtube", { watchHistory: [], watchLater: [], likedVideos: [], nativeRefs: [
        { id: "video:work", section: "watchLater", at: iso("01") },
        { id: "video:work", section: "history", at: iso("01") },
    ] }),
];
const currentRows = [
    snapshot("browser", { history: [article("新网页")], bookmarks: [], unknownCurrent: { nested: ["不动"] } }, "02"),
    snapshot("notes", { notes: [note("新备忘")] }, "02"),
    snapshot("photos", { featuredPhotoId: "photo1", albums: [
        { id: "album1", title: "同名但不同相册", coverPhotoId: "photo1", count: 1 },
        { id: "album2", title: "同一本相册", count: 1 },
    ], photos: [photo("photo1", "album1", "新相册照片"), photo("overlap", "album2", "共享照片"), photo("photo1-b", "album1", "本机另一张")] }, "02"),
    snapshot("chat", { conversations: [
        { id: "thread", name: "同一条会话", preview: "当前预览", messages: [sharedMessage, message("m", "最新对话", "18:20")] },
    ], groups: [], momentsFeed: [], contacts: [] }, "02"),
    snapshot("messages", { threads: [
        { id: "thread", sender: "同名联系人", kind: "person", avatarPersonId: "current-person", messages: [sharedMessage] },
    ] }, "02"),
    snapshot("x", { posts: [post("x1", "新帖")], replies: [post("x1", "新回复")], media: [post("x1", "新媒体")], likes: [post("x1", "新点赞")] }, "02"),
    snapshot("reading", { currentBooks: [book("新书")], libraryBooks: [book("新书")],
        highlights: [{ id: "highlight", bookId: "book1", quote: "新书划线" }],
        notes: [{ id: "note", bookId: "book1", body: "新书笔记" }] }, "02"),
    snapshot("youtube", { watchHistory: [], watchLater: [], likedVideos: [], nativeRefs: [
        { id: "video:work", section: "history", at: iso("02") },
    ] }, "02"),
];

async function fixtureV1(records) {
    return fixtureZip(1, "AiPhoneCheckPhoneDB", [{ name: "snapshots", keyPath: "id", autoIncrement: false, records }]);
}

async function fixtureZip(version, dbName, stores) {
    const zip = new JSZip();
    const count = stores.reduce((n, store) => n + store.records.length, 0);
    zip.file("manifest.json", JSON.stringify({ format: "ai-phone-backup", version, createdAt: iso("01"), origin: "fixture.invalid",
        modules: [{ id: "creative", label: "备份测试", records: count, bytes: 0 }], totalBytes: 0, totalRecords: count }));
    zip.file("modules/creative.json", JSON.stringify({ moduleId: "creative", sources: [{
        type: "indexeddb", dbName, stores,
    }] }));
    return zip.generateAsync({ type: "nodebuffer" });
}

const idbRequest = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

async function checkOrdinaryArchiveKeys() {
    const story = "AiPhoneStoryDB";
    const create = indexedDB.open(story, 1);
    create.onupgradeneeded = () => {
        const db = create.result;
        db.createObjectStore("sessions", { keyPath: "id" });
        db.createObjectStore("compound", { keyPath: ["room.owner", "order"] });
        db.createObjectStore("external", { autoIncrement: true });
        db.createObjectStore("typed", { keyPath: "id" });
    };
    const db = await idbRequest(create);
    const get = (store, key) => idbRequest(db.transaction(store).objectStore(store).get(key));
    const row = (keyPath, name, records, autoIncrement = false) => ({ name, keyPath, autoIncrement, records });
    const types = [new Date("2030-06-01T00:00:00Z"), new Uint8Array([1, 2, 3])];
    const seed = [
        row("id", "sessions", [{ key: "mine", value: { id: "mine", title: "本机剧情" } }]),
        row(["room.owner", "order"], "compound", [{ key: ["mine", 1], value: { room: { owner: "mine" }, order: 1, body: "本机复合键" } }]),
        row(null, "external", [{ key: 1, value: { body: "本机外置键" } }], true),
    ];
    const importZip = async (version, stores, overwrite) => f.importBackupBlob(await fixtureZip(version, story, stores), ["creative"], { overwrite });
    assert.equal((await importZip(2, seed, false)).added, 3);
    const invalid = [
        row("wrong_declared_path", "sessions", [
            { key: "mismatched-outer-key", value: { id: "mine", title: "不应写入" } },
            { key: null, value: { id: "mine", title: "空外部键不绕过查重" } },
            { value: { id: "legacy", title: "合法旧版缺省外部键" } },
        ]),
        row(["untrusted", "order"], "compound", [
            { key: ["different", 1], value: { room: { owner: "mine" }, order: 1, body: "不应写入" } },
            { key: null, value: { room: { owner: "mine" }, order: 2, body: "合法旧版复合键" } },
        ]),
        row(null, "external", [
            { key: 1, value: { body: "不应覆盖已有外部键" } },
            { key: null, value: { body: "旧免键自增记录" } },
        ], true),
    ];
    const result = await importZip(1, invalid, false);
    assert.equal(result.added, 3);
    assert.equal(result.skipped, 2);
    assert.equal(result.overwritten, 0);
    assert.equal(result.errors.length, 2);
    assert.equal((await get("sessions", "mine")).title, "本机剧情");
    assert.equal((await get("sessions", "legacy")).title, "合法旧版缺省外部键");
    assert.equal((await get("compound", ["mine", 1])).body, "本机复合键");
    assert.equal((await get("compound", ["mine", 2])).body, "合法旧版复合键");
    assert.equal((await get("external", 1)).body, "本机外置键");
    assert.equal((await get("external", 2)).body, "旧免键自增记录");
    const overwriteInvalid = await importZip(2, [row("id", "sessions", [invalid[0].records[0]])], true);
    assert.equal(overwriteInvalid.overwritten, 0);
    assert.equal(overwriteInvalid.errors.length, 1);
    assert.equal((await get("sessions", "mine")).title, "本机剧情");
    const overwriteValid = await importZip(2, [row("id", "sessions", [{ key: "mine", value: { id: "mine", title: "明确覆盖" } }])], true);
    assert.equal(overwriteValid.overwritten, 1);
    assert.equal((await get("sessions", "mine")).title, "明确覆盖");
    // Native typed keys are checked with IndexedDB ordering/equality, not JS
    // reference or JSON equality. Old JSON ZIP serialization has no typed-key marker.
    const typed = await f.importSource({ type: "indexeddb", dbName: story, stores: [
        row("id", "typed", types.map((key, i) => ({ key: i ? new Uint8Array([1, 2, 3]) : new Date(key), value: { id: key, body: "typed-" + i } }))),
    ] });
    assert.equal(typed.added, 2);
    assert.deepEqual(typed.errors, []);
    assert.equal((await get("typed", types[0])).body, "typed-0");
    assert.equal((await get("typed", types[1])).body, "typed-1");
    db.close();
    console.log("PASS ordinary Backup ZIP v1/v2: in-line/compound/external keys, absent/null legacy keys, native Date and binary comparison, mismatch rejection in both modes and valid siblings retained.");
}

(async () => {
    await f.hydrateKvDb();
    await f.savePhoneManifest(layouts(["notes", "browser"]));
    for (const row of archiveRows) await save(row);
    await f.kvSetAsync(eventKey, JSON.stringify([event("same", "旧同 ID"), event("only-old", "旧记录")]));
    await f.kvSetAsync(protectedKey, JSON.stringify({ [cid]: { proactive: true } }));
    await f.kvSetAsync(runningKey, JSON.stringify([{ id: "archived-visit", owner: cid, endedAt: null }]));
    const exported = await f.createBackupBlob(["creative"], { appId: "checkphone", excludeMedia: true });
    assert.equal(exported.warnings.length, 0);
    const archive = Buffer.from(await exported.blob.arrayBuffer());
    for (const row of archiveRows) await f.clearPhoneSnapshot(cid, row.appId);
    for (const row of currentRows) await save(row);
    await save(snapshot("browser", { history: [article("另一个角色")], bookmarks: [] }, "02", different));
    await f.savePhoneManifest(layouts(["x", "chat"]));
    await f.kvSetAsync(eventKey, JSON.stringify([event("same", "当前同 ID"), event("current", "当前记录")]));
    await f.kvSetAsync(protectedKey, JSON.stringify({ [cid]: { proactive: false } }));
    await f.kvSetAsync(runningKey, "[]");
    const importIt = (file = archive, overwrite = false) => f.importBackupBlob(file, ["creative"], { overwrite });

    const first = await importIt();
    assert.deepEqual(first, { added: 0, merged: 9, skipped: 3, overwritten: 0, errors: [] });
    const browser = await get("browser");
    assert.deepEqual(browser.history.map(row => row.title), ["新网页", "旧网页"]);
    assert.deepEqual(browser.unknownCurrent, { nested: ["不动"] });
    assert.equal(browser.unknownOld, "旧字段");
    assert.equal((await f.loadPhoneSnapshot(cid, "browser")).updatedAt, iso("02"));
    assert.deepEqual((await get("browser", different)).history.map(row => row.title), ["另一个角色"]);
    assert.equal(JSON.parse(f.kvGet(protectedKey))[cid].proactive, false);
    assert.deepEqual(JSON.parse(f.kvGet(runningKey)), []);
    assert.deepEqual(JSON.parse(f.kvGet(eventKey)).map(row => row.content), ["当前同 ID", "当前记录", "旧记录"]);

    const gallery = await get("photos");
    assert.equal(gallery.albums.length, 3);
    assert.equal(gallery.featuredPhotoId, "photo1");
    const looseOld = gallery.photos.find(row => row.title === "旧相册照片");
    assert.notEqual(looseOld.albumId, "album1");
    assert.equal(gallery.albums.find(row => row.id === looseOld.albumId).coverPhotoId, looseOld.id);
    const joint = gallery.albums.find(row => row.id === "album2");
    assert.equal(gallery.photos.find(row => row.id === joint.coverPhotoId).title, "旧封面");
    assert.equal(joint.count, 2);
    const conversation = (await get("chat")).conversations[0];
    assert.equal(conversation.preview, "当前预览");
    assert.deepEqual(conversation.messages.map(row => row.text), ["更早对话", "连续的同一条记录", "最新对话"]);
    assert.equal((await get("messages")).threads.length, 2);
    const x = await get("x");
    for (const section of ["posts", "replies", "media", "likes"]) assert.equal(x[section].length, 2);
    const reading = await get("reading");
    const restoredBook = reading.libraryBooks.find(row => row.title === "旧书");
    assert.equal(reading.currentBooks.find(row => row.title === "旧书").id, restoredBook.id);
    assert.equal(reading.highlights.find(row => row.quote === "旧书划线").bookId, restoredBook.id);
    assert.equal(reading.notes.find(row => row.body === "旧书笔记").bookId, restoredBook.id);
    assert.deepEqual((await get("youtube")).nativeRefs.map(row => [row.id, row.section, row.at]), [
        ["video:work", "history", iso("02")], ["video:work", "watchLater", iso("01")],
    ]);

    const repeat = await importIt();
    assert.deepEqual(repeat, { added: 0, merged: 0, skipped: 12, overwritten: 0, errors: [] });
    const browserSnapshot = await f.loadPhoneSnapshot(cid, "browser");
    const row = browserSnapshot.payload.history[1];
    const edited = { ...browserSnapshot, payload: { ...browserSnapshot.payload,
        history: [browserSnapshot.payload.history[0], { ...row, title: "本机修改后的旧网页" }] } };
    // Normal page save stays in overwrite mode for this fixture; the same ZIP
    // must not undo the user's edit to the already imported alias.
    await f.kvSetAsync("checkphone-settings", JSON.stringify({ accumulate: false }));
    await save(edited);
    await importIt();
    assert.deepEqual((await get("browser")).history.map(item => item.title), ["新网页", "本机修改后的旧网页"]);
    const editedCache = await f.loadPhoneSnapshot(cid, "browser");
    assert.ok(await f.deleteGeneratedItem(editedCache, { section: "history", id: row.id }));
    assert.equal((await get("browser")).history.length, 1);
    assert.equal((await importIt()).merged, 1);
    assert.deepEqual((await get("browser")).history.map(item => item.title), ["新网页", "旧网页"]);

    const legacy = snapshot("notes", { notes: [{ title: "旧版无 ID", body: "但内容完整", preview: "但内容完整" }] });
    const broken = snapshot("browser", { history: [article("坏媒体")], bookmarks: [],
        previewImage: { __aiPhoneMediaRef: true, ref: "missing-ref", encoding: "dataurl", mimeType: "image/png" } });
    const wrongKey = snapshot("browser", { history: [article("错角色")], bookmarks: [] }, "01", different);
    const unknown = snapshot("x", { unknownFormat: [] });
    const fallback = await fixtureV1([
        { key: legacy.id, value: legacy }, { key: broken.id, value: broken },
        { key: broken.id, value: wrongKey }, { key: unknown.id, value: unknown },
    ]);
    const legacyResult = await importIt(fallback);
    assert.equal(legacyResult.merged, 1);
    assert.equal(legacyResult.errors.length, 4);
    assert.match(legacyResult.errors.join("\n"), /媒体文件缺失|角色、应用|格式未识别/);
    assert.ok((await get("notes")).notes.some(item => item.title === "旧版无 ID" && typeof item.id === "string"));
    assert.equal((await get("browser")).history.length, 2);
    assert.deepEqual((await get("browser", different)).history.map(item => item.title), ["另一个角色"]);
    assert.equal((await importIt(fallback)).merged, 0);

    // Different export formats and a changed sibling must not rename an
    // unchanged archive row or roll back a local edit to the imported alias.
    const beforeEditedExport = await f.loadPhoneSnapshot(cid, "browser");
    const exportedMerged = await f.createBackupBlob(["creative"], { appId: "checkphone", excludeMedia: true });
    await save({ ...beforeEditedExport, payload: { ...beforeEditedExport.payload, history: [beforeEditedExport.payload.history[0],
        { ...beforeEditedExport.payload.history[1], title: "先前已修正的网页" }] } });
    await importIt(Buffer.from(await exportedMerged.blob.arrayBuffer()));
    assert.deepEqual((await get("browser")).history.map(item => item.title), ["新网页", "先前已修正的网页"]);
    const sourceBrowser = archiveRows.find(row => row.appId === "browser");
    const changedArchive = { ...sourceBrowser, payload: { ...sourceBrowser.payload,
        history: [...sourceBrowser.payload.history, { ...article("旧设备新增网页"), id: "row2" }] } };
    const changedZip = await fixtureV1([{ key: changedArchive.id, value: changedArchive }]);
    assert.equal((await importIt(changedZip)).merged, 1);
    assert.deepEqual((await get("browser")).history.map(item => item.title), ["新网页", "先前已修正的网页", "旧设备新增网页"]);
    assert.equal((await importIt(changedZip)).merged, 0);
    const changedCache = await f.loadPhoneSnapshot(cid, "browser");
    assert.ok(await f.deleteGeneratedItem(changedCache, { section: "history", id: changedCache.payload.history[1].id }));
    assert.equal((await importIt(changedZip)).merged, 1);
    assert.deepEqual(new Set((await get("browser")).history.map(item => item.title)), new Set(["新网页", "旧网页", "旧设备新增网页"]));

    // The same reply wording in independent archives does not make two
    // differently linked replies the same comment, even with forward links.
    const weibo = (root, reply, day = "01") => snapshot("weibo", { homePosts: [{ id: "post", body: "同一动态", authorName: "甲", comments: [
        { id: "reply", authorName: "乙", text: reply, replyToCommentId: "root" },
        { id: "root", authorName: "甲", text: root },
        { id: "self", authorName: "甲", text: "自答：" + root, replyToCommentId: "self" },
        { id: "unknown", authorName: "丙", text: "缺少来源：" + root, replyToCommentId: "not-in-archive", replyTo: "未随备份导出" },
    ] }], myPosts: [], trendingTopics: [], messageThreads: [] }, day);
    await save(weibo("本机引用对象", "本机回复", "02"));
    for (const label of ["源一", "源二"]) {
        const old = weibo(label, "相同回复内容");
        const zip = await fixtureV1([{ key: old.id, value: old }]);
        assert.equal((await importIt(zip)).merged, 1);
        assert.equal((await importIt(zip)).merged, 0);
    }
    const comments = (await get("weibo")).homePosts[0].comments;
    const targets = comments.filter(row => row.text === "相同回复内容").map(row => comments.find(parent => parent.id === row.replyToCommentId)?.text);
    assert.deepEqual(new Set(targets), new Set(["源一", "源二"]));
    for (const row of comments.filter(row => row.text.startsWith("自答："))) assert.equal(row.replyToCommentId, row.id);
    for (const row of comments.filter(row => /^缺少来源：源/.test(row.text))) {
        assert.equal(row.replyToCommentId, undefined);
        assert.equal(row.replyTo, "未随备份导出");
    }

    // All three actual import modes use the same recursive duplicate-ID gate.
    // Reject a whole malformed snapshot and leave local cache/durable data intact.
    for(const badSection of [
        {notes:[{id:"duplicate",title:"甲"},{id:"duplicate",title:"乙"}]},
        {notes:[{id:"container",comments:[{id:"duplicate",text:"甲"},{id:"duplicate",text:"乙"}]}]},
        {notes:[{id:"container",messages:[{id:"duplicate",text:"甲"},{id:"duplicate",text:"乙"}]}]},
    ]){
        const savedBefore=await f.loadPhoneSnapshot(cid,"notes");
        const bad=snapshot("notes",badSection);
        const zip=await fixtureV1([{key:bad.id,value:bad}]);
        for(const overwrite of [false,true]){
            const result=await importIt(zip,overwrite);
            assert.equal(result.errors.length,1);assert.match(result.errors[0],/重复 ID/);
            assert.equal(result.merged+result.overwritten+result.added,0);
            assert.equal(await f.loadPhoneSnapshot(cid,"notes"),savedBefore);
        }
        const newOwner="fresh-bad-"+Object.keys(badSection).join("");
        const first=snapshot("notes",badSection,"01",newOwner);
        const firstResult=await importIt(await fixtureV1([{key:first.id,value:first}]));
        assert.equal(firstResult.added,0);assert.equal(firstResult.errors.length,1);
        assert.equal(await f.loadPhoneSnapshot(newOwner,"notes"),null);
    }
    // An explicit missing-ID legacy row is still accepted in first/overwrite
    // restores, with deterministic, collision-safe IDs and untouched content.
    const legacyOwner="legacy-first";
    const missing=snapshot("notes",{notes:[{title:"旧版缺ID",comments:[{id:"comment-source",text:"本来的评论"},{text:"旧评语",replyToCommentId:"comment-source"}]},{id:"legacy-notes-1",title:"保留已有ID"}]},"01",legacyOwner);
    const legacyZip=await fixtureV1([{key:missing.id,value:missing}]);
    let legacyId,childId;
    for(const overwrite of [false,true]){
        const result=await importIt(legacyZip,overwrite);
        assert.equal(result.errors.length,0);assert.equal(overwrite?result.overwritten:result.added,1);
        const received=(await get("notes",legacyOwner)).notes;
        assert.match(received[0].id,/^legacy-notes-1~backup-[a-f0-9]{20}$/);
        assert.match(received[0].comments[1].id,/^legacy-comments-2~backup-[a-f0-9]{20}$/);
        assert.equal(received[0].comments[0].id,"comment-source");
        assert.equal(received[0].comments[1].replyToCommentId,"comment-source");
        assert.equal(received[1].id,"legacy-notes-1");
        if(legacyId){assert.equal(received[0].id,legacyId);assert.equal(received[0].comments[1].id,childId);}
        legacyId=received[0].id;childId=received[0].comments[1].id;
        // Same unedited archive is a no-op in merge mode.
        assert.equal((await importIt(legacyZip)).skipped,1);
        const restored=await f.loadPhoneSnapshot(legacyOwner,"notes");
        const [top,other]=restored.payload.notes;
        await save({...restored,payload:{...restored.payload,notes:[
            {...top,title:"本机已改的备忘录",comments:[top.comments[0],{...top.comments[1],text:"本机已改的评语"}]},other
        ]}});
        // The archived missing-ID row and descendant are recognized after an
        // edit, rather than inserting duplicate old copies or reverting text.
        const replay=await importIt(legacyZip);
        assert.equal(replay.errors.length,0);
        const same=(await get("notes",legacyOwner)).notes;
        assert.equal(same.length,2);assert.equal(same[0].id,legacyId);
        assert.equal(same[0].title,"本机已改的备忘录");
        assert.equal(same[0].comments.length,2);
        assert.equal(same[0].comments[1].id,childId);
        assert.equal(same[0].comments[1].text,"本机已改的评语");
        assert.equal(same[0].comments[1].replyToCommentId,"comment-source");
    }
    // First merge into an existing snapshot uses the same alias even without
    // any collision; replay after a local edit must also be idempotent.
    const mergeLegacyOwner="legacy-merge";
    const existingLegacy=snapshot("notes",{notes:[{id:"unrelated",title:"本机原有"}]},"02",mergeLegacyOwner);
    await save(existingLegacy);
    const mergeLegacy=snapshot("notes",{notes:[{title:"旧版缺ID",body:"旧正文"}]},"01",mergeLegacyOwner);
    const mergeZip=await fixtureV1([{key:mergeLegacy.id,value:mergeLegacy}]);
    assert.equal((await importIt(mergeZip)).merged,1);
    const merged=await f.loadPhoneSnapshot(mergeLegacyOwner,"notes");
    const appended=merged.payload.notes.find(x=>x.title==="旧版缺ID");
    assert.match(appended.id,/^legacy-notes-1~backup-[a-f0-9]{20}$/);
    await save({...merged,payload:{...merged.payload,notes:merged.payload.notes.map(r=>r.id===appended.id?{...r,body:"本机改过"}:r)}});
    assert.equal((await importIt(mergeZip)).skipped,1);
    assert.deepEqual((await get("notes",mergeLegacyOwner)).notes.map(x=>[x.id,x.body]),[["unrelated",undefined],[appended.id,"本机改过"]]);

    // An archive may contain an explicit ID that looks exactly like a generated
    // legacy alias. Reserve that real ID for its explicit row, even when later
    // in the archive; never adopt it as the missing-ID row on replay.
    for(const firstMerge of [false,true]){
        const owner="legacy-alias-collision-"+firstMerge;
        if(firstMerge)await save(snapshot("notes",{notes:[{id:"other-real",title:"原有"}]},"02",owner));
        const collision=snapshot("notes",{notes:[missing.payload.notes[0],{id:legacyId,title:"真实明确ID"}]},"01",owner);
        const zip=await fixtureV1([{key:collision.id,value:collision}]);
        const result=await importIt(zip);
        assert.equal(result.errors.length,0);
        const stored=await f.loadPhoneSnapshot(owner,"notes");
        const explicit=stored.payload.notes.find(r=>r.title==="真实明确ID");
        const restored=stored.payload.notes.find(r=>r.title==="旧版缺ID");
        assert.equal(explicit.id,legacyId);
        assert.equal(restored.id,legacyId+"~backup-1");
        // Reordering does not make the missing row adopt the other legitimate ID.
        await save({...stored,payload:{...stored.payload,notes:[...stored.payload.notes].reverse()}});
        assert.equal((await importIt(zip)).skipped,1);
        assert.equal((await get("notes",owner)).notes.length,stored.payload.notes.length);
    }
    // Older, bare positional aliases have no provenance and remain ambiguous.
    // Do not infer that an edited old local row is the same archived record.
    const oldBareOwner="legacy-bare";
    await save(snapshot("notes",{notes:[{id:"legacy-notes-1",title:"本机已有旧格式编辑"}]},"02",oldBareOwner));
    const bareZip=await fixtureV1([{key:oldBareOwner+":notes",value:snapshot("notes",{notes:[{title:"原档案"}]},"01",oldBareOwner)}]);
    assert.equal((await importIt(bareZip)).merged,1);
    assert.equal((await get("notes",oldBareOwner)).notes[0].title,"本机已有旧格式编辑");
    assert.equal((await get("notes",oldBareOwner)).notes.length,2);

    // A cache-only failed desktop-manifest write must not be silently deleted
    // or survive into an ostensibly exact restore.
    const cacheOnlyRole = "pending-failed-desktop";
    const localManifest = {...layouts(["notes"]), characterId:cacheOnlyRole};
    const origPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value,key) {
        if(this.name==="manifests" && value.characterId===cacheOnlyRole) throw new Error("synthetic manifest save failure");
        return key===undefined?origPut.call(this,value):origPut.call(this,value,key);
    };
    try { await f.savePhoneManifest(localManifest); }
    finally { IDBObjectStore.prototype.put=origPut; }
    assert.equal(f.readPhoneManifestCache(cacheOnlyRole),localManifest);
    const eventBefore = f.kvGet(eventKey);
    const browserBefore = await f.loadPhoneSnapshot(cid,"browser");
    await assert.rejects(()=>importIt(archive,true),/正在保存或上次保存失败/);
    assert.equal(f.kvGet(eventKey),eventBefore,"preflight must run before any KV replacement");
    assert.equal(await f.loadPhoneSnapshot(cid,"browser"),browserBefore);
    assert.equal(f.readPhoneManifestCache(cacheOnlyRole),localManifest);
    const pending = f.savePhoneManifest(localManifest);
    assert.throws(()=>f.assertCheckPhoneReplacementReady(),/正在保存/);
    await pending;
    f.assertCheckPhoneReplacementReady();
    let yielded=false;
    const releaseReplacement=f.reserveCheckPhoneReplacement(()=>{yielded=true});
    await f.savePhoneManifest({...localManifest,updatedAt:iso("03")});
    releaseReplacement();
    assert(yielded,"an unlisted key's local manifest save must yield global replacement");
    const overwrite = await importIt(archive, true);
    assert.equal(overwrite.overwritten, 12);
    assert.deepEqual((await get("browser")).history.map(row => row.title), ["旧网页"]);
    assert.equal(await f.loadPhoneSnapshot(different,"browser"),null,"standalone exact overwrite evicts cache for rows absent in archive");
    assert.equal(await f.loadPhoneManifest(cacheOnlyRole),null,"full replacement evicts omitted manifest from cache and DB");
    console.log("PASS CheckPhone backup ZIP merge/replay/delete/overwrite across 9 apps, modified exports, archives v1/v2, forward/self/unknown refs, same-role isolation, corrupt media/schema and current control state.");
    // Desktop trash: only this role, all snapshots including hidden apps;
    // storage failure rolls back manifest + data, cache remains intact.
    const clearOwner="desktop-clear-fixture", otherOwner="desktop-clear-other";
    const desktop={...layouts(["notes"]),characterId:clearOwner};
    const another={...desktop,characterId:otherOwner};
    await f.savePhoneManifest(desktop);await f.savePhoneManifest(another);
    await save(snapshot("notes",{notes:[note("生成备忘")]},"01",clearOwner));
    await save(snapshot("browser",{history:[article("隐藏的浏览器")]},"01",clearOwner));
    await save(snapshot("notes",{notes:[note("其他角色")]},"01",otherOwner));
    f.saveCheckPhoneUnreadAppIds(clearOwner,["notes","browser"]);
    await f.kvSetAsync(`ai_phone_checkphone_events_${clearOwner}`,JSON.stringify([event("kept","访问记忆保留")]));
    const clearEvent=f.kvGet(`ai_phone_checkphone_events_${clearOwner}`);
    const deleteStore=IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete=function(key){if(this.name==="snapshots")throw new Error("synthetic clear failure");return deleteStore.call(this,key);};
    try { await assert.rejects(()=>f.clearPhoneDesktop(clearOwner)); }
    finally { IDBObjectStore.prototype.delete=deleteStore; }
    assert.equal(await f.loadPhoneManifest(clearOwner),desktop);
    assert.equal((await get("browser",clearOwner)).history[0].title,"隐藏的浏览器");
    const pendingSave=f.savePhoneSnapshot(snapshot("notes",{notes:[note("待保存")]},"02",clearOwner));
    await assert.rejects(()=>f.clearPhoneDesktop(clearOwner),/正在保存/);await pendingSave;
    // Simulated failed snapshot should be intentionally discarded only on clear.
    IDBObjectStore.prototype.put=function(value,key){if(this.name==="snapshots"&&value.characterId===clearOwner)throw new Error("synthetic snapshot failure");return key===undefined?origPut.call(this,value):origPut.call(this,value,key);};
    try {assert.equal(await f.savePhoneSnapshot(snapshot("notes",{notes:[note("失败重试")]},"03",clearOwner)),false);}
    finally {IDBObjectStore.prototype.put=origPut;}
    const clearing=f.clearPhoneDesktop(clearOwner);
    await assert.rejects(()=>f.clearPhoneDesktop(clearOwner),/正在保存/);
    assert.equal(await f.savePhoneSnapshot(snapshot("notes",{notes:[note("并发新写入")]},"04",clearOwner)),false);
    assert.equal((await f.runCheckPhoneBatch(clearOwner,["notes"],async()=>{throw Error("must not execute");})).success,false);
    await clearing;await f.flushPhoneSnapshots();
    assert.equal(await f.loadPhoneManifest(clearOwner),null);
    assert.equal(await f.loadPhoneSnapshot(clearOwner,"notes"),null);
    assert.equal(await f.loadPhoneSnapshot(clearOwner,"browser"),null);
    assert.equal(await f.loadPhoneManifest(otherOwner),another);
    assert.equal((await get("notes",otherOwner)).notes[0].title,"其他角色");
    assert.deepEqual(f.loadCheckPhoneUnreadAppIds(clearOwner),[]);
    assert.equal(f.kvGet(`ai_phone_checkphone_events_${clearOwner}`),clearEvent);
    // A manifestless role can still have old snapshots from previous buggy clears.
    await save(snapshot("notes",{notes:[note("无桌面残留")]},"01",clearOwner));
    await f.clearPhoneDesktop(clearOwner);assert.equal(await f.loadPhoneSnapshot(clearOwner,"notes"),null);
    f.beginCheckPhoneRefresh(`${clearOwner}:manifest`);assert(f.isCheckPhoneCharacterRefreshing(clearOwner));
    assert(!f.isCheckPhoneCharacterRefreshing(otherOwner));f.endCheckPhoneRefresh(`${clearOwner}:manifest`);
    console.log("PASS desktop clear: atomic rollback, role isolation, hidden apps, pending/failure guards, memory preservation, no resurrection.");
    // Both manifest and snapshot ordinary imports enter the same reservation
    // domain as desktop clear, local mutation and manifest generation.
    const lockOwner="manifest-lock-fixture";
    const archivedManifest={...layouts(["notes"]),characterId:lockOwner};
    const localWinner={...archivedManifest,updatedAt:iso("03")};
    const manifestPayload={type:"indexeddb",dbName:"AiPhoneCheckPhoneDB",stores:[{
        name:"manifests",keyPath:"characterId",autoIncrement:false,records:[{key:lockOwner,value:archivedManifest}],
    }]};
    f.beginCheckPhoneRefresh(lockOwner+":manifest");
    try {
       const blocked=await f.importSource(manifestPayload,true);
       assert.equal(blocked.added,0);assert.match(blocked.errors.join("\n"),/正在生成/);
    } finally {f.endCheckPhoneRefresh(lockOwner+":manifest");}
    let winner, clearBlocked;
    IDBObjectStore.prototype.put=function(value,key){
      if(this.name==="manifests"&&value.characterId===lockOwner&&value.updatedAt===archivedManifest.updatedAt){
        clearBlocked=assert.rejects(()=>f.clearPhoneDesktop(lockOwner),/正在保存或导入/);
        winner=f.savePhoneManifest(localWinner); // local write aborts ordinary import
      }
      return key===undefined?origPut.call(this,value):origPut.call(this,value,key);
    };
    try {
       const collided=await f.importSource(manifestPayload,true);
       assert.equal(collided.added,0);assert.match(collided.errors.join("\n"),/本机查手机内容正在修改/);
       await clearBlocked;
       await winner;
       assert.equal(await f.loadPhoneManifest(lockOwner),localWinner);
    } finally {IDBObjectStore.prototype.put=origPut;}
    await f.clearPhoneDesktop(lockOwner);

    // Delay actual fake-IDB read callbacks after the underlying readonly
    // transactions finish, then clear a different role before releasing them.
    const rawDb=await idbRequest(indexedDB.open("AiPhoneCheckPhoneDB"));
    const rawA="desktop-read-a",rawB="desktop-read-b";
    const manifestA={...layouts(["notes"]),characterId:rawA},manifestB={...layouts(["notes"]),characterId:rawB};
    const snapA=snapshot("notes",{notes:[note("raw A")]},"01",rawA),snapB=snapshot("notes",{notes:[note("raw B")]},"01",rawB);
    const rawTx=rawDb.transaction(["manifests","snapshots"],"readwrite");
    await Promise.all([idbRequest(rawTx.objectStore("manifests").put(manifestA)),idbRequest(rawTx.objectStore("manifests").put(manifestB)),idbRequest(rawTx.objectStore("snapshots").put(snapA)),idbRequest(rawTx.objectStore("snapshots").put(snapB))]);
    const originalGet=IDBObjectStore.prototype.get;
    const releases=[];
    let allHeld;const held=new Promise(resolve=>{allHeld=resolve});
    IDBObjectStore.prototype.get=function(key){
      const request=originalGet.call(this,key);
      if([rawA,rawB,snapA.id,snapB.id].includes(key)){
        let success;
        Object.defineProperty(request,"onsuccess",{
          configurable:true,
          get(){return success&&function(event){
            releases.push(()=>success.call(request,event));
            if(releases.length===4)allHeld();
          };},
          set(fn){success=fn;},
        });
      }
      return request;
    };
    try {
      const reads=Promise.all([f.loadPhoneManifest(rawA),f.loadPhoneManifest(rawB),f.loadPhoneSnapshot(rawA,"notes"),f.loadPhoneSnapshot(rawB,"notes")]);
      await Promise.race([held,new Promise((_,reject)=>setTimeout(()=>reject(Error("fixture delayed-read hooks not reached")),2000))]);
      await f.clearPhoneDesktop(rawA);
      for(const release of releases)release();
      const [ma,mb,sa,sb]=await reads;
      assert.equal(ma,null);assert.equal(sa,null);
      assert.equal(mb.characterId,rawB);assert.equal(sb.characterId,rawB);
    } finally {IDBObjectStore.prototype.get=originalGet;rawDb.close();}
    // Repeat across the full hydration path: the cleared owner's old rows
    // must not repopulate, but all unrelated rows in that same read survive.
    const hydrateDb=await idbRequest(indexedDB.open("AiPhoneCheckPhoneDB"));
    const hydrateA="desktop-hydrate-a",hydrateB="desktop-hydrate-b";
    const hydrateTx=hydrateDb.transaction(["manifests","snapshots"],"readwrite");
    await Promise.all([
      idbRequest(hydrateTx.objectStore("manifests").put({...layouts(["notes"]),characterId:hydrateA})),
      idbRequest(hydrateTx.objectStore("manifests").put({...layouts(["notes"]),characterId:hydrateB})),
      idbRequest(hydrateTx.objectStore("snapshots").put(snapshot("notes",{notes:[note("hydrate A")]},"01",hydrateA))),
      idbRequest(hydrateTx.objectStore("snapshots").put(snapshot("notes",{notes:[note("hydrate B")]},"01",hydrateB))),
    ]);
    const originalGetAll=IDBObjectStore.prototype.getAll;
    const hydrationReleases=[];
    let hydrationHeld;const bothHydrationHeld=new Promise(resolve=>{hydrationHeld=resolve});
    IDBObjectStore.prototype.getAll=function(...args){
      const req=originalGetAll.apply(this,args);
      if(this.transaction.db.name==="AiPhoneCheckPhoneDB" && ["manifests","snapshots"].includes(this.name)){
        let success;
        Object.defineProperty(req,"onsuccess",{
          configurable:true,
          get(){return success&&function(event){
            hydrationReleases.push(()=>success.call(req,event));
            if(hydrationReleases.length===2)hydrationHeld();
          };},
          set(fn){success=fn;},
        });
      }
      return req;
    };
    try{
      const hydrate=f.hydrateCheckPhoneStorage();
      await Promise.race([bothHydrationHeld,new Promise((_,reject)=>setTimeout(()=>reject(Error("fixture delayed hydration hooks not reached")),2000))]);
      await f.clearPhoneDesktop(hydrateA);
      for(const release of hydrationReleases)release();
      await hydrate;
      assert.equal(f.readPhoneManifestCache(hydrateA),null);
      assert.equal(f.readPhoneSnapshotCache(hydrateA,"notes"),null);
      assert.equal(f.readPhoneManifestCache(hydrateB).characterId,hydrateB);
      assert.equal(f.readPhoneSnapshotCache(hydrateB,"notes").characterId,hydrateB);
    }finally{IDBObjectStore.prototype.getAll=originalGetAll;hydrateDb.close();}
    console.log("PASS ordinary manifest reservation/yield, owner-scoped stale reads and hydration");
    await checkOrdinaryArchiveKeys();
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => dom.window.close());
