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
let nextTimer = 0, now = 0, reduceMotion = false;
window.setTimeout = (callback, delay) => {
    timers.set(++nextTimer, { callback, at: now + delay });
    return nextTimer;
};
window.clearTimeout = id => timers.delete(id);
window.requestAnimationFrame = callback => window.setTimeout(() => callback(now), 16);
window.cancelAnimationFrame = window.clearTimeout;
window.matchMedia = () => ({ matches: reduceMotion });
strip.scrollTo = options => {
    requests.push(options);
    strip.scrollLeft = options.left;
};
const advance = ms => {
    const end = now + ms;
    while (true) {
        const due = [...timers].filter(([, item]) => item.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].callback();
    }
    now = end;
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
    emit('scroll', 220);
    advance(2500);
    assert.deepEqual(requests, [], 'no correction while the finger pauses with partial cards');
    assert.equal(strip.scrollLeft, 220);
    assert.deepEqual(selected, ['reserve'], 'selection follows the closest card during the swipe, like the original');
    touch('touchend', 0);
    // Real momentum can continue beyond the old hard deadline. Do not cut it.
    for (let i = 1; i < 11; i++) {
        advance(50);
        emit('scroll', 220 + 11 * i);
        assert(!strip.hasAttribute('data-wallet-aligning'), 'continuous native momentum is never corrected');
    }
    emit('scroll', 350);
    emit('scrollend');
    assert.equal(strip.scrollLeft, 350);
    assert.deepEqual(selected, ['reserve'], 'no delayed second account switch');
    assert.deepEqual(requests, [], 'leave successful native snap alone');

    // If a browser really stops between cards with no scrollend, gently
    // interpolate the last distance instead of waiting seconds or jumping.
    touch('touchstart', 1);
    emit('scroll', 545);
    touch('touchend', 0);
    advance(180);
    assert(strip.hasAttribute('data-wallet-aligning'));
    assert.equal(strip.scrollLeft, 545);
    advance(48);
    assert(strip.scrollLeft > 545 && strip.scrollLeft < 700, 'fallback moves smoothly rather than teleporting');
    advance(220);
    assert.equal(strip.scrollLeft, 700);
    assert(!strip.hasAttribute('data-wallet-aligning'));
    assert.equal(selected.at(-1), 'credit');

    // A new touch owns the position and cancels an active correction.
    emit('scroll', 265);
    emit('scrollend');
    advance(48);
    touch('touchstart', 1);
    const stopped = strip.scrollLeft;
    advance(500);
    assert.equal(strip.scrollLeft, stopped);
    assert(!strip.hasAttribute('data-wallet-aligning'));
    touch('touchend', 0);

    reduceMotion = true;
    assert.equal(key('End'), false);
    assert.equal(strip.scrollLeft, 700);
    advance(16);
    assert.equal(selected.at(-1), 'credit');
    assert.equal(key('ArrowLeft'), false);
    assert.equal(strip.scrollLeft, 350);
    emit('scrollend');
    assert.equal(selected.at(-1), 'reserve');
    assert.equal(key('ArrowDown'), true, 'do not capture the page’s vertical keys');

    requests.length = 0;
    touch('touchstart', 1);
    touch('touchend', 0);
    advance(500);
    assert.deepEqual(requests, []);
    touch('touchstart', 1);
    emit('scroll', 525);
    touch('touchcancel', 0);
    unbind();
    assert.equal(timers.size, 0);
    emit('scroll', 600);
    assert.equal(timers.size, 0);
    console.log('PASS wallet card pager: live selection, native momentum beyond old cutoff, smooth idle correction, touch interrupt, keyboard and cleanup');
} finally {
    unbind();
    window.close();
}
