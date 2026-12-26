import type { ReactNode } from "react";

// Reading's local, iOS-inspired web glyphs. These are not Apple SF Symbols.
type ReadingIconName = "back" | "gear" | "palette" | "plus" | "search" | "contents" | "close" | "wand" | "pencil";

const glyphs: Record<ReadingIconName, ReactNode> = {
    back: <path d="m14.6 5.2-6.8 6.8 6.8 6.8"/>,
    gear: <><path d="m10.4 3-.55 2.1-1.8.76-1.88-1.05-2.32 2.32 1.05 1.9-.76 1.78L2 11.4v3.2l2.14.55.76 1.8-1.05 1.88 2.32 2.32 1.88-1.05 1.8.76.55 2.14h3.2l.55-2.14 1.8-.76 1.88 1.05 2.32-2.32-1.05-1.88.76-1.8L22 14.6v-3.2l-2.14-.55-.76-1.8 1.05-1.88-2.32-2.32-1.88 1.05-1.8-.76L13.6 3Z" transform="translate(1.56 0) scale(.87)"/><circle cx="12" cy="11.3" r="3.4"/></>,
    palette: <><path d="M12 3.2a8.8 8.8 0 1 0-.1 17.6h.7a2 2 0 0 0 1.5-3.3l-.6-.7a1.2 1.2 0 0 1 .9-2H17a4.2 4.2 0 0 0 4.2-4.4C21 6.5 16.9 3.2 12 3.2Z"/><circle cx="7.3" cy="10.1" r="1" fill="currentColor" stroke="none"/><circle cx="10.8" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="7.7" r="1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="11.1" r="1" fill="currentColor" stroke="none"/></>,
    plus: <path d="M12 5v14M5 12h14"/>,
    search: <><circle cx="10.6" cy="10.6" r="6.8"/><path d="m15.6 15.6 4.2 4.2"/></>,
    contents: <><g fill="currentColor" stroke="none"><circle cx="4.2" cy="6" r="1.1"/><circle cx="4.2" cy="12" r="1.1"/><circle cx="4.2" cy="18" r="1.1"/></g><path d="M8.2 6h12M8.2 12h12M8.2 18h12"/></>,
    close: <path d="m6.8 6.8 10.4 10.4m0-10.4L6.8 17.2"/>,
    wand: <path d="m5.2 18.9 12.3-12.3 2.9 2.9L8.1 21.8a1.8 1.8 0 0 1-2.55 0l-.35-.35a1.8 1.8 0 0 1 0-2.55Zm9.9-9.9 2.9 2.9M7.7 3v4M5.7 5h4M16 2v2.8M14.6 3.4h2.8M21 15v3M19.5 16.5h3"/>,
    pencil: <path d="m5.3 16.9 10.8-10.8 3.7 3.7L9 20.6l-4.6.9.9-4.6ZM14.1 8.1l3.7 3.7M15.8 6.4l1.55-1.55a1.65 1.65 0 0 1 2.3 0l1.35 1.35a1.65 1.65 0 0 1 0 2.3l-1.55 1.55"/>,
};

export function ReadingIcon({ name, size, strokeWidth }: { name: ReadingIconName; size: number; strokeWidth: number }) {
    return (
        <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
            fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            {glyphs[name]}
        </svg>
    );
}
