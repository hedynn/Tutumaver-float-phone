"use client";
import { useLayoutEffect, useRef, useState, type RefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAppBack } from "@/lib/back-navigation";

// Keep toggling local to one heart. Build the card only while it is visible.
export function ChatStateTrigger({container, renderCard, children}: {
    container: RefObject<HTMLElement | null>;
    renderCard: () => ReactNode;
    children: (open: () => void, expanded: boolean) => ReactNode;
}) {
    const [expanded, setExpanded] = useState(false);
    const host = expanded ? container.current : null;
    return <>
        {children(() => setExpanded(true), expanded)}
        {host && createPortal(
            <ChatStateDialog container={host} onClose={() => setExpanded(false)}>
                {renderCard()}
            </ChatStateDialog>, host
        )}
    </>;
}

/** Keep the dialog inside the actual space between the current chat chrome. */
export function ChatStateDialog({container,onClose,children}:{container:HTMLElement;onClose:()=>void;children:ReactNode}) {
    const mask=useRef<HTMLDivElement>(null);
    useAppBack(onClose,()=>!!mask.current?.getClientRects().length,30);
    useLayoutEffect(()=>{
        const el=mask.current;
        if(!el)return;
        const panes = Array.from(container.children);
        const header = panes.find(node => node.matches('[data-ui="header"]'));
        const footer = panes.find(node => node.matches('[data-ui="input"], [data-ui="multi-select"]'));
        const measure=()=>{
            const bounds=container.getBoundingClientRect();
            const scale=container.offsetHeight>0?bounds.height/container.offsetHeight:1;
            if(!scale)return;
            const viewport=window.visualViewport;
            const viewportTop=viewport?.offsetTop??0;
            const viewportBottom=viewportTop+(viewport?.height??window.innerHeight);
            const top=Math.max(bounds.top,header?.getBoundingClientRect().bottom??bounds.top,viewportTop);
            const bottom=Math.min(bounds.bottom,footer?.getBoundingClientRect().top??bounds.bottom,viewportBottom);
            el.style.top=Math.max(0,(top-bounds.top)/scale)+"px";
            el.style.height=Math.max(0,(bottom-top)/scale)+"px";
        };
        let frame = 0;
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); });
        };
        const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(schedule):null;
        observer?.observe(container);
        if(header)observer?.observe(header);
        if(footer)observer?.observe(footer);
        measure();
        window.addEventListener("resize",schedule);
        window.visualViewport?.addEventListener("resize",schedule);
        window.visualViewport?.addEventListener("scroll",schedule);
        return()=>{cancelAnimationFrame(frame);observer?.disconnect();window.removeEventListener("resize",schedule);window.visualViewport?.removeEventListener("resize",schedule);window.visualViewport?.removeEventListener("scroll",schedule);};
    },[container]);
    return <>
        {/* Catch taps outside the original card. Only glass CSS dims this full-room layer. */}
        <div className="chat-state-dialog-backdrop" aria-hidden="true" style={{position:"absolute", inset:0, zIndex:64, touchAction:"manipulation"}}
            onClick={event => { event.stopPropagation(); onClose(); }} />
        <div ref={mask} className="chat-state-dialog-mask" style={{touchAction:"manipulation"}}
            onClick={event => {
                event.stopPropagation();
                if (event.target === event.currentTarget) onClose();
            }}>
            <section className="chat-state-dialog" role="dialog" aria-modal="true" aria-label="查看折叠状态">
                {children}
            </section>
        </div>
    </>;
}
