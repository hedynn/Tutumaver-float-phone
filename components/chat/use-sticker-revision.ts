import { useEffect, useState } from "react";

export function useStickerRevision() {
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        const refresh = () => setRevision(value => value + 1);
        window.addEventListener("sticker-packs-updated", refresh);
        return () => window.removeEventListener("sticker-packs-updated", refresh);
    }, []);
    return revision;
}
