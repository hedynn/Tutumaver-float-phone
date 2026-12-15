const SNAP_TOLERANCE = 1;
const SCROLL_IDLE_MS = 160;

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
    let touching = false;
    let scrolling = false;
    let correctionPending = false;
    const arm = () => {
        window.clearTimeout(idleTimer);
        // Older iPhones do not dispatch scrollend. Never snap while a finger is
        // still down; reset the timer for every scroll tick during momentum.
        if (!touching) idleTimer = window.setTimeout(settle, SCROLL_IDLE_MS);
    };
    const settle = () => {
        if (touching || !scrolling) return;
        const stops = getCardStops(strip);
        const stop = stops[nearestStop(stops, strip.scrollLeft)];
        if (!stop) return;
        window.clearTimeout(idleTimer);
        if (Math.abs(stop.left - strip.scrollLeft) > SNAP_TOLERANCE) {
            if (!correctionPending && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                correctionPending = true;
                strip.scrollTo({ left: stop.left, behavior: "smooth" });
                arm();
                return;
            }
            // CSS snap or the smooth scroll may still finish between cards on
            // older Safari. Finish at the measured page instead of retrying.
            strip.scrollLeft = stop.left;
        }
        scrolling = false;
        correctionPending = false;
        selectCard(stop.id);
    };
    const onScroll = () => {
        scrolling = true;
        arm();
    };
    const onScrollEnd = (event: Event) => {
        if (event.target === strip) settle();
    };
    const onTouchStart = () => {
        touching = true;
        correctionPending = false;
        window.clearTimeout(idleTimer);
    };
    const onTouchEnd = (event: TouchEvent) => {
        touching = event.touches.length > 0;
        if (!touching && scrolling) arm();
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.target !== strip || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const stops = getCardStops(strip);
        const current = nearestStop(stops, strip.scrollLeft);
        const index = event.key === "Home" ? 0 : event.key === "End" ? stops.length - 1 :
            Math.max(0, Math.min(stops.length - 1, current + (event.key === "ArrowRight" ? 1 : -1)));
        const stop = stops[index];
        if (!stop) return;
        event.preventDefault();
        if (Math.abs(stop.left - strip.scrollLeft) <= SNAP_TOLERANCE) return;
        correctionPending = false;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        strip.scrollTo({ left: stop.left, behavior: reduced ? "instant" : "smooth" });
        onScroll();
    };
    strip.addEventListener("scroll", onScroll, { passive: true });
    strip.addEventListener("scrollend", onScrollEnd, { passive: true });
    strip.addEventListener("touchstart", onTouchStart, { passive: true });
    strip.addEventListener("touchend", onTouchEnd, { passive: true });
    strip.addEventListener("touchcancel", onTouchEnd, { passive: true });
    strip.addEventListener("keydown", onKeyDown);
    return () => {
        window.clearTimeout(idleTimer);
        strip.removeEventListener("scroll", onScroll);
        strip.removeEventListener("scrollend", onScrollEnd);
        strip.removeEventListener("touchstart", onTouchStart);
        strip.removeEventListener("touchend", onTouchEnd);
        strip.removeEventListener("touchcancel", onTouchEnd);
        strip.removeEventListener("keydown", onKeyDown);
    };
}
