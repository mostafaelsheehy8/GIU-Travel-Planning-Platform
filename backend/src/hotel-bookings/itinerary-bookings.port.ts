import { BookingStatus } from '../integration/integration.ports';

/**
 * ITN-27 (Bonus, Member 7): a user's hotel stay as linked to an itinerary day
 * and counted in its budget. Agreed with Baraa on 2026-11-20.
 */
export interface LinkableHotelStay {
  id: string;
  /** Null until the reservation is Confirmed. */
  reference: string | null;
  hotelId: string;
  hotelName: string;
  /** "YYYY-MM-DD"; Member 7 attaches the stay to the day with this date. */
  checkIn: string;
  /** "YYYY-MM-DD", the first night not included. */
  checkOut: string;
  /** In the smallest currency unit (cents), the same as the reservation. */
  totalAmount: number;
  currency: string;
  /**
   * The stored status, whatever it is. Member 7 links only Confirmed and
   * Completed stays, and reads this again each time, so a stay cancelled
   * later shows as Cancelled instead of disappearing.
   */
  status: BookingStatus;
}

export const HOTEL_BOOKINGS_FOR_ITINERARY = Symbol(
  'HOTEL_BOOKINGS_FOR_ITINERARY',
);

export interface HotelBookingsForItinerary {
  /** The user's reservation, any status; null if missing or another user's. */
  findLinkable(
    userId: string,
    reservationId: string,
  ): Promise<LinkableHotelStay | null>;

  /**
   * The same for many reservations in one query. Missing, invalid and other
   * users' ids are left out; the order is not guaranteed.
   */
  findLinkableMany(
    userId: string,
    reservationIds: string[],
  ): Promise<LinkableHotelStay[]>;
}
