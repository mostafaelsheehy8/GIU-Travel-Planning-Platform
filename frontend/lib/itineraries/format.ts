/**
 * Itinerary formatting. Dates from the API are calendar dates (YYYY-MM-DD)
 * with no time zone, so they are read as UTC and shown as UTC: the same day
 * for every visitor, wherever they are.
 */
export function formatDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** "20 Dec 2026" */
export function formatCalendarDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "Days 1–3", or "Day 2" for one day. */
export function dayRange(first: number, last: number): string {
  return first === last ? `Day ${first}` : `Days ${first}–${last}`;
}

export function dayCountLabel(count: number): string {
  return count === 1 ? "1 day" : `${count} days`;
}
