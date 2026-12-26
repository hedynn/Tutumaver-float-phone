// Actual group engine and chat-room storage handlers. Provider and tool service are mocked; no external calls.

const assert=require('node:assert/strict'),fs=require('node:fs'),{build,transformSync}=require('esbuild');
const {window}=new(require('jsdom').JSDOM)('',{url:'https://fixture.invalid'});
Object.assign(globalThis,require('fake-indexeddb'));window.indexedDB=globalThis.indexedDB;
for(const k of ['window','document','localStorage','CustomEvent','StorageEvent','Event']) Object.defineProperty(globalThis,k,{configurable:true,value:k==='window'?window:window[k]});
const source=[
 'export {isChatWalletRetryBusy,waitForChatWalletRetry} from "./lib/chat-db";',
 'export {generateGroupChatCompletion,buildEditableGroupRoundText,parseGroupChatResponse} from "./lib/group-chat-engine";',
 'export {parseAIResponse} from "./lib/rich-message-parser";',
 'export {isChatCustomMoneyData} from "./lib/chat-custom-money";',
 'export {hydrateKvDb} from "./lib/kv-db";',
 'export {saveCharacters} from "./lib/character-storage";',
 'export {hydrateChatStorage,saveChatSessions,createResponseRoundId,createResponseBatchId,pushChatMessage,pushChatMessageWithCustomWallet,loadChatMessages,getLatestCharacterStateValues} from "./lib/chat-storage";',
 'export {ensureSettingsStorageHydrated,saveApiConfigs,saveBindingConfig,loadBindingConfig,createPreset,savePresets} from "./lib/settings-storage";',
].join('\n');
const actorNames=new Map([['甲','a'],['乙','b']]);
const toolArg='tool_value',plainReason='genuine upstream reasoning ';
// Includes apparent complete richer media, and a fellow group member in the sketch.
// Neither may become an actual rendered message or action.
const intro=n=>'考虑当前上下文和角色状态：\n检查规则：\nDRAFT_SENTINEL '+n+'\n组织聊天消息正文：\n[甲]: 草稿：[照片:样例] [邀请见面]。\n\n';
const lateIntro=n=>'这里暂时只是一段长文字，第一句看不出用途，不应因为它比较长就停止确认其余文本。只有后续出现不同种类明确的证据时，才可以确认怎样分开。\n当前系统时间：18:05。\n对方最后一条消息时间：18:00。\n- 检查【聊天输出格式】：\n只用短句。\n先构思状态栏内容：\n[甲]: 草稿：[照片:样例] [邀请见面]。\n检查状态栏字符数：十二个字符。\nDRAFT_SENTINEL '+n+'\n';
const transition='最终回复：\n';
const body=(n)=>'[甲]: [状态栏]心情=平静[/状态栏]\n甲的正式正文'+n+'。\n\n[乙]: [状态栏]心情=轻快[/状态栏]\n乙的正式正文'+n+'。';
const restTool='Fixture native safe local tool';
let executed=[];
(async()=>{
 const b=await build({stdin:{resolveDir:process.cwd(),contents:source},bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,
 plugins:[{name:'stub-local-tool',setup(x) {
  x.onLoad({filter:/\/lib\/tool-storage\.ts$/},({path})=>({loader:'ts',contents:fs.readFileSync(path,'utf8').replace('export function getEnabledTools(', 'function originalGetEnabledTools(')+'\nexport function getEnabledTools(){return [{name:"Fixture native safe local tool",description:"fixture only",parameterSchema:"{}",source:"rest",sourceId:"fixture-id"}]}'}));
  x.onLoad({filter:/\/lib\/tool-executor\.ts$/},({path})=>({loader:'ts',contents:fs.readFileSync(path,'utf8').replace('export async function executeToolCalls(', 'async function originalExecuteToolCalls(')+'\nexport async function executeToolCalls(calls:any[]){globalThis.executed.push(calls);return [{name:"Fixture native safe local tool",success:true,data:"本地执行完成",continueConversation:true}]}'}));
 }}]});
 const m={exports:{}};new Function('module','require',b.outputFiles[0].text)(m,require);
 const a=m.exports;
 globalThis.executed=executed;
 await a.hydrateKvDb();await a.hydrateChatStorage();await a.ensureSettingsStorageHydrated();
 const stamp=new Date().toISOString();
 a.saveCharacters([...actorNames].map(([name,id])=>({id,name,persona:'群聊角色',createdAt:stamp,updatedAt:stamp})));
 const preset=a.createPreset('群聊样本');a.savePresets([preset]);
 const roomSource=fs.readFileSync('components/chat/chat-room.tsx','utf8');
 const groupStart=roomSource.indexOf('    const processGroupParts =');
 const groupEnd=roomSource.indexOf('    // AI auto-play:',groupStart);
 const processFn=roomSource.slice(groupStart,groupEnd);
 const middleStart=roomSource.indexOf('                    onTextPart: async (text, senderInfo, options) => {');
 const middleEnd=roomSource.indexOf('                    onToolNotice:',middleStart);
 const middleFn='let pendingGroupReasoning; const savedGroupDrafts=new Set(); const callbacks={'+roomSource.slice(middleStart,middleEnd)+'};\nreturn {...callbacks,setReason:t=>{pendingGroupReasoning=t;}}';
 assert.ok(groupStart>=0&&groupEnd>groupStart&&middleStart>=0&&middleEnd>middleStart);
 for(const stream of [false,true]) for(const mode of ['plain','native','text-tools','unchanged','late','malformed']){
  const group={id:'group-'+mode+String(stream),contactId:'unused',isGroup:true,groupName:'样本群',participantIds:['a','b'],streamOnline:stream,createdAt:stamp,updatedAt:stamp};
  a.saveChatSessions([group]);
  const cfg={id:'test-api',provider:'OpenAI',baseUrl:'https://fixture.invalid/v1',apiKey:'dummy',defaultModel:'deepseek-reasoner',enableNativeTools:mode==='native'};
  a.saveApiConfigs([cfg]);a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:cfg.id,presetId:preset.id}},false);
  const requestList=[], previews=[], toolTurns=[], textRounds=[], failures=[];
  let previewResets=0;
  const draftFor=mode==='malformed'?n=>'[甲]: [状态栏]\n'+lateIntro(n):mode==='late'?lateIntro:intro;
  const needsReset=mode==='late'||mode==='malformed';
  const scope={...a,session:group,throwIfGenerationStopped:()=>{},FACE_SCENE_ID:'face-fake',isGroupMuted:()=>false,
   applyGroupSelfNicknameTag:(_r,_p,t)=>t,statusRegionCfg:{mode:'custom'},customStatusActive:true,stripInvalidStickerParts:p=>p,canCarryFoldedPanel:()=>true,
   buildAssistantMessageDraft:(_p,d)=>d,dispatchChatMessageNotice:()=>{},isPendingChatGeneratedImageMessage:()=>false,resolveGroupQuoteMetadata:()=>({}),
   isCurrentGeneration:()=>true,clearOnlineStreamPreview:()=>{},
   cleanEditableAssistantText:t=>t, generationGuard:{},setMessages:()=>{},
  };
  const roomGroup=new Function(...Object.keys(scope),transformSync(processFn,{loader:'ts'}).code+'\nreturn processGroupParts;')(...Object.values(scope));
  const middle=new Function(...Object.keys(scope),transformSync(middleFn,{loader:'ts'}).code)(...Object.values(scope));
  const nextState=()=>{};
  let reason='';
  global.fetch=async (url,init)=>{
   assert.equal(String(url),'https://fixture.invalid/v1/chat/completions');
   const req=JSON.parse(init.body),n=requestList.push(req);
   assert.equal(req.stream===true,stream);
   if(n===2){
    assert.doesNotMatch(JSON.stringify(req.messages),/DRAFT_SENTINEL|照片:样例/);
    if(mode==='native'){
      const assistant=req.messages.find(item=>item.role==='assistant'&&item.tool_calls?.length);
      assert.equal(assistant.reasoning_content,plainReason+'1');
      assert.ok(req.messages.some(item=>item.role==='tool'&&item.tool_call_id==='group-tool'));
    }
   }
   const directive='[甲执行动作:'+restTool+'('+JSON.stringify({value:toolArg})+')]';
   const finalBody=body(n)+(n===1&&mode==='text-tools'?'\n'+directive:'');
   const text=mode==='unchanged'?'[甲]: 考虑当前上下文和角色状态：这本书很有趣。\n[乙]: 我知道。':draftFor(n)+(needsReset?'开始调用 append_chunk。\n':transition)+finalBody;
   const tools=n===1&&mode==='native'?[{id:'group-tool',type:'function',function:{name:req.tools[0].function.name,arguments:JSON.stringify({actorName:'甲',args:{value:toolArg}})}}]:null;
   const packet={content:text,reasoning_content:plainReason+n,...(tools?{tool_calls:tools}:{})};
   if(!stream)return Response.json({choices:[{message:packet,finish_reason:'stop'}]});
   const frames=[{reasoning_content:packet.reasoning_content},...Array.from(text,c=>({content:c}))];
   if(tools)frames.push({tool_calls:tools.map((x,i)=>({...x,index:i}))});
   return new Response(frames.map(delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\n\n').join('')+'data: [DONE]\n\n');
  };
  const result=await a.generateGroupChatCompletion(group,[],{
   onStreamDelta:t=>previews.push(t),
   onStreamPreviewReset:()=>{ assert.ok(previews.length);previews.length=0;previewResets++; },
   onReasoning:t=>{reason=t;middle.setReason(t);},
   onToolNotice:t=>{if(t.startsWith('⚠️'))failures.push(t);},
   onTextPart:async (...args)=>{textRounds.push(args);await middle.onTextPart(...args);},
   onNativeToolAssistantTurn:async turn=>{
     toolTurns.push(turn);
     await roomGroup(a.parseGroupChatResponse(turn.content,actorNames),nextState,undefined,turn.reasoning,{instantReveal:true,recoveredDraft:turn.recoveredDraft});
   },
  },{recoverOnlineDraft:true,disableTools:mode==='plain'||mode==='unchanged'||needsReset});
  assert.deepEqual(failures,[]);
  assert.equal(requestList.length,mode==='native'||mode==='text-tools'?2:1);
  assert.equal(previewResets,needsReset&&stream?1:0);
  if(mode==='unchanged'){
    assert.deepEqual(result.map(x=>x.responseText),['考虑当前上下文和角色状态：这本书很有趣。','我知道。']);
    assert.equal(result.some(x=>x.recoveredDraft),false);
    continue;
  }
  if(stream)assert.doesNotMatch(previews.join(''),/DRAFT_SENTINEL|照片:样例/);
  const expectedFinal=mode==='native'||mode==='text-tools'?2:1;
  assert.deepEqual(result.map(x=>x.characterId),['a','b']);
  assert.deepEqual(result.map(x=>x.recoveredDraft),[draftFor(expectedFinal),undefined]);
  await roomGroup(result,nextState,undefined,reason,{instantReveal:true});
  const stored=a.loadChatMessages(group.id);
  assert.equal(stored.filter(x=>x.recoveredDraftText).length,expectedFinal);
  assert.ok(stored.every(x=>!/DRAFT_SENTINEL|照片:样例/.test(x.content+x.rawResponseText)));
  const last=stored.slice(-2);
  assert.deepEqual(last.map(x=>[x.senderCharacterId,x.statusPanel,x.recoveredDraftText]),[
    ['a','心情=平静',draftFor(expectedFinal)],['b','心情=轻快',undefined],
  ]);
  if(mode==='native'){
    assert.equal(toolTurns.length,1);
    assert.doesNotMatch(JSON.stringify(toolTurns[0].rawContent),/DRAFT_SENTINEL/);
  }
  if(mode==='text-tools'){
    assert.equal(textRounds.length,2);
    assert.equal(textRounds[0][1].responseRoundId,textRounds[1][1].responseRoundId);
    assert.equal(stored.slice(0,2).filter(x=>x.recoveredDraftText).length,1);
  }
  console.log('PASS actual group entrypoint + two-member UI storage',mode,stream?'stream':'nonstream');
 }
 assert.equal(executed.length,4);
 window.close();
})().catch(e=>{console.error(e);process.exitCode=1});

