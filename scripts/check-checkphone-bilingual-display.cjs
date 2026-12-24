const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
function load(file, imports={}) {
  const module={exports:{}};
  new Function("require","module","exports",ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(x=>imports[x],module,module.exports);
  return module.exports;
}
const shared=load("lib/bilingual-text.ts");
const {splitCheckPhoneBilingualDisplay:split}=load("lib/checkphone-bilingual-display.ts",{"./bilingual-text":shared});
for(const raw of [
 "老样子，只要不掉链子就行。|Same as usual, as long as they don't mess up.",
 "明天早操摸底，你那边新兵状态怎么样？|How is the condition of your new recruits for tomorrow morning's assessment?",
 "高强度纤维材质，防滑耐磨，适合野外实战训练。|High-strength fiber material, non-slip and wear-resistant, suitable for field combat training.",
]){
 const [original,translated]=raw.split("|");
 assert.deepEqual(split(raw),{original,translated,translationLabel:"英文"});
 assert.equal(shared.splitBilingualText(raw),null);
}
for(const raw of ["A|B","产品|ABS Plastic","商品名称|This is a product label","这是正常中文。","中文标题｜English title","项目|A B C D.","中文详情|English detail","中文内容。|A complete sentence without punctuation","中文内容。|https://example.invalid.","中文内容。|This is a link.|More", "中文\n|This is a table cell.","中文内容。|const value = 1; code.","这是普通的中文句子。|Same as before."]){
 assert.deepEqual(split(raw),shared.splitBilingualText(raw),raw);
}
for(const raw of ["Good morning!|早上好！","Hi|你好","A|甲|B|乙","Example line|例句\nsecond|第二段"]){assert.deepEqual(split(raw),shared.splitBilingualText(raw));}
const view=fs.readFileSync("components/checkphone/checkphone-bilingual-text.tsx","utf8");
assert.match(view,/splitCheckPhoneBilingualDisplay\(normalized\)/);assert.match(view,/"收起" \+ translationLabel/);
assert.match(view,/translated\?\.trim\(\) && translated\.trim\(\) !== normalized/);
const shopping=fs.readFileSync("components/checkphone/checkphone-shopping-page.tsx","utf8");assert.match(shopping,/splitCheckPhoneBilingualDisplay\(normalized\)/);assert.match(shopping,/translationPreview.translationLabel/);
assert(!fs.readFileSync("components/checkphone/checkphone-browser-page.tsx","utf8").includes("splitBilingualText("));
console.log("PASS reversed natural sentences, legitimate pipe fallback, normal foreign|Chinese unchanged, view-only toggle");
