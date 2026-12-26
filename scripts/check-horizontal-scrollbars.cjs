// Source policy regression; verifies the CSS cascade is axis-specific.
// Actual iOS scroll indicators are controlled by WebKit/OS and need device QA.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const postcss = require("postcss");
const base = fs.readFileSync(path.join(__dirname, "../styles/base.css"), "utf8");
const globalCSS = fs.readFileSync(path.join(__dirname, "../app/globals.css"), "utf8");
assert.match(globalCSS, /@import "\.\.\/styles\/base\.css"/, "policy is loaded for every app");
const ast = postcss.parse(base);
const horizontal = [];
ast.walkRules(rule => {
    if (rule.selector.includes("::-webkit-scrollbar:horizontal")) horizontal.push(rule);
});
assert.equal(horizontal.length, 1, "one global horizontal policy");
const rule = horizontal[0];
assert.equal(rule.parent.type, "root", "horizontal policy is not desktop-only");
assert.equal(rule.selector, ":where(*)::-webkit-scrollbar:horizontal", "matches all horizontal bars only");
const decls = rule.nodes.filter(n => n.type === "decl");
assert.deepEqual(decls.map(n => [n.prop, n.value, n.important]), [["height", "0", true], ["display", "none", true]]);
assert(!decls.some(n => /^overflow|^touch-action|^scrollbar-width|^scrollbar-color|^width|^scroll-snap|^scroll-behavior/.test(n.prop)), "no scroll/vertical geometry changes");
const desktop = ast.nodes.find(n => n.type === "atrule" && n.name === "media" && n.params === "not all and (pointer: coarse)");
assert(desktop, "existing desktop scroll policy preserved");
assert.match(desktop.toString(), /\.offline-archive-detail-sheet, \.backend-logs > \.page-body/, "long record views remain exempt from existing desktop vertical hiding");
assert(desktop.nodes.some(n => n.type === "rule" && n.selector.endsWith("::-webkit-scrollbar") && !n.selector.includes(":horizontal")), "existing desktop policy not changed");
assert(!ast.nodes.some(n => n.type === "rule" && n.selector.includes("::-webkit-scrollbar:vertical")), "no new vertical pseudo style");
// iOS/WebKit fallback for the reported single-axis Check Phone history rail.
const cp = postcss.parse(fs.readFileSync(path.join(__dirname, "../styles/checkphone.css"), "utf8"));
const find = selector => {
    const rules = [];
    cp.walkRules(r => { if (r.selector === selector) rules.push(r); });
    return rules[rules.length - 1];
};
const values = r => Object.fromEntries(r.nodes.filter(n => n.type === "decl").map(n => [n.prop, n.value]));
const rail = values(find(".cp-history-tabs"));
assert.equal(rail["overflow-x"], "auto", "horizontal swiping remains enabled");
assert.equal(rail["overflow-y"], "hidden", "only a single-axis rail can use scrollbar-width:none");
assert.equal(rail.flex, "none", "rail retains full intrinsic button height");
assert.equal(rail["scrollbar-width"], "none");
assert.equal(values(find(".cp-history-tabs::-webkit-scrollbar")).display, "none");
const list = values(find(".cp-history-list"));
assert.equal(list["overflow-y"], "auto", "vertical list retains normal scrolling");
assert.equal(list["scrollbar-width"], undefined, "do not hide vertical history scrollbar");
assert(!find(".cp-history-list::-webkit-scrollbar"), "no hidden vertical fallback");
// Other app rails have fixed/nowrap children and do not carry vertical content.
const rails = [
    ["styles/music.css", ".music-source-tabs"],
    ["components/browser/browser.css", ".hb-favorites"],
    ["components/netflix/netflix.css", ".nf-companions-list"],
    ["components/twitter/twitter-app.module.css", ".cameraRail"],
    ["components/ytb/ytb-app.module.css", ".channelButtons"],
];
for (const [file, selector] of rails) {
    const ast = postcss.parse(fs.readFileSync(path.join(__dirname, "..", file), "utf8"));
    let rail, pseudo;
    ast.walkRules(r => {
        if (r.selector === selector) rail = {...rail, ...values(r)};
        if (r.selector === selector + "::-webkit-scrollbar") pseudo = {...pseudo, ...values(r)};
    });
    assert(rail && pseudo, file + " rail fallback exists");
    assert.equal(rail["overflow-x"], "auto", selector + " still scrolls horizontally");
    assert.equal(rail["overflow-y"], "hidden", selector + " only horizontal scrolling");
    assert.equal(rail["scrollbar-width"], "none", selector + " hides indicators only on the single-axis rail");
    assert.equal(pseudo.display, "none", selector + " legacy WebKit fallback");
}
for (const [file, selector] of [["styles/qa.css", ".qa-markdown table"], ["styles/qa.css", ".qa-codeblock pre"], ["styles/story.css", ".story-richtext pre"]]) {
    const ast = postcss.parse(fs.readFileSync(path.join(__dirname, "..", file), "utf8"));
    ast.walkRules(r => {
        if (r.selector === selector) {
            const decls = values(r);
            assert.notEqual(decls["scrollbar-width"], "none", selector + " does not lose its vertical indicator");
            assert.notEqual(decls["overflow-y"], "hidden", selector + " can still scroll vertically");
        }
        assert.notEqual(r.selector, selector + "::-webkit-scrollbar", selector + " no axis-unqualified hiding");
    });
}
// Tailwind horizontal rail fallback: do not change generic hide-scrollbar.
const baseRules = selector => ast.nodes.find(r => r.type === "rule" && r.selector.split(",").map(x => x.trim()).includes(selector));
for (const selector of [".overflow-x-auto.hide-scrollbar", ".hide-horizontal-scrollbar"]) {
    const rule = values(baseRules(selector));
    assert.equal(rule["overflow-y"], "hidden");
    assert.equal(rule["scrollbar-width"], "none");
    assert.equal(rule["overflow-x"], undefined, "caller retains original horizontal scrolling");
    assert.equal(values(baseRules(selector + "::-webkit-scrollbar")).display, "none");
}
const generic = values(baseRules(".hide-scrollbar"));
assert.deepEqual(generic, {"overscroll-behavior": "none"}, "generic utility still allows vertical indicators");
assert(!baseRules(".hide-scrollbar::-webkit-scrollbar"), "mixed-axis hide-scrollbar users untouched");
for (const file of ["components/chat/emoji-panel.tsx", "components/chat/gift-picker-modal.tsx", "components/chat/sticker-search-suggest.tsx"]) {
    const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert(/className="[^"]*overflow-x-auto[^"]*hide-scrollbar/.test(text), file + " confirmed single-row utility");
}
const weibo = fs.readFileSync(path.join(__dirname, "../components/checkphone/checkphone-weibo-page.tsx"), "utf8");
assert(/className="hide-horizontal-scrollbar"\s*style=\{\{\s*display: "flex",\s*gap: "8px",\s*overflowX: "auto"/.test(weibo), "Weibo quick replies opt in while preserving swipe");
console.log("PASS global horizontal scrollbar-only policy + six CSS rails + confirmed Tailwind/Weibo rails; vertical and mixed-axis scroll behavior unchanged");
