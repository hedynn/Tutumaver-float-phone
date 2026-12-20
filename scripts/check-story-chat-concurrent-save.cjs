const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const esbuild = require("esbuild");
require("fake-indexeddb/auto");
const dom = new JSDOM("<main></main>", { url: "https://fixture.invalid/" });
for (const key of ["window", "document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) {
    global[key] = key === "window" ? dom.window : dom.window[key];
}
window.indexedDB = indexedDB;
global.fetch = async () => { throw new Error("Network forbidden in storage fixture"); };

const { outputFiles } = esbuild.buildSync({
    stdin: { resolveDir: process.cwd(), contents: 'export * from "./lib/story-storage";' },
    jsx: "automatic", bundle: true, platform: "node", write: false,
});
const m = { exports: {} };
new Function("module", "require", outputFiles[0].text)(m, require);
const story = m.exports;
const raw = (sessionId, rawContent, role = "assistant") => ({ sessionId, role, rawContent });
const make = label => story.createOrGetStorySession(label);
const rows = id => story.loadStoryMessages(id);
const revision = id => story.captureStoryHistoryRevision(rows(id));
const always = () => true;
const keepOriginal = /剧情记录已变化/;

(async () => {
    await story.hydrateStoryStorage();

    const session = make("role-a");
    const other = make("role-b");
    const id = session.id;
    story.pushStoryMessage(raw(id, "第一轮", "user"));
    const original = await story.saveGeneratedStoryMessage(raw(id, "原版"), always, revision(id));
    const old = revision(id);
    await story.appendStoryFloatingChatTranscript(id, "【线上聊天】先返回");
    await story.appendStoryFloatingChatTranscript(other.id, "其他角色消息");
    await story.saveStoryReplyRetry(id, original.id, { rawContent: "成功重试" }, old, always);
    const changed = rows(id).find(row => row.id === original.id);
    assert.equal(changed.rawContent, "成功重试");
    assert.deepEqual(changed.replyVersions.choices.map(choice => choice.rawContent), ["原版", "成功重试"]);

    const input = story.pushStoryMessage(raw(id, "第二轮", "user"));
    const during = revision(id);
    const [transcript, completion] = await Promise.all([
        story.appendStoryFloatingChatTranscript(id, "【线上聊天】同时写入"),
        story.saveGeneratedStoryMessage(raw(id, "保留生成结果"), always, during),
    ]);
    assert.ok(input.createdAt < transcript.createdAt && transcript.createdAt < completion.createdAt);
    assert.equal(rows(id).at(-1).id, completion.id);
    assert.equal(rows(other.id).length, 1);
    assert.equal(rows(id).find(row => row.id === original.id).replyVersions, undefined,
        "only successful continuation finalizes the selected candidate");
    assert.equal(rows(id).find(row => row.id === original.id).rawContent, "成功重试");

    const secondRevision = revision(id);
    const [completionFirst, transcriptLater] = await Promise.all([
        story.saveGeneratedStoryMessage(raw(id, "正文先完成"), always, secondRevision),
        story.appendStoryFloatingChatTranscript(id, "【线上聊天】后完成"),
    ]);
    assert.ok(completionFirst.createdAt < transcriptLater.createdAt);
    assert.equal(story.loadStorySessions().find(row => row.id === id).lastMessageId, transcriptLater.id);

    for (const kind of ["source-edited", "source-deleted", "new-user-turn", "old-system-marker", "old-transcript-edited", "reordered"]) {
        const target = make(kind).id;
        const sent = story.pushStoryMessage(raw(target, "输入保留", "user"));
        const baseTranscript = await story.appendStoryFloatingChatTranscript(target, "已有悬浮记录");
        const prior = revision(target);
        if (kind === "source-edited") story.editStoryMessage(sent.id, "用户已经修改");
        if (kind === "source-deleted") story.deleteStoryMessage(sent.id);
        if (kind === "new-user-turn") story.pushStoryMessage(raw(target, "用户已经继续下一轮", "user"));
        if (kind === "old-system-marker") story.pushStoryMessage(raw(target, "【线上聊天】只有相似字符串", "system"));
        if (kind === "old-transcript-edited") story.editStoryMessage(baseTranscript.id, "旧转录被编辑");
        if (kind === "reordered") {
            assert.ok(!story.storyHistoryMatches(target, [...rows(target)].reverse(), prior, true));
            assert.ok(!story.storyHistoryMatches(target, [...rows(target), transcript], prior, true), "foreign session transcript");
            continue;
        }
        await assert.rejects(story.saveGeneratedStoryMessage(raw(target, "不能落库"), always, prior), keepOriginal);
        assert.ok(!rows(target).some(row => row.rawContent === "不能落库"));
    }

    const abortRev = revision(id);
    const abortCandidate = await story.saveGeneratedStoryMessage(raw(id, "停止后不能落库"), () => false, abortRev);
    assert.equal(abortCandidate, null);
    assert.ok(!rows(id).some(row => row.rawContent === "停止后不能落库"));

    const retryTarget = rows(id).filter(row => row.role === "assistant").at(-1);
    const unaltered = revision(id);
    await story.saveStoryReplyRetry(id, retryTarget.id, { rawContent: "候选2" }, unaltered, always);
    const changedAgain = rows(id).find(row => row.id === retryTarget.id);
    assert.equal(changedAgain.replyVersions.selected, 1);
    const beforeVersionChange = revision(id);
    await story.selectStoryReplyVersion(id, retryTarget.id, 0, beforeVersionChange);
    await story.appendStoryFloatingChatTranscript(id, "换版后聊天结束");
    await assert.rejects(story.saveStoryReplyRetry(id, retryTarget.id, { rawContent: "基准版本已经换了" }, beforeVersionChange, always), keepOriginal);
    assert.equal(rows(id).find(row => row.id === retryTarget.id).replyVersions.selected, 0);

    // A stale creation snapshot must not reset owner preferences.
    const fork = await story.forkStoryReplyVersion(id, retryTarget.id, 1, revision(id));
    const branch = story.createOrGetStorySession("role-a", {branchId: "side", baseSession: session, independentStory: true});
    const group = story.createOrGetStorySession("role-a", {ownerType: "group", ownerId: "role-a"});
    const find = key => story.loadStorySessions().find(row => row.id === key);
    story.updateStorySession(id, {settings: {extraPrompt: "main", activeProseStyleSchemeId: "style-A"}, uiPrefs: {theme: "paper"}});
    const activity = find(id).updatedAt;
    const shared = {userPerspective: "third", minChars: 7000, maxChars: 10000, streamingEnabled: true};
    story.updateStorySession(branch.id, {settings: {...shared, extraPrompt: "side", activeProseStyleSchemeId: "style-B"},
        uiPrefs: {useSerifFont: true, theme: "night"}});
    const quick = story.createOrGetStorySession("role-a", {branchId: "quick", baseSession: session});
    for (const row of [find(id), find(fork.id), quick]) {
        for (const [key,value] of Object.entries(shared)) assert.equal(row.settings[key], value);
        assert.equal(row.uiPrefs.useSerifFont, true);
    }
    assert.equal(find(id).updatedAt, activity);
    assert.equal(find(id).settings.extraPrompt, "main");
    assert.equal(find(id).settings.activeProseStyleSchemeId, "style-A");
    assert.equal(find(id).uiPrefs.theme, "paper");
    assert.equal(find(branch.id).independentStory, true);
    assert.equal(find(other.id).settings?.userPerspective, undefined);
    assert.equal(find(group.id).uiPrefs.useSerifFont, undefined);
    story.updateStorySession(id, {settings: {userPerspective: "second", streamingEnabled: false}, uiPrefs: {useSerifFont: false}});
    assert.equal(find(branch.id).settings.extraPrompt, "side");
    assert.equal(find(branch.id).settings.activeProseStyleSchemeId, "style-B");
    assert.equal(find(branch.id).settings.userPerspective, "second");
    assert.equal(find(branch.id).uiPrefs.useSerifFont, false);
    assert.equal(find(branch.id).settings.streamingEnabled, false);
    assert.equal(find(branch.id).settings.minChars, 7000);
    const restored = { exports: {} };
    new Function("module", "require", outputFiles[0].text)(restored, require);
    await restored.exports.hydrateStoryStorage();
    const reopened = restored.exports.loadStorySessions().find(row => row.id === branch.id);
    assert.deepEqual(reopened.settings, find(branch.id).settings);
    assert.deepEqual(reopened.uiPrefs, find(branch.id).uiPrefs);

    const deleted = make("deleted").id;
    story.deleteStorySessions([deleted], { allowMain: true });
    assert.equal(await story.appendStoryFloatingChatTranscript(deleted, "不能复活已删除的分线"), null);

    console.log("PASS: real IndexedDB story continuation/retry append allowlist, both completion orders, changed/deleted/reordered histories, aborts, branch isolation and version finalization");
    dom.window.close();
    process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
