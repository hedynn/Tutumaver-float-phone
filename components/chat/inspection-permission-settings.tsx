'use client';
import { ChatSettingsGroup } from "./chat-settings-layout";
import {useId,useState,type CSSProperties} from 'react';
import {Smartphone,Eye,ShieldCheck,History,ChevronDown,Trash2,type LucideIcon} from 'lucide-react';
import {BINDING_ACCENTS} from '@/lib/ui-accent-colors';
function InspectionIcon({icon:Icon}:{icon:LucideIcon}) {return <span className="chat-info-icon" style={{"--icon-color":BINDING_ACCENTS.api} as CSSProperties}><Icon size={22} strokeWidth={1.75}/></span>}
import {inspectionPermission,saveInspectionPermission,INSPECTION_AREAS,type InspectionPermission} from '@/lib/phone-inspection-settings';
import {secretInspections,clearSecretInspections} from '@/lib/secret-phone-inspection';
import {Toggle} from '@/components/ui/form';
export function InspectionPermissionSettings({owner}:{owner:string}){const clearNoteId=useId(), areasId=useId();const [showAreas,setShowAreas]=useState(false);const [p,setP]=useState(()=>inspectionPermission(owner)),[logs,setLogs]=useState(false),[,render]=useState(0);const save=(patch:Partial<InspectionPermission>)=>setP(saveInspectionPermission(owner,patch));return <ChatSettingsGroup title="小手机访问权限" className="inspection-permission-settings"><div className="menu-item"><InspectionIcon icon={Smartphone}/><div className="menu-label-group"><span className="menu-label">允许主动申请查手机</span><span className="menu-desc">开启后，每轮正常聊天按人设判断是否申请；查看前仍需你同意。独立于状态栏。</span></div><Toggle checked={p.proactive} onChange={v=>save({proactive:v})}/></div><div className="menu-item"><InspectionIcon icon={Eye}/><div className="menu-label-group"><span className="menu-label">允许偷偷查看</span><span className="menu-desc">按间隔抽取少量已有内容，不弹申请、不切换页面；不额外调用模型判断念头。</span></div><Toggle checked={p.secret} onChange={v=>save({secret:v})}/></div>{p.secret&&<div className="inspection-schedule"><label>随机间隔（天）<div><input aria-label="最短间隔天数" type="number" min="0.01" max="365" step="0.1" value={p.minDays} onChange={e=>save({minDays:Number(e.target.value)})}/><span>至</span><input aria-label="最长间隔天数" type="number" min={p.minDays} max="365" step="0.1" value={p.maxDays} onChange={e=>save({maxDays:Number(e.target.value)})}/></div></label><label>查看后冷却（小时）<input type="number" min="0" max="720" value={p.cooldownHours} onChange={e=>save({cooldownHours:Number(e.target.value)})}/></label><label>每日最多次数<input type="number" min="1" max="10" value={p.dailyLimit} onChange={e=>save({dailyLimit:Number(e.target.value)})}/></label><p>每轮结束 → 冷却 → 随机等待设定天数 → 下次查看。关闭小手机时不会补跑多次。</p></div>}<button type="button" className="menu-item inspection-areas-toggle" aria-expanded={showAreas} aria-controls={areasId} onClick={()=>setShowAreas(open=>!open)}>
  <InspectionIcon icon={ShieldCheck}/>
  <span className="menu-label-group"><span className="menu-label">允许 TA 看哪里</span><span className="menu-desc">适用于主动反查和偷偷查看，可分别关闭。</span></span>
  <span className="menu-right" aria-hidden="true"><ChevronDown size={16}/></span>
 </button>
 <div id={areasId} hidden={!showAreas}>
  {INSPECTION_AREAS.map(area=><div className="menu-item" key={area.id}><div className="menu-label-group"><span className="menu-label">{area.label}</span><span className="menu-desc">{area.description}</span></div><div className="menu-right" role="group" aria-label={area.label}><Toggle checked={p.allowedApps?.[area.id]!==false} onChange={v=>save({allowedApps:{...p.allowedApps,[area.id]:v}})}/></div></div>)}
 </div>
 <button type="button" className="menu-item inspection-log-toggle" aria-expanded={logs} onClick={()=>setLogs(x=>!x)}>
  <InspectionIcon icon={History}/>
  <span className="menu-label-group"><span className="menu-label">偷偷查看运行记录</span></span>
  <span className="menu-right" aria-hidden="true"><ChevronDown size={16}/></span>
 </button>
 {logs&&<div className="inspection-run-log chat-info-note-row"><div className="menu-label-group">
  {secretInspections().filter(r=>r.owner===owner).slice(-10).reverse().map(r=><p className="menu-desc" key={r.id}>{new Date(r.at).toLocaleString()} · {r.steps.length} 项{r.error?' · 部分失败：'+r.error:' · 完成'}</p>)}
  <div className="inspection-log-footer">
   <span className="menu-desc" id={clearNoteId}>清空运行记录时，也会移除关联的偷看来源。</span>
   <button type="button" className="inspection-log-clear" aria-label="清空运行记录" aria-describedby={clearNoteId} onClick={()=>{clearSecretInspections(owner);render(n=>n+1)}}><Trash2 size={16} strokeWidth={1.7} aria-hidden="true"/></button>
  </div>
 </div></div>}
 </ChatSettingsGroup>}
