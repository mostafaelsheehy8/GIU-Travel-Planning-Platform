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

/** One hotel of `GET /api/itineraries/:id/hotels` (ITN-25), from Member 5's search (HTL-11). */
export interface HotelResult {
  id: string;
  name: string;
  starClass: number;
  city: { id: string; name: string };
  country: { code: string; name: string };
  averageRating: number | null;
  ratingCount: number;
  /** In the smallest unit of `currency`. */
  cheapestPricePerNight: number;
  currency: string;
}

/** `GET /api/itineraries/:id/hotels?group=&guests=&rooms=` (ITN-25). */
export interface ItineraryHotels {
  search: {
    group: { groupNumber: number; cityId: string; cityName: string; firstDayNumber: number; lastDayNumber: number };
    checkIn: string;
    checkOut: string;
    nights: number;
    guests: number;
    rooms: number;
  };
  data: HotelResult[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export const CABIN_CLASSES = ["Economy", "PremiumEconomy", "Business", "First"] as const;
export type CabinClass = (typeof CABIN_CLASSES)[number];

/** A time at an airport: `local` is the wall-clock time there, shown as it is. */
export interface ZonedTime {
  utc: string;
  /** "2026-12-01T10:00:00" */
  local: string;
  timeZone: string;
}

/** One flight of `GET /api/itineraries/:id/flights` (ITN-26), from Member 2's search (FLT-11). */
export interface FlightResult {
  id: string;
  airline: { id: string; name: string; code: string; logoUrl: string | null };
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departure: ZonedTime;
  arrival: ZonedTime;
  durationMinutes: number;
  /** The cheapest matching cabin, in USD cents. */
  lowestPrice: number;
  currency: string;
}

export interface FlightPage {
  data: FlightResult[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** `GET /api/itineraries/:id/flights?from=&tripType=…` (ITN-26). */
export interface ItineraryFlights {
  search: {
    tripType: "one_way" | "round_trip";
    from: string;
    destination: { cityId: string; name: string; airports: { iataCode: string; name: string }[] };
    departureDate: string;
    returnDate: string | null;
    passengers: { adults: number; children: number; infants: number };
    cabinClass: CabinClass | null;
  };
  outbound: FlightPage;
  /** Only for a round trip. */
  return?: FlightPage;
}

/**
 * ITN-27: a booking linked to an itinerary day, read again from the booking
 * every time. `counted` is false once it is no longer Confirmed or Completed
 * (e.g. cancelled); `status` is "Unavailable" if the booking is gone.
 */
export interface BookingLink {
  id: string;
  type: "flight" | "hotel";
  dayId: string;
  dayNumber: number;
  date: string;
  status: string;
  counted: boolean;
  reference: string | null;
  amount: Money | null;
  hotel: { hotelId: string; hotelName: string; checkIn: string; checkOut: string } | null;
  flight: {
    flightNumbers: string[];
    departureDate: string;
    returnDate: string | null;
    returnDayNumber: number | null;
  } | null;
}

/** One trip of `GET /api/flight-bookings` (Member 3, FLT-25): the fields used to pick one. */
export interface MyFlightBooking {
  _id: string;
  status: string;
  reference: string | null;
  /** The whole trip, in the smallest unit of `currency`. */
  tripTotalAmount: number;
  currency: string;
  roundTripGroupId: string | null;
  /** The outbound leg's flights; `flight` is null if the flight is gone. */
  segments: {
    flight: {
      flightNumber: string;
      departureAirport: string;
      arrivalAirport: string;
      /** `local` is the airport's own time, the date the backend links the trip to. */
      departure: ZonedTime;
    } | null;
  }[];
}

/** One reservation of `GET /api/hotel-bookings` (Member 5, HTL-20): the fields used to pick one. */
export interface MyHotelReservation {
  id: string;
  status: string;
  reference: string | null;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  totalAmount: number;
  currency: string;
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
