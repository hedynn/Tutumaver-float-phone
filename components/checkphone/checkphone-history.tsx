"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { BottomSheet, ConfirmDialog } from "@/components/ui";
import { SwipeActionRow, useSwipeActions } from "@/components/ui/swipe-actions";
import { canDeletePhoneItem, deletablePhoneItemIds, historyLabels, isGeneratedRow, type HistoryTarget } from "@/lib/checkphone-history";
import { deleteGeneratedItems } from "@/lib/checkphone-storage";
import { isCheckPhoneRefreshing } from "@/lib/checkphone-refresh-tracker";
import type { CheckPhoneSnapshot } from "@/lib/checkphone-config";

type Entry = Record<string, unknown> & {id:string};
type Pending = { snapshot: CheckPhoneSnapshot; targets: HistoryTarget[]; label: string; bulk: boolean };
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
  const listRef = useRef<HTMLDivElement>(null);
  const revealId = useRef<string | null>(null);
  const [open,setOpen] = useState(false);
  const [section,setSection] = useState("");
  const [parent,setParent] = useState("");
  const [limit,setLimit] = useState(40);
  const [pending,setPending] = useState<Pending | null>(null);
  const [selection,setSelection] = useState<{owner:CheckPhoneSnapshot<T> | null; ids:Set<string>}>(()=>({owner:null,ids:new Set()}));
  // Derive checked IDs only from the exact snapshot that owned the selection.
  // Passive cleanup alone could expose reused IDs on a concurrent replacement.
  const checked = selection.owner===snapshot && !loading ? selection.ids : new Set<string>();
  function setChecked(value: Set<string> | ((previous:Set<string>)=>Set<string>)) {
    setSelection(previous=>({owner:snapshot,ids:typeof value==="function"
      ? value(previous.owner===snapshot ? previous.ids : new Set<string>()) : value}));
  }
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
  const visible: Entry[] = !open ? [] : root
    ? (Array.isArray(root[child]) ? root[child] as Entry[] : []).filter(r=>r && isGeneratedRow(r.id))
    : Array.from(group?.values() ?? []);
  const targetFor = (item:Entry):HistoryTarget => root ? {section:selected,id:root.id,child,childId:item.id} : {section:selected,id:item.id};
  const eligibleSections = useMemo(() => {
    const result = new Map<string,Set<string>>();
    if (snapshot) for (const key of sections.keys()) {
      result.set(key,deletablePhoneItemIds(snapshot.appId,snapshot.payload,key));
    }
    return result;
  },[snapshot,sections]);
  const eligibleChildren = useMemo(() => snapshot && root
    ? deletablePhoneItemIds(snapshot.appId,snapshot.payload,selected,{id:root.id,child})
    : new Set<string>(),[snapshot,root,selected,child]);
  const isDeletable = (target:HistoryTarget) => !target.child
    ? !!eligibleSections.get(target.section)?.has(target.id)
    : target.section===selected && target.id===root?.id && target.child===child
      ? !!target.childId && eligibleChildren.has(target.childId)
      : !!snapshot && canDeletePhoneItem(snapshot.appId,snapshot.payload,target);
  const selectable = visible.filter(item=>isDeletable(targetFor(item)));
  const selectedItems = selectable.filter(item=>checked.has(item.id));
  const allSelected = selectable.length>0 && selectedItems.length===selectable.length;
  function resetSelection() { setSelection({owner:null,ids:new Set()}); }
  function closePanel() { setOpen(false); resetSelection(); }
  function toggle(item:Entry) {
    if (!isDeletable(targetFor(item)) || loading || pending || saving.current) return;
    setChecked(previous=>{const next=new Set(previous);if(next.has(item.id))next.delete(item.id);else next.add(item.id);return next;});
  }
  function cancelPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancelPress, [snapshot, loading]);
  // A generation/import replaces the snapshot. Never keep a selection of
  // old IDs across that boundary, even if the new snapshot reuses the IDs.
  useEffect(() => { resetSelection(); }, [snapshot, loading]);
  // The long-pressed row may be beyond the first page. Render and reveal it
  // once inside the sheet so an automatic selection is never hidden.
  useLayoutEffect(() => {
    const list = listRef.current;
    const id = revealId.current;
    if (!open || !list || !id) return;
    revealId.current = null;
    const row = Array.from(list.querySelectorAll<HTMLElement>("[data-history-item]")).find(el=>el.dataset.historyItem===id);
    if (!row) return;
    const viewport = list.getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    if (bounds.bottom>viewport.bottom) list.scrollTop += bounds.bottom-viewport.bottom;
    else if (bounds.top<viewport.top) list.scrollTop -= viewport.top-bounds.top;
  },[open,limit,selected]);
  function hold(key:string, id:string) {
    if (loading || pending || saving.current || !sections.get(key)?.has(id)) return {};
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
          // The long-pressed record starts the category's selection. Protected
          // containers can still be opened to manage their generated children.
          if (eligibleSections.get(key)?.has(id)) setChecked(new Set([id]));
          const index = Array.from(sections.get(key)?.keys() ?? []).indexOf(id);
          if (index>=40) setLimit(Math.ceil((index+1)/40)*40);
          revealId.current=id;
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
    swipe.close();
    resetSelection();
    revealId.current=null;
    setSection(key);
    setParent(id);
    setLimit(40);
  }
  function ask(target:HistoryTarget,item:Entry) {
    if (!snapshot || loading || pending || saving.current || !isDeletable(target)) return;
    swipe.close();
    setPending({snapshot,targets:[target],label:describe(item),bulk:false});
  }
  function askBulk() {
    if (!snapshot || loading || pending || saving.current || !selectedItems.length) return;
    swipe.close();
    setPending({snapshot,targets:selectedItems.map(targetFor),
      label:selectedItems.length===1 ? describe(selectedItems[0]) : root?"仅删除当前列表选中的生成内容。":"仅删除当前分类选中的生成内容。",
      bulk:selectedItems.length>1});
  }
  async function remove() {
    if (!pending || saving.current) return;
    saving.current = true;
    try {
      const next = snapshot && snapshot === pending.snapshot && !loading && !isCheckPhoneRefreshing(snapshot.id)
        ? await deleteGeneratedItems(snapshot,pending.targets) : null;
      if (next) {
        resetSelection();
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
    // Generated containers with protected descendants remain browsable, but
    // cannot be removed as a whole.
    if (!isDeletable(target)) return nested ? element : card(key,item,element);
    const id = ["cp",nested ? "manager" : "list",key,target.id,target.childId].join(":");
    return <SwipeActionRow key={id} id={id} controller={swipe} slideActions disabled={loading}
      actions={<button type="button" className="ui-swipe-action" data-variant="delete"
        onClick={() => ask(target,entry)}><Trash2 size={17}/>删除</button>}>
      {nested ? element : card(key,item,element)}
    </SwipeActionRow>;
  }
  const target = pending?.targets[0];
  const warning = target?.child ? "" : target?.section === "albums" ? "相簿内的照片也会删除。" :
    ["currentBooks","libraryBooks"].includes(target?.section ?? "") ? "移除最后一份书籍时，也会删除相关书摘和笔记。" :
    pending?.targets.some(t=>sections.get(t.section)?.get(t.id)?.messages || sections.get(t.section)?.get(t.id)?.comments)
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
    {open && snapshot && <BottomSheet title="管理生成内容" onClose={closePanel}
      headerAction={<button type="button" className="modal-header-btn cp-history-delete-action"
        aria-label="删除选中内容" disabled={loading || !!pending || !selectedItems.length}
        onClick={askBulk}><Trash2 size={18}/></button>}>
      <div className="cp-history-panel">
        {root ? <button className="cp-history-back" type="button" onClick={()=>change(selected)}>
          <ChevronLeft size={16}/>返回{child==="messages"?"会话":"列表"}</button> :
          <div className="cp-history-tabs">{Array.from(sections,([key,items])=>
            <button type="button" key={key} aria-pressed={key===selected} onClick={()=>{if(key!==selected)change(key);}}>
              {key==="highlights" && snapshot.appId==="reading" ? "书摘" : key==="notes" && snapshot.appId==="notes" ? "备忘录" : historyLabels[key]} {items.size}
            </button>)}</div>}
        {visible.length>0 && <div className="cp-history-selection-toolbar">
          <button type="button" onClick={()=>setChecked(allSelected ? new Set() : new Set(selectable.map(item=>item.id)))}
            disabled={!selectable.length || loading || !!pending}>{allSelected?"取消全选":root?"全选当前列表":"全选当前分类"}</button>
          <span aria-live="polite">已选 {selectedItems.length} / {selectable.length}</span>
        </div>}
        <div className="cp-history-list" key={selected+parent} ref={listRef}>
          {!visible.length && <p>没有可删除的生成内容</p>}
          {visible.slice(0,limit).map(item=>{
            const detail = !root && (Array.isArray(item.messages) ? "消息" : Array.isArray(item.comments) ? "评论" : "");
            const deletable = isDeletable(targetFor(item));
            return <div className="cp-history-management-row" key={item.id} data-history-item={item.id}
              data-selected={deletable && checked.has(item.id)}>
              <button type="button" className="cp-history-select-row" aria-pressed={deletable && checked.has(item.id)}
                disabled={!deletable || loading || !!pending} onClick={()=>toggle(item)}>
                <span className="cp-history-select-label">{describe(item)}{!deletable && <small>含受保护或无法安全删除的记录</small>}</span>
              </button>
              {detail && <button className="cp-history-detail" type="button" onClick={()=>change(selected,item.id)}>
                {detail}<ChevronRight size={14}/></button>}
            </div>;
          })}
          {visible.length>limit && <button type="button" onClick={()=>setLimit(limit+40)}>显示更多</button>}
        </div>
      </div>
    </BottomSheet>}
    {pending && <ConfirmDialog title={pending.bulk ? "删除选中的 "+pending.targets.length+" 项生成内容？" : "删除这条生成内容？"} variant="danger" message={pending.label+"\n"+warning}
      confirmLabel="删除" cancelLabel="取消" onConfirm={remove} onCancel={()=>{if(!saving.current)setPending(null);}}/>}
  </div>;
  return { row, panel, card, hold };
}
