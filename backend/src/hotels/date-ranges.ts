/**
 * Date-only ranges over nights, as agreed with Member 5 (HOTELS-DESIGN.md
 * section 3): [startDate, endDate), where endDate is the first night NOT
 * included, the same as a stay [checkIn, checkOut). Dates are "YYYY-MM-DD",
 * which compare correctly as plain strings.
 */
import { DateTime } from 'luxon';

export interface NightRange {
  startDate: string;
  endDate: string;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date in "YYYY-MM-DD" form (rejects 2026-02-30). */
export function isCalendarDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    DATE_ONLY.test(value) &&
    DateTime.fromISO(value, { zone: 'utc' }).isValid
  );
}

/** Every night in [from, to), as "YYYY-MM-DD". Empty if `to` is not after `from`. */
export function nightsIn(from: string, to: string): string[] {
  const nights: string[] = [];
  let night = DateTime.fromISO(from, { zone: 'utc' });
  const end = DateTime.fromISO(to, { zone: 'utc' });
  while (night < end) {
    nights.push(night.toISODate() as string);
    night = night.plus({ days: 1 });
  }
  return nights;
}

/** How many nights [from, to) covers. */
export function nightCount(from: string, to: string): number {
  return DateTime.fromISO(to, { zone: 'utc' })
    .diff(DateTime.fromISO(from, { zone: 'utc' }), 'days')
    .as('days');
}

/** Two ranges share at least one night. Adjacent ranges do not overlap. */
export function overlaps(a: NightRange, b: NightRange): boolean {
  return a.startDate < b.endDate && b.startDate < a.endDate;
}

/** The nights both ranges cover, or null. */
export function intersection(a: NightRange, b: NightRange): NightRange | null {
  if (!overlaps(a, b)) return null;
  return {
    startDate: a.startDate > b.startDate ? a.startDate : b.startDate,
    endDate: a.endDate < b.endDate ? a.endDate : b.endDate,
  };
}

/** The first existing range that shares a night with `range`, or undefined. */
export function findOverlap<T extends NightRange>(
  ranges: readonly T[],
  range: NightRange,
): T | undefined {
  return ranges.find((existing) => overlaps(existing, range));
}

export interface Subtraction<T extends NightRange> {
  /** Ranges not touched by the cut, unchanged (they keep their ids). */
  untouched: T[];
  /** What is left of the ranges the cut touched: 0, 1 or 2 pieces each. */
  remainders: NightRange[];
  /** The nights actually removed: one piece per touched range. */
  removed: NightRange[];
}

/**
 * HTL-05: removes the nights in `cut` from a list of non-overlapping ranges.
 * Cutting the middle of a range splits it in two.
 */
export function subtract<T extends NightRange>(
  ranges: readonly T[],
  cut: NightRange,
): Subtraction<T> {
  const result: Subtraction<T> = { untouched: [], remainders: [], removed: [] };
  for (const range of ranges) {
    const removed = intersection(range, cut);
    if (!removed) {
      result.untouched.push(range);
      continue;
    }
    result.removed.push(removed);
    if (range.startDate < removed.startDate) {
      result.remainders.push({
        startDate: range.startDate,
        endDate: removed.startDate,
      });
    }
    if (removed.endDate < range.endDate) {
      result.remainders.push({
        startDate: removed.endDate,
        endDate: range.endDate,
      });
    }
  }
  return result;
}

/** Sorted by first night, so stored lists read in date order. */
export function byStartDate(a: NightRange, b: NightRange): number {
  return a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0;
}
