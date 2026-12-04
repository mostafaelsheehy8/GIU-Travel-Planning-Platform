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

/** `GET /api/countries` (GEN-12). */
export interface Country {
  code: string;
  name: string;
  currency: string;
}

/** The longest title the backend accepts (ITN-01). */
export const MAX_TITLE_LENGTH = 100;
