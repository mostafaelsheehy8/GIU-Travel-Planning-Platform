import { Transform } from 'class-transformer';
import { IsOptional, IsString } from 'class-validator';
import { Page, PageQueryDto } from '../../common/pagination';
import { trim } from '../../common/transforms';

/** FLT-02. Pages start at 1 and hold 10 rows (GEN-05, shared PageQueryDto). */
export class ListAirportsQueryDto extends PageQueryDto {
  /** Matches the IATA code, airport name or city name, ignoring case. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  q?: string;
}

class AirportCityDto {
  /** Official city_id, e.g. "cairo". */
  id!: string;
  name!: string;
}

class AirportCountryDto {
  /** Official country code. */
  code!: string;
  name!: string;
}

export class AirportDto {
  /** Official IATA code, e.g. "CAI". */
  iataCode!: string;
  name!: string;
  /** IANA time zone, e.g. "Africa/Cairo". */
  timeZone!: string;
  city!: AirportCityDto;
  country!: AirportCountryDto;
}

/** Swagger's view of the shared Page<T>; `implements` keeps the two in step. */
export class AirportsPageDto implements Page<AirportDto> {
  data!: AirportDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
