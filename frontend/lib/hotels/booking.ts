/**
 * Member 5's hotel page and reservation shapes (HTL-02, HTL-15, HTL-16,
 * HTL-24, HTL-26), matching backend/src/hotel-bookings/dto. Money is integer
 * cents; dates are "YYYY-MM-DD".
 */
import type { Page } from "@/lib/api/types";
import type { HotelPhoto, HotelPolicy } from "./types";

/** HTL-15: a room free for every night of the stay. */
export interface FreeRoom {
  id: string;
  name: string;
  type: string;
  beds: number;
  maxOccupancy: number;
  pricePerNight: number;
  /** Price per night x nights. */
  totalStayPrice: number;
  currency: string;
}

/** HTL-15: one page of free rooms, cheapest first. */
export interface FreeRoomsPage extends Page<FreeRoom> {
  checkIn: string;
  checkOut: string;
  nights: number;
}

/** HTL-26: the hotel's reply to a review. */
export interface ReviewReply {
  text: string;
  createdAt: string;
  updatedAt: string;
}

/** HTL-24: one review as the hotel page shows it. */
export interface HotelReview {
  id: string;
  hotelId: string;
  /** A deactivated author shows as "Deleted user" with a null id. */
  author: { id: string | null; name: string };
  rating: number;
  text: string | null;
  /** Hidden by an admin: only its author and admins receive it. */
  hidden: boolean;
  reply: ReviewReply | null;
  createdAt: string;
  updatedAt: string;
}

/** HTL-24: the hotel's rating summary and one page of reviews. */
export interface HotelReviewsPage extends Page<HotelReview> {
  averageRating: number | null;
  ratingCount: number;
}

/** HTL-02: `GET /api/hotels/:id`, with free rooms when both dates are given. */
export interface HotelDetails {
  id: string;
  name: string;
  /** False when an admin has deactivated the hotel: no rooms can be booked. */
  isActive: boolean;
  address: string;
  cityId: string;
  countryCode: string;
  description: string | null;
  starClass: number;
  amenities: string[];
  photos: HotelPhoto[];
  policy: HotelPolicy;
  reviews: HotelReviewsPage;
  availableRooms: FreeRoomsPage | null;
}

/** HTL-16: one room in `POST /api/hotel-bookings`. */
export interface ReservationRoomRequest {
  roomId: string;
  adults: number;
  childAges: number[];
}

/** The oldest age that counts as a child (backend MAX_CHILD_AGE). */
export const MAX_CHILD_AGE = 17;

/** HTL-16 to HTL-21: a reservation as the API returns it (only what the pages use). */
export interface HotelReservation {
  id: string;
  /** Null until the reservation is Confirmed. */
  reference: string | null;
  status: "Pending Payment" | "Confirmed" | "Completed" | "Cancelled" | "Expired";
  hotelId: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  totalAmount: number;
  currency: string;
  /** End of the 10-minute hold while it waits for payment (HTL-17). */
  holdExpiresAt: string | null;
}

export type ReservationStatus = HotelReservation["status"];

/** One room of a reservation, copied when it was made. */
export interface ReservedRoom {
  roomId: string;
  name: string;
  type: string;
  beds: number;
  pricePerNight: number;
  adults: number;
  childAges: number[];
}

/** PAY-03: the refund created when a reservation is cancelled. */
export interface ReservationRefund {
  id: string;
  status: string;
  amount: number;
  currency: string;
  createdAt: string;
}

/** HTL-20: `GET /api/hotel-bookings/:id`, every detail of one reservation. */
export interface HotelReservationDetails extends HotelReservation {
  rooms: ReservedRoom[];
  /** The hotel's policy as it was when the reservation was made. */
  policy: HotelPolicy;
  confirmedAt: string | null;
  cancelledAt: string | null;
  refund: ReservationRefund | null;
  /**
   * Cancelled only: the refund it is owed, in cents (null before then). Above
   * 0 with no refund, or a Failed one, means the refund can be retried.
   */
  refundAmount: number | null;
  createdAt: string;
}

/** HTL-20: one row of `GET /api/hotel-bookings?group=`. */
export interface HotelReservationSummary extends HotelReservation {
  rooms: ReservedRoom[];
}

export const RESERVATION_GROUPS = ["Upcoming", "Past", "Cancelled"] as const;
export type ReservationGroup = (typeof RESERVATION_GROUPS)[number];

/** HTL-21: `GET /api/hotel-bookings/:id/cancellation-quote`. */
export interface CancellationQuote {
  daysBeforeCheckIn: number;
  refundPercent: number;
  refundAmount: number;
  currency: string;
}

/** HTL-23: the signed-in user's own review of a reservation. */
export interface MyHotelReview extends HotelReview {
  reservationId: string;
}

/** The longest review or reply text (backend MAX_REVIEW_LENGTH). */
export const MAX_REVIEW_LENGTH = 1000;

/** HTL-22: one reservation in the hotel moderator's list. */
export interface ModeratorReservation {
  id: string;
  reference: string | null;
  status: ReservationStatus;
  guest: { id: string; name: string | null; email: string | null };
  checkIn: string;
  checkOut: string;
  nights: number;
  rooms: { name: string; type: string; adults: number; childAges: number[] }[];
  guestCount: number;
}

export const RESERVATION_STATUSES: ReservationStatus[] = [
  "Pending Payment",
  "Confirmed",
  "Completed",
  "Cancelled",
  "Expired",
];

/** The query that links search and itineraries to a hotel page (agreed with Member 7). */
export interface StayQuery {
  checkIn?: string;
  checkOut?: string;
  guests?: string;
  rooms?: string;
}

/** The stay as a query string, leaving out empty values. */
export function stayQuery(stay: StayQuery & { roomIds?: string[] }): URLSearchParams {
  const q = new URLSearchParams();
  for (const key of ["checkIn", "checkOut", "guests", "rooms"] as const) {
    if (stay[key]) q.set(key, stay[key]);
  }
  if (stay.roomIds?.length) q.set("roomIds", stay.roomIds.join(","));
  return q;
}
