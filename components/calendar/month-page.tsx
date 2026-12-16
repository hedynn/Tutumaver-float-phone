"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronLeft, Palette } from "lucide-react";
import type { CalendarScheduleItem } from "@/lib/calendar-types";
import type { MenstrualDayState } from "@/lib/menstrual-storage";
import { formatIsoDate } from "@/lib/calendar-utils";
import { getLunarInfoByIso } from "@/lib/lunar";

const MONTH_CN = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"];
const WEEKDAY_CN = ["日", "一", "二", "三", "四", "五", "六"];

type MonthCell = {
  iso: string;
  day: number;
  weekday: number;      // 0 = 周日
  lunarLabel: string;
  lunarFirst: boolean;
};

type MonthBlock = {
  ym: string;           // "2026-7"（月份为 0 基）
  year: number;
  month: number;        // 0 基
  firstWeekday: number;
  weeks: MonthCell[][];
};

/** 构建 today ±12 个月的月历数据（农历只算一次） */
function buildMonths(todayIso: string): MonthBlock[] {
  const today = new Date(`${todayIso}T00:00:00`);
  const blocks: MonthBlock[] = [];
  for (let m = -12; m <= 12; m++) {
    const first = new Date(today.getFullYear(), today.getMonth() + m, 1);
    const year = first.getFullYear();
    const month = first.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const weeks: MonthCell[][] = [];
    let week: MonthCell[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      if (week.length > 0 && d.getDay() === 0) {
        weeks.push(week);
        week = [];
      }
      const lunar = getLunarInfoByIso(formatIsoDate(d));
      week.push({
        iso: formatIsoDate(d),
        day,
        weekday: d.getDay(),
        lunarLabel: lunar?.cellLabel ?? "",
        lunarFirst: lunar?.isFirstDay ?? false,
      });
    }
    if (week.length > 0) weeks.push(week);
    blocks.push({ ym: `${year}-${month}`, year, month, firstWeekday: first.getDay(), weeks });
  }
  return blocks;
}

export type CalendarMonthPosition = { ym: string; offset: number };

export function CalendarMonthPage({
  todayIso,
  itemsByDate,
  cycleMap,
  ownerStrip,
  initialPosition,
  onPickDay,
  onSwipeOwner,
  onClose,
  onOpenTheme,
  headerActions,
}: {
  todayIso: string;
  itemsByDate: Map<string, CalendarScheduleItem[]>;
  cycleMap: Map<string, MenstrualDayState> | null;
  ownerStrip: ReactNode;
  initialPosition?: CalendarMonthPosition;
  onPickDay: (iso: string, position: CalendarMonthPosition) => void;
  onSwipeOwner: (direction: -1 | 1) => void;
  onClose: () => void;
  onOpenTheme: () => void;
  headerActions?: ReactNode;
}) {
  const months = useMemo(() => buildMonths(todayIso), [todayIso]);
  const todayYm = useMemo(() => {
    const d = new Date(`${todayIso}T00:00:00`);
    return `${d.getFullYear()}-${d.getMonth()}`;
  }, [todayIso]);
  const [titleYm, setTitleYm] = useState(initialPosition?.ym ?? todayYm);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerH, setHeaderH] = useState(0);
  const headerHRef = useRef(0);
  headerHRef.current = headerH;
  const tickingRef = useRef(false);
  const swipeStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClickUntil = useRef(0);

  // 顶部玻璃悬浮层高度 → 滚动区 padding-top
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const measure = () => setHeaderH(header.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  // 记下眼前月份及偏移，不跟随详情页内另选的日期。
  const pickDay = (iso: string) => {
    const scroller = scrollRef.current;
    const block = scroller?.querySelector<HTMLElement>(`[data-ym="${titleYm}"]`);
    const offset = scroller && block ? scroller.scrollTop + headerH - block.offsetTop : 0;
    onPickDay(iso, { ym: titleYm, offset });
  };

  const scrollToYm = useCallback((ym: string, smooth: boolean, offset = 0) => {
    const scroller = scrollRef.current;
    const block = scroller?.querySelector<HTMLElement>(`[data-ym="${ym}"]`);
    if (!scroller || !block) return false;
    scroller.scrollTo({ top: block.offsetTop - headerH + offset, behavior: smooth ? "smooth" : "auto" });
    setTitleYm(ym);
    return true;
  }, [headerH]);

  // 量好顶栏后、绘制前只定位一次。首次进入看本月，详情返回看原处。
  const didInitRef = useRef(false);
  useLayoutEffect(() => {
    if (didInitRef.current || !headerH) return;
    didInitRef.current = true;
    if (initialPosition && scrollToYm(initialPosition.ym, false, initialPosition.offset)) return;
    scrollToYm(todayYm, false);
  }, [headerH, initialPosition, scrollToYm, todayYm]);

  const handleScroll = () => {
    if (tickingRef.current) return;
    tickingRef.current = true;
    requestAnimationFrame(() => {
      tickingRef.current = false;
      const scroller = scrollRef.current;
      if (!scroller) return;
      const probe = scroller.scrollTop + headerHRef.current + 60;
      for (const child of Array.from(scroller.children) as HTMLElement[]) {
        if (!(child instanceof HTMLElement) || !child.dataset.ym) continue;
        if (child.offsetTop + child.offsetHeight > probe) {
          const ym = child.dataset.ym;
          setTitleYm(prev => (prev === ym ? prev : ym));
          break;
        }
      }
    });
  };

  const [titleYear, titleMonth] = titleYm.split("-").map(Number);

  return (
    <div className="calendar-page calendar-page-month">
      <div
        className="calendar-month-scroll hide-scrollbar"
        ref={scrollRef}
        onScroll={handleScroll}
        style={{ paddingTop: headerH, touchAction: "pan-y pinch-zoom" }}
        onTouchStart={event => {
          suppressClickUntil.current = 0;
          const touch = event.touches.length === 1 ? event.touches[0] : null;
          swipeStart.current = touch && (event.target as Element).closest(".calendar-month-week")
            ? { id: touch.identifier, x: touch.clientX, y: touch.clientY }
            : null;
        }}
        onTouchCancel={() => { swipeStart.current = null; }}
        onTouchEnd={event => {
          const start = swipeStart.current;
          swipeStart.current = null;
          if (!start || event.touches.length) return;
          const touch = Array.from(event.changedTouches).find(item => item.identifier === start.id);
          if (!touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
          suppressClickUntil.current = performance.now() + 350;
          onSwipeOwner(dx < 0 ? 1 : -1);
        }}
        onClickCapture={event => {
          if (performance.now() >= suppressClickUntil.current) return;
          suppressClickUntil.current = 0;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {months.map(block => (
          <div key={block.ym} className="calendar-month-block" data-ym={block.ym}>
            <div
              className="calendar-month-label"
              style={{ "--label-offset": `${(block.firstWeekday / 7) * 100}%` } as CSSProperties}
            >
              <strong data-current={block.ym === todayYm ? "true" : undefined}>{block.month + 1}月</strong>
            </div>
            {block.weeks.map((week, wi) => (
              <div key={wi} className="calendar-month-week">
                {week.map(cell => {
                  const items = itemsByDate.get(cell.iso);
                  const cycle = cycleMap?.get(cell.iso) ?? null;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      className="calendar-month-cell"
                      data-today={cell.iso === todayIso ? "true" : undefined}
                      style={{ gridColumnStart: cell.weekday + 1 }}
                      aria-label={`${block.month + 1}月${cell.day}日${items?.length ? `，${items.length}个日程` : ""}`}
                      onClick={() => pickDay(cell.iso)}
                    >
                      <span className="calendar-month-num">{cell.day}</span>
                      <span className={`calendar-month-lunar${cell.lunarFirst ? " is-first" : ""}`}>{cell.lunarLabel}</span>
                      <span className="calendar-month-dots" aria-hidden="true">
                        {cycle ? <i className="calendar-cycle-dot" data-type={cycle.type} /> : null}
                        {items && items.length > 0 ? <i className="calendar-event-dot" data-color={items[0].colorKey} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* 顶部玻璃悬浮层：周几及以上区域，日历内容从下方透出 */}
      <div className="calendar-month-header" ref={headerRef}>
        <div className="calendar-apple-topbar">
          <button type="button" className="calendar-pill-btn calendar-back-btn" onClick={onClose} aria-label="返回桌面">
            <ChevronLeft size={19} />
            {titleYear}年
          </button>
          <span className="calendar-topbar-space" />
          {headerActions}
          <button type="button" className="calendar-icon-btn" onClick={onOpenTheme} aria-label="主题与自定义">
            <Palette size={17} />
          </button>
        </div>

        {ownerStrip}

        <div className="calendar-month-title">
          <strong>{MONTH_CN[titleMonth] ?? ""}</strong>
        </div>
        <div className="calendar-weekday-head" aria-hidden="true">
          {WEEKDAY_CN.map(w => (
            <span key={w}>{w}</span>
          ))}
        </div>
      </div>

      {/* 底部渐隐模糊 */}
      <div className="calendar-bottom-fade" aria-hidden="true" />

      <div className="calendar-float-bar">
        <button type="button" className="calendar-pill-btn" onClick={() => scrollToYm(todayYm, true)}>
          今天
        </button>
      </div>
    </div>
  );
}
