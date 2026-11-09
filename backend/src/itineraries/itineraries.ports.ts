import { NotImplementedException } from '@nestjs/common';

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
 * GEN-12 reference data for itineraries. Will be backed by Member 6's
 * ReferenceDataService (findCountry, findCity) once they are on develop; until
 * then every call fails with 501, the same approach as Member 4's CITY_LOOKUP.
 */
export const REFERENCE_LOOKUP = Symbol('ITINERARY_REFERENCE_LOOKUP');
export interface ReferenceLookup {
  findCountry(code: string): Promise<CountryRef | null>;
  findCity(cityId: string): Promise<CityRef | null>;
}

const notIntegrated = () => {
  throw new NotImplementedException(
    'Country and city lookup is not integrated yet (Member 6)',
  );
};

export const referenceLookupNotIntegrated: ReferenceLookup = {
  findCountry: notIntegrated,
  findCity: notIntegrated,
};
