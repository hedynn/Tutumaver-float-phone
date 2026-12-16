// Isolated production parser/storage/background and component regression tests.
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');let checks=0;
function check(name,test){assert(test,name);checks++;console.log('PASS '+name);}
const empty=new Proxy({},{get:(_,key)=>key==='__esModule'?false:()=>[]});
function load(file,mocks={},append=''){
 const source=fs.readFileSync(path.join(root,file),'utf8')+append;
 const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const module={exports:{}};new Function('require','module','exports',out)(id=>mocks[id]||empty,module,module.exports);return module.exports;
}
const values=new Map(),kv={registerKvMigration(){},registerDynamicPrefix(){},kvGet:k=>values.get(k)||null,kvSet:(k,v)=>values.set(k,v)};
const characters=[{id:'a',name:'A'},{id:'b',name:'B'}];
global.window={dispatchEvent(){},addEventListener(){},removeEventListener(){}};global.CustomEvent=class{constructor(type,opts){this.type=type;this.detail=opts?.detail}};
const face=load('lib/chat-face-to-face.ts');
const state=load('lib/state-value-parser.ts'),shell=load('lib/action-parser.ts');
const parser=load('lib/rich-message-parser.ts',{'./chat-face-to-face':face,'./state-value-parser':state,'./action-parser':shell,'./text-tool-protocol':load('lib/text-tool-protocol.ts'),'./music-share-format':load('lib/music-share-format.ts'),'./wallet-storage':{walletCurrency:x=>x||'CNY',formatCurrencyAmount:String,WALLET_CURRENCIES:['CNY','KRW']},'./custom-app-chat-directives':{loadCustomAppChatDirectives:()=>[]}});
const action='【现场动作】A放下杯子。\n\nB拉开椅子。【/现场动作】';
const actionMessage={id:'action',content:action,faceToFaceMode:true,faceToFaceKind:'action'};
check('action has no quote permission',!face.canQuoteChatMessage(actionMessage));
check('speech remains quotable',face.canQuoteChatMessage({faceToFaceKind:'speech'}));
check('model quote of action text becomes plain reply',!face.withoutFaceActionQuote({content:'回应正文',mediaType:'quote',mediaData:{quotePreview:'A放下杯子。'}},[actionMessage]).mediaType);
check('quote by action ID blocked',!face.withoutFaceActionQuote({content:'回应正文',mediaType:'quote',mediaData:{quoteMessageId:'action'}},[actionMessage]).mediaType);
check('action quote does not discard actual reply',face.withoutFaceActionQuote({content:'回应正文',mediaType:'quote',mediaData:{quotePreview:action}},[]).content==='回应正文');
check('normal speech quote unchanged',face.withoutFaceActionQuote({content:'回应正文',mediaType:'quote',mediaData:{quotePreview:'你好'}},[actionMessage]).mediaType==='quote');
const raw='你好。\n\n'+action+'\n\n坐吧。';
check('mode off has no injected scene',!face.faceToFaceInstruction({}));
check('spectator excludes scene',!face.faceToFaceInstruction({faceToFaceEnabled:true,isSpectator:true}));
check('mode with actions disabled excludes custom action prompt',!face.faceToFaceInstruction({faceToFaceEnabled:true,faceToFaceActions:false,faceToFaceActionPrompt:'CUSTOM'}).includes('CUSTOM'));
check('enabled custom action prompt injected',face.faceToFaceInstruction({faceToFaceEnabled:true,faceToFaceActions:true,faceToFaceActionPrompt:'CUSTOM'}).includes('CUSTOM'));
check('default action prompt used',face.faceToFaceInstruction({faceToFaceEnabled:true,faceToFaceActions:true}).includes('尊重用户的行动自主权'));
check('user short action syntax',face.parseUserFaceAction('【动作】坐下')==='坐下');
check('whole bracket is action without a prefix',face.parseUserFaceAction('【走过去，在他旁边坐下】')==='走过去，在他旁边坐下');
check('multiline bracket action is preserved',face.parseUserFaceAction('【坐下\n放下杯子】')==='坐下\n放下杯子');
check('nested bracket belongs to one enclosing action',face.parseUserFaceAction('【看向写着【入口】的门】')==='看向写着【入口】的门');
for(const text of ['【】','【   】','【坐下】我来了','我说【你好】','【坐下】【喝水】','【坐下'])check('mixed/empty/unclosed input stays ordinary: '+text,face.parseUserFaceAction(text)===null);
check('user closed action syntax',face.parseUserFaceAction(action)===face.faceActionText(action));
let parsed=parser.parseAIResponse(raw,[],{actions:true});
check('ordered speech/action/speech',parsed.parts.length===3&&parsed.parts[1].faceToFaceAction&&parsed.parts[0].content==='你好。'&&parsed.parts[2].content==='坐吧。');
check('multiline shared action preserved',parsed.parts[1].content===action);
check('actions off filters complete action',parser.parseAIResponse(raw,[],{actions:false}).parts.length===2);
check('ordinary rich chat parser unchanged',parser.parseAIResponse('普通消息\n\n第二条',[]).parts.length===2);
const assembler=load('lib/llm-prompt-assembler.ts',{'./character-storage':{loadCharacters:()=>characters}});
const group=load('lib/group-chat-engine.ts',{'./chat-face-to-face':face,'./character-storage':{loadCharacters:()=>characters},'./llm-prompt-assembler':assembler});
const names=new Map([['A','a'],['B','b']]);
const segments=group.parseGroupChatResponse('[B]: 前一句\n'+action+'\n[A]: 后一句',names,{actions:true});
check('group action independent of actor',segments.length===3&&segments[0].characterId==='b'&&segments[1].characterId===face.FACE_SCENE_ID&&segments[2].characterId==='a');
check('group disabled action filtered',group.parseGroupChatResponse('[B]: 前一句\n'+action+'\n[A]: 后一句',names,{actions:false}).length===2);
check('group unknown member excluded',group.parseGroupChatResponse('[X]: 不应出现\n[A]: 你好',names,{actions:true}).length===1);
const quote={id:'quote',role:'user',content:'回复',faceToFaceMode:true,mediaType:'quote',mediaData:{quotePreview:'原话'}};
check('group rich quote keeps historical scene',group.annotateGroupHistory([quote],['a','b'],'U')[0].content.includes('[当时为面对面交流]'));
const persisted={messages:[],sessions:[],contacts:[]};const db={initChatDb:async()=>structuredClone(persisted),dbCommitReplyEdit:async()=>{}};
for(const name of ['dbPutMessage','dbPutMessages','dbPutSessions','dbPutContacts','dbReplaceSessions','dbReplaceContacts','dbDeleteMessage','dbDeleteMessagesByIds','dbDeleteMessagesBySession'])db[name]=()=>{};
const photo=load('lib/chat-reply-photo.ts');
const sticker=load('lib/chat-reply-sticker.ts');
const quotes=load('lib/chat-reply-quote.ts');
const storeMocks={'./chat-reply-sticker':sticker,'./chat-reply-quote':quotes,'./time-letters-events':{currentLetters:()=>undefined},'./chat-reply-photo':photo,'./chat-face-to-face':face,'./chat-db':db,'./kv-db':kv,'./character-storage':{loadCharacters:()=>characters},'./chat-plugin-hooks':{runChatPluginTransformSync:(_n,p)=>p,emitChatPluginEvent(){}},'./settings-storage':{resolveUserIdentity:()=>({id:'u',name:'U'})},'./rich-message-parser':parser};
const store=load('lib/chat-storage.ts',storeMocks);
(async()=>{
 await store.hydrateChatStorage();
 store.saveChatSessions([{id:'s',contactId:'a',unreadCount:0,updatedAt:new Date().toISOString(),isPinned:false,faceToFaceEnabled:true,faceToFaceActions:true,faceToFaceActionColor:'#123456',faceToFaceActionSize:125},{id:'g',contactId:'group',isGroup:true,participantIds:['a','b'],unreadCount:0,updatedAt:new Date().toISOString(),isPinned:false}]);
 check('session style and switches retained',store.loadChatSessions()[0].faceToFaceActionSize===125&&store.loadChatSessions()[0].faceToFaceEnabled);
 const m=store.pushChatMessage({sessionId:'s',role:'assistant',content:action,faceToFaceMode:true,faceToFaceKind:'action',responseBatchId:'batch',rawResponseText:raw});
 check('action storage metadata retained',store.loadChatMessages('s')[0].faceToFaceKind==='action');
 const blockedQuote=store.pushChatMessage({sessionId:'s',role:'user',content:'实际发言',mediaType:'quote',mediaData:{quoteMessageId:m.id,quotePreview:action}});
 check('storage rejects action quote',!blockedQuote.mediaType&&blockedQuote.content==='实际发言');
 store.deleteChatMessage(blockedQuote.id);
 const rebuilt=await store.replaceResponseBatchWithParts('s','batch',raw,parsed.parts);
 check('batch edit preserves action and speech kinds',rebuilt.length===3&&rebuilt[1].faceToFaceKind==='action'&&rebuilt[0].faceToFaceKind==='speech');
 check('batch edit keeps historical mode',rebuilt.every(m=>m.faceToFaceMode));
 store.deleteChatMessage(rebuilt[1].id);
 check('action delete removes stored action',store.loadChatMessages('s').length===2&&!store.loadChatMessages('s').some(m=>m.content.includes('放下杯子')));
 check('action delete removes editable raw copy',store.loadChatMessages('s').every(m=>!m.rawResponseText.includes('放下杯子')));
 store.pushChatMessage({sessionId:'g',role:'assistant',content:'B讲话',senderCharacterId:'b',responseRoundId:'round',faceToFaceMode:true,faceToFaceKind:'speech'});
 const rebuiltGroup=await store.replaceGroupResponseRound('g','round',raw,[{content:action,faceToFaceMode:true,faceToFaceKind:'action'},{content:'A讲话',senderCharacterId:'a',faceToFaceMode:true,faceToFaceKind:'speech'}]);
 check('group round edit scene has no fake sender',rebuiltGroup[0].faceToFaceKind==='action'&&!rebuiltGroup[0].senderCharacterId&&rebuiltGroup[1].senderCharacterId==='a');
 const photoRaw='原文一\n\n[照片:使用参考图:咖啡]\n\n原文二\n\n[照片：风景]';
 const photoBase={sessionId:'s',role:'assistant',responseBatchId:'photo-test',rawResponseText:photoRaw};
 store.pushChatMessage({...photoBase,content:'原文一'});
 const generated=store.pushChatMessage({...photoBase,content:'shot.png',mediaType:'media_file',mediaUrl:'asset://generated',mediaData:{fileType:'image',label:'咖啡',imageSource:'generated'}});
 store.pushChatMessage({...photoBase,content:'原文二'});
 const pending=store.pushChatMessage({...photoBase,content:'',mediaType:'image',mediaData:{label:'风景',imageGenerationStatus:'pending'}});
 const photoText=photo.replyTextWithoutPhotoDirectives(photoRaw).replaceAll('原文','修改');
 check('reply editor hides plain and reference photo directives',!photoText.includes('[照片')&&photoText.includes('修改二'));
 const editPhotos=await store.replaceResponseBatchWithParts('s','photo-test',photoText,parser.parseAIResponse(photoText,[]).parts);
 check('direct reply edit saves text while retaining both photo IDs in order',editPhotos.map(m=>m.mediaType ? m.id : m.content).join('|')===['修改一',generated.id,'修改二',pending.id].join('|'));
 check('published picture retains URL and photo metadata',editPhotos[1].mediaUrl==='asset://generated'&&editPhotos[1].mediaData.imageSource==='generated');
 check('pending image can finish against its original ID after an edit',store.updateChatMessage(pending.id,{mediaUrl:'asset://done'})?.id===pending.id);
 const anotherEdit='又改了一次';
 const editAgain=await store.replaceResponseBatchWithParts('s','photo-test',anotherEdit,parser.parseAIResponse(anotherEdit,[]).parts);
 check('editing again cannot duplicate or discard the photos',editAgain.length===3&&editAgain[1].id===generated.id&&editAgain[2].id===pending.id&&editAgain[2].mediaUrl==='asset://done');
 const groupPhoto={sessionId:'g',role:'assistant',responseRoundId:'photo-round',editableResponseText:'[A]: 看照片 [照片:茶杯]\n[B]: 看到了'};
 store.pushChatMessage({...groupPhoto,content:'看照片',senderCharacterId:'a'});
 const album=store.pushChatMessage({...groupPhoto,content:'cup.png',senderCharacterId:'a',mediaType:'media_file',mediaUrl:'asset://album',mediaData:{fileType:'image',photoLibraryId:'album-row',imageSource:'album',label:'茶杯'}});
 store.pushChatMessage({...groupPhoto,content:'看到了',senderCharacterId:'b'});
 const newGroupRaw='[A]: 新文字\n[B]: 回答';
 const updatedGroup=await store.replaceGroupResponseRound('g','photo-round',newGroupRaw,[{content:'新文字',senderCharacterId:'a'},{content:'回答',senderCharacterId:'b'}]);
 check('group edit keeps picture ID, owner, album linkage and surrounding order',updatedGroup[1].id===album.id&&updatedGroup[1].senderCharacterId==='a'&&updatedGroup[1].mediaData.photoLibraryId==='album-row'&&updatedGroup[2].content==='回答');
 check('kept group photo gets the revised reply editor source',updatedGroup[1].editableResponseText===newGroupRaw);
 const room=fs.readFileSync(path.join(root,'components/chat/chat-room.tsx'),'utf8');
 function extract(start,end,exportName,env){const code=room.slice(room.indexOf(start),room.indexOf(end,room.indexOf(start)))+'\nreturn '+exportName+';';const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;return new Function('require','exports',...Object.keys(env),js)(require,{},...Object.values(env));}
 const sendEnv={session:{id:'s',faceToFaceEnabled:true,faceToFaceActions:false},ensureGroupSpeakPermission:()=>true,isGenerating:false,cancelFollowUp:()=>{},quotingMessage:null,setQuotingMessage:()=>{},parseUserFaceAction:face.parseUserFaceAction,isDiceOnlyMessage:()=>false,pushChatMessage:store.pushChatMessage,noteReverseUserMessage:()=>{},setMessages:()=>{},setPendingGenerate:()=>{},getChatPluginHookBus:()=>({hasHandlers:()=>false})};
 const send=extract('    const handleSendText =','    const handleMeetingInviteAction =','handleSendText',sendEnv);
 send('【走过去坐下】');let last=store.loadChatMessages('s').at(-1);
 check('user action works with AI action output disabled',last.faceToFaceKind==='action'&&last.content==='【现场动作】走过去坐下【/现场动作】');
 send('我来了');last=store.loadChatMessages('s').at(-1);
 check('separate next message is speech',last.faceToFaceKind==='speech'&&last.content==='我来了');
 sendEnv.session.faceToFaceEnabled=false;send('【这是普通消息】');last=store.loadChatMessages('s').at(-1);
 check('mode off does not turn bracket input into action',!last.faceToFaceKind&&last.content==='【这是普通消息】');
 sendEnv.session.id='g';sendEnv.session.isGroup=true;sendEnv.session.faceToFaceEnabled=true;send('【把椅子拉过来】');
 check('group user bracket action is independent of AI switch',store.loadChatMessages('g').at(-1).faceToFaceKind==='action');
 const quotedSend=extract('    const handleSendText =','    const handleMeetingInviteAction =','handleSendText',{...sendEnv,session:{id:'s',faceToFaceEnabled:true,faceToFaceActions:false},quotingMessage:{id:'speech',role:'user',content:'旧台词'},canQuoteChatMessage:face.canQuoteChatMessage,chatQuotePreview:m=>m.content,quoteUserName:'U',quoteCharacterName:'A'});
 quotedSend('【放下杯子】');last=store.loadChatMessages('s').at(-1);
 check('bracket action clears a pending speech quote shell',last.faceToFaceKind==='action'&&!last.mediaType);
 quotedSend('普通引用回复');last=store.loadChatMessages('s').at(-1);
 check('ordinary speech can still quote speech',last.faceToFaceKind==='speech'&&last.mediaType==='quote');
 const sf=ts.createSourceFile('room.tsx',room,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let toggleSource;
 const visit=node=>{if(ts.isJsxAttribute(node)&&node.name.getText(sf)==='onToggleFaceToFace')toggleSource=node.initializer.expression.getText(sf);ts.forEachChild(node,visit)};visit(sf);
 let refreshed=0;const toggleSession=store.loadChatSessions().find(s=>s.id==='s');const toggleEnv={session:toggleSession,isGenerating:false,loadChatSessions:store.loadChatSessions,saveChatSessions:store.saveChatSessions,refreshFaceMode:()=>refreshed++,setShowPlusMenu:()=>{throw Error('toggle must keep menu open')}};
 const toggleCode=ts.transpileModule('const toggle='+toggleSource+';\nreturn toggle;',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const toggle=new Function(...Object.keys(toggleEnv),toggleCode)(...Object.values(toggleEnv));
 toggle();check('toggle off persists and rerenders without closing',!toggleSession.faceToFaceEnabled&&refreshed===1&&!store.loadChatSessions().find(s=>s.id==='s').faceToFaceEnabled);
 toggle();check('toggle on persists and rerenders in the same menu',toggleSession.faceToFaceEnabled&&refreshed===2&&store.loadChatSessions().find(s=>s.id==='s').faceToFaceEnabled);
 const React=require('react'),render=require('react-dom/server').renderToStaticMarkup;
 const menu=extract('    const renderBubbleContextMenu =','    const renderDeleteOnlyContextMenu =','renderBubbleContextMenu',{isChatReplyPhoto:photo.isChatReplyPhoto,isForeignOriginal:()=>false,splitBilingualText:()=>null,getStoredActionMessageId:m=>m.id,ChatContextMenuSurface:props=>React.createElement('div',null,props.children),positionFloatingContextMenu:()=>{},getContextMenuInitialStyle:()=>({}),canQuoteChatMessage:face.canQuoteChatMessage,getChatPluginRuntime:()=>({getMessageActions:()=>[]}),wrapperRef:{current:null}});
 check('action context menu hides quote',!render(menu({...actionMessage,role:'assistant'})).includes('引用'));
 check('speech context menu keeps quote',render(menu({id:'speech',role:'assistant',content:'你好',faceToFaceKind:'speech'})).includes('引用'));
 const photoMenu=render(menu(generated));
 check('photo context menu exposes a separate description editor',photoMenu.includes('编辑照片描述')&&!photoMenu.includes('编辑回复'));
 const drafts=[]; const photoRoutes=[];
 const openEdit=extract('    const handleEditResponseStart =','    const handleEditResponseSave =','handleEditResponseStart',{
  isChatReplyPhoto:photo.isChatReplyPhoto,replyTextWithoutPhotoDirectives:photo.replyTextWithoutPhotoDirectives,
  restoreMissingReplyStickerDirectives:sticker.restoreMissingReplyStickerDirectives,restoreMissingReplyQuoteDirectives:quotes.restoreMissingReplyQuoteDirectives,loadChatMessages:store.loadChatMessages,session:{id:'s'},handleEditMessageStart:m=>photoRoutes.push(m.id),setEditingMessageId:()=>{},setEditingContent:()=>{},
  setEditingResponseBatchId:()=>{},setEditingResponseRoundId:()=>{},setEditingResponseContent:t=>drafts.push(t),setActiveMessageId:()=>{}
 });
 openEdit({...photoBase,content:'原文一'});openEdit(generated);
 check('actual reply editor filters directives and routes photo separately',drafts.length===1&&!drafts[0].includes('[照片')&&photoRoutes[0]===generated.id);
 const editPhoto=extract('    const handleEditMessageSave =','    const normalizeEditedAssistantParts =','handleEditMessageSave',{
  isChatReplyPhoto:photo.isChatReplyPhoto,editingMessageId:generated.id,editingContent:'新照片描述',messages:[generated],
  loadChatMessages:store.loadChatMessages,session:{id:'s'},updateChatMessage:store.updateChatMessage,findTextImage:()=>null,
  setMessages:()=>{},setEditingMessageId:()=>{},setEditingContent:()=>{},retryChatGeneratedImage:()=>{throw Error('no paid call on save');},
 });
 editPhoto();const editedPhoto=store.loadChatMessages('s').find(m=>m.id===generated.id);
 check('saving only a photo description never demotes an existing image',editedPhoto.mediaUrl==='asset://generated'&&editedPhoto.mediaType==='media_file'&&editedPhoto.mediaData.label==='新照片描述');
 const stickerSource='[状态栏]好感度=98[/状态栏]\n\n先删这句\n\n[表情包:抱]\n\n接着聊';
 const stickerBase={sessionId:'s',role:'assistant',responseBatchId:'sticker-test',rawResponseText:stickerSource};
 const removed=store.pushChatMessage({...stickerBase,content:'先删这句',statusPanel:'好感度=98'});
 const savedSticker=store.pushChatMessage({...stickerBase,content:'',mediaType:'sticker',mediaData:{label:'抱',stickerUrl:'asset://sticker'}});
 const succeeding=store.pushChatMessage({...stickerBase,content:'接着聊'});
 store.deleteChatMessage(removed.id);
 let stickerBatch=store.loadChatMessages('s').filter(m=>m.responseBatchId==='sticker-test');
 check('deleting a neighboring bubble rebuilds raw draft with saved sticker marker',stickerBatch.every(m=>m.rawResponseText.includes('[表情包:抱]')&&!m.rawResponseText.includes('先删这句')));
 const incomplete='[好感度:85]\n\n[状态栏]好感度=98[/状态栏]\n\n接着聊';
 openEdit({...succeeding,rawResponseText:incomplete});
 const restoredDraft=drafts.at(-1);
 check('opening an old incomplete reply restores sticker before following bubble',restoredDraft.indexOf('[表情包:抱]')>=0&&restoredDraft.indexOf('[表情包:抱]')<restoredDraft.indexOf('接着聊'));
 check('normal draft with marker is not duplicated',sticker.restoreMissingReplyStickerDirectives('[表情包：抱]\n\n接着聊',stickerBatch).match(/表情包/g).length===1);
 check('same-label sticker occurrences are counted independently',sticker.restoreMissingReplyStickerDirectives('[表情包:抱]',[savedSticker,savedSticker]).match(/表情包/g).length===2);
 const groupRestored=sticker.restoreMissingReplyStickerDirectives('[A]: [表情包:抱]\n[B]: 你好',[
  {...savedSticker,senderCharacterId:'a'},{...savedSticker,senderCharacterId:'b'},
 ],{names:new Map([['a','A'],['b','B']]),segments:[{characterId:'a',responseText:'[表情包:抱]'},{characterId:'b',responseText:'你好'}]});
 check('group draft restores missing same-name sticker to the right sender',groupRestored.endsWith('[B]: [表情包:抱]')&&groupRestored.match(/表情包/g).length===2);
 const fixed=await store.replaceResponseBatchWithParts('s','sticker-test',restoredDraft,parser.parseAIResponse(restoredDraft,[]).parts);
 const visibleSticker=fixed.find(m=>m.mediaType==='sticker');
 check('saving repaired old reply retains its sticker ID and custom asset',visibleSticker.id===savedSticker.id&&visibleSticker.mediaData.stickerUrl==='asset://sticker');
 const editedWithoutSticker='只留下正文';
 check('deliberately removing the marker can still remove the sticker',(await store.replaceResponseBatchWithParts('s','sticker-test',editedWithoutSticker,parser.parseAIResponse(editedWithoutSticker,[]).parts)).every(m=>m.mediaType!=='sticker'));
 const quoteRaw='[状态栏]好感度=98[/状态栏]\n\n[引用:第一条]答一\n\n删这句\n\n[表情包:好]\n\n[引用:第二条]答二\n\n[引用:第三条]删这条引用';
 const quoteBase={sessionId:'s',role:'assistant',responseBatchId:'quote-test',rawResponseText:quoteRaw};
 const quoteSaved=parser.parseAIResponse(quoteRaw,[]).parts.map(part=>store.pushChatMessage({
  ...quoteBase,...part,statusPanel:part.content==='答一'?'好感度=98':undefined,
  mediaData:part.mediaType==='quote'?{...part.mediaData,quoteMessageId:'target-'+part.mediaData.quotePreview,quoteRole:'user',quoteSenderName:'U'}:part.mediaData,
 }));
 store.deleteChatMessage(quoteSaved.find(row=>row.content==='删这句').id);
 store.deleteChatMessage(quoteSaved.find(row=>row.content==='删这条引用').id);
 const quoteBatch=store.loadChatMessages('s').filter(row=>row.responseBatchId==='quote-test');
 const quoteRebuilt=quoteBatch[0].rawResponseText;
 check('delete then rebuild keeps quote and sticker markers in place, not the deleted quote',quoteRebuilt.includes('[引用:第一条]答一')&&quoteRebuilt.includes('[引用:第二条]答二')&&quoteRebuilt.includes('[表情包:好]')&&!quoteRebuilt.includes('第三条'));
 const damaged=quoteRebuilt.replace('[引用:第一条]','').replace('[引用:第二条]','');
 openEdit({...quoteBatch[0],rawResponseText:damaged});
 const recoveredQuoteDraft=drafts.at(-1);
 check('opening a previously stripped draft recovers surviving quotes in their own bubbles', recoveredQuoteDraft===quoteRebuilt);
 check('already intact quotes are not duplicated',quotes.restoreMissingReplyQuoteDirectives(quoteRebuilt,quoteBatch)===quoteRebuilt);
 const revisedQuoteDraft=recoveredQuoteDraft.replace('答一','答一（修改）');
 const revisedQuoteParts=parser.parseAIResponse(revisedQuoteDraft,[]).parts;
 const quoteResult=await store.replaceResponseBatchWithParts('s','quote-test',revisedQuoteDraft,revisedQuoteParts);
 check('saving edited quote text keeps original target, role, and label',quoteResult.find(row=>row.content==='答一（修改）')?.mediaData?.quoteMessageId==='target-第一条'&&quoteResult.find(row=>row.content==='答二')?.mediaData?.quoteSenderName==='U');
 const noQuote=await store.replaceResponseBatchWithParts('s','quote-test','答一',parser.parseAIResponse('答一',[]).parts);
 check('explicit removal of a quote marker in the editor stays removed',noQuote[0].content==='答一'&&!noQuote[0].mediaType);
 check('same text in multiple private bubbles is not guessed',quotes.restoreMissingReplyQuoteDirectives('答一\n\n答一',quoteBatch)==='答一\n\n答一');
 const groupNames=new Map([['a','A'],['b','B']]);
 const groupQuote={role:'assistant',mediaType:'quote',content:'相同正文',mediaData:{quotePreview:'仅 A 的引用'},senderCharacterId:'a',senderName:'A'};
 const groupDraft='[A]: 相同正文\n[B]: 相同正文';
 check('group recovery never moves a marker to another sender',quotes.restoreMissingReplyQuoteDirectives(groupDraft,[groupQuote,{role:'assistant',content:'相同正文',senderCharacterId:'b'}],groupNames)==='[A]: [引用:仅 A 的引用]相同正文\n[B]: 相同正文');
 const removedGroup=quotes.removeDeletedGroupQuote('[A]: [引用:仅 A 的引用]相同正文\n后续\n[B]: 相同正文',groupQuote,groupNames);
 check('deleting a group quote cannot attach its marker to the next bubble',!removedGroup.includes('[引用:')&&removedGroup.includes('[A]:\n后续')&&removedGroup.includes('[B]: 相同正文'));
 const groupQuoteText='[A]: [引用:保留引用]答复\n\n[引用:移除引用]移除这条\n\n后续\n[B]: 听到了';
 const groupQuoteBase={sessionId:'g',role:'assistant',responseRoundId:'quote-round',editableResponseText:groupQuoteText};
 const removedGroupRow=store.pushChatMessage({...groupQuoteBase,senderCharacterId:'a',senderName:'A',content:'移除这条',mediaType:'quote',mediaData:{quotePreview:'移除引用'}});
 store.pushChatMessage({...groupQuoteBase,senderCharacterId:'a',senderName:'A',content:'答复',mediaType:'quote',mediaData:{quotePreview:'保留引用',quoteMessageId:'group-original',quoteSenderCharacterId:'b'}});
 store.pushChatMessage({...groupQuoteBase,senderCharacterId:'a',senderName:'A',content:'后续'});
 store.pushChatMessage({...groupQuoteBase,senderCharacterId:'b',senderName:'B',content:'听到了'});
 store.deleteChatMessage(removedGroupRow.id);
 const liveGroupDraft=store.loadChatMessages('g').find(row=>row.responseRoundId==='quote-round').editableResponseText;
 check('actual group round deletion removes only the targeted quote marker',liveGroupDraft.includes('[引用:保留引用]答复')&&!liveGroupDraft.includes('移除引用')&&liveGroupDraft.includes('后续')&&liveGroupDraft.includes('[B]: 听到了'));
 const changedGroupDraft=liveGroupDraft.replace('答复','改后答复');
 const newGroupParts=group.parseGroupChatResponse(changedGroupDraft,new Map([['A','a'],['B','b']])).flatMap(g=>
  parser.parseAIResponse(g.responseText,[]).parts.map(part=>({...part,senderCharacterId:g.characterId,senderName:g.characterName})));
 const savedGroupQuote=await store.replaceGroupResponseRound('g','quote-round',changedGroupDraft,newGroupParts);
 check('group save keeps the original quote target and sender',savedGroupQuote.filter(row=>row.mediaType==='quote').length===1
  &&savedGroupQuote.find(row=>row.content==='改后答复')?.mediaData?.quoteMessageId==='group-original'
  &&savedGroupQuote.find(row=>row.content==='改后答复')?.mediaData?.quoteSenderCharacterId==='b');
 for (const marker of ['[语音] 内容','[图片]']) {
  const part={mediaType:'quote',content:'媒体引用的答复',mediaData:{quotePreview:marker}};
  const parsed=parser.parseAIResponse(quotes.replyQuoteDirective(part),[]).parts[0];
  check('media quote round trip '+marker,parsed?.mediaType==='quote'&&parsed.mediaData.quotePreview===marker);
 }
 const userAction=store.pushChatMessage({sessionId:'s',role:'user',content:action,faceToFaceMode:true,faceToFaceKind:'action'});
 const edit=extract('    const handleEditMessageSave =','    const normalizeEditedAssistantParts =','handleEditMessageSave',{isChatReplyPhoto:photo.isChatReplyPhoto,editingMessageId:userAction.id,editingContent:'新的动作正文',messages:[userAction],loadChatMessages:store.loadChatMessages,session:{id:'s'},isSystemInstructionMessage:()=>false,applyEditTextRegex:x=>x,parseUserFaceAction:face.parseUserFaceAction,faceActionText:face.faceActionText,editChatMessage:store.editChatMessage,setMessages:()=>{},setEditingMessageId:()=>{},setEditingContent:()=>{},document:{querySelector:()=>null}});
 edit();check('editing action body keeps protocol',store.loadChatMessages('s').find(m=>m.id===userAction.id).content==='【现场动作】新的动作正文【/现场动作】');
 // Exercise the actual background saver, with only side effects isolated.
 const saved=[];let captured;
 const follow=load('lib/follow-up-service.ts',{'./chat-storage':{...store,pushChatMessage:x=>{const m={...x,id:'bg'+saved.length};saved.push(m);return m}},'./rich-message-parser':parser,'./character-storage':{loadCharacters:()=>characters},'./chat-status-region':{getStatusRegionConfig:()=>({}),isCustomStatusRegionActive:()=>false},'./chat-engine':{generateChatCompletion:async(_s,_h,_o,cb)=>{await cb.onTextPart(raw);return raw},flattenCompletionResult:x=>x},'./bg-timer':{bgSetTimeout:fn=>fn()},'./generated-image-retry':{isPendingChatGeneratedImageMessage:()=>false},},'\nexports.auditRounds=generateBackgroundCompletionRounds;exports.auditSave=saveBackgroundCompletionRounds;');
 const session=store.loadChatSessions().find(x=>x.id==='s');
 const rounds=await follow.auditRounds(session,[],{appTags:['chat','text']});
 check('background captures generation scene',rounds[0].faceToFace.actions===true);
 for(const options of [{appTags:['offline']},{appTags:['voice']},{appTags:['video']},{appId:'sms'},{callFormatInstruction:'call'}])check('background excludes '+JSON.stringify(options),!(await follow.auditRounds(session,[],options))[0].faceToFace);
 await follow.auditSave(rounds,'s',0,undefined,[],{silent:true});
 check('background persists ordered action',saved.length===3&&saved[1].faceToFaceKind==='action'&&saved.every(x=>x.faceToFaceMode));
 saved.length=0;await follow.parseAndSaveResponse(raw,'s',0,undefined,[],{silent:true});
 check('external action saver does not inherit mode',saved.every(x=>!x.faceToFaceMode));
 console.log(`Face-to-face audit: ${checks} checks passed.`);
})().catch(e=>{console.error(e);process.exitCode=1});
// New format is scoped to action-enabled face mode; exercise both parsers, not a copied regex.
const newScene='【他放下杯子，窗外的雨声渐渐变大。】';
const nestedScene='【门外传来声音。\n\n他看了一眼写着【请勿打扰】的牌子。】';
const modern=parser.parseAIResponse(`${newScene}\n\n你冷不冷？\n\n${nestedScene}\n\n我去关窗。`,[],{actions:true});
check('new action/environment and speech retain sequence',modern.parts.map(p=>p.faceToFaceAction?'action':'speech').join()==='action,speech,action,speech');
check('new actions normalize into canonical stored form',modern.parts[0].content==='【现场动作】他放下杯子，窗外的雨声渐渐变大。【/现场动作】');
check('multiline/nested action is one complete scene',modern.parts[2].content.includes('【请勿打扰】')&&modern.parts[2].content.includes('\n\n'));
check('consecutive new actions remain separate',parser.parseAIResponse('【A坐下。】【B关窗。】',[],{actions:true}).parts.filter(p=>p.faceToFaceAction).length===2);
check('action format not enabled in ordinary chat',parser.parseAIResponse(newScene,[]).parts.every(p=>!p.faceToFaceAction));
check('new format not enabled with action switch off',parser.parseAIResponse(newScene,[],{actions:false}).parts.every(p=>!p.faceToFaceAction));
const withPanels=parser.parseAIResponse(`${newScene}\n\n你好\n\n[状态栏]晴天【仅展示】[/状态栏]\n[内心]今天很好[/内心]`,[],{actions:true});
check('state and inner panels remain owned by original parser',withPanels.statusPanel.includes('【仅展示】')&&withPanels.innerMonologue.includes('今天很好')&&withPanels.parts.filter(p=>p.faceToFaceAction).length===1);
for(const raw of ['【他正在','【他看见【门牌】','【现场动作】他正在']){
 const partial=face.splitFaceToFaceText('台词\n'+raw,{newFormat:true,streaming:true});
 check('partial action never leaks into streaming speech: '+raw,partial.length===1&&partial[0].kind==='speech'&&!partial[0].text.includes('【'));
}
check('unfinished final action remains action rather than speech',face.splitFaceToFaceText('【没闭合的动作',{newFormat:true})[0].kind==='action');
const modernGroup=group.parseGroupChatResponse(`【窗外下雨。】\n[A]: 外面下雨了。\n[B]: 晚点出去吧。\n【B坐回沙发。】`,new Map([['A','a'],['B','b']]),{actions:true});
check('new group scenes use shared identity in chronological order',modernGroup.map(p=>p.characterId).join()===[face.FACE_SCENE_ID,'a','b',face.FACE_SCENE_ID].join());
const continued=group.parseGroupChatResponse('[B]: 好的。\n【B坐下。】\n继续说。',new Map([['A','a'],['B','b']]),{actions:true});
check('group speech after shared action retains last speaker',continued.at(-1).characterId==='b');
const protocolGroup=group.parseGroupChatResponse('[A]: 你好\n[状态栏]晴天【卡片文字】[/状态栏]',new Map([['A','a']]),{actions:true});
check('group splitter does not reinterpret status panel payload as action',protocolGroup.length===1&&protocolGroup[0].responseText.includes('【卡片文字】'));
const fixed=face.faceToFaceInstruction({faceToFaceEnabled:true,faceToFaceActions:true,faceToFaceActionPrompt:'用户自定义风格'});
check('custom style cannot remove fixed output rule',fixed.includes(face.FACE_TO_FACE_FORMAT_RULE)&&fixed.indexOf(face.FACE_TO_FACE_FORMAT_RULE)>fixed.indexOf('用户自定义风格'));
check('action switch off does not inject new formatting rule',!face.faceToFaceInstruction({faceToFaceEnabled:true,faceToFaceActions:false}).includes(face.FACE_TO_FACE_FORMAT_RULE));
check('spectator never inherits fixed formatting rule',!face.faceToFaceInstruction({faceToFaceEnabled:true,faceToFaceActions:true,isSpectator:true}));
const withVoice=parser.parseAIResponse('【他抬起头。】\n\n[语音条:안녕|你好]',[],{actions:true});
check('new action does not break voice protocol',withVoice.parts.some(p=>p.mediaType==='audio'&&p.mediaData.label==='안녕|你好'));
const withQuote=parser.parseAIResponse('【他坐下。】\n\n[引用:之前说的话]现在回答',[],{actions:true});
check('speech quote protocol remains intact alongside action',withQuote.parts.some(p=>p.mediaType==='quote'&&p.content.includes('现在回答')));
check('bilingual speech remains ordinary speech',parser.parseAIResponse('【他点头。】\n\n안녕 | 你好',[],{actions:true}).parts.at(-1).content==='안녕 | 你好');
check('unbracketed third-person text is not guessed into an action',parser.parseAIResponse('他向窗外看了一眼。',[],{actions:true}).parts.every(p=>!p.faceToFaceAction));
const groupSource=fs.readFileSync(path.join(root,'lib/group-chat-engine.ts'),'utf8');
const sceneConfig=groupSource.match(/    const faceForParse = ([^\n]+);/)[1];
const actualConfig=new Function('session','options','appTags',`return (${sceneConfig});`);
for(const tags of [['group_chat','offline'],['group_chat','voice'],['group_chat','video'],['weverse'],['custom_app']])check('actual group parse scope excludes '+tags.join('/'),!actualConfig({faceToFaceEnabled:true,faceToFaceActions:true},{},tags));
for(const options of [{promptProfile:{}},{callFormatInstruction:'call'}])check('actual group parse scope excludes '+JSON.stringify(options),!actualConfig({faceToFaceEnabled:true,faceToFaceActions:true},options,['group_chat']));
check('actual group parse scope excludes spectator',!actualConfig({faceToFaceEnabled:true,faceToFaceActions:true,isSpectator:true},{},['group_chat']));
check('actual group parse scope enables online action scene',actualConfig({faceToFaceEnabled:true,faceToFaceActions:true},{},['group_chat']).actions===true);
check('actual group parse scope leaves new format off with action switch off',actualConfig({faceToFaceEnabled:true,faceToFaceActions:false},{},['group_chat']).actions===false);
const protocolVoice=parser.parseAIResponse('[语音条:【这是说出口的引用】]',[],{actions:true});
check('brackets inside voice payload remain voice rather than scene',protocolVoice.parts.length===1&&protocolVoice.parts[0].mediaType==='audio');
const toolPayload='[执行动作:搜索({"query":"【主题】","list":["a]b"]})]';
const groupWithTool=group.parseGroupChatResponse('[A]: 我查一下。\n'+toolPayload+'\n【他等着结果。】',new Map([['A','a']]),{actions:true});
check('tool JSON with Chinese brackets is preserved for the tool parser',groupWithTool.length===2&&groupWithTool[0].responseText.includes(toolPayload)&&groupWithTool[1].characterId===face.FACE_SCENE_ID);
check('short modern action quote is still prohibited',!face.withoutFaceActionQuote({content:'回应',mediaType:'quote',mediaData:{quotePreview:'【点头】'}},[{id:'short-action',content:'【现场动作】点头【/现场动作】',faceToFaceKind:'action'}]).mediaType);
