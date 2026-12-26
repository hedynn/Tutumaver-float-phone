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

function filter(input, size, enabled = true, mode, recover = false) {
    const state = createChatReplyFilter(enabled, mode, recover);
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
// A clock announcement is ordinary dialogue unless corroborated by task + independent planning.
const clock = "软件显示当前时间：18:00。当前任务是【角色主动联系任务】。";
const transition = "现在开始连续调用 append_chunk。";
const pref = [clock, "需要注意的规则：", "例子用于排版。", "来构思具体聊天内容：",
    "```text", transition, panel, "[朋友圈]这是示例。", "```",
    "> " + transition, "    " + transition, "数一下上面 Chunk 1 的字数。", "1. 十二个字。", ""].join("\r\n");
for (const [mode, answer] of [["custom", inline], ["native", native], ["off", plain]]) {
    const raw = pref + transition + "\r\n" + answer;
    assert.deepEqual(filter(raw, 1, true, mode), { output: raw, original: undefined });
    for (const size of [1, 3, 19, raw.length]) {
        const f = createChatReplyFilter(true, mode, true);
        for (let i = 0; i < raw.length; i += size) assert.equal(f.push(raw.slice(i, i + size)), "");
        const clean = f.flush();
        assert.equal(clean, answer);
        assert.equal(f.recoveredDraft, pref);
        assert.equal(f.original, raw);
        assert.equal(f.unresolvedDraft, undefined);
        assert.deepEqual(parseActionTags(clean).actions, []);
    }
    for (const raw of [pref + answer, pref + transition + "\n" + answer + "\n" + transition + "\n" + answer]) {
        const f = createChatReplyFilter(true, mode, true);
        assert.equal(f.push(raw) + f.flush(), raw);
        assert.equal(f.unresolvedDraft, undefined);
        assert.equal(f.recoveredDraft, undefined);
    }
}
// An audited, numbered chunk is independent planning evidence even without a composition heading.
const counted = pref.replace("来构思具体聊天内容：", "消息提纲") + transition + "\n" + inline;
assert.equal(filter(counted, 1, true, "custom", true).output, inline);
const unknownShell = pref + transition + "\n<weather>晴</weather>\n今天晴。";
assert.equal(filter(unknownShell, 7, true, "custom", true).output, unknownShell);
for (const message of [
    "软件显示当前时间又慢了一分钟。你看看表？",
    "软件显示当前时间：六点。\n> 当前任务是【角色主动联系任务】\n需要注意的规则：\n来构思具体聊天内容：\n" + transition + "\n" + inline,
    clock + "\n你看到软件的那句话了吗？",
]) assert.equal(filter(message, 1, true, "custom", true).output, message);
// Production group dialogue is roster-bound. Keep each speaker and panel in its original block.
const groupRoster = ["小林", "阿岚"];
const groupIntro = pref.replace(clock, "软件显示当前时间：六点。"); // No invented group task header.
const groupBody = "[小林]:\n我带了水。\n\n[阿岚]: 我拿杯子。";
const groupPanel = "[小林]:\n" + panel + "\n我带了水。\n\n[阿岚]: " + native;
function readGroup(raw, size) {
    const f = createChatReplyFilter(true, "native", true, groupRoster);
    let out = "";
    for (let i = 0; i < raw.length; i += size) out += f.push(raw.slice(i, i + size));
    return [out + f.flush(), f.recoveredDraft, f.unresolvedDraft];
}
for (const [draft, handoff] of [[groupIntro, transition], ["Thinking process:\nDraft.\n", "Final answer:"]]) {
    for (const body of [groupBody, groupPanel, "[阿岚]: 还有茶。"]) {
        const raw = draft + handoff + "\n" + body;
        for (const size of [1, 13, raw.length]) assert.deepEqual(readGroup(raw, size), [body, draft, undefined]);
    }
    for (const body of ["没有署名。", "[新人]: 这是谁？", groupBody + "\n[新人]: 你好。", "[小林]: " + panel,
        groupBody + "\n" + handoff + "\n" + groupBody]) {
        const raw = draft + handoff + "\n" + body;
        assert.deepEqual(readGroup(raw, 3), [raw, undefined, undefined]);
    }
}
for (const normal of [groupBody, "[小林]: 软件显示当前时间。\n\n[阿岚]: 我看到了。",
    "Thinking process:\n没有转场。", "软件显示当前时间：六点。\n" + transition + "\n" + groupBody]) {
    assert.deepEqual(readGroup(normal, 1), [normal, undefined, undefined]);
}
// Unknown openings: whole-response evidence, never a clock phrase as the decision.
const newOutline = [
    "- 检查【聊天输出格式】：", "只用短句。", "先构思状态栏内容：", "```text", panel, "草稿里不要发[邀请见面]。", "```",
    "检查状态栏字符数：合计十二个字符。", "1. 六个字", "",
].join("\n");
const freshStart = "知悉当前系统时间：2030年1月6日18:00。\n对方最后几条消息时间：下午。\n";
const listedTimes = "知悉当前系统时间：2030年1月6日18:00。\n对方最后几条消息时间：\n- 17:53 问天气。\n- 17:54 看书。\n- 17:56 说下雨了。\n- 17:57 借雨伞。\n";
for (const size of [1, 11, 99999]) {
    const raw = listedTimes + newOutline + "开始调用 `append_chunk`。\n" + inline;
    const checked = structural(raw, size);
    assert.equal(checked.answer, inline);
    assert.equal(checked.provisional, "");
    assert.equal(checked.draft, listedTimes + newOutline);
}
// An empty history label, one time, or numbers inside quoted examples do not prove chronology.
for (const invalidList of ["", "- 17:53 一条。\n", "> 17:53 样本\n> 17:55 样本\n",
    "```text\n- 17:53 举例\n- 17:55 举例\n```\n"]) {
    const raw = "知悉当前系统时间：18:00。\n对方最后几条消息时间：\n" + invalidList + newOutline + "开始调用 `append_chunk`。\n" + inline;
    assert.equal(structural(raw, 1).answer, raw);
}
const differentStart = "我们已经把几个可选方案整理完了。这一长句用来模拟普通文字已经发给流式预览，真正的编排证据要到后面才出现。暂时无法判断这句话是什么。\n";
function structural(raw, size, mode = "custom", roster, correlated=false, fields, names) {
    const f = createChatReplyFilter(true, mode, true, roster, correlated, fields, names);
    let provisional = "";
    for (let i = 0; i < raw.length; i += size) provisional += f.push(raw.slice(i, i + size));
    const last = f.flush();
    return { answer: f.replacement ?? (provisional + last), last, provisional, replacement: f.replacement,
        original: f.original, draft: f.recoveredDraft, unresolved: f.unresolvedDraft };
}
for (const start of [freshStart, differentStart, "另外有件事。\n"]) {
    for (const [mode, answer, roster] of [["custom", inline], ["native", native], ["off", plain], ["native", groupBody, groupRoster]]) {
        const intro = start + (start !== freshStart ? "本轮时间：18:05。\n对方最后一条消息时间：18:00。\n" : "") + newOutline;
        const raw = intro + "开始调用 append_chunk。\n" + answer;
        for (const size of [1, 11, raw.length]) {
            const r = structural(raw, size, mode, roster);
            assert.equal(r.answer, answer);
            assert.equal(r.draft, intro);
            assert.equal(r.original, raw);
            assert.equal(r.unresolved, undefined);
            if (start === freshStart) assert.equal(r.provisional, "");
            if (start === differentStart) {
                if (mode === "custom" && !roster) {
                    assert.equal(r.provisional, "");
                    assert.equal(r.last, answer); // Unframed custom preview stays hidden.
                } else {
                    assert.ok(r.provisional.startsWith("我们已经"));
                    assert.equal(r.replacement, answer);
                    assert.equal(r.last, ""); // Don't append the official answer twice.
                }
            }
            assert.deepEqual(parseActionTags(r.answer).actions, []);
        }
    }
}
// A generic output heading can be prose about writing, even alongside real
// status and dialogue. Require actual runtime context and prior rehearsal.
const reference = "你刚才问我怎么写角色聊天提示，这是一套参考。\n" + newOutline + "最终回复：\n" + inline;
assert.equal(structural(reference, 1).draft, undefined);
assert.equal(structural(reference, 1).answer, reference);
const technicalReference = reference.replace("最终回复：", "开始调用 append_chunk。");
assert.equal(structural(technicalReference, 1).answer, technicalReference);
assert.equal(structural(technicalReference, 1).draft, undefined);
for (const referenceWithTime of [
    technicalReference.replace("一套参考。", "一套参考。当前系统时间：18:00。"),
    technicalReference.replace("一套参考。", "一套参考。\n当前系统时间：18:00。"),
]) assert.equal(structural(referenceWithTime, 1).answer, referenceWithTime);
const loneClock = "我们开始吧。\n当前系统时间：18:00。\n" + newOutline + "开始调用 append_chunk。\n" + inline;
assert.equal(structural(loneClock, 1).answer, loneClock);
const sameDraft = newOutline.replace(panel + "\n草稿里不要发[邀请见面]。", inline);
const rehearsed = freshStart + sameDraft + "最终回复：\n" + inline;
assert.equal(structural(rehearsed, 1).answer, inline);
assert.equal(structural(rehearsed, 1).draft, freshStart + sameDraft);
assert.equal(structural(freshStart + newOutline + "最终回复：\n" + inline, 1).draft, undefined);
const ordinaryWithExample = inline + "\n" + newOutline + "开始调用 append_chunk。\n" + inline;
const suspicious = differentStart + newOutline;
for (const raw of [
    ordinaryWithExample, // Already formatted real speech: don't carve up its quoted tutorial.
    "我准备好了。\n这里是输出格式的文档。\n" + newOutline + "开始调用 append_chunk。\n" + inline,
    suspicious + "开始调用 append_chunk。\n" + panel + "\n" + panel,
    "下面是教程：\n" + newOutline + "开始调用 append_chunk。\n" + inline,
    freshStart + "```markdown\n" + newOutline.replaceAll("```", "~".repeat(3)) + "开始调用 append_chunk。\n" + inline + "\n```",
    suspicious + "> 开始调用 append_chunk。\n" + inline,
    suspicious + "    开始调用 append_chunk。\n" + inline,
    suspicious + "开始调用 append_chunk。\n" + panel, // No dialogue.
    suspicious + "开始调用 append_chunk。\n" + inline + "\n最终回复：\n" + inline,
    suspicious + inline, // An arbitrary late status isn't a handoff.
    "晚点见。\n我正在看 append_chunk 的教学。", "小林说：\n> 检查聊天输出格式：\n> 先构思状态栏内容：\n> 开始调用 append_chunk。",
]) {
    const r = structural(raw, 1);
    assert.equal(r.answer, raw);
    assert.equal(r.replacement, undefined);
    assert.equal(r.draft, undefined);
    assert.equal(r.unresolved, undefined);
}
assert.equal(structural(suspicious + "开始调用 append_chunk。\n[陌生人]: 你好", 1, "native", groupRoster).draft, undefined);
// Cross-parser boundaries: only top-level text can prove a transition. A
// four-space fence is code, not the end of the outer Markdown example.
const nonmutating = "[资料更新 \"chat\"]{\"displayName\":\"图书馆\"}[/资料更新]";
const mixedIntro = listedTimes + newOutline;
const timestampedBody = "(2030-01-06 18:00)\n" + inline;
assert.equal(structural(mixedIntro + transition + "\n" + timestampedBody, 1).answer, timestampedBody);
const trickyBody = panel + "\n明天见。\n" + nonmutating;
for (const literal of [
    "```text\n    ```\n" + transition + "\n" + trickyBody + "\n```",
    "<PRE class='sample'><code>\n" + transition + "\n" + trickyBody + "\n</code></PRE>",
    "<blockquote>\n" + transition + "\n" + trickyBody + "\n</blockquote>",
    "这里记录一个 `多行字段\n" + transition + "\n" + trickyBody + "\n结束`",
]) {
    const raw = mixedIntro + literal, r = structural(raw, 1);
    assert.equal(r.answer, raw);
    assert.equal(r.draft, undefined);
}
for (const first of ["[状态栏]\n", "[好感度:70]\n", "[小林]: [状态栏]\n"]) {
    const isGroup = first.startsWith("[小林]");
    const mode = first.includes("好感度") ? "native" : "custom";
    const tail = isGroup ? groupBody : mode === "native" ? native : inline;
    for (const size of [1, 17, 99999]) {
        const raw = first + mixedIntro + transition + "\n" + tail;
        const r = structural(raw, size, mode, isGroup ? groupRoster : undefined);
        assert.equal(r.answer, tail);
        assert.equal(r.draft, first + mixedIntro);
    }
}
for (const real of [inline, native, groupBody, groupPanel]) {
    const group = real.startsWith("[小林]");
    const r = structural(real + "\n" + mixedIntro + transition + "\n" + real, 1,
        real === native ? "native" : "custom", group ? groupRoster : undefined);
    assert.equal(r.draft, undefined);
}
for (const notSpeech of [nonmutating, "```text\n一个代码示例\n```", "    缩进示例", "<pre>样例</pre>"]) {
    const raw = mixedIntro + transition + "\n" + panel + "\n" + notSpeech;
    assert.equal(structural(raw, 1).draft, undefined);
}
assert.deepEqual(structural(nonmutating, 1).answer, nonmutating); // Normal action-only output unchanged.
const ordinaryExplanation = "你刚刚问我的工作流程，这里拿今天的对话作为参照。\n" + listedTimes + newOutline + transition + "\n" + inline;
assert.equal(structural(ordinaryExplanation, 1).answer, ordinaryExplanation);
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

// Literal content must remain visible and inert, without hiding real adjacent actions.
for (const raw of [
    '<pre>[朋友圈]这是字面内容[/朋友圈]</pre>',
    '<CODE class="sample">[资料更新 "chat"]{"displayName":"示例"}[/资料更新]</CODE>',
    '<pre><code>[照片:示例] [邀请见面]一起见面[/邀请见面]</code></pre>',
    '```text\n[照片:示例] [邀请见面]一起见面[/邀请见面]\n```',
    '`[照片:示例]`',
    '<code>[接受头像推荐] [给用户备注:示例] [好感度:99]</code>',
    '<pre>未闭合的[朋友圈]示例[/朋友圈]',
    '```text\n[朋友圈]示例[/朋友圈]\n    ```\n[照片:示例]',
]) {
    const parsedAction = parseActionTags(raw);
    assert.equal(parsedAction.cleanText, raw);
    assert.deepEqual(parsedAction.actions, []);
    const parsed = parseAIResponse(parsedAction.cleanText, []);
    assert.deepEqual(parsed.parts.map(part => part.mediaType), [undefined]);
    assert.equal(parsed.parts[0].content, raw);
    assert.equal(parsed.characterRemarkForUser, undefined);
    assert.deepEqual(parsed.freshStateValues, []);
}
const adjacentLiteral='<code>[朋友圈]演示[/朋友圈]</code>\n\n[朋友圈]真实动态[/朋友圈]\n\n[照片:真实照片]';
const adjacentAction=parseActionTags(adjacentLiteral);
assert.deepEqual(adjacentAction.actions.map(action=>action.content),['真实动态']);
const adjacentRich=parseAIResponse(adjacentAction.cleanText,[]);
assert.equal(adjacentRich.parts[0].content,'<code>[朋友圈]演示[/朋友圈]</code>');
assert.equal(adjacentRich.parts[1].mediaType,'image');
const embeddedPanel='[状态栏]心情=平静\n<code>[照片:示例]</code>[/状态栏]\n\n我到了。';
const embeddedParsed=parseAIResponse(embeddedPanel,[]);
assert.equal(embeddedParsed.statusPanel,'心情=平静\n<code>[照片:示例]</code>');
assert.equal(embeddedParsed.parts[0].content,'我到了。');
const crossing='[朋友圈]前<code>示例</code>后[/朋友圈]';
assert.deepEqual(parseActionTags(crossing),{cleanText:crossing,actions:[]});
console.log('PASS literal HTML/Markdown inert, real adjacent protocols retained, custom status and crossing boundary preserved.');
const inlineHtml='`<pre>` 是字面文字。\n\n[朋友圈]独立的真实动态[/朋友圈]';
assert.equal(parseActionTags(inlineHtml).actions[0]?.content,'独立的真实动态');
assert.equal(parseActionTags(inlineHtml).cleanText,'`<pre>` 是字面文字。');
const describedPhoto=parseAIResponse('[照片:书页上写着`hello`]',[]);
assert.equal(describedPhoto.parts[0].mediaData.label,'书页上写着`hello`');
const describedQuote=parseAIResponse('[引用:代码是`a`]回复',[]);
assert.equal(describedQuote.parts[0].mediaData.quotePreview,'代码是`a`');
assert.equal(parseAIResponse('[给用户备注:朋友`甲`]',[]).characterRemarkForUser,'朋友`甲`');
const threeParagraphs=parseAIResponse('开头\n\n```text\n示例\n```\n\n后面',[]);
assert.deepEqual(threeParagraphs.parts.map(p=>p.content),['开头','```text\n示例\n```','后面']);
const ordinaryInlineAction='[朋友圈]今天读了 `readme`。[/朋友圈]';
assert.equal(parseActionTags(ordinaryInlineAction).actions[0]?.content,'今天读了 `readme`。');
const inlineJson='[资料更新 "chat"]{"displayName":"笔名 `A`"}[/资料更新]';
assert.equal(parseActionTags(inlineJson).actions[0]?.content,'{"displayName":"笔名 `A`"}');
const inlineProtocol='[朋友圈]这是 `[邀请见面]` 的例子[/朋友圈]';
assert.deepEqual(parseActionTags(inlineProtocol),{cleanText:inlineProtocol,actions:[]});

// Exact numbered, fenced rehearsals: validate both complete parts, not a
// hand-written list of opening/checklist sentences or a single repeated tag.
const repeatedStatus = "[状态栏]\n天气=晴\n心情=放松\n[/状态栏]";
const repeatedBody = "[引用:到家了吗]我到了。\n\n[表情包:早点睡]";
const exactClock = "现时间是2030年1月2日14:42，星期四。";
const recap = "上一轮问了天气，现在对方回复：\n1. 对方到了。\n2. 对方带着伞。";
const block = (label, value) => label + "\n```text\n" + value + "\n```";
const exactDraft = [exactClock, recap, "检查字数：", block("Chunk 1 (状态栏):", repeatedStatus),
    block("Chunk 2 (聊天正文):", repeatedBody), "审核字符数：", ""].join("\n");
const exactDispatch = "规则均满足。立即调用 `append_chunk`。\n";
const exactAnswer = repeatedStatus + "\n\n" + repeatedBody;
for (const body of [repeatedBody, "[表情包:早点睡]", "我到了。"]) for (const size of [1, 7, 99999]) {
    for (const connector of [exactDispatch, "马上执行 append_chunk。\n", "开始调用 append_chunk。\n"]) {
        const intro = exactDraft.replace(repeatedBody, body);
        const answer = repeatedStatus + "\n\n" + body;
        const result = structural(intro + connector + answer, size);
        assert.equal(result.answer, answer);
        assert.equal(result.draft, intro);
        assert.equal(result.provisional, "");
    }
}
for (const raw of [
    exactDraft.replace(exactClock, "文件发现时间：2030年1月2日14:42。") + exactDispatch + exactAnswer,
    exactDraft.replace(recap, "你问如何调用接口，照这个教程演示，我写给你保存。") + exactDispatch + exactAnswer,
    exactDraft.replace(recap, "下面给你展示接口教程。\n" + recap) + exactDispatch + exactAnswer,
    exactDraft.replace(recap, "") + exactDispatch + exactAnswer,
    exactDraft.replace(recap, recap + "\n你问如何调用接口，照这个教程演示，我写给你保存。") + exactDispatch + exactAnswer,
    exactDraft.replace("检查字数：", "检查字数：\n下面给你演示如何使用 append_chunk 的教程。") + exactDispatch + exactAnswer,
    exactDraft.replace("2. 对方带着伞。", "") + exactDispatch + exactAnswer,
    exactDraft + "不要调用 append_chunk。\n" + exactAnswer,
    exactDraft + exactDispatch + exactAnswer.replace("我到了", "我还没到"),
    exactDraft + exactDispatch + exactAnswer.replace("心情=放松", "心情=疲倦"),
    exactDraft + exactDispatch + exactAnswer.replace("\n\n[表情包", "\n[表情包"),
    exactDraft + exactDispatch + "```\n" + exactAnswer + "\n```",
    exactDraft + "> " + exactDispatch + exactAnswer,
    exactDraft + exactDispatch + exactDispatch + exactAnswer,
    exactAnswer + "\n" + exactDraft + exactDispatch + exactAnswer,
    exactDraft.replace("Chunk 2 (聊天正文):", "Chunk 1 (聊天正文):") + exactDispatch + exactAnswer,
]) {
    const checked = structural(raw, 3);
    assert.equal(checked.answer, raw);
    assert.equal(checked.draft, undefined);
}
console.log("PASS exact separate rehearsals and ambiguous/teaching negative cases.");

const {plannedAnswer,plannedPanel,plannedBody,officialPlan,primaryPlan,positiveHandoff,plannedFencedDraft,plannedCountedDraft,quotedRow}=require("./chat-planned-rehearsal-fixtures.cjs");
for(const draft of [plannedFencedDraft,plannedCountedDraft]){
    const prefix=draft+positiveHandoff,raw=prefix+plannedAnswer;
    for(const size of [1,7,raw.length]){
        const f=createChatReplyFilter(true,"custom",true,undefined,true);
        let preview="";for(let i=0;i<raw.length;i+=size)preview+=f.push(raw.slice(i,i+size));
        assert.equal(preview,"");
        assert.equal(f.flush(),plannedAnswer);
        assert.equal(f.recoveredDraft,prefix);assert.equal(f.original,raw);
        const a=parseAIResponse(plannedAnswer,[]);
        assert.deepEqual(a.parts.map(p=>p.mediaType||p.content),["我已经到站了。","sticker","记得带伞。"]);
    }
}
// Correlated planned provenance must not accidentally bypass an earlier
// legacy tutorial rejection through the old proof/dispatch branch.
const legacyTeachingWithPlan=[
    "请看下面的格式。","下面给你演示这个教程。",primaryPlan,
    "当前系统时间：2030年01月02日18:05。","对方消息时间：18:01。",
    "检查输出格式：","来构思聊天正文：","核对字符数：",
    "Chunk 1:","```",plannedPanel,"```",
    "Chunk 2:","```",plannedBody,"```",
    "开始调用 `append_chunk`。",plannedAnswer,
].join("\n");
for(const raw of [
    legacyTeachingWithPlan,
    legacyTeachingWithPlan.replace("下面给你演示这个教程。","这段是教程示例。"),
    "这段是我在检查插件日志，不是角色的回复。\n以下原始内容请你逐段核对：\n"+plannedFencedDraft+positiveHandoff+plannedAnswer,
]){
    for(const correlated of [false,true])for(const size of [1,7,raw.length]){
        const checked=structural(raw,size,"custom",undefined,correlated);
        assert.equal(checked.answer,raw);assert.equal(checked.draft,undefined);
    }
}
for(const raw of [
    "下面给你演示一个调用教程。\n"+plannedFencedDraft+positiveHandoff+plannedAnswer,
    plannedFencedDraft.replace(officialPlan,"\x60\x60\x60text\n"+officialPlan+"\n\x60\x60\x60")+positiveHandoff+plannedAnswer,
    plannedFencedDraft.replace(officialPlan,"当前时间：18:05。")+positiveHandoff+plannedAnswer,
    plannedFencedDraft.replace("计算字符数：","计算字符数：\n接下来给你演示这个教程。")+positiveHandoff+plannedAnswer,
    plannedFencedDraft+"不要调用 `append_chunk`。\n"+plannedAnswer,
    plannedFencedDraft+"如何调用 `append_chunk`？\n"+plannedAnswer,
    ...["请勿调用 append_chunk。","不必调用 append_chunk。","可以不调用 append_chunk。","调用 append_chunk 仅是示例，不要实际执行。","No need to call append_chunk.","调用 append_chunk 这几个字只是一段格式说明。","准备调用 append_chunk 仅是示例，不要实际执行。","准备调用 append_chunk。只是演示。","现在可以调用 append_chunk 吗？"].map(line=>plannedFencedDraft+line+"\n"+plannedAnswer),
    "你可以把以下完整格式保存起来，再照着写。\n"+plannedFencedDraft+positiveHandoff+plannedAnswer,
    "这是我写给你的可运行格式例子。\n"+plannedFencedDraft+positiveHandoff+plannedAnswer,
    plannedFencedDraft+"> "+positiveHandoff+plannedAnswer,
    plannedFencedDraft+positiveHandoff+plannedAnswer.replace("小雨","大雨"),
    plannedFencedDraft+positiveHandoff+plannedAnswer.replace("记得带伞。","不用带伞。"),
    plannedCountedDraft.replace(quotedRow("地点=车站"),quotedRow("地点=书店"))+positiveHandoff+plannedAnswer,
    plannedCountedDraft.replace("3. "+quotedRow("记得带伞。"),"4. "+quotedRow("记得带伞。"))+positiveHandoff+plannedAnswer,
    plannedCountedDraft.replace(quotedRow("[状态栏]")+"\n"+quotedRow("天气=小雨"),quotedRow("[状态栏]")+"\n"+quotedRow("心情=平静"))+positiveHandoff+plannedAnswer,
    plannedAnswer+"\n"+plannedFencedDraft+positiveHandoff+plannedAnswer,
    plannedFencedDraft+positiveHandoff+plannedAnswer+"\n"+positiveHandoff+plannedAnswer,
]){
    for(const correlated of [false,true]){
        const checked=structural(raw,3,"custom",undefined,correlated);
        assert.equal(checked.answer,raw);assert.equal(checked.draft,undefined);
    }
}
for(const draft of [plannedFencedDraft,plannedCountedDraft]){
    const raw=draft+positiveHandoff+plannedAnswer;
    const ordinary=structural(raw,3);
    assert.equal(ordinary.answer,raw,"an uncorrelated online tutorial must not be treated as a scheduled review");assert.equal(ordinary.draft,undefined);
}
console.log("PASS scheduled plan proof, exact fenced/count rehearsals, privacy-safe fixture and teaching/negation/conflict controls.");

// Terminal custom envelope, field order and repeated dialogue prove a
// rehearsal without depending on its language or exact send-transition prose.
// All fixture values below are synthetic; never store a user's actual reply.
const schemaKeys = ["心情","地点","天气","下一步"];
const simpleRows = ["心情=轻松","地点=书店","天气=晴","下一步=去买咖啡"];
const formalPanel = ["[状态栏]",...simpleRows,"[/状态栏]"].join("\n");
const emptyPanel = ["[状态栏]",...schemaKeys.map(k=>k+"="),"[/状态栏]"].join("\n");
const speechRows = ["我在书店看完了。","要不要一起去喝咖啡？","等你回来再出门。","别忘了带你的伞。"];
const terminalAnswer = formalPanel + "\n\n[表情包:微笑]\n\n" + speechRows.join("\n\n");
const protocolIntro = "To reply properly, I should check context.\n1. Current time: 2030-01-06 12:00.\n<chat_output_format>\n";
const rehearsalRows = simpleRows.map((r,i)=>"- "+r+(i===2?" (reviewed)":"")).join("\n");
const rehearsalBody = [speechRows[0],speechRows[1],"先坐在这儿等你。",speechRows[3]].join("\n\n");
const countedBody = speechRows.slice(0,2).map((r,i)=>(i+1)+". `"+r+"` ("+r.length+" chars)").join("\n");
const schemaFence = "\n```text\n"+emptyPanel+"\n```\n";
const meta = protocolIntro + rehearsalRows + "\n\n" + rehearsalBody + "\n\n" + countedBody + "\nDraft actions: [邀请见面] not for this turn.\n";
const handoffs = ["Ready to send via `append_chunk`.","好了，不再检查了。","ここから送信します。","Terminé.","", "任意措辞，无固定关键词。"];
for (const handoff of handoffs) {
    const prefix = meta + schemaFence + handoff + "\n";
    for (const raw of [prefix + terminalAnswer,(prefix+terminalAnswer).replaceAll("\n","\r\n"), (prefix+terminalAnswer).replaceAll("<chat_output_format>","<custom_format>").replaceAll("append_chunk","send")]) {
        const expected = raw.slice(raw.lastIndexOf("\n[状态栏]")+1);
        const expectedDraft = raw.slice(0,raw.lastIndexOf("\n[状态栏]")+1);
        for (const correlated of [true,false]) for (const size of [1,7,73,raw.length]) {
            const r = structural(raw,size,"custom",undefined,correlated);
            assert.equal(r.answer,expected);
            assert.equal(r.draft,expectedDraft);
            assert.equal(r.original,raw);
            assert.equal(r.provisional,"");
            assert.deepEqual(parseActionTags(r.answer).actions,[]);
        }
    }
}
const candidate = meta + schemaFence + handoffs[0] + "\n" + terminalAnswer;
for (const bad of [
    "Below is an example tutorial.\n"+candidate,
    "这是供你参考的模板。\n"+candidate,
    "你可以把下面的格式保存下来再照做。\n"+candidate,
    "已经准备好。\n接下来给你演示这个教程。\n"+candidate,
    terminalAnswer+"\n\n"+candidate,
    candidate.replace(schemaFence,"\n"),
    candidate.replace(rehearsalRows,"- 心情=紧张\n- 地点=家\n- 天气=阴\n- 下一步=吃饭"),
    candidate.replace(rehearsalBody,"这不是回复正文。"),
    candidate.replace(emptyPanel,emptyPanel.replace("天气=","颜色=")),
    candidate.replace(terminalAnswer,terminalAnswer.replace("心情=轻松","心情=")),
    candidate+"\n\n"+terminalAnswer,
    candidate.replace(handoffs[0], "接下来给你演示这个教程。"),
    candidate.replace(handoffs[0], "不要发送以下内容，仅作为范例。"),
    candidate.replace(handoffs[0], "[状态栏]\n残缺=不完整"),
    candidate.replace(handoffs[0], "“") + "\n”",
    candidate.replaceAll("<chat_output_format>","<custom_format>").replaceAll("append_chunk","send").replace(countedBody, speechRows.slice(0,2).map((r,i)=>(i+1)+". `"+r+"` (第"+(i+1)+"页)").join("\n")),
    candidate.replace(terminalAnswer,"```text\n"+terminalAnswer+"\n```"),
    candidate.replace(terminalAnswer,formalPanel),
]) {
    for(const correlated of [true,false]){
        const r=structural(bad,7,"custom",undefined,correlated);
        assert.equal(r.answer,bad);
        assert.equal(r.draft,undefined);
    }
}
for (const mode of ["off","native"]) assert.equal(structural(candidate,7,mode).answer,candidate);
assert.equal(structural(candidate,7,"custom",["小林"]).answer,candidate);
console.log("PASS structural terminal schema, populated rehearsal, body echoes, arbitrary transition language and negative examples.");

// Proof B must depend on captured contract + independently identified turn
// context. An ordinary format explanation or example is not a lost draft.
{
    const {schemaNames,schemaAnswer,schemaPlan,contextNames} = require("./chat-planned-rehearsal-fixtures.cjs");
    const raw=schemaPlan+schemaAnswer;
    for(const size of [1,13,raw.length]){
        const r=structural(raw,size,"custom",undefined,false,schemaNames,contextNames);
        assert.equal(r.answer,schemaAnswer);
        assert.equal(r.draft,schemaPlan);
        assert.equal(r.provisional,"");
    }
    for(const bad of [
        schemaPlan.replace("用户小宁刚刚给林舟发了几条消息。","好的，我来整理一下。")+schemaAnswer,
        schemaPlan.replace("1. 对方想买一本书。\n2. 对方正在门口等。\n","")+schemaAnswer,
        "下面是给你参考的教程。\n"+raw,
        raw+"\n"+schemaAnswer.replace("位置=书店","位置=家"),
        raw+"\n"+schemaAnswer.replace("要不要一起来挑书？","你先回家吧。"),
        ...["不要调用 append_chunk。","以下内容请勿发给对方。","Do not send this response.","这是测试内容，不是正式回复。","不必发送下面这些内容。"].map(x=>schemaPlan+x+"\n"+schemaAnswer),
        schemaPlan+schemaAnswer+"\n[表情包:没闭合",
        schemaPlan+schemaAnswer+"\n```\n残缺的围栏",
    ]) assert.equal(structural(bad,7,"custom",undefined,false,schemaNames,contextNames).answer,bad);
    assert.equal(structural(raw,7,"custom",undefined,false).answer,raw);
    assert.equal(structural(raw,7,"custom",undefined,false,["不同字段"],contextNames).answer,raw);
    assert.equal(structural(raw,7,"custom",undefined,false,schemaNames,{characterName:"其他角色",userName:"其他人"}).answer,raw);
}
for(const bad of [
    candidate.replace(handoffs[0],"不要调用 append_chunk。"),
    candidate.replace(terminalAnswer,"[内心]\n"+terminalAnswer+"\n[/内心]"),
    candidate+"\n```\n残缺围栏",
    candidate+"\n[表情包:残缺",
    candidate+"\n"+schemaFence+terminalAnswer,
]) assert.equal(structural(bad,7).answer,bad);
console.log("PASS trusted contract and participants, weak-outline negative cases, ambiguity and unclosed markers.");

// Provider rehearses the complete status and body in independent literal
// blocks, then repeats them as actual output. Synthetic counterpart of a
// new proactive report: no protocol XML or fixed opening heading is needed.
{
    const names=["心情","地点","天气","计划"];
    const panel=["[状态栏]","心情=轻松","地点=书店","天气=晴","计划=去喝咖啡","[/状态栏]"].join("\n");
    const body="我刚看完书。\n\n[表情包:微笑]\n\n等你一起去买咖啡。";
    const answer=panel+"\n\n"+body;
    const kickoff=["录入信息提示：","现在是主动联系任务。","当前气泡显示时间和叙事时间：2030年1月6日16:16，星期五。","距离计时基准消息（13:24）：2小时51分钟。"].join("\n");
    const rehearsal=[kickoff,"核对规则和约束：","状态栏字段和顺序需要核对。","先检查长度：","让我们精确数一下Chunk 1的字数：","```",panel,"```","总计：40个字符。","Chunk 2（正文部分）：","```",body,"```","确认表情包名称。",""].join("\n");
    const handoff="直接连续调用两次 `append_chunk` 即可。\n";
    const raw=rehearsal+handoff+answer;
    for(const input of [raw,raw.replaceAll("\n","\r\n")]) {
        const boundary=input.lastIndexOf("\n[状态栏]")+1;
        for(const correlated of [false,true])for(const size of [1,13,511,input.length]){
            const r=structural(input,size,"custom",undefined,correlated,names);
            assert.equal(r.answer,correlated?input.slice(boundary):input);assert.equal(r.draft,correlated?input.slice(0,boundary):undefined);
            if(correlated)assert.equal(r.original,input);assert.equal(r.provisional,"");
        }
    }
    // A normal response, altered/reordered rehearsal, quoted example, missing
    // time provenance, wrong selected schema or negative dispatch stays intact.
    for(const variant of [
        "下面给你演示这个教程。\n"+raw,
        "以下是我整理出来的错误日志，请看：\n"+raw,
        "这是调试记录，我们来解释它：\n"+raw,
        "这是从旧聊天备份复制来的内容，照原样留档。\n"+raw,
        raw.replace(kickoff,"`"+kickoff+"`"),
        raw.replace("```\n"+panel+"\n```","<blockquote>\n```\n"+panel+"\n```\n</blockquote>"),
        raw.replace("```\n"+body+"\n```","<blockquote>\n```\n"+body+"\n```\n</blockquote>"),
        raw.replace("当前气泡显示时间和叙事时间：2030年1月6日16:16，星期五。","“当前气泡显示时间和叙事时间：2030年1月6日16:16，星期五。”"),
        raw.replace("核对规则和约束：","下面给你演示如何使用 append_chunk 的教程。"),
        raw.replace("现在是主动联系任务。","想象这里是一个主动联系任务。"),
        raw.replace("距离计时基准消息（13:24）：2小时51分钟。","基准不明。"),
        raw.replace("当前气泡显示时间和叙事时间：2030年1月6日16:16，星期五。","来自教程的一个时间。"),
        raw.replace(handoff,"不要调用两次 `append_chunk`。\n"),
        raw.replace(handoff,"如何连续调用两次 `append_chunk`？\n"),
        rehearsal+handoff+"<blockquote>以下只是范例，不要发送。</blockquote>\n"+answer,
        rehearsal+handoff+"```\n以下只是范例，不要发送。\n```\n"+answer,
        rehearsal+handoff+answer.replace("晴","雨"),
        rehearsal+handoff+answer.replace("咖啡","茶"),
        rehearsal+handoff+"```\n"+answer+"\n```",
        answer+"\n"+raw,
        raw+"\n\n"+answer,
    ])for(const correlated of [false,true]){
        const r=structural(variant,7,"custom",undefined,correlated,names);
        assert.equal(r.answer,variant);assert.equal(r.draft,undefined);
    }
    assert.equal(structural(raw,7,"custom",undefined,true,["气温","地点","天气","计划"]).answer,raw);
    for(const shortBody of ["我到家了。","[表情包:微笑]"]){
        const shortRaw=raw.replaceAll(body,shortBody);
        const shortResult=structural(shortRaw,1,"custom",undefined,true,names);
        assert.equal(shortResult.answer,panel+"\n\n"+shortBody);
        assert.equal(shortResult.draft,rehearsal.replaceAll(body,shortBody)+handoff);
    }
    assert.equal(structural(answer,7,"custom",undefined,true,names).answer,answer);
}
console.log("PASS proactive exact split rehearsal, complete draft retention and terminal boundary.");

// Real-time planning can precede the envelope, or leak into the body after
// a fully valid envelope. Exercise complete and split provider responses.
const activeFields = ["天气", "心情", "心声"];
const activePanel = "[状态栏]\n天气=晴\n心情=放松\n心声=想见你\n[/状态栏]\n";
const plannedPhoto = "[照片:草稿样例]\n[朋友圈]拟稿[/朋友圈]\n";
const actualText = "到家了。";
const preflights = [
    "查一下当前时间和上下文。\n当前系统时间：2030年1月2日21:55。\n上一条角色的回复时间是20:36。\n需要注意的规则：\n先核对状态栏字段。\n拟定聊天正文：\n",
    "我需要先确认这一轮的输出格式。\n本轮当地时间为2030年1月2日21:55。\n用户最后一条消息时间：20:36。\n核对状态栏字段：\n草拟角色回复：\n",
    "Let me review the context.\nCurrent system time: 2030-01-02 21:55.\nLast assistant reply time: 20:36.\nCheck the status panel fields.\nDraft the chat reply:\n",
    "先检查当前上下文。\nCurrent time: 21:55。上一条角色的回复时间是20:36。\n需要注意的规则：\nDraft message:\n",
];
for (const preflight of preflights) {
    const draft = preflight + plannedPhoto;
    for (const [raw, expectedDraft, expected] of [
        [draft + activePanel + actualText, draft, activePanel + actualText],
        [activePanel + draft + "最终回复：\n" + actualText, draft, activePanel + actualText],
        [activePanel + draft + "好，直接发：" + actualText, draft, activePanel + actualText],
        [draft + "Here is the actual message:\n" + activePanel + actualText, draft, activePanel + actualText],
        [draft + "现在直接发：\n" + native, draft, native],
        [native.slice(0, -plain.length) + draft + "最终回复：\n" + plain, draft, native],
        [draft + "Final reply:\n" + plain, draft, plain],
    ]) {
        const mode = expected === native ? "native" : expected === plain ? "off" : "custom";
        for (const size of [1, 7, raw.length]) {
            const result = structural(raw, size, mode, undefined, false, mode === "custom" ? activeFields : undefined);
            assert.equal(result.answer, expected, raw);
            assert.equal(result.draft, expectedDraft, raw);
            assert.equal(result.original, raw, raw);
            assert.equal(result.provisional, "", raw);
            assert.deepEqual(parseActionTags(result.answer).actions, []);
            assert.ok(parseAIResponse(result.answer, []).parts.every(part => part.mediaData?.label !== "草稿样例"));
        }
    }
    for (const raw of [draft, preflight + activePanel + plannedPhoto, activePanel + draft,
        activePanel + draft + "正式回复：\n" + actualText + "\n最终回复：\n" + actualText]) {
        for (const size of [1, 7, raw.length]) {
            const result = structural(raw, size, "custom", undefined, false, activeFields);
            assert.equal(result.answer, "", raw);
            assert.equal(result.provisional, "", raw);
            assert.equal(result.unresolved, raw, raw);
        }
    }
}
const twoLabels = "思考过程：\n先想一想她现在最想听到什么。\n";
for (const size of [1, 7, 99]) {
    const raw = twoLabels + "最终回复：\n" + activePanel + actualText;
    assert.equal(structural(raw, size).answer, activePanel + actualText);
    assert.equal(structural(raw, size).draft, twoLabels);
    const after = structural(activePanel + twoLabels + "最终回复：" + actualText, size);
    assert.equal(after.answer, activePanel + actualText);
    assert.equal(after.draft, twoLabels);
    assert.equal(after.provisional, "");
    assert.equal(structural(twoLabels + "最终回复：\n" + actualText, size, "off").answer, actualText);
}
for (const raw of [
    twoLabels + "下面给你演示一个教程。\n最终回复：\n" + activePanel + actualText,
    activePanel + actualText + "\n我转发一个例子。\n" + preflights[0] + plannedPhoto,
    activePanel + "“\n" + preflights[0] + plannedPhoto + "最终回复：\n" + actualText + "\n”",
    activePanel + "```text\n" + preflights[0] + plannedPhoto + "最终回复：\n" + actualText + "\n```",
    activePanel + "[引用:查一下当前时间和上下文。]我把钟校准了。",
    activePanel + "查一下当前时间和上下文。\n" + actualText,
]) {
    for (const size of [1, 7, raw.length]) {
        const result = structural(raw, size, "custom", undefined, false, activeFields);
        assert.equal(result.answer, raw);
        assert.equal(result.draft, undefined);
        assert.equal(result.unresolved, undefined);
    }
}
const streamingBody = createChatReplyFilter(true, "custom", true, undefined, false, activeFields);
assert.equal(streamingBody.push(activePanel), "");
assert.equal(streamingBody.push(actualText), activePanel + actualText);
assert.equal(streamingBody.push("[照片:真实照片]"), "[照片:真实照片]");
assert.equal(streamingBody.flush(), "");
const longReview = "我先把刚才所发生的一些事情仔仔细细重新想一遍再来检查上下文。\n"
    + "当前系统时间：2030年1月2日21:55。\n上一条角色的回复时间是20:36。\n需要注意的规则：\nDraft message:\n[照片:草稿样例]\n";
for (const size of [1, 13, 1024]) {
    const result = structural(longReview + "Final reply:\n" + actualText, size, "off");
    assert.equal(result.provisional, "");
    assert.equal(result.answer, actualText);
    assert.equal(result.draft, longReview);
}
for (const tag of ["think", "thinking", "thought", "reasoning", "思考", "思考过程", "推理过程"]) for (const size of [1, 7, 1024]) {
    const thought = `中文 review。\n${plannedPhoto}`;
    const markup = `<${tag}>${thought}</${tag}>`;
    for (const raw of [markup + "\n" + activePanel + actualText, activePanel + markup + "\n" + actualText]) {
        const result = structural(raw, size, "custom", undefined, false, activeFields);
        assert.equal(result.answer, activePanel + actualText);
        assert.equal(result.draft, thought);
        assert.equal(result.original, raw);
        assert.equal(result.provisional, "");
    }
    const incomplete = `<${tag}>${thought}${activePanel}${actualText}`;
    assert.equal(structural(incomplete, size).unresolved, incomplete);
    const quote = `示例代码：\n\`\`\`text\n${markup}\n\`\`\``;
    assert.equal(structural(quote, size).answer, quote);
    const heart = `[状态栏]\n天气=晴\n心情=放心\n心声=<${tag}>想见你。</${tag}>\n[/状态栏]\n${actualText}`;
    assert.equal(structural(heart, size, "custom", undefined, false, activeFields).answer, heart);
}
console.log("PASS Chinese and mixed provider planning, first-body streaming gate, standalone and explicit boundaries, inert draft media, and quoted controls.");
