import type { Flight, FlightStatus, ZonedTime } from "./types";

/**
 * Helpers for the airline moderator's flight pages (FLT-03 to FLT-06,
 * FLT-30). No business rule lives here: the API checks every one; these only
 * shape what the page shows and sends.
 */

export const FLIGHT_STATUSES: FlightStatus[] = ["Scheduled", "Departed", "Cancelled"];

/** A `status` from the URL, or undefined for "all" or an unknown value. */
export function readStatus(value: string | string[] | undefined): FlightStatus | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return FLIGHT_STATUSES.find((s) => s === first);
}

/** A page number from the URL; anything that is not a whole number from 1 is page 1. */
export function readPage(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * The value for `<input type="datetime-local">`: the airport's wall-clock
 * time to the minute ("2026-12-01T08:30"), which is also what the API takes
 * as `departureLocal` / `arrivalLocal`.
 */
export function toLocalInput(time: ZonedTime): string {
  return time.local.slice(0, 16);
}

/**
 * FLT-30: only a Scheduled flight that has not departed can be edited,
 * get cabins or be cancelled (the API refuses the rest with 400). The
 * stored status stays Scheduled for up to a minute after departure, until
 * the status job runs, so the departure time is checked as well.
 */
export function isEditable(flight: Pick<Flight, "status" | "departure">, now: number): boolean {
  return flight.status === "Scheduled" && Date.parse(flight.departure.utc) > now;
}

/** Why the flight is read-only, or null when it can be edited. */
export function readOnlyReason(flight: Pick<Flight, "status" | "departure">, now: number): string | null {
  if (flight.status === "Cancelled") return "This flight is cancelled, so it can no longer be changed.";
  if (flight.status === "Departed" || Date.parse(flight.departure.utc) <= now) {
    return "This flight has departed, so it can no longer be changed.";
  }
  return null;
}

/** "" is sent as null so the API names the field, instead of 0 being saved. */
export function toNumber(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}
