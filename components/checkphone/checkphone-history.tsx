"use client";

import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { ChevronLeft, Trash2 } from "lucide-react";
import { BottomSheet, ConfirmDialog } from "@/components/ui";
import { SwipeActionRow, useSwipeActions } from "@/components/ui/swipe-actions";
import { historyLabels, isGeneratedRow, type HistoryTarget } from "@/lib/checkphone-history";
import { deleteGeneratedItem } from "@/lib/checkphone-storage";
import { isCheckPhoneRefreshing } from "@/lib/checkphone-refresh-tracker";
import type { CheckPhoneSnapshot } from "@/lib/checkphone-config";

type Entry = Record<string, unknown> & {id:string};
type Pending = { snapshot: CheckPhoneSnapshot; target: HistoryTarget; label: string };
function describe(item: Entry) {
  const heading = item.name || item.sender || item.shopName || item.subject || item.title || item.authorLabel || item.authorName || item.merchantLabel;
  const detail = item.text || item.body || item.caption || item.preview || item.quote || item.transcript || item.description ||
    item.summary || item.note || item.artist || item.createdAt || item.timeLabel || item.updatedLabel;
  return [heading,detail].filter(Boolean).join(" · ").slice(0,120) || item.id;
}

export function usePhoneHistory<T>(snapshot: CheckPhoneSnapshot<T> | null, update: (s: CheckPhoneSnapshot<T>) => void,
  loading: boolean) {
  const swipe = useSwipeActions(62,{dismissible:true});
  const press = useRef<{timer:number; x:number; y:number; pointer:number} | null>(null);
  const consumed = useRef(false);
  const [focus,setFocus] = useState("");
  const [open,setOpen] = useState(false);
  const [section,setSection] = useState("");
  const [parent,setParent] = useState("");
  const [limit,setLimit] = useState(40);
  const [pending,setPending] = useState<Pending | null>(null);
  const saving = useRef(false);
  const sections = useMemo(() => {
    const result = new Map<string,Map<string,Entry>>();
    if (!snapshot?.payload) return result;
    for (const [key,values] of Object.entries(snapshot.payload)) {
      if (!Object.hasOwn(historyLabels,key) || !Array.isArray(values)) continue;
      const entries = new Map<string,Entry>();
      for (const item of values) if (item && isGeneratedRow(item.id)) entries.set(item.id,item);
      if (entries.size) result.set(key,entries);
    }
    return result;
  },[snapshot]);
  const selected = sections.has(section) ? section : sections.keys().next().value ?? "";
  const group = sections.get(selected);
  const root = group?.get(parent);
  const child = Array.isArray(root?.messages) ? "messages" : "comments";
  const focused = group?.get(focus);
  const visible: Entry[] = !open ? [] : focused ? [focused] : root
    ? (root[child] as Entry[]).filter(r=>isGeneratedRow(r.id))
    : Array.from(group?.values() ?? []);
  function cancelPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancelPress, [snapshot, loading]);
  function hold(key:string, id:string) {
    if (loading || !sections.get(key)?.has(id)) return {};
    return {
      "data-cp-hold": key,
      onContextMenu:(e:React.MouseEvent)=>e.preventDefault(),
      onPointerDown:(e: React.PointerEvent) => {
        cancelPress();
        consumed.current = false;
        if (!e.isPrimary || e.button !== 0) return;
        const timer = window.setTimeout(()=>{
          consumed.current = true;
          change(key);
          setFocus(id);
          setOpen(true);
          press.current = null;
        }, 500);
        press.current = {timer,x:e.clientX,y:e.clientY,pointer:e.pointerId};
      },
      onPointerMove:(e: React.PointerEvent) => {
        const start = press.current;
        if (start && (e.pointerId !== start.pointer || Math.hypot(e.clientX-start.x,e.clientY-start.y)>9)) cancelPress();
      },
      onPointerLeave:cancelPress, onPointerCancel:cancelPress, onPointerUp:cancelPress,
      onClickCapture:(e:React.MouseEvent)=>{
        if (consumed.current && e.detail) {
          consumed.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      },
    };
  }
  function card(key:string,item:{id:string},element:ReactElement) {
    if (!sections.get(key)?.has(item.id)) return element;
    return <div key={item.id} style={{display:"contents"}} {...hold(key,item.id)}>{element}</div>;
  }
  function change(key:string, id="") {
    setFocus("");
    swipe.close();
    setSection(key);
    setParent(id);
    setLimit(40);
  }
  function ask(target:HistoryTarget,item:Entry) {
    if (!snapshot || loading || saving.current) return;
    swipe.close();
    setPending({snapshot,target,label:describe(item)});
  }
  async function remove() {
    if (!pending || saving.current) return;
    saving.current = true;
    try {
      const next = snapshot && snapshot === pending.snapshot && !loading && !isCheckPhoneRefreshing(snapshot.id)
        ? await deleteGeneratedItem(snapshot,pending.target) : null;
      if (next) {
        if (focus) setOpen(false);
        update(next);
      }
      else window.dispatchEvent(new CustomEvent("global-notice",{detail:"删除未保存，请重新打开后再试。"}));
    } finally {
      saving.current = false;
      setPending(null);
    }
  }
  function row(key:string, item:{id:string}, element:ReactElement, nested?: HistoryTarget) {
    const target = nested ?? {section:key,id:item.id};
    const entry = nested ? item as Entry : sections.get(key)?.get(item.id);
    if (!entry || !isGeneratedRow(item.id)) return element;
    const id = ["cp",nested ? "manager" : "list",key,target.id,target.childId].join(":");
    return <SwipeActionRow key={id} id={id} controller={swipe} slideActions disabled={loading}
      actions={<button type="button" className="ui-swipe-action" data-variant="delete"
        onClick={() => ask(target,entry)}><Trash2 size={17}/>删除</button>}>
      {nested ? element : card(key,item,element)}
    </SwipeActionRow>;
  }
  const target = pending?.target;
  const warning = target?.child ? "" : target?.section === "albums" ? "相簿内的照片也会删除。" :
    ["currentBooks","libraryBooks"].includes(target?.section ?? "") ? "移除最后一份书籍时，也会删除相关书摘和笔记。" :
    target && (sections.get(target.section)?.get(target.id)?.messages || sections.get(target.section)?.get(target.id)?.comments)
      ? "其中的消息或评论也会删除。" : "";
  // Mobile browsers may target the release click at the sheet that just
  // appeared. A new pointer down always starts a genuine interaction.
  const panel = <div style={{display:"contents"}}
    onPointerDownCapture={()=>{consumed.current = false;}}
    onClickCapture={event=>{
      if (!consumed.current || !event.detail) return;
      consumed.current = false;
      event.preventDefault();
      event.stopPropagation();
    }}>
    {open && snapshot && <BottomSheet title={focused ? "选中内容" : "管理生成内容"} onClose={()=>setOpen(false)}>
      <div className="cp-history-panel">
        {focused ? null : root ? <button className="cp-history-back" type="button" onClick={()=>change(selected)}>
          <ChevronLeft size={16}/>返回{child==="messages"?"会话":"列表"}</button> :
          <div className="cp-history-tabs">{Array.from(sections,([key,items])=>
            <button type="button" key={key} aria-pressed={key===selected} onClick={()=>change(key)}>
              {key==="highlights" && snapshot.appId==="reading" ? "书摘" : key==="notes" && snapshot.appId==="notes" ? "备忘录" : historyLabels[key]} {items.size}
            </button>)}</div>}
        <div className="cp-history-list" key={selected+parent}>
          {!visible.length && <p>没有可删除的生成内容</p>}
          {visible.slice(0,limit).map(item=>{
            const detail = !root && (Array.isArray(item.messages) ? "消息" : Array.isArray(item.comments) ? "评论" : "");
            const action = root ? {section:selected,id:root.id,child,childId:item.id} as HistoryTarget : {section:selected,id:item.id};
            return row(selected,item,<div className="cp-history-entry" data-focused={focus===item.id} key={item.id}>
              <span>{describe(item)}</span>
              {detail && <button type="button" onClick={()=>change(selected,item.id)}>{detail}</button>}
              <button type="button" disabled={loading} aria-label={"删除"+describe(item)} onClick={()=>ask(action,item)}>
                {focused ? "删除" : <Trash2 size={17}/>}</button>
            </div>,action);
          })}
          {visible.length>limit && <button type="button" onClick={()=>setLimit(limit+40)}>显示更多</button>}
        </div>
        {focused && <button type="button" onClick={()=>change(selected)}>管理其他内容</button>}
      </div>
    </BottomSheet>}
    {pending && <ConfirmDialog title="删除这条生成内容？" variant="danger" message={pending.label+"\n"+warning}
      confirmLabel="删除" cancelLabel="取消" onConfirm={remove} onCancel={()=>{if(!saving.current)setPending(null);}}/>}
  </div>;
  return { row, panel, card, hold };
}
