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
const key = key => strip.dispatchEvent(new window.KeyboardEvent('keydown', { key, cancelable: true }));
const unbind = m.exports.bindWalletCardSnap(strip, id => selected.push(id));
const focus = index => Number(strip.children[index].style.getPropertyValue('--wallet-card-focus'));
try {
    advance(16);
    assert.deepEqual(selected, ['debit']);
    assert.deepEqual([focus(0), focus(1), focus(2)], [1, 0, 0]);
    for (const offset of [70, 140, 210, 280]) {
        emit('scroll', offset);
        advance(16);
        assert(Math.abs(focus(0) - (1 - offset / 350)) < 0.0001);
        assert.equal(focus(1), offset / 350);
    }
    assert.deepEqual(selected, ['debit', 'reserve']);
    // Native scrolling owns the offset, even across long pauses or scrollend.
    emit('scrollend');
    advance(2500);
    assert.deepEqual(requests, []);
    assert.equal(strip.scrollLeft, 280);
    emit('scroll', 350);
    advance(16);
    assert.deepEqual([focus(0), focus(1), focus(2)], [0, 1, 0]);

    reduceMotion = true;
    assert.equal(key('End'), false);
    assert.equal(strip.scrollLeft, 700);
    advance(16);
    assert.equal(selected.at(-1), 'credit');
    assert.equal(key('ArrowLeft'), false);
    assert.equal(strip.scrollLeft, 350);
    advance(16);
    assert.equal(selected.at(-1), 'reserve');
    assert.equal(key('ArrowDown'), true, 'do not capture the page’s vertical keys');

    emit('scroll', 525);
    unbind();
    assert.equal(timers.size, 0);
    assert.equal(strip.children[1].style.getPropertyValue('--wallet-card-focus'), '');
    emit('scroll', 600);
    assert.equal(timers.size, 0);
    console.log('PASS wallet native paging: continuous artwork, no corrective scroll, keys and cleanup');
} finally {
    unbind();
    window.close();
}
