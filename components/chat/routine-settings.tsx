"use client";
import {integerField} from "./number-field";
import {UserRound} from "lucide-react";
import styles from "./routine-settings.module.css";
import {Toggle} from "@/components/ui/form";
import {cancelBailoutPrefix,cancelFollowUpBailout} from "@/lib/push-bailout-client";
import {getChatDirectory} from "@/lib/chat-storage";
import {loadIdleReconnectRules} from "@/lib/idle-reconnect-storage";
import {useState} from 'react';
import {loadCharacters} from '@/lib/character-storage';
import {DEFAULT_ROUTINE,loadCharacterRoutine,saveCharacterRoutine,type CharacterRoutine} from '@/lib/character-routine';
export function TimeField({label,value,onChange}:{label:string;value:string;onChange:(value:string)=>void}){
 return <label className={styles.time}>
  <span aria-hidden="true">{value || "--:--"}</span>
  <input type="time" aria-label={label} value={value} onChange={e=>onChange(e.target.value)}/>
 </label>;
}
export function RoutineSettings(){
 const characters=loadCharacters();const [id,setId]=useState('');const [r,setR]=useState<CharacterRoutine>({...DEFAULT_ROUTINE});const [notice,setNotice]=useState('');
 const [low,setLow]=useState("");
 const [high,setHigh]=useState("");
 const update=(patch:Partial<CharacterRoutine>)=>{const next={...r,...patch};setR(next);setNotice('');};
 const save=()=>{
  const minHours=Number(low), maxHours=Number(high);
  if(!r.sleepFrom||!r.sleepTo||!Number.isInteger(minHours)||!Number.isInteger(maxHours)||minHours<1||maxHours>16||maxHours<minHours){setNotice('请填写有效时间和1～16小时的睡眠范围。');return;}
  saveCharacterRoutine(id,{...r,minHours,maxHours});
  if(r.enabled){for(const rule of loadIdleReconnectRules().filter(x=>x.characterId===id))void cancelBailoutPrefix(`idle:${rule.id}:`);for(const session of getChatDirectory().sessions.filter(x=>x.contactId===id&&!x.isGroup))cancelFollowUpBailout(session.id);}
  setNotice('已保存；当前睡眠周期保留，新的范围从后续周期生效。');
 };
 return <section className="menu-group" aria-label="角色作息">
  <label className="menu-item">
   <span className="chat-info-icon" style={{color:"var(--c-text-title)"}}><UserRound size={22} strokeWidth={1.75}/></span>
   <span className="menu-label-group"><span className="menu-label">角色作息</span>
    {id && <span className="menu-desc">{characters.find(c=>c.id===id)?.timeZone || "设备时区"}</span>}
   </span>
   <select className={styles.select} value={id} onChange={e=>{setId(e.target.value);const routine=loadCharacterRoutine(e.target.value);setR(routine);setLow(String(routine.minHours));setHigh(String(routine.maxHours));setNotice('');}}>
    <option value="">选择角色</option>{characters.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
   </select>
  </label>
  {id && <>
   <div className="menu-item"><span className="menu-label-group"><span className="menu-label">启用作息</span></span><Toggle checked={r.enabled} onChange={enabled=>update({enabled})}/></div>
   <div className="menu-item"><span className="menu-label-group"><span className="menu-label">入睡时间</span></span><div className={styles.range}>
    <TimeField label="最早入睡" value={r.sleepFrom} onChange={value=>update({sleepFrom:value})}/>至
    <TimeField label="最晚入睡" value={r.sleepTo} onChange={value=>update({sleepTo:value})}/>
   </div></div>
   <div className="menu-item"><span className="menu-label-group"><span className="menu-label">睡眠时长</span></span><div className={styles.range}>
    <input aria-label="最短睡眠小时" {...integerField(16)} value={low} onChange={e=>{setLow(e.target.value);setNotice("");}}/>至
    <input aria-label="最长睡眠小时" {...integerField(16)} value={high} onChange={e=>{setHigh(e.target.value);setNotice("");}}/>小时
   </div></div>
   <label className="menu-item"><span className="menu-label-group"><span className="menu-label">规律程度</span></span>
    <select className={styles.select} value={r.regularity} onChange={e=>update({regularity:e.target.value as CharacterRoutine['regularity']})}>
     <option value="regular">比较规律</option><option value="flexible">经常浮动</option>
    </select>
   </label>
   <div className="menu-item"><span className="menu-label-group"><span className="menu-desc">{notice || "日历安排优先，单聊延迟回复需开启「忙时挂起」。"}</span></span>
    <button type="button" className="letters-scan" onClick={save}>保存</button>
   </div>
  </>}
 </section>;
}
