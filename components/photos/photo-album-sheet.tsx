"use client";

import { useState } from "react";
import { Check, FolderPlus, X } from "lucide-react";
import type { PhotoAlbum } from "@/lib/photo-library-types";
import { createPhotoAlbum, renamePhotoAlbum, setPhotoAlbumMembership } from "@/lib/photo-library-storage";

type Props = {
  characterId: string;
  albums: PhotoAlbum[];
  photoIds: string[];
  origin?: PhotoAlbum["origin"];
  onClose: () => void;
  mode?: "create" | "rename";
  albumId?: string;
  onCreated?: (id: string) => void;
};

export function PhotoAlbumSheet({ characterId, albums, photoIds, origin, onClose, mode, albumId, onCreated }: Props) {
  const ownAlbums = albums.filter(album => album.characterId === characterId && album.origin === origin);
  const target = mode === "rename" ? ownAlbums.find(album => album.id === albumId) : undefined;
  const [creatingFromSelection, setCreatingFromSelection] = useState(false);
  const [name, setName] = useState(target?.name || "");
  const editing = Boolean(mode || creatingFromSelection);
  const title = mode === "rename" ? "重命名相册" : editing ? "新建相册" : "加入相册";
  const submit = () => {
    if (!name.trim()) return;
    if (mode === "rename") {
      if (!target) return;
      renamePhotoAlbum(target.id, name);
    } else {
      const album = createPhotoAlbum(characterId, name, photoIds, origin);
      if (!album) return;
      if (!creatingFromSelection) onCreated?.(album.id);
    }
    onClose();
  };
  const back = () => {
    if (creatingFromSelection) { setCreatingFromSelection(false); setName(""); }
    else onClose();
  };

  return <div className="photos-sheet-backdrop" onClick={onClose}>
    <section className="photos-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={event => event.stopPropagation()}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); back(); } }}>
      <header className="photos-sheet-header">
        <button type="button" onClick={back} aria-label={creatingFromSelection ? "返回加入相册" : "关闭"}><X size={19} /></button>
        <div><strong>{title}</strong></div>
        {editing ? <button type="button" onClick={submit} disabled={!name.trim() || (mode === "rename" && !target)}>保存</button>
          : <button type="button" onClick={onClose}>完成</button>}
      </header>
      <div className="photos-sheet-scroll">
        {editing ? <form className="photos-album-create" onSubmit={event => { event.preventDefault(); submit(); }}>
          <label className="photos-edit-row"><span>相册名称</span><input maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="输入名称" /></label>
        </form> : <>
          <button type="button" className="photos-stack-create" onClick={() => setCreatingFromSelection(true)}><FolderPlus size={20} aria-hidden="true" />新建相册</button>
          {ownAlbums.length > 0 ? <div>{ownAlbums.map(album => {
            const selected = photoIds.length > 0 && photoIds.every(id => album.photoIds.includes(id));
            const partial = !selected && photoIds.some(id => album.photoIds.includes(id));
            return <div className="photos-subalbum-row" key={album.id}>
              <button type="button" className="photos-subalbum-name" aria-pressed={selected} disabled={!photoIds.length} onClick={() => setPhotoAlbumMembership(album.id, photoIds, !selected)}>
                <span><strong>{album.name}</strong><small>{album.photoIds.length} 张{partial ? " · 部分已加入" : ""}</small></span>
                <i className={selected ? "is-selected" : ""}>{selected ? <Check size={14} /> : null}</i>
              </button>
            </div>;
          })}</div> : null}
        </>}
      </div>
    </section>
  </div>;
}
