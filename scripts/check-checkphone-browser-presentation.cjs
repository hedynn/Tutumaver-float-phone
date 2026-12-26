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
const phoneBilingual = transpile("lib/checkphone-bilingual-display.ts", "", {"./bilingual-text":bilingual});
const reader = transpile("components/checkphone/checkphone-browser-page.tsx", "\nexport { identifySite, indexSites, SafariWebpage, readReaderTitle, displayBrowserAddress, themes, sites };", {
  "./checkphone-history": {},
  "@/lib/bilingual-text": bilingual, "@/lib/checkphone-bilingual-display":phoneBilingual,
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

// Health metadata uses the same opening-field extraction as other readers.
// Synthetic values exercise presentation without adding new medical advice.
const healthGroups = [
  ["核心病因","紧急处理","日常养护"],["适用症状","推荐方式","禁忌事项"],
  ["问题焦点","护理原则","用药建议"],["急性期（48小时内）","恢复期（48小时后）"],
  ["常见问题","日常护理建议"],["适用人群","建议方式","重点部位"],["常见诱因","典型症状","应急处理"],
  ["急性期 (早期)","康复期（晚期）"]
];
for (const fields of healthGroups) {
  for (const siteTitle of ["丁香医生","知乎健康专栏"]) {
    for (const label of ["","健康科普"]) {
      const body = fields.map((f,i)=>f+"："+("示例字段内容"+i)).join("\n")+"\n\n### 详细说明\n- 保留原有正文。";
      const page = item("健康资料阅读示例","health.example/article",siteTitle,body,label || undefined);
      const html = markup(page);
      assert.match(html,/class="health-facts" aria-label="健康资料"/);
      fields.forEach((f,i)=>{
        assert.ok(html.includes("<dt>"+f+"</dt><dd><span>示例字段内容"+i+"</span></dd>"),f);
        assert.equal((html.match(new RegExp("示例字段内容"+i,"g"))||[]).length,1);
      });
      assert.ok(html.includes("详细说明") && html.includes("保留原有正文。") && html.includes(siteTitle));
      assert.equal(page.content,body);
    }
  }
}
for (const body of ["这是一般的冒号段落：保留原文。", "正文开场。\n\n### 引用病例\n病因：这是后续引用。", "症状说明：一般正文。", "核心病因：段落 | Core reason: paragraph"]) {
  const html = markup(item("健康资料", "health.example/article","健康科普网",body));
  assert.doesNotMatch(html,/class="health-facts"/);
  assert.ok(html.includes(body.split("\n").pop()));
}
const nonHealthFact = markup(item("阅读书单", "books.example/article","阅读刊物","适用人群：普通读者。"));
assert.doesNotMatch(nonHealthFact,/class="health-facts"/);
assert.ok(nonHealthFact.includes("普通读者。"));
console.log("PASS health opening metadata groups and qualified phases, ordinary paragraphs, headings and bilingual content retained");


const excerpt = "这是普通的保留段落。\n包含一行未分类描述。";
assert.match(markup(item("高德地图位置记录", "amap.com/place/index", "高德地图", excerpt)), /<p><span>这是普通的保留段落。\s*包含一行未分类描述。<\/span><\/p>/);
assert.equal(presentation.getCheckPhoneMapHeadline("从老街到音乐厅的换乘路线").section, "路线指引");
assert.equal(presentation.getCheckPhoneMapHeadline("江城 老城区历史与交通变迁").title, "江城 老城区历史与交通变迁");
assert.equal(presentation.splitCheckPhoneMapParagraph("地点：老街；停车场：B1").length, 2);
assert.equal(presentation.splitCheckPhoneMapParagraph("地点：").map(part => part.text).join(""), "地点：");
// An opening-hours label must not become continuation text of the address.
const hoursLabels = ["营业/开放时间","营业／开放时间","营业时间/开放时间","营业时间 / 对外开放时间","营业与开放","营业与开放时间","营业及开放时间","营业和开放时间","营业以及开放时间","开放/营业时间","开放、营业时间","开放时间与营业时间","预约开放时间","通行时间"];
for(const label of hoursLabels) {
  for(const sep of ["\n","；"]) {
    const content = ["地点：示例学院（南门）",label+"：预约车辆开放时段07:00-22:00","入口信息：南门登记。","停车信息：地面停车位。"].join(sep);
    const parts = presentation.splitCheckPhoneMapParagraph(content);
    assert.deepEqual(Array.from(parts,v=>v.kind),["address","hours","entrance","parking"],label);
    assert.equal(parts[1].label,label);
    assert.match(parts[1].text,/^预约车辆开放时段07:00-22:00/);
    assert.ok(!parts[0].text.includes("开放时段"),label);
    const html = markup(item("示例学院访客车辆入校指引","map.example/poi/college","百度地图",content));
    assert.equal((html.match(/class="cp-place-detail"/g)||[]).length,4,label);
    assert.match(html,/<dd><span>示例学院（南门）[；;]?<\/span><\/dd>/);
    assert.match(html,/lucide-clock[\s\S]*预约车辆开放时段07:00-22:00/);
    assert.ok(html.includes("南门登记。") && html.includes("地面停车位。"));
  }
}
assert.equal(presentation.getCheckPhoneMapHeadline("示例学院 营业/开放时间").title,"示例学院");
for(const [label,kind] of [["地址信息","address"],["出入口信息","entrance"],["停车收费","parking"],["停车位信息","parking"],["交通与限行提示","route"]]) {
  assert.equal(presentation.splitCheckPhoneMapParagraph(label+"：保留信息")[0].kind,kind);
}
assert.equal(presentation.splitCheckPhoneMapParagraph("开放空间讨论：这是一段原文。")[0].type,"text");
assert.equal(presentation.splitCheckPhoneMapParagraph("地点：南门。\n开放空间讨论：保留此正文。")[0].text,"南门。\n开放空间讨论：保留此正文。");
console.log("PASS map opening-hour aliases and separate icon rows, ordinary prose unchanged");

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
const reversedTitle={...wrongMap,title:"从东门进去就能找到图书馆。|You can find the library from the east gate."};
const reversedHeading=reader.readReaderTitle(reversedTitle,reader.identifySite(reversedTitle));
assert.equal(reversedHeading.title,"从东门进去就能找到图书馆。");
assert.equal(reversedHeading.translation,"You can find the library from the east gate.");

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

// The saved model output often qualifies a field as 影片类型 rather than
// plain 类型. It belongs next to the film title, not in the review body.
for (const genreLabel of ["类型","题材","影片类型","电影类型","影片题材","电影题材"]) {
  for (const colon of ["："," : "]) {
    const html = markup(item("《测试片》影评","movie.example/review","影评刊物",
      genreLabel+colon+"悬疑动画\n核心看点：独特的光影。\n观影提示：留意声音。\n\n### 情节与解读\n- 原有正文"));
    assert.match(html,/<dt>片名<\/dt><dd><span>测试片<\/span><\/dd><\/div><div><dt>类型<\/dt><dd><span>悬疑动画<\/span>/,genreLabel);
    assert.equal((html.match(/悬疑动画/g)||[]).length,1,genreLabel);
    for(const v of ["核心看点","独特的光影。","观影提示","留意声音。","情节与解读","原有正文"]) assert.ok(html.includes(v));
  }
}
for(const titleLabel of ["片名","影片名","电影名","影片名称","电影名称"]) {
  const html = markup(item("《标题中的旧名称》影评","movie.example/review","影评刊物",
    titleLabel+"：正式名称\n影片类型：剧情\n类型：剧情\n题材：成长\n正文保留。"));
  assert.match(html,/<dt>片名<\/dt><dd><span>正式名称<\/span><\/dd><\/div><div><dt>类型<\/dt><dd><span>剧情 \/ 成长<\/span>/);
  assert.equal((html.match(/<dt>类型<\/dt>/g)||[]).length,1);
  assert.equal((html.match(/<dt>片名<\/dt>/g)||[]).length,1);
  assert.ok(html.includes("正文保留。"));
}
const lateFilmGenre = markup(item("《测试片》影评","movie.example/review","影评刊物","电影评论正文。\n\n### 对其他影片的评论\n影片类型：喜剧"));
assert.ok(lateFilmGenre.includes("影片类型：喜剧") && !lateFilmGenre.includes("<dt>类型</dt>"));
const nonFilmGenre = markup(item("美食餐厅","food.example/menu","食记","影片类型：用于店内放映。"));
assert.ok(nonFilmGenre.includes("影片类型：用于店内放映。") && !nonFilmGenre.includes("movie-facts"));
console.log("PASS movie title/genre qualified aliases, two-column ordering, duplicate facts collapsed and body retained");


// Exercise both actual React layouts, not just the headline helper. Explicit titles
// should survive every renderer; film intentionally has no top heading.
const renderAs = (page, site) => renderToStaticMarkup(React.createElement(reader.SafariWebpage,{item:page,site}));
assert.equal(reader.themes.length,32);
for (const theme of reader.themes) {
  const publisher = "示例日报", subject = "周末专题", note = "保留这一段。";
  const page = item(publisher,"press.example.test/article/weekend",publisher,`主题：${subject}\n\n${note}`);
  const site = {...reader.identifySite(page),theme};
  const html = renderAs(page,site);
  assert.equal(reader.readReaderTitle(page,site).title,subject,theme);
  if (theme === "film") {
    assert.ok(html.includes('aria-label="'+subject+'"') && !html.includes("<h1>"), theme);
  } else {
    assert.ok(html.includes('<h1>'+subject+'</h1>'),theme);
    assert.equal((html.match(/示例日报/g)||[]).length,1,theme+" repeated brand");
    assert.equal((html.match(/周末专题/g)||[]).length,1,theme+" repeated subject");
  }
  assert.ok(html.includes(note),theme);
  assert.equal(page.title,publisher);
  const homepage = {...page,urlLabel:"press.example.test/",content:"网站的首页。"};
  const homeSite = {...reader.identifySite(homepage),theme};
  assert.equal(reader.readReaderTitle(homepage,homeSite).title,publisher,theme+" preserves homepage");
  assert.equal((renderAs(homepage,homeSite).match(/示例日报/g)||[]).length,1,theme+" homepage name shown once");
}
// A homepage H1 can itself be the publisher. Deduplicate the leading field
// without swallowing a different publisher, subsequent prose, or a translation.
const publisherHome=item("小镇日报","journal.example/","小镇日报","站点：小镇日报\n栏目：读者信箱。");
const publisherHtml=p=>renderAs(p,reader.identifySite(p));
assert.equal((publisherHtml(publisherHome).match(/小镇日报/g)||[]).length,1);
assert.ok(publisherHtml(publisherHome).includes("读者信箱。"));
assert.ok(publisherHtml({...publisherHome,content:"站点：另一家日报\n栏目：读者信箱。"}).includes("另一家日报"));
assert.ok(publisherHtml({...publisherHome,content:"读者分享：\n\n正文再次提到小镇日报。"}).includes("正文再次提到小镇日报。"));
const translatedPublisher=publisherHtml({...publisherHome,content:"Site: Town News | 站点：小镇日报"});
assert.ok(translatedPublisher.includes("Town News")&&translatedPublisher.includes("站点：小镇日报"));
const dailyForecast = item("中国天气网","weather.example.test/forecast","中国天气网","地点：江城及北部山麓区\n预报时段：12月23日至26日\n气温：2℃至5℃","天气预报");
const weatherHtml = markup(dailyForecast);
assert.match(weatherHtml,/<h1>江城及北部山麓区天气预报 · 12月23日至26日<\/h1>/);
assert.equal((weatherHtml.match(/中国天气网/g)||[]).length,1);
assert.ok(weatherHtml.includes("2℃至5℃"));
const publicTalk = item("中国军网","mil.example.test/article/123","中国军网","主题：面向中学群体的国防教育讲座\n时间：周三下午","军事资料");
assert.match(markup(publicTalk),/<h1>面向中学群体的国防教育讲座<\/h1>/);
assert.ok(markup(publicTalk).includes("周三下午"));
assert.equal((markup(publicTalk).match(/面向中学群体的国防教育讲座/g)||[]).length,1);
const portal = item("远望智慧社区","building.example.test/portal","","站点：远望物业服务中心业主门户\n服务项目：报修与物业缴费","物业与智能家居");
assert.ok(markup(portal).includes("远望物业服务中心业主门户"));
assert.match(markup(portal),/<h1>远望智慧社区<\/h1>/);
const titled = item("一次旅行的记录","travel.example.test/articles/1","杂志社","主题：行李准备\n\n途中的趣事。","旅行");
assert.equal(reader.readReaderTitle(titled,reader.identifySite(titled)).title,titled.title);
const nested = {...publicTalk,content:"导读段落。\n\n### 专题\n主题：不应替换文章名"};
assert.equal(reader.readReaderTitle(nested,reader.identifySite(nested)).title,nested.title);
const conflicting = {...publicTalk,content:"主题：甲\n主题：乙"};
assert.equal(reader.readReaderTitle(conflicting,reader.identifySite(conflicting)).title,conflicting.title);
const indexRecords = ["甲刊","乙刊",""].map(site=>item("普通记录","same.test/pages/2",site,"正文。"));
const index = reader.indexSites(indexRecords);
assert.equal(index.get(indexRecords[2]).name,"", "ambiguous hosts do not borrow a random publisher");
const scoreCard = content=>markup(item("篮球比赛","sports.example.test/box","赛场",content));
assert.ok(scoreCard("节次 示例队 1 2 3").includes("节次 示例队 1 2 3"));
const incomplete = "甲队 10 : 14 乙队\n\n节次 甲队 1 2 3 4";
assert.ok(scoreCard(incomplete).includes("节次 甲队 1 2 3 4"));
const complete = scoreCard(incomplete+"\n节次 乙队 2 3 4 5\n节次 其他说明");
assert.ok(complete.includes("<dt>节次</dt>") && !complete.includes("节次 甲队") && complete.includes("节次 其他说明"));
console.log("PASS actual reader markup for 32 themes, homepage/article/metadata boundaries, publisher conflicts and partial scores");

const socialTitle = "大家怎么收纳纸质票根？";
const socialBody = "话题：纸质收藏\n回复：18 条\n\n正文还有实用经验。";
const socialPage = item(socialTitle,"forum.example.test/posts/organizing","社区广场",socialBody);
for (const categoryLabel of [undefined, "社区", " 社区 ", "社区广场", socialTitle]) {
  const page = categoryLabel === undefined ? socialPage : item(socialTitle,socialPage.urlLabel,socialPage.siteTitle,socialBody,categoryLabel);
  const html = markup(page);
  assert.match(html,/data-kind="social"/);
  assert.match(html,/<h1>大家怎么收纳纸质票根？<\/h1>/);
  assert.equal((html.match(/社区广场/g)||[]).length,1);
  assert.equal((html.match(/大家怎么收纳纸质票根？/g)||[]).length,1);
  assert.doesNotMatch(html,/class="rf-index"/);
  for (const value of ["纸质收藏","18 条","正文还有实用经验。"]) assert.ok(html.includes(value));
}
const socialBookmark = item(socialTitle,socialPage.urlLabel,socialPage.siteTitle,socialBody,"藏品交流");
assert.match(markup(socialBookmark),/<div class="rf-index">藏品交流<\/div>/);
const socialWithoutBody = markup({...socialPage,content:""});
assert.doesNotMatch(socialWithoutBody,/class="rf-index"/);
assert.ok(socialWithoutBody.includes("这条记录没有保存网页正文。"));
console.log("PASS social reader omits only redundant section labels while retaining distinct categories, topic and replies");

const flowerGuide = item("冬季舞台演出送花花束搭配与颜色礼仪指南","huali.example/guide/stage-bouquet-winter","",
  "花材选择：玫瑰\n包装材质：牛皮纸\n\n### 舞台送花要点\n- 保留礼仪说明。","生活备忘");
const flowerGuideHtml = markup(flowerGuide);
assert.match(flowerGuideHtml,/data-kind="neutral"/);
assert.doesNotMatch(flowerGuideHtml,/data-kind="events"|城市现场|展演日历|rf-source/);
for(const v of ["花材选择","玫瑰","包装材质","牛皮纸","舞台送花要点","保留礼仪说明。","生活备忘"]) assert.ok(flowerGuideHtml.includes(v));
assert.equal(reader.displayBrowserAddress(flowerGuide,reader.identifySite(flowerGuide)),flowerGuide.urlLabel);
console.log("PASS independent flower-guide fallback uses existing neutral layout and preserves original content");


// Social B and the gray fallback use source metadata, never browser history timestamps
// or example copy. Ambiguous duplicates and actual posted replies remain in the body.
assert.match(markup(socialPage), /class="rf-replies"/);
for (const body of ["正文里的回复不应变成数量。", "回复：我更喜欢夹页。", "回复：4 条\n回复：7 条"]) {
  const html=markup({...socialPage,content:body});
  assert.ok(!html.includes('class="rf-replies"'));
  for (const line of body.split("\n")) assert.ok(html.includes(line.split("：").pop()));
}
const neutralTopic=item("记录与整理","notes.example.test/articles/01","生活档案",
  "发布日期：十二月十日\n导语：这是一篇整理记录。\n材料：标签纸\n\n### 第一步\n先写下日期。","手记");
const neutralHtml=renderAs(neutralTopic,{...reader.identifySite(neutralTopic),theme:"neutral"});
for (const marker of ["rf-paper-art","十二月十日","这是一篇整理记录。","标签纸","第一步","先写下日期。","手记"]) assert.ok(neutralHtml.includes(marker));
const noMetadata={...neutralTopic,categoryLabel:"",createdAt:"2099-11-11T11:11:11Z",content:"只有正文。"};
const plain=renderAs(noMetadata,{...reader.identifySite(noMetadata),theme:"neutral"});
assert.ok(plain.includes("只有正文。")&&!plain.includes('class="rf-paper-meta"')&&!plain.includes('class="rf-intro"')&&!plain.includes("2099"));
for(const theme of ["social","neutral"]){
  const bi={...neutralTopic,title:"Field Notes | 长篇笔记",content:"First entry | 第一条记录"};
  const html=renderAs(bi,{...reader.identifySite(bi),theme});
  for(const v of ["Field Notes","长篇笔记","First entry","第一条记录"]) assert.ok(html.includes(v));
}
console.log("PASS chosen social/neutral articles: actual post/reply metadata, fallback, no fabricated fields and bilingual content");

const publicChannel = item("城市采购信息网","supply.test/","城市采购网","站点：城市采购信息网服务动态专栏\n主要栏目：文具采购公告。");
const channelHtml = markup(publicChannel);
assert.ok(channelHtml.includes("<h1>服务动态专栏</h1>") && channelHtml.includes("文具采购公告"));
const nearLabel = {...publicChannel,siteTitle:"城市采购公告网"};
assert.equal(reader.readReaderTitle(nearLabel,reader.identifySite(nearLabel)).title,nearLabel.title);
const rootForecast = {...dailyForecast,urlLabel:"weather.example.test/"};
assert.match(markup(rootForecast),/<h1>中国天气网<\/h1>/);
const foreign = item("The Reading Room | 阅读室","literature.test/issue1","Book Journal","Reading notes | 阅读笔记","文学");
const translated = reader.readReaderTitle(foreign,reader.identifySite(foreign));
assert.equal(translated.title,"The Reading Room"); assert.equal(translated.translation,"阅读室");
const longPage = item("社区中的"+ "漫步".repeat(65),"demo.test/article/1","乡间日报","主题：局部小节");
assert.equal(reader.readReaderTitle(longPage,reader.identifySite(longPage)).title,longPage.title);
const unknownClone = item("训练的十个问题","demo.test/article/1","训练的十个问题","主题：课程第一章");
assert.equal(reader.readReaderTitle(unknownClone,reader.identifySite(unknownClone)).title,unknownClone.title);
const foreignClone = item("The Review","review.test/issues/1","The Review","文章标题：新一期电影访谈\n正文：保留文本");
assert.equal(reader.readReaderTitle(foreignClone,reader.identifySite(foreignClone)).title,"新一期电影访谈");
console.log("PASS named channel on a portal, unresolved near-names, root forecast, bilingual and real headlines");

const clonedLibrary = item("江城图书馆","books.test/a","江城图书馆","正文。","阅读书单");
const unnamedBook = item("春季书单","books.test/b","","正文。","阅读书单");
const independentPress = item("新书速递","books.test/c","北岸出版社","正文。","阅读书单");
const explicitPress = {...independentPress,siteTitle:"",content:"站点：北岸出版社\n活动：阅读周"};
for (const peer of [independentPress,explicitPress]) {
  const records = reader.indexSites([clonedLibrary,unnamedBook,peer]);
  assert.equal(records.get(clonedLibrary).name,"江城图书馆","a display-only publisher guess stays local");
  assert.equal(records.get(unnamedBook).name,"北岸出版社","independent same-host/theme evidence can be reused");
  assert.equal(reader.readReaderTitle(clonedLibrary,records.get(clonedLibrary)).title,"江城图书馆");
}
assert.equal(reader.indexSites([clonedLibrary,unnamedBook]).get(unnamedBook).name,"","a cloned institutional title is never propagated");
assert.equal(reader.indexSites([unnamedBook,independentPress,{...explicitPress,content:"站点：另一个出版社"}]).get(unnamedBook).name,"");
console.log("PASS same-site publisher reuse requires independent non-conflicting source evidence");

const financeHeadline = "市场指数阅读说明：" + "数据口径与历史对照".repeat(10);
const financeMarkup = markup(item(financeHeadline,"finance.example/reading","北岸财经观察",
  "主题：统计方法\n资料范围：通识材料\n保留这条正文。\n\n趋势 样例指数 点 42 36.5 67.25\n\n### 阅读方法\n- 保留原有列表",
  "指数入门"));
assert.match(financeMarkup, /class="finance-masthead"[\s\S]*北岸财经观察/);
assert.match(financeMarkup, /class="finance-hero"[\s\S]*class="finance-category">指数入门/);
assert.ok(financeMarkup.includes("<h1>"+financeHeadline+"</h1>"));
assert.equal((financeMarkup.match(/<h1>/g) || []).length,1);
assert.equal((financeMarkup.match(/class="finance-category"/g) || []).length,1);
assert.match(financeMarkup, /class="finance-details"[\s\S]*主题：[\s\S]*统计方法[\s\S]*资料范围：[\s\S]*通识材料/);
assert.match(financeMarkup, /保留这条正文。[\s\S]*class="finance-trend"[\s\S]*样例指数[\s\S]*aria-label="42 36.5 67.25"/);
assert.match(financeMarkup, /阅读方法[\s\S]*保留原有列表/);
const noFinanceTrend = markup(item("市场概念","finance.example/articles/info","北岸财经观察",
  "趋势 未保存指数 点 不提供数据。\n\n这是没有数据图的财经文章。","金融知识"));
assert.doesNotMatch(noFinanceTrend, /class="finance-trend"/);
assert.match(noFinanceTrend, /趋势 未保存指数 点 不提供数据。[\s\S]*这是没有数据图的财经文章。/);
const clonedFinanceTitle = markup(item("北岸财经网","finance.example/","北岸财经网","站点介绍。","收藏"));
assert.match(clonedFinanceTitle, /class="finance-masthead" aria-hidden="true"/);
assert.equal((clonedFinanceTitle.match(/北岸财经网/g) || []).length,1);
const bilingualFinance = markup(item("Understanding finance | 读懂财经","finance.example/translation","Bilingual Finance",
  "Market excerpt | 市场摘录","金融资料"));
assert.match(bilingualFinance, /<h1>Understanding finance<\/h1><p>读懂财经<\/p>[\s\S]*Market excerpt \| 市场摘录/);
console.log("PASS finance masthead, single title/category, original facts and trend data, missing trend and bilingual content");

// Every saved reader uses the Safari address bar; do not inject the same host
// as an artificial article footer. Real text and genuine source links remain.
for (const theme of reader.themes) {
  for (const category of [undefined, "示例收藏"]) {
    const savedUrl = "https://source.example.test/detail/123?view=reader";
    const body = "正文第一段。\n\n### 原文小节\n- 正文最后一条。";
    const page = Object.freeze(item("文章阅读示例",savedUrl,"示例发布者",body,category));
    const site = {...reader.identifySite(page),theme};
    const html = renderAs(page,site);
    assert.doesNotMatch(html,/rf-source|source\.example\.test/,theme+" no automatic domain at the article bottom");
    assert.ok(html.includes("正文第一段。") && html.includes("原文小节") && html.includes("正文最后一条。"),theme);
    assert.equal(reader.displayBrowserAddress(page,site),savedUrl);
    assert.equal(page.content,body);
    const cited = Object.freeze({...page,content:body+"\n\n资料来源：https://source.example.test/detail/123?view=reader\n另见 https://another.example.test/reference"});
    const citationHtml = renderAs(cited,site);
    assert.equal((citationHtml.match(/source\.example\.test/g)||[]).length,1,theme+" genuine same-domain source kept without duplicate");
    assert.ok(citationHtml.includes("another.example.test/reference"),theme+" independent reference kept");
    assert.doesNotMatch(citationHtml,/rf-source/,theme);
    assert.equal(reader.displayBrowserAddress(cited,site),savedUrl);
  }
}
console.log("PASS all 32 reader themes (history and bookmark), no generated domain footer, address and original citations retained");
