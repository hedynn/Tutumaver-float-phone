"use client";

import { useState } from "react";
import { StoryApp } from "./story-app";

/** Hide while busy instead of unmounting and aborting the model request. */
export function StoryAppHost({ visible, onClose }: { visible: boolean; onClose: () => void }) {
    const [busy, setBusy] = useState(false);
    if (!visible && !busy) return null;
    return <section className="phone-app-pane" aria-hidden={!visible} style={visible ? undefined : { display: "none" }}>
        <StoryApp visible={visible} onClose={onClose} onGeneratingChange={setBusy} />
    </section>;
}
