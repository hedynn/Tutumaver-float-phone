const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");

function load(name, context, mocks = {}) {
    const source = fs.readFileSync("lib/" + name + ".ts", "utf8");
    const exports = {};
    vm.runInNewContext(ts.transpile(source, {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    }), { exports, require: id => mocks[id], ...context });
    return exports;
}

async function check() {
    const tasks = new Map();
    let next = 0;
    const window = new EventTarget();
    window.setTimeout = window.setInterval = callback => {
        tasks.set(++next, callback);
        return next;
    };
    window.clearTimeout = id => tasks.delete(id);
    let worker;
    class Worker {
        constructor() { worker = this; }
        postMessage() {}
        terminate() {}
    }
    const timers = load("bg-timer", { window, Worker });
    let ticks = 0;
    const cancel = timers.bgSetInterval(() => ticks++, 100);
    timers.bgSetTimeout(() => ticks++, 20);
    worker.onerror();
    assert.equal(tasks.size, 2);
    tasks.get(1)();
    tasks.get(2)();
    worker.onmessage({ data: { type: "tick", id: "1" } });
    assert.equal(ticks, 2);
    assert.equal(timers.timerStatus().count, 1);
    cancel();
    assert.equal(timers.timerStatus().count, 0);
    tasks.clear();

    const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
    let audio;
    class Audio {
        constructor() { audio = this; this.paused = true; }
        async play() { this.paused = false; }
        pause() { this.paused = true; this.onpause(); }
    }
    const keep = load("keep-alive", { window, document, navigator: {}, Audio, Blob, URL }, {
        "./kv-db": { registerKvMigration() {}, kvGet: () => "1", hydrateKvDb: async () => {} }
    });
    const flush = () => new Promise(resolve => setImmediate(resolve));
    const dispose = keep.installKeepAlive();
    await flush();
    assert.equal(audio.paused, false);
    audio.pause();
    const retry = tasks.get(next);
    tasks.clear();
    retry();
    await flush();
    assert.equal(audio.paused, false);
    keep.setKeepAliveCallActive(true);
    assert.equal(audio.paused, true);
    assert.equal(tasks.size, 0);
    keep.setKeepAliveCallActive(false);
    await flush();
    assert.equal(audio.paused, false);
    dispose();
    assert.equal(audio.paused, true);

    const storage = new Map();
    const localStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
    let online = false;
    let projectRef = "first";
    const methods = [];
    const cloud = {
        isPersonalPushCloudActive: () => true,
        loadPersonalPushCloudState: () => ({ projectRef, deployedAt: "today" }),
        personalPushFetch: async (action, init) => {
            if (!online) throw new Error("offline");
            methods.push(init.method);
            return { ok: true };
        }
    };
    const reload = () => load("push-recovery", { localStorage, AbortSignal }, { "./personal-push-cloud": cloud });
    let recovery = reload();
    const triggerKey = "timedwake:test";
    await assert.rejects(recovery.sendJob({ method: "DELETE", body: JSON.stringify({ triggerKey }) }));
    recovery = reload();
    assert.equal(recovery.pushStatus().cancelling, 1);
    projectRef = "second";
    online = true;
    await recovery.retryCancellations();
    assert.equal(methods.length, 0);
    projectRef = "first";
    await recovery.retryCancellations();
    assert.deepEqual(methods, ["DELETE"]);
    assert.equal(recovery.pushStatus().cancelling, 0);
    const executeAt = new Date(Date.now() + 60000).toISOString();
    await recovery.sendJob({ method: "POST", body: JSON.stringify({ triggerKey, executeAt }) });
    assert.equal(reload().bookedUntil(triggerKey), Date.parse(executeAt));
    recovery.delivered("entry", true);
    assert.equal(reload().delivered("entry"), true);
    console.log("PASS timer failover, audio recovery, call pause, project isolation, durable retry and deduplication");
}
check().catch(error => { console.error(error); process.exitCode = 1; });
