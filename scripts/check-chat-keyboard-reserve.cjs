// Exercise the production hook with synthetic ResizeObserver delivery and no real keyboard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<div id="app"></div>', { pretendToBeVisual: true });
const { window } = dom;
for (const name of ['window', 'document', 'HTMLElement', 'MutationObserver']) global[name] = window[name];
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

let wrapper, scroll, overlay, outerHeight = 84, layoutBottom = 34, scrollTop = 0, scrollWrites = 0;
function Fixture({ mode, effectiveGlassCSS }) {
    const wrapperRef = React.useRef(null);
    const scrollRef = React.useRef(null);
    m.exports.useChatBottomReserve(wrapperRef, scrollRef, mode, mode === 'online', effectiveGlassCSS);
    return React.createElement('div', {
        'data-offline-mode': mode === 'online' ? 'false' : 'true',
        ref: el => { wrapperRef.current = wrapper = el; if (el) Object.defineProperty(el, "clientHeight", { value: 800, configurable: true }); },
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
        ref: el => {
            overlay = el;
            if (el) Object.defineProperties(el, {
                offsetHeight: { get: () => outerHeight, configurable: true },
                offsetTop: { get: () => 800 - outerHeight - layoutBottom, configurable: true },
                offsetParent: { get: () => wrapper, configurable: true },
            });
        },
    }));
}

(async () => {
    const viewport = new window.EventTarget();
    window.visualViewport = viewport;
    const app = require('react-dom/client').createRoot(document.getElementById('app'));
    const render = (mode, effectiveGlassCSS) => React.act(() => app.render(React.createElement(Fixture, { mode, effectiveGlassCSS })));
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

        // The actual glass-only CSS uses bottom:max(10px, env(safe-area-inset-bottom)).
        // A bottom-only movement does not resize the composer border box.
        const settled = async () => {
            await new Promise(r => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
        };
        const activate = kind => {
            wrapper.style.setProperty("--ii-kkt-chat-header", "1");
            wrapper.style.setProperty("--ii-kkt-flat-quote", kind === "flat" ? "1" : "0");
            overlay.style.position = "absolute";
            overlay.style.bottom = layoutBottom + "px";
            wrapper.setAttribute("data-ii-kkt-style", kind);
            overlay.setAttribute("data-ii-kkt-ready", "true");
        };
        // Native mode still uses height only; same bottom offset is irrelevant without actual skin + ready.
        outerHeight = 44;
        overlay.style.position = "absolute";
        overlay.style.bottom = "34px";
        notifyResize();
        assert.equal(reserve(), "44px");
        scroll.scrollTop = 470;
        scrollWrites = 0;
        activate("glass");
        await settled();
        assert.equal(reserve(), "78px", "resting glass clears the offset below the floating bar");
        assert.equal(scrollWrites, 1);
        // Keyboard attr changes bottom but not height: no resize signal.
        scrollWrites = 0;
        layoutBottom = 6;
        overlay.style.bottom = "6px";
        wrapper.setAttribute("data-online-keyboard-open", "");
        await settled();
        assert.equal(reserve(), "50px");
        assert.equal(scrollWrites, 1);
        resize(68, true);
        assert.equal(reserve(), "74px", "multiline glass includes actual keyboard gap");
        layoutBottom = 34;
        overlay.style.bottom = "34px";
        wrapper.removeAttribute("data-online-keyboard-open");
        await settled();
        assert.equal(reserve(), "102px", "closing restores glass home indicator gap");
        // Unresolved WebKit max() is still measured in untransformed layout pixels.
        layoutBottom = 29;
        overlay.style.bottom = "auto";
        window.dispatchEvent(new window.Event("chat-session-css-updated"));
        await settled();
        assert.equal(reserve(), "97px");
        scroll.scrollTop = 200;
        scrollWrites = 0;
        layoutBottom = 34;
        overlay.style.bottom = "34px";
        window.dispatchEvent(new window.Event("chat-session-css-updated"));
        await settled();
        assert.equal(reserve(), "102px");
        assert.equal(scrollWrites, 0, "moving glass does not pull a history reader to bottom");
        viewport.dispatchEvent(new window.Event("resize"));
        viewport.dispatchEvent(new window.Event("scroll"));
        await settled();
        assert.equal(scrollWrites, 0, "no repin while iOS viewport pans");
        // Flat has no extra reserve even if actual computed bottom happens to match glass.
        activate("flat");
        await settled();
        assert.equal(reserve(), "68px");
        activate("glass");
        await settled();
        assert.equal(reserve(), "102px");
        overlay.removeAttribute("data-ii-kkt-ready");
        await settled();
        assert.equal(reserve(), "68px", "plugin disabled/ready removed");
        overlay.setAttribute("data-ii-kkt-ready", "true");
        await settled();
        assert.equal(reserve(), "102px");
        overlay.setAttribute("data-ui", "multi-select");
        // Main room changes its refresh key for multi-selection; a real resize suffices here.
        notifyResize();
        assert.equal(reserve(), "68px", "multi-select uses existing height even with glass CSS active");
        overlay.setAttribute("data-ui","input");
        // Same-marker CSS edits may change only bottom after React commits.
        layoutBottom = 25;
        overlay.style.bottom = "25px";
        render("online","changed selected room CSS");
        assert.equal(reserve(), "93px");
        layoutBottom = 27;
        overlay.style.bottom = "27px";
        render("online","changed selected fallback CSS");
        assert.equal(reserve(), "95px");
        // Authoritative room mode disables the inset regardless of CSS variables,
        // including a malformed offline or mascot custom style.
        wrapper.setAttribute("data-offline-mode","true");
        await settled();
        assert.equal(reserve(), "68px");
        wrapper.removeAttribute("data-offline-mode");
        await settled();
        assert.equal(reserve(), "68px");
        wrapper.setAttribute("data-offline-mode","false");
        await settled();
        assert.equal(reserve(), "95px");
        wrapper.style.setProperty("--ii-kkt-chat-header", "0");
        wrapper.setAttribute("data-offline-notes","true");
        await settled();
        assert.equal(reserve(), "68px", "offline notes cannot add glass clearance");

        render('offline');
        assert.equal(observedBox, 'content-box', 'offline retains its existing geometry path');
        native = false;
        render('online');
        assert.equal(observedBox, 'content-box', 'other browsers retain their existing geometry path');
        console.log('PASS native/flat reserve unchanged; glass resting/keyboard/multiline/selection/ready/skin/offline and layout fallback; no viewport repin');
    } finally {
        React.act(() => app.unmount());
        window.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
