'use client';
import { useEffect, useState, useRef } from 'react';
import { hashPhonePin, loadPhoneLock } from '@/lib/phone-lock';
import './phone-lock.css';
import {PhoneLockClock} from './phone-lock-clock';
import { LockMusicPlayer } from '@/components/music/lock-music-player';
import { Flashlight, Camera } from 'lucide-react';
import { useAppBack } from '@/lib/back-navigation';
export function PhoneLockScreen({ ready, wallpaper = '', startAsleep = false, onEnter }: {
    ready: boolean;
    wallpaper?: string;
    startAsleep?: boolean;
    onEnter: () => void;
}) {
    const [clock, setClock] = useState(() => new Date()), [pin, setPin] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const [stage, setStage] = useState<"asleep" | "awake" | "pin">(startAsleep ? "asleep" : "awake");
    const swipeStart = useRef<{x:number;y:number}|null>(null);
    const verifyRef = useRef(false);
    const suppressClick = useRef(false);
    const config = ready ? loadPhoneLock() : null;
    useAppBack(() => { if (!verifyRef.current) { setPin(""); setError(""); setStage(prev => prev === "pin" ? "awake" : "asleep"); } }, () => ready && Boolean(config?.enabled), 10000);
    function requestUnlock() {
        if (!ready || verifyRef.current) return;
        if (config?.pinHash) setStage("pin");
        else onEnter();
    }

    useEffect(() => { const t = setInterval(() => setClock(new Date()), 10000); return () => clearInterval(t); }, []);
    async function digit(d: string) { if (!ready || busy || verifyRef.current || !config?.pinHash)
        return; const next = (pin + d).slice(0, config.pinLength); setPin(next); setError(''); if (next.length === config.pinLength) {
        verifyRef.current = true;
        setBusy(true);
        try {
            if (await hashPhonePin(next) === config.pinHash)
                onEnter();
            else {
                setPin('');
                setError('密码不正确，请重试');
            }
        }
        catch { setPin(''); setError('密码验证失败，请重试'); }
        finally {
            verifyRef.current = false;
            setBusy(false);
        }
    } }
    if (!ready || !config?.enabled) return null;
    if (stage === "asleep") return <button type="button" className="phone-lock-black" aria-label="点击亮屏" onClick={e=>{e.stopPropagation();setStage("awake");}}/>;
    return <div className="phone-lock" data-stage={stage} role="dialog" aria-modal="true" aria-label="手机锁屏" onClickCapture={e=>{if(suppressClick.current){suppressClick.current=false;e.preventDefault();e.stopPropagation();}}} onPointerDownCapture={e=>{suppressClick.current=false;swipeStart.current=null;if(stage==="awake"&&!(e.target as Element).closest("input[type=range]"))swipeStart.current={x:e.clientX,y:e.clientY};}} onPointerUpCapture={e=>{const p=swipeStart.current;swipeStart.current=null;if(stage==="awake"&&p&&p.y-e.clientY>40&&p.y-e.clientY>Math.abs(p.x-e.clientX)){suppressClick.current=true;e.preventDefault();e.stopPropagation();requestUnlock();}}} onPointerCancelCapture={()=>{swipeStart.current=null;}} style={wallpaper ? { backgroundImage: `linear-gradient(#0002,#0005),url("${wallpaper}")` } : undefined}>
 {stage==="awake"&&<PhoneLockClock clock={clock} config={config}/>}
 {stage==="awake" ? <><LockMusicPlayer/><div className="phone-lock-shortcuts" aria-hidden="true"><span><Flashlight/></span><span><Camera/></span></div><button type="button" className="phone-lock-swipe" onClick={requestUnlock}><span>向上滑动解锁</span><i/></button></> : <><section className="phone-lock-auth" aria-label="解锁">
 <div className="phone-lock-title">{!ready ? '正在读取本机数据…' : config?.pinHash ? '输入密码' : '轻触进入'}</div>
 {config?.pinHash ? <><div className="phone-lock-dots" aria-label={`已输入 ${pin.length} 位密码`}>{Array.from({ length: config.pinLength }, (_, i) => <span key={i} data-filled={i < pin.length}/>)}</div><div className="phone-lock-error" role="status">{error}</div><div className="phone-lock-keys">{'1234567890'.split('').map(d => <button key={d} disabled={busy} onClick={() => void digit(d)}><span>{d}</span>{d!=="1"&&d!=="0"&&<small>{["","","ABC","DEF","GHI","JKL","MNO","PQRS","TUV","WXYZ"][Number(d)]}</small>}</button>)}</div></> : <button className="phone-lock-enter" disabled={!ready} onClick={onEnter}>进入</button>}
 </section><div className="phone-lock-bottom"><button type="button" disabled={busy} onClick={()=>{setPin("");setError("");setStage("awake");}}>取消</button>{pin&&<button type="button" disabled={busy} onClick={()=>{setPin(p=>p.slice(0,-1));setError("");}}>删除</button>}</div></>}</div>;
}
