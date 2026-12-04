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
  /** USD cents. */
  pricePerNight: number;
  /** False when deactivated: left out of search (HTL-06). */
  isActive: boolean;
  /** Bookable ranges (HTL-04). */
  availability: DateRange[];
  /** Blocked ranges (HTL-06). */
  blocks: DateRange[];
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
