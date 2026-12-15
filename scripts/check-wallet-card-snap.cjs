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
let nextTimer = 0, now = 0, reduceMotion = false, finishNativeScroll = true;
window.setTimeout = (callback, delay) => {
    timers.set(++nextTimer, { callback, at: now + delay });
    return nextTimer;
};
window.clearTimeout = id => timers.delete(id);
window.matchMedia = () => ({ matches: reduceMotion });
strip.scrollTo = options => {
    requests.push(options);
    if (finishNativeScroll || options.behavior === 'instant') strip.scrollLeft = options.left;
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
    assert.deepEqual(selected, [], 'no account switch during a drag');
    touch('touchend', 0);
    emit('scroll', 347);
    assert.deepEqual(selected, ['reserve'], 'the card and its balance switch as soon as visually aligned, without scrollend');
    emit('scroll', 350);
    emit('scrollend');
    assert.deepEqual(selected, ['reserve'], 'a single publish for the same destination');
    assert.deepEqual(requests, [], 'leave a successful native snap untouched');

    // Safari may keep updating fractional positions for seconds. A slide
    // left between two cards must finish within the release deadline anyway.
    touch('touchstart', 1);
    emit('scroll', 530);
    touch('touchend', 0);
    for (let i = 0; i < 5; i++) {
        advance(40);
        emit('scroll', 530 + i);
    }
    assert.equal(requests.length, 0, 'native momentum remains untouched before the deadline');
    advance(21);
    assert.deepEqual(requests.splice(0), [{ left: 700, behavior: 'instant' }]);
    assert.equal(strip.scrollLeft, 700, 'fractional scroll ticks cannot postpone alignment');
    assert.equal(selected.at(-1), 'credit');
    assert.equal(timers.size, 0);

    // Opposite direction: fallback lands once, not a fresh smooth animation
    // followed by yet another scrollend wait.
    touch('touchstart', 1);
    emit('scroll', 102);
    touch('touchend', 0);
    advance(90);
    assert.deepEqual(requests.splice(0), [{ left: 0, behavior: 'instant' }]);
    assert.equal(selected.at(-1), 'debit');
    assert.equal(timers.size, 0);

    reduceMotion = true;
    assert.equal(key('End'), false);
    assert.equal(strip.scrollLeft, 700);
    assert.equal(selected.at(-1), 'credit');
    assert.equal(key('ArrowLeft'), false);
    assert.equal(strip.scrollLeft, 350);
    assert.equal(selected.at(-1), 'reserve');
    assert.equal(key('ArrowDown'), true, 'do not capture the page’s vertical keys');

    // A tap/vertical gesture does not move the carousel.
    requests.length = 0;
    touch('touchstart', 1);
    touch('touchend', 0);
    advance(500);
    assert.deepEqual(requests, []);
    touch('touchstart', 1);
    emit('scroll', 525);
    touch('touchcancel', 0);
    assert.equal(timers.size, 2);
    unbind();
    assert.equal(timers.size, 0);
    emit('scroll', 600);
    assert.equal(timers.size, 0);
    console.log('PASS wallet card pager: immediate aligned selection, bounded momentum, no mid-touch correction, reverse, keyboard and cleanup');
} finally {
    unbind();
    window.close();
}
