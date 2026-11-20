import { BookingStatus } from '../integration/integration.ports';

/**
 * ITN-27 (Bonus, Member 7): a user's flight trip as linked to an itinerary
 * day and counted in its budget. Agreed with Baraa on 2026-11-20. A round
 * trip is two booking documents (one per leg) but one trip here.
 */
export interface LinkableFlightTrip {
  /** The outbound leg's booking id. Either leg's id finds the trip. */
  id: string;
  /** Shared by both legs; null until the booking is Confirmed. */
  reference: string | null;
  /** Outbound first, then the return flight of a round trip. */
  flightNumbers: string[];
  /**
   * "YYYY-MM-DD": the outbound flight's current departure date in its
   * airport's time zone. It follows the flight if the airline moves it.
   * Member 7 attaches the trip to the day with this date.
   */
  departureLocalDate: string;
  /**
   * "YYYY-MM-DD": the return flight's current departure date in its airport's
   * time zone, or null for a one-way trip. Shown only as a note on that day.
   */
  returnLocalDate: string | null;
  /** In cents: the whole trip (both legs), i.e. what was paid. */
  totalAmount: number;
  currency: string;
  /**
   * The stored status, whatever it is (both legs always share it). Member 7
   * links only Confirmed and Completed trips and reads this again each time.
   */
  status: BookingStatus;
}

export const FLIGHT_BOOKINGS_FOR_ITINERARY = Symbol(
  'FLIGHT_BOOKINGS_FOR_ITINERARY',
);

export interface FlightBookingsForItinerary {
  /**
   * The user's trip from either leg's id, any status; null if it is missing,
   * another user's, or an id is invalid. Never throws for those cases.
   */
  findLinkable(
    userId: string,
    bookingId: string,
  ): Promise<LinkableFlightTrip | null>;

  /**
   * The same for many ids, with a fixed number of queries however many ids
   * are sent. Missing, invalid and other users' ids are left out, and each
   * trip appears once even if both of its legs are listed. Any order.
   */
  findLinkableMany(
    userId: string,
    bookingIds: string[],
  ): Promise<LinkableFlightTrip[]>;
}
