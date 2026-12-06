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
 * 125000 -> "$1,250.00"; -2500 -> "-$25.00" (a refund); 0 -> "$0.00";
 * formatMoney(1500, "JPY") -> "¥1,500". USD, the platform currency, is the
 * default; pass the display currency for itinerary totals (ITN-18).
 */
export function formatMoney(cents: number, currency = "USD"): string {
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
 */
export function formatDateTime(value: string | Date | null | undefined, options: DateFormatOptions = {}): string {
  const date = toDate(value);
  if (!date) return "";
  const { timeZone, withTime = true } = options;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
      timeZone,
    }).format(date);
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
