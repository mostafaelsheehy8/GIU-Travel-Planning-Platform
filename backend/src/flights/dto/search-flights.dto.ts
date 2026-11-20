import { ApiProperty } from '@nestjs/swagger';
import { Transform, TransformFnParams, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  isISO8601,
  IsOptional,
  IsString,
  Matches,
  matches,
  Min,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { CabinClass, FlightSortBy, SortOrder } from '../flight.enums';
import {
  IATA_CODE_PATTERN,
  LOCAL_DATE_PATTERN,
} from '../schemas/flight.schema';

const trimUpper = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const IATA_MESSAGE = (field: string) =>
  `${field} must be a 3-letter IATA airport code`;
const DATE_MESSAGE = (field: string) =>
  `${field} must be a real date like 2026-12-01 (YYYY-MM-DD)`;

/** FLT-12(b), Member 3's rule: no more infants than adults. */
@ValidatorConstraint({ name: 'infantsNotMoreThanAdults' })
class InfantsNotMoreThanAdults implements ValidatorConstraintInterface {
  validate(infants: unknown, args: ValidationArguments): boolean {
    const { adults } = args.object as SearchFlightsDto;
    return (
      typeof infants !== 'number' ||
      typeof adults !== 'number' ||
      infants <= adults
    );
  }

  defaultMessage(): string {
    return 'infants cannot be more than adults';
  }
}

/** A real YYYY-MM-DD date: the same checks as the date fields' decorators. */
const isLocalDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  matches(value, LOCAL_DATE_PATTERN) &&
  isISO8601(value, { strict: true });

/** FLT-12(a): the return leg is not before the outbound date. Same day is allowed. */
@ValidatorConstraint({ name: 'returnDateNotBeforeDate' })
class ReturnDateNotBeforeDate implements ValidatorConstraintInterface {
  validate(returnDate: unknown, args: ValidationArguments): boolean {
    const { date } = args.object as SearchFlightsDto;
    // A missing or malformed date is reported by its own decorators. Both are
    // YYYY-MM-DD, so comparing the strings compares the dates.
    return !isLocalDate(returnDate) || !isLocalDate(date) || returnDate >= date;
  }

  defaultMessage(): string {
    return 'returnDate cannot be before date';
  }
}

/**
 * One DTO for GET /api/flights/search, shared with Member 3.
 * Member 2: from, to, date, cabinClass, minPrice, maxPrice, sortBy, order, page.
 * Member 3 (agreed with Ali): returnDate, adults, children, infants.
 */
export class SearchFlightsDto extends PageQueryDto {
  /** IATA code of the departure airport (FLT-02 list). */
  @ApiProperty({ example: 'CAI', pattern: IATA_CODE_PATTERN.source })
  @Transform(trimUpper)
  @IsString()
  @Matches(IATA_CODE_PATTERN, { message: IATA_MESSAGE('from') })
  from!: string;

  /** IATA code of the arrival airport (FLT-02 list). */
  @ApiProperty({ example: 'DXB', pattern: IATA_CODE_PATTERN.source })
  @Transform(trimUpper)
  @IsString()
  @Matches(IATA_CODE_PATTERN, { message: IATA_MESSAGE('to') })
  to!: string;

  /** Departure date, local at the departure airport. Past dates return no flights. */
  @ApiProperty({ example: '2026-12-01', pattern: LOCAL_DATE_PATTERN.source })
  @IsString()
  @Matches(LOCAL_DATE_PATTERN, { message: DATE_MESSAGE('date') })
  @IsISO8601({ strict: true }, { message: DATE_MESSAGE('date') })
  date!: string;

  /**
   * FLT-12(a): when set, the return leg (to -> from) is searched on this local
   * date. Must not be before date (same day allowed).
   */
  @ApiProperty({
    example: '2026-12-08',
    pattern: LOCAL_DATE_PATTERN.source,
    required: false,
  })
  @IsOptional()
  @IsString()
  @Matches(LOCAL_DATE_PATTERN, { message: DATE_MESSAGE('returnDate') })
  @IsISO8601({ strict: true }, { message: DATE_MESSAGE('returnDate') })
  @Validate(ReturnDateNotBeforeDate)
  returnDate?: string;

  /** FLT-12(c): only list cabins of this class. */
  @ApiProperty({ enum: CabinClass, enumName: 'CabinClass', required: false })
  @IsOptional()
  @IsEnum(CabinClass)
  cabinClass?: CabinClass;

  /** FLT-15: inclusive minimum cabin price in USD cents. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPrice?: number;

  /** FLT-15: inclusive maximum cabin price in USD cents. Must not be below minPrice. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPrice?: number;

  /** FLT-15. Price sorts by each flight's cheapest matching cabin. */
  @ApiProperty({
    enum: FlightSortBy,
    enumName: 'FlightSortBy',
    required: false,
    default: FlightSortBy.DEPARTURE,
  })
  @IsOptional()
  @IsEnum(FlightSortBy)
  sortBy: FlightSortBy = FlightSortBy.DEPARTURE;

  @ApiProperty({
    enum: SortOrder,
    enumName: 'SortOrder',
    required: false,
    default: SortOrder.ASC,
  })
  @IsOptional()
  @IsEnum(SortOrder)
  order: SortOrder = SortOrder.ASC;

  /** FLT-11, FLT-12(b): at least one adult. */
  @ApiProperty({ example: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  adults!: number;

  @ApiProperty({ required: false, minimum: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  children?: number;

  /** Infants take no seat (FLT-12b); no more than adults. */
  @ApiProperty({ required: false, minimum: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Validate(InfantsNotMoreThanAdults)
  infants?: number;
}
