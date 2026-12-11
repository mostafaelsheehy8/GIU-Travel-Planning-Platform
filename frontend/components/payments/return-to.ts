import type { BookingType } from "./types";

/** Where each booking type's owner sees the booking after paying. */
export function defaultReturnTo(type: BookingType, id: string): string {
  return type === "hotel" ? `/account/reservations/${id}` : `/account/bookings/${id}`;
}

/**
 * Open-redirect guard for `?returnTo=`: only a path on this site is used.
 * It must start with a single "/" (so no scheme like "https:" or
 * "javascript:", and not "//evil.com"), with no backslash (browsers read
 * "/\evil.com" as "//evil.com") and no control characters. Anything else
 * falls back to the booking's own page.
 */
export function safeReturnTo(raw: unknown, type: BookingType, id: string): string {
  const fallback = defaultReturnTo(type, id);
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2000) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (raw.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  return raw;
}
