import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";

type Side = "left" | "right";
type Offset = { x: number; y: number };
type DockPosition = Offset & { side?: Side };
type FloatLayout = {
    width: number;
    height: number;
    railHeight: number;
    railBottom: number;
    popupWidth: number;
    popupHeight: number;
    popupBottom: number;
    controlsBottom: number;
    footerHeight: number;
};

const STORAGE_KEY = "reading-chat-float-pos-v1";
const MARGIN = 12;
const DOCK_HEIGHT = 48;
const DEFAULT_DOCK: DockPosition = { x: 0, y: 0, side: "left" };
const INITIAL_LAYOUT: FloatLayout = {
    width: 0, height: 0, railHeight: 0, railBottom: MARGIN,
    popupWidth: 0, popupHeight: 0, popupBottom: MARGIN, controlsBottom: 0, footerHeight: 0,
};

function loadDock(): DockPosition {
    try {
        const value = localStorage.getItem(STORAGE_KEY);
        if (value) {
            const { x, y, side } = JSON.parse(value);
            if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) {
                return { x, y, side: side === "left" || side === "right" ? side : undefined };
            }
        }
    } catch { /* invalid or unavailable storage */ }
    return DEFAULT_DOCK;
}

function saveDock(position: DockPosition) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(position)); } catch { /* storage unavailable */ }
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function useReadingChatFloat(isOpen: boolean, expanded: boolean, immersive: boolean) {
    const surfaceRef = useRef<HTMLDivElement>(null);
    const controlsRef = useRef<HTMLButtonElement>(null);
    const footerRef = useRef<HTMLElement>(null);
    const railRef = useRef<HTMLDivElement>(null);
    const popupRef = useRef<HTMLDivElement>(null);
    const [layout, setLayout] = useState(INITIAL_LAYOUT);
    const [dock, setDock] = useState(loadDock);
    const [popupOffset, setPopupOffset] = useState<Offset | null>(null);
    const [dragging, setDragging] = useState(false);
    const dragRef = useRef<{
        id: number; kind: "dock" | "popup"; startX: number; startY: number;
        start: Offset; position?: DockPosition;
    } | null>(null);
    const skipDockClick = useRef(false);

    useLayoutEffect(() => {
        const surface = surfaceRef.current, rail = railRef.current, popup = popupRef.current;
        const controls = controlsRef.current, footer = footerRef.current;
        if (!surface || !rail) return;
        const measure = () => {
            const next: FloatLayout = {
                width: surface.clientWidth,
                height: surface.clientHeight,
                railHeight: rail.clientHeight,
                railBottom: surface.clientHeight - rail.offsetTop - rail.clientHeight,
                popupWidth: popup?.offsetWidth ?? 0,
                popupHeight: popup?.offsetHeight ?? 0,
                popupBottom: popup ? Number.parseFloat(getComputedStyle(popup).bottom) || MARGIN : MARGIN,
                controlsBottom: controls ? controls.offsetTop + controls.offsetHeight : 0,
                footerHeight: footer?.offsetHeight ?? 0,
            };
            setLayout(previous => (Object.keys(next) as (keyof FloatLayout)[]).every(key => previous[key] === next[key]) ? previous : next);
        };
        measure();
        const observer = new ResizeObserver(measure);
        for (const node of [surface, rail, popup, controls, footer]) if (node) observer.observe(node);
        return () => observer.disconnect();
    }, [isOpen, expanded, immersive]);

    useLayoutEffect(() => {
        const reset = () => {
            setDock(DEFAULT_DOCK);
            setPopupOffset(null);
            saveDock(DEFAULT_DOCK);
        };
        window.addEventListener("reading-chat-float-reset", reset);
        return () => window.removeEventListener("reading-chat-float-reset", reset);
    }, []);

    // Legacy entries recorded x/y for the old 56px avatar. Infer its nearest edge once.
    const side = dock.side ?? (dock.x > Math.max(0, layout.width - 56 - 2 * MARGIN) / 2 ? "right" : "left");
    const minDockY = Math.min(0, DOCK_HEIGHT - layout.railHeight);
    const dockY = clamp(dock.y, minDockY, 0);
    const railBottom = immersive ? undefined : layout.footerHeight + MARGIN;
    const maxPopupX = Math.max(0, layout.width - layout.popupWidth - 2 * MARGIN);
    const minPopupY = Math.min(0, layout.popupHeight + layout.popupBottom + layout.controlsBottom + (expanded ? 30 : 0) - layout.height);
    const clampPopup = ({ x, y }: Offset) => ({ x: clamp(x, 0, maxPopupX), y: clamp(y, minPopupY, 0) });
    const popup = clampPopup(popupOffset ?? {
        x: side === "left" ? 0 : maxPopupX,
        y: dockY - layout.railBottom + layout.popupBottom,
    });
    const pickerAboveRoom = layout.height - layout.popupBottom - layout.popupHeight + popup.y - layout.controlsBottom;
    const pickerBelowRoom = layout.popupBottom - popup.y - MARGIN;
    const pickerBelow = pickerBelowRoom > pickerAboveRoom;
    const pickerRoom = Math.max(0, (pickerBelow ? pickerBelowRoom : pickerAboveRoom) - 10);

    const startDrag = (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0 || dragRef.current) return;
        const target = event.target as Element;
        const onDock = event.currentTarget.classList.contains("reading-chat-launch");
        // Leave controls, editable fields and scrolling conversation untouched.
        if (!onDock && target.closest("button, input, textarea, select, a, .reading-chat-float-body, .reading-char-picker")) return;
        dragRef.current = {
            id: event.pointerId,
            kind: onDock ? "dock" : "popup",
            startX: event.clientX,
            startY: event.clientY,
            start: onDock ? { x: 0, y: dockY } : popup,
        };
        if (onDock) skipDockClick.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const moveDrag = (event: PointerEvent<HTMLElement>) => {
        const drag = dragRef.current, surface = surfaceRef.current;
        if (!drag || drag.id !== event.pointerId || !surface) return;
        const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
        const threshold = event.pointerType === "touch" ? 12 : 6;
        if (!drag.position && Math.abs(dx) <= threshold && Math.abs(dy) <= threshold) return;
        if (!drag.position) setDragging(true);
        const rect = surface.getBoundingClientRect();
        // The floating phone can scale the app without changing its layout size.
        const scaleX = rect.width ? layout.width / rect.width : 1;
        const scaleY = rect.height ? layout.height / rect.height : 1;
        const y = drag.start.y + dy * scaleY;
        if (drag.kind === "dock") {
            const side = event.clientX < rect.left + rect.width / 2 ? "left" : "right";
            drag.position = { side, x: side === "left" ? 0 : Math.max(0, layout.width - 56 - 2 * MARGIN), y: clamp(y, minDockY, 0) };
            skipDockClick.current = true;
            setDock(drag.position);
        } else {
            const offset = clampPopup({ x: drag.start.x + dx * scaleX, y });
            const side = offset.x <= maxPopupX / 2 ? "left" : "right";
            drag.position = { ...offset, side };
            setPopupOffset(offset);
        }
    };

    const endDrag = (event: PointerEvent<HTMLElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        dragRef.current = null;
        setDragging(false);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (!drag.position) return;
        if (drag.kind === "dock") {
            saveDock(drag.position);
            return;
        }
        if (!expanded) setPopupOffset(null);
        const moved = {
            side: drag.position.side,
            x: drag.position.side === "left" ? 0 : Math.max(0, layout.width - 56 - 2 * MARGIN),
            y: clamp(drag.position.y + layout.railBottom - layout.popupBottom, minDockY, 0),
        };
        setDock(moved);
        saveDock(moved);
    };

    return {
        surfaceRef, controlsRef, footerRef, railRef, popupRef, railBottom,
        side, dockY, popup, dragging, pickerBelow, pickerRoom,
        alignPopupToDock: () => setPopupOffset(null),
        consumeDockDragClick: (detail: number) => {
            const skip = skipDockClick.current && detail !== 0;
            skipDockClick.current = false;
            return skip;
        },
        dragEvents: { onPointerDown: startDrag, onPointerMove: moveDrag, onPointerUp: endDrag, onPointerCancel: endDrag, onLostPointerCapture: endDrag },
    };
}
