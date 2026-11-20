import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsInt,
  Min,
  ValidateNested,
} from 'class-validator';

/** FLT-28: a chosen seat, by the passenger's position in `passengers`. */
export class SeatRequestDto {
  /** 0-based index in `passengers`; infants cannot have a seat. */
  @IsInt()
  @Min(0)
  passenger!: number;

  /** A label of the cabin's seat map, e.g. "12C" (GET /api/flights/:id/seats). */
  @IsString()
  @IsNotEmpty()
  seat!: string;
}

export class CreateFlightBookingSegmentDto {
  @IsMongoId()
  flightId!: string;

  @IsMongoId()
  cabinId!: string;

  /**
   * FLT-28 (Bonus): optional seats on this flight. Any, some or none of the
   * adults and children may have one; one seat per passenger.
   */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SeatRequestDto)
  seats?: SeatRequestDto[];
}

export class CreateFlightBookingPassengerDto {
  @IsString()
  @IsNotEmpty()
  fullName!: string;

  @Type(() => Date)
  @IsDate()
  dateOfBirth!: Date;

  @IsString()
  @IsNotEmpty()
  passportOrIdNumber!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  baggageBags?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  baggageWeightKg?: number;
}

export class CreateFlightBookingDto {
  /** FLT-12: one segment (one-way) or two (outbound, then return). */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => CreateFlightBookingSegmentDto)
  segments!: CreateFlightBookingSegmentDto[];

  @ValidateNested({ each: true })
  @Type(() => CreateFlightBookingPassengerDto)
  passengers!: CreateFlightBookingPassengerDto[];
}
