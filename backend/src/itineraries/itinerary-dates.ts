/**
 * Date-only helpers for itineraries. Dates are "YYYY-MM-DD" with no time zone
 * (team decision, see common/time.ts), so the arithmetic is done in UTC, where
 * every day is exactly 24 hours and daylight-saving changes cannot shift a date.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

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
