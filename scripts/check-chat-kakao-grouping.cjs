const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const source=fs.readFileSync('components/chat/chat-room.tsx','utf8'),ast=ts.createSourceFile('room.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=new Set(['kktCalendarDay','kktCalendarMinute','buildKktDisplayGroups']);
const text=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.has(n.name?.text)).map(n=>n.getText(ast)).join('\n');
const code=ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const build=new Function('uiRole','getChatFlowVisibleContent',code+';return buildKktDisplayGroups;')(m=>m.role,m=>m.content||'');
const base={role:'user',content:'文字',createdAt:'2026-11-20T10:00:00Z'};
const messages=[{...base,id:'u1'},{...base,id:'u2',createdAt:'2026-11-20T10:00:40Z'},{...base,id:'u3',createdAt:'2026-11-20T10:01:00Z'},
 {...base,id:'a1',role:'assistant',responseBatchId:'r1',senderCharacterId:'a'},{...base,id:'a2',role:'assistant',responseBatchId:'r1',senderCharacterId:'a'},
 {...base,id:'b1',role:'assistant',responseBatchId:'r1',senderCharacterId:'b'},
 {...base,id:'system',role:'system'},{...base,id:'u4'},{...base,id:'nextday',createdAt:'2026-11-21T10:00:00Z'}];
const {byId,dateStarts,speakerChanges,replyChanges}=build(messages,true);
assert.deepEqual([...replyChanges],['u3']);
assert.deepEqual([...speakerChanges],['a1','b1']);
assert.deepEqual([...build(messages,false).speakerChanges],['a1']);
assert.equal(byId.get('u1').lastId,'u2');assert.equal(byId.get('u2').firstId,'u1');assert.notEqual(byId.get('u2').key,byId.get('u3').key);
assert.equal(byId.get('a1').lastId,'a2');assert.notEqual(byId.get('a1').key,byId.get('b1').key);assert(!byId.has('system'));
assert.equal(byId.get('u4').firstId,'u4');assert(dateStarts.has('u1')&&dateStarts.has('nextday'));
assert(!build([{...base,id:'withdrawn',isRetracted:true},{...base,id:'thought',content:'',innerMonologue:'思考'}],false).byId.size);
console.log('PASS message groups: same-minute user runs, response batches, group sender boundaries, notices, date changes, retracted/thought-only records');

const turns=(more,group=false)=>[...build(more.map((msg,i)=>({...base,id:String(i),...msg})),group).speakerChanges];
assert.deepEqual(turns([{}, {role:"assistant",responseBatchId:"r1"}, {role:"assistant",responseBatchId:"r2"},{}]),["1","3"]);
const replies=(more,group=false)=>[...build(more.map((msg,i)=>({...base,id:String(i),...msg})),group).replyChanges];
assert.deepEqual(replies([{}, {role:"assistant",responseBatchId:"r1"}, {role:"assistant",responseBatchId:"r1",createdAt:"2026-11-20T10:10:00Z"}, {role:"assistant",responseBatchId:"r2"}]),["3"]);
assert.deepEqual(replies([{role:"assistant",senderCharacterId:"a",responseRoundId:"r1"},{role:"assistant",senderCharacterId:"a",responseRoundId:"r2"},{role:"assistant",senderCharacterId:"b",responseRoundId:"r2"}],true),["1"]);

for(const neutral of [{role:"system"},{role:"assistant",isRetracted:true},{role:"assistant",content:"",reasoningText:"draft"},
 {role:"assistant",content:"",recoveredDraftText:"draft"},{role:"assistant",content:"",statusPanel:{raw:"panel"}},{role:"assistant",faceToFaceKind:"action"}]){
 assert.deepEqual(turns([{},neutral,{role:"assistant"}]),[]);
}
assert.deepEqual(turns([{}, {role:"assistant",reasoningText:"thinking then talking"}]),["1"]);
assert.deepEqual(turns([{role:"assistant",senderName:"Li"},{role:"assistant",senderName:"Wu"},{role:"assistant",senderName:"Wu"}],true),["1"]);
assert.deepEqual(turns([{},{role:"assistant",createdAt:"2026-11-22T10:00:00Z"}]),[]);
console.log("PASS speaker changes only: user/character both directions, distinct group members, same-speaker new rounds, date/neutral/embedded thought boundaries");
const postcss=require('postcss');
const css=postcss.parse(fs.readFileSync('styles/chat.css','utf8'));
const gapRules=[];css.walkRules(r=>{if(r.selector.includes('[data-speaker-change]') && r.selector.includes('::before'))gapRules.push(r);});
assert.equal(gapRules.length,1);
assert.match(gapRules[0].selector,/\.chat-room-wrapper\[data-chat-kakao-skin\]\[data-offline-mode="false"\] > \.chat-room-main-pane\.chat-scroll-anchored\s*> \[data-chat-message-batch\]:is\(\[data-speaker-change\], \[data-reply-change\]\)::before$/);
assert.equal(gapRules[0].nodes.find(d=>d.prop==='flex').value,'0 0 var(--assistant-turn-gap, max(0px, calc(16px - var(--ii-message-gap, 4px))))');
assert.match(source,/data-speaker-change=\{displayGroups\.speakerChanges\.has\(msg\.id\) \|\| undefined\}/);
console.log('PASS spacing is scoped to a real online Kakao room and applies once to its whole changed-speaker or cross-reply batch');


const defaults=[];css.walkRules(r=>{if(r.selector.includes('[data-default-adjacent="continuous"]'))defaults.push(r);});
assert.equal(defaults.length,1);
assert.ok(defaults.every(r=>r.selector.includes('[data-offline-mode="false"]:not([data-chat-kakao-skin])')));
assert.equal(defaults[0].nodes.find(d=>d.prop==='margin-block-start').value,'-8px');
assert.match(source,/const defaultChatSpacing = !offlineMode && !effectiveChatCSS\.trim\(\);/);
assert.match(source,/className="page-body chat-room-main-pane flex flex-col gap-4 chat-scroll-anchored"/);
const continuations=(more,group=false)=>[...build(more.map((msg,i)=>({...base,id:String(i),...msg})),group).continuousMessages];
assert.deepEqual(continuations([{}, {}, {role:"assistant",responseBatchId:"r1"}, {role:"assistant",responseBatchId:"r1"}, {role:"assistant",responseBatchId:"r2"}, {role:"system"}, {role:"assistant",responseBatchId:"r2"}]),["1","3"]);
assert.deepEqual(continuations([{}, {role:"assistant",reasoningText:"draft",content:""}, {}]),[]);
assert.deepEqual(continuations([{},{createdAt:"2026-11-20T10:00:45Z"},{createdAt:"2026-11-20T10:01:00Z"},{createdAt:"2026-11-20T12:01:00Z"}]),["1"]);
assert.deepEqual(replies([{},{createdAt:"2026-11-20T10:00:45Z"},{createdAt:"2026-11-20T10:01:00Z"},{createdAt:"2026-11-20T12:01:00Z"}]),["2","3"]);
const oldRowResets=[];css.walkRules(r=>{if(r.selector.includes('chat-scroll-anchored') && (r.selector.includes('[data-spaced-turn]')||r.selector.includes('[data-assistant-turn]')))oldRowResets.push(r);});
assert.equal(oldRowResets.length,4);
assert.ok(oldRowResets.every(r=>r.selector.includes('[data-chat-default-spacing][data-offline-mode="false"]')));
assert.match(source,/data-chat-default-spacing=\{defaultChatSpacing && !kakaoQuoteSkin \|\| undefined\}/);

console.log('PASS native only: existing list gap16, adjacent same-round messages reduce to8; turns16, non-message rows and custom/skin/offline unchanged');
