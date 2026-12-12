// Keep the first visible item stationary while older images finish loading.
export function trackAnchorImages(container: Element, target: Element, restore: () => void, stop: () => void) {
    const top = target.getBoundingClientRect().top;
    const images = Array.from(container.querySelectorAll("img"))
        .filter(image => image.getBoundingClientRect().top < top);
    if (!images.length) {
        stop();
        return null;
    }
    let stopped = false;
    let frame = 0;
    const resize = () => {
        if (stopped || frame) return;
        restore();
        frame = requestAnimationFrame(() => {
            frame = 0;
            if (!stopped) restore();
        });
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    for (const image of images) {
        observer?.observe(image);
        image.addEventListener("load", resize, { once: true });
        image.addEventListener("error", resize, { once: true });
        image.decode?.().then(resize).catch(() => {});
    }
    const timer = window.setTimeout(stop, 3000);
    return () => {
        stopped = true;
        observer?.disconnect();
        window.clearTimeout(timer);
        cancelAnimationFrame(frame);
        for (const image of images) {
            image.removeEventListener("load", resize);
            image.removeEventListener("error", resize);
        }
    };
}
