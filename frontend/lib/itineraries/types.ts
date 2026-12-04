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

export const BUDGET_CATEGORIES = ["food", "accommodation", "in_city_transport", "activities"] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

/** ITN-14: one cost of a day, in one category. */
export interface BudgetEntry {
  id: string;
  itineraryId: string;
  dayId: string;
  category: BudgetCategory;
  amount: number;
  currency: string;
}

export const TRANSPORT_MODES = ["flight", "train", "bus", "car", "ferry", "other"] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];

/** ITN-16: an intercity transport cost, counted on one day. */
export interface TransportCost {
  id: string;
  itineraryId: string;
  dayId: string;
  mode: TransportMode;
  fromCityId: string;
  toCityId: string;
  amount: number;
  currency: string;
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
  /** In the order added. */
  budgetEntries: BudgetEntry[];
  /** In the order added. */
  transportCosts: TransportCost[];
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

/** Totals per category, in the smallest unit of one currency (ITN-14, ITN-18). */
export interface CategoryTotals {
  food: number;
  accommodation: number;
  inCityTransport: number;
  activities: number;
  intercityTransport: number;
}

/** The costs entered in one currency. */
export interface CurrencyTotals {
  currency: string;
  byCategory: CategoryTotals;
  total: number;
}

/**
 * `GET /api/itineraries/:id/budget-summary?currency=` (ITN-14, ITN-09,
 * ITN-18). `totals` lists are per currency as entered; `converted` blocks are
 * in the display currency.
 */
export interface BudgetSummary {
  itineraryId: string;
  days: {
    dayId: string;
    dayNumber: number;
    date: string;
    cityId: string;
    totals: CurrencyTotals[];
    converted: { byCategory: CategoryTotals; total: number } | null;
  }[];
  groups: {
    groupNumber: number;
    cityId: string;
    firstDayNumber: number;
    lastDayNumber: number;
    dayCount: number;
    totals: { currency: string; total: number }[];
    converted: { total: number } | null;
  }[];
  totals: CurrencyTotals[];
  converted: {
    currency: string;
    /** The day of the rates used; null when nothing needed converting. */
    rateDate: string | null;
    byCategory: CategoryTotals;
    total: number;
  } | null;
}

/** An author as the public sees them: never their email. `id` is null for "Deleted user". */
export interface PublicAuthor {
  id: string | null;
  name: string;
}

/** One row of `GET /api/itineraries/public/search` (ITN-21). */
export interface PublicItinerarySummary {
  id: string;
  title: string;
  countryCodes: string[];
  countries: { code: string; name: string }[];
  /** The different cities of the days, in the order first visited. */
  cities: { cityId: string; name: string }[];
  startDate: string;
  dayCount: number;
  updatedAt: string;
  author: PublicAuthor;
}

/**
 * `GET /api/itineraries/public/:id` (ITN-21): read-only, with the author and
 * the budget. `budget.converted` blocks are null when no rates are available.
 */
export interface PublicItineraryDetail extends ItineraryDetail {
  author: PublicAuthor;
  countries: { code: string; name: string }[];
  cities: { cityId: string; name: string }[];
  budget: BudgetSummary;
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
