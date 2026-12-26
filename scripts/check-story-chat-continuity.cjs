const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const esbuild = require("esbuild");
require("fake-indexeddb/auto");
const dom = new JSDOM("<main></main>", { url: "https://fixture.invalid/" });
for (const k of ["window", "document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) global[k] = k === "window" ? dom.window : dom.window[k];
window.indexedDB = indexedDB;

const {outputFiles} = esbuild.buildSync({
  stdin: {resolveDir: process.cwd(), contents: `
    export { hydrateKvDb, kvSet } from "./lib/kv-db";
    export { defaultIdentityId, ensureSettingsStorageHydrated, saveBindingConfig, loadBindingConfig, saveApiConfigs, loadPresets, savePresets, saveUserIdentities } from "./lib/settings-storage";
    export { loadCharacters, saveCharacters } from "./lib/character-storage";
    export { saveChatSessions, pushChatMessage } from "./lib/chat-storage";
    export { saveChatOfflineTurns } from "./lib/chat-offline-storage";
    export { loadMemoryConfig, saveMemoryConfig } from "./lib/memory-storage";
    export { formatStoryPhoneContext, loadStoryPhoneMessages } from "./lib/story-phone-context";
    export { loadNativeTimeline } from "./lib/short-term-assembler";
    export { memoryTimelineText } from "./lib/prose-paragraph-display";
    export { hydrateStoryStorage, pushStoryMessage, soloStoryId, createOrGetStorySession, loadActiveStorySessionForOwner, saveStoryLaunchTarget } from "./lib/story-storage";
    export { splitStoryRenderContent } from "./lib/story-render-segments";
    export { storyExportText } from "./lib/story-fold-tags";
    export { generateStoryCompletion, previewStoryPromptPayload } from "./lib/story-engine";
  `},
  jsx: "automatic", bundle: true, platform: "node", write: false,
});
const m = {exports: {}};
new Function("module", "require", outputFiles[0].text)(m, require);
const app = m.exports;

const calls = [];
global.fetch = async (url, init) => {
  assert.match(String(url), /^https:\/\/provider\.invalid\/v1\//, "only the mock provider is allowed");
  const body = JSON.parse(init.body);
  calls.push(body);
  if (body.stream) {
    return new Response('data: {"choices":[{"delta":{"content":"你点了点头。"}}]}\n\ndata: [DONE]\n\n',
      {headers: {"content-type": "text/event-stream"}});
  }
  return new Response(JSON.stringify({choices: [{message: {content: "你点了点头。"}, finish_reason: "stop"}]}),
    {headers: {"content-type": "application/json"}});
};

const at = n => new Date(Date.UTC(2026, 11, 15, 9, n)).toISOString();
const turn = (sessionId, id, minute, detail) => ({
  sessionId, id, createdAt: at(minute), userContent: "请记住刚才的约定。",
  assistantContent: detail, summary: "", summaryTag: "summary", thinkingTag: "custom_thought",
  rawText: "RAW_THOUGHT_PRIVATE", reasoningText: "REASONING_PRIVATE",
  userImage: {usage: "interactive", prompt: "PHOTO_REF_PRIVATE", ref: "attachment-secret"},
});
const room = (id, contactId, extra) => ({id, contactId, name: id, createdAt: at(0), updatedAt: at(0), ...extra});
const history = [{
  id: "story-current", sessionId: "story", role: "user", rawContent: "场景原文故事继续", renderedContent: "", createdAt: at(45),
}];

async function generate(options = {}) {
  const before = calls.length;
  await app.generateStoryCompletion("a", history, options);
  assert.equal(calls.length, before + 1, "exactly one generation API request");
  return JSON.stringify(calls.at(-1).messages);
}

(async () => {
  await app.hydrateKvDb();
  await app.ensureSettingsStorageHydrated();
  app.saveCharacters(["a","b"].map(id => ({id, name: id, persona: "角色卡写着沉稳。", createdAt: at(0), updatedAt: at(0)})));
  app.saveApiConfigs([{id: "api", provider: "custom", apiKey: "dummy", baseUrl: "https://provider.invalid/v1", defaultModel: "test", enableNativeTools: false}]);
  const binding = app.loadBindingConfig();
  app.saveBindingConfig({...binding, globalDefaults: {apiConfigId: "api"}}, false);
  const defaultMemory = app.loadMemoryConfig();
  const saveSources = enabled => app.saveMemoryConfig({...defaultMemory, shortTermAllowedSources: {...defaultMemory.shortTermAllowedSources, chat: enabled}});
  saveSources(true);
  app.saveChatSessions([room("sa","a"), room("sb","b"), room("sg","", {isGroup: true, participantIds: ["a","b"]})]);
  app.pushChatMessage({sessionId: "sa", role: "user", content: "ONLINE_FOR_A", createdAt: at(40)});
  const oldArchived = turn("sa","archived",10,"ARCHIVE_DETAIL_A");
  const active = turn("sa","active",30,"ACTIVE_DETAIL_A <custom_thought>HIDDEN_ANALYSIS</custom_thought> [状态栏]HIDDEN_STATUS[/状态栏]");
  const long = turn("sa","long",11,"LONG_ARCHIVE_ORIGINAL");
  app.saveChatOfflineTurns("sa", [oldArchived, long, active, turn("sa","future",47,"FUTURE_RAW")]);
  app.saveChatOfflineTurns("sb", [turn("sb","other",31,"OTHER_ROLE_RAW")]);
  app.saveChatOfflineTurns("sg", [turn("sg","group",32,"GROUP_RAW")]);
  app.kvSet("ai_phone_chat_offline_scenes:sa", JSON.stringify({
    version: 1, active: {id:"active-scene", sessionId:"sa", characterId:"a", startedAt:at(29), status:"paused"},
    archives: [
      {id:"archived-scene", sessionId:"sa", characterId:"a", title:"归档", startedAt:at(9), endedAt:at(19), memoryTarget:"short_term", summary:"ARCHIVE_SUMMARY_A", turns:[oldArchived]},
      {id:"long-scene", sessionId:"sa", characterId:"a", title:"长期", startedAt:at(11), endedAt:at(18), memoryTarget:"long_term", summary:"长期摘要", turns:[long]},
    ],
  }));

  const normal = await generate();
  const secondPerson = "始终用第二人称“你”指代用户";
  assert.ok(normal.includes("至少写满 800"), "an untouched room must receive the displayed minimum");
  assert.ok(normal.includes(secondPerson), "unset story settings must match the UI default");
  const third = await generate({settings: {userPerspective: "third"}});
  assert.ok(third.includes("使用第三人称指代用户") && !third.includes(secondPerson));
  const named = await generate({settings: {userPerspective: "username"}});
  assert.ok(named.includes("使用用户名“") && !named.includes(secondPerson));
  for (const piece of ["ONLINE_FOR_A","ACTIVE_DETAIL_A","ARCHIVE_DETAIL_A","ARCHIVE_SUMMARY_A","场景原文故事继续","已暂停"])
    assert.ok(normal.includes(piece), "missing " + piece);
  for (const piece of ["OTHER_ROLE_RAW","GROUP_RAW","FUTURE_RAW","LONG_ARCHIVE_ORIGINAL","HIDDEN_ANALYSIS","HIDDEN_STATUS","RAW_THOUGHT_PRIVATE","REASONING_PRIVATE","PHOTO_REF_PRIVATE","attachment-secret"])
    assert.ok(!normal.includes(piece), "unexpected " + piece);
  assert.equal(normal.split("ARCHIVE_DETAIL_A").length, 2, "a partially archived turn must not double");

  const stream = await generate({settings: {streamingEnabled: true}});
  assert.ok(stream.includes(secondPerson));
  assert.ok(calls.at(-1).stream && stream.includes("ACTIVE_DETAIL_A"));

  const isolated = await generate({storyMemory: {independent: true}});
  assert.ok(isolated.includes(secondPerson));
  assert.ok(isolated.includes("场景原文故事继续") && !isolated.includes("ACTIVE_DETAIL_A") && !isolated.includes("ONLINE_FOR_A"));
  const preview = await app.previewStoryPromptPayload("a", history, {storyMemory:{independent:true}});
  assert.ok(!JSON.stringify(preview.messages).includes("ACTIVE_DETAIL_A"));

  await app.hydrateStoryStorage();
  const main = app.createOrGetStorySession("a");
  const isolatedBranch = app.createOrGetStorySession("a", { branchId: "isolated", baseSession: main });
  assert.equal(isolatedBranch.independentStory, true);
  assert.equal(main.independentStory, false);
  assert.equal(app.createOrGetStorySession("a", {branchId: "linked", independentStory:false}).independentStory, false);
  app.saveStoryLaunchTarget(isolatedBranch);
  assert.equal(app.loadActiveStorySessionForOwner("single", "a").id, isolatedBranch.id);
  const group = app.createOrGetStorySession("a", { ownerType: "group", ownerId: "grp", participantIds: ["a","b"] });
  app.saveStoryLaunchTarget(group);
  assert.equal(app.loadActiveStorySessionForOwner("single", "a").id, isolatedBranch.id,
    "a different group with the same lead character cannot change the personal preview target");

  app.pushChatMessage({sessionId:"sb",role:"user",content:"OTHER_ROLE_ONLINE",createdAt:at(40)});
  app.pushChatMessage({sessionId:"sg",role:"user",content:"GROUP_ONLINE",createdAt:at(40)});
  app.pushChatMessage({sessionId:"sa",role:"system",content:"SYSTEM_NOT_A_MESSAGE",createdAt:at(41)});
  app.pushChatMessage({sessionId:"sa",role:"assistant",content:"RETRACTED_NOT_A_MESSAGE",isRetracted:true,createdAt:at(42)});
  const floatingChatContext = app.formatStoryPhoneContext(app.loadStoryPhoneMessages("sa"), "a", "用户");
  for (const secret of ["OTHER_ROLE_ONLINE","GROUP_ONLINE","SYSTEM_NOT_A_MESSAGE","RETRACTED_NOT_A_MESSAGE"]) {
    assert.ok(!floatingChatContext.includes(secret), secret);
  }
  app.kvSet("ai_phone_worldline_v1", JSON.stringify({activeId:"w", worlds:[{
    id:"w",name:"WORLDLINE_SECRET",currentState:"OUTSIDE_STATE",archive:[],events:[]
  }]}));
  history.push({...history[0],id:"transcript",role:"system",kind:"floating-chat-transcript",rawContent:"PHONE_TRANSCRIPT_SECRET"});
  const beforePreview = calls.length;
  const optIn = {settings:{floatingPhoneInContext:true},floatingChatContext,storyMemory:{independent:true}};
  const phonePreview = JSON.stringify((await app.previewStoryPromptPayload("a", history, optIn)).messages);
  const offPreview = JSON.stringify((await app.previewStoryPromptPayload("a", history, {...optIn,settings:{floatingPhoneInContext:false}})).messages);
  assert.equal(calls.length, beforePreview, "preview never generates");
  assert.ok(!offPreview.includes("ONLINE_FOR_A") && !offPreview.includes("ACTIVE_DETAIL_A"));
  const phoneRequest = await generate(optIn);
  const independentStream = await generate({...optIn,settings:{...optIn.settings,streamingEnabled:true}});
  for (const mode of [phonePreview, phoneRequest, independentStream]) {
    assert.ok(mode.includes("场景原文故事继续"));
    for (const forbidden of ["悬浮小手机最近线上聊天","ONLINE_FOR_A","PHONE_TRANSCRIPT_SECRET","WORLDLINE_SECRET","OUTSIDE_STATE"])
      assert.ok(!mode.includes(forbidden), "independent branch imported " + forbidden);
    assert.ok(!mode.includes("ACTIVE_DETAIL_A") && !mode.includes("OTHER_ROLE_ONLINE") && !mode.includes("GROUP_ONLINE"));
  }
  const linked = await generate({...optIn,storyMemory:{independent:false}});
  assert.ok(linked.includes("悬浮小手机最近线上聊天") && linked.includes("ONLINE_FOR_A") && linked.includes("WORLDLINE_SECRET"));
  history.pop();
  app.kvSet("ai_phone_worldline_v1", JSON.stringify({worlds:[]}));
  const branchCut = await generate({storyMemory: {inheritRecentMemory: false, startedAt: at(20)}});
  assert.ok(branchCut.includes("ACTIVE_DETAIL_A") && !branchCut.includes("ARCHIVE_DETAIL_A"));
  const groupStory = await generate({participantIds: ["a","b"]});
  assert.ok(!groupStory.includes("ACTIVE_DETAIL_A"));

  saveSources(false);
  const sourceDisabled = await generate();
  assert.ok(!sourceDisabled.includes("ACTIVE_DETAIL_A") && !sourceDisabled.includes("ONLINE_FOR_A"));
  saveSources(true);

  app.saveMemoryConfig({...defaultMemory, shortTermTokenBudget: 24});
  const tiny = await generate();
  assert.ok(tiny.includes("场景原文故事继续") && !tiny.includes("ACTIVE_DETAIL_A"));
  saveSources(true);

  app.saveUserIdentities([{id:"u-chat", name:"原来的用户"}, {id:"u-story", name:"另一个用户",bio:"SOLO_BIO_MARKER"}]);
  app.saveBindingConfig({...binding, globalDefaults: {apiConfigId:"api", userIdentityId:"u-chat"},
    appDefaults: {...binding.appDefaults, story:{userIdentityId:"u-story"}}}, false);
  const otherUser = await generate();
  assert.ok(!otherUser.includes("ACTIVE_DETAIL_A") && !otherUser.includes("ARCHIVE_DETAIL_A"));

  const initialSolo = app.soloStoryId(null);
  const firstChapter = app.createOrGetStorySession(initialSolo, {ownerType:"solo"});
  app.saveStoryLaunchTarget(firstChapter);
  assert.equal(app.loadActiveStorySessionForOwner("solo",app.soloStoryId({id:"identity-1"}))?.id,firstChapter.id);
  const solo = app.soloStoryId({id:"u-story"});
  const otherSolo = app.soloStoryId({id:"u-chat"});
  const soloMain = app.createOrGetStorySession(solo, {ownerType:"solo", participantIds:["a"]});
  const soloBranch = app.createOrGetStorySession(solo, {ownerType:"solo", branchId:"isolated", independentStory:false, inheritRecentMemory:true});
  for (const page of [soloMain,soloBranch]) {
    assert.equal(page.independentStory,true);
    assert.equal(page.inheritRecentMemory,false);
    assert.deepEqual(page.participantIds,[]);
  }
  app.saveStoryLaunchTarget(soloBranch);
  const otherMain = app.createOrGetStorySession(otherSolo,{ownerType:"solo"});
  app.saveStoryLaunchTarget(otherMain);
  assert.equal(app.loadActiveStorySessionForOwner("solo",solo).id,soloBranch.id);
  assert.equal(app.loadActiveStorySessionForOwner("solo",otherSolo).id,otherMain.id);
  assert.equal(app.loadActiveStorySessionForOwner("single","a").id,isolatedBranch.id);
  assert.equal(app.loadActiveStorySessionForOwner("group","grp").id,group.id);
  assert.deepEqual(app.loadCharacters().map(c=>c.id).sort(),["a","b"]);
  const soloOptions = {settings:{floatingPhoneInContext:true,userPerspective:"username"}, floatingChatContext, participantIds:["a","b"],storyMemory:{independent:false}};
  const soloPreview = await app.previewStoryPromptPayload(solo,history,soloOptions);
  await app.generateStoryCompletion(solo,history,soloOptions);
  for (const payload of [soloPreview.messages,calls.at(-1).messages]) {
    const text=JSON.stringify(payload);
    for (const expected of ["独自番外","唯一主角","SOLO_BIO_MARKER","使用用户名“另一个用户”","场景原文故事继续"]) assert.ok(text.includes(expected),"missing "+expected);
    for (const secret of ["角色卡写着沉稳","原来的用户","ONLINE_FOR_A","ACTIVE_DETAIL_A","PHONE_TRANSCRIPT_SECRET","WORLDLINE_SECRET","GROUP_ONLINE"]) assert.ok(!text.includes(secret),"unexpected "+secret);
  }
  await assert.rejects(app.generateStoryCompletion(otherSolo,history),/用户已切换/);
  console.log("PASS: solo main and branch, identity isolation, role-free prompt, preview and mock generation");

  const basePreset = app.loadPresets().find(p => p.builtIn);
  assert.ok(basePreset);
  const noHistory = {...basePreset, id:"no-history", builtIn:false, name:"Disable history",
    prompts: basePreset.prompts.map(p => ["shortTermMemory","chatHistory"].includes(p.identifier) ? {...p,enabled:false} : p),
    prompt_order: basePreset.prompt_order?.map(entry =>
      ["shortTermMemory","chatHistory"].includes(entry.identifier) ? {...entry,enabled:false} : entry),
  };
  app.savePresets([...app.loadPresets(),noHistory]);
  app.saveBindingConfig({...binding, globalDefaults: {apiConfigId:"api",presetId:"no-history"}}, false);
  const presetDisabled = await generate();
  assert.ok(!presetDisabled.includes("ACTIVE_DETAIL_A") && !presetDisabled.includes("ONLINE_FOR_A"));

  // Explicit branch checkboxes override the ordered global switch, markers remain untouched.
  const orderedOn = { identifier:"branch-on", name:"Branch On", role:"system", enabled:true, tags:["story"], content:"BRANCH_ON_MARKER" };
  const orderedOff = { identifier:"branch-off", name:"Branch Off", role:"system", enabled:true, tags:["story"], content:"BRANCH_OFF_MARKER" };
  const branchPreset = {...basePreset, id:"branch-preset", builtIn:false, name:"Branch switches",
    prompts:[...basePreset.prompts, orderedOn, orderedOff],
    prompt_order:[...(basePreset.prompt_order||[]), {identifier:orderedOn.identifier,enabled:true}, {identifier:orderedOff.identifier,enabled:false}],
  };
  app.savePresets([...app.loadPresets(),branchPreset]);
  app.saveBindingConfig({...binding,globalDefaults:{apiConfigId:"api",presetId:"branch-preset"}},false);
  const initial = await generate();
  assert.ok(initial.includes("BRANCH_ON_MARKER") && !initial.includes("BRANCH_OFF_MARKER"));
  const selected = await generate({settings:{enabledPresetPromptIds:[orderedOff.identifier],minChars:7000,maxChars:0}});
  assert.ok(!selected.includes("BRANCH_ON_MARKER") && selected.includes("BRANCH_OFF_MARKER"));
  assert.ok(selected.includes("至少写满 7000") && !selected.includes("建议上限为"));
  const selectedPreview = JSON.stringify((await app.previewStoryPromptPayload("a",history,{settings:{enabledPresetPromptIds:[]}})).messages);
  assert.ok(!selectedPreview.includes("BRANCH_ON_MARKER") && !selectedPreview.includes("BRANCH_OFF_MARKER"));
  assert.ok(initial.includes("ONLINE_FOR_A"), "marker preserved");

  app.pushChatMessage({sessionId:"sa",role:"user",content:"FUTURE_ONLINE_AUDIT_MARKER",createdAt:at(50)});
  const current = await generate({settings:{floatingPhoneInContext:true},floatingChatContext:"CURRENT_FLOATING"});
  assert.ok(current.includes("FUTURE_ONLINE_AUDIT_MARKER") && current.includes("CURRENT_FLOATING"));
  const oldOptions = {settings:{floatingPhoneInContext:true},
    floatingChatContext:"FUTURE_FLOATING_AUDIT_MARKER",
    storyMemory:{beforeTimestamp:at(45),historicalPhoneSessionId:"sa"}};
  const older = await generate(oldOptions);
  for (const piece of ["ONLINE_FOR_A","悬浮小手机最近线上聊天"]) assert.ok(older.includes(piece),piece);
  for (const piece of ["FUTURE_ONLINE_AUDIT_MARKER","FUTURE_FLOATING_AUDIT_MARKER","FUTURE_RAW"]) assert.ok(!older.includes(piece),piece);
  const olderStream = await generate({...oldOptions,settings:{...oldOptions.settings,streamingEnabled:true}});
  assert.ok(!olderStream.includes("FUTURE_ONLINE_AUDIT_MARKER") && !olderStream.includes("FUTURE_FLOATING_AUDIT_MARKER"));
  const malformedPhone = await generate({...oldOptions,storyMemory:{...oldOptions.storyMemory,historicalPhoneSessionId:"sb"}});
  assert.ok(!malformedPhone.includes("悬浮小手机最近线上聊天"));

  const exported = app.storyExportText("正式正文\n<!--RHR-FOLD:thinking-->内部思考<!--/RHR-FOLD-->\n<summary>摘要</summary><custom_summary>自定义摘要</custom_summary><custom_think>自定义思考</custom_think><loom>旧卡片</loom><style>CSS_BODY</style><script>JS_BODY</script>\n```html\n<main>整张卡片</main>\n```\n后续正文", "custom_summary", "custom_think");
  assert.equal(exported, "正式正文\n\n【剧情摘要】\n摘要\n\n【剧情摘要】\n自定义摘要\n\n【小剧场】\n旧卡片\n\n整张卡片\n\n后续正文");
  // TXT retains readable sections. Fold presentation is not a deletion
  // instruction, and malformed wrappers cannot consume subsequent prose.
  for (const [source,expected] of [
    ["正文前\n<status />\n正文后","正文前\n\n正文后"],
    ["正文前\n<status/>\n正文后","正文前\n\n正文后"],
    ["正文前\n<custom_summary />\n正文后","正文前\n\n正文后"],
    ["正文前\n<status>一层<status>二层</status>外层卡</status>\n正文后","正文前\n\n【状态栏】\n一层\n二层\n外层卡\n\n正文后"],
    ["正文前\n<status>没有闭合\n正文后","正文前\n没有闭合\n正文后"],
    ["正文前\n<status><summary>交叉</status>正文后</summary>","正文前\n交叉正文后"],
    ["正文前\n````markdown\n```html\n<status>示例</status>\n```\n````\n正文后","正文前\n````markdown\n```html\n<status>示例</status>\n```\n````\n正文后"],
    ["正文前\n```text\n<!--RHR-FOLD:test-->示例<!--/RHR-FOLD-->\n```\n正文后","正文前\n```text\n<!--RHR-FOLD:test-->示例<!--/RHR-FOLD-->\n```\n正文后"],
    ["正文前\n```text\n第一行\n\n\n第二行\n```\n正文后","正文前\n```text\n第一行\n\n\n第二行\n```\n正文后"],
    ["正文前\n<!--RHR-FOLD:summary-->摘要正文<!--/RHR-FOLD-->\n正文后","正文前\n\n【剧情摘要】\n摘要正文\n\n正文后"],
    ["正文前\n<style>.foo{}</style><script>const x='<status>';</script>\n正文后","正文前\n\n正文后"],
    ["<story_status>时间：今天</story_status>正文<story_theater>番外</story_theater><thinking>内部</thinking>收尾","【状态栏】\n时间：今天\n\n正文\n\n【小剧场】\n番外\n\n收尾"],
    ["正文前\n<!--RHR-FOLD:theater-->\n```html\n<main>长镜头静态小剧场</main>\n```\n<!--/RHR-FOLD-->\n正文后","正文前\n\n【小剧场】\n\n长镜头静态小剧场\n\n正文后"],
    ["正文前 `<think>例子</think>` 之后<think>隐藏</think>尾","正文前 `<think>例子</think>` 之后尾"],
    ["正文前 ``<status>例子 `原样`</status>`` 之后","正文前 ``<status>例子 `原样`</status>`` 之后"],
    ["正文前\n```html\n<!doctype html><html><head><style>CSS</style><script>var x='<status>'</script></head><body><details><summary>标题</summary><div>卡片文本</div><div>第二行</div></details></body></html>\n```\n正文后","正文前\n\n标题\n卡片文本\n第二行\n\n正文后"],
    ["正文前\n```html\n<p>甲 &amp; 乙 &#x4e2d; &lt;tag&gt;</p><script>window.x='JS only';</script>\n```\n正文后","正文前\n\n甲 & 乙 中 <tag>\n\n正文后"],
    ["正文前\n```html\n<status>未完成示例</status>","正文前\n```html\n<status>未完成示例</status>"],
    ["正文前\n<!--RHR-FOLD:thinking--><!--RHR-FOLD:theater-->隐藏<!--/RHR-FOLD--><!--/RHR-FOLD-->\n正文后","正文前\n\n正文后"],
    ["正文前\n<status><think>隐藏</think>时间:今天</status>\n正文后","正文前\n\n【状态栏】\n时间:今天\n\n正文后"],
    ["正文前\n<think>草稿<status>未闭合示例</think>\n正文后","正文前\n\n正文后"],
    ["正文前\n<think>没有闭合\n正文后","正文前\n没有闭合\n正文后"],
    ["<!--RHR-FOLD:my_note-->可读备注<!--/RHR-FOLD-->正文","【my_note】\n可读备注\n\n正文"],
  ]) assert.equal(app.storyExportText(source,"custom_summary"),expected,source);
  assert.equal(app.storyExportText("<think>隐藏<story_theater>假剧场</story_theater></think>正文<story_status>时间：今天\n地点：家</story_status><story_theater>剧场正文</story_theater><my_fold>我的折叠备注</my_fold><actual_thinking>内部检查</actual_thinking>", "custom_summary", "actual_thinking", "think,story_status,story_theater,my_fold"), "正文\n\n【状态栏】\n时间：今天\n地点：家\n\n【小剧场】\n剧场正文\n\n【my_fold】\n我的折叠备注");
  // Export must use raw reply whenever available and pass only actual
  // thinking tag as the technical deletion argument.
  const sourceUi = require("node:fs").readFileSync("components/story/story-app-base.tsx","utf8");
  assert.match(sourceUi, /storyExportText\(message\.rawContent \|\| message\.renderedContent \|\| "", boundPreset\?\.story_summary_tag, boundPreset\?\.thinking_tag, session\.foldTags\)/);
  const segments = app.splitStoryRenderContent("前文命中\n```html\n<p>卡片命中</p><script>/* script */</script>\n```\n后文命中");
  assert.deepEqual(segments.map(segment => segment.type), ["markdown","html-page","markdown"]);
  assert.ok(segments[1].content.includes("卡片命中") && !segments[0].content.includes("卡片命中"));
  console.log("PASS: real Story request includes normal online and eligible recent offline text; same-room/privacy, cutoff, no leaks, independent and prompt eligibility, preview, and one mock API per run");
  const summary="段一\n段二\n\n段三\r\n \r\n　\r\n段四";
  const addSummary=(sessionId,storySummary)=>app.pushStoryMessage({sessionId,role:"assistant",storySummary,rawContent:"正文",renderedContent:"正文"});
  const saved=addSummary(main.id,summary);
  addSummary(soloMain.id,"PRIVATE_SOLO_SUMMARY");
  const timeline=app.loadNativeTimeline("a");
  const shown=app.loadNativeTimeline("a",{includeDisplaySummaries:true});
  const findSummary=rows=>rows.find(e=>e.id==="story_projection_"+saved.id);
  assert.equal(findSummary(timeline).displaySummary,undefined);
  assert.ok(findSummary(timeline).content.endsWith("段一 段二 段三 段四"));
  assert.equal(findSummary(shown).content,findSummary(timeline).content);
  assert.equal(app.memoryTimelineText(findSummary(shown)),"段一\n\n段二\n\n段三\n\n段四");
  assert.ok(!JSON.stringify(shown).includes("PRIVATE_SOLO_SUMMARY"));
  assert.equal(saved.storySummary,summary);
  app.saveUserIdentities([{id:"identity-1", name:"原始身份"}]);
  app.saveUserIdentities([]);
  const replacement = app.soloStoryId(null);
  assert.notEqual(replacement,initialSolo);
  assert.equal(app.loadActiveStorySessionForOwner("solo",replacement),undefined);
  assert.notEqual(app.defaultIdentityId(2),"identity-2");
  app.saveUserIdentities([{id:app.defaultIdentityId(),name:"新身份"}]);
  assert.equal(app.soloStoryId({id:app.defaultIdentityId()}),replacement);
  assert.equal(app.loadActiveStorySessionForOwner("solo",initialSolo)?.id,firstChapter.id);
  console.log("PASS: story memory display preserves breaks without changing the prompt or original");
  dom.window.close();
  process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
