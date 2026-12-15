const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const m = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, '../components/chat/wallet-card-snap.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(m, m.exports);

const dom = new JSDOM('<div id="strip"><div data-wallet-card-page="debit"></div><div data-wallet-card-page="reserve"></div><div data-wallet-card-page="credit"></div></div>');
const { window } = dom;
global.window = window;
global.HTMLElement = window.HTMLElement;
const strip = window.document.getElementById('strip');
Object.defineProperties(strip, { clientWidth: { value: 390 }, scrollWidth: { value: 1090 } });
Array.from(strip.children).forEach((card, index) => Object.defineProperties(card, {
    offsetLeft: { value: 27 + 350 * index }, offsetWidth: { value: 336 },
}));
const requests = [], selected = [], timers = new Map();
let nextTimer = 0, reduceMotion = false, finishNativeScroll = true;
window.setTimeout = callback => {
    timers.set(++nextTimer, callback);
    return nextTimer;
};
window.clearTimeout = id => timers.delete(id);
window.matchMedia = () => ({ matches: reduceMotion });
strip.scrollTo = options => {
    requests.push(options);
    if (finishNativeScroll || options.behavior === 'instant') strip.scrollLeft = options.left;
};
const runTimers = () => {
    const due = Array.from(timers.keys());
    due.forEach(key => {
        const run = timers.get(key);
        timers.delete(key);
        run?.();
    });
};
const emit = (type, left) => {
    if (left != null) strip.scrollLeft = left;
    strip.dispatchEvent(new window.Event(type));
};
const touch = (type, touches) => {
    const event = new window.Event(type, { cancelable: true });
    Object.defineProperty(event, 'touches', { value: Array(touches).fill({}) });
    strip.dispatchEvent(event);
    assert(!event.defaultPrevented, 'touch stays native, including page scrolling');
};
const key = key => strip.dispatchEvent(new window.KeyboardEvent('keydown', { key, cancelable: true }));
const unbind = m.exports.bindWalletCardSnap(strip, id => selected.push(id));
try {
    touch('touchstart', 1);
    emit('scroll', 100);
    runTimers();
    assert.deepEqual(requests, [], 'no correction while the finger pauses with two partial cards');
    assert.deepEqual(selected, [], 'do not change account until settled');
    touch('touchend', 0);
    emit('scroll', 225);
    runTimers();
    assert.deepEqual(requests.pop(), { left: 350, behavior: 'smooth' });
    assert.deepEqual(selected, [], 'finish the correction before changing accounts');
    runTimers();
    assert.equal(strip.scrollLeft, 350);
    assert.equal(selected.pop(), 'reserve');

    emit('scroll', 700);
    emit('scrollend');
    assert.equal(selected.pop(), 'credit');
    assert.deepEqual(requests, [], 'leave a successful native snap untouched');

    finishNativeScroll = false;
    emit('scroll', 80);
    runTimers();
    assert.equal(strip.scrollLeft, 80);
    runTimers();
    assert.equal(strip.scrollLeft, 0, 'a refused smooth correction still lands, not a retry loop');
    assert.equal(selected.pop(), 'debit');
    assert.equal(timers.size, 0);

    reduceMotion = true;
    assert.equal(key('End'), false);
    assert.equal(strip.scrollLeft, 700);
    emit('scrollend');
    assert.equal(selected.pop(), 'credit');
    assert.equal(key('ArrowLeft'), false);
    assert.equal(strip.scrollLeft, 350);
    emit('scrollend');
    assert.equal(selected.pop(), 'reserve');
    assert.equal(key('ArrowDown'), true, 'do not capture the page’s vertical keys');

    touch('touchstart', 1);
    emit('scroll', 525);
    touch('touchcancel', 0);
    assert.equal(timers.size, 1);
    unbind();
    assert.equal(timers.size, 0);
    emit('scroll', 600);
    assert.equal(timers.size, 0);
    console.log('PASS card pager: no correction during touch, native snap untouched, stalled momentum corrected, keys and cleanup');
} finally {
    unbind();
    window.close();
}
