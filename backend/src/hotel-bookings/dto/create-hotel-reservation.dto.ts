import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_CHILD_AGE } from '../rules/occupancy';

/** HTL-16: the guests staying in one selected room. */
export class ReservationRoomRequestDto {
  @ApiProperty({ description: 'A room of this hotel' })
  @IsMongoId()
  roomId!: string;

  @ApiProperty({ minimum: 0, example: 2 })
  @IsInt()
  @Min(0)
  adults!: number;

  @ApiProperty({
    type: [Number],
    required: false,
    default: [],
    description: `Each child's age, 0 to ${MAX_CHILD_AGE}`,
    example: [7],
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(MAX_CHILD_AGE, { each: true })
  childAges: number[] = [];
}

/**
 * HTL-16, HTL-18: hold rooms of one hotel for one date range. Rules that need
 * today's date or the rooms' data are checked by the service.
 */
export class CreateHotelReservationDto {
  @ApiProperty()
  @IsMongoId()
  hotelId!: string;

  @ApiProperty({ example: '2026-12-01', description: 'YYYY-MM-DD' })
  @IsString()
  checkIn!: string;

  @ApiProperty({
    example: '2026-12-04',
    description: 'YYYY-MM-DD, after checkIn. The stay is the nights before it.',
  })
  @IsString()
  checkOut!: string;

  @ApiProperty({ type: [ReservationRoomRequestDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Select at least one room' })
  @ValidateNested({ each: true })
  @Type(() => ReservationRoomRequestDto)
  rooms!: ReservationRoomRequestDto[];
}
