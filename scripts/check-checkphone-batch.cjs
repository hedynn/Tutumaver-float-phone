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
    window: {}, console, Error, URL, ...globals,
  });
  return exports;
}
function section(source, start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return source.slice(i, j);
}

let rejectNotes = false, rejectEffectSnapshot = false, rejectEffectSync = false;
let afterSnapshotWrite;
const committedEffects=[];
const kv = new Map(), writes = [], requests = [], native = [], historicalWalletNative=[];
imports.dexie = { default: class {
  version() { return { stores() {} }; }
  get snapshots() { return { get: async () => null, put: async row => {
    if ((rejectNotes && row.appId === "notes") || (rejectEffectSnapshot && row.appId === "chat")) throw new Error("simulated storage failure");
    writes.push(row);
    if(afterSnapshotWrite)afterSnapshotWrite(row);
  }, delete: async () => {} }; }
} };
imports["./kv-db"] = {
  registerDynamicPrefix() {}, kvGet: key => kv.get(key),
  kvSet: (key, value) => kv.set(key, value), kvRemove: key => kv.delete(key),
};
for (const name of ["browser-video-share", "phone-reconcile", "reverse-phone-state", "secret-phone-inspection", "checkphone-play", "prompt-time"]) imports["./" + name] = {};
const config = imports["./checkphone-config"] = compile(read("lib/checkphone-config.ts"));
imports["./checkphone-record-date"]=compile(read("lib/checkphone-record-date.ts"));
imports["./checkphone-history"] = compile(read("lib/checkphone-history.ts"));
imports["./bilingual-prompt-defaults"] = {};
imports["./checkphone-settings"] = compile(read("lib/checkphone-settings.ts"));
const storage = imports["./checkphone-storage"] = compile(read("lib/checkphone-storage.ts"));
const tracker = imports["./checkphone-refresh-tracker"] = compile(read("lib/checkphone-refresh-tracker.ts"));
const historical = imports["./checkphone-historical-run"] = compile(read("lib/checkphone-historical-run.ts"));
let historicalBound, historicalContinuity;
const source = read("lib/checkphone-engine.ts");
imports["./checkphone-engine"] = compile(
  section(source, "function uniqueAppIds(", "function normalizeManifest(") +
  section(source, "export async function generateCheckPhoneAppBatch(", "export function projectCheckPhoneChat("),
  {
    ...storage, ...config, ...historical,
    resolveCheckPhoneConfigs: () => ({ apiConfig: {} }), loadCharacters: () => [],
    captureYoutubeNativeCandidates:()=>[], captureContactNoteRoster: () => [], readReturnedContactNotes: () => [],
    mergeVerifiedContactNotes: (_owner, previous)=>previous?.verifiedContactNotes ?? [],
    buildCheckPhoneAppMessages: async (id, app, preset, worlds, regex, options) => { historicalBound = options.historicalPeriod; historicalContinuity=options.historicalContinuity; return options.batchAppIds; },
    parseCheckPhoneBatchAppOutput: (appId, payload, owner) => ({ appId, payload: payload.startsWith("JSON:") ? JSON.parse(payload.slice(5))[appId] : payload, summary: payload,
      ...(appId==="chat" && payload.startsWith("EFFECT:")?{commit:async current=>{assert(current());if(rejectEffectSync)throw Error("simulated shared sync failure");committedEffects.push([owner,payload]);}}:{}) }),
    formatSnapshotSummary: String,
    sendLLMRequest: (api, preset, ids) => new Promise((resolve, reject) => {
      requests.push({ ids, reject, finish: value => resolve(ids.map(id =>
        `<<<APP:${id}>>>${value}<<<END_APP>>>`).join("\n")) });
    }),
  },
);
const prepare = app => () => ({ prompt: app, apply: section => { native.push([app, section]); } });
let historicalWalletCommitGate;
imports["./wallet-life-generation"] = {
  prepareCheckPhoneWalletBatch: prepare("assets"),
  prepareCheckPhoneWalletHistoricalBatch:(owner,period)=>({prompt:"historical-wallet-contract",apply:async section=>{
    assert(section.startsWith("JSON:"));historicalWalletNative.push({owner,period,section});
    if(historicalWalletCommitGate)await historicalWalletCommitGate(owner);
    return {count:1,skipped:0};
  }}),
};
let blockedHistoricalNames=["用户","角色"];
imports["./checkphone-communications"]={buildCheckPhoneHistoricalCommunicationPolicy:()=>{
  const names=[...blockedHistoricalNames];
  return {allowNpcName:n=>!names.includes(n),allowGroupName:n=>n!=="真实群聊",isOwnerName:n=>n==="角色"};
}};
imports["./twitter-checkphone-bridge"] = { prepareCheckPhoneTwitterBatch: prepare("x") };
imports["./checkphone-chat-contacts"] = {captureContactNoteRoster:()=>[]};
const batch = compile(read("lib/checkphone-batch.ts"));
const handler = section(read("components/checkphone/checkphone-app.tsx"), "function toggleHistoricalBatchMode(", "const handleBack");
// Each mount gets fresh React state and shares only production modules.
function mount(id, selectedBatchAppIds, historicalPeriod=null, batchLoading=false) {
  const state = {};
  const { submit,toggle } = compile(handler + "\nexport const submit = handleBatchGenerate; export const toggle = toggleHistoricalBatchMode;", {
    ...batch, ...historical, activeCharacter: { id }, selectedBatchAppIds, batchLoading, historicalPeriod, batchDatesReady:true,
    setHistoricalPeriod: value=>{state.period=value;},setBatchAppIds:value=>{state.selected=typeof value==="function"?value(selectedBatchAppIds):value;},
    setBatchLoading: value => { state.loading = value; }, setBatchStatus: value => { state.status = value; },
  });
  return { submit, toggle, state };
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

  assert.equal(tracker.beginCheckPhoneRefresh("a:notes"),true);
  assert.equal(tracker.beginCheckPhoneRefresh("a:notes"),false);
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

  const options={start:"2020-11-01",end:"2020-12-22"};
  const footerNormal=mount("history-fixture",["x","phone","notes","youtube"]);
  footerNormal.toggle();
  assert.equal(footerNormal.state.period.start,"");
  assert.equal(footerNormal.state.selected.join(),"phone,notes,youtube");
  const footerBack=mount("history-fixture",["notes"],options);
  footerBack.toggle();
  assert.equal(footerBack.state.period,null);
  assert.equal(footerBack.state.selected,undefined);
  const footerDuringRun=mount("history-fixture",["notes"],options,true);
  footerDuringRun.toggle();
  assert.equal(footerDuringRun.state.period,undefined);

  const oldPeriod={...options};
  const dt="2020-12-21", outside="2020-12-24";
  const role="history-fixture";
  const previousNativeCount = native.length, note={id:"n0",title:"已有备忘录",updatedLabel:"2021-01-01",body:"保留正文",pinned:true};
  const bookmarkExisting={id:"b0",title:"旧收藏",urlLabel:"existing-only"};
  const photo={id:"p0",albumId:"a0",title:"旧图",shotAtLabel:"2021-01-01",description:"原有图"};
  const album={id:"a0",coverPhotoId:"p0",count:1,title:"原相册"};
  const profile={name:"既有资料"};
  const existingHistory={
    notes:{notes:[note],headerTitle:"原始"},
    browser:{history:[{id:"h0",title:"原网页",createdAt:"2021-01-01",content:"旧记录"}],bookmarks:[bookmarkExisting]},
    photos:{photos:[photo],albums:[album],featuredPhotoId:"p0"},
    reddit:{profile,posts:[],comments:[]},
    douban:{profile,activities:[],myGroups:[{id:"existingHistory-group"}],publishedTopics:[{id:"existingHistory-topic"}]},
  };
  for(const [id,payload] of Object.entries(existingHistory)) await storage.savePhoneSnapshot({id:role+":"+id,characterId:role,appId:id,payload});
  const oldRequestCount=requests.length;
  await mount(role,["notes"],{start:"2020-02-30",end:dt}).submit();
  await mount(role,["notes","x"],options).submit();
  assert.equal(requests.length,oldRequestCount,"invalid dates or unsupported apps must not call a model");
  const historicalRun=mount(role,Object.keys(existingHistory),options);
  const historyTask=historicalRun.submit();
  await tick();
  assert.equal(requests.length,oldRequestCount+1);
  assert.equal(requests.at(-1).ids.join(),Object.keys(existingHistory).join());
  assert.deepEqual(historicalBound,oldPeriod);
  const draftRows={
    notes:{notes:[{id:"n0",title:"整理纸张",body:"把不同纹理的纸分开。",updatedLabel:dt,pinned:true},{id:"different",title:"未来",body:"不可保存",updatedLabel:outside}]},
    browser:{history:[{id:"h0",title:"如何装订纸页",createdAt:dt,content:"折页和穿线的顺序。",urlLabel:"https://not-a-source.example",siteTitle:"假来源"},{id:"bad",title:"不明日期",content:"不保存",createdAt:"昨天"}],bookmarks:[{id:"invented-bookmark"}]},
    photos:{photos:[{id:"p0",albumId:"model-album",title:"窗边的笔记",shotAtLabel:dt,description:"有一本摊开的手账"},{id:"bad",title:"未来",shotAtLabel:outside,description:"不保存"}],albums:[{id:"model-album",title:"纸上小事"}]},
    reddit:{profile:{name:"不要覆盖"},posts:[{id:"r",title:"旧票根怎么收纳",body:"可以按展览分别装袋。",createdAt:dt}],comments:[{id:"r",postTitle:"分类方法",body:"纸袋适合长期收纳。",createdAt:dt}]},
    douban:{profile:{name:"不要覆盖"},activities:[{id:"d",title:"整理读书摘记",body:"给条目留出纸质索引。",createdAt:dt}],myGroups:[{id:"model-group"}]},
  };
  requests.at(-1).finish("JSON:"+JSON.stringify(draftRows));
  await historyTask;
  assert.match(historicalRun.state.status.message,/追加 6 条/);assert.equal(historicalRun.state.period,null);
  assert.equal(historicalRun.state.selected.length,0);
  assert.equal(get(role,"notes").notes[0],note);
  assert.equal(get(role,"notes").notes[1].pinned,true);
  assert.equal(get(role,"browser").bookmarks[0],bookmarkExisting);
  assert.equal(get(role,"browser").history[1].urlLabel,"https://not-a-source.example");
  assert.equal(get(role,"browser").history[1].siteTitle,"假来源");
  assert.equal(historical.checkPhoneHistoricalDayFromId(get(role,"browser").history[1].id),dt);
  assert.equal(get(role,"photos").albums[0],album);
  assert.equal(get(role,"photos").photos[0],photo);
  assert.equal(get(role,"photos").featuredPhotoId,"p0");
  assert.equal(get(role,"photos").photos[1].albumId,get(role,"photos").albums[1].id);
  assert.equal(get(role,"photos").albums[1].coverPhotoId,get(role,"photos").photos[1].id);
  assert.equal(get(role,"photos").albums[1].title,"纸上小事");
  assert.equal(get(role,"notes").notes[1].title,"整理纸张");
  assert.equal(get(role,"reddit").profile,profile);
  assert.notEqual(get(role,"reddit").posts[0].id,get(role,"reddit").comments[0].id);
  assert.equal(get(role,"douban").myGroups.length,1);
  assert.equal(get(role,"douban").profile,profile);
  assert.equal(native.length,previousNativeCount);
  const retained=get(role,"notes");
  const invalidRepeat=mount(role,Object.keys(existingHistory),options);
  const repeatTask=invalidRepeat.submit();await tick();requests.at(-1).finish("JSON:"+JSON.stringify(draftRows));await repeatTask;
  assert.equal(get(role,"notes"),retained);
  const changedDate={...draftRows,notes:{notes:[{...draftRows.notes.notes[0],updatedLabel:"2020-12-20"}]}};
  const changedSimulation=mount(role,["notes"],options);
  const changedTask=changedSimulation.submit();await tick();requests.at(-1).finish("JSON:"+JSON.stringify(changedDate));await changedTask;
  assert.equal(get(role,"notes"),retained,"same title and body are not added merely under a different day");
  const regular=mount(role,["notes"]);const regularTask=regular.submit();await tick();
  assert.equal(historicalBound,undefined);
  assert.equal(requests.length,oldRequestCount+4,"three explicit simulations plus one normal request; no automatic repeat");
  requests.at(-1).finish("普通生成");await regularTask;
  assert.equal(get(role,"notes"),"普通生成","normal overwrite remains governed by existing switch");
  const many="all-historical", date="2020-12-21";
  const histPost={id:"p",title:"虚构记事",authorName:"角色",body:"整理旧物的虚拟内容。",caption:"整理旧物",createdAt:date,comments:[]};
  const inAll={...draftRows,
    bilibili:{watchHistory:[{...histPost,upName:"本地",visualDescription:"手作"}],favorites:[]},
    youtube:{watchHistory:[{...histPost,channelName:"本地"}],watchLater:[],likedVideos:[]},
    steam:{recentlyPlayed:[{...histPost,note:"独立记录",lastPlayedAt:date}],wishlist:[],library:[]},
    reading:{notes:[{...histPost,bookId:"b",updatedLabel:date}],libraryBooks:[{id:"b",title:"旧书",author:"某作者"}],currentBooks:[]},
    music:{recentTracks:[{...histPost,artist:"某音乐人"}],likedTracks:[],playlists:[]},
    douyin:{works:[histPost],savedVideos:[],likedVideos:[]},instagram:{posts:[histPost]},
    xiaohongshu:{homeNotes:[histPost],videoNotes:[],myNotes:[]},weibo:{homePosts:[histPost],myPosts:[]},
    email:{emails:[{...histPost,subject:"通用通知",timeLabel:date}]},
    shopping:{recentlyViewed:[{...histPost,merchantLabel:"文具铺"}],savedItems:[],cartItems:[],orders:[]},
    chat:{conversations:[{id:"conv",name:"纸艺社同学",tagLabel:"补充会话",messages:[bubble("以前一起做手账",date)]}],groups:[],momentsFeed:[],contacts:[]},
    messages:{threads:[{id:"sms",sender:"纸艺社同学",kind:"personal",messages:[bubble("以前参加纸艺活动",date)]}]},
    phone:{recents:[{id:"call",name:"纸艺社同学",createdAt:date,direction:"incoming",summary:"聊折页技巧"}],contacts:[],voicemails:[]},
    telegram:{threads:[{id:"tg",title:"纸艺社同学",kind:"direct",messages:[{id:"msg",authorName:"纸艺社同学",text:"一起折页",createdAt:date,direction:"incoming"}]}]},
    takeout:{orders:[{id:"food",shopName:"纸艺咖啡",category:"饮品",amount:18,items:[{name:"咖啡"}],status:"已完成",createdAt:date}]},
    assets:{fixture:"native section"},

  };
  const verifiedAll=mount(many,Object.keys(inAll),options);
  const beforeAll=requests.length,allTask=verifiedAll.submit();await tick();
  assert.equal(requests.length,beforeAll+1);
  assert.equal(requests.at(-1).ids.length,22);
  requests.at(-1).finish("JSON:"+JSON.stringify(inAll));await allTask;
  assert.equal(verifiedAll.state.status.success,true);
  assert.equal(Object.keys(inAll).filter(id=>!!get(many,id)).length,21);
  assert.equal(get(many,"assets"),undefined,"wallet history is not written as a phone snapshot");
  assert.equal(historicalWalletNative.length,1);
  assert.equal(historicalWalletNative[0].owner,many);
  // Historical wallet commits are asynchronous: the batch must not claim a
  // settlement or unread marker before the actual write confirms.
  let signalWallet,failWallet;
  const enteredWallet=new Promise(resolve=>{signalWallet=resolve});
  historicalWalletCommitGate=()=>{signalWallet();return new Promise((_,reject)=>{failWallet=reject;});};
  const failingWallet=mount("wallet-persistence-failure",["assets"],options);
  const failWalletTask=failingWallet.submit();await tick();
  requests.at(-1).finish("JSON:"+JSON.stringify({assets:{fixture:"native section"}}));
  await enteredWallet;
  assert.equal(failingWallet.state.loading,true);
  assert.equal(storage.loadCheckPhoneUnreadAppIds("wallet-persistence-failure").length,0);
  failWallet(new Error("事务保存失败"));await failWalletTask;
  assert.equal(failingWallet.state.status.success,false);
  assert.match(failingWallet.state.status.message,/事务保存失败/);
  assert.equal(storage.loadCheckPhoneUnreadAppIds("wallet-persistence-failure").length,0);
  historicalWalletCommitGate=undefined;
  assert.equal(get(many,"chat").conversations[0].messages[0].timeLabel,date);
  assert.equal(get(many,"messages").threads[0].messages[0].timeLabel,date);
  assert.equal(historical.checkPhoneHistoricalDayFromId(get(many,"phone").recents[0].id),date);
  assert.equal(get(many,"shopping").orders.length,0);
  assert.equal(get(many,"xiaohongshu").messageThreads.length,0);
  blockedHistoricalNames=["过去用户"];
  const race=mount("identity-race",["chat"],options);
  const raceTask=race.submit();await tick();
  blockedHistoricalNames=["现在用户"];
  requests.at(-1).finish("JSON:"+JSON.stringify({chat:{conversations:[
    {id:"oldalias",name:"过去用户",tagLabel:"补充会话",messages:[bubble("冒充旧身份",date)]},
    {id:"newalias",name:"现在用户",tagLabel:"补充会话",messages:[bubble("冒充新身份",date)]},
    {id:"npc",name:"纸艺好友",tagLabel:"补充会话",messages:[bubble("本地模拟",date)]},
  ],groups:[],contacts:[],momentsFeed:[]}}));await raceTask;
  assert.equal(get("identity-race","chat").conversations.length,1);
  assert.equal(get("identity-race","chat").conversations[0].name,"纸艺好友");
  // A previous App can yield to an identity edit while its snapshot saves.
  blockedHistoricalNames=[];
  const lateIdentity=mount("late-identity",["notes","phone"],options);
  const lateTask=lateIdentity.submit();await tick();
  afterSnapshotWrite=row=>{if(row.characterId==="late-identity"&&row.appId==="notes")blockedHistoricalNames=["刚改的用户别名"];};
  requests.at(-1).finish("JSON:"+JSON.stringify({
    notes:{notes:[{id:"n",title:"纸张",body:"保留",updatedLabel:date}]},
    phone:{recents:[{id:"fake",name:"刚改的用户别名",createdAt:date,direction:"incoming",summary:"禁止伪造",durationLabel:"1分",innerThought:""}],contacts:[{id:"npc",name:"普通朋友",tagLabel:"朋友",note:"纸艺社认识"}],voicemails:[]}
  }));await lateTask;afterSnapshotWrite=undefined;
  assert.equal(get("late-identity","phone").recents.length,0);
  assert.equal(get("late-identity","phone").contacts[0].name,"普通朋友");
  blockedHistoricalNames=["用户","角色"];
  // Two consecutive recall requests: the first committed period becomes
  // context of the second, while newer/future/ordinary native data stays out.
  const continuationRole="continuation-fixture";
  const firstPeriod={start:"2020-11-19",end:"2020-11-23"};
  const secondPeriod={start:"2020-11-24",end:"2020-11-30"};
  const firstRecall=mount(continuationRole,["notes"],firstPeriod);
  const beforeContinuation=requests.length, firstRecallTask=firstRecall.submit();await tick();
  assert.equal(historicalContinuity,"");
  requests.at(-1).finish("JSON:"+JSON.stringify({notes:{notes:[{id:"old",title:"找纸张",body:"先买了描图纸",updatedLabel:"2020-11-22"}]}}));await firstRecallTask;
  const captured=get(continuationRole,"notes");
  const secondRecall=mount(continuationRole,["notes"],secondPeriod);
  const secondRecallTask=secondRecall.submit();await tick();
  assert.match(historicalContinuity,/此前 2020-11-22.*找纸张.*先买了描图纸/);
  requests.at(-1).finish("JSON:"+JSON.stringify({notes:{notes:[{id:"old",title:"试装订",body:"用之前买的描图纸试折页",updatedLabel:"2020-11-26"}]}}));await secondRecallTask;
  assert.equal(requests.length,beforeContinuation+2);
  assert.equal(get(continuationRole,"notes").notes[0],captured.notes[0]);
  assert.equal(get(continuationRole,"notes").notes.length,2);
  const backfill=mount(continuationRole,["notes"],firstPeriod).submit();await tick();
  assert.match(historicalContinuity,/本次时段已有 2020-11-22.*找纸张/);
  assert.doesNotMatch(historicalContinuity,/试装订|2020-11-26/);
  requests.at(-1).finish("JSON:"+JSON.stringify({notes:{notes:[]}}));await backfill;
  const nested=historical.summarizeCheckPhoneHistoricalContinuity([{appId:"chat",payload:{conversations:[{
    id:"ordinary-generated",name:"旧同学",preview:"未来预览不可读",messages:[
      {id:"history-simulation:2020-11-23:chat:message:a",text:"先约好一起收纳",direction:"incoming"},
      {id:"history-simulation:2020-12-02:chat:message:b",text:"未来消息不可读",direction:"incoming"},
      {id:"native:real",text:"真实消息不可读",direction:"incoming"},
    ]
  },{id:"native:private",name:"真实会话不可读",messages:[{id:"history-simulation:2020-11-23:fake",text:"真实会话内容不可读"}]}]}}],secondPeriod);
  assert.match(nested,/旧同学.*先约好一起收纳/);
  assert.doesNotMatch(nested,/未来|真实/);
  const historyMerge=imports["./checkphone-history"].mergePhoneHistory;
  const archiveCart={id:"archive",title:"旧纸",merchantLabel:"纸店",quantityLabel:"2",priceLabel:"8",historicalCartArchive:true};
  const normalCart=historyMerge({cartItems:[archiveCart],savedItems:[],stats:{cartCount:0}},
    {cartItems:[{id:"current",title:"旧纸",merchantLabel:"纸店",quantityLabel:"1",priceLabel:"8"}],savedItems:[],stats:{cartCount:1}});
  assert.equal(normalCart.cartItems.length,2);
  assert.equal(normalCart.cartItems.find(item=>item.id==="archive").historicalCartArchive,true);
  assert.equal(normalCart.stats.cartCount,1);
  const continuedRecall=historyMerge(captured,{notes:[{id:"n",title:"续记·找纸张",body:"十二月才添加的新正文",updatedLabel:"2020-12-02"}]});
  assert.equal(continuedRecall.notes[0].historicalContinuityInvalidated,true);
  assert.match(continuedRecall.notes[0].body,/十二月才添加的新正文/);
  const changedOld={...captured,notes:[{...captured.notes[0],updatedLabel:"2020-12-02",body:"旧版普通生成混入十二月正文"}]};
  const periodOnly={id:"history-period:2020-11-19:2020-11-23:track",title:"歌曲",artist:"某作者",note:"此前已听"};
  const updatedMusic=historyMerge({recentTracks:[periodOnly]}, {recentTracks:[{...periodOnly,id:"ordinary",note:"后来才出现的评论"}]});
  assert.equal(updatedMusic.recentTracks[0].historicalContinuityInvalidated,true);
  assert.doesNotMatch(historical.summarizeCheckPhoneHistoricalContinuity([
    {appId:"notes",payload:continuedRecall},{appId:"notes",payload:changedOld},{appId:"music",payload:updatedMusic}
  ],secondPeriod),/十二月|后来/);
  // Exercise the actual confirmed-trash handler against an unmounted batch
  // and desktop manifest generation. No destructive action can start then.
  const clearRole="clear-guard-fixture", clearCalls=[], notices=[];
  const {clear}=compile(section(read("components/checkphone/checkphone-app.tsx"),"async function handleClearManifest()", "  const selectedAppSpec")+"\nexport const clear=handleClearManifest;",{
    ...tracker, activeCharId:clearRole, activeState:{loading:false}, batchLoading:false,
    clearDesktopPending:{current:false},setClearingDesktop:()=>{},
    clearPhoneDesktop:async owner=>{clearCalls.push(owner);},setManifestsCacheMap:()=>{},setStates:()=>{},setSelectedAppId:()=>{},setUnreadAppIds:()=>{},setConfirmClearOpen:()=>{},
    CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},window:{dispatchEvent:event=>notices.push(event.detail)},
  });
  const activeClearBatch=mount(clearRole,["notes"]).submit();await tick();
  await clear();assert.equal(clearCalls.length,0);assert.match(notices.at(-1),/等待生成完成/);
  requests.at(-1).finish("generated");await activeClearBatch;
  assert.equal(tracker.beginCheckPhoneRefresh(`${clearRole}:manifest`),true);
  assert.equal(tracker.beginCheckPhoneRefresh(`${clearRole}:manifest`),false);
  await clear();assert.equal(clearCalls.length,0);
  tracker.endCheckPhoneRefresh(`${clearRole}:manifest`);
  tracker.beginCheckPhoneRefresh("unrelated-role:notes");await clear();tracker.endCheckPhoneRefresh("unrelated-role:notes");
  assert.deepEqual(clearCalls,[clearRole]);
  console.log("PASS desktop confirmation rejects active background batch and manifest request, other role independent");
  // Real engine transport + batch/storage coordinator with staged effect fixture.
  const effectOwner="effect-fixture";
  const firstEffect=mount(effectOwner,["chat","notes"]).submit();await tick();
  const requestCount=requests.length;
  const competing=mount(effectOwner,["chat"]).submit();await competing;
  assert.equal(requests.length,requestCount,"exclusive shared app rejects overlap before API");
  requests.at(-1).finish("EFFECT:first");await firstEffect;
  assert.deepEqual(committedEffects,[[effectOwner,"EFFECT:first"]]);
  const staleEffect=mount(effectOwner,["chat"]).submit();await tick();
  await storage.savePhoneSnapshot({id:effectOwner+":chat",characterId:effectOwner,appId:"chat",payload:"manual",updatedAt:"now",generatedAt:"now"});
  requests.at(-1).finish("EFFECT:stale");await staleEffect;assert.equal(committedEffects.length,1);
  const failedEffect=mount(effectOwner,["chat"]).submit();await tick();rejectEffectSnapshot=true;
  requests.at(-1).finish("EFFECT:retry");await failedEffect;assert.equal(committedEffects.length,1);
  rejectEffectSnapshot=false;await storage.flushPhoneSnapshots();assert.deepEqual(committedEffects.at(-1),[effectOwner,"EFFECT:retry"]);
  const syncFailed=mount(effectOwner,["chat"]).submit();await tick();rejectEffectSync=true;
  requests.at(-1).finish("EFFECT:sync-retry");await syncFailed;assert.equal(committedEffects.length,2);
  assert.equal(get(effectOwner,"chat"),"EFFECT:sync-retry","local durable snapshot retained when effect fails");
  rejectEffectSync=false;await storage.flushPhoneSnapshots();assert.deepEqual(committedEffects.at(-1),[effectOwner,"EFFECT:sync-retry"]);
  const canceledEffect=mount(effectOwner,["chat"]).submit();await tick();rejectEffectSnapshot=true;
  requests.at(-1).finish("EFFECT:discard");await canceledEffect;rejectEffectSnapshot=false;
  await storage.clearPhoneSnapshot(effectOwner,"chat");await storage.flushPhoneSnapshots();assert.equal(committedEffects.length,3);
  console.log("PASS shared effect ordering: exclusive ownership, stale source, failed snapshot, retry, failed sync, clear cancellation");
  console.log("PASS consecutive recall preserves and reads previous dated local records, excludes future and native records, two requests for two explicit runs");
  console.log("PASS 22 eligible apps through actual UI submit, one mocked model response, 21 local snapshots + 1 native wallet section; identity before/after intersection");
  console.log("PASS Check Phone historical batch: UI validation and reset, 5 apps, one request, append-only with accumulation off, dates/assets/profile protection, dedup, normal generation unchanged");
})().catch(error => { console.error(error); process.exitCode = 1; });
