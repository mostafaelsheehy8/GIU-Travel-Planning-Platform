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
}
