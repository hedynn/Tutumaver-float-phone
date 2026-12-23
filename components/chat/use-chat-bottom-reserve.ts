"use client";

import { useLayoutEffect, type RefObject } from "react";
import { isIOSBrowser } from "@/lib/download-utils";

const CHAT_BOTTOM_RESERVE_CSS_VAR = "--chat-bottom-reserve";
const STICK_TO_BOTTOM_THRESHOLD = 120;

function findBottomOverlay(wrapper: HTMLElement): HTMLElement | null {
    for (const child of Array.from(wrapper.children)) {
        if (!(child instanceof HTMLElement)) continue;
        const ui = child.dataset.ui;
        if (ui === "input" || ui === "multi-select") return child;
    }
    return null;
}

export function useChatBottomReserve<TWrapper extends HTMLElement, TScroll extends HTMLElement>(
    wrapperRef: RefObject<TWrapper | null>,
    scrollRef: RefObject<TScroll | null>,
    refreshKey: string,
    nativeOnlineKeyboard = false,
) {
    useLayoutEffect(() => {
        if (typeof window === "undefined") return;
        const wrapper = wrapperRef.current;
        if (!wrapper) return;

        const useNativeGeometry = nativeOnlineKeyboard && isIOSBrowser();
        let frame = 0;
        let bottomScrollFrame = 0;
        let observer: ResizeObserver | null = null;

        const scheduleStickToBottom = () => {
            if (bottomScrollFrame) window.cancelAnimationFrame(bottomScrollFrame);
            bottomScrollFrame = window.requestAnimationFrame(() => {
                bottomScrollFrame = 0;
                const el = scrollRef.current;
                if (el) el.scrollTop = el.scrollHeight;
            });
        };

        const measure = () => {
            frame = 0;
            const overlay = findBottomOverlay(wrapper);
            if (!overlay) {
                wrapper.style.removeProperty(CHAT_BOTTOM_RESERVE_CSS_VAR);
                return;
            }

            const focusClearance = Number.parseFloat(getComputedStyle(overlay).getPropertyValue("--chat-composer-focus-clearance")) || 0;
            const height = overlay.offsetHeight + focusClearance;
            const reserve = height > 0 ? `${height}px` : "";
            if (useNativeGeometry && wrapper.style.getPropertyValue(CHAT_BOTTOM_RESERVE_CSS_VAR) === reserve) return;

            const el = scrollRef.current;
            const wasNearBottom = el
                ? el.scrollHeight - el.scrollTop - el.clientHeight < STICK_TO_BOTTOM_THRESHOLD
                : false;

            if (reserve) {
                wrapper.style.setProperty(CHAT_BOTTOM_RESERVE_CSS_VAR, reserve);
            } else {
                wrapper.style.removeProperty(CHAT_BOTTOM_RESERVE_CSS_VAR);
            }

            if (wasNearBottom && el && !wrapper.hasAttribute("data-reply-editor-open")) {
                // Apply a genuine resize and its scroll-anchor correction in
                // the same paint; don't chase the native keyboard's panning.
                if (useNativeGeometry) el.scrollTop = el.scrollHeight;
                else scheduleStickToBottom();
            }
        };

        const requestMeasure = () => {
            if (frame) window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(measure);
        };

        const overlay = findBottomOverlay(wrapper);
        if (overlay && typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver(useNativeGeometry ? measure : requestMeasure);
            // The iOS keyboard toggle can change only the composer's safe-area
            // padding. Observe the same outer box that measure() reads.
            if (useNativeGeometry) observer.observe(overlay, { box: "border-box" });
            else observer.observe(overlay);
        }

        measure();
        // The native visual viewport moves without necessarily resizing the
        // composer. Only real composer resizes need to move the message list.
        if (!useNativeGeometry || !observer) {
            window.addEventListener("resize", requestMeasure);
            wrapper.addEventListener("focusin", requestMeasure);
            wrapper.addEventListener("focusout", requestMeasure);
            window.visualViewport?.addEventListener("resize", requestMeasure);
            window.visualViewport?.addEventListener("scroll", requestMeasure);
        }

        return () => {
            if (frame) window.cancelAnimationFrame(frame);
            if (bottomScrollFrame) window.cancelAnimationFrame(bottomScrollFrame);
            observer?.disconnect();
            window.removeEventListener("resize", requestMeasure);
            wrapper.removeEventListener("focusin", requestMeasure);
            wrapper.removeEventListener("focusout", requestMeasure);
            window.visualViewport?.removeEventListener("resize", requestMeasure);
            window.visualViewport?.removeEventListener("scroll", requestMeasure);
        };
    }, [wrapperRef, scrollRef, refreshKey, nativeOnlineKeyboard]);
}
