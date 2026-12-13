const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");

function load(name) {
    const code = ts.transpileModule(fs.readFileSync("lib/" + name + ".ts", "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const exports = {};
    vm.runInNewContext(code, { exports, require: id => load(id.slice(2)) });
    return exports;
}
const { apiLogSource, logAppLabels } = load("api-log-source");
const classify = (characterName, data = {}) => apiLogSource({characterName, messages: [], ...data});
const message = (content, role = "system", marker) => ({messages: [{role, content, marker}]});

for (const kind of ["历史补总结", "手动核心记忆", "自动记忆总结", "自动核心记忆", "手动选择提炼"]) {
    const expected = classify(kind + "·程野");
    assert.equal(expected.label, kind + " · 程野");
    assert.equal(expected.group, "记忆");
    assert.notEqual(classify(kind + "·温蕴秋").key, expected.key);
    assert.equal(classify(kind).label, kind);
    for (const suffix of ["·本轮1组（80事件）", "·本轮2组", "·12条/100估算Token", "·7事件/123估算Token"]) {
        for (const appId of [undefined, "memory"]) {
            const result = classify(kind + "·程野" + suffix, {appId});
            assert.equal(result.key, expected.key);
            assert.equal(result.title, "记忆 · " + kind + " · 程野");
        }
    }
}
assert.equal(classify("手动核心记忆·安·李·本轮2组").label,"手动核心记忆 · 安·李");
for (const suffix of ["·分段1/3", "·合并2", "·最终合并"]) {
    assert.equal(classify("群聊线下整场总结·朋友" + suffix).label, "群聊线下整场总结 · 朋友");
    assert.equal(classify("群聊线下整场总结" + suffix).label, "群聊线下整场总结");
    assert.equal(classify("单人线下整场总结" + suffix, message("使用实际姓名、第三人称：程野、用户。")).key,
        classify("单人线下整场总结·程野").key);
}
for (const [action, marker] of [["post","moments_trigger"],["comment","moments_post_data"],["reply","moments_reply_data"]]) {
    const current = classify("程野", {appId:"moments",momentAction:action});
    assert.equal(current.group, "朋友圈");
    assert.equal(classify("程野", message("", "user", marker)).key, current.key);
    assert.equal(classify("程野", message("<moments_" + action + "_instruction>")).key, current.key);
}
assert.equal(classify("NPC-for-程野").label, "NPC-for-程野");
assert.equal(classify("程野", message("<朋友圈界面快照>\n发帖人：程野\n正文：你好\n</朋友圈界面快照>", "user")).group, "朋友圈");
for (const [name, id] of [["日记:程野","diary"],["Lysn:程野","lysn"],["Weverse Live:程野","weverse"],
    ["小红书NPC互动","xiaohongshu"],["在场主持人","interview_magazine"],["阅读对话:程野","reading"],
    ["日历批量:程野","calendar"],["购物App","shopping"],["Theqoo 选题与资料检索","theqoo"]]) {
    assert.equal(classify(name).key, classify("",{appId:id}).key, name);
}
assert.equal(classify("程野",message("<checkphone_chat_instruction>")).label,"查手机");
assert.equal(classify("程野",message("<chat_offline_format>")).group,"线下聊天");
assert.equal(classify("程野",message("<moments_comment_instruction>","user")).group,"未区分");
assert.equal(classify("程野",{appId:"chat",...message("<moments_comment_instruction>")}).group,"线上聊天");
assert.equal(classify("程野").group,"未区分");
assert.equal(new Set(logAppLabels).size,logAppLabels.length);
for (const [appId, label] of Object.entries({
    ytb:"YouTube", youtube:"YouTube", twitter:"X", x:"X", diary:"iCity", icity:"iCity",
    netflix:"Netflix", novel:"NovelNow", weverse:"Weverse", lysn:"Lysn", theqoo:"Theqoo",
    shopping_search:"购物", game:"游戏", xiaohongshu:"小红书", vn:"漫卷",
})) {
    const item = classify("甲", {appId, source:"chat"});
    assert.equal(item.label,label);
    assert.equal(item.title,"应用 · " + label + " · 甲");
    assert.equal(item.group,"应用");
    assert.ok(logAppLabels.includes(label));
    assert.equal(item.key,classify("乙",{appId,source:"background"}).key);
}
for (const [legacy,appId] of [["油管","ytb"],["Youtube","ytb"],["推特","twitter"],["Netflix观影总结·甲","netflix"],
    ["手记互动","diary"],["iCity浏览","diary"],["NovelNow","novel"]]) {
    assert.equal(classify(legacy).key,classify("",{appId}).key);
}
assert.equal(classify("频道",message("这是虚构手机里的 YouTube 文字视频与直播平台。")).label,"YouTube");
assert.equal(classify("",{appId:"content_translation",...message("忠实翻译 texts 数组到日语，语言不明时根据 reference 逐项判断目标语言。")}).label,"YouTube");
assert.equal(classify("",{appId:"content_translation",...message("将 texts 数组逐项忠实翻译为韩语。保留人名、语气、段落、换行与标点；不添加情节。")}).label,"NovelNow");
assert.equal(classify("",{appId:"content_translation"}).label,"内容翻译");
assert.equal(classify("甲",{appId:"checkphone_youtube"}).title,"应用 · 查手机 · 甲");
assert.notEqual(classify("甲",{appId:"custom_app"}).key,classify("乙",{appId:"custom_app"}).key);
for (const [name, data, label] of [
    ["甲", {appId:"dwelling",source:"chat"}, "栖所 · 甲"],
    ["日记:甲", {}, "iCity · 甲"], ["日记翻译:乙", {appId:"diary"}, "iCity · 乙"],
    ["Weverse Live:安·李", {}, "Weverse · 安·李"], ["Lysn:Alex", {}, "Lysn · Alex"],
    ["小红书合并回复", {}, "小红书"], ["Youtube", {}, "YouTube"], ["iCity浏览", {}, "iCity"],
    ["韩网论坛选题与资料检索", {appId:"theqoo",source:"background"}, "Theqoo"],
    ["甲", {appId:"wallet_living"}, "钱包 · 甲"], ["甲", {appId:"adventure"}, "冒险 · 甲"],
    ["adventure:dmResolve", {}, "冒险 · DM"], ["adventure:dmScene", {appId:"adventure"}, "冒险 · DM"],
    ["Netflix观影总结·甲", {}, "Netflix · 甲"], ["自制相册", {appId:"custom_app"}, "自制相册"],
]) assert.equal(classify(name,data).title,"应用 · " + label);
const phone = classify("甲", {appId:"checkphone_assets"});
const wallet = classify("", {appId:"wallet_living"});
assert.equal(phone.title,"应用 · 查手机 · 甲");
assert.equal(wallet.title,"应用 · 钱包");
assert.notEqual(phone.key,wallet.key);
for (const word of ["虚拟","虚构"]) {
    assert.equal(classify("",message("为"+word+"手机账户生成自然生活流水。")).key,wallet.key);
}
assert.equal(classify("",message("依据当前人设建议初始储蓄金额，只返回JSON")).key,wallet.key);
assert.equal(classify("",{rawResponse:'{"baseAmount":0,"entries":['}).key,wallet.key);
const batch = classify("甲",{messages:[
    {role:"system",content:"<checkphone_chat_instruction>"},
    {role:"system",content:"这次请求只生成以下 2 个查手机应用：\n<<<APP:assets>>>\n为虚构手机账户生成自然生活流水。"}
]});
assert.equal(batch.key,phone.key);
assert.equal(batch.title,"应用 · 查手机 · 甲");
assert.equal(classify("",{rawResponse:"<<<APP:notes>>>\n#备忘录1"}).key,phone.key);
assert.equal(classify("",message("本轮为交互式手机操作。忽略此前快照格式")).key,phone.key);
assert.equal(classify("",message("","user","▸ 查手机·电话")).key,phone.key);
const home = classify("甲",{appId:"dwelling"});
assert.equal(home.label,"栖所");
assert.equal(classify("甲",{rawResponse:'{"rooms":[{"imagePrompt":"示例","furniture":['}).key,home.key);
assert.equal(classify("甲",message("","system","▸ 栖所·物品探索")).key,home.key);
const forum = classify("",{appId:"theqoo"});
assert.equal(forum.label,"Theqoo");
for(const text of ["你在生成当代韩国匿名论坛 theqoo 风格内容。","继续生成韩国匿名论坛帖下方此前尚未显示的评论。","你在模拟匿名论坛下一次“刷新页面”后自然出现的评论增量。","你只负责用户本人在匿名论坛发布文字的翻译。"]) {
    assert.equal(classify("",message(text)).key,forum.key);
    assert.equal(classify("",message(text,"user")).group,"未区分");
}
assert.equal(classify("韩网论坛选题与资料检索").key,forum.key);
assert.equal(classify("",{appId:"content_translation",...message("你只负责用户本人在匿名论坛发布文字的翻译。")}).key,forum.key);
const hello = message("你好","user");
assert.equal(classify("",{source:"background",...hello}).key,classify("",{appId:"api_test"}).key);
assert.equal(classify("",{source:"chat",...hello}).group,"未区分");
assert.equal(classify("",{appId:"chat",...message("为虚构手机账户生成自然生活流水。")}).group,"线上聊天");

const config = fs.readFileSync("lib/checkphone-config.ts","utf8").split("export const CHECKPHONE_APP_SPECS:")[1].split("};")[0];
const apps = [...config.matchAll(/\{ id: "(\w+)", label: "([^"]+)"/g)];
const engine = fs.readFileSync("lib/checkphone-engine.ts","utf8");
const presets = fs.readFileSync("lib/builtin-preset.ts","utf8");
assert.ok(apps.length >= 23);
for (const [,id,label] of apps) {
    const tag = "<checkphone_" + id + "_instruction>";
    assert.ok(presets.includes(tag), id);
    assert.equal(classify("甲",message(tag)).key,phone.key);
    assert.equal(classify("甲",message("","system","▸ 查手机·" + label)).key,phone.key);
    const template = presets.split(tag)[1].match(/你正在生成[^"\n]+/u)?.[0];
    assert.ok(template,id);
    assert.equal(classify("甲",message(template.replace("{{char}}","甲"))).key,phone.key,id);
}
for (const id of [...apps.map(a => a[1]), "manifest","batch","play"]) {
    assert.ok(engine.includes('"checkphone_' + id + '"'), id);
    assert.equal(classify("甲",{appId:"checkphone_" + id}).title,"应用 · 查手机 · 甲");
}
assert.equal(classify("甲",{rawResponse:"[昵称]小甲\n[抖音号]123\n#作品"}).key,phone.key);
assert.equal(classify("甲",{appId:"douyin",...message("这是角色自己的抖音主页，页面有三栏")}).key,phone.key);
assert.equal(classify("甲",{appId:"douyin"}).label,"抖音");
assert.equal(classify("甲",message("今天刷了抖音","user")).group,"未区分");
for (const data of [message("你是RPG世界架构师兼DM。用户描述世界观，你设计完整世界。"),
    {appId:"adventure",...message("你是RPG世界的DM。")},{appId:"adventure",characterName:"adventure:dmWorld"}]) {
    assert.equal(classify("",data).title,"应用 · 冒险 · DM");
    assert.equal(classify("",data).key,classify("甲",{appId:"adventure"}).key);
}
assert.equal(classify("聊天插件").group,"插件");
assert.equal(classify("示例",{appId:"chat_plugin"}).title,"插件 · 示例");
const scan = {rawResponse:'{"events":[],"personalRoutines":[],"userCommitments":[],"contextFollowups":[]}'};
assert.equal(classify("",scan).title,"插件 · 时间来信");
assert.equal(classify("时间来信 · 识别与扫描",scan).group,"后台任务");
assert.equal(classify("",{...scan,appId:"time_letters"}).group,"后台任务");
assert.equal(classify("",message("你是严格的角色时间线识别器，只提取有明确依据的角色履约")).group,"插件");
console.log("API log source checks passed:",apps.length,"phone apps");
