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

/** Floating glass composers leave a real gap below their border box. Native
 * and flat composers already account for their inset in their own height. */
function glassBottomInset(wrapper: HTMLElement, overlay: HTMLElement, style: CSSStyleDeclaration): number | null {
    if (wrapper.dataset.offlineMode !== "false" || overlay.dataset.ui !== "input"
        || overlay.dataset.iiKktReady !== "true" || style.position !== "absolute") return null;
    const skin = getComputedStyle(wrapper);
    if (skin.getPropertyValue("--ii-kkt-chat-header").trim() !== "1"
        || skin.getPropertyValue("--ii-kkt-flat-quote").trim() !== "0") return null;
    // Computed lengths are in layout CSS pixels. If WebKit exposes an unresolved
    // max()/env() expression, use the same untransformed offset-parent geometry.
    const bottom = style.bottom.trim();
    if (/^-?[\d.]+px$/.test(bottom)) return Math.max(0, Number.parseFloat(bottom) || 0);
    if (overlay.offsetParent === wrapper) return Math.max(0, wrapper.clientHeight - overlay.offsetTop - overlay.offsetHeight);
    return 0;
}

export function useChatBottomReserve<TWrapper extends HTMLElement, TScroll extends HTMLElement>(
    wrapperRef: RefObject<TWrapper | null>,
    scrollRef: RefObject<TScroll | null>,
    refreshKey: string,
    nativeOnlineKeyboard = false,
    effectiveGlassCSS?: string,
) {
    useLayoutEffect(() => {
        if (typeof window === "undefined") return;
        const wrapper = wrapperRef.current;
        if (!wrapper) return;

        const useNativeGeometry = nativeOnlineKeyboard && isIOSBrowser();
        let frame = 0;
        let bottomScrollFrame = 0;
        let observer: ResizeObserver | null = null;
        let attributes: MutationObserver | null = null;
        let measuredGlass = false;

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
                measuredGlass = false;
                return;
            }

            const style = getComputedStyle(overlay);
            const focusClearance = Number.parseFloat(style.getPropertyValue("--chat-composer-focus-clearance")) || 0;
            const inset = glassBottomInset(wrapper, overlay, style);
            const wasGlass = measuredGlass;
            measuredGlass = inset !== null;
            const height = overlay.offsetHeight + focusClearance + (inset ?? 0);
            const reserve = height > 0 ? `${height}px` : "";
            if ((useNativeGeometry || wasGlass || measuredGlass) && wrapper.style.getPropertyValue(CHAT_BOTTOM_RESERVE_CSS_VAR) === reserve) return;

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

        // Toggling the skin/ready/keyboard states may move only the bottom
        // edge (no ResizeObserver delivery). Remeasure only glass or a room
        // leaving glass. This never tracks the iOS visual viewport directly.
        const requestGlassMeasure = () => {
            const current = findBottomOverlay(wrapper);
            if (measuredGlass || (current && glassBottomInset(wrapper, current, getComputedStyle(current)) !== null)) {
                requestMeasure();
            }
        };
        if (typeof MutationObserver !== "undefined") {
            attributes = new MutationObserver(requestGlassMeasure);
            attributes.observe(wrapper, { attributes: true, attributeFilter: ["data-ii-kkt-style", "data-online-keyboard-open", "data-offline-notes", "data-offline-mode"] });
            if (overlay) attributes.observe(overlay, { attributes: true, attributeFilter: ["data-ii-kkt-ready"] });
        }
        window.addEventListener("chat-session-css-updated", requestGlassMeasure);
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
            attributes?.disconnect();
            window.removeEventListener("chat-session-css-updated", requestGlassMeasure);
            window.removeEventListener("resize", requestMeasure);
            wrapper.removeEventListener("focusin", requestMeasure);
            wrapper.removeEventListener("focusout", requestMeasure);
            window.visualViewport?.removeEventListener("resize", requestMeasure);
            window.visualViewport?.removeEventListener("scroll", requestMeasure);
        };
    }, [wrapperRef, scrollRef, refreshKey, nativeOnlineKeyboard, effectiveGlassCSS]);
}
