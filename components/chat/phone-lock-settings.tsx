'use client';
import { useState, useEffect } from 'react';
import { LockKeyhole, ChevronRight } from 'lucide-react';
import {PhoneLockClock} from '@/components/phone-lock-clock';
import { Toggle } from '@/components/ui/form';
import { hashPhonePin, loadPhoneLock, savePhoneLock, type PhoneLockConfig } from '@/lib/phone-lock';
import { resolvePhoneLockWallpaper } from '@/lib/phone-lock';
import '@/components/phone-lock.css';
import { getChatImageFromIndexedDB, saveChatImageToIndexedDB } from '@/lib/chat-asset-storage';
function LockWallpaperThumb({imageRef}:{imageRef:string}){const [url,setUrl]=useState('');useEffect(()=>{let alive=true;setUrl('');if(/^(data:|https?:|blob:)/i.test(imageRef))setUrl(imageRef);else if(imageRef)void getChatImageFromIndexedDB(imageRef).then(value=>{if(alive)setUrl(value||'');});return()=>{alive=false;};},[imageRef]);return <span className="lock-wallpaper-thumb">{url?<img src={url} alt="锁屏壁纸预览"/>:<LockKeyhole size={18}/>}</span>;}
function LockClockPreview({config}:{config:PhoneLockConfig}){
 const [url,setUrl]=useState('');
 const [night,setNight]=useState(false);
 const wallpaper=resolvePhoneLockWallpaper(config,night);
 const [clock,setClock]=useState(()=>new Date());
 useEffect(()=>{const t=setInterval(()=>setClock(new Date()),10000);return()=>clearInterval(t)},[]);
 useEffect(()=>{let alive=true;const ref=wallpaper;setUrl('');if(/^(data:|https?:|blob:)/i.test(ref))setUrl(ref);else if(ref)void getChatImageFromIndexedDB(ref).then(value=>{if(alive)setUrl(value||'')});return()=>{alive=false}},[wallpaper]);
 return <><div className="lock-preview-modes">{[false,true].map(value=><button key={String(value)} type="button" aria-pressed={night===value} onClick={()=>setNight(value)}>{value?"夜间壁纸":"日间壁纸"}</button>)}</div><div className="lock-clock-preview" style={url?{backgroundImage:`linear-gradient(#0002,#0005),url("${url}")`}:undefined}><PhoneLockClock clock={clock} config={config}/><div className="lock-preview-home" aria-hidden="true"/></div></>;
}
export function PhoneLockSettings({standalone=false}:{standalone?:boolean}={}){
 const [c,setC]=useState(loadPhoneLock),[pin,setPin]=useState(''),[confirm,setConfirm]=useState(''),[notice,setNotice]=useState(''),[editingPin,setEditingPin]=useState(false);
 const patch=(value:Partial<PhoneLockConfig>)=>{const next={...loadPhoneLock(),...value};savePhoneLock(next);setC(next)};
 const sliders=[{key:"clockSize",label:"时间大小",min:65,max:135,step:1,initial:100,unit:"%"},{key:"clockStretch",label:"纵向拉伸",min:100,max:450,step:1,initial:100,unit:"%"},{key:"clockOffsetY",label:"上下位置",min:-20,max:120,step:1,initial:0,unit:"px"},{key:"clockOpacity",label:"不透明度",min:.2,max:1,step:.01,initial:1,unit:"%"}] as const;
 return <div className="lock-settings-page" data-standalone={standalone}>
  <LockClockPreview config={c}/>
  <section><div className="lock-style-heading">锁屏壁纸</div><div className="lock-style-group">
   {([{key:"wallpaper",label:"日间壁纸"},{key:"nightWallpaper",label:"夜间壁纸"}] as const).map(({key,label})=><div className="lock-style-row" key={key}><LockWallpaperThumb imageRef={c[key]||""}/><span className="lock-style-copy">{label}<small>{c[key]?"自定义壁纸":key==="nightWallpaper"?"继承日间壁纸":"默认壁纸"}</small></span>
   {c[key]&&<button type="button" className="lock-style-reset" onClick={()=>patch({[key]:""})}>{key==="nightWallpaper"?"恢复继承":"恢复默认"}</button>}
   <label className="lock-style-change" style={{display:"flex",alignItems:"center",gap:3,cursor:"pointer",fontSize:"calc(12px * var(--app-text-scale,1))"}}>更换<ChevronRight size={14}/><input type="file" accept="image/*" hidden onChange={async e=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;try{patch({[key]:await saveChatImageToIndexedDB(file)});setNotice("壁纸已保存")}catch{setNotice("壁纸保存失败")}}}/></label></div>)}
  </div></section>
  <section><div className="lock-style-heading"><span>时间样式</span><button type="button" onClick={()=>patch({clockStretch:100,clockOffsetY:0})}>恢复拉伸与位置</button></div><div className="lock-style-group">
  <div className="lock-style-row"><span className="lock-style-copy">跟随全局字体<small>仅时间数字，关闭时使用默认锁屏字体</small></span><Toggle checked={!!c.clockFollowGlobalFont} onChange={v=>patch({clockFollowGlobalFont:v})}/></div>
  {sliders.map(item=><div className="lock-style-row lock-style-slider" key={item.key}><div className="lock-clock-slider-label"><span>{item.label}</span><output>{Math.round(Math.min(item.max,c[item.key]??item.initial)*(item.key==="clockOpacity"?100:1))}{item.unit}</output><span/></div><input className="ui-slider" type="range" aria-label={item.label} min={item.min} max={item.max} step={item.step} value={Math.min(item.max,c[item.key]??item.initial)} onChange={e=>patch({[item.key]:Number(e.target.value)})}/></div>)}
  <div className="lock-style-row"><span>时间字重</span><select data-picker="inline" aria-label="时间字重" value={c.clockWeight??600} onChange={e=>patch({clockWeight:Number(e.target.value) as PhoneLockConfig["clockWeight"]})}><option value="300">细体</option><option value="400">常规</option><option value="600">半粗</option><option value="800">粗体</option></select></div>
  <div className="lock-style-row"><span>时间颜色</span><input aria-label="时间颜色" type="color" value={c.clockTint||"#ffffff"} onChange={e=>patch({clockTint:e.target.value})}/></div>
  </div></section>
  <section><div className="lock-style-heading">日期与格式</div><div className="lock-style-group">
   <div className="lock-style-row"><span>24 小时制</span><Toggle checked={!c.hour12} onChange={v=>patch({hour12:!v})}/></div>
   <div className="lock-style-row"><span>日期语言</span><select data-picker="inline" aria-label="日期语言" value={c.dateLocale||"zh-CN"} onChange={e=>patch({dateLocale:e.target.value as PhoneLockConfig["dateLocale"]})}><option value="zh-CN">中文</option><option value="ko-KR">한국어</option><option value="ja-JP">日本語</option><option value="en-US">English</option></select></div>
   <div className="lock-style-row"><span>显示农历</span><Toggle checked={!!c.showLunar} onChange={v=>patch({showLunar:v})}/></div>
  </div></section>
  <section><div className="lock-style-heading">解锁</div><div className="lock-style-group">
   <div className="lock-style-row"><span>启用锁屏</span><Toggle checked={c.enabled} onChange={v=>patch({enabled:v})}/></div>
   <div className="lock-style-row"><span className="lock-style-copy">密码<small>{c.pinHash?"已设置 "+c.pinLength+" 位密码":"未设置密码"}</small></span>{c.pinHash&&<button onClick={()=>{patch({pinHash:""});setNotice("已清除密码");setEditingPin(false)}}>清除</button>}<button className="lock-style-change" onClick={()=>setEditingPin(v=>!v)}>{c.pinHash?"修改":"设置"}<ChevronRight size={14}/></button></div>
   {editingPin&&<div className="lock-style-password"><input type="password" inputMode="numeric" placeholder="新密码（4–8位数字）" value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,8))}/><input type="password" inputMode="numeric" placeholder="再次输入密码" value={confirm} onChange={e=>setConfirm(e.target.value.replace(/\D/g,'').slice(0,8))}/><div className="lock-style-password-actions"><button onClick={()=>{setEditingPin(false);setPin("");setConfirm("")}}>取消</button><button className="lock-style-save" onClick={async()=>{if(!/^\d{4,8}$/.test(pin)||pin!==confirm){setNotice("请输入相同的4–8位数字密码");return}try{patch({pinHash:await hashPhonePin(pin),pinLength:pin.length});setPin("");setConfirm("");setEditingPin(false);setNotice("密码已保存，下次锁屏生效")}catch{setNotice("密码保存失败")}}}>保存</button></div></div>}
  </div></section>
  <p className="lock-style-note">双击状态栏时间锁屏，点击黑屏亮屏，上滑解锁。锁屏不加密本机数据。</p>{notice&&<p role="status" className="lock-style-note">{notice}</p>}
 </div>
}
