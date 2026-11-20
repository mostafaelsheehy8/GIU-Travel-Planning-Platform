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

export class CreateFlightBookingSegmentDto {
  @IsMongoId()
  flightId!: string;

  @IsMongoId()
  cabinId!: string;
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
