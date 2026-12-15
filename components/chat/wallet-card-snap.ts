const SNAP_TOLERANCE = 1;
// Selection can follow a visually aligned card before Safari reports scrollend.
const ACTIVE_ALIGNMENT_PX = 12;
const SCROLL_IDLE_MS = 90;
const RELEASE_DEADLINE_MS = 220;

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
    let releaseTimer = 0;
    let touching = false;
    let scrolling = false;
    let downLeft = 0;
    let selectedId: string | undefined;
    let keyboardTarget: string | undefined;

    const clearTimers = () => {
        window.clearTimeout(idleTimer);
        window.clearTimeout(releaseTimer);
        idleTimer = releaseTimer = 0;
    };
    const getStop = () => {
        const stops = getCardStops(strip);
        return (keyboardTarget ? stops.find(stop => stop.id === keyboardTarget) : undefined)
            ?? stops[nearestStop(stops, strip.scrollLeft)];
    };
    const publish = (id: string) => {
        if (selectedId === id) return;
        selectedId = id;
        selectCard(id);
    };
    const publishIfAligned = () => {
        const stop = getStop();
        if (stop && Math.abs(stop.left - strip.scrollLeft) <= ACTIVE_ALIGNMENT_PX) publish(stop.id);
    };
    const settle = () => {
        if (touching || !scrolling) return;
        const stop = getStop();
        clearTimers();
        scrolling = false;
        keyboardTarget = undefined;
        if (!stop) return;
        // Use one bounded correction, never another smooth scroll that in
        // turn has to wait for Safari's momentum/scrollend to finish.
        if (Math.abs(stop.left - strip.scrollLeft) > SNAP_TOLERANCE) {
            strip.scrollTo({ left: stop.left, behavior: "instant" });
        }
        publish(stop.id);
    };
    const arm = (released = false) => {
        if (touching) return;
        publishIfAligned();
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(settle, SCROLL_IDLE_MS);
        // Continuous fractional scroll events can defer the idle handler for
        // seconds. That must not extend the landing deadline after release.
        if (released && !releaseTimer) releaseTimer = window.setTimeout(settle, RELEASE_DEADLINE_MS);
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
        downLeft = strip.scrollLeft;
        keyboardTarget = undefined;
        clearTimers();
    };
    const onTouchEnd = (event: TouchEvent) => {
        touching = event.touches.length > 0;
        if (touching) return;
        if (Math.abs(strip.scrollLeft - downLeft) > SNAP_TOLERANCE) scrolling = true;
        if (scrolling) arm(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.target !== strip || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const stops = getCardStops(strip);
        const focusedStop = stops.findIndex(stop => stop.id === keyboardTarget);
        const current = focusedStop >= 0 ? focusedStop : nearestStop(stops, strip.scrollLeft);
        const index = event.key === "Home" ? 0 : event.key === "End" ? stops.length - 1 :
            Math.max(0, Math.min(stops.length - 1, current + (event.key === "ArrowRight" ? 1 : -1)));
        const stop = stops[index];
        if (!stop) return;
        event.preventDefault();
        if (Math.abs(stop.left - strip.scrollLeft) <= SNAP_TOLERANCE) return;
        clearTimers();
        keyboardTarget = stop.id;
        scrolling = true;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        strip.scrollTo({ left: stop.left, behavior: reduced ? "instant" : "smooth" });
        if (reduced) settle();
        else arm(true);
    };
    strip.addEventListener("scroll", onScroll, { passive: true });
    strip.addEventListener("scrollend", onScrollEnd, { passive: true });
    strip.addEventListener("touchstart", onTouchStart, { passive: true });
    strip.addEventListener("touchend", onTouchEnd, { passive: true });
    strip.addEventListener("touchcancel", onTouchEnd, { passive: true });
    strip.addEventListener("keydown", onKeyDown);
    return () => {
        clearTimers();
        strip.removeEventListener("scroll", onScroll);
        strip.removeEventListener("scrollend", onScrollEnd);
        strip.removeEventListener("touchstart", onTouchStart);
        strip.removeEventListener("touchend", onTouchEnd);
        strip.removeEventListener("touchcancel", onTouchEnd);
        strip.removeEventListener("keydown", onKeyDown);
    };
}
