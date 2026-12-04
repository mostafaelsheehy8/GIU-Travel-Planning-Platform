/** The platform time zone; hotel dates follow it (API-CONTRACTS.md section 6). */
export const PLATFORM_TIME_ZONE = "Africa/Cairo";

/** Today as "YYYY-MM-DD" in Africa/Cairo, the same "today" the API uses. */
export function todayInCairo(now: Date = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: PLATFORM_TIME_ZONE }).format(now);
}

/** Nights between two "YYYY-MM-DD" dates (check-out not included). */
export function nightsBetween(checkIn: string, checkOut: string): number {
  const ms = Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}
