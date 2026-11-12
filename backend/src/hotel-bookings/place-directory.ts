import { Injectable } from '@nestjs/common';
import { ReferenceDataService } from '../reference-data/reference-data.service';

/**
 * City and country names from Member 6's seeded reference data (GEN-12),
 * for search results (HTL-11). Services depend on this token so their tests
 * can use a fake.
 */
export const PLACE_DIRECTORY = Symbol('PLACE_DIRECTORY');

export interface PlaceDirectory {
  findCity(
    cityId: string,
  ): Promise<{ cityId: string; name: string; countryCode: string } | null>;
  findCountry(code: string): Promise<{ code: string; name: string } | null>;
}

/** PLACE_DIRECTORY over Member 6's ReferenceDataService. */
@Injectable()
export class PlaceDirectoryAdapter implements PlaceDirectory {
  constructor(private readonly reference: ReferenceDataService) {}

  findCity(cityId: string) {
    return this.reference.findCity(cityId);
  }

  async findCountry(code: string) {
    const country = await this.reference.findCountry(code);
    return country ? { code: country.code, name: country.name } : null;
  }
}
