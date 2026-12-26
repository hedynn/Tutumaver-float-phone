const assert = require("node:assert/strict");
const fs = require("node:fs");
const esbuild = require("esbuild");

(async () => {
  // Expose the existing internals only in the in-memory test bundle.
  const { outputFiles } = await esbuild.build({
    stdin: {
      resolveDir: process.cwd(),
      contents: 'export {parseBrowserBlockPayload,normalizeBrowserPayload,parseCheckPhoneBatchAppOutput} from "./lib/checkphone-engine";',
    },
    plugins: [{
      name: "ordinary-browser-parser-fixture",
      setup(build) {
        build.onLoad({filter: /\/lib\/checkphone-engine\.ts$/}, ({path}) => ({
          contents: fs.readFileSync(path, "utf8") +
            "\nexport { parseBrowserBlockPayload, normalizeBrowserPayload, parseCheckPhoneBatchAppOutput };",
          loader: "ts",
        }));
      }
    }],
    bundle: true, platform: "node", jsx: "automatic", format: "cjs", write: false,
  });
  const m = {exports: {}};
  new Function("module", "require", outputFiles[0].text)(m, require);
  const {parseBrowserBlockPayload, normalizeBrowserPayload, parseCheckPhoneBatchAppOutput} = m.exports;
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : ["2026-12-23T09:00:00Z"])); }
  };
  globalThis.fetch = async () => { throw Error("Unexpected network request in browser parser test"); };

  function parseBoth(text) {
    const direct = normalizeBrowserPayload(parseBrowserBlockPayload(text).parsed);
    assert.ok(direct);
    assert.deepEqual(parseCheckPhoneBatchAppOutput("browser", text, "fixture", "测试角色").payload, direct);
    return direct;
  }

  const body = [
    "地点：北城",
    "预报时段：次日白天",
    "",
    "时间：09:00 - 17:00",
    "标题：中国天气网",
    "网站名称：引用来源示例",
    "",
    "### 历史记录",
    "标题：网页内的小节题目",
    "这里仍是网页正文。",
    "",
    "### 记录2",
    "标题：编号只属于网页小节",
    "- 列表应当保留",
  ].join("\n");
  const tag = [
    "#历史记录",
    "##记录1",
    "[标题]北城次日天气预报",
    "[网站名称]中国天气网",
    "[网址]weather.example/forecast",
    "[时间]2026-12-22T22:30:00+08:00",
    "[内容]" + body,
    "[情境]浏览情境不属于网页。",
    "[内心]内部想法不属于网页。",
    "",
    "#收藏夹",
    "##收藏1",
    "[标题]远望小区冬季物业通知",
    "[网站名称]远望智慧社区",
    "[网址]property.example/notice",
    "[分类]物业通知",
    "[内容]第一段通知。\n\n### 收藏\n这是通知正文。\n分类：保留这条正文。",
    "[收藏原因]日后查阅。",
  ].join("\n");
  const tagged = parseBoth(tag);
  assert.equal(tagged.history.length, 1);
  assert.equal(tagged.bookmarks.length, 1);
  assert.equal(tagged.history[0].title, "北城次日天气预报");
  assert.equal(tagged.history[0].siteTitle, "中国天气网");
  assert.equal(tagged.history[0].createdAt, "2026-12-22T22:30:00+08:00");
  assert.equal(tagged.history[0].content, body);
  assert.equal(tagged.history[0].context, "浏览情境不属于网页。");
  assert.equal(tagged.history[0].innerThought, "内部想法不属于网页。");
  assert.equal(tagged.bookmarks[0].categoryLabel, "物业通知");
  assert.equal(tagged.bookmarks[0].content, "第一段通知。\n\n### 收藏\n这是通知正文。\n分类：保留这条正文。");
  assert.equal(tagged.bookmarks[0].reason, "日后查阅。");

  const loose = parseBoth([
    "记录1：旧式历史条目",
    "- 名称：古旧泛用名称",
    "- **网页标题**：新城图书馆开放安排",
    "网址：map.example/place",
    "页眉标题：示例地图",
    "访问时间：2026-12-23T08:00:00+08:00",
    "内容：第一段。",
    "",
    "时间：第二段很具体。",
    "标题：小标题也不能覆盖。",
    "当时情境：留在记录附注。",
    "",
    "##收藏1",
    "标题: 新城图书馆收藏",
    "**网站名：** 示例地图",
    "URL: map.example/place/bookmark",
    "分类: 地点",
    "简介: 先查地址。",
    "",
    "原因：这里是正文原因。",
    "收藏原因: 下次直接打开。",
  ].join("\n"));
  assert.equal(loose.history.length, 1);
  assert.equal(loose.bookmarks.length, 1);
  assert.equal(loose.history[0].title, "新城图书馆开放安排");
  assert.equal(loose.history[0].siteTitle, "示例地图");
  assert.equal(loose.history[0].urlLabel, "map.example/place");
  assert.equal(loose.history[0].content, "第一段。\n\n时间：第二段很具体。\n标题：小标题也不能覆盖。");
  assert.equal(loose.history[0].context, "留在记录附注。");
  assert.equal(loose.bookmarks[0].title, "新城图书馆收藏");
  assert.equal(loose.bookmarks[0].urlLabel, "map.example/place/bookmark");
  assert.equal(loose.bookmarks[0].content, "先查地址。\n\n原因：这里是正文原因。");
  assert.equal(loose.bookmarks[0].reason, "下次直接打开。");

  const unnumbered = parseBoth("### 历史记录\n[标题]无编号条目\n[内容]正文。\n\n### 收藏夹\n[标题]无编号收藏\n[内容]收藏正文。");
  assert.equal(unnumbered.history[0].title, "无编号条目");
  assert.equal(unnumbered.bookmarks[0].title, "无编号收藏");
  const missingHeader = parseBoth("[标题]仅一条历史\n[内容]正文。");
  assert.equal(missingHeader.history.length, 1);
  assert.equal(missingHeader.bookmarks.length, 0);

  const mixed = parseBoth([
    "#历史记录", "##记录1", "[标题]近期天气", "[内容]预报正文。",
    "情境：这句出现在网页正文内，不能丢。", "后续天气文字。",
    "[网站名称]中国天气网", "[网址]weather.example/123", "[时间]2026-12-22T07:00:00+08:00",
    "情境：出门前。", "内心：备注。",
    "#收藏夹", "##收藏1", "[标题]天气收藏", "[内容]正文", "收藏原因：长期查阅。",
  ].join("\n"));
  assert.equal(mixed.history[0].siteTitle, "中国天气网");
  assert.equal(mixed.history[0].urlLabel, "weather.example/123");
  assert.equal(mixed.history[0].createdAt, "2026-12-22T07:00:00+08:00");
  assert.equal(mixed.history[0].content, "预报正文。\n情境：这句出现在网页正文内，不能丢。\n后续天气文字。");
  assert.equal(mixed.history[0].context, "出门前。");
  assert.equal(mixed.history[0].innerThought, "备注。");
  assert.equal(mixed.bookmarks[0].content, "正文");
  assert.equal(mixed.bookmarks[0].reason, "长期查阅。");
  const historyFooter = parseBoth("[标题]天气预报\n[内容]正文\n情境：出门前。\n内心：备注。");
  assert.equal(historyFooter.history[0].content, "正文");
  assert.equal(historyFooter.history[0].context, "出门前。");
  assert.equal(historyFooter.history[0].innerThought, "备注。");
  const articleReference = parseBoth("[标题]天气预报\n[内容]正文\n[网址]https://source.example/x");
  assert.equal(articleReference.history[0].content, "正文\n[网址]https://source.example/x");
  assert.equal(articleReference.history[0].urlLabel, "未记录网址");

  const localSubsections = [
    "档案导语。",
    "",
    "### 记录2",
    "标题：这是正文内的小节",
    "作者：北城资料室",
    "第二节资料仍属同一网页。",
    "",
    "## 收藏",
    "标题：这是网页提到的收藏",
    "这不是手机收藏夹的新条目。",
  ].join("\n");
  const sameDepth = parseBoth([
    "#历史记录", "### 记录1", "[标题]铁路旧闻", "[内容]" + localSubsections,
    "### 记录2", "标题：北城站开放记录", "时间：2026-12-22T08:00:00+08:00", "内容：这是另一页记录。",
    "#收藏夹", "## 收藏1", "[标题]老城书法集", "[内容]收藏夹正文。",
  ].join("\n"));
  assert.deepEqual(sameDepth.history.map(row => row.title), ["铁路旧闻", "北城站开放记录"]);
  assert.equal(sameDepth.history[0].content, localSubsections);
  assert.equal(sameDepth.history[1].content, "这是另一页记录。");
  assert.deepEqual(sameDepth.bookmarks.map(row => row.title), ["老城书法集"]);

  const ticks = String.fromCharCode(96).repeat(3);
  const examples = [
    "技术文档示例：",
    ticks + "text",
    "## 记录2",
    "[标题]模板中的测试标题",
    "[网址]docs.example/sample",
    "[内容]仅代码示例。",
    "[情境]这里是演示字段，不是实际浏览情境。",
    ticks,
    "",
    "~~~json",
    '{"history":[{"title":"内嵌 JSON 示例标题"}]}',
    "~~~",
    "示例后的说明。",
  ].join("\n");
  const fenced = parseBoth([
    "<thinking>模型草稿</thinking>",
    "~~~~markdown", "#历史记录", "##记录1", "[标题]如何填写浏览记录",
    "[内容]" + examples, "[情境]查阅技术规格。",
    "##记录2", "[标题]工具格式参考", "[内容]" + ticks + "text",
    "[内心]另一个演示字段。", ticks,
    "[内心]真实角色附注。",
    "~~~~",
  ].join("\n"));
  assert.deepEqual(fenced.history.map(row => row.title), ["如何填写浏览记录", "工具格式参考"]);
  assert.equal(fenced.history[0].content, examples);
  assert.equal(fenced.history[0].context, "查阅技术规格。");
  assert.equal(fenced.history[1].content, [ticks + "text", "[内心]另一个演示字段。", ticks].join("\n"));
  assert.equal(fenced.history[1].innerThought, "真实角色附注。");
  const wrappedJSON = parseBoth(ticks + 'json\n{"history":[{"title":"真实的 JSON 网页","content":"正文"}]}\n' + ticks);
  assert.equal(wrappedJSON.history[0].title, "真实的 JSON 网页");

  const json = parseBoth(JSON.stringify({
    history: [
      {name: "中国军网", pageTitle: "军史资料导读", siteName: "中国军网", content: "主题：军史资料"},
      {title: "博物馆开放安排", pageTitle: "文化资讯网", siteTitle: "文化资讯网"},
      {title: "文化资讯网", pageTitle: "博物馆新展", siteTitle: "文化资讯网"},
      {name: "旧式泛用标题"},
    ],
    bookmarks: [
      {name: "中国天气网", 网页标题: "北城明日天气预报", 网站名称: "中国天气网", content: "第一段。\n\n第二段。"},
      {title: "真正的收藏标题", pageTitle: "不确定的另一个标题"},
    ],
  }));
  assert.equal(json.history[0].title, "军史资料导读");
  assert.equal(json.history[0].siteTitle, "中国军网");
  assert.equal(json.bookmarks[0].title, "北城明日天气预报");
  assert.equal(json.bookmarks[0].siteTitle, "中国天气网");
  assert.equal(json.bookmarks[0].content, "第一段。\n\n第二段。");
  assert.deepEqual(json.history.slice(1).map(row => row.title), ["博物馆开放安排", "博物馆新展", "旧式泛用标题"]);
  assert.equal(json.bookmarks[1].title, "真正的收藏标题");
  console.log("PASS browser single/batch tagged + loose boundaries, body paragraphs/headings/facts, legacy entries, JSON title precedence");
})().catch(error => { console.error(error); process.exitCode = 1; });
