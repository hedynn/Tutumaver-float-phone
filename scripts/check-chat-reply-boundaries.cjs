const assert = require("node:assert/strict");
const fs = require("node:fs");
const { buildSync } = require("esbuild");

const bundled = buildSync({
    stdin: {
        contents: 'export { createChatReplyFilter } from "./lib/chat-reply-filter"; export { parseActionTags } from "./lib/action-parser"; export { parseAIResponse } from "./lib/rich-message-parser";',
        resolveDir: process.cwd(),
    },
    bundle: true, platform: "node", format: "cjs", write: false, jsx: "automatic",
});
const module_ = { exports: {} };
new Function("module", "exports", "require", bundled.outputFiles[0].text)(module_, module_.exports, require);
const { createChatReplyFilter, parseActionTags, parseAIResponse } = module_.exports;

const panel = "[状态栏]\n自定义条目=平静\n今天穿搭=外套\n[/状态栏]";
const final = panel + "\n洗完澡了吗？\n\n[表情包:早点睡]";
const plan = "\n检查规则：\n不要输出任何无关标记。\n\n组织聊天消息正文：\n" +
    panel + "\n草稿正文。\n\n不要用" + "\x60[照片:照片示例]\x60、\x60[邀请见面]\x60、\x60[资料更新]\x60。";
const samples = [
    ["考虑当前上下文和角色状态：", "让我们连续发出两个 \x60append_chunk\x60 调用。"],
    ["查一下当前时间和上下文。", "- Let's call \x60append_chunk\x60 twice sequentially in this response without waiting."],
];

function filter(input, size, enabled = true, mode) {
    const state = createChatReplyFilter(enabled, mode);
    let output = "";
    for (let i = 0; i < input.length; i += size) output += state.push(input.slice(i, i + size));
    output += state.flush();
    return { output, original: state.original, ...(state.unresolvedDraft && { unresolvedDraft: state.unresolvedDraft }) };
}

for (const [heading, handoff] of samples) {
    const raw = heading + plan + "\n\x60\x60\x60text\n" + handoff + "\n" + panel + "\n忽略示例。\n\x60\x60\x60\x60\n" + handoff + "\n" + final;
    for (const size of [1, 7, raw.length]) {
        const filtered = filter(raw, size);
        assert.deepEqual(filtered, { output: final, original: raw });
        const { cleanText, actions } = parseActionTags(filtered.output);
        assert.deepEqual(actions, []);
        const parsed = parseAIResponse(cleanText, []);
        assert.equal(parsed.statusPanel, "自定义条目=平静\n今天穿搭=外套");
        assert.deepEqual(parsed.parts.map(part => part.mediaType || part.content), ["洗完澡了吗？", "sticker"]);
    }
    assert.equal(filter(heading + "\n这是角色自然说话。\n" + final, 1).output, heading + "\n这是角色自然说话。\n" + final);
    for (const input of [
        heading + plan + "\n" + final, // Multiple status blocks alone are not a boundary.
        heading + plan + "\n> " + handoff + "\n" + final,
        heading + plan + "\n" + handoff + "\n" + panel, // No dialogue after the panel.
        heading + plan + "\n" + handoff + "\n" + final + "\n" + handoff + "\n" + final,
    ]) assert.deepEqual(filter(input, 1), { output: "", original: input, unresolvedDraft: input });
    assert.equal(filter(raw, 1, false).output, raw);
}

for (const input of [
    final,
    "思考过程：\n我想先把作业写完，append_chunk 是书名。\n\n然后早点睡。",
    "[内心]顺便等雨停。[/内心]\n我到家了。\n\n[表情包:早点睡]",
    "考虑当前上下文和角色状态这件事没那么复杂。",
]) assert.equal(filter(input, 1).output, input);

const legacy = "Thinking process:\nA draft.\n\nFinal answer:\n我到家了。";
assert.equal(filter(legacy, 1).output, "我到家了。");
const plain = "我到家了。\n[邀请见面]";
const native = "[好感度:45][占有欲:15][焦虑值:65]\n[内心]等你回来。[/内心]\n" + plain;
const inline = "[状态栏]心情=平静，天气=晴[/状态栏]\n" + plain;
const source = samples[0][0] + plan + "\n最终回复：\n";
for (const [mode, suffix] of [["off", plain], ["native", native], ["custom", inline]]) {
    const raw = source + suffix;
    for (const size of [1, 7, raw.length]) {
        assert.deepEqual(filter(raw, size, true, mode), { output: suffix, original: raw });
        assert.ok(parseAIResponse(suffix, []).parts.some(part => part.mediaType === "meeting_invite"));
        assert.equal(filter(raw, size, false, mode).output, raw);
    }
}
for (const raw of [
    "Thinking process:\n照片 [照片:示例] 和 [邀请见面] 不宜出现。",
    source.replace("最终回复：", "    最终回复：") + native,
    source.replace("最终回复：", "> 最终回复：") + native,
    source + "    " + native,
    source + plain, // Native contract expected: do not guess from plain text.
]) {
    for (const size of [1, 7, raw.length]) {
        assert.deepEqual(filter(raw, size, true, "native"), { output: "", original: raw, unresolvedDraft: raw });
        assert.deepEqual(parseActionTags(filter(raw, size, true, "native").output).actions, []);
        assert.deepEqual(parseAIResponse(filter(raw, size, true, "native").output, []).parts, []);
    }
}
const yamlLookingChat = "查一下当前时间和上下文。\n这是我的小说开头。\n" + inline;
assert.equal(filter(yamlLookingChat, 1, true, "custom").output, yamlLookingChat);
const malformed = "草稿举例：\x60[资料更新]\x60。\n\n真正的聊天正文。";
assert.deepEqual(parseActionTags(malformed), { cleanText: malformed, actions: [] });
const unclosedTarget = '[资料更新 "chat"]\n正文不应被吞。';
assert.deepEqual(parseActionTags(unclosedTarget), { cleanText: unclosedTarget, actions: [] });
const closed = parseActionTags('你好。\n[资料更新 "chat"]{"displayName":"小林"}[/资料更新]\n晚安。');
assert.deepEqual(closed.actions.map(action => [action.type, action.target, action.content]), [["资料更新", "chat", '{"displayName":"小林"}']]);
assert.ok(closed.cleanText.endsWith("晚安。"));
assert.equal(parseActionTags("[朋友圈]兼容旧写法").actions[0]?.type, "朋友圈");

// Optional private replay via stdin: never put the user's raw reply in the repository.
if (process.argv.includes("--replay-stdin")) {
    for (const { raw, expected } of JSON.parse(fs.readFileSync(0, "utf8"))) {
        for (const size of [1, 13, raw.length]) {
            const filtered = filter(raw, size);
            assert.ok(filtered.original === raw, "raw response was not kept intact");
            assert.ok(filtered.output === expected, "formal reply split did not match expected boundary");
            const result = parseActionTags(filtered.output);
            const parsed = parseAIResponse(result.cleanText, []);
            assert.equal(result.actions.length, 0);
            assert.ok(parsed.statusPanel);
            assert.ok(parsed.parts.length >= 2);
            assert.ok(parsed.parts.every(part => !["image", "meeting_invite"].includes(part.mediaType)));
        }
    }
}
console.log("Chat reply boundary and action parser regressions passed.");
