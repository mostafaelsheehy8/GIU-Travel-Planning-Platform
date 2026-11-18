import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, TransformFnParams, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { CabinClass } from '../../flights/flight.enums';
import { IATA_CODE_PATTERN } from '../../flights/schemas/flight.schema';
import { IsCalendarDate } from './itinerary.dto';

/** ITN-26: one-way or round trip. Required (team decision): no default. */
export const TRIP_TYPES = ['one_way', 'round_trip'] as const;
export type TripType = (typeof TRIP_TYPES)[number];

const trimUpper = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/**
 * ITN-26: search flights to the city of the itinerary's first day. Only the
 * inputs of FLT-11 and FLT-12 (team decision): no price filter or sorting.
 */
export class ItineraryFlightsQueryDto extends PageQueryDto {
  @ApiProperty({
    example: 'LHR',
    description: 'IATA code of the origin airport (GET /api/airports)',
  })
  @Transform(trimUpper)
  @IsString()
  @Matches(IATA_CODE_PATTERN, {
    message: 'from must be a 3-letter IATA airport code',
  })
  from!: string;

  @ApiProperty({ enum: TRIP_TYPES, example: 'round_trip' })
  @IsIn(TRIP_TYPES)
  tripType!: TripType;

  @ApiPropertyOptional({
    example: '2026-12-20',
    description:
      'Outbound date, YYYY-MM-DD. Default: the itinerary’s start date.',
  })
  @IsOptional()
  @IsCalendarDate()
  departureDate?: string;

  @ApiPropertyOptional({
    example: '2026-12-24',
    description:
      'Return date, YYYY-MM-DD, for a round trip only, and not before the outbound date. Default: the date of the itinerary’s last day.',
  })
  @IsOptional()
  @IsCalendarDate()
  returnDate?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  adults: number = 1;

  @ApiPropertyOptional({ minimum: 0, default: 0, description: 'Ages 2 to 11' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  children?: number;

  @ApiPropertyOptional({
    minimum: 0,
    default: 0,
    description: 'Under 2. They take no seat, and cannot outnumber the adults.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  infants?: number;

  @ApiPropertyOptional({ enum: CabinClass, enumName: 'CabinClass' })
  @IsOptional()
  @IsEnum(CabinClass)
  cabinClass?: CabinClass;
}

/**
 * ITN-25: hotels for one city group of the itinerary, reusing hotel search
 * (HTL-11). The stay dates come from the group, so only the group, the guests
 * and the rooms are entered. No price, rating or sort filters (team decision).
 */
export class ItineraryHotelsQueryDto extends PageQueryDto {
  @ApiProperty({
    example: 1,
    minimum: 1,
    description: 'The city group, by its groupNumber in the itinerary detail',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  group!: number;

  @ApiProperty({ example: 2, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  guests!: number;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rooms: number = 1;
}
