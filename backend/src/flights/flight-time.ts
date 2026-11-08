import { DateTime } from 'luxon';

/**
 * FLT-03, GEN-06: converting between an airport's local wall-clock time and
 * UTC, using the airport's IANA time zone from the reference data.
 */

/**
 * A local date-time with no Z or offset, to the minute: "2026-12-01T08:30".
 * ":00" seconds are accepted too. Minute precision keeps durationMinutes a
 * whole number.
 */
export const LOCAL_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:00)?$/;

const LOCAL_FORMAT = "yyyy-MM-dd'T'HH:mm";

export type LocalToUtcResult =
  | { ok: true; utc: Date }
  /** Not a real calendar date or time, e.g. 2026-02-30 or 25:00. */
  | { ok: false; reason: 'invalid' }
  /** The clocks skip this time when daylight saving starts. */
  | { ok: false; reason: 'gap' };

/**
 * The UTC instant of a local wall-clock time in a time zone.
 *
 * - A time in a daylight-saving gap does not exist. Luxon would silently move
 *   it forward, so it is detected by checking the local time survives the trip.
 * - A time in an overlap (clocks go back) happens twice; the earlier instant
 *   is used (approved design, FLIGHTS-DESIGN.md section 3). Luxon picks the
 *   later one by default, so the candidates are compared explicitly.
 */
export function localToUtc(local: string, timeZone: string): LocalToUtcResult {
  const wanted = local.slice(0, 16); // drop optional ":00" seconds
  const parsed = DateTime.fromISO(wanted, { zone: timeZone });
  if (!parsed.isValid) return { ok: false, reason: 'invalid' };

  const matches = parsed
    .getPossibleOffsets()
    .filter((candidate) => candidate.toFormat(LOCAL_FORMAT) === wanted);
  if (matches.length === 0) return { ok: false, reason: 'gap' };

  const earliest = Math.min(...matches.map((m) => m.toMillis()));
  return { ok: true, utc: new Date(earliest) };
}

/** GEN-06: how every flight time appears in a response. */
export interface ZonedTime {
  /** ISO 8601 in UTC, e.g. "2026-12-01T06:30:00.000Z". */
  utc: string;
  /** Wall-clock time at the airport, no offset, e.g. "2026-12-01T08:30:00". */
  local: string;
  /** The airport's IANA time zone, e.g. "Africa/Cairo". */
  timeZone: string;
}

export function toZonedTime(utc: Date, timeZone: string): ZonedTime {
  return {
    utc: utc.toISOString(),
    local: DateTime.fromJSDate(utc, { zone: timeZone }).toFormat(
      "yyyy-MM-dd'T'HH:mm:ss",
    ),
    timeZone,
  };
}

/** The "YYYY-MM-DD" part of a local date-time, used for search and FLT-03. */
export function localDateOf(local: string): string {
  return local.slice(0, 10);
}
