import type { Page } from "@/lib/api/types";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";

export type FlightBookingStatus =
  | "Pending Payment"
  | "Confirmed"
  | "Completed"
  | "Expired"
  | "Cancelled";

export type BookingGroup = "Upcoming" | "Past" | "Cancelled";

export interface BookingPassenger {
  _id: string;
  fullName: string;
  type: "adult" | "child" | "infant";
  dateOfBirth: string;
  baggageBags: number;
  baggageWeightKg: number;
  baggageFee: number;
}

export interface BookingFlight {
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departure: { utc: string; local: string; timeZone: string };
  arrival: { utc: string; local: string; timeZone: string };
  cabinClass: string | null;
  status: string;
}

export interface BookingSegment {
  _id: string;
  flightId: string;
  cabinId: string;
  seatsHeld: number;
  seatsBooked: number;
  cabinFare: number;
  flight: BookingFlight | null;
  seatAssignments?: { passengerId: string; seat: string }[];
}

/** FLT-27: one change of a leg to another flight. */
export interface BookingChange {
  _id: string;
  status: "Pending Payment" | "Confirmed" | "Expired";
  fromFlightId: string;
  toFlightId: string;
  seats: number;
  oldFare: number;
  newFare: number;
  difference: number;
  holdExpiresAt: string | null;
  refundAmount: number;
  createdAt: string;
  confirmedAt: string | null;
}

/** `GET /api/flight-bookings/:id/change-quote?flightId=` (FLT-27). */
export interface FlightChangeQuote {
  bookingId: string;
  from: BookingFlight | null;
  to: BookingFlight | null;
  cabinClass: string;
  seats: number;
  seatsAvailable: number;
  oldFare: number;
  newFare: number;
  difference: number;
  amountDue: number;
  refundAmount: number;
  currency: string;
}

/** `PATCH /api/flight-bookings/:id/change-flight` (FLT-27). */
export interface FlightChangeResult {
  changeId: string;
  bookingId: string;
  status: "Pending Payment" | "Confirmed" | "Expired";
  difference: number;
  amountDue: number;
  refundAmount: number;
  currency: string;
  holdExpiresAt: string | null;
}

/**
 * FLT-27: Member 6's payment page for a fare difference. The payments API
 * takes `{ bookingType, bookingId, changeId }`; the page reads `changeId`.
 */
export function changePayHref(legId: string, changeId: string, tripId: string): string {
  const returnTo = `/account/bookings/${tripId}?changed=1`;
  return `/pay/flight/${legId}?changeId=${changeId}&returnTo=${encodeURIComponent(returnTo)}`;
}

export interface BookingLeg {
  _id: string;
  /** FLT-27: changes of this leg to another flight, newest last. */
  changes?: BookingChange[];
  status: FlightBookingStatus;
  reference: string | null;
  totalAmount: number;
  currency: string;
  holdExpiresAt: string;
  passengers: BookingPassenger[];
  segments: BookingSegment[];
  datesStart: string;
  datesEnd: string;
  paidBookingId: string | null;
}

export interface FlightBookingTrip extends BookingLeg {
  tripTotalAmount: number;
  bookingIds: string[];
  legs: BookingLeg[];
  refund?: {
    id: string;
    status: "Pending" | "Refunded" | "Failed";
    amount: number;
    currency: string;
    reason: string;
    createdAt: string;
  } | null;
}

export type FlightBookingsPage = Page<FlightBookingTrip>;

export interface CancellationQuote {
  bookingId: string;
  bookingIds: string[];
  departureTimeUtc: string;
  daysRemaining: number;
  refundPercent: number;
  refundAmount: number;
  totalPaid: number;
  currency: string;
}

/** Money from the API in the currency's smallest unit (PAY-04). */
export function formatFlightMoney(amountInCents: number, currency: string): string {
  return formatMoney(amountInCents, currency);
}

/** GEN-06: a flight time in its airport's own time zone, e.g. "10 Jan 2027, 08:00". */
export function formatFlightTime(time: { utc: string; timeZone: string }): string {
  return formatDateTime(time.utc, { timeZone: time.timeZone });
}

/** A date of birth is a calendar day, so it is shown in UTC, not the server's zone. */
export function formatBirthDate(value: string): string {
  return formatDate(value, { timeZone: "UTC" });
}

/**
 * Member 6's payment page for a flight trip (a round trip is paid by its
 * outbound id). Afterwards it returns to the trip with the FLT-23
 * confirmation banner.
 */
export function payHref(bookingId: string): string {
  const returnTo = `/account/bookings/${bookingId}?confirmed=1`;
  return `/pay/flight/${bookingId}?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Seats on a segment: held while payment is pending, booked after it. */
export function segmentSeats(
  segment: Pick<BookingSegment, "seatsBooked" | "seatsHeld">,
): number {
  return segment.seatsBooked > 0 ? segment.seatsBooked : segment.seatsHeld;
}

export function bookingRoute(booking: Pick<FlightBookingTrip, "legs">): string {
  const outbound = booking.legs[0]?.segments[0]?.flight;
  if (!outbound) return "Flight booking";
  const returning = booking.legs[1]?.segments[0]?.flight;
  return returning
    ? `${outbound.departureAirport} → ${outbound.arrivalAirport} → ${returning.arrivalAirport}`
    : `${outbound.departureAirport} → ${outbound.arrivalAirport}`;
}

/** FLT-25: the trip's flight numbers and cabin, e.g. "TA100 + TA101 · Economy". */
export function bookingFlights(booking: Pick<FlightBookingTrip, "legs">): string | null {
  const flights = booking.legs.map((leg) => leg.segments[0]?.flight).filter((f) => f != null);
  if (flights.length === 0) return null;
  const numbers = flights.map((f) => f.flightNumber).join(" + ");
  const cabin = flights[0].cabinClass;
  return cabin ? `${numbers} · ${cabin}` : numbers;
}
