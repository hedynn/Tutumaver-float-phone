'use client';
import {X} from 'lucide-react';
import {useState,useEffect} from 'react';
import {phoneAccess,tryPhoneAccess,setPhonePassword,phoneVisits,phoneKnowledge,applyPhoneControl,savePhoneVisit,phoneOperationId} from '@/lib/checkphone-access';
import {undoPhoneVisit} from '@/lib/checkphone-play';
import {requestPhonePlay} from '@/lib/checkphone-engine';
import {createOrGetSession,pushChatMessage} from '@/lib/chat-storage';
import {loadCharacters} from '@/lib/character-storage';
export async function phoneNotice(owner:string,content:string){const session=createOrGetSession(owner);const notice=pushChatMessage({sessionId:session.id,role:'system',content});const id=phoneOperationId(),timestamp=new Date().toISOString();const record={id,owner,accessFailure:true,mode:'guess' as const,startedAt:timestamp,endedAt:timestamp,apps:[],attempts:[content],noticeIds:[{session:session.id,id:notice.id}]};savePhoneVisit(record);const reply=applyPhoneControl(owner,await requestPhonePlay(owner,phoneKnowledge(owner,false)+'\n'+content+'\n请只输出你对此的自然聊天回复，不输出快照或总结。'),false);const message=pushChatMessage({sessionId:session.id,role:'assistant',content:reply});savePhoneVisit({...record,noticeIds:[...record.noticeIds,{session:session.id,id:message.id}]});}
export function PhoneAccessDialog({owner,onEnter,onClose}:{owner:string;onEnter:()=>void;onClose:()=>void}){
 const [value,setValue]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[now,setNow]=useState(Date.now());useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const cooldown=Math.max(0,Math.ceil((phoneAccess(owner).cooldownUntil-now)/1000));
 async function enter(decrypt=false){const result=tryPhoneAccess(owner,value,decrypt);setError(result.error||'');setValue('');if(result.visit){onEnter();return;}if(result.notify){setBusy(true);try{await phoneNotice(owner,result.notify);}catch(e){setError(`${result.error} 回复生成失败，可在 Chat 继续。`);}finally{setBusy(false);}}}
 return <div className="cp-access-overlay" role="dialog" aria-modal="true" aria-label="解锁角色手机"><section><header><strong>解锁手机</strong><button aria-label="关闭" onClick={onClose}>×</button></header><p>输入四位密码，或尝试强行破译。</p><input type="password" inputMode="numeric" maxLength={4} aria-label="手机密码" value={value} onChange={e=>setValue(e.target.value.replace(/\D/g,''))} onKeyDown={e=>{if(e.key==='Enter'&&!cooldown&&!busy&&value.length===4)void enter();}}/><button disabled={busy||!!cooldown||value.length!==4} onClick={()=>void enter()}>输入密码进入</button><button disabled={busy||!!cooldown} onClick={()=>void enter(true)}>强行破译进入</button>{cooldown>0&&<p>冷却中：{Math.floor(cooldown/60)}分{cooldown%60}秒</p>}{error&&<p role="alert">{error}</p>}</section></div>;
}
export function PhonePasswordManager({onClose}:{onClose:()=>void}){
 const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 async function generate(){setBusy(true);setStatus('');try{for(const id of selected){const raw=await requestPhonePlay(id,'按你的人设设置一个新的四位数字手机密码，不使用1234。只输出四位数字，不附说明。');const password=raw.trim();if(!/^\d{4}$/.test(password)||password==='1234')throw Error('密码返回格式不正确，未修改该角色密码');setPhonePassword(id,password);}setStatus('已生成并保存。请在 Chat 问角色密码，或自行猜测。');}catch(e){setStatus(String(e));}finally{setBusy(false);}}
 return <div className="cp-history-overlay" role="dialog" aria-modal="true" aria-label="生成角色密码">
  <section className="cp-history-modal">
   <div className="cp-history-head">
    <strong>生成手机密码</strong>
    <button className="cp-history-close" aria-label="关闭" disabled={busy} onClick={onClose}><X size={16}/></button>
   </div>
   <div className="cp-history-body cp-password-body">
    <p>可多选。生成后原密码失效，不在此显示新密码。</p>
    {loadCharacters().map(c=><label key={c.id}><input type="checkbox" checked={selected.includes(c.id)} disabled={busy} onChange={()=>setSelected(a=>a.includes(c.id)?a.filter(x=>x!==c.id):[...a,c.id])}/>{c.name}</label>)}
    <button className="cp-apps-confirm" disabled={busy||!selected.length} onClick={()=>void generate()}>{busy?'生成中…':'生成密码'}</button>
    {status&&<p role="status">{status}</p>}
   </div>
  </section>
 </div>;
}
export function PhoneVisitHistory() {
  const [, render] = useState(0);
  const refresh = () => render(version => version + 1);
  return (
    <section className="cp-visit-history">
      <h3>本次操作与撤销</h3>
      {phoneVisits().filter(visit => !visit.undone).reverse().map(visit => (
        <div key={visit.id}>
          <b>{loadCharacters().find(character => character.id === visit.owner)?.name}</b>
          <small>{visit.startedAt} · {visit.endedAt ? '已退出' : '进行中'}</small>
          {visit.endedAt && (
            <div className="cp-visit-actions">
              {visit.settleError && <button type="button" onClick={async () => {
                const { settlePhoneVisit } = await import('@/lib/checkphone-settle');
                try { await settlePhoneVisit(visit); } catch (error) { alert(String(error)); }
                refresh();
              }}>重试后续处理</button>}
              <button type="button" disabled={visit.chatUndone} onClick={() => {
                if (confirm('撤销本次代发和关联回复、记忆？')) {
                  undoPhoneVisit(visit.id, false);
                  refresh();
                }
              }}>撤销本次捣乱聊天</button>
              <button type="button" onClick={() => {
                if (confirm('撤销本次查手机及关联聊天、知情记录？')) {
                  undoPhoneVisit(visit.id, true);
                  refresh();
                }
              }}>撤销本次查手机</button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
