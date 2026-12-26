/** Keep the native whole-reply editor out of a Kakao room stylesheet, but inside
 * its own kept-alive chat layer. Non-Kakao and offline CSS remain untouched. */
export function resolveReplyEditorHost(room: HTMLElement | null, kakaoSkin: "flat" | "glass" | null, offline: boolean) {
    return !offline && kakaoSkin ? room?.parentElement ?? null : null;
}

export type ReplyEditorSelection = {
    id: string;
    start: number;
    end: number;
    direction: "forward" | "backward" | "none";
    scrollTop: number;
};

export function captureReplyEditorSelection(field: HTMLTextAreaElement, id: string): ReplyEditorSelection {
    return { id, start: field.selectionStart, end: field.selectionEnd,
        direction: field.selectionDirection ?? "none", scrollTop: field.scrollTop };
}

export function restoreReplyEditorSelection(field: HTMLTextAreaElement, id: string, saved: ReplyEditorSelection | null) {
    if (saved?.id !== id) return;
    field.setSelectionRange(saved.start, saved.end, saved.direction);
    field.scrollTop = saved.scrollTop;
}

// The textarea is the only scroller. A visual viewport pan is not a keyboard resize.
export function mountReplyEditorViewport(layer: HTMLElement, field: HTMLTextAreaElement, room = layer.parentElement) {
    if (!room) return;
    const viewport = window.visualViewport;
    let frame = 0;
    // A native pan may change the origin even at a constant keyboard height.
    // Translate to that origin; never reinterpret a pan as a change of space.
    let sizeKey = "";
    let space = 0;
    const measure = () => {
        frame = 0;
        const rect = room.getBoundingClientRect();
        const scale = room.offsetHeight > 0 ? rect.height / room.offsetHeight : 1;
        if (!scale) return;
        const top = viewport?.offsetTop ?? 0;
        const height = viewport?.height ?? window.innerHeight;
        const start = Math.max(0, (top - rect.top) / scale);
        const key = [rect.width, rect.height, room.offsetHeight, height].join(":");
        if (key !== sizeKey) {
            sizeKey = key;
            const end = Math.min(room.offsetHeight, (top + height - rect.top) / scale);
            space = Math.max(0, end - start);
            layer.style.setProperty("--reply-editor-space", space + "px");
        }
        const position = Math.min(start, Math.max(0, room.offsetHeight - space)) + "px";
        if (layer.style.getPropertyValue("--reply-editor-start") !== position) {
            layer.style.setProperty("--reply-editor-start", position);
        }
    };
    const schedule = () => {
        if (!frame) frame = requestAnimationFrame(measure);
    };
    // Older WebKit can chain a swipe past an unscrollable textarea or its ends
    // despite overflow:hidden on ancestors. Intercept only that outward gesture,
    // never an in-range drag, a caret/selection gesture, or a multi-touch gesture.
    let drag: { x: number; y: number; started: number; moving: boolean } | null = null;
    const startDrag = (event: TouchEvent) => {
        const touch = event.touches[0];
        drag = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, started: event.timeStamp, moving: false } : null;
    };
    const boundDrag = (event: TouchEvent) => {
        if (!drag || event.touches.length !== 1 || !event.cancelable) return;
        const touch = event.touches[0];
        const dy = touch.clientY - drag.y;
        if (!drag.moving) {
            if (Math.abs(dy) < 4) return;
            if (Math.abs(touch.clientX - drag.x) > Math.abs(dy) || event.timeStamp - drag.started > 350) {
                drag = null;
                return;
            }
            drag.moving = true;
        }
        drag.y = touch.clientY;
        if (event.target === field) {
            if (field.selectionStart !== field.selectionEnd) return;
            const canScroll = dy > 0 ? field.scrollTop > 0 : field.scrollTop + field.clientHeight < field.scrollHeight - 1;
            if (canScroll) return;
        }
        if (dy) event.preventDefault();
    };
    layer.addEventListener("touchstart", startDrag, { passive: true });
    layer.addEventListener("touchmove", boundDrag, { passive: false });
    measure();
    field.focus({ preventScroll: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    observer?.observe(room);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    return () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        layer.removeEventListener("touchstart", startDrag);
        layer.removeEventListener("touchmove", boundDrag);
        viewport?.removeEventListener("resize", schedule);
        viewport?.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
    };
}
