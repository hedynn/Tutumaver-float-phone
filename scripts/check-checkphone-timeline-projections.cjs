// Test the actual view projections with immutable, synthetic archives.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const { JSDOM } = require("jsdom");
const dom = new JSDOM("<div id='root'></div>", { url: "https://fixture.invalid" });
for (const key of ["window", "document", "HTMLElement", "Event"]) global[key] = dom.window[key] || dom.window;
global.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = require("react-dom/client");
const { act } = React;

function loadSource(source, inject = {}) {
  const m = { exports: {} };
  const js = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  new Function("require", "module", "exports", js)(key => key in inject ? inject[key] : require(key), m, m.exports);
  return m.exports;
}
const date = loadSource(fs.readFileSync("lib/checkphone-record-date.ts", "utf8"));
const bilingual = loadSource(fs.readFileSync("lib/bilingual-text.ts", "utf8"));
const phoneBilingual = loadSource(fs.readFileSync("lib/checkphone-bilingual-display.ts", "utf8"),{"./bilingual-text":bilingual});
const historical = {checkPhoneHistoricalDayFromId:date.checkPhoneHistoricalDayFromId};
const reference = new Date(2026, 11, 24, 1, 32).toISOString();
const recalled = "history-simulation:2026-12-10:recalled";
const old = "history-simulation:2026-12-01:old";
const recent = "recent";
const ids = [recent, old, recalled];
const ordered = [recent, recalled, old];
const own = { id: "fixture", name: "角色" };

function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const inject = {
  "@/lib/checkphone-record-date": date,
  "@/lib/checkphone-historical-run": historical,
  "@/lib/checkphone-refresh-tracker": { useCheckPhoneRefresh: () => [false, () => {}] },
  "@/lib/checkphone-relative-time": { formatCheckPhoneRelativeTime: value => value },
  "@/lib/bilingual-text": bilingual,
  "@/lib/checkphone-bilingual-display": phoneBilingual,
  "@/components/checkphone/checkphone-bilingual-text": { CheckPhoneBilingualText: ({ text }) => text },
  "@/components/checkphone/checkphone-debug-error-card": {},
  "@/components/ui": {},
  "@/lib/checkphone-engine": {},
  "./checkphone-avatar": { CheckPhoneAvatarImage: ({fallback}) => fallback || null },
  "./checkphone-history": { usePhoneHistory: () => ({ row: (_, row, node) => React.cloneElement(node, { "data-list-item": row.id }), card: (_, row, node) => React.cloneElement(node, { "data-list-item": row.id }), hold: () => ({}), panel: null }) },
};

async function render(app, page, payload, check) {
  const snapshot = deepFreeze({ id: `fixture:${app}`, characterId: own.id, appId: app, payload, updatedAt: reference, generatedAt: reference });
  const original = JSON.stringify(snapshot);
  const View = loadSource(fs.readFileSync(`components/checkphone/checkphone-${app}-page.tsx`, "utf8"), {
    ...inject, "@/lib/checkphone-storage": {
      loadPhoneSnapshot: async () => snapshot, savePhoneSnapshot: () => assert.fail("unexpected snapshot write"),
    },
  })[page];
  const root = createRoot(document.getElementById("root"));
  await act(async () => root.render(React.createElement(View, { character: own, onBack: () => {} })));
  try { check(); }
  finally { act(() => root.unmount()); }
  assert.equal(JSON.stringify(snapshot), original);
}
const all = selector => [...document.querySelectorAll(selector)];
const records = selector => all(selector).map(row => row.dataset.listItem);
const click = selector => act(() => document.querySelector(selector).click());
const buttonByText = label => all("button").find(button => button.textContent.trim() === label);

function localFunctions(app, names) {
  const path = `components/checkphone/checkphone-${app}-page.tsx`;
  const source = ts.createSourceFile(path, fs.readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const body = names.map(name => {
    const node = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert(node, name);
    return node.getText(source);
  }).join("\n");
  return loadSource(`
    import {checkPhoneRecordDate,sortCheckPhoneRecords,checkPhoneHistoricalDisplayDay} from "date";
    import {checkPhoneHistoricalDayFromId} from "historical";
    ${body}\nexport {${names.join(",")}};`, { date, historical });
}

(async () => {
  await render("email", "CheckPhoneEmailPage", {
    emails: ids.map((id, index) => ({
      id, senderName: index===2?"《现代期刊专题与非常长的发件人栏目》编辑部":"发件人", subject: "正文中的10月1日不能决定排序", senderAddress: "sender@fixture.invalid",
      preview: "预览", body: "正文", recipientLabel: "我", timeLabel: index ? "12月23日 23:59" : "12月20日 22:10",
    })),
  }, () => {
    assert.deepEqual(records(".cp-email-item"), ordered);
    assert.equal(all(".cp-email-item-time")[1].textContent, "12月10日");
    const longSender=all(".cp-email-item-header")[1];
    assert.equal(longSender.querySelector(".cp-email-item-sender-name").textContent,"《现代期刊专题与非常长的发件人栏目》编辑部");
    assert.equal(longSender.querySelector(".cp-email-item-time").textContent,"12月10日");
    assert.equal(longSender.closest(".cp-email-item").querySelector(".cp-email-item-avatar").textContent,"现");
    const css=fs.readFileSync("styles/checkphone.css","utf8");
    const rule=selector=>css.match(new RegExp("(?:^|\\n)\\."+selector+"\\s*\\{([^}]+)\\}"))?.[1]||"";
    assert.match(rule("cp-email-item-header"),/gap:\s*8px/);
    assert.match(rule("cp-email-item-sender"),/min-width:\s*0/);
    assert.match(rule("cp-email-item-sender-name"),/text-overflow:\s*ellipsis/);
    assert.match(rule("cp-email-item-time"),/flex:\s*0 0 auto/);

    click(`[data-list-item="${recalled}"]`);
    assert.equal(document.querySelector(".cp-email-detail-time").textContent, "12月10日");
    assert.equal(document.querySelector(".cp-email-detail-sender-row .cp-email-item-avatar").textContent,"现");
  });
  await render("email","CheckPhoneEmailPage",{
    emails:[{id:old,historicalContinuityInvalidated:true,timeLabel:"2026-12-23",senderName:"更晚的真实日期",senderAddress:"sender@fixture.invalid",subject:"当前邮件",preview:"预览",body:"正文",recipientLabel:"我"},
      {id:recent,timeLabel:"2026-12-20",senderName:"更早",senderAddress:"sender@fixture.invalid",subject:"旧邮件",preview:"预览",body:"正文",recipientLabel:"我"}],
  },()=>{
    assert.deepEqual(records(".cp-email-item"),[old,recent]);
    assert.equal(all(".cp-email-item-time")[0].textContent,"12月23日");
    click(`[data-list-item="${old}"]`);
    assert.equal(document.querySelector(".cp-email-detail-time").textContent,"12月23日");
  });
  await render("photos", "CheckPhonePhotosPage", {
    featuredPhotoId: old,
    albums: [{ id: "album", title: "相簿", coverPhotoId: old, count: 3, updatedLabel: "2026-12-20", moodLabel: "" }],
    photos: ids.map((id, index) => ({
      id, albumId: "album", title: "照片" + index, description: "正文不影响时间", previewIcon: "", tone: "silver",
      shotAtLabel: index ? "2026-12-24" : "12月20日 08:10",
    })),
  }, () => {
    assert.deepEqual(records(".cp-photo-library-grid [data-list-item]"), ordered);
    click(`[data-list-item="${recalled}"]`);
    assert.equal(document.querySelector(".cp-photo-detail-kicker").textContent, "12月10日");
    click('button[aria-label="返回"]');
    act(() => buttonByText("精选").click());
    assert.equal(document.querySelector(".cp-photo-feature-caption span").textContent, "12月1日");
    act(() => buttonByText("相簿").click());
    click('[data-list-item="album"]');
    assert.deepEqual(records(".cp-photo-library-grid [data-list-item]"), ordered);
  });
  await render("reading", "CheckPhoneReadingPage", {
    currentBooks: [], libraryBooks: [], highlights: [], profile: { status: "", updatedLabel: "" },
    notes: ids.map((id, index) => ({ id, title: "笔记" + index, body: "内容", bookId: "book", updatedLabel: index ? "2026-12-24" : "12月20日 08:10" })),
  }, () => {
    act(() => buttonByText("笔记").click());
    assert.deepEqual(records(".cp-reading-note-card"), ordered);
    assert.equal(all(".cp-reading-note-card em")[1].textContent, "12月10日");
  });

  const localInstant = new Date(2026, 11, 10, 23, 30).toISOString();
  const socialRows = ids.map(id => ({ id, createdAt: localInstant, body: "内容 " + id }));
  await render("reddit", "CheckPhoneRedditPage", {
    profile: { name: "角色", handle: "fixture", bio: "", postKarma: 0, commentKarma: 0, cakeDay: localInstant },
    posts: socialRows, comments: socialRows,
  }, () => {
    assert.deepEqual(records(".cp-reddit-feed-card"), ordered);
    act(() => buttonByText("Comments").click());
    assert.deepEqual(all(".cp-reddit-comment-card").map(row => ids.find(id => row.textContent.includes("内容 " + id))), ordered);
  });
  await render("instagram", "CheckPhoneInstagramPage", {
    profile: { name: "角色", username: "fixture", bio: "", followingCount: 0, followerCount: 0 },
    posts: socialRows.map(post => ({ ...post, imageDescription: "照片", caption: "内容", comments: [] })),
    highlights: [{ id: "h2", title: "手动精选2" }, { id: "h1", title: "手动精选1" }],
  }, () => {
    assert.deepEqual(records(".cp-instagram-tile"), ordered);
    assert.deepEqual(records(".cp-instagram-highlight-item"), ["h2", "h1"]);
  });

  const youtube = localFunctions("youtube", ["youtubeDateOrder", "formatYoutubeDateHeading", "getYoutubeVideos", "groupVideosByDate"]);
  const movies = deepFreeze([
    { id: old, createdAt: localInstant }, { id: recalled, createdAt: "2026-12-09T00:00Z" }, { id: recent, createdAt: localInstant },
  ]);
  const { watchHistory, watchLater, likedVideos } = youtube.getYoutubeVideos({ watchHistory: movies, watchLater: movies, likedVideos: movies });
  assert.deepEqual(watchHistory.map(video => video.id), ordered);
  for (const playlist of [watchLater, likedVideos]) assert.deepEqual(playlist.map(video => video.id), [old, recalled, recent]);
  const groups = youtube.groupVideosByDate(watchHistory);
  assert.deepEqual(groups.map(group => group.label), ["December 10, 2026", "December 1, 2026"]);
  assert.deepEqual(groups[0].videos.map(video => video.id), [recent, recalled]);

  for (const [app, fn, key, tab, preservedKey, preservedTab] of [
    ["bilibili", "getEntries", "watchHistory", "history", "favorites", "favorites"],
    ["steam", "getTabEntries", "recentlyPlayed", "recent", "wishlist", "wishlist"],
    ["douyin", "getTabVideos", "works", "works", "likedVideos", "liked"],
  ]) {
    const proj = localFunctions(app, [fn])[fn];
    const assertIds = (result, expected) => assert.deepEqual(result.map(item => item.id), expected);
    const rows = deepFreeze(movies.map(row => ({ ...row, lastPlayedAt: row.createdAt })));
    assertIds(proj({ [key]: rows }, tab), ordered);
    assertIds(proj({ [preservedKey]: rows }, preservedTab), [old, recalled, recent]);
  }

  const xhs = localFunctions("xiaohongshu", ["makeXiaohongshuNoteTimeLabel"]).makeXiaohongshuNoteTimeLabel;
  assert.equal(xhs({ id: "history-period:2026-11-29:2026-12-01:note" }), "回忆 · 2026年11月29日 至 12月1日");
  assert.equal(xhs({ id: "history-period:2026-11-31:2026-12-01:bad" }), "回忆");

  console.log("PASS immutable email, photos, reading, Reddit and Instagram pages; YouTube day grouping; Bilibili, Steam, Douyin and XHS timelines; curated order preserved");
})().catch(error => { console.error(error); process.exitCode = 1; });
