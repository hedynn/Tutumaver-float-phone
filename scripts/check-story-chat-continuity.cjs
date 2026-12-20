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
    export { ensureSettingsStorageHydrated, saveBindingConfig, loadBindingConfig, saveApiConfigs, loadPresets, savePresets, saveUserIdentities } from "./lib/settings-storage";
    export { saveCharacters } from "./lib/character-storage";
    export { saveChatSessions, pushChatMessage } from "./lib/chat-storage";
    export { saveChatOfflineTurns } from "./lib/chat-offline-storage";
    export { loadMemoryConfig, saveMemoryConfig } from "./lib/memory-storage";
    export { formatStoryPhoneContext, loadStoryPhoneMessages } from "./lib/story-phone-context";
    export { hydrateStoryStorage, createOrGetStorySession, loadActiveStorySessionForOwner, saveStoryLaunchTarget } from "./lib/story-storage";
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

  app.saveUserIdentities([{id:"u-chat", name:"原来的用户"}, {id:"u-story", name:"另一个用户"}]);
  app.saveBindingConfig({...binding, globalDefaults: {apiConfigId:"api", userIdentityId:"u-chat"},
    appDefaults: {...binding.appDefaults, story:{userIdentityId:"u-story"}}}, false);
  const otherUser = await generate();
  assert.ok(!otherUser.includes("ACTIVE_DETAIL_A") && !otherUser.includes("ARCHIVE_DETAIL_A"));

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

  console.log("PASS: real Story request includes normal online and eligible recent offline text; same-room/privacy, cutoff, no leaks, independent and prompt eligibility, preview, and one mock API per run");
  dom.window.close();
  process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
