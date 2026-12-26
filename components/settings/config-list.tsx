"use client";

import { ChevronRight, FileEdit, Trash2, User } from "lucide-react";
import { SwipeActionRow, useSwipeActions } from "../ui/swipe-actions";
import { useIOSControls } from "@/lib/system-style";

type Item = {id: string; name: string; detail: string; avatar?: string | null};

export function ConfigList({items, edit, requestDelete}: {
  items: Item[]; edit: (id: string) => void; requestDelete: (id: string) => void;
}) {
  const ios = useIOSControls();
  const swipe = useSwipeActions(76, {dismissible:true});
  return <div className={ios ? "system-config-list" : "grid grid-cols-2 gap-3"}>
    {items.map(({id, name, detail, avatar}) => {
      const portrait = avatar !== undefined && (avatar
        ? <img src={avatar} alt="" className="h-9 w-9 rounded-full object-cover shrink-0" />
        : <span className="h-9 w-9 rounded-full bg-[var(--c-page-body-bg)] text-[var(--c-icon)] grid place-items-center shrink-0"><User size={18}/></span>);
      const copy = <span className="min-w-0 flex flex-col gap-1">
        <span className="truncate text-[calc(14.4px*var(--app-text-scale,1))] font-bold leading-tight text-[var(--c-text-title)]">{name}</span>
        <span className="menu-desc truncate">{detail}</span>
      </span>;
      if (ios) return (
        <SwipeActionRow key={id} id={id} controller={swipe}
          actions={<button type="button" className="ui-swipe-action" data-variant="danger"
            onClick={() => {swipe.close(); requestDelete(id);}}>删除</button>}>
          <button type="button" className="system-config-item" aria-label={`编辑 ${name}`}
            onKeyDown={e => {if (e.key === "Delete") requestDelete(id);}}
            onClick={() => swipe.isOpen(id) ? swipe.close() : edit(id)}>
            {portrait}{copy}<ChevronRight size={17}/>
          </button>
        </SwipeActionRow>
      );
      return (
        <div key={id} className="ui-config-card min-w-0 cursor-pointer overflow-hidden"
          style={{aspectRatio:"3 / 2",padding:12,justifyContent:"space-between"}}
          role="button" tabIndex={0} aria-label={`编辑 ${name}`} onClick={() => edit(id)}
          onKeyDown={event => {
            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault(); edit(id);
            }
          }}>
          {copy}
          <div className="flex gap-2 shrink-0 items-center justify-end">
            {portrait && <span className="mr-auto">{portrait}</span>}
            <button type="button" aria-label={`编辑 ${name}`} className="ui-link-btn"
              onClick={event => {event.stopPropagation();edit(id);}}><FileEdit size={18}/></button>
            <button type="button" aria-label={`删除 ${name}`} className="ui-link-btn" data-variant="danger"
              onClick={event => {event.stopPropagation();requestDelete(id);}}><Trash2 size={18}/></button>
          </div>
        </div>
      );
    })}
  </div>;
}
