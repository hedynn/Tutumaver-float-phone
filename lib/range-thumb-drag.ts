/** One delegated policy for every native range, including dynamically mounted dialogs. */
export function installRangeThumbDrag(doc: Document = document): () => void {
    const win = doc.defaultView!;
    type Drag = { input: HTMLInputElement; id: number; x: number; y: number; value: number; span: number; min: number; max: number; step: number; rtl: boolean; changed: boolean };
    let drag: Drag | undefined;
    const range = (target: EventTarget | null): HTMLInputElement | null => {
        const element = target as HTMLElement | null;
        const input = element?.closest?.('input[type="range"]') as HTMLInputElement | null;
        return input && !input.disabled && !input.matches(':disabled') ? input : null;
    };
    const finish = () => {
        const current = drag;
        drag = undefined;
        if (!current) return;
        try { current.input.releasePointerCapture(current.id); } catch { /* already released */ }
        if (current.changed) current.input.dispatchEvent(new win.Event('change', { bubbles: true }));
    };
    const down = (event: PointerEvent) => {
        const input = range(event.target);
        if (!input || !event.isPrimary || event.button !== 0) return;
        // Native pointerdown seeks even before a drag. Prevent it on both track and thumb.
        event.preventDefault();
        const rect = input.getBoundingClientRect(), style = win.getComputedStyle(input);
        const scale = input.offsetWidth ? rect.width / input.offsetWidth : 1;
        let thumb = 18;
        // Engines exposing pseudo styles can retain the exact app-specific thumb width.
        try {
            const pseudo = win.getComputedStyle(input, '::-webkit-slider-thumb');
            const width = parseFloat(pseudo.width);
            if (width >= 8 && width <= 40) thumb = width;
        } catch { /* unsupported pseudo style */ }
        const left = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.borderLeftWidth) || 0);
        const right = (parseFloat(style.paddingRight) || 0) + (parseFloat(style.borderRightWidth) || 0);
        const min = input.min === '' ? 0 : Number(input.min), max = input.max === '' ? 100 : Number(input.max);
        if (!(max > min)) return;
        const span = rect.width - (left + right + thumb) * scale;
        if (!(span > 0)) return;
        const value = Number(input.value), rtl = style.direction === 'rtl';
        const fraction = (value - min) / (max - min);
        const center = rect.left + (left + thumb / 2) * scale + (rtl ? 1 - fraction : fraction) * span;
        if (Math.abs(event.clientX - center) > thumb * scale / 2 + 2 || event.clientY < rect.top || event.clientY > rect.bottom) return;
        finish();
        drag = { input, id: event.pointerId, x: event.clientX, y: event.clientY, value, span, min, max, step: input.step === 'any' ? 0 : Number(input.step) || 1, rtl, changed: false };
        input.focus({ preventScroll: true });
        try { input.setPointerCapture(event.pointerId); } catch { /* document listeners still follow mouse */ }
    };
    const move = (event: PointerEvent) => {
        const current = drag;
        if (!current || event.pointerId !== current.id) return;
        if (!current.input.isConnected || current.input.disabled) { finish(); return; }
        const dx = event.clientX - current.x, dy = event.clientY - current.y;
        if (!current.changed && Math.abs(dy) > Math.max(4, Math.abs(dx))) { finish(); return; }
        if (Math.abs(dx) < 3 && !current.changed) return;
        event.preventDefault();
        let value = current.value + dx / current.span * (current.max - current.min) * (current.rtl ? -1 : 1);
        if (current.step) value = current.min + Math.round((value - current.min) / current.step) * current.step;
        value = Math.max(current.min, Math.min(current.max, Number(value.toFixed(10))));
        if (Number(current.input.value) === value) return;
        // Bypass React's value tracker, then deliver the ordinary input/change contract.
        const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!;
        setter.call(current.input, String(value));
        current.changed = true;
        current.input.dispatchEvent(new win.Event('input', { bubbles: true }));
    };
    const up = (event: PointerEvent) => { if (event.pointerId === drag?.id) finish(); };
    const blockNative = (event: Event) => { if (range(event.target)) event.preventDefault(); };
    doc.addEventListener('pointerdown', down, { capture: true, passive: false });
    doc.addEventListener('pointermove', move, { capture: true, passive: false });
    doc.addEventListener('pointerup', up, true);
    doc.addEventListener('pointercancel', up, true);
    doc.addEventListener('mousedown', blockNative, true);
    doc.addEventListener('click', blockNative, true);
    win.addEventListener('blur', finish);
    return () => {
        finish();
        doc.removeEventListener('pointerdown', down, true);
        doc.removeEventListener('pointermove', move, true);
        doc.removeEventListener('pointerup', up, true);
        doc.removeEventListener('pointercancel', up, true);
        doc.removeEventListener('mousedown', blockNative, true);
        doc.removeEventListener('click', blockNative, true);
        win.removeEventListener('blur', finish);
    };
}
