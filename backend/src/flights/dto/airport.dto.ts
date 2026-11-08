import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { trim } from '../../common/transforms';

/** GEN-05: pages start at 1 and hold 10 rows. */
export class PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}

/** FLT-02. */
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

export class AirportsPageDto {
  data!: AirportDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
