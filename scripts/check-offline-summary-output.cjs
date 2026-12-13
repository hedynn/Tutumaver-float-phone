const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies) {
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const exports = {};
    vm.runInNewContext(code, { exports, require: id => dependencies[id] });
    return exports;
}

const requests = [];
let truncate = false;
const api = load('lib/api-helpers.ts', {
    './error-diagnostics': { recordErrorDiagnostic() {} },
    './api-log-store': { pushApiLog() {} },
    './android-native-api': {
        async fetchExternalApi(url, init) {
            const body = JSON.parse(init.body);
            requests.push(body);
            const data = JSON.parse(body.messages[1].content);
            const content = truncate ? '' : data.originalSegment ? '段'.repeat(5000) : '总结';
            const choices = [{ message: { content }, finish_reason: truncate ? 'length' : 'stop' }];
            return { ok: true, text: async () => JSON.stringify({ choices }) };
        }
    }
});
const turns = [{ userContent: '故事'.repeat(32000), assistantContent: '结尾' }];
const start = '2026-12-11T16:00:00Z';
const session = { id: 's', contactId: 'a' };
const summary = load('lib/chat-offline-scene-memory.ts', {
    './api-helpers': api,
    './settings-storage': {
        resolveAuxiliaryApiConfig: () => ({
            provider: 'Custom', baseUrl: 'https://example.invalid', apiKey: 'mock', defaultModel: 'mock'
        }),
        resolveUserIdentity: () => ({ name: '用户' })
    },
    './character-storage': { loadCharacters: () => [] },
    './chat-offline-storage': {
        ensureChatOfflineScene: () => ({ startedAt: start }),
        loadChatOfflineTurns: () => turns,
        assertChatOfflineSceneUnchanged() {},
        loadChatOfflineSceneState: () => ({ archives: [{ id: 'archive', characterId: 'a', turns }] })
    }
});

(async () => {
    assert.equal((await summary.summarizeChatOfflineScene(session)).summary, '总结');
    assert.equal(requests.length, 1);
    assert.deepEqual(JSON.parse(requests[0].messages[1].content).turns, [
        { user: turns[0].userContent, character: '结尾' }
    ]);
    const group = { ...session, isGroup: true };
    assert.equal(await summary.summarizeChatOfflineArchive(group, 'archive',
        new AbortController().signal, start, undefined, 50000, 18000), '总结');
    assert.equal(requests.length, 1 + 4 + 2 + 1); // direct, chunks, intermediate, final
    truncate = true;
    await assert.rejects(summary.summarizeChatOfflineScene(session), /输出长度上限.*原文已保留/);
    assert.equal(requests.length, 9, 'no automatic retry');
    for (const body of requests) {
        assert.ok(!('max_tokens' in body || 'max_completion_tokens' in body));
    }
    console.log('PASS: Custom offline scene and archive request budgets, merge and truncation');
})().catch(error => { console.error(error); process.exitCode = 1; });
