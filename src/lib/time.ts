// Small time-zone helpers, built on the browser/Node Intl API (no library).
//
// Why this matters: "9:00 on Monday" at the clinic is a different moment in
// UTC in winter and summer (daylight saving). We store exact moments
// (timestamptz) and work out clinic-local wall times with these helpers.
// Dates are passed around as "YYYY-MM-DD" strings in the clinic's time zone.

const partsCache = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = partsCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsCache.set(timeZone, f);
  }
  return f;
}

/** The wall-clock parts of an instant in a time zone. */
function wallClock(instant: number, timeZone: string) {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** How far the time zone is ahead of UTC at that instant, in ms (negative in the Americas). */
function offsetAt(instant: number, timeZone: string) {
  const w = wallClock(instant, timeZone);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(instant / 1000) * 1000;
}

/** "2026-12-14" + "09:00" in America/New_York -> the exact UTC moment. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const asIfUtc = Date.UTC(y, m - 1, d, h, min);
  // First guess with the offset at that moment, then correct once in case the
  // guess landed on the other side of a daylight-saving change.
  let utc = asIfUtc - offsetAt(asIfUtc, timeZone);
  const corrected = offsetAt(utc, timeZone);
  if (corrected !== offsetAt(asIfUtc, timeZone)) utc = asIfUtc - corrected;
  return new Date(utc);
}

/** The clinic-local calendar date of an instant, as "YYYY-MM-DD". */
export function localDate(instant: Date, timeZone: string) {
  const w = wallClock(instant.getTime(), timeZone);
  return `${w.year}-${String(w.month).padStart(2, "0")}-${String(w.day).padStart(2, "0")}`;
}

/** 0 = Sunday ... 6 = Saturday, for a "YYYY-MM-DD" date. */
export function weekday(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** "09:30" + 45 -> "10:15" (same day; clinic hours never cross midnight). */
export function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export const isIsoDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** "Mon 14 Dec" */
export function dayLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** "Tue 15 Dec, 9:00 am" in the given time zone. */
export function dateTimeLabel(instant: Date | string, timeZone: string) {
  const moment = new Date(instant);
  return `${dayLabel(localDate(moment, timeZone))}, ${timeLabel(moment, timeZone)}`;
}

/** "9:00 am" in the clinic's time zone. */
export function timeLabel(instant: Date, timeZone: string) {
  return instant
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone })
    .replace("AM", "am")
    .replace("PM", "pm");
}
