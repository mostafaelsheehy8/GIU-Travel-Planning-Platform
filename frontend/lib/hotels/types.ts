/**
 * Member 5's API shapes (backend/src/hotel-bookings/dto), as the frontend
 * receives them. Money is integer cents; dates are "YYYY-MM-DD".
 */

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
