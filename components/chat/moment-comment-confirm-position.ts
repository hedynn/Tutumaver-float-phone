// The confirmation is positioned in its own overlay, not in the coordinates
// of a fixed menu or the trash icon. iOS may visually pan/scale the phone shell.
export function placeMomentCommentConfirm(
    dialog: HTMLElement,
    overlay: HTMLElement,
    row: HTMLElement,
    feedBody: HTMLElement | null,
    feedHeader: HTMLElement | null,
): boolean {
    if (!row.isConnected || !overlay.offsetWidth || !overlay.offsetHeight) return false;

    const frame = overlay.getBoundingClientRect();
    const body = feedBody?.getBoundingClientRect();
    const header = feedHeader?.getBoundingClientRect();
    const anchor = row.getBoundingClientRect();
    const vp = window.visualViewport;
    const vpX = vp?.offsetLeft ?? 0;
    const vpY = vp?.offsetTop ?? 0;
    const sx = frame.width / overlay.offsetWidth;
    const sy = frame.height / overlay.offsetHeight;
    if (sx <= 0 || sy <= 0) return false;

    const margin = 8 * sy;
    const gap = 8 * sy;
    const left = Math.max(frame.left, vpX) + 8 * sx;
    const right = Math.min(frame.right, vpX + (vp?.width ?? window.innerWidth)) - 8 * sx;
    const top = Math.max(frame.top, body?.top ?? frame.top, header?.bottom ?? frame.top, vpY) + margin;
    const bottom = Math.min(frame.bottom, body?.bottom ?? frame.bottom, vpY + (vp?.height ?? window.innerHeight)) - margin;
    if (right <= left || bottom <= top || anchor.bottom <= top - margin || anchor.top >= bottom + margin) return false;

    // Measure at the available width. Use scrollHeight so a dialog which
    // became scrollable in a small space can recover when the space grows.
    dialog.style.maxWidth = `${Math.floor((right - left) / sx)}px`;
    const capacity = bottom - top;
    const naturalHeight = (dialog.scrollHeight + dialog.offsetHeight - dialog.clientHeight) * sy;
    const above = Math.max(0, anchor.top - gap - top);
    const below = Math.max(0, bottom - anchor.bottom - gap);
    const useBelow = above < naturalHeight && (below >= naturalHeight || below > above);
    const space = useBelow ? below : above;
    // Keep the comment uncovered whenever there is room to read/confirm.
    // In very short viewports, retain a scrollable dialog near the comment.
    const maxHeight = Math.min(capacity, Math.max(space, 112 * sy));
    dialog.style.maxHeight = `${Math.floor(maxHeight / sy)}px`;

    const height = Math.min(dialog.offsetHeight * sy, capacity);
    const y = useBelow ? anchor.bottom + gap : anchor.top - gap - height;
    dialog.style.left = `${((left + right) / 2 - frame.left) / sx - dialog.offsetWidth / 2}px`;
    dialog.style.top = `${(Math.max(top, Math.min(y, bottom - height)) - frame.top) / sy}px`;
    return true;
}
