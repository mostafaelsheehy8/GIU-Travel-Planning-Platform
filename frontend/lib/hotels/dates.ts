/**
 * Date-only helpers for room inventory. Dates are "YYYY-MM-DD" strings and
 * ranges are nights [start, end): end is the first night NOT included, like
 * a check-out date. "Today" is in Africa/Cairo, the same as the backend's
 * todayInPlatformZone(), so a range starting "today" is not refused.
 */

export const PLATFORM_TIME_ZONE = "Africa/Cairo";

/** Today in Africa/Cairo, "YYYY-MM-DD". */
export function todayInCairo(now: Date = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PLATFORM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const toUtc = (day: string) => new Date(`${day}T00:00:00Z`);

/** The day `count` days after `day` (negative goes back). */
export function addDays(day: string, count: number): string {
  const date = toUtc(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** Nights in [start, end). */
export function nightCount(start: string, end: string): number {
  return Math.round((toUtc(end).getTime() - toUtc(start).getTime()) / 86_400_000);
}

/** "1 Dec 2026". Read as a calendar day, so no time zone can shift it. */
export function formatDay(day: string): string {
  return toUtc(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Mon 7", for grid column headers. */
export function formatNightShort(day: string): { weekday: string; day: string; month: string } {
  const date = toUtc(day);
  return {
    weekday: date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
    day: String(date.getUTCDate()),
    month: date.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }),
  };
}

/** True for a real "YYYY-MM-DD" date. */
export function isDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = toUtc(value);
  // "2026-02-30" parses as 2 March, so the round trip must give the same day.
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
