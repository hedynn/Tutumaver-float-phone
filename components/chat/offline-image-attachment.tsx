'use client';
import {ImageSubjectControls} from '@/components/media/image-subject-controls';
import {appendUserGeneratedPhoto,appendPhotoRecords,createPhotoId} from '@/lib/photo-library-storage';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Plus,X} from 'lucide-react';
import type {ChatOfflineImage} from '@/lib/chat-offline-storage';
import {saveChatImageToIndexedDB,getChatImageFromIndexedDB} from '@/lib/chat-asset-storage';
import {TextImage} from '@/components/media/text-image';
import {prepareEnglishPrompt,suggestOfflineImagePrompt,suggestScenePrompt,type SceneLanguage,type SceneOptions} from '@/lib/offline-image-rules';
import {loadChatOfflineTurns} from '@/lib/chat-offline-storage';
import type {ChatSession} from '@/lib/chat-storage';
import {loadApiConfigs,loadBindingConfig,resolveBinding,resolveUserIdentity} from '@/lib/settings-storage';
import {appearanceText,resolveImageSubjects} from '@/lib/image-subjects';
import {boundImageSettings,isNaiImageModel,generateImageFromConfiguredApi} from '@/lib/image-generation-service';
import {describeOfflinePhoto} from '@/lib/photo-library-vision';
import {useOfflineImageUrl} from './offline-image-url';
type Target={turnId:string;role:'user'|'assistant'};
export function OfflineImageAttachment({image,turnId,role,characterId,onChange}:{image:ChatOfflineImage;turnId:string;role:'user'|'assistant';characterId:string;onChange:(image:ChatOfflineImage)=>void}){
 return <div className="offline-inline-image" onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>e.stopPropagation()}><TextImage userOwned={role==='user'} appId="offline-chat" contentId={`${turnId}:${role}:${image.id||'legacy'}`} prompt={image.prompt} initialRef={image.ref} characterId={characterId} className="offline-inline-image-preview" offlineActions onApply={(ref,prompt)=>onChange({...image,ref,prompt,description:undefined,recognition:'direct'})}/></div>;
}
export function OfflinePendingImage({image,onRemove,onTargetChange,disabled=false}:{image:ChatOfflineImage;disabled?:boolean;onRemove:()=>void;onTargetChange:(role:'user'|'assistant')=>void}){const url=useOfflineImageUrl(image.ref);return <div className="offline-image-draft"><div className="offline-image-draft-thumb">{url?<img src={url} alt="待发送图片"/>:<span>文字图</span>}</div><div><strong>{image.usage==='decoration'?'氛围配图':image.usage==='scene'?'剧情参考':'角色互动'} · 待发送</strong><select disabled={disabled} aria-label="待发送图片附加目标" value={image.targetRole||'user'} onChange={e=>onTargetChange(e.target.value as 'user'|'assistant')}><option value="user">下一条我方内容</option><option value="assistant">下一轮对方内容</option></select></div><button type="button" disabled={disabled} aria-label="移除待发送图片" onClick={onRemove}><X size={16}/></button></div>;}
type StoryTarget = {
 sessionId:string; text:string; host:HTMLElement; image?:{ref?:string;prompt:string}; onRemove:()=>void;
};
type ComposeProps = {
 characterId:string; onClose:()=>void; onCreate:(target:Target,image:ChatOfflineImage)=>void;
} & ({session:ChatSession;target:Target|null;story?:never;recent:Array<Target & {label:string}>;allowNext?:boolean}
 | {story:StoryTarget;target:Target;session?:never});
export function OfflineImageComposeDialog({target,session,story,characterId,onClose,onCreate}:ComposeProps){
 const appId=story?'story':'offline-chat';
 const soloStory=!!story&&!characterId;
 const [focus,setFocus]=useState('');
 const [imageSettings]=useState(()=>boundImageSettings(characterId,appId));
 const nai=isNaiImageModel(imageSettings);
 const [language,setLanguage]=useState<SceneLanguage>(nai?'nai':'zh');
 const translations=useRef(new Map<string,string>());
 const [mode,setMode]=useState<'choose'|'decoration'|'ai'>(target?'decoration':'choose');
 const [targetRole,setTargetRole]=useState<'user'|'assistant'>(target?.role||'user');
 const [source,setSource]=useState<'album'|'generate'>(story?'generate':'album'),[ref,setRef]=useState<string | undefined>(story?.image?.ref),[preview,setPreview]=useState<string>();
 const [prompt,setPrompt]=useState(story?.image?.prompt||''),[description,setDescription]=useState(''),[recognition,setRecognition]=useState<'direct'|'manual'>('direct');
 const [userReferenceMode,setUserReferenceMode]=useState<'solo'|'duo'>('solo');
 const [includeUserReference,setIncludeUserReference]=useState(soloStory),[omitCharacterReference,setOmitCharacterReference]=useState(false);
 const [usage,setUsage]=useState<'scene'|'interactive'>('scene'),[future,setFuture]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[floorsOpen,setFloorsOpen]=useState(false);
 const turns=session?loadChatOfflineTurns(session.id):[],floors=turns.length*2;
 const [from,setFrom]=useState(Math.max(1,floors-1)),[to,setTo]=useState(Math.max(1,floors));
 const backdropPress=useRef(false);
 const [host,setHost]=useState<HTMLElement|null>(null),[dark,setDark]=useState(false);const input=useRef<HTMLInputElement>(null),dialog=useRef<HTMLElement>(null);const mounted=useRef(true);const url=useOfflineImageUrl(preview||ref);
 useEffect(()=>{mounted.current=true;const h=story?.host??document.querySelector<HTMLElement>('.chat-room-wrapper[data-offline-notes="true"]');setHost(h);const root=story?h?.closest('.story-app-shell'):h?.closest('.chat-app');const sync=()=>setDark(story?root?.getAttribute('data-story-theme')==='night':root?.getAttribute('data-chat-theme')==='dark');sync();const observer=new MutationObserver(sync);if(root)observer.observe(root,{attributes:true,attributeFilter:[story?'data-story-theme':'data-chat-theme']});dialog.current?.focus();return()=>{mounted.current=false;observer.disconnect();};},[]);
 useEffect(()=>{dialog.current?.focus();},[host]);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');try{await fn();}catch(e){if(mounted.current)setError(e instanceof Error?e.message:'操作失败');}finally{if(mounted.current)setBusy(false);}};
 const add=(imageRef=ref)=>{if(!imageRef&&!prompt.trim())return;const ai=mode==='ai'||future;if(ai&&session){const binding=resolveBinding(loadBindingConfig(),session.isGroup?undefined:session.contactId,session.isGroup?'group_chat':'chat');const config=loadApiConfigs().find(c=>c.id===binding.apiConfigId);
  if(ai&&recognition==='direct'&&imageRef&&!config?.enableImageRecognition){setError('当前文字 API 未开启图像识别，请点击手动识图，或在 API 设置中启用识图');return;}
  if(ai&&recognition==='manual'&&!description.trim()){setError('请先完成手动识图并确认描述');return;}}
  onCreate(target||{turnId:'__next__',role:targetRole},{prompt:prompt.trim()||'相册图片',ref:imageRef,usage:ai?usage:'decoration',recognition,description:description.trim()||undefined,futureOnly:!!target&&future,targetRole:target?.role||targetRole});onClose();};
 const chooseFile=(file:File)=>void run(async()=>{if(file.size>20*1024*1024)throw Error('请选择 20MB 内的图片');const next='asset://'+await saveChatImageToIndexedDB(file);if(!mounted.current)return;setRef(next);setPreview(undefined);setDescription('');setRecognition('direct');if(mode==='decoration'&&!target)add(next);});
 const manual=()=>void run(async()=>{if(!ref)throw Error('请先选择图片或确认生成预览');const data=await getChatImageFromIndexedDB(ref.slice(8));if(!data)throw Error('无法读取图片');const text=await describeOfflinePhoto(data);if(mounted.current){setDescription(text);setRecognition('manual');}});
 const sceneOptions=():SceneOptions=>{
   const {character,user,duo}=resolveImageSubjects({characterId,includeUserReference,omitCharacterReference,userReferenceMode});
   const identity=user?resolveUserIdentity(characterId,appId):null;
   const cached=(value='')=>translations.current.get(value.trim())??value.trim();
   return {
     focus:focus.trim(),language,
     subject:duo?'仅角色和用户两人':character?'仅角色':user?'仅用户':'路人或场景，不加入角色与用户',
     appearance:{
       character:character?cached(appearanceText(imageSettings.characterReferences?.[characterId],nai)):'',
       user:identity?cached(appearanceText(imageSettings.userReferences?.[identity.id],nai)):'',
     },
   };
 };
 const remember=(options:SceneOptions,appearance:SceneOptions['appearance'])=>{
   for(const key of ['character','user'] as const){
     if(options.appearance[key]!==appearance[key])translations.current.set(options.appearance[key],appearance[key]);
   }
 };
 const suggest=()=>void run(async()=>{
   const options=sceneOptions();
   const suggestion=story?await suggestScenePrompt(characterId,story.sessionId,"story",story.text,options)
     :await suggestOfflineImagePrompt(session,turns,from,to,options);
   remember(options,suggestion.appearance);
   if(mounted.current)setPrompt(suggestion.prompt);
 });
 const generate=()=>void run(async()=>{
   if(!imageSettings.enabled)throw Error('请先配置并启用生图 API');
   const options=sceneOptions();
   const english=language==='zh'?undefined:await prepareEnglishPrompt(characterId,story?story.sessionId:session.id,story?'story':'chat',prompt.trim(),options);
   if(english){
     remember(options,english.appearance);
     if(!mounted.current)return;
     setPrompt(english.prompt);
   }
   const result=await generateImageFromConfiguredApi({
     userInitiated:true,description:english?.prompt??prompt,englishAppearance:english?.appearance,settings:imageSettings,
     appId,characterId,useReferenceImage:!omitCharacterReference,omitCharacterReference,includeUserReference,userReferenceMode,
   });
   if(!result)throw Error('请先配置并启用生图 API');const assetId=await saveChatImageToIndexedDB(result.blob);const next='asset://'+assetId;if(soloStory||(target?.role||targetRole)==='user')appendUserGeneratedPhoto({assetId,prompt:result.prompt,appId});else{const now=Date.now();appendPhotoRecords([{id:createPhotoId(),assetId,linkedCharacterIds:[characterId],sharedPairIds:[],usageHistory:[],aiUsable:true,visionStatus:'unprocessed',origin:'generated',generatedByCharacterId:characterId,generationPrompt:result.prompt,sourceAppId:appId,createdAt:now,updatedAt:now}]);}if(mounted.current)setPreview(next);});
 if(!host)return null;
 return createPortal(<div className="offline-image-sheet-overlay" data-theme={dark?'dark':'light'}
   onPointerDown={event=>{
     event.stopPropagation();
     backdropPress.current=event.target===event.currentTarget;
   }}
   onPointerCancel={()=>{backdropPress.current=false;}}
   onPointerUp={event=>event.stopPropagation()}
   onClick={event=>{
     event.stopPropagation();
     // A drag starting inside the sheet can also produce a click on the backdrop.
     if(event.target===event.currentTarget&&(backdropPress.current||event.detail===0))onClose();
     backdropPress.current=false;
   }}>
 <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={story?"剧情配图":"添加线下图片"} className="offline-image-sheet" onKeyDown={e=>{if(e.key==='Escape'&&!busy)onClose();if(e.key==='Tab'){const items=e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([hidden]),textarea,select');const first=items[0],last=items[items.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===e.currentTarget)){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}}>
 <header><h3>{mode==='choose'?'添加图片':mode==='ai'?'传递给 AI':target?'为此条内容配图':'氛围配图'}</h3></header>
 {mode==='choose'?<><div className="offline-image-purpose"><button type="button" onClick={()=>setMode('decoration')}><strong>氛围配图</strong><small>仅自己看，不传递给 AI</small></button><button type="button" onClick={()=>setMode('ai')}><strong>传递给 AI</strong><small>作为剧情参考或角色互动</small></button></div><button className="offline-image-cancel" type="button" onClick={onClose}>取消</button></>:<>
 <button className="offline-image-pick" type="button" disabled={busy} onClick={()=>input.current?.click()}>{url?<img src={url} alt={preview?'生成预览，尚未使用':'已选择图片'}/>:<><Plus size={24}/><small>点击选择相册图片</small></>}</button><input ref={input} type="file" accept="image/*" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)chooseFile(file);}}/>
 <button type="button" className="offline-image-source-action" onClick={()=>setSource(s=>s==='album'?'generate':'album')}>{source==='album'?'使用提示词生图':'收起生图编辑'}</button>
 {target&&!story&&<label className="offline-image-future"><input type="checkbox" checked={future} onChange={e=>setFuture(e.target.checked)}/>从下一次回复起参考此图</label>}
 {(mode==='ai'||future)&&<div className="offline-image-form"><div className="offline-image-row"><span>识图方式</span><span>{recognition==='manual'?'描述转交':'随对话识图'}</span><button type="button" disabled={busy||!ref} onClick={manual}>手动识图</button></div><label className="offline-image-row"><span>图片用途</span><select value={usage} onChange={e=>setUsage(e.target.value as typeof usage)}><option value="scene">剧情参考</option><option value="interactive">角色互动</option></select></label></div>}
 {!target&&<label className="offline-image-row"><span>附加到</span><select value={targetRole} onChange={e=>setTargetRole(e.target.value as typeof targetRole)}><option value="user">下一条我方内容</option><option value="assistant">下一轮对方内容</option></select></label>}
 {recognition==='manual'&&(mode==='ai'||future)&&<label className="offline-image-description">识图描述<textarea aria-label="可编辑识图描述" value={description} maxLength={16000} onChange={e=>setDescription(e.target.value)}/></label>}
 {source==='generate'&&<div className="offline-image-generation"><ImageSubjectControls nai={nai} characterId={characterId} busy={busy} includeUser={includeUserReference} omitCharacter={omitCharacterReference} mode={userReferenceMode} onUser={setIncludeUserReference} onOmit={setOmitCharacterReference} onMode={setUserReferenceMode}/>
   <label>剧情焦点（选填）
     <textarea className="offline-image-focus" aria-label="剧情焦点" rows={2} disabled={busy}
       placeholder="例如：吃饭的时候" value={focus} onChange={e=>setFocus(e.target.value)}/>
   </label>
   <small className="offline-image-language-hint">用一句话描述场景，AI 会从{story?'本条剧情':'所选楼层'}中找出对应片段，提炼画面重点。</small>
   <div className="offline-image-row offline-image-language">
     <span>提示词语言</span>
     {nai?<span>英文标签（NAI）</span>:<select aria-label="提示词语言" disabled={busy} value={language}
       onChange={e=>setLanguage(e.target.value as SceneLanguage)}>
       <option value="zh">中文</option>
       <option value="en">英文</option>
       <option value="nai">英文标签（NAI）</option>
     </select>}
   </div>
   {language!=='zh'&&<small className="offline-image-language-hint">{nai?'优先使用每个人的 NAI 英文标签，留空时沿用原外貌描述。':'生成建议时一并翻译所选人物外貌。'}直接生图时，如需翻译会调用一次文字 API。</small>}
   {story&&<button type="button" className="offline-image-floor-toggle" disabled={busy||!story.text} onClick={suggest}>根据本条剧情生成建议</button>}{floors>0&&<><button type="button" className="offline-image-floor-toggle" aria-expanded={floorsOpen} onClick={()=>setFloorsOpen(v=>!v)}>根据楼层生成建议 {floorsOpen?'−':'+'}</button>{floorsOpen&&<div className="offline-image-floor-range"><label>从<input aria-label="起始楼层" type="number" min={1} max={floors} value={from} onChange={e=>setFrom(Number(e.target.value))}/></label><label>到<input aria-label="结束楼层" type="number" min={from} max={floors} value={to} onChange={e=>setTo(Number(e.target.value))}/></label><button type="button" disabled={busy||from<1||to<from||to>floors} onClick={suggest}>生成建议</button></div>}</>}
   <label>生图提示词<textarea aria-label="生图提示词" disabled={busy} placeholder="手动填写，或在上方生成建议" value={prompt} maxLength={16000} onChange={e=>setPrompt(e.target.value)}/></label>
   <button type="button" className="offline-image-generate" disabled={busy||!prompt.trim()} onClick={generate}>{busy?'处理中…':preview?'重新生成':'生成图片'}</button></div>}
 {preview&&<div className="offline-image-preview-actions"><span>预览尚未确认</span><button type="button" disabled={busy} onClick={()=>{setRef(preview);setPreview(undefined);setDescription('');setRecognition('direct');}}>使用这张图</button></div>}
 {story?.image&&<button type="button" className="offline-image-source-action" disabled={busy} onClick={()=>{story.onRemove();onClose();}}>移除本条配图</button>}
 {error&&<p role="alert">{error}</p>}
 <footer><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="button" disabled={busy||!!preview||(!ref&&!prompt.trim())} onClick={()=>add()}>{!ref&&prompt.trim()?'加入文字图':target?'插入图片':'加入待发送'}</button></footer>
 </>}
 </section></div>,host);
}
