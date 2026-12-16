// Exercises the production pipeline with isolated stores and API; no network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
let calls = 0, writes = 0, response = { content: '完整事件总结' };
const forbidden = () => { writes++; throw Error('Manual draft changed automatic state or called embedding'); };
const classification={exports:{}};
new Function('require','module','exports',ts.transpileModule(fs.readFileSync(path.join(root,'lib/memory-classification.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(require,classification,classification.exports);
const mocks = {
  "./token-counter": {estimateTokens:forbidden,takeTokenBoundedPrefix:forbidden},
  "./memory-runtime": {withMemoryRun:(_id,fn)=>fn(),memoryRunSignal:()=>undefined,memoryRunState:()=>({}),updateMemoryRunState:forbidden,memoryRunFailed:forbidden,memoryRunSucceeded:forbidden},
  './memory-classification': classification.exports,
  './memory-event-meta': { memoryOccurredDay: s => s.slice(0, 10) },
  './memory-types': { DEFAULT_SUMMARIZATION_PROMPT: '{{char}} {{earliest}} {{latest}} {{events}}' },
  './memory-storage': {
    loadMemoryConfig: () => ({ vectorRecallEnabled: true }), getEventCounter:()=>0,
    getLastSummarizedTimestamp: () => '2026-12-01T00:00:00Z',
    loadMemoryEntries: forbidden, saveMemoryEntry: forbidden, deleteMemoryEntries: forbidden,
    resetEventCounter: forbidden, setLastSummarizedTimestamp: forbidden,
    incrementCoreMemoryCounter: forbidden,
  },
  './settings-storage': { resolveAuxiliaryApiConfig: () => ({}) },
  './short-term-assembler': {
    filterTimelineByAllowedSources: e => e,
    formatTimelineForSummarization: e => ({ eventsText: e.map(x => x.content).join('\n'), earliest: e[0].timestamp, latest: e.at(-1).timestamp }),
  },
  './memory-embedding': { generateEmbedding: forbidden, resolveEmbeddingModel: forbidden },
  './api-helpers': { simpleLLMCall: async (_, messages) => { calls++; assert(messages[0].content.includes('EVENT_24')); return response; } },
  './core-memory-builder': { maybeRunCoreMemoryPipeline: forbidden },
};
const source = ts.transpileModule(fs.readFileSync(path.join(root, 'lib/memory-summarizer.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('require', 'module', 'exports', source)(id => {
  assert(id in mocks, `Unmocked dependency ${id}`); return mocks[id];
}, mod, mod.exports);
const run = entries => mod.exports.runSummarizationPipeline('char', '角色', { selectedEntries: entries, draftOnly: true });
const entries = Array.from({ length: 25 }, (_, i) => ({ id: String(i), sourceApp: 'moments', timestamp: `2026-${i % 2 ? '11' : '10'}-01T00:00:00Z`, content: `EVENT_${i}`, sourceKeys: [`post:${i}`] }));
(async () => {
  const empty = await run([]);
  assert.equal(empty.success, false); assert.equal(calls, 0); assert.equal(writes, 0);
  const result = await run(entries);
  assert.equal(result.success, true); assert.equal(calls, 1); assert.equal(writes, 0);
  assert.equal(result.draft.metadata.manualSelection, true);
  assert.equal(result.draft.metadata.manualSourceKeys.length, 25);
  assert.equal(Object.keys(result.draft.metadata.rawCoverage).length,25);
  assert.equal(result.draft.metadata.summarizedEntryKeys, undefined);
  assert.equal(result.draft.embedding, undefined);
  // The same material remains selectable; manual drafts do not claim automatic dedup keys.
  await run(entries); assert.equal(calls, 2); assert.equal(writes, 0);
  for (const bad of [{ content: '' }, { content: 'partial', wasTruncated: true }, { content: 'text', error: 'failed' }]) {
    response = bad; const failed = await run(entries);
    assert.equal(failed.success, false); assert.equal(failed.draft, undefined);
  }
  assert.equal(calls, 5); assert.equal(writes, 0);
  console.log('Manual memory checks passed: empty, 25 events across months in one request, no state/embedding writes, repeat selection, empty/truncated/error responses.');
})().catch(error => { console.error(error); process.exitCode = 1; });
