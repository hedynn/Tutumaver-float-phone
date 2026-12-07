"use client";
import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from "react";
import {X,PanelsTopLeft} from "lucide-react";
export type RecentPreview={node:HTMLElement;transitionNode?:HTMLElement;width:number;height:number;scrolls:Array<{node:HTMLElement;top:number;left:number}>;frame?:{left:number;top:number;width:number;height:number}};
export type RecentApp={id:string;preview?:RecentPreview;};
const OMIT=new Set(["IFRAME","VIDEO","AUDIO","OBJECT","EMBED","SCRIPT","CANVAS","NOSCRIPT","TEMPLATE","LINK","STYLE"]);
// Freeze the visual and layout properties needed by a thumbnail, without copying
// live effects that sample pixels outside the app card.
const SNAPSHOT_PROPS = `
 display position top right bottom left width height min-width min-height max-width max-height
 box-sizing margin padding overflow-x overflow-y visibility z-index direction
 flex flex-flow align-items align-content align-self justify-items justify-content justify-self
 grid-template-columns grid-template-rows grid-auto-flow grid-column grid-row gap order
 background-color background-image background-size background-position background-repeat
 border border-radius box-shadow color opacity outline
 font-family font-size font-weight font-style line-height letter-spacing text-align
 text-transform text-decoration text-overflow text-shadow white-space word-break overflow-wrap
 object-fit object-position transform transform-origin vertical-align aspect-ratio
 fill fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray
 -webkit-line-clamp -webkit-box-orient
`.trim().split(/\s+/);

function snapshotStyle(style: CSSStyleDeclaration) {
 return SNAPSHOT_PROPS.map(property => {
  const value=style.getPropertyValue(property);
  return value?`${property}:${value}!important;`:"";
 }).join("");
}

/** A bounded, inert visual copy, never a second mounted application. */
export function captureRecentPreview(shell:HTMLElement):RecentPreview|undefined{
 const workspace=shell.querySelector<HTMLElement>(".phone-workspace");
 if(!workspace||!workspace.offsetWidth||!workspace.offsetHeight)return;
 const bounds=workspace.getBoundingClientRect();
 let count=0;const scrolls:RecentPreview["scrolls"]=[];
 function copy(source:Node):Node|null{
  if(source.nodeType===3)return source.cloneNode(false);
  if(!(source instanceof Element))return null;
  if(++count>900)throw Error("preview limit");
  const st=getComputedStyle(source);
  if(st.display==="none"||st.visibility==="hidden")return null;
  if(source.matches("[role=dialog],.modal-overlay,[data-ui=multi-select],.chat-multi-select-check,.desktop-home-bar,.desktop-recents"))return null;
  if(OMIT.has(source.tagName)||source instanceof HTMLInputElement||source instanceof HTMLTextAreaElement){
   const placeholder=document.createElement("div");placeholder.style.cssText=`width:${(source as HTMLElement).offsetWidth||0}px;height:${(source as HTMLElement).offsetHeight||0}px;background:rgba(127,127,127,.12);border-radius:${st.borderRadius};flex:none`;return placeholder;
  }
  const clone=source.cloneNode(false) as HTMLElement;
  for(const attr of Array.from(clone.attributes))if(/^on/i.test(attr.name)||["id","autofocus","contenteditable","href","srcdoc","tabindex"].includes(attr.name))clone.removeAttribute(attr.name);
  clone.setAttribute("data-recent-frozen","");
  clone.setAttribute("style",snapshotStyle(st)+"animation:none!important;transition:none!important;pointer-events:none!important;");
  if(source instanceof HTMLImageElement){clone.removeAttribute("srcset");clone.setAttribute("src",source.currentSrc||source.src);clone.setAttribute("loading","eager");clone.removeAttribute("sizes");}
  for(const pseudo of ["::before","::after"]){
   const ps=getComputedStyle(source,pseudo);
   if(!ps.content||["none","normal"].includes(ps.content)||!(clone instanceof HTMLElement))continue;
   const span=document.createElement("span");span.style.cssText=snapshotStyle(ps);
   if(/^["']/.test(ps.content))span.textContent=ps.content.slice(1,-1);
   if(pseudo==="::before")clone.prepend(span);else clone.append(span);
  }
  const scrollsVertically=source instanceof HTMLElement&&["auto","scroll"].includes(st.overflowY)&&source.scrollHeight>source.clientHeight+20;
  for(const child of Array.from(source.childNodes)){
   // Retain layout placeholders for offscreen list rows instead of copying their content.
   if(child instanceof HTMLElement&&scrollsVertically){
    const r=child.getBoundingClientRect();
    if(r.bottom<bounds.top-100||r.top>bounds.bottom+100){const p=document.createElement("div");p.style.cssText=`height:${child.offsetHeight}px;flex:none`;clone.append(p);continue;}
   }
   const c=copy(child);if(c)clone.append(c);
  }
  if(source instanceof HTMLElement&&(source.scrollTop||source.scrollLeft))scrolls.push({node:clone,top:source.scrollTop,left:source.scrollLeft});
  return clone;
 }
 try{const node=copy(workspace) as HTMLElement;if(!node)return;for(const [prop,value] of Object.entries({margin:"0",position:"relative",width:workspace.offsetWidth+"px",height:workspace.offsetHeight+"px",overflow:"hidden",transform:"none",flex:"none"}))node.style.setProperty(prop,value,"important");const screen=shell.getBoundingClientRect();return{node,width:workspace.offsetWidth,height:workspace.offsetHeight,scrolls,frame:{left:(bounds.left-screen.left)/screen.width,top:(bounds.top-screen.top)/screen.height,width:bounds.width/screen.width,height:bounds.height/screen.height}};}catch{return undefined;}
}
function Preview({preview}:{preview:RecentPreview}){
 const ref=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const host=ref.current;if(!host)return;
  const clone=preview.node;let width=-1;
  const resize=(next:number)=>{if(next===width)return;width=next;clone.style.setProperty("transform-origin","top left","important");clone.style.setProperty("transform",`scale(${next/preview.width})`,"important");};
  // Read the host before attaching the large frozen subtree; then batch writes.
  resize(host.clientWidth);host.append(clone);
  for(const s of preview.scrolls){s.node.scrollTop=s.top;s.node.scrollLeft=s.left;}
  const observer=new ResizeObserver(entries=>{const entry=entries[0];if(entry)resize(entry.contentRect.width);});observer.observe(host);
  return()=>{observer.disconnect();clone.remove();};
 },[preview]);
 return <div ref={ref} className="recent-preview" aria-hidden="true"/>;
}
export function DesktopRecents({apps,backgroundStyle,openingAppId,onOpen,onRemove,onClear,onClose,renderIcon,label}:{apps:RecentApp[];backgroundStyle?:CSSProperties;openingAppId?:string;onOpen:(app:RecentApp)=>void;onRemove:(id:string)=>void;onClear:()=>void;onClose:()=>void;renderIcon:(id:string)=>ReactNode;label:(id:string)=>string}){
 const gesture=useRef<{id:string;x:number;y:number;pointer:number;vertical:boolean|null}|null>(null);
 const [drag,setDrag]=useState<string|null>(null);
 const dragOffset=useRef(0),releaseOffset=useRef(0);
 const strip=useRef<HTMLDivElement>(null);
 const restoreApp=useRef<string|null>(null);
 const appOrder=apps.map(app=>app.id).join("\0");

 useLayoutEffect(()=>{
  const track=strip.current;
  if(!track)return;
  const slots=Array.from(track.querySelectorAll<HTMLElement>(".recent-slot"));
  const card=slots.find(slot=>slot.dataset.recentId===restoreApp.current);
  restoreApp.current=null;
  if(card)track.scrollLeft=card.offsetLeft+(card.offsetWidth-track.clientWidth)/2;

  let centers:number[]=[];
  let centered=-1;
  const updateDepth=()=>{
   const viewportCenter=track.scrollLeft+track.clientWidth/2;
   const next=centers.reduce((best,center,index)=>
    best<0||Math.abs(center-viewportCenter)<Math.abs(centers[best]-viewportCenter)?index:best,-1);
   if(next===centered)return;
   centered=next;
   slots.forEach((slot,index)=>{
    slot.style.zIndex=String(slots.length-Math.abs(index-centered));
    slot.toggleAttribute("data-front",index===centered);
   });
  };
  const measure=()=>{
   centers=slots.map(slot=>slot.offsetLeft+slot.offsetWidth/2);
   updateDepth();
  };
  measure();
  track.addEventListener("scroll",updateDepth,{passive:true});
  const observer=new ResizeObserver(measure);
  observer.observe(track);
  return()=>{track.removeEventListener("scroll",updateDepth);observer.disconnect();};
 },[appOrder]);
 const [flying,setFlying]=useState<string|null>(null);
 const [ghost,setGhost]=useState<{node:HTMLElement;left:number;top:number;width:number;height:number}|null>(null);
 const ghostHost=useRef<HTMLDivElement>(null),overlay=useRef<HTMLDivElement>(null);
 const transitionCleanup=useRef<(()=>void)|null>(null);
 function runTransition(app:RecentApp,expand:boolean,done?:()=>void){
  const root=overlay.current;
  if(!root||transitionCleanup.current||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return false;
  const card=Array.from(root.querySelectorAll<HTMLElement>(".recent-slot")).find(el=>el.dataset.recentId===app.id);
  const shot=card?.querySelector<HTMLElement>(".recent-shot");
  if(!shot||!app.preview||typeof shot.animate!=="function")return false;
  const r=shot.getBoundingClientRect(),b=root.getBoundingClientRect();
  if(!r.width||!r.height||!b.width||!b.height)return false;
  const scale=root.offsetWidth/b.width||1;
  const left=(r.left-b.left)*scale,top=(r.top-b.top)*scale,width=r.width*scale,height=r.height*scale;
  const frame=app.preview.frame||{left:0,top:0,width:1,height:1};
  const full=`translate3d(${frame.left*root.offsetWidth-left}px,${frame.top*root.offsetHeight-top}px,0) scale(${frame.width*root.offsetWidth/width},${frame.height*root.offsetHeight/height})`;
  // Reuse the inert transition copy for shrinking and expanding this preview.
  // Image URLs and frozen visual properties remain intact.
  const fresh=!app.preview.transitionNode;
  const node=app.preview.transitionNode||(shot.cloneNode(true) as HTMLElement);
  app.preview.transitionNode=node;
  const scrolls:Array<{node:HTMLElement;top:number;left:number}>=[];
  if(fresh){const originals=Array.from(shot.querySelectorAll<HTMLElement>("*"));const copies=node.querySelectorAll<HTMLElement>("*");originals.forEach((el,index)=>{if(el.scrollTop||el.scrollLeft)scrolls.push({node:copies[index],top:el.scrollTop,left:el.scrollLeft});});}
  const frozen=node.querySelector<HTMLElement>(".recent-preview>[data-recent-frozen]");
  frozen?.style.setProperty("transform",`scale(${width/app.preview.width})`,"important");
  node.classList.add("recent-transition-ghost");
  node.style.cssText=`position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;margin:0;transform-origin:top left;z-index:4;pointer-events:none;visibility:visible;`;
  root.append(node);for(const s of scrolls){s.node.scrollTop=s.top;s.node.scrollLeft=s.left;}shot.style.opacity="0";root.classList.add("recent-transitioning");
  const atCard={transform:"none",borderRadius:getComputedStyle(shot).borderRadius};
  const atFull={transform:full,borderRadius:"0px"};
  const animation=node.animate(expand?[atCard,atFull]:[atFull,atCard],{
   duration:expand?250:290,easing:"cubic-bezier(.19,.72,.28,1)",fill:"forwards",
  });
  const cleanup=()=>{animation.onfinish=null;animation.cancel();node.remove();shot.style.opacity="";root.classList.remove("recent-transitioning");transitionCleanup.current=null;};
  transitionCleanup.current=cleanup;
  animation.onfinish=()=>{cleanup();done?.();};
  return true;
 }
 const selectApp=(app:RecentApp)=>{if(transitionCleanup.current)return;if(!runTransition(app,true,()=>onOpen(app)))onOpen(app);};
 const closeRecents=()=>{if(transitionCleanup.current)return;const app=apps.find(item=>item.id===openingAppId);if(!app||!runTransition(app,true,onClose))onClose();};
 useLayoutEffect(()=>{const app=apps.find(item=>item.id===openingAppId);if(app)runTransition(app,false);return()=>transitionCleanup.current?.();},[openingAppId]);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 function moveGhost(y:number){
  dragOffset.current=y;
  if(ghostHost.current)ghostHost.current.style.transform=`translateY(${y}px)`;
 }
 function finishDrag(id:string,dismiss:boolean){
  releaseOffset.current=dismiss?-(overlay.current?.offsetHeight||900)-200:0;
  setFlying(id);
  timer.current=setTimeout(()=>{
   if(dismiss){
    const track=strip.current;
    if(track){
     const slots=Array.from(track.querySelectorAll<HTMLElement>(".recent-slot"));
     const center=track.scrollLeft+track.clientWidth/2;
     const remaining=slots.filter(slot=>slot.dataset.recentId!==id);
     const distance=(slot:HTMLElement)=>Math.abs(slot.offsetLeft+slot.offsetWidth/2-center);
     remaining.sort((a,b)=>distance(a)-distance(b));
     restoreApp.current=remaining[0]?.dataset.recentId??null;
    }
    onRemove(id);
   }
   setGhost(null);setDrag(null);setFlying(null);
  },240);
 }
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current)},[]);
 useLayoutEffect(()=>{
  if(!ghost||!ghostHost.current)return;
  ghostHost.current.replaceChildren(ghost.node);
  moveGhost(dragOffset.current);
 },[ghost]);
 useLayoutEffect(()=>{
  if(flying)moveGhost(releaseOffset.current);
 },[flying]);
 function beginGhost(button:HTMLElement,id:string){
  const card=button.closest<HTMLElement>(".recent-card"),root=overlay.current;
  if(!card||!root)return;
  const r=card.getBoundingClientRect(),b=root.getBoundingClientRect(),scale=root.offsetWidth/b.width||1;
  const node=card.cloneNode(true) as HTMLElement;
  node.style.cssText="width:100%;height:100%;margin:0;transform:none;transition:none;opacity:1;animation:none;pointer-events:none;";
  node.querySelectorAll("button").forEach(el=>el.setAttribute("tabindex","-1"));
  setGhost({node,left:(r.left-b.left)*scale,top:(r.top-b.top)*scale,width:r.width*scale,height:r.height*scale});
  dragOffset.current=0;
  setDrag(id);
 }
 return <div ref={overlay} className="desktop-recents" aria-label="多任务后台" onClick={e=>{if(e.target===e.currentTarget)closeRecents();}}>
 <div className="recent-desktop-backdrop" aria-hidden="true"><div className="recent-desktop-wallpaper" style={backgroundStyle}/></div>
 <div ref={strip} className="recent-strip" onClick={e=>{if(e.target===e.currentTarget)closeRecents();}}>
 {apps.map(app=>(
  <div className="recent-slot" key={app.id} data-recent-id={app.id}>
   {/* Hide the frozen subtree as one layer while its drag copy moves. */}
   <div className="recent-card" style={drag===app.id?{opacity:0,animation:"none",pointerEvents:"none"}:undefined}>
    <div className="recent-title">{renderIcon(app.id)}<span>{label(app.id)}</span></div>
    <button type="button" className="recent-shot" aria-label={`打开${label(app.id)}`}
      onClick={e=>{if(e.detail===0)selectApp(app);}}
      onPointerDown={e=>{
       if(e.button!==0||flying||transitionCleanup.current)return;
       gesture.current={id:app.id,x:e.clientX,y:e.clientY,pointer:e.pointerId,vertical:null};
      }}
      onPointerMove={e=>{
       const g=gesture.current;
       if(!g||g.id!==app.id||g.pointer!==e.pointerId)return;
       const dx=e.clientX-g.x,dy=e.clientY-g.y;
       if(g.vertical===null&&Math.hypot(dx,dy)>9){
        g.vertical=dy<0&&Math.abs(dy)>Math.abs(dx);
        if(g.vertical){
         e.currentTarget.setPointerCapture(e.pointerId);
         beginGhost(e.currentTarget,app.id);
        }
       }
       if(g.vertical)moveGhost(Math.min(0,dy));
      }}
      onPointerCancel={e=>{
       if(gesture.current?.pointer!==e.pointerId)return;
       gesture.current=null;setDrag(null);setGhost(null);
      }}
      onPointerUp={e=>{
       const g=gesture.current;
       if(!g||g.id!==app.id||g.pointer!==e.pointerId)return;
       gesture.current=null;
       if(g.vertical)finishDrag(app.id,e.clientY-g.y < -65);
       else if(g.vertical===null)selectApp(app);
      }}>
     {app.preview?<Preview preview={app.preview}/>:<div className="recent-placeholder">{renderIcon(app.id)}<span>{label(app.id)}</span></div>}
    </button>
   </div>
  </div>
 ))}
 {!apps.length&&<div className="recent-empty"><PanelsTopLeft size={28}/><span>暂无后台应用</span></div>}
 </div>
 {ghost&&<div ref={ghostHost} aria-hidden="true" className="recent-drag-ghost"
   data-releasing={flying?true:undefined} style={{left:ghost.left,top:ghost.top,width:ghost.width,height:ghost.height}}/>}
 <button type="button" className="recent-clear" aria-label="清除全部后台" onClick={onClear}><X size={22}/></button>
 </div>;
}

/** Deliberately offset from OS navigation; a tap goes Home, a direct upward drag opens recents. */
export function DesktopHomeBar({onHome,onRecents,lift=0}:{onHome:()=>void;onRecents:()=>void;lift?:number}){
 const pointer=useRef<{id:number;x:number;y:number;moved:boolean}|null>(null);
 const [pressed,setPressed]=useState(false),[keyboard,setKeyboard]=useState(false);
 const reset=()=>{pointer.current=null;setPressed(false);};
 useEffect(()=>{const viewport=window.visualViewport;const update=()=>{const el=document.activeElement;const editing=el instanceof HTMLElement&&el.matches("input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]");setKeyboard(!!editing&&!!viewport&&window.innerHeight-viewport.height>100);};viewport?.addEventListener("resize",update);document.addEventListener("focusin",update);document.addEventListener("focusout",update);return()=>{viewport?.removeEventListener("resize",update);document.removeEventListener("focusin",update);document.removeEventListener("focusout",update);};},[]);
 if(keyboard)return null;
 return <button type="button" className="desktop-home-bar" data-pressed={pressed?"true":undefined} style={{bottom:`max(0px, calc(env(safe-area-inset-bottom, 0px) - 4px + ${lift}px))`}} aria-label="轻点返回桌面，直接上滑打开后台"
 onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};setPressed(true);}}
 onPointerMove={e=>{const p=pointer.current;if(!p||p.id!==e.pointerId)return;if(Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)p.moved=true;}}
 onPointerUp={e=>{e.stopPropagation();const p=pointer.current;if(!p||p.id!==e.pointerId)return;const recents=p.y-e.clientY>35&&Math.abs(e.clientX-p.x)<Math.abs(e.clientY-p.y);const tap=!p.moved&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=10;reset();if(recents)onRecents();else if(tap)onHome();}}
 onPointerCancel={reset} onLostPointerCapture={reset} onClick={e=>{e.stopPropagation();if(e.detail===0)onHome();}}><span/></button>;
}
