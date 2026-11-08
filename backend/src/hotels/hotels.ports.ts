/**
 * What the hotels module needs from other members' modules, behind tokens so
 * the defaults can fail with 501 until the owner's code is on develop.
 * See docs/api/HOTELS-DESIGN.md section 8.
 */
import { NotImplementedException } from '@nestjs/common';

export interface CityRef {
  cityId: string;
  name: string;
  countryCode: string;
}

/**
 * Member 6 (GEN-12): a city from the seeded reference data, or null.
 * Will be backed by ReferenceDataService.findCity once Member 6 adds it.
 */
export const CITY_LOOKUP = Symbol('CITY_LOOKUP');
export interface CityLookup {
  findCity(cityId: string): Promise<CityRef | null>;
}

/** Fails closed: a hotel is never created with a city nobody checked. */
export const cityLookupNotIntegrated: CityLookup = {
  findCity: () => {
    throw new NotImplementedException(
      'City lookup is not integrated yet (Member 6)',
    );
  },
};
