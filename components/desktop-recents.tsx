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
 appearance -webkit-appearance accent-color
 fill fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray
 -webkit-line-clamp -webkit-box-orient
`.trim().split(/\s+/);

function snapshotStyle(style: CSSStyleDeclaration) {
 return SNAPSHOT_PROPS.map(property => {
  const value=style.getPropertyValue(property);
  return value?`${property}:${value}!important;`:"";
 }).join("");
}

let previewIconId=0;
// Bundled glass SVGs use local gradient and mask IDs. Keep each thumbnail
// independent from both the live screen and other cards showing the same icon.
function copyGlassIcon(source:SVGSVGElement){
 const icon=source.cloneNode(true) as SVGSVGElement;
 const prefix="recent-icon-"+(++previewIconId)+"-";
 for(const part of icon.querySelectorAll("[id]"))part.id=prefix+part.id;
 for(const part of icon.querySelectorAll("[fill],[stroke],[mask],[filter],[clip-path],[href]")){
  for(const attr of Array.from(part.attributes)){
   if(attr.localName==="href"&&attr.value.startsWith("#"))attr.value="#"+prefix+attr.value.slice(1);
   else if(attr.value.includes("url(#"))attr.value=attr.value.replaceAll("url(#","url(#"+prefix);
  }
 }
 return icon;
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
  if(source instanceof SVGSVGElement&&source.parentElement?.classList.contains("glass-icon"))return copyGlassIcon(source);
  const control=source instanceof HTMLInputElement&&["range","checkbox","radio"].includes(source.type);
  if(OMIT.has(source.tagName)||(source instanceof HTMLInputElement&&!control)||source instanceof HTMLTextAreaElement||source.matches('[contenteditable="true"]')){
   const placeholder=document.createElement("div");placeholder.style.cssText=`width:${(source as HTMLElement).offsetWidth||0}px;height:${(source as HTMLElement).offsetHeight||0}px;background:rgba(127,127,127,.12);border-radius:${st.borderRadius};flex:none`;return placeholder;
  }
  const isImage=source instanceof HTMLImageElement;
  const imageURL=isImage&&source.complete&&source.naturalWidth>0&&images<24&&intersects(bounds,source.getBoundingClientRect())?(source.currentSrc||source.src):"";
  // A preview should never initiate a request for an off-screen or unloaded photo.
  const clone=isImage?document.createElement(imageURL?"img":"span"):source.cloneNode(false) as HTMLElement;
  for(const attr of Array.from(clone.attributes))if(/^on/i.test(attr.name)||["id","autofocus","contenteditable","href","srcdoc","tabindex"].includes(attr.name))clone.removeAttribute(attr.name);
  clone.setAttribute("data-recent-frozen","");
  clone.setAttribute("style",snapshotStyle(st)+"animation:none!important;transition:none!important;pointer-events:none!important;");
  if(control&&clone instanceof HTMLInputElement){
   clone.removeAttribute("name");
   clone.removeAttribute("form");
   clone.tabIndex=-1;
   if(source.type==="range")clone.value=source.value;
   else {clone.removeAttribute("value");clone.checked=source.checked;}
  }
  // A frozen header has no backdrop blur. Cover scrolled text behind the title.
  if(source.matches(".page-shell > .page-header")&&[st.backdropFilter,st.getPropertyValue("-webkit-backdrop-filter")].some(v=>v&&v!=="none")){
   clone.style.setProperty("background-color",st.getPropertyValue("--c-header-bg").trim()||st.getPropertyValue("--c-page-body-bg").trim()||"#fff","important");
  }
  if(imageURL){
   images++;
   clone.setAttribute("decoding","async");
   clone.setAttribute("src",imageURL);
  }else if(isImage&&st.display==="inline"){
   clone.style.setProperty("display","inline-block","important");
  }
  // Preserve generated content order, including the iOS chat list bottom spacer.
  let after:HTMLSpanElement|undefined;
  if(!control)for(const pseudo of ["::before","::after"]){
   const ps=getComputedStyle(source,pseudo);
   if(!ps.content||["none","normal"].includes(ps.content)||!(clone instanceof HTMLElement))continue;
   const span=document.createElement("span");span.style.cssText=snapshotStyle(ps);
   if(/^["']/.test(ps.content))span.textContent=ps.content.slice(1,-1);
   if(pseudo==="::before")clone.append(span);else after=span;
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
  if(after)clone.append(after);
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
 return <div ref={ref} className="recent-preview" aria-hidden="true" inert/>;
}
type RecentGesture = {
 pointer: number;
 x: number;
 y: number;
 scale: number;
 slot: HTMLElement | null;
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

// Round the change of slope where a card moves between the stack and the foreground.
// At a snap point the card still ends up in its original position.
function easeCardDistance(distance:number,slopeAtCenter:number){
 const blend=.28;
 if(distance>=blend)return distance;
 const t=distance/blend;
 return distance*(1+(slopeAtCenter-1)*(1-t)**2);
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
 const frontSlot=useRef<HTMLElement|undefined>(undefined);
 const gesture=useRef<RecentGesture|null>(null);
 const dismissal=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const geometry=useRef({width:0,card:0,step:0});
 const lastPosition=useRef<number|undefined>(undefined);
 const appOrder=apps.map(app=>app.id).join("\0");

 // The rail owns inertia. Only update transforms for cards near the viewport.
 function syncCards(){
  const strip=stage.current;
  const cards=slots.current;
  if(!strip||cards.length===0)return;
  const {width,card,step}=geometry.current;
  const position=step>0?Math.max(0,Math.min(cards.length-1,strip.scrollLeft/step)):0;
  const previous=lastPosition.current;
  if(position===previous)return;
  lastPosition.current=position;
  const front=cards[Math.round(position)];
  if(front!==frontSlot.current||!front.hasAttribute("data-front")){
   frontSlot.current?.removeAttribute("data-front");
   front.setAttribute("data-front","");
   frontSlot.current=front;
  }
  const leftStep=width*.16;
  const rightStep=card*.78;
  if(!leftStep||!rightStep)return;
  const handoffSpeed=2*leftStep*rightStep/(leftStep+rightStep);
  const paintDistance=(width+card)/2+40;
  const first=previous===undefined?0:Math.max(0,Math.floor(Math.min(previous,position)-paintDistance/leftStep));
  const last=previous===undefined?cards.length-1:Math.min(cards.length-1,Math.ceil(Math.max(previous,position)+paintDistance/rightStep));
  for(let i=first;i<=last;i++){
   const distance=i-position;
   const x=distance>=0
    ? easeCardDistance(distance,handoffSpeed/rightStep)*rightStep
    : -easeCardDistance(-distance,handoffSpeed/leftStep)*leftStep;
   const behind=easeCardDistance(Math.max(0,-distance),0);
   const y=Math.min(22,behind*11);
   const scale=Math.max(.82,1-behind*.075);
   cards[i].style.transform=`translate3d(${x-card/2}px,${y}px,0) scale(${scale})`;
  }
 }

 function centerSlot(slot:HTMLElement,behavior:ScrollBehavior="instant"){
  const strip=stage.current;
  if(!strip)return;
  const left=slots.current.indexOf(slot)*geometry.current.step;
  if(behavior==="instant"){
   strip.scrollLeft=left;
   syncCards();
  }else strip.scrollTo({left,behavior});
 }

 useLayoutEffect(()=>{
  const strip=stage.current;
  if(!strip)return;
  const previous=frontSlot.current?.dataset.recentId;
  const cards=Array.from(strip.querySelectorAll<HTMLElement>(".recent-slot"));
  slots.current=cards;
  const measure=(preferred?:HTMLElement)=>{
   const width=strip.clientWidth;
   const card=cards[0]?.offsetWidth??0;
   const step=cards.length>1?(strip.scrollWidth-width)/(cards.length-1):0;
   const old=geometry.current;
   if(!preferred&&width===old.width&&card===old.card&&step===old.step)return;
   geometry.current={width,card,step};
   lastPosition.current=undefined;
   const front=preferred??frontSlot.current;
   if(front)centerSlot(front);
  };
  measure(cards.find(slot=>slot.dataset.recentId===previous)??cards.at(-1));
  const observer=new ResizeObserver(()=>measure());
  observer.observe(strip);
  if(cards[0])observer.observe(cards[0]);
  // Native scroll events are already synchronized with rendering. Avoid a second frame of latency.
  strip.addEventListener("scroll",syncCards,{passive:true});
  return()=>{
   observer.disconnect();
   strip.removeEventListener("scroll",syncCards);
  };
 },[appOrder]);
 useLayoutEffect(()=>()=>clearTimeout(dismissal.current),[]);

 function start(event:ReactPointerEvent<HTMLDivElement>){
  if(event.button!==0||gesture.current||dismissal.current)return;
  const strip=event.currentTarget;
  const width=strip.clientWidth;
  if(!width)return;
  event.stopPropagation();
  gesture.current={
   pointer:event.pointerId,x:event.clientX,y:event.clientY,
   scale:width/strip.getBoundingClientRect().width||1,
   slot:(event.target as Element).closest<HTMLElement>(".recent-slot"),axis:null,
  };
 }

 function move(event:ReactPointerEvent<HTMLDivElement>){
  const drag=gesture.current;
  if(!drag||drag.pointer!==event.pointerId)return;
  event.stopPropagation();
  const x=(event.clientX-drag.x)*drag.scale;
  const y=(event.clientY-drag.y)*drag.scale;
  if(!drag.axis&&Math.hypot(x,y)>7){
   drag.axis=Math.abs(y)>Math.abs(x)?"vertical":"horizontal";
   if(drag.axis==="vertical"&&drag.slot)event.currentTarget.setPointerCapture(event.pointerId);
  }
  if(drag.axis==="vertical"&&drag.slot){
   const card=drag.slot.firstElementChild as HTMLElement;
   drag.slot.dataset.lifting="";
   card.style.transform=`translate3d(0,${Math.min(0,y)}px,0)`;
  }
 }

 function finish(event:ReactPointerEvent<HTMLDivElement>,cancelled=false){
  const drag=gesture.current;
  if(!drag||drag.pointer!==event.pointerId)return;
  event.stopPropagation();
  gesture.current=null;
  const slot=drag.slot;
  const y=(event.clientY-drag.y)*drag.scale;
  if(drag.axis==="vertical"&&slot){
   const card=slot.firstElementChild as HTMLElement;
   const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
   slot.dataset.releasing="";
   if(!cancelled&&y < -64){
    const id=slot.dataset.recentId;
    const i=slots.current.indexOf(slot);
    const next=frontSlot.current===slot?(slots.current[i-1]??slots.current[i+1]):frontSlot.current;
    const stageHeight=slot.parentElement?.clientHeight??event.currentTarget.clientHeight;
    card.style.transform=`translate3d(0,-${stageHeight+140}px,0)`;
    dismissal.current=setTimeout(()=>{
     dismissal.current=undefined;
     frontSlot.current=next;
     if(id)onRemove(id);
    },reduced?0:230);
   }else{
    const lifted=card.style.transform!=="translate3d(0,0px,0)";
    card.style.transform="";
    if(reduced||!lifted){delete slot.dataset.lifting;delete slot.dataset.releasing;}
   }
  }else if(!cancelled&&!drag.axis&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<=7){
   consumeReleasedTap();
   const app=apps.find(item=>item.id===slot?.dataset.recentId);
   if(app)onOpen(app);else onClose();
  }
 }

 return <div className="desktop-recents" aria-label="多任务后台" onClick={e=>{if(e.target===e.currentTarget){e.stopPropagation();onClose();}}}>
  <div className="recent-desktop-backdrop" aria-hidden="true"><div className="recent-desktop-wallpaper" style={{...backgroundStyle,filter:undefined}}/></div>
  <div ref={stage} className="recent-strip" tabIndex={0} aria-label="左右滑动切换后台应用"
   onPointerDown={start} onPointerMove={move} onPointerUp={e=>finish(e)}
   onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>{if(e.target===e.currentTarget)finish(e,true);}}
   onKeyDown={e=>{
    if(e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;
    e.preventDefault();
    const i=slots.current.findIndex(slot=>slot===frontSlot.current);
    const next=slots.current[i+(e.key==="ArrowLeft"?-1:1)];
    if(next)centerSlot(next,window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth");
   }}>
   <div className="recent-track" style={{"--recent-spaces":Math.max(0,apps.length-1)} as CSSProperties}>
    {apps.map((app,i)=><span key={app.id} className="recent-snap-point" aria-hidden="true" style={{"--recent-index":i} as CSSProperties}/>)}
    <div className="recent-stage">
     {apps.slice().reverse().map((app,slotIndex)=>(
      <div className="recent-slot" key={app.id} data-recent-id={app.id} style={{zIndex:slotIndex+1}}
       onTransitionEnd={e=>{
        if(e.propertyName!=="transform"||e.target!==e.currentTarget.firstElementChild||dismissal.current)return;
        delete e.currentTarget.dataset.lifting;
        delete e.currentTarget.dataset.releasing;
       }}>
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
   </div>
  </div>
 </div>;
}

/** Deliberately offset from OS navigation; a tap goes Home, a direct upward drag opens recents. */
export function DesktopHomeBar({onHome,onRecents,lift=0,width=92}:{onHome:()=>void;onRecents:()=>void;lift?:number;width?:number}){
 const pointer=useRef<{id:number;x:number;y:number;moved:boolean}|null>(null);
 const [pressed,setPressed]=useState(false),[keyboard,setKeyboard]=useState(false);
 const reset=()=>{pointer.current=null;setPressed(false);};
 useEffect(()=>{const viewport=window.visualViewport;const update=()=>{const el=document.activeElement;const editing=el instanceof HTMLElement&&el.matches("input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]");setKeyboard(!!editing&&!!viewport&&window.innerHeight-viewport.height>100);};viewport?.addEventListener("resize",update);document.addEventListener("focusin",update);document.addEventListener("focusout",update);return()=>{viewport?.removeEventListener("resize",update);document.removeEventListener("focusin",update);document.removeEventListener("focusout",update);};},[]);
 if(keyboard)return null;
 return <button type="button" className="desktop-home-bar" data-pressed={pressed?"true":undefined} style={{width:width+34,bottom:`max(0px, calc(env(safe-area-inset-bottom, 0px) - 4px + ${lift}px))`}} aria-label="轻点返回桌面，直接上滑打开后台"
 onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};setPressed(true);}}
 onPointerMove={e=>{const p=pointer.current;if(!p||p.id!==e.pointerId)return;if(Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)p.moved=true;}}
 onPointerUp={e=>{e.stopPropagation();const p=pointer.current;if(!p||p.id!==e.pointerId)return;const recents=p.y-e.clientY>35&&Math.abs(e.clientX-p.x)<Math.abs(e.clientY-p.y);const tap=!p.moved&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=10;reset();if(recents)onRecents();else if(tap)onHome();}}
 onPointerCancel={reset} onLostPointerCapture={reset} onClick={e=>{e.stopPropagation();if(e.detail===0)onHome();}}><span style={{width}}/></button>;
}
