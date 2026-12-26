// No OS keyboard is involved: replay resize/pan and touch-boundary events on the real editor helper.
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const built = buildSync({ entryPoints: ["components/chat/reply-editor-viewport.ts"], bundle: true, platform: "node", format: "cjs", write: false });
const mod = { exports: {} };
new Function("exports", "module", built.outputFiles[0].text)(mod.exports, mod);
const { mountReplyEditorViewport, resolveReplyEditorHost, captureReplyEditorSelection, restoreReplyEditorSelection } = mod.exports;

const viewport = Object.assign(new EventTarget(), { height: 852, offsetTop: 0 });
global.window = Object.assign(new EventTarget(), { visualViewport: viewport, innerHeight: 852 });
let queued;
global.requestAnimationFrame = cb => (queued = cb, 1);
global.cancelAnimationFrame = () => { queued = undefined; };
const paint = () => { const cb = queued; queued = undefined; cb?.(); };
const values = new Map();
const room = { offsetHeight: 852, getBoundingClientRect: () => ({ top: 0, width: 393, height: 852 }) };
const nativeHost = { offsetHeight: 0 };
room.parentElement = nativeHost;
assert.equal(resolveReplyEditorHost(room, "flat", false), nativeHost);
assert.equal(resolveReplyEditorHost(room, "glass", false), nativeHost);
assert.equal(resolveReplyEditorHost(room, null, false), null);
assert.equal(resolveReplyEditorHost(room, "glass", true), null);
const layer = Object.assign(new EventTarget(), {
    parentElement: nativeHost, style: { setProperty: (k, v) => values.set(k, v), getPropertyValue: k => values.get(k) },
});
let focus = 0;
const field = { scrollTop: 0, clientHeight: 160, scrollHeight: 900, selectionStart: 0, selectionEnd: 0,
    focus(options) { assert.deepEqual(options, { preventScroll: true }); focus++; } };
const dispose = mountReplyEditorViewport(layer, field, room);
function change(height, offset, event) {
    viewport.height = height; viewport.offsetTop = offset;
    viewport.dispatchEvent(new Event(event)); paint();
    return ["--reply-editor-start", "--reply-editor-space"].map(k => parseFloat(values.get(k)));
}
assert.deepEqual(change(430, 0, "resize"), [0, 430]);
for (const top of [50, 100, 25, 0]) {
    assert.deepEqual(change(430, top, "scroll"), [top, 430]);
    assert.deepEqual(change(430, top, "resize"), [top, 430]);
}
assert.deepEqual(change(852, 0, "resize"), [0, 852]);
function drag(target, dy, count = 1, hold = 30) {
    const make = (type, y, time) => {
        const e = new Event(type, { cancelable: true });
        Object.defineProperties(e, { touches: { value: Array(count).fill({ clientX: 0, clientY: y }) }, target: { value: target }, timeStamp: { value: time } });
        return e;
    };
    layer.dispatchEvent(make("touchstart", 100, 1));
    return !layer.dispatchEvent(make("touchmove", 100 + dy, 1 + hold));
}
assert.equal(drag(field, 10), true);  // top: don't drag the page down
assert.equal(drag(field, -10), false);
field.scrollTop = 200;
for (const d of [-12, 12]) assert.equal(drag(field, d), false);
field.scrollTop = 740;
assert.equal(drag(field, -10), true);
assert.equal(drag(field, 10), false);
assert.equal(drag(field, -10, 2), false);
assert.equal(drag(field, -10, 1, 700), false);
field.selectionEnd = 2;
assert.equal(drag(field, -10), false);
field.selectionEnd = 0; field.scrollHeight = field.clientHeight; field.scrollTop = 0;
assert.equal(drag(field, -10), true);
assert.equal(drag({}, 10), true);
assert.equal(focus, 1);
dispose();
assert.deepEqual(change(430, 50, "resize"), [0, 852]);
assert.equal(drag(field, 10), false);
const saved = captureReplyEditorSelection({selectionStart:13,selectionEnd:26,selectionDirection:"backward",scrollTop:88}, "round");
const nextField = {scrollTop:0,setSelectionRange(...range){this.range=range;}};
restoreReplyEditorSelection(nextField,"different-round",saved);assert.equal(nextField.range,undefined);
restoreReplyEditorSelection(nextField,"round",saved);
assert.deepEqual(nextField.range,[13,26,"backward"]);assert.equal(nextField.scrollTop,88);
console.log("PASS reply editor: pan without shrink, keyboard show/hide, native in-range scroll and selection, bounded gestures, cleanup.");
