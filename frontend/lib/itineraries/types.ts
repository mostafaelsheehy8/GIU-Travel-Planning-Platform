/** Itinerary shapes, matching the backend's views (Member 7, API-CONTRACTS.md section 7). */

export type ItineraryVisibility = "PUBLIC" | "PRIVATE";

/** One row of `GET /api/itineraries` (ITN-03). */
export interface ItineraryListItem {
  id: string;
  title: string;
  countryCodes: string[];
  /** YYYY-MM-DD */
  startDate: string;
  dayCount: number;
  visibility: ItineraryVisibility;
  updatedAt: string;
}

/** An amount in the currency's smallest unit (cents; whole yen for JPY). */
export interface Money {
  amount: number;
  currency: string;
}

export interface ActivityImage {
  id: string;
  /** Served by the backend under /uploads, through the Next.js rewrite. */
  url: string;
  contentType: string;
  size: number;
}

/** ITN-10, ITN-12 */
export interface Activity {
  id: string;
  itineraryId: string;
  dayId: string;
  name: string;
  description: string;
  /** "HH:mm", 24-hour */
  time: string | null;
  cost: Money | null;
  images: ActivityImage[];
}

/** ITN-05: the number and date are computed by the backend from the order and the start date. */
export interface ItineraryDay {
  id: string;
  dayNumber: number;
  /** YYYY-MM-DD */
  date: string;
  cityId: string;
  notes?: string;
  activities: Activity[];
}

/** ITN-09: consecutive days in one city. */
export interface CityGroup {
  groupNumber: number;
  cityId: string;
  firstDayNumber: number;
  lastDayNumber: number;
  startDate: string;
  endDate: string;
  dayCount: number;
  dayIds: string[];
}

/** `GET /api/itineraries/:id` (ITN-03): the full itinerary, as its owner sees it. */
export interface ItineraryDetail {
  id: string;
  title: string;
  countryCodes: string[];
  startDate: string;
  /** The last day's date, or null with no days. */
  endDate: string | null;
  dayCount: number;
  visibility: ItineraryVisibility;
  /** GEN-10: hidden by an admin. */
  isHidden: boolean;
  clonedFrom: { itineraryId: string; author: { id: string | null; name: string } } | null;
  days: ItineraryDay[];
  groups: CityGroup[];
  createdAt: string;
  updatedAt: string;
}

/** `GET /api/cities` (GEN-12). */
export interface City {
  cityId: string;
  name: string;
  countryCode: string;
}

/** `GET /api/countries` (GEN-12). */
export interface Country {
  code: string;
  name: string;
  currency: string;
}

/** The longest title the backend accepts (ITN-01). */
export const MAX_TITLE_LENGTH = 100;
