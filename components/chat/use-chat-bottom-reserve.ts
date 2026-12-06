"use client";

import { useLayoutEffect, type RefObject } from "react";

import { isIOSBrowser } from "@/lib/download-utils";

const CHAT_BOTTOM_RESERVE_CSS_VAR = "--chat-bottom-reserve";
const IOS_COMPOSER_BOTTOM_CSS_VAR = "--ios-character-composer-bottom";
const IOS_COMPOSER_KEYBOARD_GAP = 8;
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
) {
    useLayoutEffect(() => {
        if (typeof window === "undefined") return;
        const wrapper = wrapperRef.current;
        if (!wrapper) return;

        const viewport = wrapper.hasAttribute("data-offline-mode") && isIOSBrowser() ? window.visualViewport : null;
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
            const keyboardOpen = viewport && viewport.scale === 1
                && document.documentElement.clientHeight - viewport.height > 100;
            const field = document.activeElement;
            const composerBottom = keyboardOpen && overlay?.dataset.ui === "input"
                && field instanceof HTMLTextAreaElement && overlay.contains(field)
                ? Math.round(wrapper.getBoundingClientRect().bottom - viewport.offsetTop - viewport.height)
                    + IOS_COMPOSER_KEYBOARD_GAP
                : null;
            wrapper.toggleAttribute("data-ios-character-keyboard", composerBottom !== null);
            if (composerBottom === null) {
                wrapper.style.removeProperty(IOS_COMPOSER_BOTTOM_CSS_VAR);
            } else {
                wrapper.style.setProperty(IOS_COMPOSER_BOTTOM_CSS_VAR, `${composerBottom}px`);
            }

            if (!overlay) {
                wrapper.style.removeProperty(CHAT_BOTTOM_RESERVE_CSS_VAR);
                return;
            }

            const el = scrollRef.current;
            const wasNearBottom = el
                ? el.scrollHeight - el.scrollTop - el.clientHeight < STICK_TO_BOTTOM_THRESHOLD
                : false;
            const focusClearance = Number.parseFloat(getComputedStyle(overlay).getPropertyValue("--chat-composer-focus-clearance")) || 0;
            const height = overlay.offsetHeight + (composerBottom === null ? focusClearance : Math.max(0, composerBottom));

            if (height > 0) {
                wrapper.style.setProperty(CHAT_BOTTOM_RESERVE_CSS_VAR, `${height}px`);
            } else {
                wrapper.style.removeProperty(CHAT_BOTTOM_RESERVE_CSS_VAR);
            }

            if (wasNearBottom) scheduleStickToBottom();
        };

        const requestMeasure = () => {
            if (frame) window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(measure);
        };

        const overlay = findBottomOverlay(wrapper);
        if (overlay && typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver(requestMeasure);
            observer.observe(overlay);
        }

        measure();
        window.addEventListener("resize", requestMeasure);
        wrapper.addEventListener("focusin", requestMeasure);
        wrapper.addEventListener("focusout", requestMeasure);
        window.visualViewport?.addEventListener("resize", requestMeasure);
        window.visualViewport?.addEventListener("scroll", requestMeasure);

        return () => {
            if (frame) window.cancelAnimationFrame(frame);
            if (bottomScrollFrame) window.cancelAnimationFrame(bottomScrollFrame);
            observer?.disconnect();
            wrapper.removeAttribute("data-ios-character-keyboard");
            wrapper.style.removeProperty(IOS_COMPOSER_BOTTOM_CSS_VAR);
            window.removeEventListener("resize", requestMeasure);
            wrapper.removeEventListener("focusin", requestMeasure);
            wrapper.removeEventListener("focusout", requestMeasure);
            window.visualViewport?.removeEventListener("resize", requestMeasure);
            window.visualViewport?.removeEventListener("scroll", requestMeasure);
        };
    }, [wrapperRef, scrollRef, refreshKey]);
}
