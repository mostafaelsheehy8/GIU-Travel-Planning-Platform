/**
 * Hotel shapes from the backend (HTL-01, HTL-09, HTL-10). They match
 * backend/src/hotels/dto/hotel.dto.ts and the details returned by
 * `GET /api/hotels/:id` (Member 5's HotelDetailsDto).
 */

export interface HotelPhoto {
  id: string;
  url: string;
}

export interface CancellationTier {
  /** Whole days before the check-in date, >= 0, unique. */
  daysBefore: number;
  /** 0 to 100. */
  refundPercent: number;
}

export interface HotelPolicy {
  /** "HH:mm", or null until set. */
  checkInTime: string | null;
  checkOutTime: string | null;
  cancellationTiers: CancellationTier[];
}

/** The profile fields the forms read and send. */
export interface HotelProfile {
  id: string;
  name: string;
  address: string;
  cityId: string;
  countryCode: string;
  description?: string | null;
  starClass: number;
  amenities: string[];
  photos: HotelPhoto[];
  /** False when an admin has deactivated the hotel (ACC-15). */
  isActive: boolean;
  policy: HotelPolicy;
}

/** Nights [startDate, endDate): endDate is the first night NOT included. */
export interface DateRange {
  id: string;
  startDate: string;
  endDate: string;
}

/** backend/src/hotels/dto/room.dto.ts (HTL-03 to HTL-06). */
export interface Room {
  id: string;
  hotelId: string;
  name: string;
  type: string;
  beds: number;
  maxOccupancy: number;
  /** Platform-currency (EGP) cents. */
  pricePerNight: number;
  /** False when deactivated: left out of search (HTL-06). */
  isActive: boolean;
  /** Bookable ranges (HTL-04). */
  availability: DateRange[];
  /** Blocked ranges (HTL-06). */
  blocks: DateRange[];
}

/** HTL-08: one night of one room, from `GET /api/hotels/:id/availability`. */
export interface NightStatus {
  date: string;
  status: "Available" | "Booked" | "Blocked" | "Not bookable";
  /** Booked only: the reservation reference; null while waiting for payment. */
  reference?: string | null;
  /** Booked only. */
  reservationStatus?: "Confirmed" | "Completed" | "Pending Payment";
  /** Blocked only. */
  blockId?: string;
}

export interface RoomStatusRow {
  roomId: string;
  name: string;
  type: string;
  isActive: boolean;
  nights: NightStatus[];
}

/** One page of rooms (10, by name) with their nights in [from, to). */
export interface RoomStatusPage {
  from: string;
  to: string;
  data: RoomStatusRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Dollars as typed ("120.50") to the API's integer cents; null if not a number. */
export function dollarsToCents(value: string): number | null {
  if (value.trim() === "") return null;
  const dollars = Number(value);
  return Number.isFinite(dollars) ? Math.round(dollars * 100) : null;
}

/** `GET /api/countries` (GEN-12). */
export interface Country {
  code: string;
  name: string;
  currency: string;
}

/** `GET /api/cities?countryCode=` (GEN-12). */
export interface City {
  cityId: string;
  name: string;
  countryCode: string;
}

/** The hotel a hotel moderator manages, from `GET /api/auth/me`. */
export function assignedHotelId(user: {
  assignedProvider?: { type: "hotel" | "airline"; id: string };
}): string | null {
  return user.assignedProvider?.type === "hotel" ? user.assignedProvider.id : null;
}

/* Hotel search (Member 5, HTL-11, HTL-12). Money is integer cents; dates are "YYYY-MM-DD". */

export type HotelSortBy = "price" | "rating";
export type SortOrder = "asc" | "desc";

/** One hotel in `GET /api/hotels/search` (HTL-11, HTL-12). */
export interface HotelSearchResult {
  id: string;
  name: string;
  starClass: number;
  city: { id: string; name: string };
  country: { code: string; name: string };
  /** Average of visible reviews, 1 decimal place; null if none. */
  averageRating: number | null;
  ratingCount: number;
  /** Cents: the cheapest room free for the whole stay. */
  cheapestPricePerNight: number;
  currency: string;
}
