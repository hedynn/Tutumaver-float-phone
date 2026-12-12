type Timer = {
    callback: () => void;
    interval: boolean;
    ms: number;
    due: number;
    native?: number;
};

let worker: Worker | null = null;
let workerFailed = false;
let idCounter = 0;
const timers = new Map<string, Timer>();

function tick(id: string) {
    const timer = timers.get(id);
    if (!timer) return;
    if (timer.interval) timer.due = Date.now() + timer.ms;
    else timers.delete(id);
    timer.callback();
}

function useNative(id: string, timer: Timer) {
    timer.native = window.setTimeout(() => {
        if (!timers.has(id)) return;
        if (timer.interval) timer.native = window.setInterval(() => tick(id), timer.ms);
        tick(id);
    }, Math.max(0, timer.due - Date.now()));
}

function failOver() {
    workerFailed = true;
    worker?.terminate();
    worker = null;
    for (const [id, timer] of timers) {
        if (timer.native === undefined) useNative(id, timer);
    }
}

function startTimer(callback: () => void, ms: number, interval: boolean) {
    const id = String(++idCounter);
    const timer: Timer = { callback, interval, ms, due: Date.now() + ms };
    timers.set(id, timer);
    try {
        if (!worker && !workerFailed && typeof Worker !== "undefined") {
            const current = new Worker("/timer-worker.js");
            worker = current;
            current.onmessage = ({ data }) => {
                if (worker === current && data.type === "tick") tick(data.id);
            };
            current.onerror = current.onmessageerror = () => {
                if (worker === current) failOver();
            };
        }
        if (worker) worker.postMessage({ type: interval ? "start-interval" : "start-timeout", id, ms });
        else useNative(id, timer);
    } catch {
        failOver();
    }
    return () => {
        if (!timers.delete(id)) return;
        if (timer.native !== undefined) window.clearTimeout(timer.native);
        else worker?.postMessage({ type: "stop", id });
    };
}

export function timerStatus() {
    return { mode: worker ? "Worker" : workerFailed ? "系统计时器（已接管）" : timers.size ? "系统计时器" : "待机", count: timers.size };
}

export function bgSetInterval(callback: () => void, ms: number) {
    return startTimer(callback, ms, true);
}

export function bgSetTimeout(callback: () => void, ms: number) {
    return startTimer(callback, ms, false);
}

export function bgDelay(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
        }
        let cancel: () => void = () => {};
        const onAbort = () => {
            cancel();
            reject(new DOMException("Aborted", "AbortError"));
        };
        cancel = bgSetTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

export function bgTimerCleanup(): void {
    worker?.terminate();
    worker = null;
    workerFailed = false;
    for (const timer of timers.values()) window.clearTimeout(timer.native);
    timers.clear();
}
