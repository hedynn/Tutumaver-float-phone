const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM } = require("jsdom");
const esbuild = require("esbuild");
require("fake-indexeddb/auto");
const dom = new JSDOM("<main></main>", { url: "https://fixture.invalid/" });
for (const k of ["window","document","localStorage","CustomEvent","StorageEvent","Event"]) global[k] = k === "window" ? dom.window : dom.window[k];
window.indexedDB = indexedDB;
const {outputFiles} = esbuild.buildSync({ stdin: { resolveDir: process.cwd(), contents: `
  export * from "./lib/story-storage";
  export { hydrateKvDb } from "./lib/kv-db";
  export { ensureSettingsStorageHydrated, saveBindingConfig, loadBindingConfig, saveApiConfigs } from "./lib/settings-storage";
  export { saveCharacters } from "./lib/character-storage";
  export { generateStoryCompletion, rebuildStorySessionRenderCache } from "./lib/story-engine";
  export { exportSource, importSource } from "./lib/data-management/idb";
  export { storyExportText } from "./lib/story-fold-tags";
` }, jsx:"automatic", bundle:true, platform:"node", write:false });
const originalBundle=outputFiles[0].text;
const repositoryCommitNeedle='await kvCommitIfUnchanged(STORY_SCHEME_REPO_KEY, previousRaw, JSON.stringify(nextRepo),';
assert.equal(originalBundle.split(repositoryCommitNeedle).length,2,"one real repository commit boundary");
const gatedBundle=originalBundle.replace(repositoryCommitNeedle,'await globalThis.__storyTestBeforeRepositoryCommit?.(); '+repositoryCommitNeedle);
const m={exports:{}}; new Function("module","require",gatedBundle)(m,require);
const a=m.exports;
const scheme=(kind, id, html) => ({id:kind+id,name:kind+id,prompt:"PROMPT_"+kind+id,renderHtml:html,preview:"sample"});
const statusA=scheme("status","A","<div>status skin A {{RAW}}</div>"), theaterA=scheme("theater","A","<div>theater skin A {{RAW}}</div>");
const statusB=scheme("status","B","<div>status skin B {{RAW}}</div>"), theaterB=scheme("theater","B","<div>theater skin B {{RAW}}</div>");
const statusC=scheme("status","C",""), theaterC=scheme("theater","C","");
const settings=id=>({activeStatusSchemeId:"status"+id,activeTheaterSchemeId:"theater"+id});
const raw="正文完全相同。\n<story_status>状态内容</story_status>\n<story_theater>彩蛋内容</story_theater>";
const calls=[];
let whileGenerating;
global.fetch=async(url,init)=>{
  assert.match(String(url),/^https:\/\/provider\.invalid\/v1\//);
  calls.push(JSON.parse(init.body));
  const mutate=whileGenerating;whileGenerating=undefined;mutate?.();
  return new Response(JSON.stringify({choices:[{message:{content:raw},finish_reason:"stop"}]}),{headers:{"content-type":"application/json"}});
};
const projection=result=>({rawContent:result.rawText,renderedContent:result.renderedText,storySummary:result.storySummary,regexSignature:result.regexSignature,parserVersion:result.parserVersion,tailRenderSnapshot:result.tailRenderSnapshot});
const find=(sid,id)=>a.loadStoryMessages(sid).find(row=>row.id===id);
const revision=id=>a.captureStoryHistoryRevision(a.loadStoryMessages(id));
const pick=(row,retry)=>row.replyVersions.choices.find(v=>v.retry===retry);
let repo;
function setRepo(statusSchemes,theaterSchemes){ repo={...repo,statusSchemes,theaterSchemes};a.saveStorySchemeRepository(repo); }
function fallback(id){return a.snapshotStoryTailRender(a.resolveActiveStorySchemes(settings(id)));}
function display(row,active="B"){return a.resolveStoryTailRender(row.tailRenderSnapshot,fallback(active));}
async function generate(s,id){
  const before=calls.length;
  const result=await a.generateStoryCompletion("role-a",a.loadStoryMessages(s.id),{settings:settings(id),storyMemory:{independent:true}});
  assert.equal(calls.length,before+1);
  const msg=JSON.stringify(calls.at(-1).messages);
  assert(msg.includes("PROMPT_status"+id)&&msg.includes("PROMPT_theater"+id));
  return projection(result);
}
(async()=>{
  await a.hydrateKvDb();await a.ensureSettingsStorageHydrated();await a.hydrateStoryStorage();
  a.saveCharacters([{id:"role-a",name:"甲",persona:"角色",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}]);
  a.saveApiConfigs([{id:"api",provider:"custom",apiKey:"dummy",baseUrl:"https://provider.invalid/v1",defaultModel:"test",enableNativeTools:false}]);
  a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:"api"}},false);
  repo=a.loadStorySchemeRepository();setRepo([statusA,statusB,statusC],[theaterA,theaterB,theaterC]);
  const s=a.createOrGetStorySession("role-a");
  a.pushStoryMessage({sessionId:s.id,role:"user",rawContent:"第一轮"});
  // Delete A while its request is in flight. The actual prompt and saved template must both be A.
  whileGenerating=()=>setRepo([statusB,statusC],[theaterB,theaterC]);
  const first=await generate(s,"A");
  const original=await a.saveGeneratedStoryMessage({sessionId:s.id,role:"assistant",...first},()=>true,revision(s.id));
  assert.deepEqual(display(original),{statusRenderHtml:statusA.renderHtml,theaterRenderHtml:theaterA.renderHtml});
  const next=await generate(s,"B");
  assert.equal(next.rawContent,first.rawContent);
  await a.saveStoryReplyRetry(s.id,original.id,next,revision(s.id),()=>true);
  let row=find(s.id,original.id);
  assert.equal(display(row).statusRenderHtml,statusB.renderHtml);
  assert.equal(display(pick(row,0)).theaterRenderHtml,theaterA.renderHtml);
  // Identical raw text in different versions must not let a stale render-cache result overwrite presentation metadata.
  const stale={...row};
  await a.selectStoryReplyVersion(s.id,original.id,0,revision(s.id));
  a.replaceStoryMessages(s.id,[stale]);
  assert.equal(display(find(s.id,original.id)).statusRenderHtml,statusA.renderHtml);
  await a.selectStoryReplyVersion(s.id,original.id,1,revision(s.id));
  a.editStoryMessage(original.id,raw+"\n新增编辑");
  a.rebuildStorySessionRenderCache("role-a",s.id);
  row=find(s.id,original.id);
  assert.equal(display(row).theaterRenderHtml,theaterB.renderHtml);
  assert.equal(display(pick(row,0)).statusRenderHtml,statusA.renderHtml);
  // Success finalizes only the selected candidate; its own snapshot stays with that reply.
  const empty=await generate(s,"C");
  const following=await a.saveGeneratedStoryMessage({sessionId:s.id,role:"assistant",...empty},()=>true,revision(s.id));
  assert.deepEqual(display(following),{statusRenderHtml:"",theaterRenderHtml:""});
  assert.equal(find(s.id,original.id).replyVersions,undefined);
  assert.equal(display(find(s.id,original.id)).statusRenderHtml,statusB.renderHtml);
  // New historical retry retains canonical old B while preview uses C.
  await a.saveStoryReplyRetry(s.id,original.id,empty,revision(s.id),()=>true);
  row=find(s.id,original.id);
  assert.equal(display(row).statusRenderHtml,statusB.renderHtml);
  assert.equal(display(pick(row,1)).theaterRenderHtml,"");
  const fork=await a.forkStoryReplyVersion(s.id,original.id,1,revision(s.id));
  assert.equal(display(a.loadStoryMessages(fork.id).at(-1)).statusRenderHtml,"");
  // Genuine legacy row has no provenance: old fallback remains, no implicit write/backfill.
  const legacy=await a.saveGeneratedStoryMessage({sessionId:s.id,role:"assistant",rawContent:"old unrecorded"},()=>true);
  assert.equal(legacy.tailRenderSnapshot,undefined);
  assert.equal(display(legacy).statusRenderHtml,statusB.renderHtml);
  await a.saveStoryReplyRetry(s.id,legacy.id,next,revision(s.id),()=>true);
  await a.selectStoryReplyVersion(s.id,legacy.id,0,revision(s.id));
  assert.equal(find(s.id,legacy.id).tailRenderSnapshot,undefined,"switching to legacy clears the B snapshot");
  await a.hydrateStoryStorage();
  assert.equal(display(find(s.id,original.id)).statusRenderHtml,statusB.renderHtml);
  assert.equal(display(find(s.id,following.id)).statusRenderHtml,"");
  // Actual generic backup serializer and importer preserve optional per-version metadata, including old rows.
  const exported=await a.exportSource({type:"indexeddb",dbName:"AiPhoneStoryDB"});
  assert(!exported.error);
  const json=JSON.parse(JSON.stringify(exported));
  const oldRow=json.stores.find(x=>x.name==="messages").records.find(x=>x.value.id===legacy.id).value;
  assert.equal(oldRow.tailRenderSnapshot,undefined);
  const imported=await a.importSource({...json,dbName:"AiPhoneStorySnapshotFixture"});
  assert.deepEqual(imported.errors,[]);
  const roundtrip=await a.exportSource({type:"indexeddb",dbName:"AiPhoneStorySnapshotFixture"});
  const values=roundtrip.stores.find(x=>x.name==="messages").records.map(x=>x.value);
  assert.deepEqual(values.find(x=>x.id===original.id).tailRenderSnapshot,find(s.id,original.id).tailRenderSnapshot);
  assert.deepEqual(values.find(x=>x.id===original.id).replyVersions,JSON.parse(JSON.stringify(find(s.id,original.id).replyVersions)));
  assert.equal(values.find(x=>x.id===legacy.id).tailRenderSnapshot,undefined);
  assert(!a.storyExportText(raw).includes("skin A"),"TXT remains source text rather than rendering HTML");
  // Historic fallbacks are locked on an explicit change, not on hydration or
  // merely switching between story branches. Only the affected kind is fixed.
  setRepo([statusA,statusB,statusC],[theaterA,theaterB,theaterC]);
  const oldA=a.createOrGetStorySession("legacy-A"), otherA=a.createOrGetStorySession("legacy-other-A"),
    unrelatedB=a.createOrGetStorySession("legacy-B"), newOnly=a.createOrGetStorySession("new-only"),
    side=a.createOrGetStorySession("legacy-A",{branchId:"side",baseSession:oldA});
  for(const ss of [oldA,otherA,side,newOnly]) a.updateStorySession(ss.id,{settings:settings("A")});
  a.updateStorySession(unrelatedB.id,{settings:settings("B")});
  for(const ss of [oldA,otherA,side,unrelatedB]) {
    await a.saveGeneratedStoryMessage({sessionId:ss.id,role:"assistant",rawContent:raw},()=>true);
  }
  await a.saveGeneratedStoryMessage({sessionId:newOnly.id,role:"assistant",...first},()=>true);
  const sessionById=id=>a.loadStorySessions().find(s=>s.id===id);
  const visible=(ss,rr=a.loadStoryMessages(ss.id).at(-1))=>{
    const session=sessionById(ss.id);
    return a.resolveStoryTailRender(rr.tailRenderSnapshot,
      a.snapshotStoryTailRender(a.resolveActiveStorySchemes(session.settings)),session.legacyTailRenderFallback);
  };
  const select=async(ss,kind,activeId,schemes)=>{
    const rr=a.loadStorySchemeRepository();
    const expectedSchemes=kind==="status"?rr.statusSchemes:rr.theaterSchemes;
    return a.commitStoryTailSchemes({sessionId:ss.id,kind,activeId,schemes:schemes||expectedSchemes,expectedSchemes});
  };
  assert.equal(sessionById(oldA.id).legacyTailRenderFallback,undefined);
  const oldRows=JSON.stringify(a.loadStoryMessages(oldA.id));
  await select(oldA,"status",statusB.id);
  assert.equal(visible(oldA).statusRenderHtml,statusA.renderHtml);
  assert.equal(sessionById(oldA.id).legacyTailRenderFallback.theater,undefined);
  assert.equal(sessionById(otherA.id).legacyTailRenderFallback,undefined,"unrelated branch selection must not freeze");
  assert.equal(JSON.stringify(a.loadStoryMessages(oldA.id)),oldRows,"no legacy message rewrite");
  await select(oldA,"theater",theaterB.id);
  assert.equal(visible(oldA).theaterRenderHtml,theaterA.renderHtml);
  // Shared edit of A changes selected A on other branches, but not B elsewhere
  // or branches whose only messages have true snapshots.
  const editedA={...statusA,renderHtml:"<p>edited A</p>"};
  await select(oldA,"status",statusB.id,[editedA,statusB,statusC]);
  assert.equal(visible(otherA).statusRenderHtml,statusA.renderHtml);
  assert.equal(visible(side).statusRenderHtml,statusA.renderHtml);
  assert.equal(sessionById(unrelatedB.id).legacyTailRenderFallback,undefined);
  assert.equal(sessionById(newOnly.id).legacyTailRenderFallback,undefined);
  assert.equal(visible(newOnly).statusRenderHtml,statusA.renderHtml);
  await select(oldA,"status",statusB.id,[statusB,statusC]); // delete equipped A globally
  assert.equal(sessionById(side.id).settings.activeStatusSchemeId,statusB.id);
  assert.equal(visible(side).statusRenderHtml,statusA.renderHtml);
  // Imported scheme and real legacy fallback may coexist; true retry gets the actual B snapshot.
  const importedD=scheme("status","D","<p>D</p>");
  await select(oldA,"status",importedD.id,[statusB,statusC,importedD]);
  const legacyRow=a.loadStoryMessages(oldA.id).at(-1);
  await a.saveStoryReplyRetry(oldA.id,legacyRow.id,next,revision(oldA.id),()=>true);
  await a.selectStoryReplyVersion(oldA.id,legacyRow.id,0,revision(oldA.id));
  assert.equal(visible(oldA).statusRenderHtml,statusA.renderHtml);
  const legacyFork=await a.forkStoryReplyVersion(oldA.id,legacyRow.id,0,revision(oldA.id));
  assert.equal(visible(legacyFork).statusRenderHtml,statusA.renderHtml);
  await a.hydrateStoryStorage();
  assert.equal(visible(oldA).statusRenderHtml,statusA.renderHtml);
  // Actual IndexedDB failure in legacy fallback transaction must prevent the
  // repository and settings change, not silently commit a partial result.
  const failure=a.createOrGetStorySession("failure");
  a.updateStorySession(failure.id,{settings:settings("B")});
  await a.saveGeneratedStoryMessage({sessionId:failure.id,role:"assistant",rawContent:raw},()=>true);
  const beforeFail=JSON.stringify(a.loadStorySchemeRepository());
  const beforeFailRow=JSON.stringify(a.loadStoryMessages(failure.id));
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...rest) {
    if(this.name==="sessions"&&value.id===failure.id&&value.legacyTailRenderFallback) throw new Error("fake story write failure");
    return put.call(this,value,...rest);
  };
  try { await assert.rejects(select(failure,"status",statusC.id),/fake story write failure/); }
  finally { IDBObjectStore.prototype.put=put; }
  assert.equal(sessionById(failure.id).settings.activeStatusSchemeId,statusB.id);
  assert.equal(sessionById(failure.id).legacyTailRenderFallback,undefined);
  assert.equal(JSON.stringify(a.loadStorySchemeRepository()),beforeFail);
  assert.equal(JSON.stringify(a.loadStoryMessages(failure.id)),beforeFailRow);
  // A failure on the separate repository DB cannot expose a new selection.
  // The already durable, actually visible fallback remains safe; another
  // tab might have depended on that protection, so it must never be undone.
  IDBObjectStore.prototype.put=function(value,...rest) {
    if(this.name==="entries"&&value.key==="ai_phone_story_scheme_repo_v1") throw new Error("fake repository write failure");
    return put.call(this,value,...rest);
  };
  try { await assert.rejects(select(failure,"status",statusC.id,[{...statusB,renderHtml:"different"},statusC,importedD]),/fake repository write failure/); }
  finally { IDBObjectStore.prototype.put=put; }
  assert.equal(JSON.stringify(a.loadStorySchemeRepository()),beforeFail);
  assert.equal(sessionById(failure.id).settings.activeStatusSchemeId,statusB.id);
  assert.equal(sessionById(failure.id).legacyTailRenderFallback.status.renderHtml,statusB.renderHtml);
  assert.equal(visible(failure).statusRenderHtml,statusB.renderHtml);
  assert.equal(JSON.stringify(a.loadStoryMessages(failure.id)),beforeFailRow);
  // Two independent app instances (each with its own KV/story cache) over the
  // same fake IndexedDB. Tab1 pauses exactly after its StoryDB freeze, before
  // the real KV CAS. Tab2 sees the freeze and commits its own repo successfully.
  // Tab1 CAS conflict MUST NOT remove the fallback which tab2 relies on.
  const race=a.createOrGetStorySession("race-role");
  a.updateStorySession(race.id,{settings:settings("B")});
  await a.saveGeneratedStoryMessage({sessionId:race.id,role:"assistant",rawContent:raw},()=>true);
  const raceOldRows=JSON.stringify(a.loadStoryMessages(race.id));
  const baseRepo=a.loadStorySchemeRepository();
  const replacement1={...statusB,renderHtml:"<p>tab1 edit</p>"};
  const replacement2={...statusB,renderHtml:"<p>tab2 edit</p>"};
  const second={exports:{}};
  new Function("module","require",originalBundle)(second,require);
  const tab2=second.exports;
  await tab2.hydrateKvDb(); await tab2.hydrateStoryStorage();
  global.__storyTestBeforeRepositoryCommit=async()=>{
    delete global.__storyTestBeforeRepositoryCommit;
    await tab2.commitStoryTailSchemes({sessionId:race.id,kind:"status",schemes:[replacement2,statusC,importedD],
      expectedSchemes:baseRepo.statusSchemes,activeId:statusB.id});
  };
  await assert.rejects(select(race,"status",statusB.id,[replacement1,statusC,importedD]),/公用方案在其他页面已变化/);
  const disk=await tab2.exportSource({type:"indexeddb",dbName:"AiPhoneStoryDB"});
  const raceSession=disk.stores.find(s=>s.name==="sessions").records.find(x=>x.value.id===race.id).value;
  assert.equal(raceSession.legacyTailRenderFallback.status.renderHtml,statusB.renderHtml);
  assert.equal(tab2.loadStorySchemeRepository().statusSchemes[0].renderHtml,replacement2.renderHtml);
  assert.equal(tab2.loadStorySessions().find(s=>s.id===race.id).legacyTailRenderFallback.status.renderHtml,statusB.renderHtml);
  assert.equal(JSON.stringify(a.loadStoryMessages(race.id)),raceOldRows);
  console.log("PASS explicit legacy fallback freeze: branch-only A→B, independent per kind, shared edit/delete, import, retry/fork, no rewrite, storage failure, two-tab conflict");
  // Production paths: normal send/auto-start/retry all save result snapshot; both canonical and historical preview use the chosen message.
  const ui=fs.readFileSync("components/story/story-app-base.tsx","utf8");
  assert.equal((ui.match(/tailRenderSnapshot: result.tailRenderSnapshot/g)||[]).length,3);
  assert.match(ui,/resolveStoryTailRender\(contentMessage.tailRenderSnapshot, activeTailRender, currentSession\?\.legacyTailRenderFallback\)/);
  assert.match(ui,/statusRenderHtml=\{tailRender.statusRenderHtml\}/);
  assert.match(ui,/theaterRenderHtml=\{tailRender.theaterRenderHtml\}/);
  console.log("PASS Story tail render snapshots: real mock A/B/C, in-flight removal, same raw version/cache, edit, historical preview/fork, selected continuation, legacy fallback, IndexedDB export/import");
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
