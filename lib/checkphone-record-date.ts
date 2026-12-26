// Read-only presentation of a record's own date. Never inspect its title/body:
// an event mentioned there need not be the date the note was updated.
type RecordDate = { label: string; order: number | null };

function dayKey(y: number, m: number, d: number): number | null {
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = Date.UTC(y, m - 1, d);
  return new Date(t).getUTCDate() === d ? t : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayMs = 86_400_000;

export function checkPhoneRecordDate(raw: string, referenceIso?: string): RecordDate {
  const text = (raw ?? "").trim();
  const original = { label: text, order: null };
  // Reference to the saved snapshot, not Date.now(): reopening an unchanged
  // archive must not shuffle legacy labels such as “昨天” on a different day.
  const ref = referenceIso ? new Date(referenceIso) : null;
  const hasRef = ref !== null && Number.isFinite(ref.getTime());
  const refYear = hasRef ? ref.getFullYear() : undefined;
  const refDay = hasRef ? Date.UTC(ref.getFullYear(),ref.getMonth(),ref.getDate()) : null;
  const result = (y: number, m: number, d: number, h?: number, min?: number, sec = 0): RecordDate => {
    const start = dayKey(y,m,d);
    if (start === null || (h !== undefined && (h > 23 || min === undefined || min > 59 || sec > 59))) return original;
    return {
      order: start + (h ?? 0)*3600000 + (min ?? 0)*60000 + sec*1000,
      label: (y === refYear ? "" : y + "年") + m + "月" + d + "日" + (h === undefined ? "" : " " + pad(h) + ":" + pad(min!)),
    };
  };

  // Match literal calendar dates before parsing instants. In particular,
  // YYYY-MM-DD is not UTC midnight to be shifted into a different local day.
  const absolute = text.match(/^(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})(?:日|号)?(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/);
  if (absolute) {
    const [,year,month,day,hour,minute,second,zone] = absolute;
    const m = Number(month), d = Number(day), h = hour === undefined ? undefined : Number(hour), min = minute === undefined ? undefined : Number(minute);
    let y = year ? Number(year) : refYear;
    if (y === undefined) return original;
    // A yearless December in a January snapshot is the previous December.
    if (!year && hasRef && (m > ref.getMonth()+1 || (m === ref.getMonth()+1 && d > ref.getDate()))) y--;
    const local = result(y,m,d,h,min,Number(second ?? 0));
    if (!year && local.order !== null) local.label = local.label.replace(/^\d{4}年/, "");
    if (!zone || local.order === null) return local;
    // Only explicit time-zone offsets describe absolute instants.
    if (!year || !/^\d{4}-\d{2}-\d{2}T/.test(text)) return original;
    const t = new Date(text);
    if (!Number.isFinite(t.getTime())) return original;
    const converted = result(t.getFullYear(),t.getMonth()+1,t.getDate(),t.getHours(),t.getMinutes(),t.getSeconds());
    if (converted.order !== null) converted.order += t.getMilliseconds();
    return converted;
  }

  // Relative labels have no reliable absolute display date of their own.
  // Keep their label verbatim. Use the snapshot only to place them in order.
  if (refDay === null || !hasRef) return original;
  const relative = text.match(/^(今天|今日|昨天|昨日|前天)?\s*(?:(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (text && relative) {
    const [,name,h,m,s] = relative;
    if (Number(h ?? 0)>23 || Number(m ?? 0)>59 || Number(s ?? 0)>59) return original;
    const days = name === "前天" ? 2 : name === "昨天" || name === "昨日" ? 1 : 0;
    return {label:text,order:refDay-days*dayMs+Number(h??0)*3600000+Number(m??0)*60000+Number(s??0)*1000};
  }
  const ago = text.match(/^(\d{1,4})\s*(天|小时|分钟)前$/);
  if (!ago && text !== "刚刚") return original;
  const n = ago ? Number(ago[1]) : 0;
  const unit = ago?.[2];
  if (unit === "天") return {label:text,order:refDay-n*dayMs};
  const t = new Date(ref.getTime() - n*(unit === "小时" ? 3600000 : 60000));
  return {label:text,order:Date.UTC(t.getFullYear(),t.getMonth(),t.getDate(),t.getHours(),t.getMinutes(),t.getSeconds())};
}

type DatedRow = { id: string; historicalClockKnown?: boolean };

// A recalled day is an immutable calendar label, not the UTC date of the
// stored midnight instant. A prior ordinary merge may have retained its ID
// while writing newer content: in that case display/compare the actual date.
export function checkPhoneHistoricalDayFromId(id: string) {
  return typeof id === "string" ? id.match(/^history-simulation:(\d{4}-\d{2}-\d{2}):/)?.[1] ?? "" : "";
}
export function checkPhoneHistoricalDisplayDay(row: DatedRow, raw?: string): string {
  const day = checkPhoneHistoricalDayFromId(row.id);
  if (!day || checkPhoneRecordDate(day).order === null) return "";
  // New recalls preserve an explicitly generated clock. Older date-only
  // records keep their original day label even when stored as midnight.
  const invalidated=(row as DatedRow & {historicalContinuityInvalidated?:boolean}).historicalContinuityInvalidated===true;
  if (row.historicalClockKnown === true) {
    if (invalidated) return "";
    const clock=raw?.match(/(?:T|\s)(\d{2}:\d{2}(?::\d{2})?)/)?.[1];
    return clock && raw?.startsWith(day) ? day+" "+clock : "";
  }
  if (!invalidated) return day;
  if (typeof raw !== "string" || !raw) return day;
  const actual = checkPhoneRecordDate(raw).order;
  // A mixed record with an unchanged date-only value does not gain a fake clock.
  return actual === checkPhoneRecordDate(day).order ? day : "";
}

export function checkPhoneEventDay(row: DatedRow, raw: unknown): string {
  const value = typeof raw === "string" ? raw : "";
  const recalled = checkPhoneHistoricalDisplayDay(row, value);
  if (recalled) return recalled.slice(0,10);
  const order = checkPhoneRecordDate(value).order;
  return order === null ? "" : new Date(order).toISOString().slice(0,10);
}

// Entity lists (saved items, liked videos, books, playlists, game progress,
// etc.) intentionally keep their existing identity independent of dates.
const eventDateFields: Readonly<Record<string, readonly string[]>> = {
  history: ["createdAt"], watchHistory: ["createdAt"], posts: ["createdAt"],
  works: ["createdAt"], comments: ["createdAt"], photos: ["shotAtLabel"],
  emails: ["timeLabel"], recents: ["createdAt"], voicemails: ["createdAt"],
  activities: ["createdAt"], orders: ["createdAt","timeLabel"], momentsFeed: ["createdAt","timeLabel"],
};
export function checkPhoneSectionEventDay(section: string, row: DatedRow & Record<string, unknown>): string | undefined {
  const fields = eventDateFields[section];
  if (!fields) return undefined;
  let hadRaw=false;
  for (const field of fields) {
    if (typeof row[field] === "string" && row[field]) {
      hadRaw=true;
      const day = checkPhoneEventDay(row,row[field]);
      if (day) return day;
    }
  }
  return hadRaw ? "" : checkPhoneHistoricalDisplayDay(row).slice(0,10);
}

export function sortCheckPhoneRecords<T>(rows: readonly T[], orderOf: (row:T)=>number|null, pinned?: (row:T)=>boolean): T[] {
  return rows.map(row => ({row, time:orderOf(row), pin:pinned?.(row) ?? false}))
    .sort((a,b) => Number(b.pin)-Number(a.pin) ||
      (a.time === null ? (b.time === null ? 0 : 1) : b.time === null ? -1 : b.time-a.time))
    .map(({row}) => row);
}
