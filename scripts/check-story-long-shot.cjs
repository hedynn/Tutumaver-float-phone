const assert = require("node:assert/strict");
const esbuild = require("esbuild");

// Test the actual parser and format detection without installing or publishing a private regex export.
const build = esbuild.buildSync({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export {parseStoryResponse} from "./lib/story-parser";
      export {resolveStoryLongShot,resolveLongShotPrompt} from "./lib/story-long-shot";`,
  },
  bundle: true, platform: "node", jsx: "automatic", write: false,
});
const moduleExports = { exports: {} };
new Function("module", "require", build.outputFiles[0].text)(moduleExports, require);
const { parseStoryResponse, resolveStoryLongShot, resolveLongShotPrompt } = moduleExports.exports;
const fence = "```";
const rule = (id, scriptName, tag, html) => ({
  id, scriptName, tags:["story"], placement:[2], disabled:false, markdownOnly:true,
  findRegex: `/<${tag}>([\\s\\S]*?)<\\/${tag}>\\s*/g`, replaceString:html,
});
const pack = { name: "renamed fixture", rules: [
  rule("status-id", "暗黑场记状态栏", "status", `${fence}html\n<html><p>STATUS $1</p></html>\n${fence}`),
  rule("loom-id", "群像Tab交互卡片", "loom", `<!--RHR-FOLD:theater-->\n${fence}html\n<html><p>THEATER $1</p></html>\n${fence}\n<!--/RHR-FOLD-->`),
]};
const opts = { foldTags:"think,thinking,summary,story_status,story_theater", activeTags:["story"] };
const nativeDetails = "<details><summary>HTML 标题</summary>内容</details>";
for (const summaryTag of ["summary", "recap"]) {
  const source = nativeDetails + "<content>正文</content><" + summaryTag + ">剧情回顾</" + summaryTag + "><story_theater>剧场内容</story_theater>";
  const parsed = parseStoryResponse(source, [], {foldTags:"think,thinking,story_status,story_theater", summaryTag});
  assert.equal(parsed.rawText, source);
  assert.equal(parsed.summaryText, "剧情回顾");
  assert.ok(parsed.renderedText.includes(nativeDetails));
  assert.equal(parsed.renderedText.split("<!--RHR-FOLD:summary-->").length, 2);
  assert.ok(parsed.renderedText.includes("<!--RHR-FOLD:story_theater-->"));
}
const status = "<story_status>时间｜傍晚\n地点｜街边</story_status>";
const theater = "<story_theater>默认片尾文字</story_theater>";
const customStatus = "<status>时间：今早\n地点：车站</status>";
const customTheater = "<loom>【甲·车站】\n雨刚停。</loom>";
const raw = customStatus + "普通正文" + status + theater + customTheater;
const full = parseStoryResponse(raw, [pack], opts);
assert.equal(full.rawText, raw);
assert.ok(full.renderedText.includes("STATUS 时间：今早") && full.renderedText.includes("THEATER 【甲·车站】"));
assert.doesNotMatch(full.renderedText, /RHR-FOLD:story_|LONG_SHOT_/);
assert.ok(full.renderedText.includes(`\n${fence}\n普通正文`), "HTML closing fence must not swallow the next paragraph");
const defaults = parseStoryResponse(status + theater, [pack], opts);
assert.equal(defaults.renderedText, parseStoryResponse(status + theater, [], opts).renderedText);
const partial = parseStoryResponse(customStatus + status + theater, [pack], opts);
assert.doesNotMatch(partial.renderedText, /RHR-FOLD:story_status/);
assert.match(partial.renderedText, /RHR-FOLD:story_theater/);
const malformed = parseStoryResponse("<loom>没分幕也不能丢正文</loom>", [pack], opts);
assert.match(malformed.renderedText, /RHR-FOLD:story_theater/);
assert.match(malformed.renderedText, /没分幕也不能丢正文/);
const hidden = parseStoryResponse("<think>" + customStatus + "</think>" + status, [pack], opts);
assert.match(hidden.renderedText, /RHR-FOLD:story_status/);
assert.doesNotMatch(hidden.renderedText, /STATUS 时间：今早/);
const disabled = structuredClone(pack);
disabled.rules[0].disabled = true;
assert.equal(resolveLongShotPrompt("status", resolveStoryLongShot([disabled])), "");
assert.match(resolveLongShotPrompt("theater", resolveStoryLongShot([disabled])), /<loom>/);
assert.deepEqual(resolveStoryLongShot([pack], ["chat"]), {});
assert.deepEqual(resolveStoryLongShot([{...pack, rules:[pack.rules[0]]}]), {});
console.log("PASS Long Shot actual Story parser: matched slots override, defaults and malformed text fall back, raw immutable, disabled, scoped, and fenced output stays separate");
