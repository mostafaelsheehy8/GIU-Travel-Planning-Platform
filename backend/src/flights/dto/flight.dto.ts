import { ApiProperty } from '@nestjs/swagger';
import { Transform, TransformFnParams, Type } from 'class-transformer';
import {
  Equals,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsOmittable } from '../../common/validation';
import { CabinClass } from '../flight.enums';
import { LOCAL_DATE_TIME_PATTERN } from '../flight-time';
import { IATA_CODE_PATTERN } from '../schemas/flight.schema';

/** Trimmed and uppercased, so "ms101 " and "MS101" are the same flight number. */
const trimUpper = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const IATA_MESSAGE = (field: string) =>
  `${field} must be a 3-letter IATA airport code`;
const LOCAL_MESSAGE = (field: string) =>
  `${field} must be a local date-time like 2026-12-01T08:30, with no Z or offset`;

/** FLT-04. Prices are USD cents (team decision). */
export class CabinDto {
  @ApiProperty({ enum: CabinClass, enumName: 'CabinClass' })
  @IsEnum(CabinClass)
  class!: CabinClass;

  /** Whole number, greater than 0. */
  @IsInt()
  @Min(1)
  totalSeats!: number;

  /** Price per seat in USD cents; a whole number greater than 0. */
  @IsInt()
  @Min(1)
  price!: number;

  /** Free checked bags per passenger; a whole number from 0. */
  @IsInt()
  @Min(0)
  freeBagsPerPassenger!: number;

  /** Maximum weight of each bag in kg, greater than 0. Also the limit for extra bags (FLT-08). */
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsPositive()
  maxBagWeightKg!: number;
}

/**
 * FLT-03. Times are the wall-clock times at each airport; the server converts
 * them to UTC with the airport's time zone. The airline is the moderator's own.
 */
export class CreateFlightDto {
  /** Trimmed and uppercased. Unique per airline and local departure date. */
  @ApiProperty({ example: 'MS985' })
  @Transform(trimUpper)
  @IsString()
  @IsNotEmpty()
  flightNumber!: string;

  /** IATA code of an airport in the predefined list (FLT-02). */
  @ApiProperty({ example: 'CAI', pattern: IATA_CODE_PATTERN.source })
  @Transform(trimUpper)
  @IsString()
  @Matches(IATA_CODE_PATTERN, { message: IATA_MESSAGE('departureAirport') })
  departureAirport!: string;

  /** IATA code of an airport in the predefined list; differs from departureAirport. */
  @ApiProperty({ example: 'JFK', pattern: IATA_CODE_PATTERN.source })
  @Transform(trimUpper)
  @IsString()
  @Matches(IATA_CODE_PATTERN, { message: IATA_MESSAGE('arrivalAirport') })
  arrivalAirport!: string;

  /** Local time at the departure airport, to the minute, with no offset. */
  @ApiProperty({
    example: '2026-12-01T10:00',
    pattern: LOCAL_DATE_TIME_PATTERN.source,
  })
  @IsString()
  @Matches(LOCAL_DATE_TIME_PATTERN, {
    message: LOCAL_MESSAGE('departureLocal'),
  })
  departureLocal!: string;

  /** Local time at the arrival airport, to the minute, with no offset. */
  @ApiProperty({
    example: '2026-12-01T15:30',
    pattern: LOCAL_DATE_TIME_PATTERN.source,
  })
  @IsString()
  @Matches(LOCAL_DATE_TIME_PATTERN, { message: LOCAL_MESSAGE('arrivalLocal') })
  arrivalLocal!: string;

  /** Optional; cabins can also be added later. Each class at most once. */
  @ApiProperty({ type: [CabinDto], required: false })
  @IsOmittable()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CabinDto)
  cabins?: CabinDto[];
}

/**
 * FLT-05. Send at least one field. A time that is not sent keeps its stored
 * wall-clock time at its (possibly new) airport, so changing only an airport
 * keeps the local time and recomputes UTC.
 */
export class UpdateFlightDto {
  /** New local time at the departure airport, to the minute, with no offset. */
  @ApiProperty({
    example: '2026-12-01T11:00',
    pattern: LOCAL_DATE_TIME_PATTERN.source,
    required: false,
  })
  @IsOmittable()
  @IsString()
  @Matches(LOCAL_DATE_TIME_PATTERN, {
    message: LOCAL_MESSAGE('departureLocal'),
  })
  departureLocal?: string;

  /** New local time at the arrival airport, to the minute, with no offset. */
  @ApiProperty({
    example: '2026-12-01T16:30',
    pattern: LOCAL_DATE_TIME_PATTERN.source,
    required: false,
  })
  @IsOmittable()
  @IsString()
  @Matches(LOCAL_DATE_TIME_PATTERN, { message: LOCAL_MESSAGE('arrivalLocal') })
  arrivalLocal?: string;

  /** New departure airport. Locked once the flight has any booking. */
  @ApiProperty({
    example: 'CAI',
    pattern: IATA_CODE_PATTERN.source,
    required: false,
  })
  @IsOmittable()
  @Transform(trimUpper)
  @IsString()
  @Matches(IATA_CODE_PATTERN, { message: IATA_MESSAGE('departureAirport') })
  departureAirport?: string;

  /** New arrival airport. Locked once the flight has any booking. */
  @ApiProperty({
    example: 'LHR',
    pattern: IATA_CODE_PATTERN.source,
    required: false,
  })
  @IsOmittable()
  @Transform(trimUpper)
  @IsString()
  @Matches(IATA_CODE_PATTERN, { message: IATA_MESSAGE('arrivalAirport') })
  arrivalAirport?: string;
}

/** FLT-06. The explicit confirmation, same pattern as DELETE /api/users/me. */
export class CancelFlightDto {
  /** Must be true. */
  @Equals(true, { message: 'confirm must be true to cancel the flight' })
  confirm!: boolean;
}

/** FLT-04, FLT-05. Send at least one field. */
export class UpdateCabinDto {
  /** New price in USD cents. Existing bookings keep their price. */
  @IsOmittable()
  @IsInt()
  @Min(1)
  price?: number;

  /** New seat count. It cannot go below the seats already booked or held. */
  @IsOmittable()
  @IsInt()
  @Min(1)
  totalSeats?: number;
}
