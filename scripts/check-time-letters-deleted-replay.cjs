const fs = require("node:fs");
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
require("fake-indexeddb/auto");

(async () => {
  const bundle = await esbuild.build({
    stdin: { contents: 'export {createLettersEngine} from "./lib/time-letters"; export {hydrateKvDb} from "./lib/kv-db";', resolveDir: process.cwd() },
    bundle: true, platform: "node", write: false, jsx: "automatic",
    plugins: [{ name: "test-entry", setup(build) {
      build.onLoad({ filter: /\/lib\/time-letters\.js$/ }, args => {
        const raw = fs.readFileSync(args.path, "utf8");
        const contents = raw.replace(/return\s*\{\s*mount,\s*openRoom,/, "return { drainUnifiedTaskQueue, completeNativeReply, releaseFailedNativeReply, mergeDuplicateEvents, startCommitmentRecovery, hostChatGenerationSessions, mount, openRoom,");
        assert.notEqual(raw, contents);
        return { contents, loader: "js" };
      });
    } }]
  });
  const mod = { exports: {} };
  new Function("module", "require", bundle.outputFiles[0].text)(mod, require);
  const api = mod.exports;
  process.env.TZ = "UTC";
  global.window = new EventTarget();
  window.indexedDB = global.indexedDB;
  window.localStorage = global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, length: 0, key() {} };
  global.CustomEvent = class extends Event {
    constructor(type, options = {}) { super(type, options); this.detail = options.detail; }
  };
  await api.hydrateKvDb();

  const due = Date.parse("2026-12-15T10:00:00Z");
  const later = due + 30 * 60_000;
  const realNow = Date.now;
  let clock = later + 300_000;
  Date.now = () => clock;
  const dbKey = "character-time-state-v2";

  const scenario = async (name, options, run) => {
    clock = later + 300_000;
    const a = name + "A", b = name + "B";
    const sessions = [a,b].map(id => ({ id, contactId: id + "char", isGroup: false }));
    const make = (id, at, requestId, responseBatchId, role = "assistant", sessionId = a) => ({
      id, sessionId, role, content: id === "source" ? "约好十点联系" : "消息 "+id,
      createdAt: new Date(at).toISOString(), lettersRequestId: requestId, responseBatchId
    });
    const state = {
      events: [], sessions: {}, roleSettings: Object.fromEntries(sessions.map(s =>
        ["character:" + s.contactId, { proactiveIntervalRange: "0", enableCommitments: true, enableContextFollowups: true }]
      ))
    };
    function deliveries() {
      return {
        primary: { requestId: "P", batchId: "PB", messageIds: ["p1", "p2"], scheduledAt: due },
        followup: { requestId: "F", batchId: "FB", messageIds: ["f1", "f2"], scheduledAt: later }
      };
    }
    const event = {
      id: "eventA", sessionId: a, status: "sent", type: "commitment", dueAt: due,
      title: "按时联系", originalText: "约好十点联系", action: "找用户", sourceMessageIds: ["source"],
      sentAt: due + 100, sentMessageId: "p2", followUpStatus: "sent", followUpSentAt: later + 100,
      followUpRequestId: "F", replyDeliveries: deliveries(), ...options
    };
    state.events.push(event, { ...event, id: "eventB", sessionId: b, status: "sent", followUpStatus: "sent", deletedReplyReplays: undefined });
    const source = make("source", due - 1_800_000);
    const primary = [make("p1", due, "P", "PB"), make("p2", due, "P", "PB")];
    const followup = [make("f1", later, "F", "FB"), make("f2", later, "F", "FB")];
    const unrelated = make("unrelated", later, "Y", "YB");
    let messages = [source, ...primary, ...followup, unrelated];
    const store = { [dbKey]: state }, settings = {}, handles = [], timers = [], seen = [];
    let recognitionCalls = 0, offline = false;
    const read = () => store[dbKey];
    const row = () => read().events.find(e => e.id === "eventA");
    const engine = api.createLettersEngine({
      signal: new AbortController().signal, isRoomOffline: id => id === a && offline,
      toast() {}, settings: () => settings, setSetting: (k, v) => settings[k] = v,
      getChatDirectory: () => ({ sessions, contacts: [] }),
      loadCharacters: () => sessions.map(s => ({ id: s.contactId, name: s.id })),
      loadChatMessages: id => messages.filter(m => m.sessionId === id),
      read: key => structuredClone(store[key]), write: (key, value) => { store[key] = structuredClone(value); },
      delay: (callback, ms) => { const t = { callback, ms, active: true }; timers.push(t); return () => { t.active = false; }; },
      every: () => () => {},
      recognize: async () => { recognitionCalls++; throw new Error("unexpected paid recognition"); }
    });
    const listener = e => {
      const d = e.detail;
      if (d.sessionId !== a && d.sessionId !== b) return;
      d.handled = true;
      const p = read().pendingNativeReplies[d.sessionId];
      const payload = engine.beforeRequest({ purpose: "chat", sessionId: d.sessionId, lettersRequestId: d.requestId,
        messages: [{ role: "system", content: "当前系统时间：2026年12月15日20:00，星期二" }, { role: "user", content: "样本" }] });
      handles.push({ sessionId: d.sessionId, phase: p.deletedReplyPhase, scheduledAt: p.scheduledAt, purpose: p.type, id: p.requestId });
      seen.push(payload);
    };
    window.addEventListener("chat-request-reply", listener);
    function flush(ms) {
      for (const t of timers.slice()) if (t.active && t.ms === ms) { t.active = false; t.callback(); }
    }
    function signal(m, suppressReplay = false) { engine.deleted({
      id: m.id, sessionId: m.sessionId, role: m.role, createdAt: m.createdAt, responseBatchId: m.responseBatchId, lettersRequestId: m.lettersRequestId, suppressReplay
    }); }
    function eraseWithOptions(ids, suppressReplay = false) {
      const deleted = messages.filter(m => ids.includes(m.id));
      messages = messages.filter(m => !ids.includes(m.id));
      for (const m of deleted) signal(m, suppressReplay);
      flush(350);
    }
    const erase = (...ids) => eraseWithOptions(ids);
    const retryRemoves = (...ids) => eraseWithOptions(ids, true);
    const drain = () => engine.drainUnifiedTaskQueue("delete test");
    const finish = (usePersistHook = false) => {
      const p = read().pendingNativeReplies[a];
      assert(p);
      const proposed = make("restored-" + handles.length, usePersistHook ? clock : p.scheduledAt, p.requestId, "restored-batch-" + handles.length);
      const m = usePersistHook ? engine.beforePersist({message:proposed}).message : proposed;
      if (usePersistHook) assert.equal(Date.parse(m.createdAt), p.scheduledAt, "timestamp override must match prompt plan");
      messages.push(m);
      assert(engine.completeNativeReply(m));
      engine.hostChatGenerationSessions.delete(a);
      return m;
    };
    try {
      await run({ row, read, engine, drain, finish, erase, retryRemoves, signal, primary, followup,
        handles, seen, make, a, b, get messages() { return messages; }, setOffline: v => offline = v,
        time: value => clock = value, flush });
      assert.equal(recognitionCalls, 0, name + " must not run recognition");
      assert.equal(read().events.find(e => e.id === "eventB").deletedReplyReplays, undefined, "other session not touched");
      assert(handles.every(h => h.sessionId === a), "other session not dispatched");
    } finally {
      window.removeEventListener("chat-request-reply", listener);
    }
  };

  await scenario("partial", {}, async x => {
    x.erase("p2");
    assert.equal(x.row().deletedReplyReplays, undefined);
    await x.drain();
    assert.equal(x.handles.length, 0);
    x.erase("p1");
    assert.equal(x.handles.length, 0, "reconcile only");
    assert.equal(x.row().deletedReplyReplays.primary.status, "queued");
    assert.equal(x.row().deletedReplyReplays.followup, undefined);
    await x.drain();
    assert.equal(x.handles[0].phase, "primary");
    assert.equal(x.handles[0].scheduledAt, later + 1, "do not move back before the surviving follow-up");
    assert.equal(x.read().pendingNativeReplies[x.a].modelPromptAt, later + 1);
    assert.equal(x.read().pendingNativeReplies[x.a].timestampOverride, later + 1);
    assert(x.seen[0].messages.some(m => String(m.content).includes("当前系统时间：2026年12月15日10:30")));
    x.finish();
    x.signal(x.primary[0]); x.signal(x.primary[1]); x.flush(350);
    await x.drain();
    assert.equal(x.handles.length, 1, "same deleted delivery is not replayed twice");
    assert(x.messages.some(m => m.id === "f1"));
    assert.equal(x.row().dueAt, due);
    assert(x.row().sentAt > due+100, "new primary write time recorded");
    assert.equal(x.row().followUpSentAt, later+100, "surviving follow-up untouched");
  });
  await scenario("secondary", {}, async x => {
    x.erase("f1", "f2");
    assert.equal(x.row().deletedReplyReplays.primary, undefined);
    await x.drain();
    assert.equal(x.handles[0].phase, "followup");
    x.finish(); await x.drain();
    assert.equal(x.handles.length, 1);
    assert(x.messages.some(m => m.id === "p1"));
    assert.equal(x.row().sentAt, due+100, "surviving primary untouched");
    assert(x.row().followUpSentAt > later+100, "new follow-up write time recorded");
  });
  await scenario("both", {}, async x => {
    x.erase("p1", "p2", "f1", "f2");
    assert.equal(x.handles.length, 0);
    await x.drain(); x.finish(); await x.drain(); x.finish(); await x.drain();
    assert.deepEqual(x.handles.map(h => h.phase), ["primary","followup"]);
    assert(x.handles[0].scheduledAt < x.handles[1].scheduledAt);
    assert.equal(x.row().followUpStatus, "sent");
  });
  // A first deletion can be reconciled before the next manual deletion from
  // the same suffix. Temporary tail alignment must never erase the original.
  await scenario("sequentialSuffixDeletion", {}, async x => {
    x.messages.pop(); // no unrelated later bubble
    x.erase("p1","p2"); await x.drain();
    assert.deepEqual(x.handles.map(h=>h.scheduledAt), [later+1]);
    const restored=x.finish(true);
    assert.equal(x.row().replyDeliveries.primary.scheduledAt,later+1);
    assert.equal(x.row().replyDeliveries.primary.originalScheduledAt,due);
    x.erase(restored.id,"f1","f2");
    assert.equal(x.row().deletedReplyReplays.primary.originalScheduledAt,due);
    assert.equal(x.row().deletedReplyReplays.followup.originalScheduledAt,later);
    await x.drain(); x.finish(true); await x.drain(); x.finish(true); await x.drain();
    assert.deepEqual(x.handles.map(h=>[h.phase,h.scheduledAt]),
      [["primary",later+1],["primary",due],["followup",later]]);
    assert.deepEqual(x.messages.map(m=>Date.parse(m.createdAt)),[due-1_800_000,due,later]);
    assert.equal(x.row().replyDeliveries.primary.originalScheduledAt,due);
    assert.equal(x.row().replyDeliveries.followup.originalScheduledAt,later);
    assert.equal(x.row().dueAt,due);
    assert(x.seen[1].messages.some(m=>String(m.content).includes("当前系统时间：2026年12月15日10:00")));
    assert(x.seen[2].messages.some(m=>String(m.content).includes("当前系统时间：2026年12月15日10:30")));
    x.signal(restored);x.signal(x.followup[0]);x.flush(350);await x.drain();
    assert.equal(x.handles.length,3,"old deleted-delivery notifications must not cause extra request");
  });
  await scenario("sequentialSuffixBeforeDispatch", {}, async x=>{
    x.messages.pop();
    x.erase("p1","p2");
    assert.equal(x.row().deletedReplyReplays.primary.scheduledAt,later+1);
    x.erase("f1","f2");await x.drain();
    assert.equal(x.handles.length,0,"recalculate the now-cleared suffix before making a model request");
    await x.drain();x.finish(true);await x.drain();x.finish(true);await x.drain();
    assert.deepEqual(x.handles.map(h=>h.scheduledAt),[due,later]);
  });
  await scenario("knownLegacyShiftedPrimary", {
    replyDeliveries:{
      primary:{requestId:"P",batchId:"PB",messageIds:["p1","p2"],scheduledAt:later+1},
      followup:{requestId:"F",batchId:"FB",messageIds:["f1","f2"],scheduledAt:later}
    }
  }, async x=>{
    x.messages.pop();
    x.primary.forEach(m=>m.createdAt=new Date(later+1).toISOString());
    x.erase("p1","p2","f1","f2");await x.drain();x.finish(true);await x.drain();x.finish(true);
    assert.deepEqual(x.handles.map(h=>h.scheduledAt),[due,later]);
  });
  await scenario("ambiguousMergedLegacyPrimary", {
    mergedEventIds:["other"],
    replyDeliveries:{
      primary:{requestId:"P",batchId:"PB",messageIds:["p1","p2"],scheduledAt:later+1},
      followup:{requestId:"F",batchId:"FB",messageIds:["f1","f2"],scheduledAt:later}
    }
  }, async x=>{
    x.messages.pop();x.primary.forEach(m=>m.createdAt=new Date(later+1).toISOString());
    x.erase("p1","p2","f1","f2");await x.drain();x.finish(true);await x.drain();x.finish(true);
    assert.deepEqual(x.handles.map(h=>h.scheduledAt),[later+1,later+2],"do not invent primary slot for merged legacy event");
  });
  await scenario("legacyFollowupRecordedTime", {replyDeliveries:undefined}, async x=>{
    x.messages.pop();
    x.read().roleSettings["character:"+x.a+"char"].followUpThresholdMinutes=90;
    x.erase("f1","f2");await x.drain();x.finish(true);
    assert.deepEqual(x.handles.map(h=>h.scheduledAt),[later],"legacy exact deleted-bubble time beats today's threshold");
    assert.equal(x.row().replyDeliveries.followup.originalScheduledAt,later);
  });
  await scenario("legacyFollowupAmbiguousTime", {replyDeliveries:undefined}, async x=>{
    x.messages.pop();x.followup[1].createdAt=new Date(later+1).toISOString();
    x.erase("f1","f2");await x.drain();
    assert.equal(x.handles.length,0,"conflicting deleted timestamps must not be replaced by a guessed threshold");
  });
  await scenario("legacyFollowupPartialThenComplete", {replyDeliveries:undefined}, async x=>{
    x.messages.pop();x.erase("f1");await x.drain();
    assert.equal(x.handles.length,0);
    assert.equal(x.row().replyDeliveries.followup.originalScheduledAt,later);
    x.erase("f2");await x.drain();x.finish(true);
    assert.deepEqual(x.handles.map(h=>h.scheduledAt),[later]);
  });
  await scenario("legacyFollowupPartialAmbiguousTime", {replyDeliveries:undefined}, async x=>{
    x.messages.pop();x.followup[1].createdAt=new Date(later+1).toISOString();
    x.erase("f1");await x.drain();assert.equal(x.handles.length,0);
    assert(x.row().replyDeliveries.followup.legacyTimeUnverified);
    x.erase("f2");await x.drain();
    assert.equal(x.handles.length,0,"do not forget earlier timestamp conflict when the remaining part is deleted");
  });
  await scenario("legacyFollowupUnknownTime", {replyDeliveries:undefined}, async x=>{
    x.messages.pop();x.followup.forEach(m=>delete m.createdAt);
    x.erase("f1","f2");await x.drain();
    assert.equal(x.handles.length,0,"no proven old timestamp means no automatic replay");
  });
  await scenario("legacyAlreadyQueuedShiftedPrimary", {
    replyDeliveries:{
      primary:{requestId:"P",batchId:"PB",messageIds:["p1","p2"],scheduledAt:later+1},
      followup:{requestId:"F",batchId:"FB",messageIds:["f1","f2"],scheduledAt:later}
    },
    deletedReplyReplays:{
      primary:{status:"queued",scheduledAt:later+1,originalScheduledAt:later+1},
      followup:{status:"queued",scheduledAt:later,originalScheduledAt:later}
    }
  }, async x=>{
    x.messages.splice(1);
    await x.drain();assert.equal(x.handles.length,0,"recompute old shifted queued plan before dispatch");
    assert.equal(x.row().deletedReplyReplays.primary.originalScheduledAt,due);
    await x.drain();x.finish(true);await x.drain();x.finish(true);
    assert.deepEqual(x.handles.map(h=>h.scheduledAt),[due,later]);
  });
  await scenario("legacy", { replyDeliveries: undefined }, async x => {
    x.erase("p2");
    assert.equal(x.row().replyDeliveries.primary.batchId, "PB", "learn exact legacy batch on partial deletion");
    await x.drain(); assert.equal(x.handles.length, 0);
    x.erase("p1");
    await x.drain(); assert.equal(x.handles[0].phase, "primary"); x.finish();
  });
  await scenario("ambiguousLegacy", { replyDeliveries: undefined, followUpRequestId: undefined }, async x => {
    x.erase("f1", "f2");
    await x.drain(); assert.equal(x.handles.length, 0, "cannot infer old follow-up from matching timestamp");
  });
  await scenario("onlyOther", {}, async x => {
    x.erase("unrelated");
    await x.drain(); assert.equal(x.handles.length, 0);
  });
  await scenario("unverified", { manualCompleted: true }, async x => {
    x.erase("p1","p2","f1","f2"); await x.drain(); assert.equal(x.handles.length, 0);
  });
  await scenario("cancelled", { status:"cancelled" }, async x => {
    x.erase("p1","p2","f1","f2"); await x.drain(); assert.equal(x.handles.length, 0);
  });
  await scenario("sourceMissing", {}, async x => {
    x.erase("source","p1","p2"); await x.drain(); assert.equal(x.handles.length, 0);
  });
  await scenario("sourceMissingAfterQueue", {}, async x => {
    x.erase("p1","p2"); x.erase("source"); await x.drain(); assert.equal(x.handles.length, 0);
    assert.equal(x.row().deletedReplyReplays.primary.status, "skipped");
  });
  await scenario("userAlreadyReplied", {}, async x => {
    x.messages.push(x.make("u", due+60_000, undefined, undefined, "user"));
    x.erase("f1","f2"); await x.drain(); assert.equal(x.handles.length, 0);
  });
  await scenario("waitThenUserReplies", {}, async x => {
    x.setOffline(true);
    x.erase("f1","f2"); await x.drain();
    assert.equal(x.row().deletedReplyReplays.followup.status, "queued");
    x.messages.push(x.make("u", later+60_000, undefined, undefined, "user"));
    x.setOffline(false);
    await x.drain(); assert.equal(x.handles.length, 0);
    assert.equal(x.row().deletedReplyReplays.followup.status, "skipped");
  });
  await scenario("defaultExpiry", {}, async x => {
    x.time(due+6*3_600_000+1);
    x.erase("p1","p2"); await x.drain(); assert.equal(x.handles.length, 0);
  });
  await scenario("explicitExpiry", { expiresAt: due+8*3_600_000 }, async x => {
    x.time(due+7*3_600_000);
    x.erase("p1","p2"); await x.drain(); assert.equal(x.handles[0].phase, "primary"); x.finish();
  });
  await scenario("expireWhileWaiting", { expiresAt: later+600_000 }, async x => {
    x.erase("p1","p2"); x.time(later+600_001);
    await x.drain(); assert.equal(x.handles.length, 0);
    assert.equal(x.row().deletedReplyReplays.primary.status, "skipped");
  });
  await scenario("userCommitment", { type:"user_commitment", initialFollowUpMessageId: "p2", initialFollowUpSentAt: due+100 }, async x => {
    x.erase("p1","p2","f1","f2");
    await x.drain(); x.finish(); await x.drain(); x.finish(); await x.drain();
    assert.deepEqual(x.handles.map(h => [h.phase,h.purpose]), [["primary","commitment_followup"],["followup","commitment_followup"]]);
  });
  await scenario("failedReplay", {}, async x => {
    x.erase("p1","p2","f1","f2");
    await x.drain();
    assert(x.engine.releaseFailedNativeReply(x.a,x.read().pendingNativeReplies[x.a],"test rejection",null,false));
    x.engine.hostChatGenerationSessions.delete(x.a);
    x.time(later+600_000);
    await x.drain(); x.signal(x.primary[0]); x.flush(350); await x.drain();
    assert.equal(x.handles.length, 1, "a failed generation cannot replay the underlying batch repeatedly");
    assert.equal(x.row().deletedReplyReplays.primary.status, "failed");
  });
  await scenario("alternativeRecovery", {
    recoveryStatus:"sent", recoveryMessageId:"r1",
    replyDeliveries: {
      primary:{ requestId:"P", batchId:"PB", messageIds:["p1","p2"], scheduledAt:due },
      recovery:{ requestId:"R", batchId:"RB", messageIds:["r1"], scheduledAt:due },
      followup:{ requestId:"F", batchId:"FB", messageIds:["f1","f2"], scheduledAt:later }
    }
  }, async x => {
    x.messages.push(x.make("r1", due, "R", "RB"));
    x.erase("p1","p2"); await x.drain(); assert.equal(x.handles.length, 0);
    x.erase("r1"); await x.drain(); assert.equal(x.handles[0].phase, "primary"); x.finish();
  });
  await scenario("deletedDuringSettle", {
    status: "pending", sentAt: undefined, sentMessageId: undefined,
    replyDeliveries: undefined, followUpStatus: "waiting", followUpSentAt: undefined, followUpRequestId: undefined
  }, async x => {
    x.messages.splice(1);
    await x.drain();
    assert.equal(x.handles.length, 1);
    assert.equal(x.handles[0].phase, null, "initial scheduled request");
    const requestId = x.handles[0].id;
    for (const id of ["draft1","draft2"]) {
      const proposed = x.make(id,later+300_000,requestId,"draft-batch");
      const {message} = x.engine.beforePersist({message:proposed});
      x.messages.push(message);
      await x.engine.persisted({message});
    }
    x.erase("draft1","draft2");
    assert.equal(x.read().pendingNativeReplies[x.a].deletedReplyEvidence.draft1.id, "draft1");
    x.time(later+306_000);
    x.flush(5100);
    assert.equal(x.read().pendingNativeReplies[x.a],undefined,"original batch settle finished");
    x.flush(350);
    assert.equal(x.row().deletedReplyReplays.primary.status,"queued","settled batch deletion is reconciled");
    await x.drain();
    assert.equal(x.handles[1].phase,"primary");
    assert(x.engine.releaseFailedNativeReply(x.a,x.read().pendingNativeReplies[x.a],"test rejection",null,false));
    x.engine.hostChatGenerationSessions.delete(x.a);
    await x.drain();
    assert.equal(x.handles.length,2,"unsent follow-up cannot jump a failed primary reissue");
  });
  const undelivered = {
    status:"pending", sentAt:undefined, sentMessageId:undefined,
    replyDeliveries:undefined, followUpStatus:"waiting", followUpSentAt:undefined, followUpRequestId:undefined
  };
  await scenario("blockedDraft", undelivered, async x => {
    x.messages.splice(1);
    await x.drain();
    assert.equal(x.handles.length,1);
    const requestId=x.handles[0].id;
    x.engine.replyBlocked({sessionId:x.a,requestId:"not-this-request"});
    assert.equal(x.read().pendingNativeReplies[x.a].requestId,requestId);
    x.engine.replyBlocked({sessionId:x.a,requestId});
    assert.equal(x.read().pendingNativeReplies[x.a],undefined);
    assert.equal(x.row().status,"pending","original event remains available for manual recovery");
    assert.equal(x.row().replyOutputBlockedAt,Date.now());
    assert.equal(x.row().retryAfter,0);
    x.time(later+600_000);
    await x.drain();
    assert.equal(x.handles.length,1,"scheduler must not reroll quarantined output");
    assert.equal(x.engine.startCommitmentRecovery("eventA"),true);
    assert.equal(x.handles[1].purpose,"commitment_recovery");
    x.finish();
    assert.equal(x.row().status,"sent");
    assert.equal(x.row().replyOutputBlockedAt,undefined,"successful manual recovery clears the old block");
  });
  await scenario("blockedDraftAfterDelivery", {...undelivered,followUpStatus:"skipped_disabled"}, async x => {
    x.messages.splice(1);
    await x.drain();
    const requestId=x.handles[0].id;
    const proposed=x.make("valid-first-bubble",later+300_000,requestId,"mixed-batch");
    const {message}=x.engine.beforePersist({message:proposed});
    x.messages.push(message);
    await x.engine.persisted({message});
    x.engine.replyBlocked({sessionId:x.a,requestId});
    assert.equal(x.read().pendingNativeReplies[x.a].lastMessage.id,message.id,"do not abandon a partially delivered turn");
    x.time(later+306_000); x.flush(5100);
    assert.equal(x.row().status,"sent");
    assert.equal(x.row().replyOutputBlockedAt,undefined);
    await x.drain();
    assert.equal(x.handles.length,1);
  });
  await scenario("transportFailureStillRetries", undelivered, async x => {
    x.messages.splice(1);
    await x.drain();
    const requestId=x.handles[0].id;
    x.engine.replyFailed({sessionId:x.a,requestId,errorMessageId:"mock-error"});
    assert.equal(x.row().replyOutputBlockedAt,undefined);
    assert.ok(x.row().retryAfter>Date.now());
    x.time(later+600_000);
    await x.drain();
    assert.equal(x.handles.length,2,"network and other ordinary failures still retry");
  });
  await scenario("blockedDraftFollowup", {
    followUpStatus:"waiting",followUpSentAt:undefined,followUpRequestId:undefined,
  }, async x => {
    x.messages.splice(3);
    await x.drain();
    assert.equal(x.handles[0].purpose,"commitment_followup");
    x.engine.replyBlocked({sessionId:x.a,requestId:x.handles[0].id});
    assert.equal(x.row().status,"sent","fulfilled primary remains fulfilled");
    assert.equal(x.row().followUpStatus,"blocked_output");
    x.time(later+600_000);
    await x.drain();
    assert.equal(x.handles.length,1);
  });
  await scenario("blockedProactiveNextCycle", {}, async x => {
    x.read().roleSettings["character:"+x.a+"char"].proactiveIntervalRange="1-1";
    x.read().sessions[x.a]={proactiveBaseAt:later,lastAssistantActivityAt:later};
    x.time(later+3_900_000);
    await x.drain();
    assert.equal(x.handles[0].purpose,"proactive");
    const blocked=x.handles[0];
    const previous=x.read().sessions[x.a].lastAssistantActivityAt;
    x.engine.replyBlocked({sessionId:x.a,requestId:blocked.id});
    const scheduled=x.read().sessions[x.a];
    assert.equal(scheduled.lastAssistantActivityAt,previous,"do not invent a sent bubble");
    assert.equal(scheduled.proactiveRetryAfter,0);
    assert.ok(scheduled.nextProactiveAt>blocked.scheduledAt);
    x.time(scheduled.nextProactiveAt-1);
    await x.drain();
    assert.equal(x.handles.length,1,"no catch-up of the quarantined proactive contact");
    x.time(scheduled.nextProactiveAt+1);
    await x.drain();
    assert.equal(x.handles.length,2,"regular scheduling is not disabled");
    assert.equal(x.handles[1].scheduledAt,scheduled.nextProactiveAt);
  });
  for (const offset of [0,60_000]) {
    await scenario("blockedDuplicate"+offset, undelivered, async x => {
      x.messages.splice(1);
      await x.drain();
      x.engine.replyBlocked({sessionId:x.a,requestId:x.handles[0].id});
      const state=x.read(), blocked=x.row(), blockedAt=blocked.replyOutputBlockedAt;
      blocked.createdAt=due-50_000;
      state.events.push({...blocked,id:"older",createdAt:due-60_000,dueAt:due+offset,
        replyOutputBlockedAt:undefined,lastError:""});
      assert.equal(x.engine.mergeDuplicateEvents(state),1);
      const merged=state.events.find(event=>event.id==="older");
      assert.equal(merged.dueAt,due,"the newer record still owns the chosen due time");
      assert.equal(merged.replyOutputBlockedAt,blockedAt,"older canonical ID retains the unresolved draft block");
      assert.match(merged.lastError,/未自动重试/);
      await x.drain();
      assert.equal(x.handles.length,1,"merging old history cannot resubmit the blocked occurrence");
    });
  }
  for (const confirmedRevision of [false,true]) {
    await scenario("blockedRetiming"+confirmedRevision, undelivered, async x => {
      x.messages.splice(1);
      await x.drain();
      x.engine.replyBlocked({sessionId:x.a,requestId:x.handles[0].id});
      const state=x.read(), blocked=x.row();
      blocked.createdAt=due-60_000;
      state.events.push({...blocked,id:"newer",createdAt:due-40_000,dueAt:due+60_000,
        previousDueAt:confirmedRevision ? due : undefined,timeRevisionAt:confirmedRevision ? due-30_000 : undefined,
        replyOutputBlockedAt:undefined,lastError:""});
      assert.equal(x.engine.mergeDuplicateEvents(state),1);
      assert.equal(x.row().dueAt,due+60_000);
      assert.equal(Boolean(x.row().replyOutputBlockedAt),!confirmedRevision);
      await x.drain();
      assert.equal(x.handles.length,confirmedRevision ? 2 : 1);
      if (confirmedRevision) assert.equal(x.handles[1].scheduledAt,due+60_000,"only the new explicitly confirmed time is dispatched");
    });
  }
  await scenario("blockedFollowupDuplicate", {
    followUpStatus:"waiting",followUpSentAt:undefined,followUpRequestId:undefined
  }, async x => {
    x.messages.splice(3);
    await x.drain();
    assert.equal(x.handles[0].purpose,"commitment_followup");
    x.engine.replyBlocked({sessionId:x.a,requestId:x.handles[0].id});
    const state=x.read(), blocked=x.row();
    blocked.createdAt=due-50_000;
    state.events.push({...blocked,id:"older",createdAt:due-60_000,followUpStatus:"waiting",followUpLastError:""});
    assert.equal(x.engine.mergeDuplicateEvents(state),1);
    const merged=state.events.find(event=>event.id==="older");
    assert.equal(merged.status,"sent");
    assert.equal(merged.followUpStatus,"blocked_output");
    await x.drain();
    assert.equal(x.handles.length,1);
  });
  await scenario("retryRemoves", {}, async x => {
    x.retryRemoves("p1","p2","f1","f2");
    assert.equal(x.handles.length,0);
    await x.drain();
    assert.equal(x.row().deletedReplyReplays,undefined,"explicit retry already has its own request path");
    assert.equal(x.handles.length,0);
  });
  await scenario("mergeTransfers", {}, async x => {
    x.erase("p1","p2");
    const state=x.read(), sent=x.row();
    state.events.push({...sent,id:"older",createdAt:due-60_000,sentAt:undefined,status:"pending",
      replyDeliveries:undefined,deletedReplyReplays:undefined, sentMessageId:undefined,followUpStatus:"waiting",followUpSentAt:undefined});
    sent.createdAt=due-50_000;
    assert.equal(x.engine.mergeDuplicateEvents(state),1);
    const retained=state.events.find(e=>e.id==="older");
    assert.equal(retained.deletedReplyReplays.primary.status,"queued");
    await x.drain();
    assert.equal(x.handles.length,1);
  });
  await scenario("mergeConflict", {}, async x => {
    x.erase("p1","p2");
    const state=x.read(), sent=x.row();
    state.events.push({...sent,id:"another",createdAt:due-40_000,sentAt:due+200,
      sentMessageId:"another", deletedReplyReplays:undefined, replyDeliveries:{...sent.replyDeliveries,
        primary:{requestId:"Q",batchId:"QB",messageIds:["another"],scheduledAt:due}}});
    sent.createdAt=due-50_000;
    assert.equal(x.engine.mergeDuplicateEvents(state),1);
    assert.equal(x.row().deletedReplyReplays.primary,undefined);
    await x.drain(); assert.equal(x.handles.length,0);
  });
  await scenario("clearWholeChat", { sourceMessageIds:[], originalText:"", sourceTime:undefined }, async x => {
    x.erase("source","p1","p2","f1","f2","unrelated");
    await x.drain(); assert.equal(x.handles.length,0,"clearing a chat never resurrects deleted batches");
  });
  await scenario("pendingSettings", {}, async x => {
    x.erase("p1","p2");
    const oldWindow=global.window, oldDocument=global.document;
    const dom = new (require("jsdom").JSDOM)("<main></main>",{url:"https://example.invalid/"});
    global.window=dom.window; global.document=dom.window.document;
    const host=document.querySelector("main");
    const dispose=x.engine.mount(host);
    const tick=()=>new Promise(resolve=>setTimeout(resolve,45));
    try {
      await tick();
      const row = name => [...host.querySelectorAll("button.menu-item")].find(button => button.querySelector(".menu-label")?.textContent===name);
      assert.match(row("待履约").textContent,/1 条/);
      assert.match(row("全部履约记录").textContent,/0 条/);
      row("待履约").click(); await tick(); row("全部履约记录").click(); await tick();
      const visible=[...host.querySelectorAll(".letters-record")].filter(item=>item.style.display!=="none");
      assert.equal(visible.length,1,"one visible record, not duplicated in completed");
      assert.match(visible[0].textContent,/履约待重发/);
      assert.equal(visible[0].querySelector("button"),null,"waiting replay row is read-only");
    } finally {
      dispose(); dom.window.close(); global.window=oldWindow; global.document=oldDocument;
    }
  });
  Date.now = realNow;
  console.log("PASS: deletion batching, exact surviving-parts and legacy identity, primary/follow-up/dependency, no paid recognition, source and user revalidation, expiry, recovery alternative, no duplicate replay");
})().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
