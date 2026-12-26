"use client";
import { useEffect, useLayoutEffect, type CSSProperties, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Hand, Headphones, Maximize2, MessageSquare, MoreHorizontal, Phone, PhoneOff, Settings, Send, Check, Smile, Sparkles, Users, Video, X } from "lucide-react";
import { CallTranscriptBubble } from "./call-transcript-bubble";
import { ChatContextMenuSurface, ChatContextMenuRow, ChatContextMenuButton } from "./chat-context-menu-surface";

// Use the card for bounds and the overlay for coordinates, including shell scaling.
function positionVoiceMenu(menu: HTMLDivElement, target: HTMLElement) {
    const layer = menu.parentElement;
    const row = target.closest(".chat-call-line");
    const card = row?.closest(".chat-call-person-card");
    if (!layer || !card || !row) return;
    const bubble = (row.querySelector(".call-speech-bubble") || target).getBoundingClientRect();
    const bounds = card.getBoundingClientRect();
    const origin = layer.getBoundingClientRect();
    const sx = origin.width / layer.offsetWidth || 1;
    const sy = origin.height / layer.offsetHeight || 1;
    const inset = 8;
    menu.style.maxWidth = Math.max(0, bounds.width / sx - 2 * inset) + "px";
    menu.style.maxHeight = Math.max(0, bounds.height / sy - 2 * inset) + "px";
    menu.style.overflowY = "auto";
    const width = menu.offsetWidth * sx, height = menu.offsetHeight * sy;
    const left = Math.max(bounds.left + inset * sx, Math.min(bubble.left + (bubble.width - width) / 2, bounds.right - inset * sx - width));
    const min = bounds.top + inset * sy, max = bounds.bottom - inset * sy - height;
    const above = bubble.top - height - inset * sy, below = bubble.bottom + inset * sy;
    const top = above >= min ? above : below <= max ? below : above - min > max - below ? min : max;
    menu.style.left = (left - origin.left) / sx + "px";
    menu.style.top = (top - origin.top) / sy + "px";
}

export function VoiceInputDialog({style, value, onChange, onClose, onSend, busy, editing = false}: {
    editing?: boolean; style?: CSSProperties; value: string; onChange: (text: string) => void;
    onClose: () => void; onSend: () => void; busy: boolean;
}) {
    const disabled = busy || !value.trim();
    return <div className="chat-call-dialog-backdrop chat-call-input-backdrop" onClick={onClose}>
        <div className="chat-call-dialog chat-call-input-dialog" style={style} role="dialog" aria-modal="true" aria-label={editing ? "编辑这句" : "通话输入"} onClick={e=>e.stopPropagation()}>
            <header><strong>{editing ? "编辑这句" : "输入消息"}</strong><button onClick={onClose} aria-label="关闭输入"><X/></button></header>
            <form onSubmit={e=>{e.preventDefault(); if (!disabled) onSend();}}>
                <textarea autoFocus rows={3} value={value} onChange={e=>onChange(e.target.value)} placeholder="说点什么…"
                    onKeyDown={e=>{
                        if (editing && e.key === "Escape") onClose();
                        if (!editing && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            if (!disabled) onSend();
                        }
                    }}/>
                <button type="submit" disabled={disabled}>{editing ? <><Check size={16}/>保存</> : <><Send size={16}/>发送</>}</button>
            </form>
        </div>
    </div>;
}

type Selection = {id: string; target: HTMLElement};
export type VoiceCallLine = { id: string; role: "user" | "assistant"; text: string };
function TranscriptCard({ name, avatar, lines, playingId, busy, onPlay, onSelect, avatarHeader, positions, personKey }: {
    name: string; avatar: string; lines: VoiceCallLine[]; playingId: string | null; busy: boolean;
    avatarHeader?: ReactNode; positions?: Map<string, number>; personKey?: string;
    onPlay: (line: VoiceCallLine) => void; onSelect: (selection: Selection) => void;
}) {
    const scroll = useRef<HTMLDivElement>(null);
    const restored = useRef(false);
    const previousLines=useRef(new Set(lines.map(line=>line.id)));
    const frame=useRef(0),touching=useRef(false);
    const stopAuto=()=>{if(frame.current)cancelAnimationFrame(frame.current);frame.current=0;};
    useEffect(()=>()=>stopAuto(),[]);
    useEffect(()=>{
        const next=new Set(lines.map(line=>line.id));
        const fresh=lines.some(line=>line.role==="assistant"&&!previousLines.current.has(line.id));
        previousLines.current=next;
        const el=scroll.current;
        if(!fresh||!el||touching.current)return;
        stopAuto();
        const start=el.scrollTop,target=Math.max(0,el.scrollHeight-el.clientHeight);
        if(target-start>el.clientHeight*3){el.scrollTop=target;return;}
        const t=performance.now();
        const tick=(now:number)=>{if(touching.current){frame.current=0;return;}const p=Math.min(1,(now-t)/130);el.scrollTop=start+(target-start)*(1-Math.pow(1-p,3));frame.current=p<1?requestAnimationFrame(tick):0;};
        frame.current=requestAnimationFrame(tick);
    },[lines]);
    useEffect(()=>{
        const release=()=>{touching.current=false;};
        window.addEventListener("pointerup",release);window.addEventListener("pointercancel",release);
        return()=>{window.removeEventListener("pointerup",release);window.removeEventListener("pointercancel",release);};
    },[]);
    useEffect(() => () => { if (positions && personKey && scroll.current) positions.set(personKey, scroll.current.scrollTop); }, [positions, personKey]);
    const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
    const origin = useRef({ x: 0, y: 0 });
    const cancelHold = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; };
    useEffect(() => () => cancelHold(), []);
    useEffect(() => {
        if (restored.current) return;
        const element = scroll.current;
        if (!element) return;
        restored.current = true;
        const position = personKey ? positions?.get(personKey) : undefined;
        if (position !== undefined) element.scrollTop = position;
    }, [positions, personKey]);
    return <section className="chat-call-person-card">
        {avatarHeader || <div className="chat-call-card-avatar">{avatar ? <img src={avatar} alt={name}/> : <span>{name[0] || "?"}</span>}</div>}
        <div className="chat-call-card-transcript" ref={scroll} onPointerDownCapture={()=>{touching.current=true;stopAuto();}} onTouchStart={()=>{touching.current=true;stopAuto();}} onTouchEnd={()=>{touching.current=false;}} onTouchCancel={()=>{touching.current=false;}} onWheel={stopAuto} onScroll={() => { if (positions && personKey && scroll.current) positions.set(personKey, scroll.current.scrollTop); }} tabIndex={0} aria-label={`${name}的通话内容`}>
            {lines.map(line => <div key={line.id} data-line-id={line.id} className="chat-call-line"
                onContextMenu={e => { e.preventDefault(); cancelHold(); onSelect({id:line.id,target:e.currentTarget}); }}
                onPointerDown={e => { if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return; cancelHold(); const target=e.currentTarget; origin.current = { x:e.clientX,y:e.clientY }; hold.current = setTimeout(() => { onSelect({id:line.id,target}); hold.current = null; }, 550); }}
                onPointerMove={e => { if (Math.hypot(e.clientX-origin.current.x,e.clientY-origin.current.y)>8) cancelHold(); }} onPointerUp={cancelHold} onPointerCancel={cancelHold}>
                <CallTranscriptBubble role={line.role} text={line.text} onPlay={() => onPlay(line)} playing={playingId === line.id} disabled={busy && playingId !== line.id}/>
                <button type="button" className="chat-call-line-menu" aria-label="这句的操作" aria-haspopup="menu" onClick={e => onSelect({id:line.id,target:e.currentTarget})}><MoreHorizontal size={14}/></button>
            </div>)}
            {!lines.length && <p className="chat-call-empty">等待通话内容</p>}
        </div>
        <footer className="chat-call-card-footer"><strong>{name}</strong>{playingId && lines.some(l => l.id === playingId) && <span className="chat-call-wave" aria-label="正在播放"><i/><i/><i/></span>}</footer>
    </section>;
}
export function VoiceCallLayout(props: {
    name: string; avatar: string; userName: string; userAvatar: string; lines: VoiceCallLine[]; playingId: string | null;
    state: string; duration: string; queued: number; error: string | null; onClearError: () => void;
    onMinimize?: () => void; onSummon: () => void; onInput: () => void; onHangup: () => void; onAccept: () => void; onDecline: () => void; incoming: boolean;
    onPlay: (line: VoiceCallLine) => void; onFavorite?: (id:string) => void; onRetry?: (id: string) => void; onEdit?: (id: string, text: string) => void; onDelete: (id: string) => void; onOutput: () => void; outputName: string;
    input: ReactNode; settings: ReactNode; group?: { count: number; title: string; selectedId: string; avatars: ReactNode; onMembers: () => void; positions: Map<string, number> };
}) {
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [selected, setSelected] = useState<Selection | null>(null);
    const [edit, setEdit] = useState<{id: string; text: string} | null>(null);
    const menu = useRef<HTMLDivElement>(null);
    const line = selected && props.lines.find(item => item.id === selected.id);
    useLayoutEffect(() => {
        if (!selected) return;
        const {target} = selected;
        const close = () => setSelected(null);
        if (!line || !target.isConnected) { close(); return; }
        if (menu.current) positionVoiceMenu(menu.current, target);
        const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
        document.addEventListener("keydown", escape);
        window.addEventListener("resize", close);
        const transcript = target.closest(".chat-call-card-transcript");
        transcript?.addEventListener("scroll", close);
        return () => {
            document.removeEventListener("keydown", escape);
            window.removeEventListener("resize", close);
            transcript?.removeEventListener("scroll", close);
        };
    }, [selected, line]);
    const assistant = props.lines.filter(l=>l.role === "assistant"), user = props.lines.filter(l=>l.role === "user");
    const busy = props.state !== "IDLE";
    const connected = props.state !== "CONNECTING" && props.state !== "ENDED";
    const phase = props.state === "PROCESSING" ? "对方正在思考…" : props.state === "AI_SPEAKING" ? (props.playingId ? "正在播放…" : "准备语音…") : props.state === "USER_SPEAKING" ? "正在输入…" : props.state === "CONNECTING" ? (props.incoming ? "邀请你加入通话" : "正在呼叫…") : props.state === "ENDED" ? "通话已结束" : props.duration;
    return <div className="chat-single-voice-layout">
        <header className="chat-call-new-top"><button onClick={props.onMinimize} disabled={!props.onMinimize || props.state === "ENDED"} aria-label="缩小通话"><ChevronLeft size={22}/></button><strong>{props.group?.title || props.name}</strong>{props.group ? <button className="chat-call-count" aria-label="通话成员和邀请" onClick={props.group.onMembers}><Users size={15}/>{props.group.count}</button> : <span className="chat-call-count"><Users size={15}/>2</span>}<button aria-label="通话设置" onClick={()=>setSettingsOpen(true)}><Settings size={22}/></button><button aria-label="通话小窗" onClick={props.onMinimize} disabled={!props.onMinimize || props.state === "ENDED"}><Maximize2 size={22}/></button></header>
        <div className="chat-call-decorations" aria-hidden="true"><span><Maximize2 size={15}/>屏幕分享</span><span><Smile size={15}/>快速点赞</span><span><Hand size={15}/>举手</span></div>
        <div className="chat-call-phase" role="status">{phase}{props.queued > 0 && <span> · 已发送 {props.queued} 条</span>}</div>
        <main className="chat-call-persons"><TranscriptCard key={props.group?.selectedId || "assistant"} avatarHeader={props.group?.avatars} positions={props.group?.positions} personKey={props.group?.selectedId} name={props.name} avatar={props.avatar} lines={assistant} playingId={props.playingId} busy={busy} onPlay={props.onPlay} onSelect={setSelected}/><TranscriptCard name={props.userName} avatar={props.userAvatar} lines={user} playingId={props.playingId} busy={busy} onPlay={props.onPlay} onSelect={setSelected}/></main>
        {props.error && <button className="chat-call-error" onClick={props.onClearError}>{props.error}</button>}
        <nav className="chat-call-new-controls" data-phase={connected ? "connected" : props.state === "CONNECTING" ? "connecting" : "ended"} aria-label="通话操作">
            {connected ? <><button onClick={props.onSummon} disabled={busy} aria-label="召唤回复"><Sparkles/></button><button onClick={props.onInput} disabled={busy} aria-label="输入消息"><MessageSquare/></button><button className="chat-call-hangup" onClick={props.onHangup} aria-label="挂断"><PhoneOff/></button><button onClick={props.onOutput} aria-label="播放设备"><Headphones/></button><span className="chat-call-inactive" title="暂不支持切换视频"><Video/></span></> : props.state === "CONNECTING" ? <><button className="chat-call-hangup" onClick={props.onDecline} aria-label={props.incoming ? "拒绝通话" : "取消通话"}><PhoneOff/></button>{props.incoming && <button className="chat-call-accept" onClick={props.onAccept} aria-label="接听通话"><Phone/></button>}</> : <span>通话已结束</span>}
        </nav>
        {settingsOpen && <div className="chat-call-dialog-backdrop" onClick={()=>setSettingsOpen(false)}><div className="chat-call-dialog" role="dialog" aria-modal="true" aria-label="通话设置" onClick={e=>e.stopPropagation()}><header><strong>通话设置</strong><button onClick={()=>setSettingsOpen(false)} aria-label="关闭设置"><X/></button></header>{props.settings}</div></div>}
        {line && <div className="voice-line-menu-layer" onClick={e=>{if (e.target === e.currentTarget) setSelected(null);}}>
            <ChatContextMenuSurface ref={menu} dataRole={line.role} ariaLabel="台词操作" className="chat-voice-action-menu" style={{position:"absolute"}}>
                <ChatContextMenuRow>
                    {line.role === "assistant" && props.onRetry &&
                        <ChatContextMenuButton disabled={busy} onClick={()=>{setSelected(null); props.onRetry?.(line.id);}}>重试以下</ChatContextMenuButton>}
                    {props.onEdit && <ChatContextMenuButton disabled={busy} onClick={() => {
                        setSelected(null);
                        setEdit({id: line.id, text: line.text});
                    }}>编辑这句</ChatContextMenuButton>}
                    {props.onFavorite &&
                        <ChatContextMenuButton disabled={busy} onClick={()=>{setSelected(null); props.onFavorite?.(line.id);}}>收藏语音</ChatContextMenuButton>}
                    <ChatContextMenuButton danger disabled={!connected || props.state === "PROCESSING" || (!!props.group && busy)}
                        onClick={()=>{setSelected(null); props.onDelete(line.id);}}>删除这句</ChatContextMenuButton>
                </ChatContextMenuRow>
            </ChatContextMenuSurface>
        </div>}
        {edit && connected && props.lines.some(item => item.id === edit.id) &&
            <VoiceInputDialog editing value={edit.text} busy={busy}
                onChange={text => setEdit({...edit, text})}
                onClose={() => setEdit(null)}
                onSend={() => {
                    if (busy || !edit.text.trim()) return;
                    props.onEdit?.(edit.id, edit.text.trim());
                    setEdit(null);
                }}/>}
        {props.input}
    </div>;
}
