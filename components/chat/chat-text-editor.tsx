"use client";

import type { KeyboardEventHandler, ReactNode, Ref } from "react";

/** Three online editing tools use the same presentation surface. The actual
 * Kakao room opts into the native-like editor, separate from bubble styling.
 * Existing custom/ordinary room classes, controls and callbacks are retained. */
export function ChatTextEditor({
  layerRef, mode, nativeSurface, title, description, value, onChange, onClose,
  readOnly, closeDisabled, textareaLabel, onKeyDown, children,
}: {
  layerRef: Ref<HTMLDivElement>;
  mode: "reply" | "message" | "recovery";
  nativeSurface: boolean;
  title: string;
  description: string;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  readOnly?: boolean;
  closeDisabled?: boolean;
  textareaLabel?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  const wholeReply = mode === "reply";
  const heading = <div className="flex flex-col gap-1">
    <span className={nativeSurface ? "chat-text-editor-title" : "menu-label chat-text-editor-title"}>{title}</span>
    <span className={nativeSurface ? "chat-text-editor-description" : "menu-desc !mt-0 chat-text-editor-description"}>{description}</span>
  </div>;
  return <div ref={layerRef}
    className={wholeReply ? "chat-html-overlay chat-reply-editor" : "chat-html-overlay"}
    data-native-text-editor={nativeSurface ? "" : undefined}
    data-text-editor-mode={mode}
    onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={title}
      className={nativeSurface ? "chat-text-editor-panel" : wholeReply
        ? "g-card w-[min(84vw,420px)] p-4 gap-3 chat-text-editor-panel"
        : "g-card w-[min(84vw,420px)] max-h-[78vh] p-4 flex flex-col gap-3 chat-text-editor-panel"}
      onKeyDown={onKeyDown}
      onClick={event => event.stopPropagation()}>
      {mode === "recovery" ? heading : <div className="flex items-center justify-between gap-3">
        {heading}
        <button onClick={onClose} disabled={closeDisabled}
          className={nativeSurface ? "chat-text-editor-close" : "ui-bare-btn text-[var(--c-icon)] ts-18 leading-none chat-text-editor-close"}
          type="button" aria-label="关闭">✕</button>
      </div>}
      <textarea aria-label={textareaLabel} value={value} readOnly={readOnly}
        onChange={event => onChange(event.target.value)}
        className={nativeSurface ? "chat-text-editor-field" : wholeReply
          ? "w-full min-h-0 resize-none rounded-2xl border border-[var(--c-border)] bg-[var(--c-input)] px-4 py-3 ts-14 text-[var(--c-text)] outline-none chat-text-editor-field"
          : "w-full min-h-[180px] max-h-[52vh] resize-none rounded-2xl border border-[var(--c-border)] bg-[var(--c-input)] px-4 py-3 ts-14 text-[var(--c-text)] outline-none chat-text-editor-field"} />
      <div className="flex justify-end gap-2 chat-text-editor-actions">{children}</div>
    </div>
  </div>;
}
