const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const { outputFiles } = buildSync({ entryPoints: ["lib/story-theater-fields.ts"], write: false, platform: "node", bundle: true, format: "cjs" });
const m = { exports: {} };
new Function("module","exports","require", outputFiles[0].text)(m, m.exports, require);
const { theaterTextSlots, bindTheaterTextSlots } = m.exports;
const bind = (html, raw) => bindTheaterTextSlots(html, theaterTextSlots(html), raw);

const original = '<!doctype html><style>/* {{d1}} */</style><main title="{{d1}}"><b>{{viewer}}</b><span>{{ d1 }}</span><span>{{d2}}</span><code>{{d1}}</code></main><script>const sample="{{d1}}"</script>';
const sample = "viewer：34\nd1=面包 & 热茶 <二人份> $& {{RAW}}";
const result = bind(original, sample);
assert.equal(result.matched, true);
assert.equal(result.html, original.replace("<b>{{viewer}}</b>", "<b>34</b>").replace("<span>{{ d1 }}</span>", () => "<span>面包 &amp; 热茶 &lt;二人份&gt; $&amp; &#123;&#123;RAW&#125;&#125;</span>"));
for(const other of ['<p>{{RAW}} + {{d1}}</p>', '<p>{{d1}}</p><script>window.value=window.STORY_RAW</script>', '<p>无模板</p>']) {
  assert.deepEqual(bind(other, sample),{html:other,matched:false});
}
assert.deepEqual(bind(original,"这是普通文字，不是字段。"),{html:original,matched:false});
assert.deepEqual(bind(original,"d1="),{html:original,matched:false});
assert.equal(bind("<p>{{弹幕}}</p>", "弹幕＝今天见。").html, "<p>今天见。</p>");
console.log("PASS theater fields: text only, literal values, partial/empty matches, Chinese and legacy raw templates");
