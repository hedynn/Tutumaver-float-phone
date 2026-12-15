"use client";

import { useState } from "react";
import { Check, Images, X } from "lucide-react";
import type { PhotoRecord } from "@/lib/photo-library-types";

export function PhotoStackSheet({ photos, selectedIds, imageMap, onChoose, onClose }: {
  photos: PhotoRecord[];
  selectedIds: string[];
  imageMap: Record<string, string>;
  onChoose: (coverId?: string) => void;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<string | null>(null);
  const selected = new Set(selectedIds);
  const covers = photos.filter(photo => !selected.has(photo.id) && (!photo.stackId || !photos.some(other => other.id === photo.stackId)));
  const chosen = covers.find(photo => photo.id === choice);
  const canCreate = selected.size > 1;
  if (!covers.length && !canCreate) {
    return <div className="photos-sheet-backdrop">
      <section className="photos-sheet photos-stack-alert" role="dialog" aria-modal="true" aria-label="加入套图" aria-describedby="photos-stack-unavailable">
        <header>加入套图</header>
        <p id="photos-stack-unavailable">没有其他照片可选。至少需要两张照片才能组成套图。</p>
        <button type="button" onClick={onClose}>好</button>
      </section>
    </div>;
  }
  return <div className="photos-sheet-backdrop">
    <section className="photos-sheet photos-stack-dialog" role="dialog" aria-modal="true" aria-label="加入套图">
      <header className="photos-sheet-header">
        <button type="button" onClick={onClose} aria-label="关闭"><X size={19} /></button>
        <div><strong>加入套图</strong></div>
        {covers.length ? <button type="button" disabled={!chosen} onClick={() => chosen && onChoose(chosen.id)}>加入</button> : null}
      </header>
      <div className="photos-sheet-scroll">
        {covers.length > 0 ? <>
          <p className="photos-note photos-stack-hint">选择一张照片当封面，或加入已有套图。</p>
          <div className="photos-stack-picker">{covers.map(photo => {
            const count = photos.filter(item => item.stackId === photo.id).length + 1;
            const name = photo.seriesId || photo.displayName;
            return <button type="button" key={photo.id} aria-label={count > 1 ? `加入${name || "包含 " + count + " 张照片的套图"}` : `选择${name || "照片"}作为套图封面`} aria-pressed={choice === photo.id} onClick={() => setChoice(photo.id)}>
              <span className="photos-stack-option-image">
                {imageMap[photo.assetId] ? <img src={imageMap[photo.assetId]} alt="" /> : <Images size={25} aria-hidden="true" />}
                {choice === photo.id ? <i><Check size={14} aria-hidden="true" /></i> : null}
              </span>
              <span className="photos-stack-option-caption">{name ? <>{name} <small>· {count} 张</small></> : count > 1 ? `套图 · ${count} 张` : "单张照片"}</span>
            </button>;
          })}</div>
        </> : null}
        {canCreate ? <button type="button" className="photos-stack-create" onClick={() => onChoose()}><Images size={16} aria-hidden="true" />用已选 {selected.size} 张照片新建套图</button> : null}
      </div>
    </section>
  </div>;
}
