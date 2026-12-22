"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { CHAT_APP_SETTINGS_UPDATED_EVENT, loadChatAppSettings, loadChatSessions, type ChatSession, type ChatAppSettings } from "@/lib/chat-storage";

export type CallVisualKind="video"|"voice";
export type CallVisualSurface={color:string;text:string;opacity:number;radius:number;shadow:number;shadowColor:string};
export type CallVisualConfig={blur:number;backgroundOpacity:number;my:CallVisualSurface;other:CallVisualSurface;input:CallVisualSurface;buttons:{color:string;text:string;opacity:number};extra:CallVisualExtra};
// 从此前独立组件 v1.5.2 / v1.0.8 迁移的完整视觉参数。
export type CallVisualExtra=Record<string,string|number|boolean>;
const VIDEO_EXTRA_DEFAULTS:CallVisualExtra={"fitMode":"cover","position":"center","zoom":100,"brightness":100,"backgroundOpacity":100,"backgroundOverlay":"#000000","backgroundOverlayOpacity":0,"myColor":"#B9D9F2","otherColor":"#263746","systemColor":"#25313D","myText":"#172B3A","otherText":"#F3F6F8","systemText":"#F3F6F8","inputColor":"#18232D","inputText":"#F5F7FA","inputPlaceholder":"#AAB6C2","inputBorder":"#FFFFFF","inputSendColor":"#D8EAF7","inputSendText":"#172B3A","inputOpacity":88,"myOpacity":88,"otherOpacity":88,"systemOpacity":88,"inputSendOpacity":100,"borderOpacity":22,"bubbleRadius":17,"inputRadius":17,"blur":10,"inputBlur":10,"dialogBlur":10,"shadow":"soft","hideFloatingCallStatus":true,"hideCallToasts":true,"actionBg":"#202832","actionText":"#FFFFFF","actionOpacity":88,"acceptBg":"#35AA74","acceptOpacity":100,"hangupBg":"#FF512F","hangupOpacity":100,"dialogBackdrop":"#000000","dialogBackdropOpacity":62,"dialogBg":"#29252E","dialogBgOpacity":96,"dialogText":"#F3EEF7","dialogBorder":"#FFFFFF","dialogBorderOpacity":18,"dialogButtonBg":"#F0E8F1","dialogButtonOpacity":100,"dialogButtonText":"#24212A","dialogRadius":16};
const VOICE_EXTRA_DEFAULTS:CallVisualExtra={"hideFloatingCallStatus":true,"hideCallToasts":true,"screenOverlay":"#000000","screenOverlayOpacity":0,"screenImageOpacity":100,"screenFit":"cover","screenPosition":"center","screenZoom":100,"screenBrightness":100,"controlBg":"#29252E","controlText":"#F3EEF7","controlOpacity":88,"acceptBg":"#35AA74","acceptOpacity":100,"hangupBg":"#FF512F","hangupOpacity":100,"inactiveBg":"#FFFFFF","inactiveOpacity":6,"characterCardBg":"#252229","characterCardOpacity":93,"characterCardText":"#F4F1F6","userCardBg":"#252229","userCardOpacity":93,"userCardText":"#F4F1F6","cardBorder":"#FFFFFF","cardBorderOpacity":18,"cardRadius":22,"dialogBackdrop":"#000000","dialogBackdropOpacity":62,"dialogBg":"#29252E","dialogBgOpacity":96,"dialogText":"#F3EEF7","dialogBorder":"#FFFFFF","dialogBorderOpacity":18,"dialogRadius":16,"dialogButtonBg":"#F0E8F1","dialogButtonOpacity":100,"dialogButtonText":"#24212A","controlBorder":"#FFFFFF","controlBorderOpacity":0,"miscBorder":"#FFFFFF","miscBorderOpacity":18,"bubbleText":"#F3F6F8","bubbleRadius":16,"inputBg":"#18232D","inputText":"#F5F7FA","inputBorder":"#FFFFFF","inputBorderOpacity":22,"inputRadius":16,"inputOpacity":90,"speechBg":"#263746","speechText":"#F3F6F8","speechBackgroundOpacity":88,"speechOpacity":100,"assistantBubbleBg":"#263746","assistantBubbleText":"#F3F6F8","assistantBubbleOpacity":88,"assistantBubbleBorder":"#FFFFFF","assistantBubbleBorderOpacity":12,"assistantBubbleRadius":16,"userBubbleBg":"#263746","userBubbleText":"#F3F6F8","userBubbleOpacity":88,"userBubbleBorder":"#FFFFFF","userBubbleBorderOpacity":12,"userBubbleRadius":16,"settingsModalBg":"#29252E","settingsModalText":"#F3EEF7","settingsModalBorder":"#FFFFFF","settingsModalBorderOpacity":18,"settingsModalOpacity":96,"settingsModalRadius":16,"settingsModalButtonBg":"#F0E8F1","settingsModalButtonText":"#24212A","settingsModalButtonOpacity":100,"memberModalBg":"#29252E","memberModalText":"#F3EEF7","memberModalBorder":"#FFFFFF","memberModalBorderOpacity":18,"memberModalOpacity":96,"memberModalRadius":16,"memberModalButtonBg":"#F0E8F1","memberModalButtonText":"#24212A","memberModalButtonOpacity":100,"memberRowBorder":"#FFFFFF","memberRowBorderOpacity":12,"inputModalBg":"#29252E","inputModalText":"#F3EEF7","inputModalBorder":"#FFFFFF","inputModalBorderOpacity":18,"inputModalOpacity":96,"inputModalRadius":16,"inputModalButtonBg":"#D8EAF7","inputModalButtonText":"#172B3A","inputModalButtonOpacity":100,"inputBackdrop":"#000000","inputBackdropOpacity":62};
export function callVisualExtraDefaults(kind:CallVisualKind):CallVisualExtra{return {...(kind==="video"?VIDEO_EXTRA_DEFAULTS:VOICE_EXTRA_DEFAULTS)};}
function normalizeExtra(kind:CallVisualKind,raw:CallVisualExtra|undefined):CallVisualExtra{const defaults=callVisualExtraDefaults(kind),out:CallVisualExtra={};for(const [key,fallback] of Object.entries(defaults)){const value=raw?.[key] ?? (key.endsWith("Blur") ? raw?.blur : undefined);if(typeof fallback==="boolean")out[key]=typeof value==="boolean"?value:fallback;else if(typeof fallback==="number"){const n=Number(value);const max=key.toLowerCase().endsWith("blur")?24:key.toLowerCase().includes("zoom")||key.toLowerCase().includes("brightness")?180:key.toLowerCase().includes("radius")?36:100;out[key]=Number.isFinite(n)?Math.max(0,Math.min(max,n)):fallback;}else if(typeof fallback==="string"&&fallback.startsWith("#"))out[key]=color(value,fallback);else if(typeof fallback==="string"){const allowed=key==="fitMode"||key==="screenFit"?["cover","contain"]:key==="position"||key==="screenPosition"?["center","top","bottom","left","right"]:key==="shadow"?["none","soft","strong"]:[];out[key]=typeof value==="string"&&(!allowed.length||allowed.includes(value))?value:fallback;}}return out;}

export type CallVisualPreset={id:string;name:string;config:CallVisualConfig};
export type CallVisualGroup={enabled:boolean;config:CallVisualConfig;presets:CallVisualPreset[]};
export type CallVisualSettings=Partial<Record<CallVisualKind,CallVisualGroup>>;
const color=(v:unknown,f:string)=>typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v)?v:f;
const num=(v:unknown,f:number,max=100)=>typeof v==="number"&&Number.isFinite(v)?Math.min(max,Math.max(0,v)):f;
export function defaultCallVisual(kind:CallVisualKind):CallVisualConfig{
  const surface:CallVisualSurface=kind==="video"?{color:"#625d6a",text:"#ffffff",opacity:66,radius:16,shadow:25,shadowColor:"#000000"}:{color:"#252229",text:"#f5f4f6",opacity:93,radius:22,shadow:0,shadowColor:"#000000"};
  return {blur:kind==="video"?100:0,backgroundOpacity:100,extra:callVisualExtraDefaults(kind),my:{...surface},other:{...surface},input:{color:"#3b3744",text:"#ffffff",opacity:81,radius:25,shadow:0,shadowColor:"#000000"},buttons:{color:"#ffffff",text:"#ffffff",opacity:6}};
}
function surface(v:Partial<CallVisualSurface>|undefined,f:CallVisualSurface):CallVisualSurface{return {color:color(v?.color,f.color),text:color(v?.text,f.text),opacity:num(v?.opacity,f.opacity),radius:num(v?.radius,f.radius,36),shadow:num(v?.shadow,f.shadow),shadowColor:color(v?.shadowColor,f.shadowColor)};}
export function normalizeCallVisual(kind:CallVisualKind,v:Partial<CallVisualConfig>|undefined):CallVisualConfig{
  const f=defaultCallVisual(kind);
  const legacyExtra:CallVisualExtra=kind==="video"?{myColor:v?.my?.color||"#B9D9F2",myText:v?.my?.text||"#172B3A",myOpacity:v?.my?.opacity??88,otherColor:v?.other?.color||"#263746",otherText:v?.other?.text||"#F3F6F8",otherOpacity:v?.other?.opacity??88,inputColor:v?.input?.color||"#18232D",inputText:v?.input?.text||"#F5F7FA",inputOpacity:v?.input?.opacity??88,inputRadius:v?.input?.radius??17}: {characterCardBg:v?.other?.color||"#252229",characterCardText:v?.other?.text||"#F4F1F6",characterCardOpacity:v?.other?.opacity??93,userCardBg:v?.my?.color||"#252229",userCardText:v?.my?.text||"#F4F1F6",userCardOpacity:v?.my?.opacity??93,controlBg:v?.buttons?.color||"#29252E",controlText:v?.buttons?.text||"#F3EEF7",controlOpacity:v?.buttons?.opacity??88};
  return {blur:num(v?.blur,f.blur),backgroundOpacity:num(v?.backgroundOpacity,f.backgroundOpacity),extra:normalizeExtra(kind,{...legacyExtra,...(v?.extra||{})}),my:surface(v?.my,f.my),other:surface(v?.other,f.other),input:surface(v?.input,f.input),buttons:{color:color(v?.buttons?.color,f.buttons.color),text:color(v?.buttons?.text,f.buttons.text),opacity:num(v?.buttons?.opacity,f.buttons.opacity)}};
}
export function readCallVisual(kind:CallVisualKind, settings:ChatAppSettings=loadChatAppSettings()):CallVisualGroup{
  const raw=settings.callVisualAppearance?.[kind];
  return {enabled:raw?.enabled===true,config:normalizeCallVisual(kind,raw?.config),presets:Array.isArray(raw?.presets)?raw.presets.filter(p=>p&&typeof p.id==="string"&&typeof p.name==="string").map(p=>({...p,config:normalizeCallVisual(kind,p.config)})):[]};
}
function alpha(hex:string,opacity:number){return hex+Math.round(opacity*255/100).toString(16).padStart(2,"0");}
export function callVisualStyle(kind:CallVisualKind,group:CallVisualGroup):CSSProperties{
  if(!group.enabled)return {};
  const c=group.config,vars:Record<string,string>={"--cv-bg-opacity":String(c.backgroundOpacity/100),"--cv-bg-blur":(c.blur*.18)+"px","--cv-bg-brightness":String(kind==="video"?1-.43*c.blur/100:1),"--cv-bg-scale":String(1+.15*c.blur/100),"--cv-button-bg":alpha(c.buttons.color,c.buttons.opacity),"--cv-button-text":c.buttons.text};
  for(const key of ["my","other","input"] as const){const x=c[key];vars["--cv-"+key+"-bg"]=alpha(x.color,x.opacity);vars["--cv-"+key+"-text"]=x.text;vars["--cv-"+key+"-radius"]=x.radius+"px";vars["--cv-"+key+"-shadow"]=x.shadow===0?"none":"0 4px 16px "+alpha(x.shadowColor,x.shadow);}
  const e=c.extra||{}; const val=(k:string,f:any)=>e[k]??f; const rgba=(hex:any,opacity:any)=>{const h=String(hex||"#000000").replace("#","");const n=Math.max(0,Math.min(100,Number(opacity)||0))/100;return `rgba(${parseInt(h.slice(0,2),16)||0},${parseInt(h.slice(2,4),16)||0},${parseInt(h.slice(4,6),16)||0},${n})`;};
  if(kind==="video"){
    const map:Record<string,string>={fitMode:"bg-fit",position:"bg-position",zoom:"bg-zoom",backgroundOpacity:"bg-opacity",myColor:"mine-bg",otherColor:"other-bg",systemColor:"system-bg",myText:"mine-text",otherText:"other-text",systemText:"system-text",inputColor:"input-bg",inputText:"input-text",inputPlaceholder:"input-placeholder",inputBorder:"input-border",inputSendColor:"input-send-bg",inputSendText:"input-send-text",bubbleRadius:"bubble-radius",inputRadius:"input-radius",blur:"blur",inputBlur:"input-blur",dialogBlur:"dialog-blur",actionBg:"action-bg",actionText:"action-text",acceptBg:"accept-bg",hangupBg:"hangup-bg",dialogBackdrop:"dialog-backdrop",dialogBg:"dialog-bg",dialogText:"dialog-text",dialogBorder:"dialog-border",dialogButtonBg:"dialog-button-bg",dialogButtonText:"dialog-button-text",dialogRadius:"dialog-radius"};
    for(const [k,v] of Object.entries(map)){let x=val(k,(VIDEO_EXTRA_DEFAULTS as any)[k]); if(["zoom"].includes(k))x=String(Number(x)/100);  if(k.toLowerCase().endsWith("blur"))x=String(x)+"px"; if(k==="bubbleRadius"||k==="inputRadius"||k==="dialogRadius")x=String(x)+"px"; if(k==="backgroundOpacity")x=String(Number(x)/100); if(k==="myColor")x=rgba(x,val("myOpacity",88)); if(k==="otherColor")x=rgba(x,val("otherOpacity",88)); if(k==="systemColor")x=rgba(x,val("systemOpacity",88)); if(k==="inputColor")x=rgba(x,val("inputOpacity",88)); if(k==="inputBorder")x=rgba(x,val("borderOpacity",22)); if(k==="inputSendColor")x=rgba(x,val("inputSendOpacity",100)); if(k==="actionBg")x=rgba(x,val("actionOpacity",88)); if(k==="acceptBg")x=rgba(x,val("acceptOpacity",100)); if(k==="hangupBg")x=rgba(x,val("hangupOpacity",100)); if(k==="dialogBackdrop")x=rgba(x,val("dialogBackdropOpacity",62)); if(k==="dialogBg")x=rgba(x,val("dialogBgOpacity",96)); if(k==="dialogBorder")x=rgba(x,val("dialogBorderOpacity",18)); if(k==="dialogButtonBg")x=rgba(x,val("dialogButtonOpacity",100)); vars["--tvc-"+v]=String(x); }
    vars["--tvc-bg-overlay"]=rgba(val("backgroundOverlay","#000000"),val("backgroundOverlayOpacity",0)); vars["--tvc-border"]=rgba("#FFFFFF",val("borderOpacity",22)); vars["--tvc-mine-border"]=rgba(val("myColor","#B9D9F2"),val("borderOpacity",22)); vars["--tvc-shadow"]=val("shadow","soft")==="none"?"none":val("shadow","soft")==="strong"?"0 8px 28px rgba(0,0,0,.32)":"0 4px 16px rgba(0,0,0,.16)"; vars["--tvc-input-mode-bg"]=rgba(val("inputSendColor","#D8EAF7"),Number(val("inputSendOpacity",100))*.18); vars["--tvc-bg-filter"]=val("brightness",100)===100?"none":`brightness(${Number(val("brightness",100))/100})`;
  }else{
    // Voice colors pair with either a border/overlay opacity or their surface opacity.
    const voice = {...VOICE_EXTRA_DEFAULTS, ...e};
    for (const key of Object.keys(VOICE_EXTRA_DEFAULTS)) {
      if (key.endsWith("Opacity") || key.startsWith("hide") || key === "screenBrightness") continue;
      const value = voice[key];
      const css = "--tvcv-" + key.replace(/[A-Z]/g, m => "-" + m.toLowerCase());
      if (key === "screenZoom") vars[css] = String(Number(value) / 100);
      else if (key.endsWith("Radius")) vars[css] = value + "px";
      else if (typeof value === "string" && value.startsWith("#")) {
        const opacity = key === "speechBg" ? voice.speechBackgroundOpacity
          : voice[key + "Opacity"] ?? voice[key.replace(/Bg$/, "") + "Opacity"];
        vars[css] = opacity === undefined ? value : rgba(value, opacity);
      } else vars[css] = String(value);
    }
    vars["--tvcv-screen-image-opacity"] = String(Number(voice.screenImageOpacity) / 100);
    vars["--tvcv-screen-filter"] = Number(voice.screenBrightness) === 100 ? "none" : `brightness(${Number(voice.screenBrightness)/100})`;
    vars["--tvcv-speech-icon-opacity"] = String(Number(voice.speechOpacity) / 100);
  }
  return vars as CSSProperties;
}
export function useCallAppearanceSettings() {
  const [settings, setSettings] = useState(loadChatAppSettings);
  useEffect(() => {
    const sync = (event?: Event) => {
      const detail = event?.type === CHAT_APP_SETTINGS_UPDATED_EVENT
        ? (event as CustomEvent<ChatAppSettings>).detail
        : undefined;
      setSettings(detail || loadChatAppSettings());
    };
    sync();
    window.addEventListener(CHAT_APP_SETTINGS_UPDATED_EVENT, sync);
    window.addEventListener("rabbit-app-visibility", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener(CHAT_APP_SETTINGS_UPDATED_EVENT, sync);
      window.removeEventListener("rabbit-app-visibility", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return settings;
}

export function useCallVisual(kind: CallVisualKind) {
  const group = readCallVisual(kind, useCallAppearanceSettings());
  return {
    enabled: group.enabled,
    style: callVisualStyle(kind, group),
    hideCallToasts: group.enabled && group.config.extra.hideCallToasts === true,
  };
}

type CallSessionVisual=Pick<ChatSession,"voiceBackground"|"videoBackground"|"callAppearance"|"groupVideoBackgrounds">;
/** Keep only presentation fields live; do not replace the session object used by the active call engine. */
export function useCallSessionVisual(session?:ChatSession):CallSessionVisual {
  const read=():CallSessionVisual=>{
    const latest=session ? loadChatSessions().find(s=>s.id===session.id)||session : undefined;
    return {voiceBackground:latest?.voiceBackground,videoBackground:latest?.videoBackground,callAppearance:latest?.callAppearance,groupVideoBackgrounds:latest?.groupVideoBackgrounds};
  };
  const [value,setValue]=useState(read);
  useEffect(()=>{
    const sync=()=>{const next=read();setValue(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);};
    sync();window.addEventListener("chat-sessions-updated",sync);window.addEventListener("rabbit-app-visibility",sync);window.addEventListener("focus",sync);
    return()=>{window.removeEventListener("chat-sessions-updated",sync);window.removeEventListener("rabbit-app-visibility",sync);window.removeEventListener("focus",sync);};
  },[session?.id,session?.voiceBackground,session?.videoBackground,session?.callAppearance,session?.groupVideoBackgrounds]);
  return value;
}
// Local assets have unique IDs. Share pending reads and bound retained data URLs.
const callImages = new Map<string, string>();
const pendingImages = new Map<string, Promise<string | null>>();
const maxImageChars = 12 * 1024 * 1024;
const directImage = /^(data:|https?:|blob:)/i;

function peekCallImage(ref?: string | null): string | null {
  if (!ref) return null;
  return directImage.test(ref) ? ref : callImages.get(ref) ?? null;
}

export function resolveCallImage(ref?: string | null): Promise<string | null> {
  const cached = peekCallImage(ref);
  if (!ref || cached) return Promise.resolve(cached);
  const pending = pendingImages.get(ref);
  if (pending) return pending;
  const read = import("@/lib/chat-asset-storage")
    .then(storage => storage.getChatImageFromIndexedDB(ref))
    .then(url => {
      if (url && url.length <= maxImageChars) {
        let size = url.length;
        for (const image of callImages.values()) size += image.length;
        for (const [id, image] of callImages) {
          if (callImages.size < 6 && size <= maxImageChars) break;
          callImages.delete(id);
          size -= image.length;
        }
        callImages.set(ref, url);
      }
      return url || null;
    })
    .catch(() => null)
    .finally(() => pendingImages.delete(ref));
  pendingImages.set(ref, read);
  return read;
}

export function usePreloadCallBackgrounds(session: ChatSession, active: boolean) {
  const {voiceBackground, videoBackground, groupVideoBackgrounds, isGroup} = session;
  useEffect(() => {
    if (!active) return;
    const refs = new Set([voiceBackground, ...(isGroup
      ? Object.values(groupVideoBackgrounds ?? {}).filter(Boolean).slice(0, 2)
      : [videoBackground])]);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      for (const ref of refs) {
        if (!ref || directImage.test(ref) || callImages.has(ref)) continue;
        void resolveCallImage(ref).then(url => {
          if (cancelled || !url || !/^data:image\//i.test(url) || !callImages.has(ref)) return;
          const image = new Image();
          image.src = url;
          void image.decode?.().catch(() => {});
        });
      }
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [active, isGroup, voiceBackground, videoBackground, groupVideoBackgrounds]);
}

export function useCallAsset(reference?: string | null): string | null {
  const [resolved, setResolved] = useState<{ref: string; url: string} | null>(null);
  useEffect(() => {
    let alive = true;
    setResolved(null);
    if (!reference || directImage.test(reference)) return;
    void resolveCallImage(reference).then(url => {
      if (alive && url) setResolved({ref: reference, url});
    });
    return () => { alive = false; };
  }, [reference]);
  return resolved && resolved.ref === reference ? resolved.url : peekCallImage(reference);
}
