/**
 * Flights shapes, mirroring Member 2's backend DTOs in
 * `backend/src/flights/dto` (FLT-11, FLT-15, FLT-17, GEN-06). Money is
 * integer platform-currency (EGP) cents; every flight time is a ZonedTime.
 */

/** FLT-04: the fixed cabin categories (backend enum values). */
export type CabinClass = "Economy" | "PremiumEconomy" | "Business" | "First";

export const CABIN_CLASSES: { value: CabinClass; label: string }[] = [
  { value: "Economy", label: "Economy" },
  { value: "PremiumEconomy", label: "Premium Economy" },
  { value: "Business", label: "Business" },
  { value: "First", label: "First" },
];

export function cabinLabel(value: CabinClass): string {
  return CABIN_CLASSES.find((c) => c.value === value)?.label ?? value;
}

/** FLT-30. */
export type FlightStatus = "Scheduled" | "Cancelled" | "Departed";

/** FLT-15 sort keys. */
export type FlightSortBy = "price" | "duration" | "departure";
export type SortOrder = "asc" | "desc";

/**
 * GEN-06: how the API sends every flight time. `local` is the wall-clock time
 * at the airport with no offset ("2026-12-01T08:30:00"), `timeZone` its IANA
 * zone ("Africa/Cairo"), `utc` the instant.
 */
export interface ZonedTime {
  utc: string;
  local: string;
  timeZone: string;
}

export interface Cabin {
  id: string;
  class: CabinClass;
  totalSeats: number;
  /** totalSeats minus the seats booked or held. */
  seatsAvailable: number;
  /** Per seat, platform-currency (EGP) cents. */
  price: number;
  currency: string;
  freeBagsPerPassenger: number;
  maxBagWeightKg: number;
}

/** FLT-11: one flight in a search result, with only its matching cabins. */
export interface FlightSearchItem {
  id: string;
  airline: { id: string; name: string; code: string; logoUrl: string | null };
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departure: ZonedTime;
  arrival: ZonedTime;
  durationMinutes: number;
  /** The cheapest matching cabin, platform-currency (EGP) cents. */
  lowestPrice: number;
  currency: string;
  cabins: Cabin[];
}

export interface FlightSearchPage {
  data: FlightSearchItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** `GET /api/flights/search`: `return` only when returnDate was sent. */
export interface FlightSearchResponse {
  outbound: FlightSearchPage;
  return?: FlightSearchPage;
}

/** `FlightResponseDto`: a flight as management and details routes return it. */
export interface Flight {
  id: string;
  airlineId: string;
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departure: ZonedTime;
  arrival: ZonedTime;
  departureLocalDate: string;
  durationMinutes: number;
  status: FlightStatus;
  cabins: Cabin[];
}

/** FLT-08: the airline's extra-bag policy; null when it sells none. */
export interface BaggagePolicy {
  /** Per extra bag, platform-currency (EGP) cents. */
  extraBagPrice: number;
  /** 0 means no extra bags. */
  maxExtraBagsPerPassenger: number;
  currency: string;
}

/** FLT-09: one cancellation tier. */
export interface CancellationTier {
  daysBeforeDeparture: number;
  refundPercent: number;
}

/** `AirlineResponseDto` (FLT-01, FLT-08, FLT-09). */
export interface Airline {
  id: string;
  name: string;
  code: string;
  logoUrl: string | null;
  /** False when an admin has deactivated the airline: its flights cannot be booked. */
  isActive: boolean;
  baggagePolicy: BaggagePolicy | null;
  /** Sorted by daysBeforeDeparture, lowest first. */
  cancellationTiers: CancellationTier[];
}

/** `GET /api/flights/:id` (FLT-17): the flight with its airline and policies. */
export interface FlightDetails extends Flight {
  airline: Airline;
}

/** FLT-28: a seat's state. Who holds a seat is never shown. */
export type SeatStatus = "free" | "held" | "booked";

/** `GET /api/flights/:id/seats?cabinId=` (FLT-28). Rows start at 1 in each cabin. */
export interface SeatMapData {
  flightId: string;
  flightStatus: FlightStatus;
  cabinId: string;
  cabinClass: CabinClass;
  totalSeats: number;
  /** A-F for Economy and Premium Economy, A-D for Business and First. */
  letters: string[];
  /** The last row can have fewer seats. */
  rows: { row: number; seats: { seat: string; status: SeatStatus }[] }[];
}
