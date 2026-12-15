'use client';
import {useState,useEffect} from 'react';
import type {CheckPhoneChatConversation} from '@/lib/checkphone-config';
import {draftThread,getPlayThread,addPlayMessage,editPlayMessage,type PlayThread} from '@/lib/checkphone-play';
import {getPhonePlaySummon,PHONE_PLAY_SUMMON_CHANGED,startPhonePlaySummon} from '@/lib/checkphone-play-summon';
export function PhonePlayComposer({owner,conversation}:{owner:string;conversation:CheckPhoneChatConversation}){
 const [text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[thread,setThread]=useState<PlayThread>();
 useEffect(()=>{
  setText('');setError('');setBusy(false);setThread(undefined);
  try{
   const id=draftThread(owner,conversation).id;
   const sync=()=>{
    setThread(getPlayThread(id));
    const job=getPhonePlaySummon(id);
    setBusy(job?.state==='pending');
    if(job?.state==='failed')setError(job.error);
   };
   sync();
   window.addEventListener(PHONE_PLAY_SUMMON_CHANGED,sync);
   return()=>window.removeEventListener(PHONE_PLAY_SUMMON_CHANGED,sync);
  }catch(error){setError(error instanceof Error?error.message:String(error));}
 },[owner,conversation.id]);
 const send=()=>{try{const t=thread||draftThread(owner,conversation);setThread(addPlayMessage(t,text,'outgoing'));setText('');}catch(e){setError(String(e));}};
 function summon(){
  setError('');
  try{startPhonePlaySummon((thread||draftThread(owner,conversation)).id);}
  catch(error){setError(error instanceof Error?error.message:String(error));}
 }
 return <section data-keyboard-bar className="cp-play-compose"><small>使用此角色账号发送 · 退出前可编辑／删除本次消息</small><div className="cp-play-drafts">{thread?.messages.map(m=><div key={m.id}><span>{m.direction==='outgoing'?'我':'对方'}：{m.text}</span><button onClick={()=>{const value=prompt('编辑消息',m.text);if(value!==null){editPlayMessage(thread.id,m.id,value);setThread(getPlayThread(thread.id));}}}>编辑</button><button onClick={()=>{editPlayMessage(thread.id,m.id);setThread(getPlayThread(thread.id));}}>删除</button></div>)}</div><form onSubmit={e=>{e.preventDefault();send();}}><input aria-label="代发消息" value={text} onChange={e=>setText(e.target.value)} placeholder="输入消息…" disabled={busy}/><button disabled={!text.trim()||busy}>发送</button><button type="button" onClick={()=>void summon()} disabled={busy}>{busy?'回复中…':'召唤回复'}</button></form>{error&&<p role="alert">{error}</p>}</section>;
}
