// Exercise request construction only: no transport or API credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies) {
    const exports = {};
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    vm.runInNewContext(outputText, {
        exports, require: (id) => {
            if (id in dependencies) return dependencies[id];
            throw new Error(`Unexpected import ${id}`);
        },
    });
    return exports;
}

const { buildProviderRequest, toLlmRequestMessages } = load('lib/llm-provider-adapter.ts', {
    './api-helpers': {
        buildChatCompletionsUrl: (base) => base + '/chat/completions',
        buildRequestHeaders: () => ({}),
        determineBaseUrl: () => 'https://example.invalid/v1',
        isNativeAnthropicApi: (cfg) => cfg.provider === 'Anthropic',
        isNativeGoogleApi: (cfg) => cfg.provider === 'Google',
    },
    './generation-parameters': { resolveEnabledGenerationParameters: () => new Set() },
});

const system = { role: 'system', content: 'Fixture: general role instructions' };
const lock = { role: 'system', systemPlacement: 'top-level', content: 'Fixture: iCity and virtual-phone lock rules' };
const human = { role: 'user', content: 'Fixture: actual user message' };
const assistant = { role: 'assistant', content: 'Fixture: previous character line' };
const depth = { role: 'system', content: 'Fixture: legacy position-sensitive instruction' };
const synth = 'protocol:synthetic-user';

function wire({ providerKind, body }) {
    if (providerKind === 'gemini') return { system: JSON.stringify(body.systemInstruction), turns: body.contents };
    if (providerKind === 'anthropic') return { system: body.system, turns: body.messages };
    return { system: JSON.stringify(body.messages.filter((x) => x.role === 'system')), turns: body.messages.filter((x) => x.role !== 'system') };
}

for (const provider of ['OpenAI', 'Anthropic', 'Google']) {
    const config = { provider, apiKey: 'test-only', defaultModel: 'fixture' };
    for (const stream of [false, true]) {
        const build = (m, more = {}) => buildProviderRequest(config, null, toLlmRequestMessages(m), { stream, ...more });
        for (const conversation of [[system, lock], [system, assistant, lock], [system, human, assistant, lock]]) {
            const snapshot = JSON.stringify(conversation);
            const req = build(conversation);
            const payload = wire(req);
            assert.equal(JSON.stringify(conversation), snapshot, 'original messages are unchanged');
            assert(payload.system.includes(lock.content));
            assert.equal(payload.system.split(lock.content).length, 2);
            assert(!JSON.stringify(payload.turns).includes(lock.content));
            assert(!JSON.stringify(req.body).includes('systemPlacement'), 'internal routing metadata is not on the wire');
            assert(req.messagesForLog.some(x => x.role === 'system' && x.content === lock.content));
            const users = payload.turns.filter(x => x.role === 'user');
            assert.equal(users.length, 1);
            const hasHuman = conversation.includes(human);
            assert.equal(req.messagesForLog.filter(x => x.marker === synth).length, hasHuman ? 0 : 1);
            assert.equal(JSON.stringify(users[0]).includes(human.content), hasHuman);
            if (!hasHuman) assert.match(JSON.stringify(users[0]), /根据以上内容完成本轮任务/);
        }
        const depthRequest = build([system, human, depth, assistant, lock]);
        const depthPayload = wire(depthRequest);
        assert.equal(depthPayload.system.includes(depth.content), provider === 'OpenAI');
        assert.equal(JSON.stringify(depthPayload.turns).includes(depth.content), provider !== 'OpenAI');
        assert(!depthRequest.messagesForLog.some(x => x.marker === synth));

        const toolCall = { id: 'call_1', name: 'test_tool', args: { q: 'fixture' }, thoughtSignature: 'stub' };
        const toolAnswer = { role: 'tool', content: 'test result', name: toolCall.name, toolCallId: toolCall.id };
        const schema = {
            type: 'object',
            properties: {
                mode: { type: 'integer', enum: [1, 2] },
                config: {
                    type: 'object',
                    properties: { enabled: { type: 'boolean' } },
                    required: ['enabled'],
                    additionalProperties: false,
                },
            },
            required: ['mode'],
            additionalProperties: false,
        };
        const schemaJson = JSON.stringify(schema);
        const request = build([system, human, { role: 'assistant', content: '', toolCalls: [toolCall] }, lock, toolAnswer], {
            tools: [{ name: toolCall.name, description: 'fixture', parameters: schema }],
        });
        const withTools = wire(request);
        if (provider === 'Google') {
            const declaration = request.body.tools[0].functionDeclarations[0];
            assert.equal(declaration.name, toolCall.name);
            assert(!('parameters' in declaration));
            assert.equal(JSON.stringify(declaration.parametersJsonSchema), schemaJson);
            assert.match(request.url, stream ? /:streamGenerateContent\?/ : /:generateContent\?/);
        } else {
            const parameters = provider === 'Anthropic' ? request.body.tools[0].input_schema
                : request.body.tools[0].function.parameters;
            assert.equal(JSON.stringify(parameters), schemaJson);
        }
        assert.equal(JSON.stringify(schema), schemaJson, 'original tool schema is unchanged');
        assert(withTools.system.includes(lock.content));
        assert(!JSON.stringify(withTools.turns).includes(lock.content));
        const end = withTools.turns.slice(-2);
        assert.equal(end[0].role, provider === 'Google' ? 'model' : 'assistant');
        assert.match(JSON.stringify(end[0]), /test_tool/);
        assert.match(JSON.stringify(end[1]), /test result/);
    }
    console.log(`PASS ${provider}: system preservation, neutral fallback, real context, depth, and tool adjacency (stream and non-stream)`);
}
