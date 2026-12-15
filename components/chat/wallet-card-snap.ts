const SNAP_TOLERANCE = 1;
const SCROLL_IDLE_MS = 180;
const MAX_ALIGNMENT_MS = 210;

function getCardStops(strip: HTMLDivElement) {
    const maxScroll = strip.scrollWidth - strip.clientWidth;
    return Array.from(strip.children).flatMap(card => {
        if (!(card instanceof HTMLElement) || !card.dataset.walletCardPage) return [];
        const center = card.offsetLeft + card.offsetWidth / 2;
        return [{
            id: card.dataset.walletCardPage,
            left: Math.max(0, Math.min(maxScroll, center - strip.clientWidth / 2)),
        }];
    });
}

function nearestStop(stops: ReturnType<typeof getCardStops>, left: number) {
    return stops.reduce((nearest, stop, index) =>
        nearest < 0 || Math.abs(stop.left - left) < Math.abs(stops[nearest].left - left) ? index : nearest, -1);
}

export function bindWalletCardSnap(strip: HTMLDivElement, selectCard: (id: string) => void) {
    let idleTimer = 0;
    let selectionFrame = 0;
    let alignFrame = 0;
    let touching = false;
    let scrolling = false;
    let lastLeft = strip.scrollLeft;
    let selectedId: string | undefined;

    const currentStop = () => {
        const stops = getCardStops(strip);
        return stops[nearestStop(stops, strip.scrollLeft)];
    };
    const publish = (id: string | undefined) => {
        if (!id || selectedId === id) return;
        selectedId = id;
        selectCard(id);
    };
    const updateSelection = () => {
        if (selectionFrame) return;
        selectionFrame = window.requestAnimationFrame(() => {
            selectionFrame = 0;
            publish(currentStop()?.id);
        });
    };
    const cancelAlignment = () => {
        if (!alignFrame) return false;
        window.cancelAnimationFrame(alignFrame);
        alignFrame = 0;
        strip.removeAttribute("data-wallet-aligning");
        return true;
    };
    const completeNativeScroll = () => {
        if (touching || !scrolling || alignFrame) return;
        window.clearTimeout(idleTimer);
        scrolling = false;
        const stop = currentStop();
        if (!stop) return;
        publish(stop.id);
        const from = strip.scrollLeft;
        const distance = stop.left - from;
        if (Math.abs(distance) <= SNAP_TOLERANCE) return;

        // The native gesture is already finished. If it missed the stop,
        // ease only the remaining distance, without fighting browser snap.
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            strip.scrollTo({ left: stop.left, behavior: "instant" });
            return;
        }
        strip.setAttribute("data-wallet-aligning", "");
        const duration = Math.min(MAX_ALIGNMENT_MS, 110 + Math.abs(distance) * 0.6);
        let started: number | undefined;
        const align = (frameTime: number) => {
            started ??= frameTime;
            const progress = Math.min(1, (frameTime - started) / duration);
            const eased = 1 - (1 - progress) ** 3;
            strip.scrollLeft = progress === 1 ? stop.left : from + distance * eased;
            if (progress < 1) alignFrame = window.requestAnimationFrame(align);
            else {
                alignFrame = 0;
                strip.removeAttribute("data-wallet-aligning");
            }
        };
        alignFrame = window.requestAnimationFrame(align);
    };
    const armIdle = () => {
        window.clearTimeout(idleTimer);
        if (touching || !scrolling || alignFrame) return;
        lastLeft = strip.scrollLeft;
        idleTimer = window.setTimeout(() => {
            // Older iPhones can omit scrollend. Also check the actual offset
            // so delayed scroll events can't interrupt live native momentum.
            if (Math.abs(strip.scrollLeft - lastLeft) > SNAP_TOLERANCE) {
                updateSelection();
                armIdle();
                return;
            }
            completeNativeScroll();
        }, SCROLL_IDLE_MS);
    };
    const onScroll = () => {
        if (alignFrame) return;
        scrolling = true;
        updateSelection();
        armIdle();
    };
    const onScrollEnd = (event: Event) => {
        if (event.target === strip) completeNativeScroll();
    };
    const onTouchStart = () => {
        touching = true;
        window.clearTimeout(idleTimer);
        if (cancelAlignment()) scrolling = true;
    };
    const onTouchEnd = (event: TouchEvent) => {
        touching = event.touches.length > 0;
        if (!touching) armIdle();
    };
    const onWheel = (event: WheelEvent) => {
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && cancelAlignment()) {
            scrolling = true;
            armIdle();
        }
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.target !== strip || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        cancelAlignment();
        const stops = getCardStops(strip);
        const current = nearestStop(stops, strip.scrollLeft);
        const index = event.key === "Home" ? 0 : event.key === "End" ? stops.length - 1 :
            Math.max(0, Math.min(stops.length - 1, current + (event.key === "ArrowRight" ? 1 : -1)));
        const stop = stops[index];
        if (!stop) return;
        event.preventDefault();
        if (Math.abs(stop.left - strip.scrollLeft) <= SNAP_TOLERANCE) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        strip.scrollTo({ left: stop.left, behavior: reduced ? "instant" : "smooth" });
        onScroll();
    };
    strip.addEventListener("scroll", onScroll, { passive: true });
    strip.addEventListener("scrollend", onScrollEnd, { passive: true });
    strip.addEventListener("touchstart", onTouchStart, { passive: true });
    strip.addEventListener("touchend", onTouchEnd, { passive: true });
    strip.addEventListener("touchcancel", onTouchEnd, { passive: true });
    strip.addEventListener("wheel", onWheel, { passive: true });
    strip.addEventListener("keydown", onKeyDown);
    return () => {
        window.clearTimeout(idleTimer);
        window.cancelAnimationFrame(selectionFrame);
        cancelAlignment();
        strip.removeEventListener("scroll", onScroll);
        strip.removeEventListener("scrollend", onScrollEnd);
        strip.removeEventListener("touchstart", onTouchStart);
        strip.removeEventListener("touchend", onTouchEnd);
        strip.removeEventListener("touchcancel", onTouchEnd);
        strip.removeEventListener("wheel", onWheel);
        strip.removeEventListener("keydown", onKeyDown);
    };
}
