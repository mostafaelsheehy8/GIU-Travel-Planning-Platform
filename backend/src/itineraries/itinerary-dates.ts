/**
 * Date-only helpers for itineraries. Dates are "YYYY-MM-DD" with no time zone
 * (team decision, see common/time.ts), so the arithmetic is done in UTC, where
 * every day is exactly 24 hours and daylight-saving changes cannot shift a date.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The last date a day can fall on. Dates are written with a 4-digit year, so
 * a later one cannot be shown as YYYY-MM-DD (team decision, audit 2026-11-20).
 */
export const LAST_SUPPORTED_DATE = '9999-12-31';

/**
 * True for a date after LAST_SUPPORTED_DATE. Such a date no longer has a
 * 4-digit year ("+010000-01-01"), and "+" sorts before digits, so comparing
 * the text alone would call it earlier.
 */
export function isAfterLastSupportedDate(date: string): boolean {
  return !DATE_ONLY.test(date) || date > LAST_SUPPORTED_DATE;
}

/** True for a real calendar date in "YYYY-MM-DD" form (not 2026-02-30). */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_ONLY.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** The date `days` days after `date`, both "YYYY-MM-DD". */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const result = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
  return result.toISOString().slice(0, 10);
}

/** ITN-05: day n (1-based) falls on startDate + (n - 1) days. */
export function dateOfDay(startDate: string, dayNumber: number): string {
  return addDays(startDate, dayNumber - 1);
}
