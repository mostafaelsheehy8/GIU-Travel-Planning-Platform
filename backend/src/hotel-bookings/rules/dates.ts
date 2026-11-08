import { ValidationErrorDetail } from '../../common/error-response.dto';

/**
 * Hotel dates are date-only strings (YYYY-MM-DD), compared with today's date in
 * the platform time zone (team decision; see todayInPlatformZone in
 * common/time.ts). Strings in this format sort in date order.
 */
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function toUtcMs(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** True for a real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  return fromUtcMs(toUtcMs(value)) === value;
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

/** Number of nights in a stay (HTL-15, HTL-16). */
export function nightsBetween(checkIn: string, checkOut: string): number {
  return daysBetween(checkIn, checkOut);
}

/**
 * Each night of the stay, by the date it starts. The check-out day is not a
 * night, so another guest can check in on it (HTL-18 holds these nights).
 */
export function listNights(checkIn: string, checkOut: string): string[] {
  const nights: string[] = [];
  for (let ms = toUtcMs(checkIn); ms < toUtcMs(checkOut); ms += DAY_MS) {
    nights.push(fromUtcMs(ms));
  }
  return nights;
}

/**
 * HTL-11, HTL-18: check-out must be after check-in, and check-in cannot be in
 * the past. Returns one entry per failing field; empty means valid.
 */
export function stayDateErrors(
  checkIn: string,
  checkOut: string,
  today: string,
): ValidationErrorDetail[] {
  const errors: ValidationErrorDetail[] = [];
  const checkInValid = isValidDate(checkIn);
  const checkOutValid = isValidDate(checkOut);

  if (!checkInValid) {
    errors.push({
      field: 'checkIn',
      messages: ['checkIn must be a valid date (YYYY-MM-DD)'],
    });
  } else if (checkIn < today) {
    errors.push({
      field: 'checkIn',
      messages: ['checkIn cannot be in the past'],
    });
  }

  if (!checkOutValid) {
    errors.push({
      field: 'checkOut',
      messages: ['checkOut must be a valid date (YYYY-MM-DD)'],
    });
  } else if (checkInValid && checkOut <= checkIn) {
    errors.push({
      field: 'checkOut',
      messages: ['checkOut must be after checkIn'],
    });
  }
  return errors;
}

/**
 * HTL-23 "once its check-out date has passed" (Member 5's approved reading): a
 * stay has ended from the day after its check-out date, so on the check-out
 * day itself it is still in progress.
 */
export function stayHasEnded(checkOut: string, today: string): boolean {
  return today > checkOut;
}
