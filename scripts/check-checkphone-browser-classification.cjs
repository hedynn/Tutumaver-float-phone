const assert = require("node:assert/strict");
const fs = require("node:fs"), vm = require("node:vm"), ts = require("typescript"), React = require("react");
function transpile(path, extra = "", imports = {}) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(path, "utf8") + extra, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }}).outputText;
  vm.runInNewContext(js, { exports, URL, console, require: id => {
    if (Object.hasOwn(imports, id)) return imports[id];
    if (["react", "react/jsx-runtime", "lucide-react"].includes(id)) return require(id);
    if (id.startsWith("@/")) return {};
    throw Error("Unexpected import " + id);
  }}, { filename: path });
  return exports;
}
const bilingual = transpile("lib/bilingual-text.ts"), presentation = transpile("lib/checkphone-browser-presentation.ts");
const phoneBilingual = transpile("lib/checkphone-bilingual-display.ts", "", {"./bilingual-text":bilingual});
const reader = transpile("components/checkphone/checkphone-browser-page.tsx", "\nexport { identifySite, displayBrowserAddress };", {
  "./checkphone-history": {}, "@/lib/bilingual-text": bilingual, "@/lib/checkphone-bilingual-display":phoneBilingual, "@/lib/checkphone-browser-presentation": presentation,
});
const item = (title, urlLabel, siteTitle, content, categoryLabel = "") => ({ id:"test", title, urlLabel, siteTitle, content, categoryLabel });
// Every genre gets an independent simple positive, not merely cases seen in the screenshots.
const positive = [
  ["天气预报","weather"],["智能家居","home"],["地铁时刻","transit"],["航班动态","aviation"],
  ["包裹查询","parcel"],["办理居住证","civic"],["房源信息","housing"],["软件工程师招聘","jobs"],
  ["剧院音乐会演出","events"],["书评","books"],["音乐专辑","audio"],["游戏任务攻略","games"],
  ["词条释义","dictionary"],["学术研究论文","research"],["猫咪照护","pets"],["农历节气","calendar"],
  ["路线规划","map"],["电影影评","film"],["军事资料","military"],["身体健康","health"],
  ["老街火锅","food"],["法律法规","law"],["股票基金","finance"],["学校课程","education"],
  ["足球赛事","sports"],["汽车保养","guide"],["微博帖子","social"],["淘宝购物","commerce"],
  ["旅游景点","travel"],["软件技术","technology"],["新闻报道","editorial"],["未知标题","neutral"],
];
for (const [title,want] of positive) assert.equal(reader.identifySite(item(title,"sample.example/article","","普通内容")).theme, want, title);
const conflicts = [
 [item("高强度跳跃后小腿肌群与踝关节热敷浸泡护理指南","未记录网址","","适用人群：舞蹈训练者\n建议方式：温水浸泡与按摩"),"health"],
 [item("舞台演出节目单中“压轴”与“大轴”的规范区分","未记录网址","","核心词条：压轴、大轴\n常见误区：将末场节目统称为压轴"),"dictionary"],
 [item("远望智慧社区","www.yuanwangwy.com","", "站点：物业服务中心业主门户\n服务项目：供暖温控、门禁管理、报修工单及车位地锁控制。"),"home"],
 [item("远望社区论坛","forum.example/posts","论坛","讨论物业、地暖与门禁"),"social"],
 [item("家用空调冬季保养","sample.example/article","","设备指南"),"home"],
 [item("汽车冬季保养","sample.example/article","","更换防冻液"),"guide"],
 [item("中国军网","81.cn/edu/lecture","中国军网","主题：青少年国防教育"),"military"],
 [item("学校课程","school.example/classes","学校","普通课程介绍"),"education"],
 [item("低盐饮食的常见疑问","dxy.cn/article/diet","","常见问题"),"health"],
 [item("低盐饮食的常见疑问","dxy.cn.fake.test/article/diet","","菜谱"),"food"],
 [item("火锅店营业与停车","amap.com/place/hotpot","高德地图","地点：老街"),"map"],
 [item("老街火锅店菜单","food.example/menu","","美食菜单"),"food"],
 [item("音乐厅停车入口与步行路线","sample.example/route","城市地图","停车信息"),"map"],
 [item("音乐厅芭蕾演出","sample.example/events","剧院","节目介绍"),"events"],
 [item("地铁2号线首末班车时刻","sample.example/metro","","线路时刻"),"transit"],
 [item("门锁设置","smart.example/detail","","温控"),"home"],
 [item("大家用什么方法保存纸质票根？","sample.example/article","社区广场","话题：票根整理\n回复：18 条\n我最近把票根按年份装在夹页里。"),"social"],
 [item("社区活动","sample.example/article","社区",""),"neutral"],
 [item("远望智慧社区","sample.example/article","远望社区","物业服务中心业主门户；供暖温控、门禁管理、报修工单"),"home"],
 [item("社区活动","sample.example/article","",""),"neutral"],
 [item("冬季保养","sample.example/article","",""),"neutral"],
 [item("社区活动","sample.example/article","","","社区"),"neutral"],
 [item("冬季保养","sample.example/article","","","冬季保养"),"neutral"],
];
for (const [page,want] of conflicts) assert.equal(reader.identifySite(page).theme,want,JSON.stringify(page));
// An event as the occasion for independent lifestyle advice is not an
// event program. Preserve genuine event listings, analysis and ticketing.
const eventBoundary = [
 [item("冬季舞台演出送花花束搭配与颜色礼仪指南","huali.example/guide/stage-bouquet-winter","","花材选择：示例花材\n包装材质：纸\n### 舞台送花要点\n- 注意礼仪","生活备忘"),"neutral"],
 [item("音乐会观众穿搭指南","style.example/article","","穿搭建议"),"neutral"],
 [item("音乐节观演着装搭配技巧","style.example/article","","生活建议"),"neutral"],
 [item("剧院演出献花礼仪","manual.example/guide","","鲜花选择"),"neutral"],
 [item("演唱会给朋友准备礼物的挑选攻略","manual.example/guide","","建议准备礼物"),"neutral"],
 [item("Opera night bouquet etiquette guide","events.example/articles","","Gift advice"),"neutral"],
 [item("展览花束搭配与颜色礼仪指南","flower.example/article","","包装建议","生活备忘"),"neutral"],
 [item("音乐会观众送花花材购买指南","store.example/product","花店网站","商品价格、购物优惠"),"commerce"],
 [item("秋季花艺展览票务指南","exhibition.example/tickets","美术馆","门票发售"),"events"],
 [item("音乐会观众穿搭礼仪与购票指南","theater.example/tickets","剧院","演出时间"),"events"],
 [item("城市舞剧演出节目单","theater.example/program","城市剧院","节目介绍"),"events"],
 [item("古典芭蕾舞剧六人舞动作解析","chinadance.example/ballet","舞蹈资料","舞剧名称：古典芭蕾\n### 舞段结构\n- 原文"),"events"],
 [item("美术馆鲜花艺术展览介绍","museum.example/events","城市美术馆","展览内容"),"events"],
 [item("鲜花展览观赏指南","museum.example/events","美术馆","参观指引"),"events"],
 [item("花束艺术展览指南","exhibition.example/program","","展览内容"),"events"],
 [item("冬季舞台演出送花花束搭配与颜色礼仪指南","forum.example/posts","社区广场","话题：送花\n回复：16"),"social"],
];
for(const [page,want] of eventBoundary) assert.equal(reader.identifySite(page).theme,want,JSON.stringify(page));
console.log(`PASS event subject vs independent accessory/advice classification: ${eventBoundary.length} cases`);

const legacyRecall={id:"history-simulation:2026-11-20:h1",title:"肌群热敷护理指南",urlLabel:"未记录网址",content:""};
assert.equal(reader.displayBrowserAddress(legacyRecall,reader.identifySite(legacyRecall)),"health.example");
assert.equal(legacyRecall.urlLabel,"未记录网址","display must not mutate old stored data");
const normal = {...legacyRecall,id:"ordinary-history"};
assert.equal(reader.displayBrowserAddress(normal,reader.identifySite(normal)),"未记录网址");
const restored={...legacyRecall,urlLabel:"sportsclinic.example/recovery"};
assert.equal(reader.displayBrowserAddress(restored,reader.identifySite(restored)),restored.urlLabel);
console.log(`PASS browser classification: ${positive.length} independent themes and ${conflicts.length} source/context conflicts`);
