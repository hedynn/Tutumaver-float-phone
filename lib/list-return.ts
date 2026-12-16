// Positions live only while an app is open. Each nested list owns a separate return point.
const itemSelector = "[data-list-item],[data-moment-post-id]";
const rowElements = "article,li,[role=listitem]";
const localControls = [
    "input,textarea,select,label,[contenteditable=true],summary",
    "[role=switch],[role=tab],[role=tablist],[role=menu],[role=menuitem],[role=combobox],[role=listbox],[role=option],nav",
    "[aria-haspopup]:not([aria-haspopup=false]),[aria-expanded],[aria-pressed]",
    "dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[data-ui=modal],.modal-overlay,.binding-picker-overlay",
].join(",");

function selector(node: HTMLElement) {
    const name = node.classList[0];
    return node.localName + (name ? "." + CSS.escape(name) : "");
}

function identity(item: HTMLElement) {
    return item.dataset.listItem || item.dataset.momentPostId || item.id ||
        item.getAttribute("aria-label") || item.textContent?.trim().slice(0, 64) || "";
}

function findRow(target: Element, scroller: HTMLElement) {
    const marked = target.closest<HTMLElement>(itemSelector);
    if (marked && scroller.contains(marked)) return marked;
    for (let node = target instanceof HTMLElement ? target : target.parentElement; node && node !== scroller; node = node.parentElement) {
        const isRow = node.matches(rowElements) || /card|item|row|post|tile/i.test(node.className);
        if (!isRow) continue;
        const shape = selector(node);
        if (node.nextElementSibling?.matches(shape) || node.previousElementSibling?.matches(shape)) return node;
    }
    return null;
}

function capture(target: Element, pane: HTMLElement) {
    if (target.closest(localControls)) return;
    for (let node = target.parentElement; node && node !== pane; node = node.parentElement) {
        if (node.scrollTop <= 0 || !/auto|scroll/.test(getComputedStyle(node).overflowY)) continue;
        if (node.matches(".chat-room-main-pane,.cp-kakao-thread-scroll,textarea,[contenteditable=true]")) return;
        const row = findRow(target, node);
        if (!row || !node.contains(row) || row === node) return;
        const rect = row.getBoundingClientRect();
        const neighbor = [row.nextElementSibling, row.previousElementSibling].find(
            (el): el is HTMLElement => el instanceof HTMLElement && el.matches(selector(row)),
        );
        return {
            neighbor: neighbor && { key: identity(neighbor), offset: neighbor.getBoundingClientRect().top - node.getBoundingClientRect().top },
            row, scroller: node, offset: rect.top - node.getBoundingClientRect().top,
            listSelector: selector(node), rowSelector: selector(row), key: identity(row),
            parent: selector(row.parentElement!),
        };
    }
}

type Point = NonNullable<ReturnType<typeof capture>>;

function exposed(scroller: HTMLElement) {
    const rect = scroller.getBoundingClientRect();
    if (!rect.height || !rect.width) return false;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit && scroller.contains(hit);
}

function locate(pane: HTMLElement, point: Point) {
    if (point.row.isConnected && point.scroller.contains(point.row) && identity(point.row) === point.key) {
        return point.row.getClientRects().length && exposed(point.scroller) ? point : null;
    }
    for (const scroller of pane.querySelectorAll<HTMLElement>(point.listSelector)) {
        if (!exposed(scroller)) continue;
        let fallback: HTMLElement | undefined;
        const rows = scroller.querySelectorAll<HTMLElement>(point.rowSelector);
        for (const row of rows) {
            if (!row.parentElement?.matches(point.parent) || !row.getClientRects().length) continue;
            const key = identity(row);
            if (key === point.key) return { row, scroller, offset: point.offset };
            if (point.neighbor?.key === key) fallback = row;
        }
        if (fallback && point.neighbor) return { row: fallback, scroller, offset: point.neighbor.offset };
    }
    return null;
}

export function installListReturn(shell: HTMLElement) {
    const pane = Array.from(shell.querySelectorAll<HTMLElement>(".phone-app-pane"))
        .find(node => node.getClientRects().length);
    if (!pane) return;
    const scope = () => shell.dataset.activeApp === "checkphone"
        ? pane.querySelector<HTMLElement>("[data-list-scope]")?.dataset.listScope
        : shell.dataset.activeApp;
    let currentScope = scope();
    const stack: Point[] = [];
    const scrolled = new Set<HTMLElement>();
    let pending: Point | undefined;
    let frame = 0;
    let expiry = 0;
    let stopAdjusting: (() => void) | undefined;
    for (const node of pane.querySelectorAll<HTMLElement>("[data-list-reset]")) {
        node.scrollTop = 0;
        node.removeAttribute("data-list-reset");
    }

    function stop() {
        stopAdjusting?.();
        stopAdjusting = undefined;
    }

    function restore(offset: number, row: HTMLElement, scroller: HTMLElement) {
        stop();
        const adjust = () => {
            if (!row.isConnected || !scroller.contains(row)) return;
            const delta = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
            if (Math.abs(delta) > 0.5) scroller.scrollTop += delta;
        };
        adjust();
        const observer = new ResizeObserver(adjust);
        observer.observe(scroller);
        for (const image of scroller.querySelectorAll("img")) {
            if (image.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) observer.observe(image);
        }
        const timer = window.setTimeout(stop, 2500);
        const next = requestAnimationFrame(adjust);
        stopAdjusting = () => {
            observer.disconnect();
            clearTimeout(timer);
            cancelAnimationFrame(next);
        };
    }

    function check() {
        frame = 0;
        if (!pane?.isConnected) return;
        if (scope() !== currentScope) {
            currentScope = scope();
            stack.length = 0;
            pending = undefined;
            stop();
            return;
        }
        for (let i = stack.length - 1; i >= 0; i--) {
            const found = locate(pane, stack[i]);
            if (!found) continue;
            stack.length = i;
            pending = undefined;
            restore(found.offset, found.row, found.scroller);
            return;
        }
        // A modal can cover a list while leaving its rows and scroll position intact.
        if (pending && (!pending.row.isConnected || !pending.row.getClientRects().length)) {
            // A list update can replace a row without opening a new page.
            if (locate(pane, pending)) {
                pending = undefined;
                return;
            }
            stack.push(pending);
            if (stack.length > 8) stack.shift();
            pending = undefined;
        }
    }

    function release() {
        stop();
        pending = undefined;
    }

    function schedule() {
        if (!frame && (pending || stack.length)) frame = requestAnimationFrame(check);
    }

    function click(event: MouseEvent) {
        if (!pane || !(event.target instanceof Element)) return;
        stop();
        if (currentScope !== scope()) {
            stack.length = 0;
            currentScope = scope();
        }
        pending = capture(event.target, pane);
        clearTimeout(expiry);
        if (pending) expiry = window.setTimeout(() => { pending = undefined; }, 1200);
        schedule();
    }

    function scroll(event: Event) {
        const el = event.target;
        if (!(el instanceof HTMLElement)) return;
        if (el.scrollTop <= 0) scrolled.delete(el);
        else if (!scrolled.has(el)) {
            for (const old of scrolled) if (!old.isConnected) scrolled.delete(old);
            scrolled.add(el);
        }
    }

    const mutations = new MutationObserver(records => {
        if (records.some(record => record.attributeName === "data-list-scope")) {
            stack.length = 0;
            release();
            currentScope = scope();
            return;
        }
        schedule();
    });
    mutations.observe(pane, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-list-scope", "hidden"] });
    pane.addEventListener("click", click, true);
    pane.addEventListener("scroll", scroll, true);
    pane.addEventListener("pointerdown", release, true);
    pane.addEventListener("wheel", release, true);
    return () => {
        mutations.disconnect();
        stop();
        clearTimeout(expiry);
        cancelAnimationFrame(frame);
        pane.removeEventListener("click", click, true);
        pane.removeEventListener("scroll", scroll, true);
        pane.removeEventListener("pointerdown", release, true);
        pane.removeEventListener("wheel", release, true);
        for (const el of scrolled) {
            if (!el.isConnected || el.matches("input,textarea,[contenteditable=true],.chat-room-main-pane,.cp-kakao-thread-scroll")) continue;
            if (el.querySelector(itemSelector + ",li,article,[role=listitem],[class*=list],[class*=List]")) {
                el.dataset.listReset = "";
            }
        }
    };
}
