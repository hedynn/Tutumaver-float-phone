"use client";

import type { ReactNode } from "react";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { type LucideIcon, X, Check } from "lucide-react";

/* ── Confirm Dialog (center) ── */
export type ConfirmDialogProps = {
  title: string;
  message?: string;
  icon?: LucideIcon;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "action" | "default";
  overlayClassName?: string;
  dialogClassName?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "确认",
  cancelLabel = "取消",
  variant = "default",
  overlayClassName,
  dialogClassName,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const action = variant === "danger" && confirmLabel === "确认删除" ? "删除" : confirmLabel;
  return (
    <div className={`modal-overlay native-alert-overlay ${overlayClassName ?? ""}`} data-ui="modal" onClick={onCancel}>
      <div className={`modal-dialog native-confirm-dialog ${dialogClassName ?? ""}`} data-ui="modal-dialog" role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" data-ui="modal-header">
          <h3 className="modal-title">{title}</h3>
        </div>
        {message && <div className="modal-body" data-ui="modal-body"><p>{message}</p></div>}
        <div className="modal-footer" data-ui="modal-footer">
          {cancelLabel && <button type="button" className="ui-btn ui-btn-ghost" onClick={onCancel}>{cancelLabel}</button>}
          <button type="button" className={`ui-btn ui-btn-${variant === "default" ? "primary" : variant}`} onClick={onConfirm}>{action}</button>
        </div>
      </div>
    </div>
  );
}

/* ── Content Dialog (center, custom body) ── */
export type ContentDialogProps = {
  title: string;
  className?: string;
  confirmDisabled?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
};

export function ContentDialog({
  title,
  className,
  confirmDisabled,
  confirmLabel = "\u4FDD\u5B58",
  cancelLabel = "\u53D6\u6D88",
  onConfirm,
  onCancel,
  children,
}: ContentDialogProps) {
  return (
    <div className="modal-overlay" data-ui="modal" onClick={onCancel}>
      <div className={`modal-dialog native-content-dialog ${className ?? ""}`} role="dialog" aria-modal="true" aria-label={title} data-ui="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" data-ui="modal-header">
          <h3 className="modal-title">{title}</h3>
        </div>
        <div className="modal-body" data-ui="modal-body" style={{ textAlign: "left", width: "100%" }}>
          {children}
        </div>
        <div className="modal-footer" data-ui="modal-footer">
          {cancelLabel && <button className="ui-btn ui-btn-outline" onClick={onCancel}>{cancelLabel}</button>}
          {confirmLabel && <button className="ui-btn ui-btn-primary" disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel}</button>}
        </div>
      </div>
    </div>
  );
}

/* ── Bottom Sheet ── */
export type BottomSheetProps = {
  compact?: boolean;
  closeLabel?: string;
  title: string;
  onClose: () => void;
  onDone?: () => void;
  children: ReactNode;
};

export function BottomSheet({
  compact,
  closeLabel = "取消",
  title,
  onClose,
  onDone,
  children,
}: BottomSheetProps) {
  const body = useRef<HTMLDivElement>(null);
  const [short, setShort] = useState(compact ?? false);
  useLayoutEffect(() => {
    const node = body.current;
    if (!node || compact !== undefined) return;
    // Decide once per presentation, so expanding a section never moves the dialog.
    setShort(node.scrollHeight <= 280 && !node.querySelector("textarea, video, canvas"));
  }, [compact, title]);
  const centered = compact ?? short;
  return (
    <div className={centered ? "modal-overlay native-alert-overlay" : "modal-overlay modal-overlay-bottom native-sheet-overlay"} data-ui="modal" onClick={onClose}>
      <div data-single-action={centered && !onDone ? "true" : undefined} className={centered ? "modal-sheet native-compact-panel" : "modal-sheet native-action-sheet"} data-ui="modal-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" data-ui="modal-header">
          <button type="button" aria-label="关闭" className="modal-header-btn modal-header-btn-muted" onClick={onClose}><X size={18} /></button>
          <h3 className="modal-title">{title}</h3>
          {onDone ? (
            <button type="button" aria-label="完成" className="modal-header-btn modal-header-btn-action" onClick={onDone}><Check size={18} /></button>
          ) : (
            <span style={{ width: 28 }} />
          )}
        </div>
        <div ref={body} className="modal-body" data-ui="modal-body">
          {children}
        </div>
        {centered && !onDone && <button type="button" className="native-panel-close" onClick={onClose}>{closeLabel}</button>}
      </div>
    </div>
  );
}

/* ── Text Expand Modal ── */
export function TextExpandModal({
  title,
  value,
  onChange,
  placeholder,
  className,
  onClose,
}: {
  title: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => { setDraft(value); }, [value]);

  return (
    <div className="modal-overlay" data-ui="modal" onClick={onClose}>
      <div className="modal-expand" data-ui="modal-expand" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" data-ui="modal-header">
          <button className="modal-header-btn modal-header-btn-muted" onClick={onClose}><X size={18} /></button>
          <span className="modal-header-title">{title}</span>
          <button className="modal-header-btn modal-header-btn-action" onClick={() => { onChange(draft); onClose(); }}><Check size={18} /></button>
        </div>
        <div className="modal-expand-body" data-ui="modal-body">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            className={`ui-textarea ${className ?? ""}`}
          />
        </div>
      </div>
    </div>
  );
}
