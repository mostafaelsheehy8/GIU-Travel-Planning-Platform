/**
 * Team decision for date-only rules, such as hotel check-in. Flight times use
 * each airport's own IANA time zone instead.
 */
export const PLATFORM_TIME_ZONE = 'Africa/Cairo';

/** Today's date in the platform time zone, as YYYY-MM-DD. */
export function todayInPlatformZone(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PLATFORM_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
