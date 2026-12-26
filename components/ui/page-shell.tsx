"use client";

import {useLayoutEffect, useRef, type ReactNode, type Ref} from "react";
import {useAppBack} from "@/lib/back-navigation";
import { ChevronLeft } from "lucide-react";

type PageShellProps = {
  title?: ReactNode;
  onBack?: () => void;
  leftAction?: ReactNode;
  rightAction?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyRef?: Ref<HTMLDivElement>;
  clearHeader?: boolean;
  systemSettings?: boolean;
  largeTitleKey?: string;
  backContent?: ReactNode;
};

export function PageShell({ title = "", onBack, leftAction, rightAction, children, footer, className, bodyRef, clearHeader = false, backContent, largeTitleKey, systemSettings }: PageShellProps) {
  const root=useRef<HTMLDivElement>(null);
  const compactTitle = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    const body = node?.querySelector<HTMLElement>(":scope > .page-body");
    const compact = compactTitle.current;
    if (!largeTitleKey || title || !node || !body || !compact) return;
    const heading = body.querySelector<HTMLElement>(".native-settings-page-title, h1");
    if (!heading) return;
    compact.textContent = heading.textContent;
    let threshold = 0;
    const sync = () => node.toggleAttribute("data-compact-title", body.scrollTop >= threshold);
    const measure = () => {
      const edge = node.querySelector(".page-header")?.getBoundingClientRect().bottom;
      if (edge === undefined) return;
      threshold = Math.max(1, body.scrollTop + heading.getBoundingClientRect().bottom - edge - 8);
      sync();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(heading);
    observer.observe(body);
    body.addEventListener("scroll", sync, { passive: true });
    return () => {
      observer.disconnect();
      body.removeEventListener("scroll", sync);
      node.removeAttribute("data-compact-title");
    };
  }, [largeTitleKey, title]);
  useAppBack(()=>onBack?.(),()=>!!onBack&&!!root.current?.getClientRects().length,20);
  return (
    <div ref={root} data-system-settings={systemSettings || undefined} className={`page-shell ${className ?? ""}`}>
      <header
        className={clearHeader ? "moments-clear-header" : "page-header"}
        data-ui={clearHeader ? "moments-header" : "header"}
        style={clearHeader ? {
          position: "absolute", top: 0, left: 0, right: 0, zIndex: 20,
          display: "flex", flexDirection: "column", background: "transparent",
          backdropFilter: "none", WebkitBackdropFilter: "none", boxShadow: "none",
        } : undefined}
      >
        <div className="page-header-safe-area" style={clearHeader ? { background: "transparent", backdropFilter: "none", WebkitBackdropFilter: "none" } : undefined} />
        <div className="page-header-content" style={clearHeader ? { background: "transparent", backdropFilter: "none", WebkitBackdropFilter: "none" } : undefined}>
          {onBack ? (
            <button className="page-back-btn" type="button" onClick={onBack} aria-label="返回">
              {backContent ?? <ChevronLeft size={24} strokeWidth={1.5} />}
            </button>
          ) : leftAction ? (
            <span>{leftAction}</span>
          ) : (
            <span style={{ width: 40 }} />
          )}
          <span className="page-title">{largeTitleKey && !title ? <span ref={compactTitle} aria-hidden="true" className="settings-compact-title" /> : title}</span>
          <span className="page-header-right">{rightAction ?? <span style={{ width: 40 }} />}</span>
        </div>
      </header>
      <div ref={bodyRef} className="page-body" data-ui="body">
        {children}
      </div>
      {footer}
    </div>
  );
}

/**
 * Floating overlay header for canvas-style pages (e.g. character page).
 * Uses absolute positioning + pointer-events-none so the canvas beneath
 * remains interactive. The back button uses pointer-events-auto.
 */
type PageOverlayHeaderProps = {
  title: ReactNode;
  onBack: () => void;
  rightAction?: ReactNode;
  className?: string;
};

export function PageOverlayHeader({ title, onBack, rightAction, className }: PageOverlayHeaderProps) {
  return (
    <header className={`page-header pointer-events-none absolute top-0 left-0 right-0 z-10 ${className ?? ""}`}>
      <div className="page-header-safe-area" />
      <div className="page-header-content">
        <button className="page-back-btn pointer-events-auto" type="button" onClick={onBack} aria-label="返回">
          <ChevronLeft size={24} strokeWidth={1.5} />
        </button>
        <span className="page-title">{title}</span>
        <span className="page-header-right pointer-events-auto">{rightAction ?? <span style={{ width: 40 }} />}</span>
      </div>
    </header>
  );
}
