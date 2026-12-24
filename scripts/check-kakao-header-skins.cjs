// Verify scoped production CSS declarations/cascade against representative DOM.
// This is not a screenshot/layout test; JSDOM does not implement backdrop filters.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const postcss = require("postcss");
const { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const load = file => {
    const module = { exports: {} };
    new Function("module", "exports", ts.transpileModule(read(file), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText)(module, module.exports);
    return module.exports;
};
const { scopeSessionCSS } = load("lib/css-scoper.ts");
const { BUILTIN_CHAT_CSS_SCHEMES: skins } = load("lib/builtin-chat-css.ts");
const fixture = '<header class="page-header chat-room-main-pane" data-ui="header"><div class="page-header-safe-area"></div><div class="page-header-content"><button class="page-back-btn"></button><span class="page-title">角色</span><div class="page-header-right"><button></button></div></div></header><div class="chat-input-bar chat-room-main-pane" data-ui="input" data-ii-kkt-ready="true"><textarea class="chat-input-textarea"></textarea></div>';
const cases = ["native", "flat", "glass", "offline"];
const css = [
    read("styles/components.css"), read("styles/chat.css"), read("styles/chat-night.css"),
    ...skins.flatMap(skin => {
        const kind = skin.id.endsWith("group") ? "flat" : "glass";
        const contexts = kind === "flat" ? ["flat", "offline"] : ["glass"];
        return contexts.map(context => scopeSessionCSS(skin.css, ".session-" + context));
    }),
];
const props = new Set(["background", "backdrop-filter", "-webkit-backdrop-filter", "--ii-flat-bar-surface", "bottom"]);
const declarations = [];
const layers = new Map();
const layerName = rule => {
    const names = [];
    for (let p = rule.parent; p; p = p.parent) if (p.type === "atrule" && p.name === "layer") names.unshift(p.params);
    return names.join(".");
};
for (const source of css) {
    postcss.parse(source).walkRules(rule => {
        if (!rule.selector.includes("header") && !rule.selector.includes("chat-input") && !rule.selector.includes("chat-room-wrapper")) return;
        const relevant = rule.nodes.filter(node => node.type === "decl" && props.has(node.prop));
        if (!relevant.length) return;
        const layer = layerName(rule);
        if (layer && !layers.has(layer)) layers.set(layer, layers.size + 1);
        for (const selector of postcss.list.comma(rule.selector)) declarations.push({ selector, relevant, layer });
    });
}
// Our tested selectors only use tags, classes, attributes and :where.
// :where contributes zero specificity. Ignore pseudo-elements in node matching.
const specificity = selector => {
    const s = selector.replace(/:where\([^)]*\)/g, "");
    const attrs = (s.match(/\[[^\]]*\]/g) || []).length;
    const plain = s.replace(/\[[^\]]*\]/g, "");
    return (plain.match(/#[\w-]+/g) || []).length * 10000 +
        ((plain.match(/\.[\w-]+/g) || []).length + attrs + (plain.match(/:(?!:)[\w-]+/g) || []).length) * 100 +
        (plain.replace(/[.#:][\w-]+/g, "").match(/\b[a-z][\w-]*\b/g) || []).length;
};
function value(node, property) {
    let best;
    for (const [order, rule] of declarations.entries()) {
        if (rule.selector.includes("::")) continue;
        let matches;
        try { matches = node.matches(rule.selector); } catch { continue; }
        if (!matches) continue;
        for (const d of rule.relevant) {
            if (d.prop !== property) continue;
            const layer = rule.layer ? layers.get(rule.layer) : 100000;
            const score = [d.important ? 1 : 0, d.important ? -layer : layer, specificity(rule.selector), order];
            if (!best || score.some((v, i) => v > best.score[i] && score.slice(0, i).every((x, j) => x === best.score[j]))) {
                best = { score, value: d.value.trim().toLowerCase() };
            }
        }
    }
    return best?.value;
}
const transparent = v => v === "transparent" || v === "none transparent";
let checks = 0;
for (const theme of ["light", "dark"]) {
    const dom = new JSDOM('<div class="chat-app" data-chat-theme="' + theme + '">' +
        cases.map(kind => '<div class="chat-room-wrapper session-' + kind + '" data-offline-mode="' + (kind === "offline") + '"' +
            (kind === "offline" ? ' data-offline-notes="true"' : "") + '>' + fixture + "</div>").join("") + "</div>");
    const doc = dom.window.document;
    for (const kind of cases) {
        const room = doc.querySelector(".session-" + kind);
        const header = room.querySelector("header");
        const safe = room.querySelector(".page-header-safe-area");
        const content = room.querySelector(".page-header-content");
        const bottom = room.querySelector(".chat-input-bar");
        if (kind === "native") {
            assert.match(value(header, "backdrop-filter"), /^blur\(20px\)/);
            assert.notEqual(value(header, "background"), "var(--ii-flat-bar-surface)");
            checks += 2;
            continue;
        }
        for (const prop of ["backdrop-filter", "-webkit-backdrop-filter"]) {
            for (const node of [header, safe, content]) {
                assert.equal(value(node, prop), "none", kind + "/" + theme + "/" + prop);
                checks++;
            }
        }
        assert(transparent(value(safe, "background")));
        assert(transparent(value(content, "background")));
        checks += 2;
        if (kind === "flat") {
            assert.equal(value(header, "background"), "var(--ii-flat-bar-surface)");
            assert.equal(value(bottom, "background"), "var(--ii-flat-bar-surface)");
            assert.equal(value(room, "--ii-flat-bar-surface"), theme === "dark" ? "#1e1e21" : "#fff");
            assert.equal(value(bottom, "bottom"), "0");
            checks += 4;
        } else if (kind === "glass") {
            assert(transparent(value(header, "background")));
            for (const selector of [".page-back-btn", ".page-header-right"]) {
                const control = room.querySelector(selector);
                assert.match(value(control, "background"), /^rgba\(/);
                for (const prop of ["backdrop-filter", "-webkit-backdrop-filter"]) assert.equal(value(control, prop), "blur(11px) saturate(105%)");
                checks += 3;
            }
            assert.match(value(bottom, "background"), /^rgba\(/);
            assert.equal(value(bottom, "backdrop-filter"), "blur(11px) saturate(105%)");
            assert.match(value(bottom, "bottom"), /^max\(10px,/);
            checks += 4;
        } else {
            assert(transparent(value(header, "background")), "offline notes keep their existing header");
            checks++;
        }
    }
    dom.window.close();
}
for (const skin of skins) {
    const ast = postcss.parse(skin.css);
    ast.walkRules(rule => {
        if (/header\.page-header[^,]*\:\:before/.test(rule.selector)) {
            assert(!rule.nodes.some(node => node.type === "decl" && /(?:backdrop-filter|mask-image)$/.test(node.prop) && node.value !== "none"), "no full-width header blur/mask in either skin");
        }
    });
}
console.log("PASS Kakao header: " + checks + " scoped CSS checks across native/flat/glass/offline and day/night; preserves glass control/compose surfaces");
