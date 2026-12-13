import type { ClipboardEvent, FormEvent } from "react";

// Keep empty drafts editable. Reject oversized pastes before Safari truncates them.
export function integerField(max: number) {
    const maxLength = String(max).length;
    return {
        type: "text",
        inputMode: "numeric" as const,
        pattern: "[0-9]*",
        maxLength,
        onPaste(event: ClipboardEvent<HTMLInputElement>) {
            const text = event.clipboardData.getData("text");
            const el = event.currentTarget;
            const selected = (el.selectionEnd ?? 0) - (el.selectionStart ?? 0);
            if (!/^\d+$/.test(text) || el.value.length - selected + text.length > maxLength) {
                event.preventDefault();
            }
        },
        onInput(event: FormEvent<HTMLInputElement>) {
            const el = event.currentTarget;
            el.value = el.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
        },
    };
}
