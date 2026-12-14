"use client";

import { ChevronLeft, MoreHorizontal, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export type PhotoHeaderAction = {
  id: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
};

export function PhotoHeader({ title, caption, backLabel = "返回", onBack, actions }: {
  title: string;
  caption?: string;
  backLabel?: string;
  onBack: () => void;
  actions: PhotoHeaderAction[];
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const menuAreaRef = useRef<HTMLDivElement>(null);
  const keyboardMenu = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onPointerOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuAreaRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerOutside);
    if (keyboardMenu.current) menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    return () => document.removeEventListener("pointerdown", onPointerOutside);
  }, [open]);

  function handleMenuKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!open) { keyboardMenu.current = true; setOpen(true); return; }
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }

  return (
    <header className="photos-topbar">
      <button type="button" className="photos-nav-button" aria-label={backLabel} onClick={() => { closeMenu(); onBack(); }}>
        <ChevronLeft size={22} strokeWidth={2} aria-hidden="true" />
      </button>
      <div className="photos-topbar-title">
        <h1>{title}</h1>
        {caption ? <span>{caption}</span> : null}
      </div>
      <div className="photos-nav-menu-area" ref={menuAreaRef} onKeyDown={handleMenuKeys} onBlur={event => {
        if (open && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) closeMenu();
      }}>
        <button type="button" className="photos-nav-button" ref={triggerRef} aria-label="更多照片操作"
          aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={event => { keyboardMenu.current = event.detail === 0; setOpen(value => !value); }}>
          <MoreHorizontal size={20} strokeWidth={2.2} aria-hidden="true" />
        </button>
        {open ? (
          <div className="photos-nav-menu" id={menuId} ref={menuRef} role="menu" aria-label="照片操作">
            {actions.map(({ id, label, icon: Icon, run, danger, disabled }) => (
              <button type="button" role="menuitem" key={id} disabled={disabled} className={danger ? "photos-nav-menu-danger" : undefined}
                onClick={event => { closeMenu(event.detail === 0); run(); }}>
                <span>{label}</span><Icon size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </header>
  );
}
