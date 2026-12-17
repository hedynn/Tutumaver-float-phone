'use client';
import {batchReportOf,formatBatchReport} from '@/lib/generation-batch-result';
import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type ReactNode} from 'react';
import {Search,RefreshCw,SlidersHorizontal,Languages,Heart,ChevronLeft,ChevronRight,ChevronDown,X,Lock,Share,BookOpen,Copy,Play,Volume2,Maximize,Globe,Trash2} from 'lucide-react';
import {useAppBack} from '@/lib/back-navigation';
import {loadBrowserCollection,saveBrowserCollection,deleteBrowserVideo,toggleBrowserFavorite,markBrowserOpened,generateBrowserVideos,updateBrowserPreferences,BROWSER_UPDATED,BrowserGenerationError,type BrowserVideo,type BrowserPreferences,type Pairing} from '@/lib/browser-collection';
import {reversePageIntent} from '@/lib/reverse-phone-state';
import './browser.css';
import {AppDialog} from '@/components/social/app-dialog';
import {ChatSharePicker} from '@/components/chat/chat-share-picker';
import {shareBrowserVideoToChat} from '@/lib/browser-video-share';
import {readThemeProfile,getThemeAssetDataUrl} from '@/lib/theme-storage';
import {useSnapshotNavigation} from '@/lib/shared-snapshot-navigation';
import {createBrowserGenerationRun} from './browser-generation-run';

// Only the desktop user's Browser submits generation requests; role previews remain read-only.
const browserGeneration = createBrowserGenerationRun();
type OrdinaryBrowserToolbar = {
 address?: string;
 reading: boolean;
 theme?: string;
 notes?: { title: string; content: ReactNode };

 onBack: () => void;
 onRefresh: () => void;
 refreshDisabled?: boolean;
 onForward?: () => void;
 share?: { title: string; text: string };
 onBookmarks: () => void;
};

export function BrowserApp({owner='user',onClose,ordinary,ordinaryToolbar}:{owner?:string;onClose:()=>void;ordinary?:ReactNode;ordinaryToolbar?:OrdinaryBrowserToolbar}){
 const isRole=owner!=='user';
 const [shareOpen,setShareOpen]=useState(false),[shareNotice,setShareNotice]=useState('');const sharing=useRef(false);
 useSnapshotNavigation('browser',target=>{const current=loadBrowserCollection('user');const video=[...current.items,...current.favorites].find(v=>v.id===target.id);if(!video){setShareNotice('原视频已删除，已发送的快照仍可查看');return;}setData(current);setDetail(video);setPage(1);},owner==='user');
 async function shareTo(target:string){if(!detail||sharing.current)return;sharing.current=true;setShareNotice('');try{const skin=!isRole?readThemeProfile().iconSkins.browser:undefined;const icon=isRole?'/checkphone-browser-icon.svg':skin?await getThemeAssetDataUrl(skin):undefined;shareBrowserVideoToChat(detail,target,owner,icon||undefined);setShareOpen(false);setShareNotice('已分享到 Chat');}catch(e){setShareNotice(e instanceof Error?e.message:'分享失败');}finally{sharing.current=false;}}
 const [detailSource,setDetailSource]=useState<'items'|'favorites'>('items');
 const [page,setPage]=useState(0),[data,setData]=useState(()=>loadBrowserCollection(owner)),[query,setQuery]=useState(''),[results,setResults]=useState(false),[showHistory,setShowHistory]=useState(false),[detail,setDetail]=useState<BrowserVideo|null>(null),[translated,setTranslated]=useState<Set<string>>(new Set()),[prefs,setPrefs]=useState<BrowserPreferences|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[favoriteLimit,setFavoriteLimit]=useState(5),[normalTab,setNormalTab]=useState('history');
 const toolbar=page===0?ordinaryToolbar:undefined;
 const notes=toolbar?.notes;
 const [sheet,setSheet]=useState<number|null>(null);
 const drag=useRef<{id:number;y:number;opening:boolean;moved:boolean}|null>(null);
 const panel=useRef<HTMLDivElement>(null);
 const keyboardOpen=useRef(false);
 const handle=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(sheet===0&&keyboardOpen.current)handle.current?.focus({preventScroll:true})},[sheet]);
 const readerButton=useRef<HTMLButtonElement>(null);
 const [tapOpen,setTapOpen]=useState(false);
 const ignoreClick=useRef(false);
 const closeSheet=()=>{drag.current=null;setSheet(null);if(keyboardOpen.current)readerButton.current?.focus({preventScroll:true})};
 useEffect(()=>{setSheet(null);drag.current=null},[page,owner,toolbar?.address,toolbar?.reading]);
 const startDrag=(e:ReactPointerEvent<HTMLElement>,opening:boolean)=>{
   if(!notes||!e.isPrimary||e.button!==0||(e.target as HTMLElement).closest('[aria-label="刷新浏览记录"]'))return;
   e.stopPropagation();
   if(opening)keyboardOpen.current=false;
   setTapOpen(false);
   ignoreClick.current=false;
   drag.current={id:e.pointerId,y:e.clientY,opening,moved:false};
   (e.target as HTMLElement).setPointerCapture(e.pointerId);
 };
 const sheetOffset=(offset:number)=>offset<0
   ? 'translate3d(0,max(0px, calc(100% + '+offset+'px)),0)'
   : 'translate3d(0,'+offset+'px,0)';
 const moveDrag=(e:ReactPointerEvent<HTMLElement>)=>{
   const d=drag.current;
   if(!d||d.id!==e.pointerId)return;
   e.stopPropagation();
   const dy=e.clientY-d.y;
   if(!d.moved && Math.abs(dy)<=6)return;
   d.moved=true;
   if(d.opening && dy>=0){setSheet(null);return}
   const distance=d.opening?dy:Math.max(1,dy);
   if(sheet===null||sheet===0)setSheet(distance);
   if(panel.current){
     panel.current.style.transition='none';
     panel.current.style.transform=sheetOffset(distance);
   }
 };
 const endDrag=(e:ReactPointerEvent<HTMLElement>)=>{
   const d=drag.current;
   if(!d||d.id!==e.pointerId)return;
   drag.current=null;
   const dy=e.clientY-d.y;
   ignoreClick.current=d.moved||Math.abs(dy)>6;
   if(d.opening ? dy < -28 : dy < 56)setSheet(0);
   else if(!d.opening)closeSheet();
   else setSheet(null);
 };
 const cancelDrag=()=>{if(drag.current)setSheet(drag.current.opening?null:0);drag.current=null};
 const [batchNotice,setBatchNotice]=useState('');
 const [errorDetail,setErrorDetail]=useState(''),[showErrorDetail,setShowErrorDetail]=useState(false);
 const scroller=useRef<HTMLDivElement>(null),scrollPos=useRef(0),gesture=useRef<{x:number;y:number}|null>(null);
 useEffect(()=>{setData(loadBrowserCollection(owner));setDetail(null);setPage(0);setTranslated(new Set());setBusy(false);setError('');setErrorDetail('');setShowErrorDetail(false);setBatchNotice('');},[owner]);
 useEffect(()=>{const navigate=(e:Event)=>{const d=(e as CustomEvent).detail;if(d?.app!=='browser'||owner!=='user')return;setPage(d.view==='list'?0:1);const s=loadBrowserCollection(owner);setData(s);if(d.view==='video'){setDetail([...s.items,...s.favorites].find(v=>v.id===(d.browserId||d.bookId))||null)}else setDetail(null)};window.addEventListener('rabbit-reverse-page',navigate);if(reversePageIntent())navigate(new CustomEvent('rabbit-reverse-page',{detail:reversePageIntent()}));return()=>window.removeEventListener('rabbit-reverse-page',navigate)},[owner]);
 useEffect(()=>{const fn=()=>setData(loadBrowserCollection(owner));window.addEventListener(BROWSER_UPDATED,fn);return()=>window.removeEventListener(BROWSER_UPDATED,fn)},[owner]);
 async function shareOrdinary() {
   if (!toolbar?.share) return;
   try {
     if (navigator.share) await navigator.share(toolbar.share);
     else {
       await navigator.clipboard.writeText(toolbar.share.text);
       setShareNotice('已复制网页地址');
     }
   } catch (error) {
     if (!(error instanceof Error && error.name === 'AbortError')) setShareNotice('无法分享网页');
   }
 }
 const back=()=>{if(sheet!==null&&notes)closeSheet();else if(prefs)setPrefs(null);else if(detail){setDetail(null);requestAnimationFrame(()=>{if(scroller.current)scroller.current.scrollTop=scrollPos.current})}else if(page===1&&ordinaryToolbar)setPage(0);
 else if(toolbar)toolbar.onBack();else onClose()};
 const browserRoot=useRef<HTMLDivElement>(null);
 useAppBack(back,()=>!!browserRoot.current?.getClientRects().length,23);
 const translate=(id:string)=>setTranslated(s=>{const n=new Set(s);n.has(id)?n.delete(id):n.add(id);return n});
 const tr=(id:string)=><button className={`hb-translate ${translated.has(id)?'active':''}`} onClick={e=>{e.stopPropagation();translate(id)}} aria-label={translated.has(id)?'恢复原文':'翻译成中文'} aria-pressed={translated.has(id)}><Languages size={16}/></button>;
 const title=(v:BrowserVideo)=>translated.has(v.id)?v.titleZh:v.title;
 const open=(v:BrowserVideo,source:'items'|'favorites'='items')=>{setDetailSource(source);scrollPos.current=scroller.current?.scrollTop||0;setDetail(v);markBrowserOpened(owner,v.id);if(scroller.current)scroller.current.scrollTop=0};
 useEffect(()=>{
  if(isRole)return;
  function apply(run: NonNullable<ReturnType<typeof browserGeneration.get>>) {
   setBusy(run.state==='pending');
   if(run.state==='pending')return;
   if(run.state==='ready'){
    setData(loadBrowserCollection(owner));
    if(run.notice)setBatchNotice(run.notice);
    setResults(!!run.query);
    if(!run.append&&scroller.current)scroller.current.scrollTop=0;
   }else{
    const error=run.error;
    setError(error instanceof Error?error.message:String(error));
    setErrorDetail(error instanceof BrowserGenerationError?error.detail:'当前错误未提供进一步诊断，可检查 API 调用日志。');
   }
   browserGeneration.acknowledge(run);
  }
  const existing=browserGeneration.get();
  if(existing){
   setPage(1);
   setQuery(existing.query);
   setResults(!!existing.query);
   apply(existing);
  }
  return browserGeneration.subscribe(apply);
 },[isRole,owner]);
 const generate=(q:string,append=false)=>{
  if(isRole||browserGeneration.get()?.state==='pending')return;
  setError('');setErrorDetail('');setShowErrorDetail(false);setShowHistory(false);
  browserGeneration.start({query:q,append},async()=>{
   const rows=await generateBrowserVideos(owner,q,append);
   const report=batchReportOf(rows);
   return report?formatBatchReport(report):'';
  });
 };
 const cover=(v:BrowserVideo)=><div className="hb-cover"><div className="hb-cover-placeholder" aria-label="Sensitive content placeholder"/><small>{v.duration}</small></div>;
 const choose=(kind:'include'|'exclude',p:Pairing)=>{if(!prefs)return;const other=kind==='include'?'exclude':'include';setPrefs({...prefs,[kind]:prefs[kind].includes(p)?prefs[kind].filter(v=>v!==p):[...prefs[kind],p],[other]:prefs[other].filter(v=>v!==p)})};
 const openSecondPage=()=>{
   if(toolbar?.reading)toolbar.onBack();
   setPage(1);
 };
 return <div ref={browserRoot} className="hb-browser" data-browser-page={page===0?"ordinary":"site"} data-browser-owner={owner} data-reader={toolbar?.theme} onPointerCancel={()=>{gesture.current=null}} onPointerDown={e=>{gesture.current=null;if(ordinaryToolbar)return;if((e.target as HTMLElement).closest('input,textarea,button,.hb-favorites'))return;gesture.current={x:e.clientX,y:e.clientY}}} onPointerUp={e=>{const g=gesture.current;gesture.current=null;if(!g||prefs||detail)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.6)setPage(dx<0?1:0)}}>
 {page===0?<div className="hb-ordinary">{ordinary||<><header><Globe size={22}/><strong>Browser</strong><button onClick={()=>setNormalTab(normalTab==='history'?'favorites':'history')}>{normalTab==='history'?'Favorites':'History'}</button></header><div className="hb-normal-search"><Search size={17}/><span>Search / Input URL</span></div><div className="hb-normal-tabs"><button onClick={()=>setNormalTab('history')}>History</button><button onClick={()=>setNormalTab('favorites')}>Favorites</button></div><div className="hb-normal-list">{normalTab==='history'?data.history.map((q,i)=><div key={i}><Globe size={17}/><span>{q}</span><button aria-label="删除搜索记录" onClick={()=>saveBrowserCollection(owner,{...data,history:data.history.filter((_,j)=>j!==i)})}><X size={14}/></button></div>):data.favorites.map(v=><button key={v.id} onClick={()=>{setPage(1);open(v,'favorites')}}>{v.title}</button>)}{!(normalTab==='history'?data.history:data.favorites).length&&<p>暂无记录</p>}</div></>}</div>:<>
 <header className="hb-header"><div className="hb-logo">P■■■<b>HUB</b></div><button onClick={()=>setPrefs({...data.prefs,include:[...data.prefs.include],exclude:[...data.prefs.exclude]})}><SlidersHorizontal size={18}/><span>Preferences</span></button></header>
 <div ref={scroller} className="hb-scroll">{detail?<>
 <div className="hb-breadcrumb"><button onClick={back}><ChevronLeft size={14}/>Back to results</button><span>VIDEO DETAILS</span></div>
 <div className="hb-player">{cover(detail)}<div><Play size={12}/><small>0:00 / {detail.duration}</small><i/><Volume2 size={12}/><Maximize size={12}/></div></div>
 <div className="hb-detail-title"><h1>{title(detail)}</h1>{tr(detail.id)}</div><div className="hb-author-row"><span className="hb-author">{detail.author} ✓</span><div className="hb-detail-actions"><button className={data.favorites.some(v=>v.id===detail.id)?'active':''} onClick={()=>toggleBrowserFavorite(owner,detail)}><Heart size={16}/>{data.favorites.some(v=>v.id===detail.id)?'Saved':'Save'}</button><button type="button" aria-label="分享视频到Chat" onClick={()=>isRole?void shareTo('user'):setShareOpen(true)}><Share size={16}/><span>Share</span></button><button className="hb-delete" aria-label={detailSource==='favorites'?'删除收藏':'删除浏览记录'} onClick={()=>{if(window.confirm(detailSource==='favorites'?'删除这条收藏？浏览记录会保留。':'删除这条浏览记录？已有收藏会保留。')){deleteBrowserVideo(owner,detail.id,detailSource);back()}}}><Trash2 size={16}/><span>Delete</span></button></div></div><div className="hb-detail-tags">{detail.tags.map(t=><span key={t}>#{t}</span>)}</div>
 <section className="hb-description"><div><h3>About this video</h3>{tr(detail.id+'-description')}</div><p>{translated.has(detail.id+'-description')?detail.descriptionZh:detail.description}</p></section>
 <section className="hb-comments"><h3>Comments <small>{detail.comments.length}</small></h3>{detail.comments.map(c=><article key={c.id}><span className="hb-avatar"><img src="/npc-default-avatar.png" alt="" style={{width:"100%",height:"100%",objectFit:"cover",borderRadius:"50%"}}/></span><div><header><span>@{c.author}</span>{tr(detail.id+'-'+c.id)}</header><p>{translated.has(detail.id+'-'+c.id)?c.translation:c.text}</p></div></article>)}</section>
 </>:<>
 <form className="hb-search" onSubmit={e=>{e.preventDefault();if(!isRole&&query.trim())void generate(query.trim())}}><label><Search size={16}/><input value={isRole?'':query} readOnly={isRole} onChange={e=>{if(!isRole)setQuery(e.target.value)}} onClick={()=>{if(isRole)setShowHistory(v=>!v)}} onFocus={()=>{if(!isRole)setShowHistory(true)}} placeholder={isRole?"Search history":"Search videos"} aria-label={isRole?"展开或收起搜索记录":"Search videos"} aria-expanded={showHistory}/></label><button className="hb-primary" disabled={busy||isRole}>Search</button><button type="button" aria-label="Refresh recommendations" disabled={busy} onClick={()=>{setQuery('');void generate('')}}><RefreshCw size={19} className={busy?'hb-spin':''}/></button></form>
 {showHistory&&<div className="hb-history"><header>RECENT SEARCHES<button aria-label="Close history" onClick={()=>setShowHistory(false)}><X size={14}/></button></header>{data.history.length?data.history.map((q,i)=><div key={q}><button onClick={()=>{if(!isRole){setQuery(q);void generate(q)}}}>{q}</button><button aria-label="删除搜索记录" onClick={()=>saveBrowserCollection(owner,{...data,history:data.history.filter((_,j)=>j!==i)})}><X size={13}/></button></div>):<p>No recent searches</p>}</div>}
 <div className="hb-eyebrow">YOUR LITTLE CORNER OF THE WEB</div><div className="hb-section"><h2>{isRole?'Browsing history':results?'Search results':'Recommended'}</h2><small>{data.items.length} videos</small></div>
 {busy&&<p className="hb-notice" aria-live="polite">Loading new stories…</p>}{error&&<div className="hb-error" role="alert"><p>{error}</p><button type="button" aria-expanded={showErrorDetail} onClick={()=>setShowErrorDetail(value=>!value)}>{showErrorDetail?'收起原因':'查看原因'} <ChevronDown size={13} aria-hidden="true" /></button>{showErrorDetail&&<p className="hb-error-details">{errorDetail}</p>}</div>}
 {!data.items.length&&!busy&&<div className="hb-empty">Your next story starts here.<br/>Set preferences, then tap Refresh.</div>}
 {data.items.map(v=><article className="hb-row" key={v.id} role="button" tabIndex={0} onClick={()=>open(v)} onKeyDown={e=>{if(e.target===e.currentTarget&&['Enter',' '].includes(e.key)){e.preventDefault();open(v)}}}>{cover(v)}<div className="hb-row-info"><div className="hb-title"><h3>{title(v)}</h3>{tr(v.id)}</div><p className="hb-author">{v.author} ✓</p><p className="hb-tags">{v.tags.map(t=>'#'+t).join('  ')}</p><button className={`hb-save ${data.favorites.some(x=>x.id===v.id)?'active':''}`} aria-label="Toggle favorite" onClick={e=>{e.stopPropagation();toggleBrowserFavorite(owner,v)}}><Heart size={16}/></button></div></article>)}
 {!isRole&&!!data.items.length&&<button className="hb-more" disabled={busy} onClick={()=>void generate(results?query.trim():'',true)}>Load more <ChevronDown size={13}/></button>}
 <div className="hb-section"><h2>Favorites</h2><small>{data.favorites.length} saved</small></div><div className="hb-favorites">{data.favorites.slice(0,favoriteLimit).map(v=><article key={v.id} role="button" tabIndex={0} onClick={()=>open(v,'favorites')} onKeyDown={e=>{if(e.target===e.currentTarget&&e.key==='Enter')open(v,'favorites')}}>{cover(v)}<div className="hb-title"><h3>{title(v)}</h3>{tr(v.id)}</div><p className="hb-author">{v.author}</p></article>)}</div>{!data.favorites.length&&<div className="hb-empty">Keep the ones you love.<br/>Tap ♡ to save a video here.</div>}{data.favorites.length>favoriteLimit&&<button className="hb-more" onClick={()=>setFavoriteLimit(n=>n+5)}>Show more favorites <ChevronRight size={13}/></button>}
 </>}<p className="hb-footnote">P■■■HUB · YOUR PRIVATE COLLECTION</p></div></>}
 <footer className="hb-bottom"><div className="hb-page-dots" aria-label="浏览器分页"><button aria-label="浏览器第一页" aria-current={page===0?'page':undefined} onClick={()=>{setPage(0);setDetail(null)}}/><button aria-label="浏览器第二页" aria-current={page===1?'page':undefined} onClick={openSecondPage}/></div><div className="hb-url" data-notes={!!notes}
   onClick={e=>{
     if(!notes||(e.target as Element).closest('[aria-label="刷新浏览记录"]'))return;
     if(ignoreClick.current&&e.detail)return;
     keyboardOpen.current=e.detail===0;
     setTapOpen(true);
     setSheet(0);
   }} onPointerDown={e=>startDrag(e,true)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={cancelDrag}>
 {notes?<button type="button" ref={readerButton} className="hb-reader" aria-label={notes.title} aria-haspopup="dialog" aria-expanded={sheet!==null}>ᴀA</button>:<span>ᴀA</span>}<span><Lock size={10}/><span className="hb-address">{page===0?toolbar?.address||'browser.home':'p-hub.example'}</span></span>{toolbar?<button type="button" aria-label="刷新浏览记录" disabled={toolbar.refreshDisabled} onClick={toolbar.onRefresh}><RefreshCw size={15}/></button>:<RefreshCw size={15}/>}</div>
 <div className="hb-tools">
   <button aria-label={toolbar?.reading?'返回浏览记录':toolbar?'返回查手机':detail?'返回视频列表':ordinaryToolbar?'返回浏览器首页':'返回桌面'} onClick={ordinaryToolbar?back:onClose}><ChevronLeft size={21}/></button>
   {toolbar?<><button type="button" aria-label="前进" disabled={!toolbar.onForward} onClick={toolbar.onForward}><ChevronRight size={21}/></button><button type="button" aria-label="分享网页" disabled={!toolbar.share} onClick={shareOrdinary}><Share size={20}/></button><button type="button" aria-label="收藏夹" onClick={toolbar.onBookmarks}><BookOpen size={20}/></button><button type="button" aria-label="切换到第二页" onClick={openSecondPage}><Copy size={19}/></button></>:<>
     <span aria-hidden="true"><ChevronRight size={21}/></span>
     <span aria-hidden="true"><Share size={20}/></span>
     <span aria-hidden="true"><BookOpen size={20}/></span>
     <span aria-hidden="true"><Copy size={19}/></span>
   </>}
 </div></footer>
 {notes&&sheet!==null&&(
   <div className="hb-scrim" onTouchMove={e=>{if(e.target===e.currentTarget)e.stopPropagation()}} onClick={e=>{if(e.target===e.currentTarget)closeSheet()}} onKeyDown={e=>{if(e.key==="Escape")closeSheet()}}>
     <div ref={panel} className="hb-reader-sheet" data-enter={tapOpen} role="dialog" aria-modal="true" aria-label={notes.title}
       style={{transform:sheetOffset(sheet),transition:sheet===0?'transform .2s ease-out':'none'}}>
       <header onPointerDown={e=>startDrag(e,false)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={cancelDrag}>
         <button type="button" ref={handle} aria-label="关闭浮层" onClick={e=>{if(!ignoreClick.current||!e.detail)closeSheet()}} onKeyDown={e=>{if(e.key==='Tab')e.preventDefault()}}><span/></button>
         <strong>{notes.title}</strong>
       </header>
       <div className="hb-reader-body">{notes.content}</div>
     </div>
   </div>
 )}
 {batchNotice&&<AppDialog title="本批生成结果" onClose={()=>setBatchNotice('')}>{batchNotice}</AppDialog>}{shareNotice&&<p className="hb-share-notice" role="status">{shareNotice}</p>}{shareOpen&&<ChatSharePicker title="分享视频到 Chat" onClose={()=>setShareOpen(false)} onSelect={target=>void shareTo(target)}/>}
 {prefs&&<div className="hb-modal" onClick={e=>{if(e.target===e.currentTarget)setPrefs(null)}}><section role="dialog" aria-modal="true" aria-label="Preferences"><header><h2>Preferences</h2><button aria-label="Close preferences" onClick={()=>setPrefs(null)}><X size={20}/></button></header><p>A little more you. Choose what appears in your feed.</p>{(['include','exclude'] as const).map(kind=><div key={kind}><label>{kind==='include'?'CONTENT PAIRINGS':'NOT INTERESTED'}<small>{kind==='include'?'Optional · Choose any':'Always excluded'}</small></label><div className="hb-chips">{(['BG','BL','GL'] as Pairing[]).map((p,i)=><button key={p} aria-pressed={prefs[kind].includes(p)} onClick={()=>choose(kind,p)}>{['M / F','M / M','F / F'][i]} <small>{p}</small></button>)}</div></div>)}<label htmlFor="hb-prompt">CUSTOM PROMPT <small>Optional</small></label><textarea id="hb-prompt" rows={7} value={prefs.prompt} onChange={e=>setPrefs({...prefs,prompt:e.target.value})} placeholder="Style, tone, themes, or other instructions…"/><p>Custom prompt syncs across your browser and all characters. Pairing preferences stay separate.</p><button className="hb-primary" onClick={()=>{updateBrowserPreferences(owner,prefs);setPrefs(null)}}>Save preferences</button></section></div>}
 </div>
}

