"use client";

import { FileEdit, Trash2, User } from "lucide-react";

type Item = {id: string; name: string; detail: string; avatar?: string | null};

export function ConfigList({items, edit, requestDelete}: {
  items: Item[]; edit: (id: string) => void; requestDelete: (id: string) => void;
}) {
  return <div className="grid grid-cols-2 gap-3">
    {items.map(({id, name, detail, avatar}) => {
      const portrait = avatar !== undefined && (avatar
        ? <img src={avatar} alt="" className="h-9 w-9 rounded-full object-cover shrink-0" />
        : <span className="h-9 w-9 rounded-full bg-[var(--c-page-body-bg)] text-[var(--c-icon)] grid place-items-center shrink-0"><User size={18}/></span>);
      const copy = <span className="min-w-0 flex flex-col gap-1">
        <span className="truncate text-[calc(14.4px*var(--app-text-scale,1))] font-bold leading-tight text-[var(--c-text-title)]">{name}</span>
        <span className="menu-desc truncate">{detail}</span>
      </span>;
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
