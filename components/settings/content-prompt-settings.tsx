'use client';
import { useNativeSettings } from "@/lib/system-style";
import {useContext,useEffect,useRef,useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {SettingsContext} from '../phone-settings-app';
import {CONTENT_PROMPTS,CONTENT_APPS,loadContentPrompt,saveContentPrompt,type ContentPromptId} from '@/lib/content-prompt-settings';
import {loadContentLanguage,saveContentLanguage,type ContentLanguage} from '@/lib/content-language';
import {loadTwitterState,saveTwitterState,DEFAULT_TWITTER_WORLD} from '@/lib/twitter-storage';
import {CONTENT_QUANTITIES,contentQuantity,setContentQuantity,type ContentQuantityKey} from '@/lib/content-quantity';
import {ContentLanguageControl} from './content-language-control';
function QuantityRow({ id }: { id: ContentQuantityKey }) {
  const [range, setRange] = useState(() => {
    const { min, max } = contentQuantity(id);
    return { min: String(min), max: max === null ? "" : String(max) };
  });
  const [error, setError] = useState("");
  function update(field: "min" | "max", value: string) {
    const next = { ...range, [field]: value };
    setRange(next);
    try {
      setContentQuantity(id, { min: Number(next.min), max: next.max === "" ? null : Number(next.max) });
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    }
  }
  return (
    <div className="content-quantity-row">
      <strong>{CONTENT_QUANTITIES[id][1]}</strong>
      <div className="content-quantity-fields">
        {(["min", "max"] as const).map(field => (
          <label key={field}>
            <span>{field === "min" ? "最少" : "最多（选填）"}</span>
            <input className="ui-input w-full" type="number" min={1} step={1} inputMode="numeric"
              value={range[field]} onChange={e => update(field, e.target.value)} />
          </label>
        ))}
      </div>
      {error && <span role="status" className="menu-desc">未保存，{error}</span>}
    </div>
  );
}
export function ContentPromptSettings(){const ios=useNativeSettings();const {setSubpageTitle,setOverrideBack}=useContext(SettingsContext);const [app,setApp]=useState<string|null>(null);const [editing,setEditing]=useState<ContentPromptId|'world'|null>(null);const [draft,setDraft]=useState('');const [language,setLanguage]=useState<ContentLanguage>();const [languageError,setLanguageError]=useState('');const editor=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{setSubpageTitle(ios ? null : "内容提示词");setOverrideBack(editing?()=>()=>setEditing(null):null);return()=>{setSubpageTitle(null);setOverrideBack(null);};},[ios,editing,setSubpageTitle,setOverrideBack]);
 useEffect(()=>{if(!editing)return;const previous=document.activeElement as HTMLElement|null;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setEditing(null);};window.addEventListener('keydown',key);return()=>{window.removeEventListener('keydown',key);if(previous?.isConnected)previous.focus({preventScroll:true});};},[editing]);
 const open=(id:ContentPromptId|'world')=>{setDraft(id==='world'?loadTwitterState().publicWorldContext:loadContentPrompt(id));setEditing(id);};
 const languageApp=app==='diary'?'diary':app||'';
 return <div className="ai-behavior-page content-prompt-page flex flex-col gap-4"><div className={ios ? "settings-app-rows" : "contents"}>{Object.entries(CONTENT_APPS).map(([id,label])=><section key={id} className="settings-option-group"><button type="button" className="ai-media-row" aria-expanded={app===id} onClick={()=>{setApp(app===id?null:id);setLanguage(loadContentLanguage(id));setLanguageError('');}}>{label}<ChevronRight size={16}/></button>{app===id&&<>{['twitter','ytb','diary','novel'].includes(id)?<><ContentLanguageControl value={language} onChange={v=>{if(!v)return;try{saveContentLanguage(languageApp,v);setLanguage(v);setLanguageError('');}catch(e){setLanguageError((e as Error).message);}}}/>{languageError&&<p role="alert" className="menu-desc ai-media-note">{languageError}</p>}</>:null}{Object.values(CONTENT_QUANTITIES).some(row=>row[0]===id)&&<details className="content-quantity-settings"><summary className="ai-media-row">生成数量</summary><p className="menu-desc ai-media-note">数量修改后自动保存，最少与最多相同即为固定条数。首批与追加分别设置；不足时保留有效内容，不自动补调，下次手动生成按追加数量走。已保存的内容不受影响。</p>{(Object.keys(CONTENT_QUANTITIES) as ContentQuantityKey[]).filter(key=>CONTENT_QUANTITIES[key][0]===id).map(key=><QuantityRow key={key} id={key}/>)}</details>}{id==='twitter'&&<button className="ai-media-row" onClick={()=>open('world')}>公开世界背景<ChevronRight size={16}/></button>}{Object.entries(CONTENT_PROMPTS).filter(([,v])=>v[0]===id).map(([key,v])=><button type="button" className="ai-media-row" key={key} onClick={()=>open(key as ContentPromptId)}>{v[1]}<ChevronRight size={16}/></button>)}</>}</section>)}</div>{editing&&<div className="modal-overlay settings-prompt-overlay" onClick={()=>setEditing(null)}><section role="dialog" aria-modal="true" aria-label="编辑内容提示词" className="modal-dialog settings-prompt-dialog native-text-prompt" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key!=='Tab')return;const nodes=e.currentTarget.querySelectorAll<HTMLElement>('button,textarea');const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}><div className="settings-dialog-heading"><h3>{editing==='world'?'公开世界背景':CONTENT_PROMPTS[editing][1]}</h3></div><textarea aria-label="提示词内容" ref={editor} className="ui-input settings-prompt-text" value={draft} maxLength={16000} onChange={e=>setDraft(e.target.value)}/><div className="settings-prompt-actions"><button className="ui-btn ui-btn-outline" onClick={()=>setDraft(editing==='world'?DEFAULT_TWITTER_WORLD:CONTENT_PROMPTS[editing][2])}>恢复默认</button><button className="ui-btn ui-btn-outline" onClick={()=>setEditing(null)}>取消</button><button className="ui-btn ui-btn-primary" onClick={()=>{if(editing==='world')saveTwitterState({...loadTwitterState(),publicWorldContext:draft});else saveContentPrompt(editing,draft);setEditing(null);}}>保存</button></div></section></div>}</div>;
}
