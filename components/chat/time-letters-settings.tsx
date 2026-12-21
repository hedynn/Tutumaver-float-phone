"use client";
import {integerField} from "./number-field";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Bell, CalendarCheck, ChevronDown, ChevronRight, ClipboardList, History, RotateCcw, ScanText, UserRound, type LucideIcon } from "lucide-react";
import { Toggle } from "../ui/form";
import { BINDING_ACCENTS as colors } from "../../lib/ui-accent-colors";

type Value = string | number | boolean;
type Props = {
    roles: { value: string; label: string }[];
    role: string;
    selectRole: (role: string) => void;
    settings: Record<string, Value>;
    save: (key: string, value: Value) => void;
    scanHint: string;
    scan: () => void;
    refresh: () => void;
    copy: () => void;
    logs: number;
    history: number;
    pendingCount: HTMLElement;
    details: Record<string, HTMLElement>;
    open: Record<string, boolean>;
    toggle: (key: string) => void;
};

// Preserve the existing swipe handlers and live updates on individual records.
function Records({ node }: { node: HTMLElement }) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        ref.current?.replaceChildren(node);
        return () => node.remove();
    }, [node]);
    return <div ref={ref} />;
}

const times = Array.from({ length: 48 }, (_, i) => {
    const time = String(Math.floor(i / 2)).padStart(2, "0") + (i % 2 ? ":30" : ":00");
    return [time, time];
});
const intervals = [["0", "关闭"], ...["0-1","1-2","1-3","2-4","3-5","4-6","6-8","8-12","12-24"].map(v => [v, v.replace("-", "–") + " 小时"])];

function LettersSettings(p: Props) {
    const { settings: s, save } = p;
    function row(key: string, Icon: LucideIcon, color: string, label: string, right?: ReactNode) {
        return <>
            <button type="button" className="menu-item" aria-expanded={p.open[key]} onClick={() => p.toggle(key)}>
                <span className="chat-info-icon" style={{ "--icon-color": color } as CSSProperties}><Icon size={22} strokeWidth={1.75}/></span>
                <span className="menu-label-group"><span className="menu-label">{label}</span></span>
                <span className="menu-right gap-2">{right}{p.open[key] ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}</span>
            </button>
            {p.open[key] && <div className="letters-details">
                {key === "role" ? controls : <>
                    {key === "pending" && <div className="letters-refresh">
                        <span className="menu-desc">仅更新本地记录</span>
                        <button type="button" className="letters-scan" aria-label="刷新本地记录" onClick={p.refresh}>刷新</button>
                    </div>}
                    {key === "logs" && <button type="button" onClick={p.copy}>复制全部日志</button>}
                    <Records node={p.details[key]}/>
                </>}
            </div>}
        </>;
    }
    function choice(key: string, label: string, options: string[][], hint?: string) {
        const value = String(s[key]);
        return <label className="menu-item">
            <span className="menu-label-group"><span className="menu-label">{label}</span>{hint && <span className="menu-desc">{hint}</span>}</span>
            <select data-picker="inline" value={value} onChange={e => save(key, e.target.value)}>
                {!options.some(([v]) => v === value) && <option value={value}>{value}</option>}
                {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
            </select>
        </label>;
    }
    function flag(key: string, label: string) {
        return <div className="menu-item"><span className="menu-label">{label}</span>
            <div className="menu-right"><Toggle checked={!!s[key]} onChange={v => save(key, v)}/></div>
        </div>;
    }
    function number(key: string, label: string, unit: string, min: number, max: number) {
        return <label className="menu-item">
            <span className="menu-label-group"><span className="menu-label">{label}</span>{min === 0 && <span className="menu-desc">设为 0 关闭追问</span>}</span>
            <span className="letters-value"><input key={p.role + String(s[key])} {...integerField(max)} aria-label={label} defaultValue={String(s[key])}
                onBlur={e => {
                    const v = e.currentTarget.value ? Number(e.currentTarget.value) : NaN;
                    if (!Number.isSafeInteger(v) || v < min || v > max) e.currentTarget.value = String(s[key]);
                    else if (v !== s[key]) save(key, v);
                }}/>{unit}</span>
        </label>;
    }
    const controls = <>
        {flag("enabled", "为此角色启用")}
        {!!s.enabled && <>
            <h4>主动联系</h4>
            {choice("proactiveIntervalRange", "主动联系间隔", intervals)}
            {flag("enableQuietHours", "主动联系免打扰")}
            {!!s.enableQuietHours && <>{choice("quietHoursStart","开始时间",times)}{choice("quietHoursEnd","结束时间",times)}</>}
            <h4>约定与跟进</h4>
            {flag("enableCommitments", "识别时间约定")}
            {flag("enableContextFollowups", "情境跟进")}
            {!!s.enableContextFollowups && <>
                {choice("contextFollowupSensitivity","识别灵敏度",[["strict","严格"],["balanced","平衡"],["sensitive","灵敏"]],"越灵敏，越容易识别含蓄的跟进意图")}
                {choice("contextFollowupTiming","跟进时机",[["natural","自然"],["conservative","保守"]],"保守模式会晚些联系")}
            </>}
            {number("maxHistory","参考最近聊天","条",5,100)}
            {number("followUpThresholdMinutes","逾期后追问","分钟",0,99999)}
        </>}
    </>;
    return <div className="letters-groups">
        <h3>角色设置</h3>
        <div className="menu-group">
            <label className="menu-item">
                <span className="chat-info-icon" style={{ "--icon-color": colors.api } as CSSProperties}><UserRound size={22} strokeWidth={1.75}/></span>
                <span className="menu-label-group"><span className="menu-label">当前角色</span></span>
                {p.roles.length ? <select data-picker="inline" value={p.role} onChange={e => p.selectRole(e.target.value)}>
                    {p.roles.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select> : <span className="menu-desc">请先添加角色</span>}
            </label>
            {p.role && row("role", Bell, colors.voice, "角色独立设置", s.enabled ? "已开启" : "已关闭")}
        </div>
        {p.role && <h3>约定与履约</h3>}
        {p.role && <div className="menu-group">
            {row("pending", CalendarCheck, colors.embedding, "待履约", <Records node={p.pendingCount}/>)}
            {row("recovery", RotateCcw, colors.regex, "履约补救")}
            {row("history", History, colors.memory, "全部履约记录", p.history + " 条")}
            <div className="menu-item letters-scan-row">
                <span className="chat-info-icon" style={{ "--icon-color": colors.api } as CSSProperties}><ScanText size={22} strokeWidth={1.75}/></span>
                <span className="menu-label-group"><span className="menu-label">扫描历史约定</span>
                    <span className="menu-desc">{p.scanHint || "使用时间来信 API 扫描当前单聊"}</span></span>
                <button type="button" className="letters-scan" aria-label="扫描历史约定" disabled={!!p.scanHint} onClick={p.scan}>扫描</button>
            </div>
        </div>}
        <h3>运行诊断</h3>
        <div className="menu-group">{row("logs", ClipboardList, colors.preset, "运行日志", p.logs + " 条")}</div>
    </div>;
}

export function mountLettersSettings(el: HTMLElement) {
    const root = createRoot(el);
    return {
        render: (props: Props) => root.render(<LettersSettings {...props}/>),
        dispose: () => queueMicrotask(() => root.unmount()),
    };
}
