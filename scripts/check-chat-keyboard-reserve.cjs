// Exercise the production hook with synthetic ResizeObserver delivery and no real keyboard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<div id="app"></div>', { pretendToBeVisual: true });
const { window } = dom;
for (const name of ['window', 'document', 'HTMLElement']) global[name] = window[name];
global.getComputedStyle = window.getComputedStyle.bind(window);
global.IS_REACT_ACT_ENVIRONMENT = true;

let notifyResize, observedBox, native = true;
global.ResizeObserver = class {
    constructor(callback) { notifyResize = callback; }
    observe(_, options) { observedBox = options?.box ?? 'content-box'; }
    disconnect() {}
};

const file = path.join(__dirname, '../components/chat/use-chat-bottom-reserve.ts');
const m = { exports: {} };
new Function('require', 'module', 'exports', ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(name => name === '@/lib/download-utils' ? { isIOSBrowser: () => native } : require(name), m, m.exports);

let wrapper, scroll, outerHeight = 84, scrollTop = 0, scrollWrites = 0;
function Fixture({ mode }) {
    const wrapperRef = React.useRef(null);
    const scrollRef = React.useRef(null);
    m.exports.useChatBottomReserve(wrapperRef, scrollRef, mode, mode === 'online');
    return React.createElement('div', {
        ref: el => { wrapperRef.current = wrapper = el; },
    }, React.createElement('div', {
        ref: el => {
            scrollRef.current = scroll = el;
            if (el) Object.defineProperties(el, {
                clientHeight: { value: 400, configurable: true },
                scrollHeight: { value: 900, configurable: true },
                scrollTop: { get: () => scrollTop, set: v => { scrollTop = v; scrollWrites++; }, configurable: true },
            });
        },
    }), React.createElement('div', {
        'data-ui': 'input',
        ref: el => { if (el) Object.defineProperty(el, 'offsetHeight', { get: () => outerHeight, configurable: true }); },
    }));
}

(async () => {
    const viewport = new window.EventTarget();
    window.visualViewport = viewport;
    const app = require('react-dom/client').createRoot(document.getElementById('app'));
    const render = mode => React.act(() => app.render(React.createElement(Fixture, { mode })));
    const resize = (next, paddingOnly) => {
        outerHeight = next;
        if (!paddingOnly || observedBox === 'border-box') notifyResize();
    };
    const reserve = () => wrapper.style.getPropertyValue('--chat-bottom-reserve');
    try {
        render('online');
        assert.equal(reserve(), '84px');
        resize(50, true);
        assert.equal(reserve(), '50px', 'iOS keyboard removes only outer padding');
        resize(75, false);
        assert.equal(reserve(), '75px', 'multiline composer still changes the reserve');
        resize(50, false);
        resize(84, true);
        assert.equal(reserve(), '84px', 'closing restores padding even without a content resize');

        scroll.scrollTop = 470;
        scrollWrites = 0;
        viewport.dispatchEvent(new window.Event('scroll'));
        viewport.dispatchEvent(new window.Event('resize'));
        await new Promise(resolve => window.requestAnimationFrame(resolve));
        assert.equal(scrollWrites, 0, 'a native viewport pan must not repin messages');
        resize(90, false);
        assert.equal(scrollWrites, 1, 'a real composer resize still follows the bottom');
        scroll.scrollTop = 200;
        scrollWrites = 0;
        resize(95, false);
        assert.equal(scrollWrites, 0, 'a real composer resize does not drag readers out of history');

        render('offline');
        assert.equal(observedBox, 'content-box', 'offline retains its existing geometry path');
        native = false;
        render('online');
        assert.equal(observedBox, 'content-box', 'other browsers retain their existing geometry path');
        console.log('PASS native private-chat reserve observes padding, without repinning on viewport events or changing offline/other browsers');
    } finally {
        React.act(() => app.unmount());
        window.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
