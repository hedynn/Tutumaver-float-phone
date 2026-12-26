"use client";
import {useRef,useState} from "react";
import {ChevronDown,ChevronRight,Phone,Video} from "lucide-react";
import {CallVisualPreview} from "./call-visual-preview";
import {Toggle} from "@/components/ui/form";
import {loadChatAppSettings,saveChatAppSettings} from "@/lib/chat-storage";
import {readCallVisual,defaultCallVisual,normalizeCallVisual,type CallVisualKind,type CallVisualGroup,type CallVisualConfig} from "@/lib/chat-call-appearance";

function ColorRow({label,value,onChange}:{label:string;value:string;onChange:(value:string)=>void}){
  return <label className="menu-item"><span className="menu-label">{label}</span><div className="menu-right gap-2"><span className="menu-desc">{value.toUpperCase()}</span><input type="color" aria-label={label} value={value} onChange={e=>onChange(e.target.value)} className="h-7 w-9 shrink-0 rounded-md cursor-pointer"/></div></label>;
}
function RangeRow({label,value,onChange,min=0,max=100,unit="%"}:{label:string;value:number;onChange:(value:number)=>void;min?:number;max?:number;unit?:string}){
  return <label className="menu-item call-visual-range"><span className="menu-label">{label}</span><div className="menu-right gap-2"><input className="ui-slider" type="range" min={min} max={max} step={1} aria-label={label} value={value} onChange={e=>onChange(Number(e.target.value))}/><span className="menu-desc tabular-nums">{value}{unit}</span></div></label>;
}
const EXTRA_LABELS:Record<string,string>={fitMode:"图片适配",position:"图片位置",zoom:"背景缩放",brightness:"背景亮度",backgroundOpacity:"背景图片透明度",backgroundOverlay:"背景遮罩颜色",backgroundOverlayOpacity:"背景遮罩透明度",myColor:"我的气泡背景",otherColor:"角色气泡背景",systemColor:"系统提示背景",myText:"我的气泡文字",otherText:"角色气泡文字",systemText:"系统提示文字",inputColor:"输入栏背景",inputText:"输入栏文字",inputPlaceholder:"输入提示文字",inputBorder:"输入栏边框",inputSendColor:"发送按钮背景",inputSendText:"发送按钮文字",inputOpacity:"输入栏背景透明度",inputBg:"输入框背景",inputBorderOpacity:"输入栏边框透明度",myOpacity:"我的气泡透明度",otherOpacity:"角色气泡透明度",systemOpacity:"系统提示透明度",inputSendOpacity:"发送按钮透明度",borderOpacity:"边框透明度",bubbleRadius:"气泡圆角",inputRadius:"输入栏圆角",blur:"气泡背景模糊",inputBlur:"输入栏背景模糊",dialogBlur:"弹窗背景模糊",shadow:"阴影效果",hideFloatingCallStatus:"隐藏悬浮通话状态",hideCallToasts:"隐藏通话提示",actionBg:"操作按钮背景",actionText:"操作按钮图标",actionOpacity:"操作按钮透明度",acceptBg:"接听按钮背景",acceptOpacity:"接听按钮透明度",hangupBg:"挂断按钮背景",hangupOpacity:"挂断按钮透明度",dialogBackdrop:"弹窗遮罩颜色",dialogBackdropOpacity:"弹窗遮罩透明度",dialogBg:"弹窗背景",dialogBgOpacity:"弹窗背景透明度",dialogText:"弹窗文字",dialogBorder:"弹窗边框",dialogBorderOpacity:"弹窗边框透明度",dialogButtonBg:"弹窗按钮背景",dialogButtonOpacity:"弹窗按钮透明度",dialogButtonText:"弹窗按钮文字",dialogRadius:"弹窗圆角",screenOverlay:"背景遮罩颜色",screenOverlayOpacity:"背景遮罩透明度",screenImageOpacity:"背景图片透明度",screenFit:"图片适配",screenPosition:"图片位置",screenZoom:"背景缩放",screenBrightness:"背景亮度",controlBg:"通话控制栏背景",controlText:"控制栏图标颜色",controlOpacity:"控制栏透明度",inactiveBg:"不可用按钮背景",inactiveOpacity:"不可用按钮透明度",characterCardBg:"角色信息卡背景",characterCardOpacity:"角色信息卡透明度",characterCardText:"角色信息文字",userCardBg:"用户信息卡背景",userCardOpacity:"用户信息卡透明度",userCardText:"用户信息文字",cardBorder:"人物卡片边框",cardBorderOpacity:"人物卡片边框透明度",cardRadius:"人物卡片圆角",controlBorder:"控制按钮边框",controlBorderOpacity:"控制按钮边框透明度",miscBorder:"其他分隔边框",miscBorderOpacity:"其他边框透明度",bubbleBg:"通话气泡背景",bubbleText:"通话气泡文字",bubbleOpacity:"通话气泡透明度",bubbleBorder:"通话气泡边框",bubbleBorderOpacity:"通话气泡边框透明度",speechBg:"语音播放按钮背景",speechBackgroundOpacity:"语音播放按钮背景透明度",speechText:"语音播放按钮图标颜色",speechOpacity:"语音播放按钮图标透明度",assistantBubbleBg:"角色语音气泡背景",assistantBubbleText:"角色语音气泡文字",assistantBubbleOpacity:"角色语音气泡透明度",assistantBubbleBorder:"角色语音气泡边框",assistantBubbleBorderOpacity:"角色语音气泡边框透明度",assistantBubbleRadius:"角色语音气泡圆角",userBubbleBg:"用户语音气泡背景",userBubbleText:"用户语音气泡文字",userBubbleOpacity:"用户语音气泡透明度",userBubbleBorder:"用户语音气泡边框",userBubbleBorderOpacity:"用户语音气泡边框透明度",userBubbleRadius:"用户语音气泡圆角",settingsModalBg:"通话设置弹窗背景",settingsModalText:"通话设置弹窗文字",settingsModalBorder:"通话设置弹窗边框",settingsModalBorderOpacity:"通话设置弹窗边框透明度",settingsModalOpacity:"通话设置弹窗透明度",settingsModalRadius:"通话设置弹窗圆角",settingsModalButtonBg:"通话设置弹窗按钮背景",settingsModalButtonText:"通话设置弹窗按钮文字",settingsModalButtonOpacity:"通话设置弹窗按钮透明度",memberModalBg:"成员弹窗背景",memberModalText:"成员弹窗文字",memberModalBorder:"成员弹窗边框",memberModalBorderOpacity:"成员弹窗边框透明度",memberModalOpacity:"成员弹窗透明度",memberModalRadius:"成员弹窗圆角",memberModalButtonBg:"成员邀请按钮背景",memberModalButtonText:"成员邀请按钮文字",memberModalButtonOpacity:"成员邀请按钮透明度",memberRowBorder:"成员列表分隔线",memberRowBorderOpacity:"成员列表分隔线透明度",inputModalBg:"弹窗背景",inputModalText:"弹窗文字",inputModalBorder:"弹窗边框",inputModalBorderOpacity:"弹窗边框透明度",inputModalOpacity:"弹窗背景透明度",inputModalRadius:"弹窗圆角",inputModalButtonBg:"发送按钮背景",inputModalButtonText:"发送按钮文字",inputModalButtonOpacity:"发送按钮透明度",inputBackdrop:"遮罩",inputBackdropOpacity:"遮罩透明度"};
const EXTRA_GROUPS_VIDEO:[string,string[]][]=[["高清背景",["fitMode","position","zoom","brightness","backgroundOpacity","backgroundOverlay","backgroundOverlayOpacity"]],["通话气泡",["myColor","myText","myOpacity","otherColor","otherText","otherOpacity","systemColor","systemText","systemOpacity","borderOpacity","bubbleRadius","blur","shadow"]],["输入栏",["inputColor","inputText","inputPlaceholder","inputBorder","inputOpacity","inputRadius","inputBlur","inputSendColor","inputSendText","inputSendOpacity"]],["通话按钮与弹窗",["actionBg","actionText","actionOpacity","acceptBg","acceptOpacity","hangupBg","hangupOpacity","dialogBackdrop","dialogBackdropOpacity","dialogBg","dialogBgOpacity","dialogText","dialogBorder","dialogBorderOpacity","dialogButtonBg","dialogButtonText","dialogButtonOpacity","dialogRadius","dialogBlur","hideFloatingCallStatus","hideCallToasts"]]];
const EXTRA_GROUPS_VOICE:[string,string[]][]=[
  ["高清背景",["screenFit","screenPosition","screenZoom","screenBrightness","screenImageOpacity","screenOverlay","screenOverlayOpacity"]],
  ["人物信息卡",["characterCardBg","characterCardText","characterCardOpacity","userCardBg","userCardText","userCardOpacity","cardBorder","cardBorderOpacity","cardRadius","miscBorder","miscBorderOpacity"]],
  ["通话气泡",["assistantBubbleBg","assistantBubbleText","assistantBubbleOpacity","assistantBubbleBorder","assistantBubbleBorderOpacity","assistantBubbleRadius","userBubbleBg","userBubbleText","userBubbleOpacity","userBubbleBorder","userBubbleBorderOpacity","userBubbleRadius","speechBg","speechBackgroundOpacity","speechText","speechOpacity"]],
  ["输入消息弹窗",["inputBg","inputText","inputBorder","inputBorderOpacity","inputOpacity","inputRadius","inputModalBg","inputModalText","inputModalBorder","inputModalBorderOpacity","inputModalOpacity","inputModalRadius","inputBackdrop","inputBackdropOpacity","inputModalButtonBg","inputModalButtonText","inputModalButtonOpacity"]],
  ["通话按钮与弹窗",["controlBg","controlText","controlOpacity","controlBorder","controlBorderOpacity","acceptBg","acceptOpacity","hangupBg","hangupOpacity","inactiveBg","inactiveOpacity","dialogBackdrop","dialogBackdropOpacity","settingsModalBg","settingsModalText","settingsModalBorder","settingsModalBorderOpacity","settingsModalOpacity","settingsModalRadius","settingsModalButtonBg","settingsModalButtonText","settingsModalButtonOpacity","memberModalBg","memberModalText","memberModalBorder","memberModalBorderOpacity","memberModalOpacity","memberModalRadius","memberModalButtonBg","memberModalButtonText","memberModalButtonOpacity","memberRowBorder","memberRowBorderOpacity","hideFloatingCallStatus","hideCallToasts"]]
];
function ExtraEditor({kind,config,onChange}:{kind:CallVisualKind;config:CallVisualConfig;onChange:(patch:Record<string,string|number|boolean>)=>void}){const [opened,setOpened]=useState<Record<string,boolean>>({});const groups=kind==="video"?EXTRA_GROUPS_VIDEO:EXTRA_GROUPS_VOICE;return <div className="call-visual-extra">{groups.map(([title,keys])=><section className="call-visual-subsection" key={title}><button type="button" className="menu-item w-full" aria-expanded={!!opened[title]} onClick={()=>setOpened(v=>({...v,[title]:!v[title]}))}><span className="menu-label">{title}</span><span className="menu-right">{opened[title]?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</span></button>{opened[title]&&keys.map(key=>{const value=config.extra[key];const label=kind==="voice" ? EXTRA_LABELS[key].replace(/^输入栏|^输入框/,"文本框") : EXTRA_LABELS[key];const set=(v:string|number|boolean)=>onChange({[key]:v});if(typeof value==="boolean")return <div className="menu-item" key={key}><span className="menu-label">{label}</span><div className="menu-right"><Toggle checked={value} onChange={set}/></div></div>;if(typeof value==="string"&&value.startsWith("#"))return <ColorRow key={key} label={label} value={value} onChange={set}/>;if(typeof value==="string")return <div className="menu-item" key={key}><span className="menu-label">{label}</span><div className="menu-right"><select data-picker="inline" className="ui-input" value={value} onChange={e=>set(e.target.value)}>{(key==="fitMode"||key==="screenFit"?[['cover','铺满屏幕'],['contain','完整显示']]:key==="position"||key==="screenPosition"?[['center','居中'],['top','顶部'],['bottom','底部'],['left','左侧'],['right','右侧']]:key==="shadow"?[['none','关闭'],['soft','柔和'],['strong','明显']]:[]).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div></div>;return <RangeRow key={key} label={label} value={Number(value)} min={key.toLowerCase().includes('zoom')?80:key==='brightness'||key==='screenBrightness'?50:0} max={key.toLowerCase().includes('zoom')?180:key==='brightness'||key==='screenBrightness'?150:key.toLowerCase().endsWith('blur')?24:key.toLowerCase().includes('radius')?30:100} unit={key.toLowerCase().endsWith('blur')||key.toLowerCase().includes('radius')?'px':'%'} onChange={set}/>})}</section>)}</div>}

export function CallVisualSettings({kind}:{kind:CallVisualKind}){
  const [group,setGroup]=useState(()=>readCallVisual(kind)),[open,setOpen]=useState(false),[name,setName]=useState(""),[selected,setSelected]=useState(""),[previewOpen,setPreviewOpen]=useState(false),[presetOpen,setPresetOpen]=useState(false);
  const importRef=useRef<HTMLInputElement>(null);
  const title=kind==="video"?"视频通话美化":"语音通话美化";
  function persist(next:CallVisualGroup){setGroup(next);const current=loadChatAppSettings();saveChatAppSettings({...current,callVisualAppearance:{...current.callVisualAppearance,[kind]:next}});}
  const update=(patch:Partial<CallVisualConfig>)=>persist({...group,config:normalizeCallVisual(kind,{...group.config,...patch})});
  const selectedPreset=group.presets.find(p=>p.id===selected);
  function exportPresets(){
    const presets=selectedPreset?[selectedPreset]:group.presets;
    if(!presets.length)return;
    const payload={format:"tutuma-call-visual-preset",version:1,kind,presets};
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url;
    a.download=`tutuma-${kind}-call-${selectedPreset?"preset":"presets"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const c=group.config;
  return <div className="call-visual-settings">
    <button type="button" className="menu-item w-full" aria-expanded={open} onClick={()=>{if(!open)setGroup(readCallVisual(kind));setOpen(v=>!v);}}>{kind==="video"?<Video size={20} className="text-[var(--c-icon)] shrink-0"/>:<Phone size={20} className="text-[var(--c-icon)] shrink-0"/>}<div className="menu-label-group"><span className="menu-label">{title}</span><span className="menu-desc">{group.enabled?"已启用":"原生样式"}</span></div><div className="menu-right">{open?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</div></button>
    {open&&<div className="call-visual-editor">
      <div className="menu-item"><div className="menu-label-group"><span className="menu-label">启用自定义美化</span><span className="menu-desc">关闭时恢复原生样式，保留设置</span></div><div className="menu-right"><Toggle checked={group.enabled} onChange={enabled=>persist({...group,enabled})}/></div></div>
      <button type="button" className="menu-item w-full" aria-expanded={previewOpen} onClick={()=>setPreviewOpen(v=>!v)}><div className="menu-label-group"><span className="menu-label">预览</span><span className="menu-desc">调整参数时实时显示</span></div><span className="menu-right">{previewOpen?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</span></button>
      {previewOpen&&<CallVisualPreview kind={kind} group={group}/>}
      {group.enabled&&<>
        <ExtraEditor kind={kind} config={c} onChange={extra=>update({extra:{...c.extra,...extra}})}/>


        <>

          <button type="button" className="menu-item" aria-expanded={presetOpen} onClick={()=>setPresetOpen(v=>!v)}>
            <div className="menu-label-group"><span className="menu-label">美化预设</span><span className="menu-desc">{group.presets.length?`${group.presets.length} 个已保存预设`:"点击展开管理、导入或导出"}</span></div>
            <span className="menu-right">{presetOpen?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</span>
          </button>
          {presetOpen&&<div className="call-visual-preset-panel">
          <div className="menu-item call-visual-preset-heading">
            <div className="menu-label-group"><span className="menu-label">选择已保存预设</span><span className="menu-desc">选择后立即应用</span></div>
            <select data-picker="inline" className="ui-input call-visual-preset" aria-label="选择美化预设" value={selected} onChange={e=>{const id=e.target.value;setSelected(id);const p=group.presets.find(p=>p.id===id);if(p){setName(p.name);persist({...group,config:normalizeCallVisual(kind,p.config)});}else setName("");}}><option value="">选择预设</option>{group.presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </div>
          <div className="menu-item call-visual-preset-save">
            <input className="ui-input" aria-label="预设名称" placeholder="输入预设名称" value={name} onChange={e=>setName(e.target.value)}/>
            <button className="ui-btn ui-btn-outline" type="button" disabled={!name.trim()} onClick={()=>{const id="call-visual-"+Date.now()+"-"+Math.random().toString(36).slice(2,6);persist({...group,presets:[...group.presets,{id,name:name.trim(),config:c}]});setSelected(id);}}>另存为</button>
          </div>
          {selectedPreset&&<div className="menu-item call-visual-preset-manage"><button type="button" className="ui-btn ui-btn-outline" disabled={!name.trim()} onClick={()=>persist({...group,presets:group.presets.map(p=>p.id===selected?{...p,name:name.trim()}:p)})}>重命名</button><button type="button" className="ui-btn ui-btn-outline" onClick={()=>persist({...group,presets:group.presets.map(p=>p.id===selected?{...p,config:c}:p)})}>保存修改</button><button type="button" className="ui-btn ui-btn-outline danger" onClick={()=>{if(!window.confirm("删除这个美化预设？"))return;persist({...group,presets:group.presets.filter(p=>p.id!==selected)});setSelected("");setName("");}}>删除</button></div>}
          <div className="menu-item call-visual-preset-io">
            <button type="button" className="ui-btn ui-btn-outline" disabled={!group.presets.length} title={selectedPreset?"导出已保存的预设；如有修改，请先点「保存修改」":undefined} onClick={exportPresets}>{selectedPreset?"导出所选预设":"导出全部预设"}</button>
            <button type="button" className="ui-btn ui-btn-outline" onClick={()=>importRef.current?.click()}>导入预设</button>
            <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={async e=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;try{const parsed=JSON.parse(await file.text());if(parsed?.format!=="tutuma-call-visual-preset"||!Array.isArray(parsed.presets))throw new Error("文件格式不正确");if(parsed.kind!==kind)throw new Error("这是另一种通话类型的预设文件，请在对应的美化设置中导入");const incoming=parsed.presets.filter((p:any)=>p&&typeof p.name==="string"&&p.config&&typeof p.config==="object").slice(0,50).map((p:any)=>({id:"call-visual-"+Date.now()+"-"+Math.random().toString(36).slice(2,7),name:p.name,config:normalizeCallVisual(kind,p.config)}));if(!incoming.length)throw new Error("文件中没有可导入的预设");persist({...group,presets:[...group.presets,...incoming].slice(0,50)});window.alert(`已导入 ${incoming.length} 个${kind==="video"?"视频":"语音"}通话预设`);}catch(err){window.alert(err instanceof Error?err.message:"导入失败");}}}/>
          </div>
          <div className="menu-item call-visual-preset-reset-row"><button type="button" className="ui-btn ui-btn-outline call-visual-preset-reset" onClick={()=>{update(defaultCallVisual(kind));setSelected("");setName("");}}>恢复默认参数</button></div>
          </div>}
        </>
      </>}
    </div>}
  </div>;
}
