'use client';
import {NativePicker} from '../ui/native-picker';
import {TextImageMaskSetting} from './text-image-mask-setting';
import {useContext,useEffect,useState} from 'react';
import {SettingsContext} from '../phone-settings-app';
import {ImagePromptLanguageSetting} from './image-prompt-language-setting';
import {loadCharacters} from '@/lib/character-storage';
import {loadPhotoLibrary,setPhotoLibraryPreferences} from '@/lib/photo-library-storage';
import {loadMediaPreferences,saveMediaPreferences,loadMediaScopes,saveMediaScopes,MEDIA_APPS,type MediaScope,type MediaPreference} from '@/lib/media-preferences';
const intents = [
  {value: 'none', label: '纯文字'},
  {value: 'text', label: '文字优先'},
  {value: 'balanced', label: '平衡'},
  {value: 'free', label: '多发图'},
];
const sources = [
  {value: 'album_only', label: '仅相册 · 缺图拒绝'},
  {value: 'album_then_generated', label: '相册优先 · 缺图文字图'},
  {value: 'generated_only', label: '不检索相册 · 仅文字图'},
];
const inherit = {value: 'inherit', label: '跟随上级'};
const inheritedIntents = [inherit, ...intents];
const inheritedSources = [inherit, ...sources];
export function AiBehaviorSettings(){const {setSubpageTitle}=useContext(SettingsContext);const [value,setValue]=useState(loadMediaPreferences);const [scopes,setScopes]=useState(loadMediaScopes);const [photos,setPhotos]=useState(()=>loadPhotoLibrary().preferences);const [actor,setActor]=useState('');const characters=loadCharacters();
 useEffect(()=>{setSubpageTitle('图片设置');return()=>setSubpageTitle(null);},[setSubpageTitle]);
 function change(section:'global'|'apps'|'actors'|'actorApps',key:string,patch:MediaScope){if(section==='apps'&&Object.hasOwn(patch,'intent')){const apps={...value.apps};delete apps[key as keyof typeof MEDIA_APPS];const v={...value,apps};setValue(v);saveMediaPreferences(v);}const next={...scopes,[section]:section==='global'?{...scopes.global,...patch}:{...scopes[section],[key]:{...scopes[section][key],...patch}}};setScopes(next);saveMediaScopes(next);}
 function rows(section:'global'|'apps'|'actors'|'actorApps',key:string,label:string,current:MediaScope){return <div key={key} className="ai-media-platform-settings"><label className="ai-media-row"><span>{label} · 配图倾向</span><NativePicker options={inheritedIntents} value={current.intent||'inherit'} onChange={e=>change(section,key,{intent:e.target.value==='inherit'?undefined:e.target.value as MediaPreference})}/></label>
   <label className="ai-media-row"><span>{label} · 来源策略</span><NativePicker options={inheritedSources} value={current.source||'inherit'} onChange={e=>change(section,key,{source:e.target.value==='inherit'?undefined:e.target.value as MediaScope['source']})}/></label></div>;}
 return <div className="ai-behavior-page image-settings-page flex flex-col gap-4"><TextImageMaskSetting/><ImagePromptLanguageSetting/>
  <div className="settings-card-with-note">
   <section className="settings-option-group"><label className="ai-media-row"><span>全局配图倾向</span><NativePicker options={intents} value={value.global} onChange={e=>{const next={...value,global:e.target.value as MediaPreference};setValue(next);saveMediaPreferences(next);}}/></label>
   <label className="ai-media-row"><span>全局来源策略</span><NativePicker options={sources} value={scopes.global.source||photos.importedStrategy} onChange={e=>change('global','',{source:e.target.value as MediaScope['source']})}/></label></section>
   <p className="menu-desc ai-media-note">需要新图片时先显示文字图，点生成后预览，使用后才替换。已授权且匹配的相册照片直接使用。</p>
  </div>
  <details className="settings-option-group"><summary className="ai-media-row">应用单独设置</summary>{Object.entries(MEDIA_APPS).map(([id,label])=>rows('apps',id,label,{intent:value.apps[id as keyof typeof MEDIA_APPS],...scopes.apps[id]}))}</details>
  <section className="settings-option-group"><label className="ai-media-row"><span>角色单独设置</span><NativePicker options={[{value:'',label:'选择角色'}, ...characters.map(c=>({value:c.id,label:c.name}))]} value={actor} onChange={e=>setActor(e.target.value)}/></label>{actor&&<><label className="ai-media-row"><span>引入角色相册</span><input type="checkbox" checked={photos.enabledCharacterIds.includes(actor)} onChange={e=>{const ids=e.target.checked?[...photos.enabledCharacterIds,actor]:photos.enabledCharacterIds.filter(id=>id!==actor);setPhotoLibraryPreferences({enabledCharacterIds:ids});setPhotos(loadPhotoLibrary().preferences);}}/></label>{rows('actors',actor,'该角色',scopes.actors[actor]||{})}<details><summary className="ai-media-row">该角色在各应用中的设置</summary>{Object.entries(MEDIA_APPS).map(([id,label])=>rows('actorApps',actor+':'+id,label,scopes.actorApps[actor+':'+id]||{}))}</details></>}</section></div>;
}
