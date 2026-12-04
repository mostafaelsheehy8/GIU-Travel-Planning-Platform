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
