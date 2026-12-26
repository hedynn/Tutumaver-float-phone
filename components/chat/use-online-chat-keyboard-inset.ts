import { useEffect, type RefObject } from "react";
import { isIOSBrowser } from "@/lib/download-utils";

const OPEN_ATTRIBUTE = "data-online-keyboard-open";
const STATE_ATTRIBUTE = "data-chat-composer-keyboard-state";

/** iOS nudges the document itself. Remove the composer's home-indicator
 * allowance only after the text keyboard starts occupying the viewport. */
export function useOnlineChatKeyboardInset(roomRef: RefObject<HTMLDivElement | null>, enabled: boolean, trackWithoutInset = false) {
    const trimInset = enabled && isIOSBrowser();
    const observeKeyboard = trimInset || trackWithoutInset;
    useEffect(() => {
        const room = roomRef.current;
        const viewport = window.visualViewport;
        if (!observeKeyboard || !room || !viewport) return;

        const layoutHeight = () => Math.max(window.innerHeight, document.documentElement.clientHeight);
        let restingHeight = Math.max(layoutHeight(), viewport.height);
        let width = window.innerWidth;
        let frame = 0;
        const update = () => {
            frame = 0;
            if (window.innerWidth !== width) {
                width = window.innerWidth;
                restingHeight = Math.max(layoutHeight(), viewport.height);
            }

            const focused = document.activeElement;
            const textInput = focused?.matches('textarea, input:not([type]), input[type="text"], [contenteditable="true"]') ?? false;
            const inComposer = textInput && focused?.closest(".chat-input-bar")?.parentElement === room;
            const keyboardVisible = Math.abs(viewport.scale - 1) <= 0.05
                && Math.max(restingHeight, layoutHeight()) - viewport.height > 80;
            // Keep send/sticker controls stable while focus blurs but the
            // system keyboard is still dismissing. Don't retain it in another field.
            const keepForDismissal = room.getAttribute(STATE_ATTRIBUTE) === "open" && !textInput;
            const composerKeyboardOpen = keyboardVisible && (inComposer || keepForDismissal);
            const state = composerKeyboardOpen ? "open" : "closed";
            if (room.getAttribute(STATE_ATTRIBUTE) !== state) room.setAttribute(STATE_ATTRIBUTE, state);
            // Kakao groups and non-iOS rooms only observe button state.
            // Keep their existing geometry; trim the inset only on iOS private chat.
            const shouldTrimInset = trimInset && composerKeyboardOpen;
            if (room.hasAttribute(OPEN_ATTRIBUTE) !== shouldTrimInset) room.toggleAttribute(OPEN_ATTRIBUTE, shouldTrimInset);
            if (!keyboardVisible && !inComposer) restingHeight = Math.max(layoutHeight(), viewport.height);
        };
        const refresh = () => {
            if (!frame) frame = window.requestAnimationFrame(update);
        };

        viewport.addEventListener("resize", refresh);
        viewport.addEventListener("scroll", refresh);
        window.addEventListener("resize", refresh);
        document.addEventListener("focusin", refresh);
        document.addEventListener("focusout", refresh);
        // Returning from a system overlay can settle geometry without another
        // input focus event. Re-read it, but never force focus or scroll.
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("pageshow", refresh);
        refresh();
        return () => {
            window.cancelAnimationFrame(frame);
            viewport.removeEventListener("resize", refresh);
            viewport.removeEventListener("scroll", refresh);
            window.removeEventListener("resize", refresh);
            document.removeEventListener("focusin", refresh);
            document.removeEventListener("focusout", refresh);
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener("pageshow", refresh);
            room.removeAttribute(OPEN_ATTRIBUTE);
            room.removeAttribute(STATE_ATTRIBUTE);
        };
    }, [observeKeyboard, trimInset, roomRef]);
}
