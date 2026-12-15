import { useEffect, type RefObject } from "react";
import { isIOSBrowser } from "@/lib/download-utils";

const OPEN_ATTRIBUTE = "data-online-keyboard-open";

/** iOS nudges the document itself. Remove the composer's home-indicator
 * allowance only after the text keyboard starts occupying the viewport. */
export function useOnlineChatKeyboardInset(roomRef: RefObject<HTMLDivElement | null>, enabled: boolean) {
    useEffect(() => {
        const room = roomRef.current;
        const viewport = window.visualViewport;
        if (!enabled || !room || !viewport || !isIOSBrowser()) return;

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
            const composer = room.querySelector(":scope > .chat-input-bar");
            const textInput = focused?.matches('textarea, input:not([type]), input[type="text"], [contenteditable="true"]') ?? false;
            const inComposer = Boolean(textInput && composer?.contains(focused));
            const keyboardVisible = Math.abs(viewport.scale - 1) <= 0.05
                && Math.max(restingHeight, layoutHeight()) - viewport.height > 80;
            // Keep send/sticker controls stable while focus blurs but the
            // system keyboard is still dismissing. Don't retain it in another field.
            const keepForDismissal = room.hasAttribute(OPEN_ATTRIBUTE) && !textInput;
            room.toggleAttribute(OPEN_ATTRIBUTE, keyboardVisible && (inComposer || keepForDismissal));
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
        refresh();
        return () => {
            window.cancelAnimationFrame(frame);
            viewport.removeEventListener("resize", refresh);
            viewport.removeEventListener("scroll", refresh);
            window.removeEventListener("resize", refresh);
            document.removeEventListener("focusin", refresh);
            document.removeEventListener("focusout", refresh);
            room.removeAttribute(OPEN_ATTRIBUTE);
        };
    }, [enabled, roomRef]);
}
