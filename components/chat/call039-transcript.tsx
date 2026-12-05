"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { placeChatContextMenu, type ContextMenuAnchor } from "./chat-context-menu-position";
import { splitBilingualText } from "@/lib/bilingual-text";
import { Call039LineView, VIDEO_LONG_PRESS_OPTIONS, type Call039Line } from "./call039-shared-ui";
import {
  ChatContextMenuSurface,
  ChatContextMenuRow,
  ChatContextMenuButton,
} from "./chat-context-menu-surface";

export type Call039Command = "favorite" | "reroll-batch" | "reroll-after" | "delete" | "delete-after";

type MenuAnchor = ContextMenuAnchor & { host: HTMLElement | null };

/**
 * Transcript uses Chat's actual online message context-menu surface/buttons.
 * Only the set of actions differs. The popup portals to <body>, so the call's
 * scrolling, fading and backdrop layers cannot clip or blur it.
 */
export function Call039Transcript({
  lines, showSpeaker = false, playingId = null, phoneBubbles = false, menuClassName = "", onPlay, onEdit, onCommand,
}: {
  lines: Call039Line[];
  showSpeaker?: boolean;
  playingId?: string | null;
  phoneBubbles?: boolean;
  menuClassName?: string;
  onPlay: (line: Call039Line) => void;
  onEdit: (line: Call039Line, original: string, translated: string) => void;
  onCommand: (command: Call039Command, line: Call039Line) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Call039Line | null>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [editing, setEditing] = useState<Call039Line | null>(null);
  const [original, setOriginal] = useState("");
  const [translation, setTranslation] = useState("");
  const [editVisual, setEditVisual] = useState<{kind: string | null; vars: React.CSSProperties}>({kind: null, vars: {}});

  const closeMenu = useCallback(() => {
    setMenu(null);
    setAnchor(null);
  }, []);

  const openMenu = (line: Call039Line, bubble: DOMRect) => {
    const host = container.current?.closest(
      "[data-call-visual],.videocall-redesign,.gcall-video-root,.voicecall-dark,.gcall-voice-cards,[class*='phone039Call'],[class*='callScreen']"
    ) as HTMLElement | null;
    setAnchor({ x: bubble.left + bubble.width / 2, y: bubble.top + bubble.height / 2, top: bubble.top, bottom: bubble.bottom, host });
    setMenu(line);
  };

  const positionMenu = useCallback((el: HTMLDivElement | null) => {
    if (!el || !anchor) return;
    placeChatContextMenu(el, anchor, anchor.host);
  }, [anchor]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu, closeMenu]);

  const choose = (id: string) => {
    const selected = menu;
    closeMenu();
    if (!selected) return;
    if (id === "edit") {
      const parsed = splitBilingualText(selected.text);
      setOriginal(selected.kind === "action" ? selected.text : parsed?.original || selected.text);
      setTranslation(selected.kind === "action" ? "" : parsed?.translated || "");
      // The editor is portaled to document.body to avoid clipping. Copy the active
      // call's visual variables onto that portal so its scoped theme remains available.
      const visualHost = anchor?.host;
      const visualKind = visualHost?.getAttribute("data-call-visual") || null;
      const visualVars: Record<string, string> = {};
      if (visualHost && visualKind && typeof window !== "undefined") {
        const computed = window.getComputedStyle(visualHost);
        for (let i = 0; i < computed.length; i++) {
          const name = computed.item(i);
          if (name.startsWith("--tvc")) visualVars[name] = computed.getPropertyValue(name).trim();
        }
      }
      setEditVisual({kind: visualKind, vars: visualVars as React.CSSProperties});
      setEditing(selected);
    } else {
      onCommand(id as Call039Command, selected);
    }
  };

  const actions = menu
    ? VIDEO_LONG_PRESS_OPTIONS.filter(item => menu.kind === "action"
      ? ["edit", "reroll-after", "delete", "delete-after"].includes(item.id)
      : item.id !== "reroll-batch" || menu.role === "assistant")
    : [];

  return <>
    <div ref={container} className="call039-transcript">
      {lines.map(line => <Call039LineView key={line.id} line={line}
        showSpeaker={showSpeaker} playing={playingId === line.id} phoneBubble={phoneBubbles}
        onPlay={onPlay} onMenu={openMenu}/>)}
    </div>

    {menu && createPortal(
      <div className="call039-menu-layer" onPointerDown={e => {
        if (e.target === e.currentTarget) closeMenu();
      }}>
        <ChatContextMenuSurface
          ref={positionMenu}
          dataRole={menu.role}
          ariaLabel="通话台词操作"
          className={`call039-native-chat-menu ${menuClassName}`.trim()}
          style={{left: anchor?.x ?? 0, top: anchor?.y ?? 0, zIndex: 2147483000}}
          onPointerDown={e => e.stopPropagation()}
        >
          {[actions.slice(0, Math.ceil(actions.length / 2)), actions.slice(Math.ceil(actions.length / 2))].filter(row => row.length).map((row, index) =>
            <ChatContextMenuRow key={index}>{row.map(item =>
              <ChatContextMenuButton key={item.id}
                danger={"destructive" in item && !!item.destructive}
                onClick={() => choose(item.id)}>
                {menu.kind === "action" && item.id === "edit" ? "编辑" : item.label}
              </ChatContextMenuButton>)}
            </ChatContextMenuRow>)}
        </ChatContextMenuSurface>
      </div>, document.body
    )}

    {editing && createPortal(
      <div className="call039-edit-backdrop" data-call-visual={editVisual.kind || undefined} style={editVisual.vars} onPointerDown={e => {
        if (e.target === e.currentTarget) setEditing(null);
      }}>
        <div className="call039-edit" role="dialog" aria-modal="true" aria-label="编辑通话内容">
          <h3>{editing.kind === "action" ? "编辑动作" : "编辑原文与翻译"}</h3>
          <label>{editing.kind === "action" ? "动作内容" : "原文"}
            <textarea value={original} onChange={e => setOriginal(e.target.value)}/>
          </label>
          {editing.kind === "speech" && <label>中文翻译
            <textarea value={translation} onChange={e => setTranslation(e.target.value)}/>
          </label>}
          <div className="call039-edit-actions">
            <button type="button" onClick={() => setEditing(null)}>取消</button>
            <button type="button" onClick={() => {
              if (!original.trim()) return;
              onEdit(editing, original.trim(), translation.trim());
              setEditing(null);
            }}>保存</button>
          </div>
        </div>
      </div>, document.body
    )}
  </>;
}
