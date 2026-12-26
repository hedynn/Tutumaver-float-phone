const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { webcrypto } = require('node:crypto');

function load(file, dependencies) {
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const exports = {};
    vm.runInNewContext(code, { exports, require: id => dependencies[id], crypto: webcrypto, TextEncoder, DOMException });
    return exports;
}

const requests = [];
let truncate = false;
let responder;
let apiModel = 'mock';
let turns;
let sourceId = 'scene';
let archiveId = 'archive';
let archivedParticipants;
const steps = [];
const step = data => data.originalSegment ? 'segment' : data.segmentSummaries ? 'merge' : 'direct';
const api = load('lib/api-helpers.ts', {
    './chat-timestamp': load('lib/chat-timestamp.ts', {}),
    './error-diagnostics': { recordErrorDiagnostic() {} },
    './api-log-store': { pushApiLog() {} },
    './android-native-api': {
        async fetchExternalApi(url, init) {
            const body = JSON.parse(init.body);
            requests.push(body);
            const data = JSON.parse(body.messages[1].content);
            steps.push(step(data));
            if (responder) {
                const override = await responder(data);
                if (override?.error) return { ok: false, status: 503, text: async () => JSON.stringify({ error: { message: override.error } }) };
                if (typeof override === 'string') {
                    return { ok: true, text: async () => JSON.stringify({ choices: [{ message: { content: override }, finish_reason: 'stop' }] }) };
                }
            }
            const content = truncate ? '' : data.originalSegment ? '段'.repeat(5000) : '总结';
            const choices = [{ message: { content }, finish_reason: truncate ? 'length' : 'stop' }];
            return { ok: true, text: async () => JSON.stringify({ choices }) };
        }
    }
});
turns = [{ userContent: '故事'.repeat(32000), assistantContent: '结尾' }];
const start = '2026-12-11T16:00:00Z';
const session = { id: 's', contactId: 'a' };
const summary = load('lib/chat-offline-scene-memory.ts', {
    './api-helpers': api,
    './settings-storage': {
        resolveAuxiliaryApiConfig: () => ({
            provider: 'Custom', baseUrl: 'https://example.invalid', apiKey: 'mock', defaultModel: apiModel
        }),
        resolveUserIdentity: () => ({ name: '用户' })
    },
    './character-storage': { loadCharacters: () => [{id:'a',name:'甲'},{id:'b',name:'乙'}] },
    './chat-offline-storage': {
        ensureChatOfflineScene: () => ({ id: sourceId, startedAt: start }),
        loadChatOfflineTurns: () => turns,
        assertChatOfflineSceneUnchanged() {},
        loadChatOfflineSceneState: () => ({ archives: [{ id: archiveId, characterId: 'a', turns, participantIds: archivedParticipants }] })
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

    truncate = false;
    turns = [{ userContent: '故事'.repeat(12000), assistantContent: '结尾' }];
    const retry = (date = start, limit = 1000, chunk = 9000, target = session) => summary.summarizeChatOfflineScene(target, undefined, date, undefined, limit, chunk);
    const recorded = () => steps.splice(0);
    let compact = false;
    responder = data => data.originalSegment ? '段'.repeat(8000)
        : data.segmentSummaries?.length === 1 ? data.segmentSummaries[0].slice(0, compact ? 4000 : -1)
        : '最终总结';
    recorded();
    await assert.rejects(retry(), /没有继续缩短.*已停止/);
    assert.deepEqual(recorded(), ['segment','segment','segment','merge','merge','merge']);
    // Retrying after no progress reuses completed first-pass work.
    compact = true;
    assert.equal((await retry()).summary, '最终总结');
    assert.deepEqual(recorded(), ['merge','merge','merge','merge']);
    // Explicit regenerate after a complete result should be fresh.
    assert.equal((await retry()).summary, '最终总结');
    assert.equal(recorded().filter(x=>x==='segment').length,3);

    let fail = true;
    responder = data => data.originalSegment ? '段'.repeat(8000)
        : data.segmentSummaries.length === 1 ? data.segmentSummaries[0].slice(0,4000)
        : fail ? {error:'模拟最终合并故障'} : '最终总结';
    await assert.rejects(retry(), /模拟最终合并故障/);
    assert.deepEqual(recorded(), ['segment','segment','segment','merge','merge','merge','merge']);
    fail = false;
    assert.equal((await retry()).summary, '最终总结');
    assert.deepEqual(recorded(), ['merge'], 'only failed final request repeats');

    let failSegmentAt = 0;
    responder = data => {
        if (data.originalSegment) {
            if (++failSegmentAt === 2) return {error:'模拟中间分段故障'};
            return '短摘要';
        }
        return '最终总结';
    };
    await assert.rejects(retry(), /模拟中间分段故障/);
    assert.deepEqual(recorded(), ['segment','segment']);
    assert.equal((await retry()).summary,'最终总结');
    assert.deepEqual(recorded(), ['segment','segment','merge']);

    // Changes to source, text, dates, budget, or API do not reuse old material.
    responder = data => data.originalSegment ? '短摘要' : {error:'再次重试'};
    const mutationCases = [
        [() => retry(), () => { sourceId = 'different-scene'; }, () => retry()],
        [() => retry(), () => { turns = [{...turns[0], assistantContent:'改过原文'}]; }, () => retry()],
        [() => retry(), () => {}, () => retry('2026-12-12T16:00:00Z')],
        [() => retry(), () => {}, () => retry(start, 1200, 8500)],
        [() => retry(), () => { apiModel = 'different-model'; }, () => retry()],
        [() => retry(), () => {}, () => retry(start, 1000, 9000,{...session,id:'later-room'})],
    ];
    for (const [first, mutate, second] of mutationCases) {
        sourceId = 'scene-' + Math.random().toString(36);
        await assert.rejects(first(), /再次重试/);
        recorded();
        mutate();
        await assert.rejects(second(), /再次重试/);
        assert.deepEqual(recorded(), ['segment','segment','segment','merge']);
    }
    const archived = () => summary.summarizeChatOfflineArchive({...session,isGroup:true}, archiveId,
        new AbortController().signal, start, undefined, 1000, 9000);
    archivedParticipants = ['a'];
    await assert.rejects(archived(), /再次重试/);
    recorded();
    archivedParticipants = ['b'];
    await assert.rejects(archived(), /再次重试/);
    assert.deepEqual(recorded(), ['segment','segment','segment','merge']);
    console.log('PASS: No-progress exit, retry continues at failed stage, success regenerates fresh, and changed input never reuses partial summaries');
})().catch(error => { console.error(error); process.exitCode = 1; });
