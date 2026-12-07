import type { HotelSortBy, SortOrder } from "./types";

/**
 * The hotel search as it appears in the page URL (`/hotels?…`). The URL keeps
 * the country even when a city is chosen, so the city list can be shown again;
 * prices are in whole dollars here and in cents for the API.
 */
export interface HotelSearchParams {
  country?: string;
  city?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: string;
  rooms?: string;
  minPrice?: string;
  maxPrice?: string;
  minRating?: string;
  sortBy?: string;
  order?: string;
  page?: string;
}

export const SEARCH_KEYS: (keyof HotelSearchParams)[] = [
  "country",
  "city",
  "checkIn",
  "checkOut",
  "guests",
  "rooms",
  "minPrice",
  "maxPrice",
  "minRating",
  "sortBy",
  "order",
  "page",
];

/** One value per key; anything else in the URL is ignored. */
export function readSearchParams(raw: Record<string, string | string[] | undefined>): HotelSearchParams {
  const out: HotelSearchParams = {};
  for (const key of SEARCH_KEYS) {
    const value = raw[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined && first.trim() !== "") out[key] = first.trim();
  }
  return out;
}

/** True once the user has asked for a search (a place, dates and guests). */
export function hasSearch(p: HotelSearchParams): boolean {
  return Boolean((p.country || p.city) && p.checkIn && p.checkOut && p.guests);
}

/** Whole dollars from the URL to cents for the API; left as is if not a number. */
function toCents(dollars: string): string {
  const n = Number(dollars);
  return Number.isFinite(n) ? String(Math.round(n * 100)) : dollars;
}

/**
 * The query string for `GET /api/hotels/search`. The API takes exactly one of
 * cityId and countryCode, so a chosen city wins over its country.
 */
export function toApiQuery(p: HotelSearchParams): URLSearchParams {
  const q = new URLSearchParams();
  if (p.city) q.set("cityId", p.city);
  else if (p.country) q.set("countryCode", p.country);
  for (const key of ["checkIn", "checkOut", "guests", "rooms", "minRating", "sortBy", "order", "page"] as const) {
    const value = p[key];
    if (value) q.set(key, value);
  }
  if (p.minPrice) q.set("minPrice", toCents(p.minPrice));
  if (p.maxPrice) q.set("maxPrice", toCents(p.maxPrice));
  return q;
}

/** The API's field names mapped to the form's, for showing field errors. */
export const API_FIELD_TO_FORM: Record<string, string> = {
  cityId: "place",
  countryCode: "place",
};

export const SORT_OPTIONS: { value: `${HotelSortBy}-${SortOrder}`; label: string }[] = [
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "rating-desc", label: "Rating: high to low" },
  { value: "rating-asc", label: "Rating: low to high" },
];
