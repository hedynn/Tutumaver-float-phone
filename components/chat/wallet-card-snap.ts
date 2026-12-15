const FOCUS_PROPERTY = "--wallet-card-focus";

function getCardStops(strip: HTMLDivElement) {
    const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    return Array.from(strip.children).flatMap(card => {
        if (!(card instanceof HTMLElement) || !card.dataset.walletCardPage) return [];
        const center = card.offsetLeft + card.offsetWidth / 2;
        return [{
            card,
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
    let frame = 0;
    let selectedId: string | undefined;

    const update = () => {
        frame = 0;
        const stops = getCardStops(strip);
        const left = Math.max(0, Math.min(strip.scrollWidth - strip.clientWidth, strip.scrollLeft));
        const selected = stops[nearestStop(stops, left)];
        // Read geometry first. Only the artwork changes: the native snap targets
        // stay still throughout the drag and the browser's release animation.
        stops.forEach((stop, index) => {
            const neighbor = stops[index + (left < stop.left ? -1 : 1)];
            const span = neighbor ? Math.abs(neighbor.left - stop.left) : 0;
            const distance = Math.abs(left - stop.left);
            const focus = distance <= 1 ? 1 : span ? Math.max(0, 1 - distance / span) : 0;
            const value = focus.toFixed(4);
            if (stop.card.style.getPropertyValue(FOCUS_PROPERTY) !== value) {
                stop.card.style.setProperty(FOCUS_PROPERTY, value);
            }
        });
        if (selected && selected.id !== selectedId) {
            selectedId = selected.id;
            selectCard(selected.id);
        }
    };
    const requestUpdate = () => {
        if (!frame) frame = window.requestAnimationFrame(update);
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
        if (Math.abs(stop.left - strip.scrollLeft) <= 1) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        strip.scrollTo({ left: stop.left, behavior: reduced ? "instant" : "smooth" });
        requestUpdate();
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(requestUpdate);
    resize?.observe(strip);
    strip.addEventListener("scroll", requestUpdate, { passive: true });
    strip.addEventListener("keydown", onKeyDown);
    requestUpdate();
    return () => {
        window.cancelAnimationFrame(frame);
        resize?.disconnect();
        strip.removeEventListener("scroll", requestUpdate);
        strip.removeEventListener("keydown", onKeyDown);
        for (const card of Array.from(strip.children)) {
            if (card instanceof HTMLElement) card.style.removeProperty(FOCUS_PROPERTY);
        }
    };
}
