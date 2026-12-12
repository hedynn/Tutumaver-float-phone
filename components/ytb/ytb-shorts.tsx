'use client';
import {commentTotal} from '@/lib/ytb-engagement';

import {contentQuantity,quantityPrompt} from '@/lib/content-quantity';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ThumbsUp,Star,Share2,MessageCircle,MoreHorizontal,ChevronLeft,RefreshCw,Plus,X,Trash2} from 'lucide-react';
import {loadShorts,patchShort,deleteShort,generateShorts,generateShortComments,favoritesFor,toggleFavorite,SHORTS_UPDATED,loadShortDraft,saveShortDraft,publishShort,translateShortCaption,isChineseShortContent,addShortUserComment,type YtbShort,type ShortDraft} from '@/lib/ytb-shorts';
import {loadYtbState,YTB_STRANGER_AVATAR} from '@/lib/ytb-storage';
import type {VideoComment} from '@/lib/ytb-video-storage';
import {useAppBack} from '@/lib/back-navigation';
import {VideoDialog,YtbShareDialog} from './ytb-videos';
import {PullRefresh} from '@/components/social/pull-refresh';
import s from './ytb-shorts.module.css';

export function useShorts(){
 const [items,set]=useState<YtbShort[]>([]);
 useEffect(()=>{const sync=()=>set(loadShorts());sync();window.addEventListener(SHORTS_UPDATED,sync);return()=>window.removeEventListener(SHORTS_UPDATED,sync);},[]);
 return items;
}
const compact=(value:number)=>value>=10000?`${(value/10000).toFixed(1)}万`:value.toLocaleString();
const captionLanguage=(item:YtbShort)=>!item.descriptionZh?'none':/[가-힣]/.test(item.description)?'ko':/[ぁ-ヿ]/.test(item.description)?'ja':'en';
function LoopText({text,active}:{text:string;active:boolean}){
 const box=useRef<HTMLDivElement>(null),first=useRef<HTMLDivElement>(null),anim=useRef<Animation|null>(null),[long,setLong]=useState(false);
 useLayoutEffect(()=>{const measure=()=>setLong((first.current?.scrollHeight||0)>(box.current?.clientHeight||0)+4);const r=new ResizeObserver(measure);if(box.current)r.observe(box.current);if(first.current)r.observe(first.current);measure();return()=>r.disconnect();},[text]);
 useEffect(()=>{anim.current?.cancel();if(!long||!first.current)return;const height=first.current.offsetHeight+80;anim.current=first.current.parentElement!.animate([{transform:'translateY(0)'},{transform:`translateY(-${height}px)`}],{duration:height*90,iterations:Infinity});if(!active)anim.current.pause();return()=>anim.current?.cancel();},[text,long,active]);
 return <div ref={box} className={`${s.description} ${long?s.scrollingDescription:''}`} onPointerDown={()=>anim.current?.pause()} onPointerUp={()=>{if(active)anim.current?.play();}} onPointerCancel={()=>{if(active)anim.current?.play();}}><div><div ref={first}>{text}</div>{long&&<div className={s.repeat} aria-hidden>{text}</div>}</div></div>;
}

export function YtbShorts({userId,active=true,savedOnly=false,channelId,initialId,onClose,onNotice}:{userId:string;active?:boolean;savedOnly?:boolean;channelId?:string;initialId?:string;onClose?:()=>void;onNotice:(v:string)=>void}){
 const all=useShorts(),items=all.filter(x=>(!savedOnly||favoritesFor(userId).shorts.includes(x.id))&&(!channelId||x.channelId===channelId));
 const [index,setIndex]=useState(0),[mode,setMode]=useState(''),[draft,setDraft]=useState<ShortDraft|null>(null),[editingId,setEditingId]=useState<string|null>(null),[creatorDraft,setCreatorDraft]=useState(''),[busy,setBusy]=useState(false),[translated,setTranslated]=useState(false),[visible,setVisible]=useState(true),[modalId,setModalId]=useState(''),[comment,setComment]=useState(''),[replyTo,setReplyTo]=useState<VideoComment|null>(null);
 const [refreshTopic,setRefreshTopic]=useState(''),[includeRoles,setIncludeRoles]=useState(false),[selectedRoles,setSelectedRoles]=useState<string[]>([]);
 const roleChannels=loadYtbState().channels.filter(c=>c.ownerType!=='user'&&c.subscribed);
 const [commentTranslations,setCommentTranslations]=useState<Record<string,boolean>>({});
 const lock=useRef(false),feed=useRef<HTMLDivElement>(null),initialApplied=useRef(''),commentList=useRef<HTMLDivElement>(null);
 const me=loadYtbState().channels.find(c=>c.id===userId&&c.ownerType==='user'),item=items[index],target=all.find(x=>x.id===modalId);
 useEffect(()=>{if(!initialId||initialApplied.current===initialId)return;const at=items.findIndex(x=>x.id===initialId);if(at<0)return;initialApplied.current=initialId;setIndex(at);feed.current?.scrollTo({top:at*feed.current.clientHeight});},[initialId,all.length]);
 useEffect(()=>{setIndex(i=>Math.max(0,Math.min(i,items.length-1)));},[items.length]);
 useEffect(()=>{setTranslated(false);},[item?.id]);
 useEffect(()=>{const fn=()=>setVisible(!document.hidden);document.addEventListener('visibilitychange',fn);return()=>document.removeEventListener('visibilitychange',fn);},[]);
 useEffect(()=>{if(mode==='editor'&&!editingId&&draft)saveShortDraft(userId,draft);},[mode,editingId,draft,userId]);
 useAppBack(()=>{if(busy)return;if(mode==='delete')setMode('editor');else if(mode)setMode('');else onClose?.();},()=>active&&(!!mode||!!onClose),24);
 async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);try{await fn();}catch(e){onNotice(e instanceof Error?e.message:String(e));}finally{lock.current=false;setBusy(false);}}
 function jumpTo(at:number,smooth=false){const n=Math.max(0,Math.min(items.length-1,at));setIndex(n);feed.current?.scrollTo({top:n*feed.current.clientHeight,behavior:smooth?'smooth':'auto'});}
 async function refresh(){if(savedOnly||channelId||lock.current||mode)return;setRefreshTopic('');setMode('refresh');}
 function confirmRefresh(topic:string){if(lock.current)return;const selected=includeRoles?selectedRoles.filter(id=>roleChannels.some(c=>c.id===id)):[];if(includeRoles&&!selected.length){onNotice('请选择本批可出现的已订阅频道');return;}setMode('');void run(async()=>{onNotice(await generateShorts(topic,selected));jumpTo(0);});}
 function openComments(entry:YtbShort){
  setModalId(entry.id);setComment('');setReplyTo(null);setMode('comments');
  // Older saved Shorts can get their initial comments on this explicit action.
  if(!entry.commentsInitialized&&!entry.comments.some(c=>!c.authorId))void run(async()=>onNotice(await generateShortComments(entry,{initial:true})));
 }
 function openPublisher(){setEditingId(null);setCreatorDraft('');setDraft(loadShortDraft(userId));setMode('editor');}
 function openEditor(entry:YtbShort){setEditingId(entry.id);setCreatorDraft(entry.creator);setDraft({description:entry.description,descriptionZh:entry.descriptionZh,content:entry.content,tags:entry.tags,language:captionLanguage(entry),baseline:{original:['',entry.description,''],chinese:['',entry.descriptionZh,'']}});setMode('editor');}
 async function save(){
  if(!draft)return;
  await run(async()=>{
   if(!isChineseShortContent(draft.content))throw Error('请用中文填写视频画面描述');
   const next=draft.language==='none'?{...draft,description:draft.descriptionZh||draft.description,descriptionZh:''}:draft;
   if(next.language!=='none'&&!next.description.trim())throw Error('请先翻译简介，或选择不翻译');
   if(editingId){
    if(!loadShorts().some(x=>x.id===editingId))throw Error('短视频已删除');
    patchShort(editingId,{creator:creatorDraft.trim(),description:next.description.trim(),descriptionZh:next.descriptionZh.trim(),tags:next.tags.trim(),content:next.content.trim(),contentZh:''});onNotice('短视频已更新');setMode('');setDraft(null);
   }else{
    const published=publishShort(userId,next);setMode('');setDraft(null);jumpTo(0);onNotice('Shorts 已发布，正在生成首批评论…');
    try{onNotice('Shorts 已发布；'+await generateShortComments(published,{initial:true}));}catch(e){onNotice('Shorts 已发布，评论未生成：'+(e instanceof Error?e.message:String(e)));}
   }
  });
 }
 function sendComment(){if(!target||!comment.trim())return;try{addShortUserComment(target.id,userId,comment,replyTo?.id);setComment('');setReplyTo(null);requestAnimationFrame(()=>{if(commentList.current)commentList.current.scrollTop=commentList.current.scrollHeight;});}catch(e){onNotice(e instanceof Error?e.message:String(e));}}
 function setCaptionLanguage(language:string){if(!draft)return;const chinese=draft.descriptionZh||draft.description;setDraft({...draft,language,description:language==='none'?chinese:'',descriptionZh:language==='none'?'':chinese,baseline:undefined});}

 return <section className={`${s.viewer} ${onClose?s.saved:''}`} aria-label={savedOnly?'收藏的短视频':channelId?'我发布的短视频':'Shorts'}>
  {onClose&&<button className={s.back} onClick={onClose} aria-label="返回短视频列表"><ChevronLeft/></button>}
  {!savedOnly&&(!channelId||channelId===userId)&&<button className={s.publish} onClick={openPublisher} aria-label="发布 Shorts" disabled={busy}><Plus size={23}/></button>}
  <PullRefresh className={s.canvas} enabled={!savedOnly&&!channelId&&index===0&&!mode} busy={busy} onRefresh={refresh}>
   <div ref={feed} className={s.feed} data-pull-refresh-scroll tabIndex={0} aria-label="上下滑动切换短视频"
    onScroll={e=>{const node=e.currentTarget;if(node.clientHeight)setIndex(Math.max(0,Math.min(items.length-1,Math.round(node.scrollTop/node.clientHeight))));}}
    onKeyDown={e=>{if(mode)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();jumpTo(index+(e.key==='ArrowDown'?1:-1),true);}}}>
    {!items.length?<p className={s.empty}>{savedOnly?'还没有收藏的短视频':'还没有短视频'}</p>:items.map((entry,i)=><article key={entry.id} className={s.slide} aria-label={`短视频 ${i+1}`} aria-hidden={i!==index}>
     {Math.abs(i-index)<=1&&<>
      <div className={s.counter}>{i+1} / {items.length}</div>
      <div className={s.textStage}><LoopText text={entry.content} active={i===index&&active&&visible&&!mode}/></div>
      <div className={s.creator}><div><img src={entry.avatar||YTB_STRANGER_AVATAR} alt=""/><b>{entry.creator}</b>{entry.channelId===userId&&<span className={s.mine}>我</span>}</div>
       <button aria-expanded={i===index&&translated} onClick={()=>setTranslated(x=>!x)}>{entry.description}{entry.descriptionZh&&entry.descriptionZh!==entry.description&&i===index&&translated&&<small>{entry.descriptionZh}</small>}</button><small>{entry.tags}</small>{Number.isFinite(entry.publishedAt)&&<time className={s.publishedAt} dateTime={new Date(entry.publishedAt!).toISOString()}>{new Date(entry.publishedAt!).toLocaleDateString()} · 发布</time>}
      </div>
      <aside className={s.actions}>
       <button aria-label="点赞" aria-pressed={entry.liked} onClick={()=>patchShort(entry.id,{liked:!entry.liked,likes:Math.max(0,entry.likes+(entry.liked?-1:1))})}><ThumbsUp fill={entry.liked?'currentColor':'none'}/><small>{compact(entry.likes)}</small></button>
       <button aria-label="收藏" aria-pressed={favoritesFor(userId).shorts.includes(entry.id)} onClick={()=>toggleFavorite(userId,'shorts',entry.id)}><Star fill={favoritesFor(userId).shorts.includes(entry.id)?'currentColor':'none'}/></button>
       <button aria-label="分享短视频" onClick={()=>{setModalId(entry.id);setMode('share');}}><Share2 color="#fff"/></button>
       <button aria-label="查看评论" onClick={()=>openComments(entry)}><MessageCircle/><small>{compact(commentTotal(entry))}</small></button>
       <button aria-label="编辑短视频" onClick={()=>openEditor(entry)}><MoreHorizontal/></button>
      </aside>
     </>}
    </article>)}
   </div>
  </PullRefresh>
  {mode==='comments'&&target&&<div className={s.commentShade} onClick={()=>{if(!busy)setMode('');}}><section className={s.commentSheet} role="dialog" aria-modal="true" aria-label="评论" onClick={e=>e.stopPropagation()}><div className={s.darkHeader}><b>评论</b><button aria-label="关闭" onClick={()=>{if(!busy)setMode('');}}><X size={19}/></button></div><div className={s.comments}>
   <div className={s.commentList} ref={commentList}>{!target.comments.length&&<p className={s.noComments}>{busy?'正在生成评论…':'还没有评论'}</p>}{target.comments.map(c=>{const quoted=target.comments.find(x=>x.id===c.replyTo);return <article className={s.comment} key={c.id}>
    <div className={s.commentAuthor}><img src={c.avatar||YTB_STRANGER_AVATAR} alt=""/><b>{c.name}</b>{c.authorId===userId&&<span className={s.mine}>我</span>}{c.authorId&&c.authorId===target.channelId&&<span className={s.mine}>原作者</span>}{c.at>0&&<time className={s.commentDate}>{new Date(c.at).toLocaleDateString()}</time>}</div>
    {quoted&&<blockquote>回复 {quoted.name}：{quoted.original.slice(0,100)}</blockquote>}<p role={c.translated&&c.translated!==c.original?'button':undefined} tabIndex={c.translated&&c.translated!==c.original?0:undefined} onClick={()=>{if(c.translated&&c.translated!==c.original)setCommentTranslations(v=>({...v,[c.id]:!v[c.id]}));}} onKeyDown={e=>{if((e.key==='Enter'||e.key===' ')&&c.translated&&c.translated!==c.original){e.preventDefault();setCommentTranslations(v=>({...v,[c.id]:!v[c.id]}));}}}>{commentTranslations[c.id]?c.translated||c.original:c.original}</p><div style={{display:'flex',gap:16}}><button className={s.reply} onClick={()=>setReplyTo(c)}>回复</button><button className={s.reply} disabled={busy} onClick={()=>{if(!window.confirm('删除这条评论？'))return;const latest=loadShorts().find(x=>x.id===target.id);if(!latest)return;patchShort(target.id,{commentCount:Math.max(0,commentTotal(latest)-1),comments:latest.comments.filter(x=>x.id!==c.id).map(x=>x.replyTo===c.id?{...x,replyTo:undefined}:x)});if(replyTo?.id===c.id)setReplyTo(null);}}>删除</button></div>
   </article>;})}</div>
   <button className={s.refreshComments} disabled={busy} onClick={()=>void run(async()=>onNotice(await generateShortComments(target)))}><RefreshCw size={16} className={busy?s.spinning:''}/>{busy?'正在刷新评论…':target.comments.length?'追加评论':'查看评论'}</button>
   <form data-keyboard-bar className={s.composer} onSubmit={e=>{e.preventDefault();sendComment();}}>{replyTo&&<div className={s.replying}>回复 {replyTo.name}<button type="button" onClick={()=>setReplyTo(null)} aria-label="取消回复"><X size={14}/></button></div>}<div><input aria-label="发表评论" value={comment} maxLength={1500} onChange={e=>setComment(e.target.value)} placeholder="写下评论…"/><button type="submit" disabled={busy||!comment.trim()} aria-label="发送评论"><img src="/youtube/send-plane.png" width={29} height={29} alt=""/></button></div></form>
  </div></section></div>}
  {mode==='refresh'&&<div className={s.refreshShade} onClick={()=>setMode('')}><section className={s.refreshSheet} role="dialog" aria-modal="true" aria-label="这批想看什么" onClick={e=>e.stopPropagation()}><div className={s.darkHeader}><b>这批想看什么？</b><button aria-label="关闭" onClick={()=>setMode('')}><X size={19}/></button></div><form onSubmit={e=>{e.preventDefault();confirmRefresh(refreshTopic);}}><label>短视频主题 / 风格<textarea value={refreshTopic} maxLength={500} onChange={e=>setRefreshTopic(e.target.value)} placeholder="留空则随机"/></label><p className={s.quantityHint}>本批 {quantityPrompt(contentQuantity('yShorts'))} 条 · 每条首批评论 {quantityPrompt(contentQuantity('yShortInitial'))} 条</p><details className={s.roleOptions} open={includeRoles} onToggle={e=>setIncludeRoles(e.currentTarget.open)}><summary>包含已订阅频道 · 可选</summary><p>可选个人角色、团体账号和已订阅的陌生频道；角色参考对应日期前的日程和记忆。</p><div className={s.roleChoices}>{roleChannels.map(c=><label key={c.id}><input type="checkbox" checked={selectedRoles.includes(c.id)} onChange={e=>setSelectedRoles(v=>e.target.checked?[...v,c.id]:v.filter(id=>id!==c.id))}/><span>{c.name}</span></label>)}{!roleChannels.length&&<p>先引入角色或团体，或订阅推荐页的陌生频道。</p>}</div></details><div className={s.refreshActions}><button type="button" onClick={()=>confirmRefresh('')}>随机生成</button><button type="submit">生成</button></div></form></section></div>}
  {mode==='share'&&target&&<YtbShareDialog key={target.id} sharing={{id:target.id,title:'Shorts · '+target.creator}} myId={userId} close={()=>setMode('')} onNotice={onNotice}/>}
  {mode==='editor'&&draft&&<VideoDialog title={editingId?'编辑短视频':'发布 Shorts'} onClose={()=>{if(!busy)setMode('');}}><div className={s.form}>
   <fieldset className={s.editorFields} disabled={busy}>
    {!editingId&&<div className={s.publisher}><img src={me?.avatar||YTB_STRANGER_AVATAR} alt=""/><span>{me?.handle||me?.name||'我的频道'}</span><small>我</small></div>}
    {editingId&&<label>发布者 ID<input value={creatorDraft} maxLength={100} onChange={e=>setCreatorDraft(e.target.value)}/></label>}
    <label>视频画面描述（中文）<textarea aria-label="视频画面描述（中文）" value={draft.content} maxLength={6000} onChange={e=>setDraft({...draft,content:e.target.value})}/></label>
    <label>简介（中文）<textarea value={draft.descriptionZh||draft.description} maxLength={1000} onChange={e=>setDraft({...draft,description:draft.language==='none'?e.target.value:'',descriptionZh:draft.language==='none'?'':e.target.value})}/></label>
    <label>简介翻译<select value={draft.language} onChange={e=>setCaptionLanguage(e.target.value)}><option value="none">不翻译（中文）</option><option value="ko">韩语</option><option value="ja">日语</option><option value="en">英语</option></select></label>
    {draft.language!=='none'&&<><button disabled={!draft.descriptionZh.trim()} onClick={()=>void run(async()=>{setDraft(await translateShortCaption(draft));onNotice('简介翻译已更新，请确认后保存');})}>翻译简介</button><label>翻译后的简介<textarea value={draft.description} maxLength={1000} onChange={e=>setDraft({...draft,description:e.target.value})}/></label></>}
    <label>标签<input value={draft.tags} maxLength={500} onChange={e=>setDraft({...draft,tags:e.target.value})} placeholder="#日常 #旅行"/></label>
    <button className={s.primary} disabled={!isChineseShortContent(draft.content)||!!editingId&&!creatorDraft.trim()} onClick={()=>void save()}>{editingId?'保存':'发布'}</button>
    {editingId&&<button className={s.deleteRow} onClick={()=>setMode('delete')}><Trash2 size={16}/>删除短视频</button>}
   </fieldset>
  </div></VideoDialog>}
  {mode==='delete'&&editingId&&<VideoDialog title="删除短视频" compact onClose={()=>setMode('editor')}><p className={s.deleteNote}>删除这条短视频及其评论？对应收藏也会一并移除。</p><div className={s.deleteActions}><button onClick={()=>setMode('editor')}>取消</button><button onClick={()=>{deleteShort(editingId);setMode('');setDraft(null);setEditingId(null);requestAnimationFrame(()=>jumpTo(Math.min(index,items.length-2)));onNotice('短视频已删除');}}>删除</button></div></VideoDialog>}
 </section>;
}
