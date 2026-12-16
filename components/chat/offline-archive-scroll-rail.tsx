"use client";

import { useEffect, useRef, useState, type RefObject, type PointerEvent } from "react";

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/** Touching the content still uses the browser's native scroll physics. */
export function OfflineArchiveScrollRail({ sheet, controlsId, label = "归档滚动条", insetBlockStart }: {
    sheet: RefObject<HTMLElement | null>;
    controlsId: string;
    label?: string;
    insetBlockStart?: string;
}) {
    const rail = useRef<HTMLDivElement>(null);
    const drag = useRef<{ pointer: number; offset: number } | null>(null);
    const [dragging, setDragging] = useState(false);
    const [position, setPosition] = useState({ visible: false, size: 0, top: 0, percent: 0 });

    function measure() {
        const scroller = sheet.current, track = rail.current;
        if (!scroller || !track) return null;
        const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const length = track.clientHeight;
        const size = clamp(length * scroller.clientHeight / Math.max(1, scroller.scrollHeight), 28, Math.max(28, length));
        const travel = Math.max(0, length - size);
        const ratio = max > 0 ? clamp(scroller.scrollTop / max, 0, 1) : 0;
        return { scroller, track, max, size, travel, ratio };
    }

    useEffect(() => {
        const scroller = sheet.current;
        if (!scroller) return;
        let frame = 0;
        const update = () => {
            if (frame) return;
            frame = window.requestAnimationFrame(() => {
                frame = 0;
                const current = measure();
                if (!current) return;
                const next = {
                    visible: current.max > 32 && current.travel > 0,
                    size: Math.round(current.size),
                    top: Math.round(current.travel * current.ratio),
                    percent: Math.round(current.ratio * 100),
                };
                setPosition(previous => previous.visible === next.visible && previous.size === next.size &&
                    previous.top === next.top && previous.percent === next.percent ? previous : next);
            });
        };
        const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
        const watchChildren = () => {
            if (resize) {
                resize.disconnect();
                resize.observe(scroller);
                for (const child of scroller.children) resize.observe(child);
            }
            update();
        };
        const mutation = new MutationObserver(watchChildren);
        mutation.observe(scroller, { childList: true });
        scroller.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update);
        watchChildren();
        return () => {
            scroller.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
            resize?.disconnect();
            mutation.disconnect();
            if (frame) window.cancelAnimationFrame(frame);
        };
    // The mounted rail and sheet refs are stable for one archived detail.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sheet]);

    function move(event: PointerEvent<HTMLDivElement>) {
        if (drag.current?.pointer !== event.pointerId) return;
        const current = measure();
        if (!current?.travel) return;
        const y = event.clientY - current.track.getBoundingClientRect().top - drag.current.offset;
        current.scroller.scrollTop = clamp(y / current.travel, 0, 1) * current.max;
    }
    function stop(event: PointerEvent<HTMLDivElement>) {
        if (drag.current?.pointer !== event.pointerId) return;
        drag.current = null;
        setDragging(false);
    }
    return <div ref={rail} className="offline-archive-scroll-rail" style={insetBlockStart ? { insetBlockStart } : undefined} data-visible={position.visible} data-dragging={dragging}
        role="scrollbar" aria-label={label} aria-orientation="vertical" aria-controls={controlsId}
        aria-hidden={!position.visible} aria-valuemin={0} aria-valuemax={100} aria-valuenow={position.percent}
        tabIndex={position.visible ? 0 : -1}
        onPointerDown={event => {
            if (!position.visible || event.button !== 0) return;
            const current = measure();
            if (!current?.travel) return;
            event.preventDefault();
            const y = event.clientY - current.track.getBoundingClientRect().top;
            const thumbTop = current.travel * current.ratio;
            const offset = y - thumbTop;
            drag.current = { pointer: event.pointerId, offset: offset >= 0 && offset <= current.size ? offset : current.size / 2 };
            setDragging(true);
            event.currentTarget.setPointerCapture(event.pointerId);
            move(event);
        }}
        onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
        onKeyDown={event => {
            const current = measure();
            if (!current?.max) return;
            const { scroller, max } = current;
            const destinations: Record<string, number> = {
                Home: 0, End: max,
                ArrowUp: scroller.scrollTop - 48, ArrowDown: scroller.scrollTop + 48,
                PageUp: scroller.scrollTop - scroller.clientHeight, PageDown: scroller.scrollTop + scroller.clientHeight,
            };
            if (!Object.hasOwn(destinations, event.key)) return;
            event.preventDefault();
            scroller.scrollTop = clamp(destinations[event.key], 0, max);
        }}>
        <span aria-hidden="true" className="offline-archive-scroll-thumb" style={{ height: position.size, transform: `translateY(${position.top}px)` }} />
    </div>;
}
