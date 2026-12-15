const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const esbuild = require("esbuild");
require("fake-indexeddb/auto");
const dom = new JSDOM("<main></main>", { url: "https://fixture.invalid/" });
for (const key of ["window", "document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) {
    global[key] = key === "window" ? dom.window : dom.window[key];
}
window.indexedDB = indexedDB;

const { outputFiles } = esbuild.buildSync({
    stdin: { resolveDir: process.cwd(), contents: `
        export { hydrateKvDb } from "./lib/kv-db";
        export { saveBindingConfig, loadBindingConfig, saveApiConfigs } from "./lib/settings-storage";
        export { saveCharacters } from "./lib/character-storage";
        export { saveCalendarWeekPlan, loadOwnerCalendarPlans } from "./lib/calendar-storage";
        export { generateCalendarScheduleRange } from "./lib/calendar-engine";
    ` },
    jsx: "automatic", bundle: true, platform: "node", write: false,
});
const m = { exports: {} };
new Function("module", "require", outputFiles[0].text)(m, require);
const calendar = m.exports;

let answer;
let calls = 0;
global.fetch = async url => {
    assert.match(String(url), /^https:\/\/provider\.invalid\/v1\//);
    calls++;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: "stop" }] }),
        { headers: { "content-type": "application/json" } });
};

const date = "2026-12-15";
const weekStart = "2026-12-14";
const ts = date + "T09:00:00.000Z";
const owners = ["alpha", "beta"];
const range = { characterIds: owners, fromDate: date, toDate: date, mode: "together", sharedPairs: [owners] };
const item = (id, source, startTime, endTime, title) => ({
    id, source, date, startTime, endTime, title, kind: "event", createdAt: ts, updatedAt: ts,
});
const event = { date, startTime: "15:00", endTime: "16:00", title: "新个人事项" };
const shared = { date, startTime: "18:00", endTime: "19:00", title: "晚餐", participantIds: owners };
const plan = id => calendar.loadOwnerCalendarPlans("character", id).flatMap(week => week.items);
const has = (id, suffix) => plan(id).some(entry => entry.id === id + suffix);

function seed() {
    for (const id of owners) {
        calendar.saveCalendarWeekPlan({
            id, ownerType: "character", ownerId: id, weekStart,
            items: [
                item(id + "-old", "generated", "09:00", "10:00", "旧AI事项"),
                item(id + "-manual", "manual", "10:00", "11:00", "手动事项"),
                item(id + "-weverse", "weverse", "11:00", "12:00", "公开活动"),
            ],
        });
    }
}

async function run(data, mode = "replan") {
    seed();
    answer = data;
    const before = calls;
    const result = await calendar.generateCalendarScheduleRange({ ...range, existingMode: mode });
    assert.equal(calls - before, 1, "one model request per confirmation");
    for (const id of owners) {
        assert.ok(has(id, "-manual"), "manual event intact");
        assert.ok(has(id, "-weverse"), "Weverse event intact");
    }
    return result;
}

(async () => {
    await calendar.hydrateKvDb();
    calendar.saveCharacters(owners.map(id => ({ id, name: id, persona: "测试角色", createdAt: ts, updatedAt: ts })));
    calendar.saveApiConfigs([{ id: "fake", provider: "custom", apiKey: "dummy", baseUrl: "https://provider.invalid/v1", defaultModel: "test" }]);
    calendar.saveBindingConfig({ ...calendar.loadBindingConfig(), globalDefaults: { apiConfigId: "fake" } }, false);

    const alphaItems = { characterId: "alpha", items: [event] };
    const betaEmpty = { characterId: "beta", items: [] };

    for (const incomplete of [[alphaItems], [alphaItems, { characterId: "beta" }], [alphaItems, { characterId: "beta", items: [null] }], []]) {
        const partial = await run({ characters: incomplete, sharedItems: [shared] });
        assert.ok(partial.success && partial.batchNotice.includes("仅补充有效日程"), JSON.stringify(partial));
        for (const id of owners) {
            assert.ok(has(id, "-old"), "an incomplete response must preserve every owner's old AI rows");
            assert.equal(plan(id).filter(entry => entry.title.includes("晚餐")).length, 1, "shared activity projects exactly once to each owner");
        }
    }

    const complete = await run({ characters: [alphaItems, betaEmpty], sharedItems: [shared] });
    assert.ok(complete.success && !complete.batchNotice.includes("仅补充"));
    for (const id of owners) assert.ok(!has(id, "-old"), "a complete replan honors the returned personal list even when it is empty");
    assert.equal(plan("alpha").filter(entry => entry.title === event.title).length, 1);
    assert.equal(plan("beta").filter(entry => entry.title === event.title).length, 0);

    const allEmpty = await run({ characters: [{ ...alphaItems, items: [] }, betaEmpty] });
    assert.ok(allEmpty.success && allEmpty.generatedCount === 0);
    for (const id of owners) assert.ok(!has(id, "-old"), "explicitly empty arrays are not omitted");

    const supplement = await run({ characters: [alphaItems, betaEmpty], sharedItems: [shared] }, "supplement");
    assert.ok(supplement.success);
    for (const id of owners) assert.ok(has(id, "-old"), "normal supplement does not replace AI rows");

    console.log("PASS: calendar replan keeps old rows for omitted/malformed personal lists, handles an intentional empty list, and uses one mocked provider request");
    dom.window.close();
    process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
