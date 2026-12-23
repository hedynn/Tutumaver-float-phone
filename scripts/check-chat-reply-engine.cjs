// Exercise all four real entry points, provider adapters and SSE frames.
// An in-memory fetch and log sink prevent network and persistent writes.
const assert = require("node:assert/strict");
const { build } = require("esbuild");

async function main() {
    const fixtureLogs = [];
    const built = await build({
        stdin: { contents: 'export { sendLLMRequest, sendLLMStreamRequest, sendLLMToolRequest, sendLLMToolStreamRequest, UnresolvedChatDraftError } from "./lib/chat-engine";', resolveDir: process.cwd() },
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
    const clock = "软件显示当前时间：18:00。当前任务是【角色主动联系任务】。\n需要注意的规则：\n这里是样本。\n来构思具体聊天内容：\n[照片:示例]\n";
    const clockReply = "现在开始连续调用 append_chunk。\n[状态栏]心情=平静[/状态栏]\n[引用:今天晚点]\n我到了。\n[表情包:早点睡]";
    const tool = { id: "call_fixture", type: "function", function: { name: "fixture", arguments: '{"value":42}' } };
    const config = { provider: "OpenAI", baseUrl: "https://example.invalid", apiKey: "fixture", defaultModel: "fixture" };
    const messages = [{ role: "user", content: "测试" }];
    const tools = [{ name: "fixture", description: "测试", parameters: { type: "object" } }];
    try {
        for (const native of [false, true]) for (const stream of [false, true]) {
            for (const [name, text, calls, expected, recovery, wantedDraft] of [
                ["unresolved", draft, [], null],
                ["confirmed", draft + "\nFinal answer:\n" + final, [], final, true, draft + "\n"],
                ["clock", clock + clockReply, [], clockReply.split("\n").slice(1).join("\n"), true, clock],
                ["clock out of scope", clock + clockReply, [], clock + clockReply, false],
                ["clock ambiguous", clock + final, [], clock + final, true],
                ["normal", final, [], final],
                ...(native ? [
                    ["independent native call", draft, [tool], ""],
                    ["confirmed with native call", draft + "\nFinal answer:\n" + final, [tool], final, true, draft + "\n"],
                ] : []),
            ]) {
                let requests = 0;
                const preview = [];
                const reasoningDeltas = [];
                let recoveredDraft, rawReasoning;
                const exact = name === "normal" ? final : text;
                fixtureLogs.length = 0;
                globalThis.fetch = async url => {
                    assert.equal(String(url), "https://example.invalid/chat/completions");
                    requests++;
                    if (!stream) return Response.json({ choices: [{ message: { content: text, reasoning_content: genuineReasoning, tool_calls: calls } }] });
                    const frames = [{ reasoning_content: genuineReasoning }, ...Array.from(text, content => ({ content }))];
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
                const callbacks = { onDelta: delta => preview.push(delta), onReasoningDelta: delta => reasoningDeltas.push(delta) };
                const options = { recoverLocalDraft: recovery === true, onRecoveredDraft: draft => { recoveredDraft = draft; }, onReasoning: text => { rawReasoning = text; } };
                const pending = native
                    ? stream ? engine.sendLLMToolStreamRequest(config, null, messages, tools, [], undefined, options, callbacks)
                        : engine.sendLLMToolRequest(config, null, messages, tools, [], undefined, options)
                    : stream ? engine.sendLLMStreamRequest(config, null, messages, [], undefined, options, callbacks)
                        : engine.sendLLMRequest(config, null, messages, [], undefined, options);
                if (expected === null) {
                    await assert.rejects(pending, err => err instanceof engine.UnresolvedChatDraftError && err.original === exact);
                    assert.equal(fixtureLogs[0].rawResponse, exact);
                } else {
                    const result = await pending;
                    assert.equal((typeof result === "string" ? result : result.content).trim(), expected);
                    assert.equal(typeof result === "string" ? recoveredDraft : result.recoveredDraft, wantedDraft);
                    if (native) assert.deepEqual(result.toolCalls.map(call => call.args), calls.map(() => ({ value: 42 })));
                    const logged = native ? JSON.parse(fixtureLogs[0].rawResponse) : { content: fixtureLogs[0].rawResponse, reasoning: fixtureLogs[0].reasoning };
                    assert.equal(logged.content, text);
                    assert.equal(logged.reasoning, genuineReasoning);
                    if (native) {
                        assert.equal(result.reasoning, genuineReasoning);
                        assert.deepEqual(logged.toolCalls, result.toolCalls);
                    }
                    if (stream) assert.equal(reasoningDeltas.join(""), genuineReasoning);
                    if (!stream && !native) assert.equal(rawReasoning, genuineReasoning);
                }
                assert.equal(preview.join("").trim(), stream ? expected ?? "" : "");
                assert.equal(requests, 1);
                assert.equal(fixtureLogs.length, 1);
            }
        }
    } finally {
        globalThis.fetch = originalFetch;
    }
    console.log("PASS four chat transports: confirmed drafts are separate display metadata; exact raw content/reasoning/tools, opt-in scope and original quarantine preserved.");
}

main().catch(err => { console.error(err); process.exitCode = 1; });
