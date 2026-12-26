const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");

const { outputFiles } = buildSync({
    stdin: {
        contents: 'export {parseActionTags, stripRelationshipReviewTags} from "./lib/action-parser";',
        resolveDir: process.cwd(),
    },
    bundle: true, platform: "node", format: "cjs", jsx: "automatic", write: false,
});
const bundled = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(bundled, bundled.exports, require);
const { parseActionTags, stripRelationshipReviewTags } = bundled.exports;

const validProfile = '[资料更新 "chat"]{"displayName":"小林"}[/资料更新]';
const text = '例如 [资料更新]。\n\n这是不能丢的正文。\n\n' + validProfile + '\n\n晚安。';
const profile = parseActionTags(text);
assert.equal(profile.cleanText, '例如 [资料更新]。\n\n这是不能丢的正文。\n\n晚安。');
assert.deepEqual(profile.actions, [{
    type: "资料更新", target: "chat", actor: undefined,
    content: '{"displayName":"小林"}', rawText: validProfile,
}]);

for (const markup of [
    "他说：'[朋友圈]只是示例[/朋友圈]'，不要真的发。",
    "例如'[消息]不要发[/消息]'只是示例。",
    '她说：“[朋友圈]示例内容[/朋友圈]”，这只是在举例。',
    '「[消息]示例内容[/消息]」并非真实消息。',
    '[资料更新 "chat"]{"displayName":"小林"}\n这里是正式回复，别吞。\n[资料更新]举例用的标签[/资料更新]\n晚安。',
    '[资料更新 "chat"]标签例子。\n正常对白。\n[/资料更新]只是另一次提到闭合标签。',
    '例：\x60' + validProfile + '\x60。',
    '\x60\x60\x60text\n' + validProfile + '\n\x60\x60\x60',
    '说明未闭合 \x60。\n\x60\x60\x60text\n\x60以下为示例：\n' + validProfile + '\n\x60\x60\x60',
    '    ' + validProfile,
    '[朋友圈]。\n\n晚安。',
    '> ' + validProfile,
    '[引用:' + validProfile + ']\n继续。',
    '例：\x60[资料更新 "chat"]\n{"displayName":"小林"}[/资料更新]\x60。',
    '[引用:没有外层闭合 ' + validProfile + '\n继续。',
    '\\' + validProfile,
    '[资料更新 "chat"]没有闭合。',
    '[资料更新]开始。\n[资料更新 "无效渠道"]值[/资料更新]',
    '示例 [朋友圈]。\n\n正常回复。',
    '举例 [关系建议]。\n\n正常回复。',
]) {
    const parsed = parseActionTags(markup);
    assert.deepEqual(parsed, { actions: [], cleanText: markup });
    assert.deepEqual(parseActionTags(parsed.cleanText).actions, []);
}

const afterFence = parseActionTags('\x60\x60\x60text\n\x60代表 Markdown 行内代码。\n\x60\x60\x60\n' + validProfile + '\n\x60代码\x60结束。');
assert.deepEqual(afterFence.actions.map(a => a.type), ["资料更新"]);
assert.ok(afterFence.cleanText.endsWith("结束。"));
const multiple = parseActionTags('“正文保留原标点”。\n[“小林”私信]到家了。[/私信]\n[群消息 "朋友群"]报平安。[/群消息]\n' + validProfile);
assert.equal(multiple.cleanText, '“正文保留原标点”。');
assert.deepEqual(multiple.actions.map(a => [a.type, a.actor, a.target]), [
    ["私信", "小林", undefined], ["群消息", undefined, "朋友群"], ["资料更新", undefined, "chat"],
]);

const annotated = '正文。\n[关系建议]{"reason":"测试"}[/关系建议]\n' + validProfile;
assert.equal(stripRelationshipReviewTags(annotated), '正文。\n\n' + validProfile);
assert.equal(stripRelationshipReviewTags('例：[关系建议]。\n正文。'), '例：[关系建议]。\n正文。');
assert.equal(parseActionTags(annotated).actions[0].type, "关系建议");
assert.equal(parseActionTags("[朋友圈]旧版允许的单独开头。").actions[0].content, "旧版允许的单独开头。");
const jsonPayload = '{"displayName":"“小林”提到[消息]"}';
const jsonProfile = parseActionTags('[资料更新 "chat"]' + jsonPayload + '[/资料更新]\n晚安。');
assert.equal(jsonProfile.actions[0].content, jsonPayload);
assert.equal(jsonProfile.cleanText, "晚安。");
const post = parseActionTags("[朋友圈]今天谈到界面标签：\n[消息]\n这不是私信。[/朋友圈]\n晚安。");
assert.deepEqual(post.actions.map(a=>a.type), ["朋友圈"]);
assert.equal(post.cleanText, "晚安。");
assert.deepEqual(parseActionTags("[关系建议]{}[/关系建议]\n[朋友圈]兼容旧版。").actions.map(a=>a.type), ["关系建议", "朋友圈"]);
const incompleteReview = '[关系建议]不闭合\n正式对白。\n[群消息 "家庭群"]是真的[/群消息]\n[/关系建议]';
assert.ok(stripRelationshipReviewTags(incompleteReview).includes("正式对白。"));
assert.deepEqual(parseActionTags(incompleteReview), { cleanText: incompleteReview, actions: [] });
for (const [raw, outer, body] of [
    ['[朋友圈]例：[消息]不要动[/消息]。[/朋友圈]\n正文', '朋友圈', '例：[消息]不要动[/消息]。'],
    ['[消息]示例：[朋友圈]只作为正文[/朋友圈]。[/消息]\n正文', '消息', '示例：[朋友圈]只作为正文[/朋友圈]。'],
]) {
    const parsed = parseActionTags(raw);
    assert.deepEqual(parsed.actions.map(action => [action.type, action.content]), [[outer, body]]);
    assert.equal(parsed.cleanText, "正文");
}
const protocol = parseActionTags("Don't block ordinary text. [消息]晚上好。[/消息]");
assert.equal(protocol.actions[0].content, "晚上好。");
const openOuter = parseActionTags('[朋友圈]这不是完整动作。\n\n' + validProfile + '\n\n晚安。');
assert.equal(openOuter.actions[0].type, "资料更新");
assert.ok(openOuter.cleanText.includes("晚安。"));
const crossed = '[朋友圈]示例 [消息]只作为正文[/朋友圈] 示例结束[/消息]\n正文';
assert.deepEqual(parseActionTags(crossed), { cleanText: crossed, actions: [] });
assert.equal(parseActionTags('[朋友圈]😤').actions[0].content, '😤');
console.log("Action blocks: nearest pairing, safe incomplete tags, Markdown examples and legacy standalone actions passed.");
