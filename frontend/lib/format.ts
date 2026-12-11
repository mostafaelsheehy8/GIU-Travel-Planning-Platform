/**
 * Shared formatting (GEN-12, PAY-04, ITN-18, GEN-06). Money from the API is an
 * integer in the currency's smallest unit (PAY-04), shown in its currency.
 * Dates are shown in English, day first. None of these throw: a missing or
 * invalid value gives "".
 */

/**
 * Decimals of a currency's smallest unit, the same rule as the backend
 * (API-CONTRACTS: JPY has 0 decimals, the other supported currencies 2).
 */
export function minorUnitDigits(currency: string): number {
  return currency.toUpperCase() === "JPY" ? 0 : 2;
}

/**
 * formatMoney(125000, "USD") -> "$1,250.00"; -2500 -> "-$25.00" (a refund);
 * formatMoney(1500, "JPY") -> "¥1,500". EGP, the platform currency (PAY-04), is
 * the default; pass the display currency for itinerary totals (ITN-18).
 */
export function formatMoney(cents: number, currency = "EGP"): string {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return "";
  const digits = minorUnitDigits(currency);
  // `|| 0` turns -0 into 0, so a zero amount never shows as "-$0.00".
  const major = cents / 10 ** digits || 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(major);
  } catch {
    // Not an ISO 4217 code: still show the amount.
    return `${currency} ${major.toFixed(digits)}`;
  }
}

export interface DateFormatOptions {
  /**
   * IANA zone to show the time in, e.g. an airport's "Africa/Cairo" (GEN-06).
   * Omit it for the browser's own zone. Never pass a fixed offset instead.
   */
  timeZone?: string;
  /** Include the time ("4 Dec 2026, 14:30"). Default true. */
  withTime?: boolean;
  /**
   * The value is already a local wall-clock time with no Z or offset, such
   * as the API's `local` "2026-12-01T08:30:00": show it as written, with no
   * time zone conversion. `timeZone` is then only the label for `showZone`.
   * A Date, or a string with Z or an offset, gives "".
   */
  asLocal?: boolean;
  /** Append the time zone, e.g. "1 Dec 2026, 08:30 (Africa/Cairo)". Needs `timeZone`. Default false. */
  showZone?: boolean;
}

/** "2026-12-01", "2026-12-01T08:30", "2026-12-01T08:30:00" or with fractions; no Z or offset. */
const LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;

/**
 * A wall-clock string as a Date whose UTC fields are that wall clock, so it
 * can be formatted in "UTC" without moving. Rejects impossible dates such as
 * 2026-02-30 or 25:00.
 */
function localWallClock(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const m = LOCAL_PATTERN.exec(value.trim());
  if (!m) return null;
  // Groups that did not match (no time, no seconds) are undefined: default them.
  const [, y, mo, d, h = "0", mi = "0", sec = "0"] = m;
  const date = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec));
  const fits =
    date.getUTCFullYear() === +y &&
    date.getUTCMonth() === +mo - 1 &&
    date.getUTCDate() === +d &&
    date.getUTCHours() === +h &&
    date.getUTCMinutes() === +mi;
  return fits ? date : null;
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * "4 Dec 2026, 14:30", or "4 Dec 2026" with `withTime: false`. With
 * `timeZone`, the date and time are those in that zone, including its
 * daylight-saving rules, so a flight shows its airport's local time:
 *
 *   formatDateTime(flight.departureAt, { timeZone: flight.from.timeZone })
 *
 * An unknown time zone gives "" rather than a time in the wrong zone.
 *
 * A value that is already the local time (the API's `local` field) is shown
 * as written with `asLocal`; `showZone` adds the zone name:
 *
 *   formatDateTime(dep.local, { asLocal: true })                                   // "1 Dec 2026, 08:30"
 *   formatDateTime(dep.local, { asLocal: true, timeZone: dep.timeZone, showZone: true }) // "1 Dec 2026, 08:30 (Africa/Cairo)"
 */
export function formatDateTime(value: string | Date | null | undefined, options: DateFormatOptions = {}): string {
  const { timeZone, withTime = true, asLocal = false, showZone = false } = options;
  const date = asLocal ? localWallClock(value) : toDate(value);
  if (!date) return "";
  try {
    const text = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
      // The wall clock is stored in the UTC fields: read them unchanged.
      timeZone: asLocal ? "UTC" : timeZone,
    }).format(date);
    if (!showZone || !timeZone) return text;
    // Checks the label is a real IANA zone, as the converting mode does.
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return `${text} (${timeZone})`;
  } catch {
    return "";
  }
}

/** "4 Dec 2026": formatDateTime without the time. */
export function formatDate(value: string | Date | null | undefined, options: Omit<DateFormatOptions, "withTime"> = {}): string {
  return formatDateTime(value, { ...options, withTime: false });
}

/** "2026-12-02" for <input type="date"> and API date filters. */
export function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}
