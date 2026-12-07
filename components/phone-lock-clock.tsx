'use client';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { formatPhoneLockDate, lockClockFont, lockClockWeight, type PhoneLockConfig } from '@/lib/phone-lock';

export function PhoneLockClock({ clock, config }: { clock: Date | null; config: PhoneLockConfig }) {
  const glassId = 'lock-clock-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const tint = config.clockTint || '#fff';
  const opacity = Math.min(1, Math.max(.2, config.clockOpacity ?? 1));
  const size = Math.min(135, Math.max(65, config.clockSize ?? 100));
  const stretch = Math.min(450, Math.max(100, Number(config.clockStretch) || 100));
  const offset = Math.min(120, Math.max(-20, Number(config.clockOffsetY) || 0));
  const family = config.clockFollowGlobalFont
    ? 'var(--app-font-family,system-ui,sans-serif)'
    : lockClockFont(config.clockFont);
  const weight = lockClockWeight(config);
  const glyphs = useRef<SVGTextElement>(null);
  const measureContext = useRef<CanvasRenderingContext2D | null>(null);
  const [bounds, setBounds] = useState({ top: 58, height: 87, width: 360 });
  const clockText = clock
    ? `${String(config.hour12 ? clock.getHours() % 12 || 12 : clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`
    : '--:--';

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (!glyphs.current?.isConnected) return;
      const box = glyphs.current.getBBox();
      if (box.height <= 0) return;
      const font = getComputedStyle(glyphs.current);
      const context = measureContext.current ??= document.createElement('canvas').getContext('2d');
      if (context) context.font = `${weight} ${font.fontSize} ${font.fontFamily}`;
      const metrics = context?.measureText(clockText);
      const ascent = metrics?.actualBoundingBoxAscent;
      const descent = metrics?.actualBoundingBoxDescent;
      const top = Math.floor(ascent && ascent > 0 ? 142 - ascent : box.y) - 1;
      const bottom = Math.ceil(ascent && descent !== undefined ? 142 + descent : box.y + box.height) + 1;
      const height = bottom - top;
      const width = Math.max(360, Math.ceil(2 * Math.max(-box.x, box.x + box.width)) + 2);
      setBounds(current => current.top === top && current.height === height && current.width === width
        ? current : { top, height, width });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    document.fonts?.addEventListener('loadingdone', schedule);
    const observer = config.clockFollowGlobalFont ? new MutationObserver(records => {
      const isStyle = (node: Node) => node instanceof Element && node.matches('style, link[rel="stylesheet"]');
      if (records.some(record =>
        isStyle(record.target)
        || (record.target.nodeType === Node.TEXT_NODE && record.target.parentElement?.tagName === 'STYLE')
        || Array.from(record.addedNodes).some(isStyle)
        || Array.from(record.removedNodes).some(isStyle)
      )) schedule();
    }) : null;
    observer?.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      document.fonts?.removeEventListener('loadingdone', schedule);
    };
  }, [clockText, family, weight, config.clockFollowGlobalFont]);

  return (
    <div className="phone-lock-clock" data-clock-font={config.clockFollowGlobalFont ? 'global' : 'apple'}
      data-clock-custom="true" style={{
        '--lock-clock-offset': `${offset}px`,
        '--lock-clock-ratio': bounds.width / (bounds.height * stretch / 100),
        '--lock-clock-family': family,
      } as CSSProperties}>
      <div className="phone-lock-date">{clock ? formatPhoneLockDate(clock, config) : ' '}</div>
      <time aria-label={clockText} style={{ width: `min(${size}%,calc(100% + 36px))`, opacity }}>
        <svg viewBox={`${-bounds.width / 2} ${bounds.top} ${bounds.width} ${bounds.height}`}
          preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={`${glassId}-fill`} x2="30%" y2="100%">
              <stop stopColor={tint} stopOpacity=".38" />
              <stop offset=".53" stopColor={tint} stopOpacity=".13" />
              <stop offset="1" stopColor={tint} stopOpacity=".28" />
            </linearGradient>
            <linearGradient id={`${glassId}-edge`} x2="30%" y2="100%">
              <stop stopColor={tint} stopOpacity=".50" />
              <stop offset=".55" stopColor={tint} stopOpacity=".15" />
              <stop offset="1" stopColor={tint} stopOpacity=".38" />
            </linearGradient>
          </defs>
          <text ref={glyphs} x="0" y="142" textAnchor="middle" fontWeight={weight}
            fill={`url(#${glassId}-fill)`} stroke={`url(#${glassId}-edge)`} strokeWidth=".65">{clockText}</text>
        </svg>
      </time>
    </div>
  );
}
