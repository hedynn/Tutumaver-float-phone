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
    const tool = { id: "call_fixture", type: "function", function: { name: "fixture", arguments: '{"value":42}' } };
    const config = { provider: "OpenAI", baseUrl: "https://example.invalid", apiKey: "fixture", defaultModel: "fixture" };
    const messages = [{ role: "user", content: "测试" }];
    const tools = [{ name: "fixture", description: "测试", parameters: { type: "object" } }];
    try {
        for (const native of [false, true]) for (const stream of [false, true]) {
            for (const [name, text, calls, expected] of [
                ["unresolved", draft, [], null],
                ["confirmed", draft + "\nFinal answer:\n" + final, [], final],
                ["normal", final, [], final],
                ...(native ? [["independent native call", draft, [tool], ""]] : []),
            ]) {
                let requests = 0;
                const preview = [];
                const exact = name === "normal" ? final : text;
                fixtureLogs.length = 0;
                globalThis.fetch = async url => {
                    assert.equal(String(url), "https://example.invalid/chat/completions");
                    requests++;
                    if (!stream) return Response.json({ choices: [{ message: { content: text, tool_calls: calls } }] });
                    const frames = Array.from(text, content => ({ content }));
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
                const callbacks = { onDelta: delta => preview.push(delta) };
                const pending = native
                    ? stream ? engine.sendLLMToolStreamRequest(config, null, messages, tools, [], undefined, undefined, callbacks)
                        : engine.sendLLMToolRequest(config, null, messages, tools, [])
                    : stream ? engine.sendLLMStreamRequest(config, null, messages, [], undefined, undefined, callbacks)
                        : engine.sendLLMRequest(config, null, messages, []);
                if (expected === null) {
                    await assert.rejects(pending, err => err instanceof engine.UnresolvedChatDraftError && err.original === exact);
                    assert.equal(fixtureLogs[0].rawResponse, exact);
                } else {
                    const result = await pending;
                    assert.equal((typeof result === "string" ? result : result.content).trim(), expected);
                    if (native) assert.deepEqual(result.toolCalls.map(call => call.args), calls.map(() => ({ value: 42 })));
                    const logged = native ? JSON.parse(fixtureLogs[0].rawResponse).content : fixtureLogs[0].rawResponse;
                    assert.ok(logged.includes(name === "normal" ? final : "Thinking process:"));
                }
                assert.equal(preview.join("").trim(), stream ? expected ?? "" : "");
                assert.equal(requests, 1);
                assert.equal(fixtureLogs.length, 1);
            }
        }
    } finally {
        globalThis.fetch = originalFetch;
    }
    console.log("Chat engine quarantine, normal delivery and independent native tool regressions passed.");
}

main().catch(err => { console.error(err); process.exitCode = 1; });
