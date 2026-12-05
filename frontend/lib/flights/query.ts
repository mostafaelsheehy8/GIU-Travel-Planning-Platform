import type { CabinClass } from "./types";

/**
 * The flight search as it appears in the page URL (`/flights?…`). The names
 * are the API's (`SearchFlightsDto`), so links and the API query line up,
 * except that prices are in dollars here and in cents for the API, and `out`
 * and `ret` hold the chosen round-trip legs as "flightId.cabinId".
 */
export interface FlightSearchParams {
  from?: string;
  to?: string;
  date?: string;
  returnDate?: string;
  adults?: string;
  children?: string;
  infants?: string;
  cabinClass?: string;
  minPrice?: string;
  maxPrice?: string;
  sortBy?: string;
  order?: string;
  page?: string;
  out?: string;
  ret?: string;
}

const KEYS: (keyof FlightSearchParams)[] = [
  "from",
  "to",
  "date",
  "returnDate",
  "adults",
  "children",
  "infants",
  "cabinClass",
  "minPrice",
  "maxPrice",
  "sortBy",
  "order",
  "page",
  "out",
  "ret",
];

/** Sent to the API as they are. */
const API_KEYS = [
  "from",
  "to",
  "date",
  "returnDate",
  "adults",
  "children",
  "infants",
  "cabinClass",
  "sortBy",
  "order",
  "page",
] as const;

/** One trimmed value per known key; anything else in the URL is ignored. */
export function readSearchParams(raw: Record<string, string | string[] | undefined>): FlightSearchParams {
  const out: FlightSearchParams = {};
  for (const key of KEYS) {
    const value = raw[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined && first.trim() !== "") out[key] = first.trim();
  }
  return out;
}

/** True once the user has asked for a search (FLT-11: from, to and a date). */
export function hasSearch(p: FlightSearchParams): boolean {
  return Boolean(p.from && p.to && p.date);
}

/** The query for `GET /api/flights/search`. Adults default to 1, as in the DTO. */
export function toApiQuery(p: FlightSearchParams): URLSearchParams {
  const q = new URLSearchParams();
  for (const key of API_KEYS) {
    const value = p[key];
    if (value) q.set(key, value);
  }
  if (!q.has("adults")) q.set("adults", "1");
  for (const key of ["minPrice", "maxPrice"] as const) {
    const value = p[key];
    if (value) {
      const cents = dollarsToCents(value);
      // A value that is not a number goes as it is, so the API's message shows.
      q.set(key, cents === null ? value : String(cents));
    }
  }
  return q;
}

/** Whole or decimal dollars from an input to integer cents; null if not a number. */
export function dollarsToCents(dollars: string): number | null {
  if (dollars.trim() === "") return null;
  const n = Number(dollars);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Cents to a plain dollar string for an input ("1250" -> "12.5"). */
export function centsToDollars(cents: number): string {
  return String(cents / 100);
}

/** The passengers, with the DTO's defaults (1 adult, 0 children, 0 infants). */
export interface Passengers {
  adults: number;
  children: number;
  infants: number;
}

function count(value: string | undefined, fallback: number, min: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= min ? n : fallback;
}

export function readPassengers(p: Pick<FlightSearchParams, "adults" | "children" | "infants">): Passengers {
  return {
    adults: count(p.adults, 1, 1),
    children: count(p.children, 0, 0),
    infants: count(p.infants, 0, 0),
  };
}

/** Seats a booking needs: infants sit on a lap (FLT-12b). */
export function seatsNeeded(p: Passengers): number {
  return p.adults + p.children;
}

function passengerQuery(p: Passengers): URLSearchParams {
  return new URLSearchParams({
    adults: String(p.adults),
    children: String(p.children),
    infants: String(p.infants),
  });
}

/** `/flights/[id]` with the passengers and cabin class (team agreement). */
export function detailsHref(flightId: string, passengers: Passengers, cabinClass?: CabinClass | string): string {
  const q = passengerQuery(passengers);
  if (cabinClass) q.set("cabinClass", cabinClass);
  return `/flights/${flightId}?${q}`;
}

/**
 * Member 3's booking page (team agreement):
 * `/flights/${flightId}/book?cabinId=&adults=&children=&infants=`.
 * `returnFlightId`/`returnCabinId` for a round trip are only a proposal.
 * Ali has not agreed to them yet; see ROUND_TRIP_BOOKING_AGREED.
 */
export function bookHref({
  flightId,
  cabinId,
  passengers,
  returnFlightId,
  returnCabinId,
}: {
  flightId: string;
  cabinId: string;
  passengers: Passengers;
  returnFlightId?: string;
  returnCabinId?: string;
}): string {
  const q = new URLSearchParams({ cabinId });
  for (const [key, value] of passengerQuery(passengers)) q.set(key, value);
  if (returnFlightId && returnCabinId) {
    q.set("returnFlightId", returnFlightId);
    q.set("returnCabinId", returnCabinId);
  }
  return `/flights/${flightId}/book?${q}`;
}

/**
 * TODO(FLT-12, Ali/Member 3): set to true once Ali's /flights/[id]/book reads
 * returnFlightId and returnCabinId. Until then "Book both" stays disabled,
 * because his page would book only the outbound leg.
 */
export const ROUND_TRIP_BOOKING_AGREED = false;

/** A chosen round-trip leg in the URL: "flightId.cabinId". */
export interface LegChoice {
  flightId: string;
  cabinId: string;
}

export function readLegChoice(value: string | undefined): LegChoice | null {
  const [flightId, cabinId, extra] = (value ?? "").split(".");
  if (!flightId || !cabinId || extra !== undefined) return null;
  // Both are Mongo ObjectIds; anything else is ignored.
  const id = /^[a-f0-9]{24}$/i;
  return id.test(flightId) && id.test(cabinId) ? { flightId, cabinId } : null;
}

export function legChoiceValue(choice: LegChoice): string {
  return `${choice.flightId}.${choice.cabinId}`;
}

export const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "departure-asc", label: "Departure: earliest first" },
  { value: "departure-desc", label: "Departure: latest first" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "duration-asc", label: "Duration: shortest first" },
  { value: "duration-desc", label: "Duration: longest first" },
];

/** "2h 35m" */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}
