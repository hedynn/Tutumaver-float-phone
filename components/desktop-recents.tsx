"use client";
import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent as ReactPointerEvent,type ReactNode} from "react";
export type RecentPreview={node:HTMLElement;width:number;scrolls:Array<{node:HTMLElement;top:number;left:number}>};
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
 let count=0;
 let images=0;
 const scrolls:RecentPreview["scrolls"]=[];
 function intersects(bounds:DOMRect,rect:DOMRect){
  return rect.width>0&&rect.height>0&&rect.right>bounds.left&&rect.left<bounds.right&&rect.bottom>bounds.top&&rect.top<bounds.bottom;
 }
 function copy(source:Node):Node|null{
  if(source.nodeType===3)return source.cloneNode(false);
  if(!(source instanceof Element))return null;
  if(source.matches("source,[role=dialog],.modal-overlay,[data-ui=multi-select],.chat-multi-select-check,.desktop-home-bar,.desktop-recents"))return null;
  const st=getComputedStyle(source);
  if(st.display==="none"||st.visibility==="hidden")return null;
  if(++count>900)throw Error("preview limit");
  if(OMIT.has(source.tagName)||source instanceof HTMLInputElement||source instanceof HTMLTextAreaElement){
   const placeholder=document.createElement("div");placeholder.style.cssText=`width:${(source as HTMLElement).offsetWidth||0}px;height:${(source as HTMLElement).offsetHeight||0}px;background:rgba(127,127,127,.12);border-radius:${st.borderRadius};flex:none`;return placeholder;
  }
  const isImage=source instanceof HTMLImageElement;
  const imageURL=isImage&&source.complete&&source.naturalWidth>0&&images<24&&intersects(bounds,source.getBoundingClientRect())?(source.currentSrc||source.src):"";
  // A preview should never initiate a request for an off-screen or unloaded photo.
  const clone=isImage?document.createElement(imageURL?"img":"span"):source.cloneNode(false) as HTMLElement;
  for(const attr of Array.from(clone.attributes))if(/^on/i.test(attr.name)||["id","autofocus","contenteditable","href","srcdoc","tabindex"].includes(attr.name))clone.removeAttribute(attr.name);
  clone.setAttribute("data-recent-frozen","");
  clone.setAttribute("style",snapshotStyle(st)+"animation:none!important;transition:none!important;pointer-events:none!important;");
  if(imageURL){
   images++;
   clone.setAttribute("decoding","async");
   clone.setAttribute("src",imageURL);
  }else if(isImage&&st.display==="inline"){
   clone.style.setProperty("display","inline-block","important");
  }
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
 try{const node=copy(workspace) as HTMLElement;if(!node)return;for(const [prop,value] of Object.entries({margin:"0",position:"relative",width:workspace.offsetWidth+"px",height:workspace.offsetHeight+"px",overflow:"hidden",transform:"none",flex:"none"}))node.style.setProperty(prop,value,"important");return{node,width:workspace.offsetWidth,scrolls};}catch{return undefined;}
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
type RecentGesture = {
 pointer: number;
 x: number;
 y: number;
 scale: number;
 step: number;
 origin: number;
 lastX: number;
 lastTime: number;
 speed: number;
 index: number;
 axis: "horizontal" | "vertical" | null;
};

// A touch can produce a click after the pointer-up handler has unmounted the overlay.
function consumeReleasedTap(){
 const expiry=window.setTimeout(clear,500);
 function clear(){
  window.clearTimeout(expiry);
  window.removeEventListener("click",consume,true);
  window.removeEventListener("pointerdown",clear,true);
 }
 function consume(event:MouseEvent){
  if(event.detail===0)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  clear();
 }
 window.addEventListener("click",consume,true);
 window.addEventListener("pointerdown",clear,{capture:true,once:true});
}

export function DesktopRecents({apps,backgroundStyle,onOpen,onRemove,onClose,renderIcon,label}:{
 apps:RecentApp[];
 backgroundStyle?:CSSProperties;
 onOpen:(app:RecentApp)=>void;
 onRemove:(id:string)=>void;
 onClose:()=>void;
 renderIcon:(id:string)=>ReactNode;
 label:(id:string)=>string;
}){
 const stage=useRef<HTMLDivElement>(null);
 const slots=useRef<HTMLElement[]>([]);
 const focusedId=useRef<string|undefined>(undefined);
 const index=useRef(0);
 const position=useRef(0);
 const frame=useRef(0);
 const pendingPosition=useRef(0);
 const frontSlot=useRef<HTMLElement|undefined>(undefined);
 const geometry=useRef({width:0,card:0});
 const gesture=useRef<RecentGesture|null>(null);
 const dismissal=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const appOrder=apps.map(app=>app.id).join("\0");

 function clamp(next:number){
  return Math.max(0,Math.min(slots.current.length-1,next));
 }

 function paint(next:number){
  position.current=next;
  const {width,card}=geometry.current;
  slots.current.forEach((slot,slotIndex)=>{
   const distance=next-slotIndex;
   const behind=Math.max(0,-distance);
   // Leave part of each neighboring card underneath throughout the swipe.
   const x=Math.max(0,distance)*(card*.78)-behind*width*.16;
   const y=Math.min(22,behind*11);
   const scale=Math.max(.82,1-behind*.075);
   slot.style.transform=`translate3d(calc(-50% + ${x}px),${y}px,0) scale(${scale})`;
  });
  const front=slots.current[Math.round(clamp(next))];
  if(front!==frontSlot.current){
   frontSlot.current?.removeAttribute("data-front");
   front?.setAttribute("data-front","");
   frontSlot.current=front;
  }
 }

 function queueDrag(next:number){
  pendingPosition.current=next;
  if(frame.current)return;
  frame.current=window.requestAnimationFrame(()=>{
   frame.current=0;
   paint(pendingPosition.current);
  });
 }

 function stopAnimation(){
  if(frame.current)window.cancelAnimationFrame(frame.current);
  frame.current=0;
 }

 function focus(next:number,animate=false){
  stopAnimation();
  const target=clamp(next);
  const from=position.current;
  index.current=target;
  focusedId.current=slots.current[target]?.dataset.recentId;
  if(!animate||Math.abs(from-target)<.001||window.matchMedia("(prefers-reduced-motion: reduce)").matches){
   paint(target);
   return;
  }
  const duration=Math.min(300,190+Math.abs(from-target)*85);
  const started=window.performance.now();
  function settle(now:number){
   const progress=Math.min(1,(now-started)/duration);
   paint(target+(from-target)*(1-progress)**3);
   frame.current=progress<1?window.requestAnimationFrame(settle):0;
  }
  frame.current=window.requestAnimationFrame(settle);
 }

 useLayoutEffect(()=>{
  const strip=stage.current;
  if(!strip)return;
  const cards=Array.from(strip.querySelectorAll<HTMLElement>(".recent-slot"));
  slots.current=cards;
  const resize=()=>{
   const width=strip.clientWidth;
   const card=cards[0]?.offsetWidth??0;
   if(width===geometry.current.width&&card===geometry.current.card)return;
   geometry.current={width,card};
   paint(position.current);
  };
  resize();
  const saved=cards.findIndex(slot=>slot.dataset.recentId===focusedId.current);
  focus(saved<0?index.current:saved);
  const observer=new ResizeObserver(resize);
  observer.observe(strip);
  if(cards[0])observer.observe(cards[0]);
  return()=>observer.disconnect();
 },[appOrder]);
 useLayoutEffect(()=>()=>{stopAnimation();clearTimeout(dismissal.current);},[]);

 function start(event:ReactPointerEvent<HTMLDivElement>){
  if(event.button!==0||gesture.current||dismissal.current)return;
  const target=event.currentTarget;
  const width=target.clientWidth;
  if(!width)return;
  event.stopPropagation();
  stopAnimation();
  const card=(event.target as Element).closest<HTMLElement>(".recent-slot");
  gesture.current={
   pointer:event.pointerId,x:event.clientX,y:event.clientY,
   scale:width/target.getBoundingClientRect().width||1,
   step:width*.64,origin:position.current,lastX:0,lastTime:event.timeStamp,speed:0,
   index:card?slots.current.indexOf(card):-1,axis:null,
  };
  target.setPointerCapture(event.pointerId);
 }

 function move(event:ReactPointerEvent<HTMLDivElement>){
  const drag=gesture.current;
  if(!drag||drag.pointer!==event.pointerId)return;
  event.stopPropagation();
  const x=(event.clientX-drag.x)*drag.scale;
  const y=(event.clientY-drag.y)*drag.scale;
  if(!drag.axis&&Math.hypot(x,y)>7){
   drag.axis=Math.abs(y)>Math.abs(x)? "vertical":"horizontal";
   event.currentTarget.dataset.dragging="";
  }
  if(drag.axis==="horizontal"){
   const elapsed=event.timeStamp-drag.lastTime;
   if(elapsed>=8){
    drag.speed=.3*drag.speed+.7*(x-drag.lastX)/elapsed;
    drag.lastX=x;
    drag.lastTime=event.timeStamp;
   }
   const next=drag.origin+x/drag.step;
   const bounded=clamp(next);
   queueDrag(bounded+(next-bounded)*.19);
  }else if(drag.axis==="vertical"&&drag.index>=0){
   const slot=slots.current[drag.index];
   const card=slot.firstElementChild as HTMLElement;
   slot.dataset.lifting="";
   card.style.transform=`translate3d(0,${Math.min(0,y)}px,0)`;
  }
 }

 function finish(event:ReactPointerEvent<HTMLDivElement>,cancelled=false){
  const drag=gesture.current;
  if(!drag||drag.pointer!==event.pointerId)return;
  event.stopPropagation();
  gesture.current=null;
  delete event.currentTarget.dataset.dragging;
  const x=(event.clientX-drag.x)*drag.scale;
  const y=(event.clientY-drag.y)*drag.scale;
  if(drag.axis==="horizontal"){
   const coast=event.timeStamp-drag.lastTime<85?Math.max(-drag.step*.35,Math.min(drag.step*.35,drag.speed*115)):0;
   const origin=clamp(drag.origin);
   const base=Math.round(origin);
   const travel=(origin-base)+(Math.abs(x)<18?0:(x+coast)/drag.step);
   const delta=Math.sign(travel)*Math.floor(Math.abs(travel)+.58);
   focus(base+(cancelled?0:delta),true);
  }else if(drag.axis==="vertical"&&drag.index>=0){
   const slot=slots.current[drag.index];
   const card=slot.firstElementChild as HTMLElement;
   if(!cancelled&&y < -64){
    const id=slot.dataset.recentId;
    const next=index.current===drag.index?(slots.current[drag.index+1]??slots.current[drag.index-1]):slots.current[index.current];
    card.style.transform=`translate3d(0,-${event.currentTarget.clientHeight+140}px,0)`;
    dismissal.current=setTimeout(()=>{
     dismissal.current=undefined;
     focusedId.current=next?.dataset.recentId;
     if(id)onRemove(id);
    },window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?0:230);
   }else{
    card.style.transform="";
    if(window.matchMedia("(prefers-reduced-motion: reduce)").matches||y>=0)delete slot.dataset.lifting;
   }
   focus(Math.round(position.current),true);
  }else if(!cancelled&&!drag.axis){
   consumeReleasedTap();
   const app=apps[drag.index];
   if(app)onOpen(app);else onClose();
  }else{
   focus(Math.round(position.current),true);
  }
 }

 return <div className="desktop-recents" aria-label="多任务后台" onClick={e=>{if(e.target===e.currentTarget){e.stopPropagation();onClose();}}}>
  <div className="recent-desktop-backdrop" aria-hidden="true"><div className="recent-desktop-wallpaper" style={{...backgroundStyle,filter:undefined}}/></div>
  <div ref={stage} className="recent-strip" tabIndex={0} aria-label="左右滑动切换后台应用"
   onPointerDown={start} onPointerMove={move} onPointerUp={e=>finish(e)}
   onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>finish(e,true)}
   onKeyDown={e=>{
    if(e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;
    e.preventDefault();
    focus(index.current+(e.key==="ArrowLeft"?1:-1),true);
   }}>
   {apps.map((app,slotIndex)=>(
    <div className="recent-slot" key={app.id} data-recent-id={app.id} style={{zIndex:apps.length-slotIndex}}
     onTransitionEnd={e=>{if(e.propertyName==="transform"&&e.target===e.currentTarget.firstElementChild&&!dismissal.current)delete e.currentTarget.dataset.lifting;}}>
     <div className="recent-card">
      <div className="recent-title">{renderIcon(app.id)}<span>{label(app.id)}</span></div>
      <button type="button" className="recent-shot phone-screen-thumbnail" aria-label={`打开${label(app.id)}`}
       onClick={e=>{if(e.detail===0&&!dismissal.current){e.stopPropagation();onOpen(app);}}}>
       {app.preview?<Preview preview={app.preview}/>:<div className="recent-placeholder">{renderIcon(app.id)}<span>{label(app.id)}</span></div>}
      </button>
     </div>
    </div>
   ))}
  </div>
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
