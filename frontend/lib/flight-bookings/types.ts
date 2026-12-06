import type { Page } from "@/lib/api/types";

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

export interface BookingLeg {
  _id: string;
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

export function formatFlightMoney(amountInCents: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  }).format(amountInCents / 100);
}

export function bookingRoute(booking: Pick<FlightBookingTrip, "legs">): string {
  const outbound = booking.legs[0]?.segments[0]?.flight;
  if (!outbound) return "Flight booking";
  const returning = booking.legs[1]?.segments[0]?.flight;
  return returning
    ? `${outbound.departureAirport} → ${outbound.arrivalAirport} → ${returning.arrivalAirport}`
    : `${outbound.departureAirport} → ${outbound.arrivalAirport}`;
}
