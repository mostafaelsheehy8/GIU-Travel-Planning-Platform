import { ApiProperty } from '@nestjs/swagger';
import { Equals, IsMongoId } from 'class-validator';
import {
  FlightBookingRefundDto,
  SegmentFlightDto,
} from './flight-booking-response.dto';

/** FLT-27: `GET /api/flight-bookings/:id/change-quote?flightId=`. */
export class ChangeQuoteQueryDto {
  /** The flight to move to: same route, cabin class and airline. */
  @IsMongoId()
  flightId!: string;
}

/** FLT-27: `PATCH /api/flight-bookings/:id/change-flight`. */
export class ChangeFlightDto {
  /** The flight to move to: same route, cabin class and airline. */
  @IsMongoId()
  flightId!: string;

  /** Confirmation before the change (GEN, like FLT-26); must be true. */
  @ApiProperty({ enum: [true] })
  @Equals(true)
  confirm!: boolean;
}

export class FlightChangeQuoteDto {
  bookingId!: string;

  @ApiProperty({ type: SegmentFlightDto, nullable: true })
  from!: SegmentFlightDto | null;

  @ApiProperty({ type: SegmentFlightDto, nullable: true })
  to!: SegmentFlightDto | null;

  @ApiProperty({ example: 'Economy' })
  cabinClass!: string;

  /** Seats moved: one per adult or child. */
  seats!: number;

  /** Seats left in that cabin on the new flight. */
  seatsAvailable!: number;

  /** Cents. */
  oldFare!: number;

  /** Cents. */
  newFare!: number;

  /** newFare - oldFare, in cents. */
  difference!: number;

  /** To pay when the new flight costs more, in cents. */
  amountDue!: number;

  /** Refunded when the new flight costs less, in cents. */
  refundAmount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}

class ChangePaymentBodyDto {
  @ApiProperty({ enum: ['flight'] })
  bookingType!: 'flight';

  bookingId!: string;

  changeId!: string;
}

export class FlightChangeResultDto {
  changeId!: string;

  bookingId!: string;

  @ApiProperty({ enum: ['Pending Payment', 'Confirmed', 'Expired'] })
  status!: string;

  /** Cents. */
  difference!: number;

  /** Cents. */
  amountDue!: number;

  /** Cents. */
  refundAmount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  /** Pay before this time, or the change expires; null once applied. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  holdExpiresAt!: Date | null;

  @ApiProperty({
    type: ChangePaymentBodyDto,
    nullable: true,
    description: 'Send this to POST /api/payments to pay the difference',
  })
  payment!: ChangePaymentBodyDto | null;

  @ApiProperty({ type: FlightBookingRefundDto, nullable: true })
  refund!: FlightBookingRefundDto | null;
}
