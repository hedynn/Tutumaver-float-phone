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
    const expected = classify(kind);
    assert.equal(expected.label, kind);
    assert.equal(expected.group, "记忆");
    for (const suffix of ["·程野", "·程野·本轮1组（80事件）", "·温蕴秋·12条/100估算Token"]) {
        for (const appId of [undefined, "memory"]) {
            const result = classify(kind + suffix, {appId});
            assert.equal(result.key, expected.key);
            assert.equal(result.title, "记忆 · " + kind);
        }
    }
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
assert.ok(logAppLabels.every(label=>!/[a-z]/i.test(label)));
console.log("API log source checks passed");
