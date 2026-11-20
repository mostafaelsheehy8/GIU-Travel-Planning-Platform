import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsMongoId } from 'class-validator';
import {
  LINKED_BOOKING_TYPES,
  LinkedBookingType,
} from '../schemas/booking-link.schema';

/** ITN-27: link one of the user's bookings to the day it falls on. */
export class LinkBookingDto {
  @ApiProperty({ enum: LINKED_BOOKING_TYPES, example: 'hotel' })
  @IsIn(LINKED_BOOKING_TYPES)
  type!: LinkedBookingType;

  @ApiProperty({
    example: '6650c0ffee0ddba11ad0beef',
    description:
      'A hotel reservation id, or a flight booking id (either leg of a round trip finds the whole trip)',
  })
  @IsMongoId()
  bookingId!: string;
}
