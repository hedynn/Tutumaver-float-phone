"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BatteryFull, Signal, Wifi } from "lucide-react";
import { SessionCustomCSS } from "@/components/ui/session-custom-css";
import { loadChatAppSettings, resolveChatBackgroundImage, type ChatSession } from "@/lib/chat-storage";

const positionKey = "story-phone-position";
type Point = { x: number; y: number };
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function PhoneLauncher({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  const suppress = useRef(false);
  useLayoutEffect(() => {
    const button = ref.current!;
    const parent = button.parentElement!;
    let position: Point | undefined;
    try {
      const saved = JSON.parse(localStorage.getItem(positionKey) || "null");
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
    } catch {}
    const header = parent.querySelector(".story-header");
    const composer = parent.querySelector(".story-composer");
    function bounds() {
      const box = parent.getBoundingClientRect();
      const top = (header?.getBoundingClientRect().bottom ?? box.top) - box.top + 8;
      const bottom = (composer?.getBoundingClientRect().top ?? box.bottom) - box.top - 8;
      return {top, width: Math.max(1, box.width - button.offsetWidth - 16), height: Math.max(1, bottom - top - button.offsetHeight)};
    }
    function place() {
      if (!position) return;
      const {top,width,height} = bounds();
      button.style.left = 8 + width * clamp(position.x) + "px";
      button.style.top = top + height * clamp(position.y) + "px";
      button.style.bottom = button.style.right = "auto";
    }
    const observer = new ResizeObserver(place);
    for (const el of [parent,header,composer]) if (el) observer.observe(el);
    place();
    let press: {id:number; x:number; y:number; left:number; top:number} | undefined;
    let timer: number;
    button.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return;
      suppress.current = false;
      const box = button.getBoundingClientRect(), base = parent.getBoundingClientRect();
      press = {id:e.pointerId,x:e.clientX,y:e.clientY,left:box.left-base.left,top:box.top-base.top};
      button.setPointerCapture(e.pointerId);
      timer = window.setTimeout(() => {
        suppress.current = true;
        button.dataset.dragging = "true";
      }, 300);
    };
    button.onpointermove = e => {
      if (!press || e.pointerId !== press.id) return;
      const dx=e.clientX-press.x, dy=e.clientY-press.y;
      if (!button.dataset.dragging) {
        if (Math.hypot(dx,dy)>9) { clearTimeout(timer); suppress.current=true; }
        return;
      }
      const {top,width,height}=bounds();
      position={x:clamp((press.left+dx-8)/width), y:clamp((press.top+dy-top)/height)};
      place();
    };
    button.onlostpointercapture = button.onpointerup = button.onpointercancel = e => {
      if (press?.id !== e.pointerId) return;
      clearTimeout(timer);
      press = undefined;
      if (button.dataset.dragging && position) {
        try { localStorage.setItem(positionKey, JSON.stringify(position)); } catch {}
      }
      delete button.dataset.dragging;
    };
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      button.onpointerdown = button.onpointermove = button.onpointerup = button.onpointercancel = button.onlostpointercapture = null;
    };
  }, []);
  return <button ref={ref} type="button" className="story-floating-phone-ball" aria-label="打开悬浮小手机" title="轻点打开，长按拖动"
    onContextMenu={e=>e.preventDefault()} onClick={e=>{ if (!suppress.current || e.detail === 0) onOpen(); }}>{children}</button>;
}

export function PhoneOverlay({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const overlay = ref.current;
    const viewport = window.visualViewport;
    const phone = overlay?.querySelector<HTMLElement>(".story-mini-phone");
    if (!overlay || !phone || !viewport) return;

    let restingWidth = phone.offsetWidth;
    let restingHeight = Math.max(window.innerHeight, viewport.height);
    let keyboardVisible = false;
    let dockOffset = 0;
    let frame = 0;
    const setDockOffset = (offset: number) => {
      if (dockOffset === offset) return;
      dockOffset = offset;
      if (offset > 0) overlay.style.setProperty("--story-phone-keyboard-offset", "0 " + offset + "px");
      else overlay.style.removeProperty("--story-phone-keyboard-offset");
    };
    const update = () => {
      frame = 0;
      const composerFocused = Boolean(overlay.querySelector(".story-mini-phone-composer :is(textarea, input):focus"));
      const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
      keyboardVisible = (composerFocused || keyboardVisible)
        && Math.max(restingHeight, layoutHeight) - viewport.height > 80;
      if (!keyboardVisible) {
        if (!composerFocused) restingHeight = Math.max(window.innerHeight, viewport.height);
        overlay.style.removeProperty("--story-phone-resting-width");
        setDockOffset(0);
        if (!composerFocused) restingWidth = phone.offsetWidth;
        return;
      }

      if (restingWidth > 0) overlay.style.setProperty("--story-phone-resting-width", restingWidth + "px");

      // Safari already lifts the focused composer. Close only the extra gap it
      // leaves below the phone; never lift again, or resize the phone to fit.
      if (Math.abs(viewport.scale - 1) > 0.05) {
        setDockOffset(0);
        return;
      }
      const bounds = phone.getBoundingClientRect();
      const scale = bounds.width / (phone.offsetWidth || 1) || 1;
      const unshiftedBottom = bounds.bottom - dockOffset * scale;
      const visibleBottom = Math.min(overlay.getBoundingClientRect().bottom, viewport.offsetTop + viewport.height);
      const gap = (visibleBottom - unshiftedBottom) / scale - 12;
      setDockOffset(Number.isFinite(gap) ? Math.floor(Math.max(0, Math.min(128, gap))) : 0);
    };
    const refresh = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    viewport.addEventListener("resize", refresh);
    viewport.addEventListener("scroll", refresh);
    window.addEventListener("resize", refresh);
    overlay.addEventListener("focusin", refresh);
    overlay.addEventListener("focusout", refresh);
    return () => {
      window.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", refresh);
      viewport.removeEventListener("scroll", refresh);
      window.removeEventListener("resize", refresh);
      overlay.removeEventListener("focusin", refresh);
      overlay.removeEventListener("focusout", refresh);
    };
  }, []);

  return <div ref={ref} className="story-mini-phone-overlay" onClick={onClose}>{children}</div>;
}

export function PhoneStatus() {
  const clock = () => new Date().toTimeString().slice(0,5);
  const [time,setTime] = useState(clock);
  useEffect(() => {
    const timer = window.setInterval(()=>setTime(clock()), 10000);
    return ()=>clearInterval(timer);
  }, []);
  return <div className="story-phone-status" aria-hidden="true"><span>{time}</span><i/><span><Signal size={11}/><Wifi size={11}/><BatteryFull size={14}/></span></div>;
}

export function PhoneSkin({session}: {session: ChatSession | null}) {
  const background = resolveChatBackgroundImage(session);
  const [image,setImage] = useState("");
  useEffect(()=>{
    let active = true;
    if (!background || /^(data:|https?:)/i.test(background)) setImage(background);
    else {
      setImage("");
      import("@/lib/chat-asset-storage").then(m=>m.getChatImageFromIndexedDB(background))
        .then(url=>{if(active) setImage(url || "");}).catch(()=>{});
    }
    return ()=>{ active=false; };
  },[background]);
  const global = loadChatAppSettings().globalChatCustomCSS;
  return <>
    {image && <img className="story-phone-wallpaper" src={image} alt="" />}
    {global && <SessionCustomCSS css={global} scope=".story-phone-room"/>}
    {session?.customCSS && <SessionCustomCSS css={session.customCSS} scope=".story-phone-room"/>}
  </>;
}
