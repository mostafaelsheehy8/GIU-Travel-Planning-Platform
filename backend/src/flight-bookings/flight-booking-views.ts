import { Types } from 'mongoose';
import { toZonedTime, ZonedTime } from '../flights/flight-time';
import { RefundView } from '../integration/payment.ports';
import {
  FlightBooking,
  FlightBookingDocument,
  FlightBookingSegment,
} from './flight-booking.schema';

/** The flight fields a booking view needs, read live from the Flight model. */
export interface FlightLike {
  _id: Types.ObjectId;
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departureTimeUtc: Date;
  arrivalTimeUtc: Date;
  departureTimeZone: string;
  arrivalTimeZone: string;
  status: string;
  cabins: { _id: Types.ObjectId; class: string }[];
}

export type FlightsById = Map<string, FlightLike>;

/**
 * FLT-21, FLT-25, GEN-06: what a segment shows besides ids. Times come from
 * the flight itself, so a schedule change (FLT-05) is shown at once, with the
 * airport's local time and time zone.
 */
export interface SegmentFlightView {
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departure: ZonedTime;
  arrival: ZonedTime;
  cabinClass: string | null;
  status: string;
}

export type FlightBookingLegView = Omit<FlightBooking, 'segments'> & {
  _id: Types.ObjectId;
  segments: (FlightBookingSegment & { flight: SegmentFlightView | null })[];
};

/**
 * One booking as the user sees it (API-CONTRACTS section 7): a round trip is
 * one entry. The top-level fields are the outbound leg's; `legs` has every
 * leg and `tripTotalAmount` is what was paid for all of them.
 */
export type FlightBookingTripView = FlightBookingLegView & {
  tripTotalAmount: number;
  bookingIds: string[];
  legs: FlightBookingLegView[];
  refund?: RefundView | null;
};

export type HistoryGroup = 'Upcoming' | 'Past' | 'Cancelled';

function toPlain(booking: FlightBookingDocument): FlightBookingLegView {
  const plain =
    typeof booking.toObject === 'function'
      ? booking.toObject()
      : { ...(booking as unknown as FlightBookingLegView) };
  return plain as unknown as FlightBookingLegView;
}

export function segmentFlight(
  segment: Pick<FlightBookingSegment, 'flightId' | 'cabinId'>,
  flights: FlightsById,
): SegmentFlightView | null {
  const flight = flights.get(segment.flightId.toString());
  if (!flight) return null;
  const cabin = flight.cabins?.find(
    (candidate) => candidate._id.toString() === segment.cabinId.toString(),
  );
  return {
    flightNumber: flight.flightNumber,
    departureAirport: flight.departureAirport,
    arrivalAirport: flight.arrivalAirport,
    departure: toZonedTime(flight.departureTimeUtc, flight.departureTimeZone),
    arrival: toZonedTime(flight.arrivalTimeUtc, flight.arrivalTimeZone),
    cabinClass: cabin?.class ?? null,
    status: flight.status,
  };
}

/** The live departure of a leg, or its stored copy if the flight is gone. */
export function liveDeparture(
  booking: Pick<FlightBooking, 'segments' | 'datesStart'>,
  flights: FlightsById,
): Date {
  const times = booking.segments
    .map((segment) => flights.get(segment.flightId.toString()))
    .filter((flight): flight is FlightLike => Boolean(flight))
    .map((flight) => flight.departureTimeUtc.getTime());
  return times.length ? new Date(Math.min(...times)) : booking.datesStart;
}

/**
 * The legs of one trip, outbound first. The order is the one checked when the
 * trip was booked (the return leaves after the outbound lands), so a later
 * schedule change never swaps which leg is the outbound one.
 */
export function orderLegs<
  T extends Pick<FlightBooking, 'datesStart'> & { _id: Types.ObjectId },
>(legs: T[], _flights?: FlightsById): T[] {
  return [...legs].sort(
    (left, right) =>
      left.datesStart.getTime() - right.datesStart.getTime() ||
      left._id.toString().localeCompare(right._id.toString()),
  );
}

export function legView(
  booking: FlightBookingDocument,
  flights: FlightsById,
): FlightBookingLegView {
  const plain = toPlain(booking);
  return {
    ...plain,
    segments: plain.segments.map((segment) => ({
      ...segment,
      flight: segmentFlight(segment, flights),
    })),
  };
}

/** `legs` must already be ordered with orderLegs. */
export function tripView(
  legs: FlightBookingDocument[],
  flights: FlightsById,
): FlightBookingTripView {
  const views = legs.map((leg) => legView(leg, flights));
  return {
    ...views[0],
    tripTotalAmount: legs.reduce((sum, leg) => sum + leg.totalAmount, 0),
    bookingIds: legs.map((leg) => leg._id.toString()),
    legs: views,
  };
}

/**
 * FLT-25 history group of a trip, decided by its outbound leg (the same leg
 * that decides cancellation and the ACC-17 row):
 * - Cancelled: the trip was cancelled.
 * - Upcoming: Pending Payment with a live hold (no reference yet), or
 *   Confirmed and the outbound flight has not departed.
 * - Past: Completed, or Confirmed and the outbound flight has departed, so a
 *   flight in the air is already Past.
 * - null (hidden): Expired, or a hold that has run out.
 */
export function historyGroup(
  legs: Pick<FlightBooking, 'status' | 'holdExpiresAt'>[],
  outboundDeparture: Date,
  now: Date,
): HistoryGroup | null {
  if (legs.some((leg) => leg.status === 'Cancelled')) return 'Cancelled';
  const outbound = legs[0];
  switch (outbound.status) {
    case 'Pending Payment':
      return outbound.holdExpiresAt.getTime() > now.getTime()
        ? 'Upcoming'
        : null;
    case 'Confirmed':
      return outboundDeparture.getTime() > now.getTime() ? 'Upcoming' : 'Past';
    case 'Completed':
      return 'Past';
    default:
      return null;
  }
}
