import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsMongoId,
  IsNotEmpty,
  IsString,
  ValidateNested,
} from 'class-validator';

export class SeatChangeDto {
  /** The passenger's `_id` in the booking. */
  @IsMongoId()
  passengerId!: string;

  /** A label of the cabin's seat map, e.g. "12C". */
  @IsString()
  @IsNotEmpty()
  seat!: string;
}

/** FLT-28: `PATCH /api/flight-bookings/:id/seat`. */
export class ChangeSeatsDto {
  /** The leg's seats after the change; an empty list removes them all. */
  @ApiProperty({ type: [SeatChangeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SeatChangeDto)
  seats!: SeatChangeDto[];
}

class SeatAssignmentDto {
  passengerId!: string;

  @ApiProperty({ example: '12C' })
  seat!: string;
}

export class SeatChangeResultDto {
  bookingId!: string;

  flightId!: string;

  @ApiProperty({ type: [SeatAssignmentDto] })
  seatAssignments!: SeatAssignmentDto[];
}
