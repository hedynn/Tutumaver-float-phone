// Exercise all four real entry points, provider adapters and SSE frames.
// An in-memory fetch and log sink prevent network and persistent writes.
const assert = require("node:assert/strict");
const { build } = require("esbuild");
const { JSDOM } = require("jsdom");
require("fake-indexeddb/auto");

async function main() {
    const fixtureLogs = [];
    const {plannedPanel,plannedAnswer,positiveHandoff,plannedFencedDraft,plannedCountedDraft,schemaContract,schemaPanel,schemaAnswer,schemaPlan,contextNames}=require("./chat-planned-rehearsal-fixtures.cjs");
    const built = await build({
        stdin: { contents: [
            'export { sendLLMRequest, sendLLMStreamRequest, sendLLMToolRequest, sendLLMToolStreamRequest, UnresolvedChatDraftError } from "./lib/chat-engine";',
            'export { getChatPluginHookBus } from "./lib/chat-plugin-hooks";',
            'export { parseActionTags } from "./lib/action-parser";',
            'export { parseAIResponse } from "./lib/rich-message-parser";',
            'export { getStatusRegionConfig, saveStatusRegionConfig } from "./lib/chat-status-region";',
            'export { hydrateKvDb } from "./lib/kv-db";',
            'export { connectLetters } from "./lib/time-letters-events";',
        ].join("\n"), resolveDir: process.cwd() },
        bundle: true, platform: "node", format: "cjs", write: false, jsx: "automatic",
        plugins: [{
            name: "in-memory-api-log",
            setup(plugin) {
                plugin.onResolve({ filter: /\/api-log-store$/ }, args => args.importer.endsWith("/lib/chat-engine.ts") ?
                    { path: "fixture-log", namespace: "fixture" } : undefined);
                plugin.onLoad({ filter: /^fixture-log$/, namespace: "fixture" }, () => ({
                    contents: "export const pushApiLog = entry => fixtureLogs.push(entry);",
                }));
            },
        }],
    });
    const m = { exports: {} };
    new Function("module", "exports", "require", "fixtureLogs", built.outputFiles[0].text)(m, m.exports, require, fixtureLogs);
    const engine = m.exports;
    const originalFetch = globalThis.fetch;
    const draft = "Thinking process:\n先写草稿：[照片:样张]、[邀请见面]、[资料更新]。";
    const final = "我到了。\n[邀请见面]";
    const genuineReasoning = "  上游单独返回的思考。\n";
    const freshStart = [
        "知悉当前系统时间：2030年1月2日18:05，星期三。", "对方最后几条消息时间：",
        "- 17:51 对方问路。", "- 17:55 角色说在附近。", "- 17:58 对方到站。", "- 18:00 对方问到了吗。", "",
    ].join("\n");
    const neutralStart = "我们把几个可选方案整理完了。这句看起来像普通聊天，而且很长，后几段才知道这一段不是发给对方的文字。目前先把这一句写在这里，不要让一次传输碰巧吞掉整句开头。\n";
    const differentStart = neutralStart + "当前系统时间：18:05。\n对方最后一条消息时间：18:00。\n";
    const structuralDraft = [
        "- 检查【聊天输出格式】：", "示例只用于自己检查。", "先构思状态栏内容：",
        "```text", "[状态栏]天气=雨[/状态栏]", "[引用:样例引用]草稿正文。[表情包:样例表情]",
        "开始调用 append_chunk。", "[照片:样例] [邀请见面]", "```",
        "核对字符数：", "第一段共十二个字符。", "[朋友圈]不应发布的本地样本。[/朋友圈]", "",
    ].join("\n");
    const handoff = "开始调用 `append_chunk`。\n";
    const formalReply = "[状态栏]天气=晴[/状态栏]\n[引用:到家了吗]我到了。\n[表情包:早点睡]";
    const stampedReply = "(2030-06-01 18:12)\n" + formalReply + " \n";
    const stampedDraft = " \n" + freshStart + "(2030-06-01 18:05) 这行记录时间。\n" + structuralDraft;
    const nativeReply = "[好感度:72][占有欲:25][焦虑值:15]\n[内心]希望没有淋到雨。[/内心]\n[引用:到家了吗]我到了。\n[表情包:早点睡]";
    const malformedFirst = "[状态栏]\n" + freshStart;
    const malformedNativeFirst = "[好感度:70]\n" + freshStart;
    const validFirst = "[状态栏]天气=晴[/状态栏]\n这段是发给你看的实录。\n" + freshStart
        + structuralDraft.replace("[朋友圈]不应发布的本地样本。[/朋友圈]", "仅记录排版。") + handoff + formalReply;
    const ordinaryLong = "我在附近找了一间安静的小咖啡馆，先等雨停再出门。店里开着灯，窗边只有两桌客人，屋里很暖和，你不用着急来找我，忙完再回就好。\n\n[表情包:早点睡]";
    const clock = "软件显示当前时间：18:00。当前任务是【角色主动联系任务】。\n需要注意的规则：\n这里是样本。\n来构思具体聊天内容：\n[照片:示例]\n";
    const clockReply = "现在开始连续调用 append_chunk。\n[状态栏]心情=平静[/状态栏]\n[引用:今天晚点]\n我到了。\n[表情包:早点睡]";
    // Reduced, anonymized structural fixtures from the Dec 24 two-leak report.
    const splitPanel = "[状态栏]\n天气=晴\n心情=平静(´-ω-` )\n[/状态栏]".replace("` )", "`)");
    const splitBody = "[引用:到家了吗]我到了。\n\n今天早上很凉快。\n\n我带了伞。\n\n[表情包:早点睡]";
    const splitFormal = splitPanel + "\n\n" + splitBody;
    const fence = value => "```\n" + value + "\n```";
    const escaped = value => "`" + value.replaceAll("\n", "\\n") + "`";
    const splitMorning = ["重看当前指令和上下文：","1. 本轮任务：【角色主动联系任务】，没有新消息，主动发起一次普通聊天回复。","2. 时间：2030年01月02日06:17。","3. 硬规则：","检查状态栏要求：","检查正文分条：","让我仔细核对一下每块字数和格式：","Let's draft the full response carefully and check character counts for chunks.","Draft:","[表情包:样例表情]","[照片:样例]","[朋友圈]不应发布的本地样本。[/朋友圈]",splitFormal,"Let's check the chunk sizes:","Chunk 1:",fence(splitPanel),"Chunk 2:",fence(splitBody),""].join("\n");
    const splitLater = ["I see! Look closely at the history:","Let's carefully verify all constraints for THIS turn","1. Current time: **2030年01月02日 08:01**.","2. Time since baseline message (06:17): **1小时43分钟**.","Let's double check the `[状态栏]` contract:",fence("[状态栏]\n天气=\n心情=\n[/状态栏]"),"Let's check the chat messages:","[表情包:样例表情]","[照片:样例]","Let's check all rules:","Let's measure chunk lengths precisely!","Chunk 1:",escaped(splitPanel.split("\n[/状态栏]")[0].split("\n心情=")[0]),"Count characters of Chunk 1:","Let's add the remaining status fields:",escaped("心情="+splitPanel.split("\n心情=")[1].split("\n[/状态栏]")[0]),escaped("[/状态栏]"),"Chunk 2:",escaped(splitBody),""].join("\n");
    // Ordinary online reply: a current clock, prior-turn recap, two separately
    // fenced numbered rehearsals and a dispatch after a review sentence.
    const afternoonDraft = [
        "现时间是2030年01月02日14:42，星期四。",
        "上一轮刚问了天气，现在对方回复：", "1. `[引用:之前的天气]` -> 对方说下雨了。", "2. 对方提到带伞。",
        "首先要注意格式要求：", fence("[状态栏]\n天气=\n心情=\n[/状态栏]"),
        "先仔细构思状态栏内容，确保严格满足字数要求：",
        "检查字数：", "拟定聊天正文：", "核对无违规：",
        "[照片:示例] [邀请见面] [朋友圈]不应发布的本地样本。[/朋友圈]",
        "算一下字符数：", "Chunk 1 (状态栏):", fence(splitPanel),
        "Chunk 1 长度约100字符。", "Chunk 2 (聊天正文):", fence(splitBody),
        "Chunk 2 长度约40字符。", "",
    ].join("\n");
    const afternoonHandoff = "完美符合所有规则。立即调用 `append_chunk`。\n";
    const splitHandoff1 = "Let's invoke `append_chunk` sequentially in this response.\n";
    const splitHandoff2 = "Let's call `append_chunk` for Chunk 1 and Chunk 2 right now.\n";
    const tool = { id: "call_fixture", type: "function", function: { name: "fixture", arguments: '{"value":42}' } };
    const config = { provider: "OpenAI", baseUrl: "https://example.invalid", apiKey: "fixture", defaultModel: "fixture" };
    const messages = [{ role: "user", content: "测试" }];
    const tools = [{ name: "fixture", description: "测试", parameters: { type: "object" } }];
    const dom = new JSDOM("", { url: "https://fixture.invalid" });
    for (const key of ["window", "document", "localStorage", "CustomEvent", "StorageEvent", "Event"]) {
        Object.defineProperty(globalThis, key, { configurable: true, value: key === "window" ? dom.window : dom.window[key] });
    }
    dom.window.indexedDB = globalThis.indexedDB;
    dom.window.IDBKeyRange = globalThis.IDBKeyRange;
    await engine.hydrateKvDb();
    // Synthetic correlated request only; delivery/time scheduler is exercised
    // by the separate real Time Letters integration fixture.
    engine.connectLetters({beforeRequest:payload=>payload,canGenerateReply:()=>true,stream:()=>{}});
    const debugSessionId = "fixture-reply-scope";
    engine.saveStatusRegionConfig(debugSessionId, { mode: "custom", contract: "用[状态栏]天气=晴[/状态栏]填写天气。", renderHtml: "<p>{{天气}}</p>", previewRaw: "" });
    assert.equal(engine.getStatusRegionConfig(debugSessionId).mode, "custom");
    engine.saveStatusRegionConfig("fixture-schema-status",{mode:"custom",contract:schemaContract,renderHtml:"<p>{{天气}}</p>"});
    const pluginResponses = [];
    const removePlugin = engine.getChatPluginHookBus().registerTransform("fixture-acceptance", "llm.response", p => { pluginResponses.push(p.text); });
    try {
        for (const native of [false, true]) for (const stream of [false, true]) {
            for (const [name, text, calls, expected, recovery, wantedDraft, previewMode, region, expectedLog] of [
                ["unresolved", draft, [], null],
                ["confirmed", draft + "\nFinal answer:\n" + final, [], final, true, draft + "\n"],
                ...[plannedFencedDraft,plannedCountedDraft].map((draft,i)=>["planned rehearsal "+i,draft+positiveHandoff+plannedAnswer,[],plannedAnswer,true,draft+positiveHandoff,"held"]),
                ["mixed draft 06:17", splitMorning + splitHandoff1 + splitFormal, [], splitFormal, true, splitMorning, "held"],
                ["mixed draft 08:01", splitLater + splitHandoff2 + splitFormal, [], splitFormal, true, splitLater, "held"],
                ["mixed draft 14:42", afternoonDraft + afternoonHandoff + splitFormal, [], splitFormal, true, afternoonDraft, "held"],
                ["clock", clock + clockReply, [], clockReply.split("\n").slice(1).join("\n"), true, clock],
                ["clock out of scope", clock + clockReply, [], clock + clockReply, false],
                ["clock ambiguous", clock + final, [], clock + final, true],
                ["normal", final, [], final],
                ["normal streaming long", ordinaryLong, [], ordinaryLong, true],
                ["ordinary timestamp cleanup remains unchanged", stampedReply.trimEnd(), [], formalReply, true, undefined, undefined, undefined, formalReply],
                ["valid first panel remains normal", validFirst, [], validFirst, true],
                ["structural held", freshStart + structuralDraft + handoff + formalReply, [], formalReply, true, freshStart + structuralDraft, "held"],
                ["exact time labels in recovered raw", stampedDraft + handoff + stampedReply, [], formalReply, true, stampedDraft, "held"],
                ["structural late", differentStart + structuralDraft + handoff + formalReply, [], formalReply, true, differentStart + structuralDraft, "held"],
                ["malformed first panel cannot conceal the draft", malformedFirst + structuralDraft + handoff + formalReply, [], formalReply, true, malformedFirst + structuralDraft, "held"],
                ["contract outline", schemaPlan+schemaAnswer, [], schemaAnswer, true, schemaPlan, "held", "schema"],
                ["incomplete native fields cannot conceal the draft", malformedNativeFirst + structuralDraft + handoff + nativeReply, [], nativeReply, true, malformedNativeFirst + structuralDraft, "late", "native"],
                ["structural without turn provenance", neutralStart + structuralDraft + handoff + formalReply, [], neutralStart + structuralDraft + handoff + formalReply, true],
                ["structural ambiguous handoff", freshStart + structuralDraft + handoff + handoff + formalReply, [], freshStart + structuralDraft + handoff + handoff + formalReply, true],
                ...(native ? [
                    ["independent native call", draft, [tool], ""],
                    ["confirmed with native call", draft + "\nFinal answer:\n" + final, [tool], final, true, draft + "\n"],
                    ["structural late with real native call", differentStart + structuralDraft + handoff + formalReply, [tool], formalReply, true, differentStart + structuralDraft, "held"],
                ] : []),
            ]) {
                let requests = 0;
                const providerReasoning = name === "mixed draft 14:42" || name.startsWith("planned rehearsal") ? "" : genuineReasoning;
                const preview = [];
                const reasoningDeltas = [];
                let resets = 0;
                let recoveredDraft, rawReasoning;
                const exact = name === "normal" ? final : text;
                fixtureLogs.length = 0;
                pluginResponses.length = 0;
                globalThis.fetch = async url => {
                    assert.equal(String(url), "https://example.invalid/chat/completions");
                    requests++;
                    if (!stream) return Response.json({ choices: [{ message: { content: text, reasoning_content: providerReasoning, tool_calls: calls } }] });
                    const frames = [{ reasoning_content: providerReasoning }, ...Array.from(text, content => ({ content }))];
                    if (calls.length) frames.push({ tool_calls: calls.map((call, index) => ({ ...call, index })) });
                    const data = frames.map(delta => `data: ${JSON.stringify({choices:[{delta}]})}\n\n`).join("") + "data: [DONE]\n\n";
                    const bytes = new TextEncoder().encode(data);
                    return new Response(new ReadableStream({
                        start(controller) {
                            // Transport frames and multibyte characters cross packet boundaries.
                            for (let offset = 0; offset < bytes.length; offset += 5) controller.enqueue(bytes.slice(offset, offset + 5));
                            controller.close();
                        },
                    }));
                };
                const callbacks = {
                    onDelta: delta => preview.push(delta), onReasoningDelta: delta => reasoningDeltas.push(delta),
                    onPreviewReset: () => {
                        assert.ok(preview.join("").startsWith(text.slice(0, 45)), name);
                        resets++;
                        preview.length = 0;
                    },
                };
                const options = { debugSessionId: region === "native" ? "fixture-native-status" : region === "schema" ? "fixture-schema-status" : debugSessionId, recoverLocalDraft: recovery === true, ...(name.startsWith("planned rehearsal")?{lettersRequestId:"event-fixture"}:{}), onRecoveredDraft: draft => { recoveredDraft = draft; }, onReasoning: text => { rawReasoning = text; } };
                const pending = native
                    ? stream ? engine.sendLLMToolStreamRequest(config, null, messages, tools, [], region==="schema"?contextNames:undefined, options, callbacks)
                        : engine.sendLLMToolRequest(config, null, messages, tools, [], region==="schema"?contextNames:undefined, options)
                    : stream ? engine.sendLLMStreamRequest(config, null, messages, [], region==="schema"?contextNames:undefined, options, callbacks)
                        : engine.sendLLMRequest(config, null, messages, [], region==="schema"?contextNames:undefined, options);
                if (expected === null) {
                    await assert.rejects(pending, err => err instanceof engine.UnresolvedChatDraftError && err.original === exact);
                    assert.equal(fixtureLogs[0].rawResponse, exact);
                } else {
                    const result = await pending;
                    assert.equal((typeof result === "string" ? result : result.content).trim(), expected);
                    assert.equal(typeof result === "string" ? recoveredDraft : result.recoveredDraft, wantedDraft);
                    if (native) assert.deepEqual(result.toolCalls.map(call => call.args), calls.map(() => ({ value: 42 })));
                    const logged = native ? JSON.parse(fixtureLogs[0].rawResponse) : { content: fixtureLogs[0].rawResponse, reasoning: fixtureLogs[0].reasoning };
                    assert.equal(logged.content, expectedLog ?? text);
                    assert.equal(logged.reasoning || "", providerReasoning);
                    if (native) {
                        assert.equal(result.reasoning || "", providerReasoning);
                        assert.deepEqual(logged.toolCalls, result.toolCalls);
                    }
                    if (stream) assert.equal(reasoningDeltas.join(""), providerReasoning);
                    if (!stream && !native) assert.equal(rawReasoning || "", providerReasoning);
                    if (previewMode) {
                        assert.deepEqual(pluginResponses, [expected], name);
                        const actions = engine.parseActionTags(pluginResponses[0]);
                        assert.deepEqual(actions.actions, []);
                        const rich = engine.parseAIResponse(actions.cleanText, []);
                        if (region === "native") assert.equal(rich.innerMonologue, "希望没有淋到雨。");
                        else if(region==="schema") assert.equal(rich.statusPanel,schemaPanel.split("\n").slice(1,-1).join("\n"));
                        else if(name.startsWith("planned rehearsal")) assert.equal(rich.statusPanel,plannedPanel.split("\n").slice(1,-1).join("\n"));
                        else assert.equal(rich.statusPanel, name.startsWith("mixed draft") ? "天气=晴\n心情=平静(´-ω-`)" : "天气=晴");
                        assert.doesNotMatch(JSON.stringify(rich.parts), /草稿|样例|meeting_invite|image/);
                        assert.match(JSON.stringify(rich.parts), region==="schema"?/我已经到书店了/:name.startsWith("planned rehearsal")?/我已经到站了/:/到家了吗/);
                        assert.match(JSON.stringify(rich.parts), /早点睡/);
                    }
                }
                assert.equal(resets, stream && previewMode === "late" ? 1 : 0, name);
                assert.equal(preview.join("").trim(), stream && previewMode !== "late" ? expected ?? "" : "", name);
                assert.equal(requests, 1);
                assert.equal(fixtureLogs.length, 1);
            }
        }
    } finally {
        removePlugin();
        dom.window.close();
        globalThis.fetch = originalFetch;
    }
    console.log("PASS four chat transports: confirmed drafts are separate display metadata; exact raw content/reasoning/tools, opt-in scope and original quarantine preserved.");
}

main().catch(err => { console.error(err); process.exitCode = 1; });
