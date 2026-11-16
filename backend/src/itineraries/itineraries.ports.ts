import { FlightSearchResponseDto } from '../flights/dto/flight-search-response.dto';
import { CabinClass } from '../flights/flight.enums';

/** A Countries.csv row, as ITN-01 needs it. */
export interface CountryRef {
  code: string;
  name: string;
}

/** A Cities.csv row, as ITN-05 needs it. Same shape as Member 4's CityRef. */
export interface CityRef {
  cityId: string;
  name: string;
  countryCode: string;
}

/** An Airports.csv row, as ITN-26 needs it. */
export interface AirportRef {
  iataCode: string;
  name: string;
}

/**
 * GEN-12 reference data for itineraries. ItinerariesModule backs this with
 * Member 6's ReferenceDataService (findCountry, findCity, listCountries); the
 * token stays so tests can supply their own rows without seeding a database.
 * Ids are matched exactly as written in the official CSVs ("EG", "cairo").
 */
export const REFERENCE_LOOKUP = Symbol('ITINERARY_REFERENCE_LOOKUP');
export interface ReferenceLookup {
  findCountry(code: string): Promise<CountryRef | null>;
  findCity(cityId: string): Promise<CityRef | null>;
  /** ITN-18: the supported currency codes, the currencies in Countries.csv. */
  listCurrencies(): Promise<string[]>;
  /** ITN-21: every country and city, to search by name and to show names. */
  listCountries(): Promise<CountryRef[]>;
  listCities(): Promise<CityRef[]>;
  /** ITN-26: every airport of a city, sorted by IATA code; empty if none. */
  findAirportsByCity(cityId: string): Promise<AirportRef[]>;
}

/** ITN-26: one flight search from the itinerary, in Member 2's terms. */
export interface ItineraryFlightQuery {
  /** IATA code of the origin airport. */
  from: string;
  /** IATA codes of every airport in the first day's city. May be empty. */
  toAirports: string[];
  /** Outbound date, YYYY-MM-DD. */
  date: string;
  /** Set for a round trip only. */
  returnDate?: string;
  adults: number;
  children?: number;
  infants?: number;
  cabinClass?: CabinClass;
  page: number;
}

/**
 * ITN-26: flight search, reusing FLT-11 and FLT-12. ItinerariesModule backs
 * this with Member 2's FlightsService.searchFlights (with `toAirports`) and
 * Member 3's FlightBookingsService.seatsNeeded; the token lets tests supply
 * results without seeding flights. The result is Member 2's response as it is.
 */
export const FLIGHT_SEARCH = Symbol('ITINERARY_FLIGHT_SEARCH');
export interface ItineraryFlightSearch {
  search(query: ItineraryFlightQuery): Promise<FlightSearchResponseDto>;
}
