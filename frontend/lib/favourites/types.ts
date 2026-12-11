/**
 * BON-02 favourites, as `GET /api/favourites` returns them
 * (backend/src/favourites/dto/favourite.dto.ts).
 */

export type FavouriteType = "hotels" | "itineraries";

export interface FavouriteHotel {
  id: string;
  name: string;
  /** Official city id, e.g. "cairo". */
  cityId: string;
  countryCode: string;
  starClass: number;
  /** The first photo, or null. */
  photoUrl: string | null;
}

/** Member 7's public itinerary summary, the same as public search. */
export interface FavouriteItinerary {
  id: string;
  title: string;
  countries: { code: string; name: string }[];
  cities: { cityId: string; name: string }[];
  startDate: string;
  dayCount: number;
  author: { id: string | null; name: string };
}

/** `GET /api/cities` (GEN-12), for showing a hotel's city name. */
export interface City {
  cityId: string;
  name: string;
  countryCode: string;
}

export interface Favourite {
  type: FavouriteType;
  id: string;
  savedAt: string;
  /** False when the hotel is deactivated or the itinerary is no longer public. */
  available: boolean;
  hotel?: FavouriteHotel;
  itinerary?: FavouriteItinerary;
}
