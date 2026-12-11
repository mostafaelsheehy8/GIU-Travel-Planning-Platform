import { IsOptional, Matches } from 'class-validator';
import { CityView, CountryView, CurrencyView } from '../reference-data.service';

/** GEN-12 `GET /api/cities` filter. */
export class ListCitiesQueryDto {
  /**
   * Only cities in this country: an official code from Countries.csv, two
   * capital letters (e.g. "EG"). A well-formed code that is not in the list
   * gives an empty list.
   */
  @IsOptional()
  @Matches(/^[A-Z]{2}$/, {
    message: 'countryCode must be two capital letters, e.g. EG',
  })
  countryCode?: string;
}

export class CountryDto implements CountryView {
  /** Official country code, e.g. "EG". */
  code!: string;
  name!: string;
  /** ISO 4217 currency code, e.g. "EGP". */
  currency!: string;
}

export class CityDto implements CityView {
  /** Official city_id, e.g. "cairo". */
  cityId!: string;
  name!: string;
  /** Official country code, e.g. "EG". */
  countryCode!: string;
}

export class CurrencyDto implements CurrencyView {
  /** ISO 4217 code, e.g. "EGP". */
  code!: string;
}
