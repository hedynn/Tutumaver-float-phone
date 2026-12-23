const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

function transpile(path, extra = "", extraImports = {}) {
  const exports = {};
  const compiled = ts.transpileModule(fs.readFileSync(path, "utf8") + extra, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(compiled, {
    exports, URL, console, require: id => {
      if (Object.hasOwn(extraImports, id)) return extraImports[id];
      if (["react", "react/jsx-runtime", "lucide-react"].includes(id)) return require(id);
      if (id === "@/components/checkphone/checkphone-bilingual-text") return { CheckPhoneBilingualText: ({ text }) => React.createElement("span", null, text) };
      if (id.startsWith("@/")) return {}; // App shell, persistence, and requests are not invoked by the saved-reader view.
      throw Error("Unexpected import " + id);
    },
  }, { filename: path });
  return exports;
}

const bilingual = transpile("lib/bilingual-text.ts");
const presentation = transpile("lib/checkphone-browser-presentation.ts");
const reader = transpile("components/checkphone/checkphone-browser-page.tsx", "\nexport { identifySite, SafariWebpage, readReaderTitle };", {
  "./checkphone-history": {},
  "@/lib/bilingual-text": bilingual,
  "@/lib/checkphone-browser-presentation": presentation,
});
const item = (title, urlLabel, siteTitle, content, categoryLabel) => ({
  id: "demo", title, urlLabel, siteTitle, content, ...(categoryLabel ? { categoryLabel } : { createdAt: "2026-12-18T11:00:00Z" }),
});
const mainTitle = "江城老街火锅店 营业时间 周边停车场位置";
const mapContent = [
  "地点：江城老街南段88号（老街火锅总店）",
  "营业时间：11:00 - 23:30",
  "入口信息：主门位于老街步行街石牌坊东侧，步行约60米；",
  "二楼雅间由大堂右侧木质楼梯直上。",
  "停车信息：",
  "车辆由老街后巷单行道驶入“老街文化院地下停车场”B1层，预留车位靠近东侧客梯口。",
  "",
  "### 交通与限行提示",
  "- 周五晚17:30至20:00老街南口设为单行管制。",
].join("\n");
const pmsTitle = "女孩子生理期前总想吃冷饮甜食怎么办 饮食注意事项";
const cases = [
  [item(pmsTitle, "dxy.cn/article/pms-diet-care", "丁香医生", "常见问题：经前期偏爱甜食。", "美食餐饮"), "health"],
  [item("胃酸反流期间的饮食建议", "clinic.example.com/article/diet", "", ""), "health"],
  [item("低盐饮食的常见疑问", "www.dxy.cn/article/diet", "", ""), "health"],
  [item("低盐饮食的常见疑问", "dxy.cn.fake.test/article/diet", "", ""), "food"],
  [item(mainTitle, "amap.com/place/jiangcheng-oldstreet-hotpot", "高德地图", mapContent), "map"],
  [item("剧院北门停车入口与步行路线", "example.test/path", "城市地图", "", "地点与路线"), "map"],
  [item("地铁口到剧院停车入口", "example.test/path", "", ""), "map"],
  [item("停车入口与步行路线", "example.test/path", "", ""), "map"],
  [item("地铁2号线首末班车时刻", "example.test/path", "", ""), "transit"],
  [item("老街火锅店菜单与蘸料", "example.test/path", "", ""), "food"],
  [item("职业发展怎么走", "example.test/path", "", ""), "neutral"],
  [item("汽车常见故障症状", "auto.example.test/path", "", ""), "guide"],
];
for (const [page, theme] of cases) assert.equal(reader.identifySite(page).theme, theme, page.title);

const markup = page => renderToStaticMarkup(React.createElement(reader.SafariWebpage, { item: page, site: reader.identifySite(page) }));
const mapMarkup = markup(cases[4][0]);
assert.match(mapMarkup, /<h1>江城老街火锅店<\/h1>/);
assert.match(mapMarkup, /<p class="cp-place-subtitle">营业时间 · 周边停车场位置<\/p>/);
assert.match(mapMarkup, /地点详情/);
assert.equal((mapMarkup.match(/class="cp-place-detail"/g) || []).length, 4);
assert.equal((mapMarkup.match(/\blucide-map-pin\b/g) || []).length, 1);
assert.match(mapMarkup, /<dd><span>主门位于老街步行街石牌坊东侧，步行约60米；\s*二楼雅间由大堂右侧木质楼梯直上。<\/span><\/dd>/);
assert.match(mapMarkup, /停车信息<\/dt><dd><span>车辆由老街后巷/);
assert.match(mapMarkup, /<h2><span>交通与限行提示<\/span><\/h2><ul>/);
assert.match(mapMarkup, /单行管制/);

const healthMarkup = markup(cases[0][0]);
assert.match(healthMarkup, /class="health"/);
assert.match(healthMarkup, /<h1>女孩子生理期前总想吃冷饮甜食怎么办 饮食注意事项<\/h1>/);
assert.match(healthMarkup, /读者提问/);
assert.doesNotMatch(healthMarkup, /美食餐饮|<div class="illustration"/);

const excerpt = "这是普通的保留段落。\n包含一行未分类描述。";
assert.match(markup(item("高德地图位置记录", "amap.com/place/index", "高德地图", excerpt)), /<p><span>这是普通的保留段落。\s*包含一行未分类描述。<\/span><\/p>/);
assert.equal(presentation.getCheckPhoneMapHeadline("从老街到音乐厅的换乘路线").section, "路线指引");
assert.equal(presentation.getCheckPhoneMapHeadline("江城 老城区历史与交通变迁").title, "江城 老城区历史与交通变迁");
assert.equal(presentation.splitCheckPhoneMapParagraph("地点：老街；停车场：B1").length, 2);
assert.equal(presentation.splitCheckPhoneMapParagraph("地点：").map(part => part.text).join(""), "地点：");
// New-vs-old screenshot shapes: both classify correctly, but the new record
// put the publisher in its title while the body still has its real subject.
const wrongMap = item("高德地图", "amap.com/place/school", "高德地图",
  "地点：新城图书馆（东门）\n营业与开放：周一至周五 08:00 - 18:00\n入口信息：从东门进入。\n停车信息：地下一层。");
const wrongHealth = item("丁香医生", "dxy.com/article/question", "丁香医生",
  "常见问题：换季时为什么容易打喷嚏？\n护理建议：此处为示例正文。");
const otherHealth = item("示例健康中心", "health.example/article/question", "示例健康中心",
  "常见问题：换季时如何保持良好睡眠？\n护理建议：此处为示例正文。");
for (const [page, brand, expected] of [
  [wrongMap, "高德地图", "新城图书馆（东门）"],
  [wrongHealth, "丁香医生", "换季时为什么容易打喷嚏？"],
  [otherHealth, "示例健康中心", "换季时如何保持良好睡眠？"],
]) {
  const html = markup(page);
  assert.match(html, new RegExp("<h1>" + expected.replace(/[？?]/g, "[？?]") + "</h1>"));
  assert.ok(html.includes(brand));
  assert.equal(page.title, brand, "saved record is not rewritten");
}
assert.equal((markup(wrongMap).match(/class="cp-place-detail"/g) || []).length, 4);
assert.match(markup(wrongHealth), /读者提问/);
assert.match(markup(wrongHealth), /健康解答/);
for (const text of ["地点：东门；营业与开放：周一", "地点：东门\\n营业与开放：周一", "地点: 东门\n营业与开放: 周一"]) {
  assert.match(markup({...wrongMap, content:text}), /<h1>东门<\/h1>/);
}
for (const content of ["地点：Library | 图书馆", "地点：第一处\n地点：第二处"]) {
  const page={...wrongMap,content};
  assert.equal(reader.readReaderTitle(page,reader.identifySite(page)).title,"高德地图");
}
const bilingualHeading={...wrongMap,title:"A map | 高德地图"};
assert.equal(reader.readReaderTitle(bilingualHeading,reader.identifySite(bilingualHeading)).translation,"高德地图");

const duplicatedRealTitle = item("换季健康护理指南", "dxy.com/article/guide", "换季健康护理指南", "常见问题：如何保持舒适？");
assert.match(markup(duplicatedRealTitle), /<h1>换季健康护理指南<\/h1>/);
const homepage = item("丁香医生", "dxy.com", "丁香医生", "常见问题：如何联系我们？");
assert.match(markup(homepage), /<h1>丁香医生<\/h1>/);
assert.equal(presentation.recoverCheckPhoneBrowserHeadline("已有真实标题", "丁香医生", "health", wrongHealth.content, "/article/question"), "已有真实标题");
assert.equal(presentation.recoverCheckPhoneBrowserHeadline("高德地图停车指南", "高德地图", "map", wrongMap.content, "/place/school"), "高德地图停车指南");
console.log("PASS saved Check Phone map and medical reader, collision classification, place details and content retention");

const foodMenu = markup(item("老街火锅店菜单", "food.example/menu", "食记",
  "这家店供应清汤和红汤。\n\n### 菜单\n- 牛肉：下锅轻涮。\n- 虾滑：适合清汤。"));
assert.match(foodMenu, /<ul class="food-menu">/);
assert.match(foodMenu, /<strong><span>牛肉<\/span><\/strong><span><span>下锅轻涮。/);
const foodCover = html => html.match(/<img src="(\/checkphone-reader-food-(?:bread|breakfast)\.webp)"/)?.[1];
assert.ok(foodCover(foodMenu));
const expectedFoodCredits = new Map([
  ["/checkphone-reader-food-bread.webp", ["Beyza Yalçın", "30876251"]],
  ["/checkphone-reader-food-breakfast.webp", ["Daniela Constantini", "5591699"]],
]);
const coverCount = new Map();
for (let i = 0; i < 128; i++) {
  const page = { ...item("老街火锅店菜单", "food.example/menu", "食记", "这家店供应清汤和红汤。", i % 2 ? "美食餐饮" : undefined), id: `food-${i}` };
  const html = markup(page);
  const src = foodCover(html);
  assert.equal(src, foodCover(markup({ ...page }))); // Reopening a persisted history item or bookmark.
  assert.equal((html.match(/class="editorial-cover editorial-cover--food"/g) || []).length, 1);
  assert.ok(expectedFoodCredits.has(src), "Food pages only use the two chosen local photos");
  const [author, assetId] = expectedFoodCredits.get(src);
  assert.ok(html.includes(author) && html.includes(`${assetId}/`));
  coverCount.set(src, (coverCount.get(src) || 0) + 1);
}
assert.equal(coverCount.size, 2);
for (const [src, count] of coverCount) {
  assert.ok(count >= 32 && count <= 96, `cover distribution: ${src} = ${count}`);
  assert.ok(fs.statSync(`public${src}`).size > 0);
}
assert.equal(foodCover(healthMarkup), undefined);

const recipe = markup(item("葱油拌面菜谱", "food.example/recipe", "食记",
  "先把葱油熬好。\n\n### 食材\n- 面条：一人份\n\n### 做法\n- 小火煎葱。\n- 趁热拌面。"));
assert.match(recipe, /<ol class="food-steps"><li><span>小火煎葱。/);
assert.match(recipe, /一人份/);
assert.ok(foodCover(recipe));

const reviewWithDetails = markup(item("《测试影片》电影评论", "movie.example/review", "影评刊物",
  "片长：90分钟\n类型：动画\n片名：正式片名\n这是一段开场，不是影片资料。\n\n### 主题\n正文段落。"));
assert.match(reviewWithDetails, /<dl class="movie-facts"/);
assert.match(reviewWithDetails, /90分钟/);
assert.match(reviewWithDetails, /正式片名/);
assert.ok(reviewWithDetails.indexOf("<dt>片名</dt>") < reviewWithDetails.indexOf("<dt>类型</dt>"));
assert.ok(reviewWithDetails.indexOf("<dt>类型</dt>") < reviewWithDetails.indexOf("<dt>片长</dt>"));
assert.match(reviewWithDetails, /这是一段开场，不是影片资料。/);
assert.match(reviewWithDetails, /src="\/checkphone-reader-film-projector.webp"/);
const reviewWithoutDetails = markup(item("《另一部影片》影评", "movie.example/review", "影评刊物", "这篇只保存了评论正文。"));
assert.match(reviewWithoutDetails, /<dt>片名<\/dt><dd><span>另一部影片<\/span>/);
assert.doesNotMatch(reviewWithoutDetails, /<dt>类型<\/dt>/);
for (const page of [reviewWithDetails,reviewWithoutDetails]) {
  assert.doesNotMatch(page, /<h1>|class="movie-mast"/);
  assert.ok(page.indexOf("editorial-cover--film") < page.indexOf("movie-facts"));
  assert.ok(page.indexOf("movie-facts") < page.indexOf("editorial-body"));
}
assert.match(reviewWithoutDetails, /src="\/checkphone-reader-film-projector.webp"/);
assert.match(reviewWithoutDetails, /这篇只保存了评论正文。/);
assert.match(reviewWithoutDetails, /sN_joP-Y4kI/);
assert.match(reviewWithoutDetails, /Declan Sun/);
assert.ok(fs.statSync("public/checkphone-reader-film-projector.webp").size > 0);
console.log("PASS saved food menu and recipe structures, film data and category cover reuse");
