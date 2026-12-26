const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),ts=require('typescript');
function load(file){const module={exports:{}};new Function('module','exports',ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(module,module.exports);return module.exports;}
const {normalizeProseParagraphDisplay:format,formatStoryProseDisplay:story,formatMemoryParagraphDisplay:formatMemory}=load('lib/prose-paragraph-display.ts');
const {joinMemorySegments}=load('lib/memory-entry-parts.ts');
for(const [input,expected] of [
 ['甲\n乙','甲\n\n乙'],['甲\n\n\n乙','甲\n\n乙'],['甲\n\n\n\n乙','甲\n\n乙'],['甲\n\n乙','甲\n\n乙'],['甲 \t\r\n  \r\n　\r\n　乙　\r\n\t\r\n','甲\n\n　乙'],
 ['甲\r乙','甲\n\n乙'],['\n\t\n甲 乙\n\n','甲 乙'],['\n　\t\n',''],
 ['第一段　第二句。','第一段　第二句。'],['甲\n  乙\n\t丙','甲\n\n  乙\n\n\t丙']
]) {const original=input;assert.equal(format(input),expected);assert.equal(format(expected),expected);assert.equal(input,original);}
assert.equal(story("一\n二\n\n\n三"),"一\n\n二\n\n三");
for (const raw of ["- a\n- b","1. a\n2. b","<div>甲\n乙</div>","```js\na\nb\n```","a|b\n---|---\n1|2"]) assert.equal(story(raw),raw);
const segments=[{content:'前半',sourceKeys:[]},{content:'句。  \r\n　\r\n',joinBefore:'',sourceKeys:[]},{content:'下一段',joinBefore:'\n\n',sourceKeys:[]}];
const raw=joinMemorySegments(segments);
assert.equal(raw,'前半句。  \r\n　\r\n\n\n下一段');
assert.equal(format(raw),'前半句。\n\n下一段');
assert.equal(formatMemory({content:raw,metadata:{summarySegments:segments}}),'前半句。\n\n下一段');
const actualSegments=[{content:'段一\n同段下一行    \r\n　',sourceKeys:[]},{content:'　段二\n同段',joinBefore:'\n',sourceKeys:[]}];
const actualRaw=joinMemorySegments(actualSegments);
assert.equal(formatMemory({content:actualRaw,metadata:{summarySegments:actualSegments}}),'段一\n\n同段下一行\n\n　段二\n\n同段');
assert.equal(formatMemory({content:'编辑后正文\n同一段',metadata:{summarySegments:actualSegments}}),'编辑后正文\n\n同一段');
assert.equal(formatMemory({content:actualRaw,metadata:{summarySegments:actualSegments}},3),'段一...');
assert.equal(formatMemory({content:'段一\n  \n\n段二\n同段'}),'段一\n\n段二\n\n同段');
assert.equal(joinMemorySegments(segments),raw,'display must never replace byte-for-byte memory merge content');
const memory=fs.readFileSync(path.join(root,'components/memory/memory-bank-page.tsx'),'utf8');
assert.match(memory,/formatMemoryParagraphDisplay\(entry, expandedId === entry.id/);
assert.match(memory,/value=\{segment.content\}/);assert.match(memory,/value=\{memoryEditor.content\}/);
const offline=fs.readFileSync(path.join(root,'components/chat/offline-dialogue-text.tsx'),'utf8');
assert.match(offline,/isStandaloneHtmlPreviewContent\(text\)/);
assert.match(offline,/role === "assistant" \? compactOfflineParagraphs\(narration\) : narration/);
console.log('PASS 1 blank line for prose display, whitespace-only lines collapsed, indentation preserved, idempotence, editors and user input unchanged.');
