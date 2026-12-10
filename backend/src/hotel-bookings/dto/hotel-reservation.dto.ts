import { ApiProperty } from '@nestjs/swagger';
import {
  BOOKING_STATUSES,
  BookingStatus,
} from '../../integration/integration.ports';
import {
  RefundReason,
  RefundStatus,
  RefundView,
} from '../../integration/payment.ports';
import { nightsBetween } from '../rules/dates';
import { HotelReservationDocument } from '../schemas/hotel-reservation.schema';

import { PLATFORM_CURRENCY } from '../../common/currency';

export class ReservedRoomDto {
  @ApiProperty()
  roomId!: string;

  @ApiProperty({ example: '101' })
  name!: string;

  @ApiProperty({ example: 'Double' })
  type!: string;

  @ApiProperty()
  beds!: number;

  @ApiProperty({ description: 'USD cents, the price when the hold was made' })
  pricePerNight!: number;

  @ApiProperty()
  adults!: number;

  @ApiProperty({ type: [Number] })
  childAges!: number[];
}

export class CancellationTierDto {
  @ApiProperty({ description: 'Days before check-in' })
  daysBefore!: number;

  @ApiProperty({ description: '0 to 100' })
  refundPercent!: number;
}

export class ReservationPolicyDto {
  @ApiProperty({ type: String, nullable: true, example: '14:00' })
  checkInTime!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '12:00' })
  checkOutTime!: string | null;

  @ApiProperty({ type: [CancellationTierDto] })
  cancellationTiers!: CancellationTierDto[];
}

/** HTL-21, PAY-03: a refund as Member 6's REFUNDS port returns it. */
export class RefundDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ['Pending', 'Refunded', 'Failed'] })
  status!: RefundStatus;

  @ApiProperty({ description: 'USD cents' })
  amount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({ enum: ['USER_CANCELLATION', 'PROVIDER_CANCELLATION'] })
  reason!: RefundReason;

  @ApiProperty()
  createdAt!: Date;
}

export function toRefundDto(refund: RefundView | null): RefundDto | null {
  return refund
    ? {
        id: refund.id,
        status: refund.status,
        amount: refund.amount,
        currency: refund.currency,
        reason: refund.reason,
        createdAt: refund.createdAt,
      }
    : null;
}

/** A hotel reservation as its owner sees it (HTL-16 to HTL-21). */
export class HotelReservationDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true, example: 'HTL-7K2Q9A' })
  reference!: string | null;

  @ApiProperty({ enum: BOOKING_STATUSES })
  status!: BookingStatus;

  @ApiProperty()
  hotelId!: string;

  @ApiProperty()
  hotelName!: string;

  @ApiProperty({ example: '2026-12-01' })
  checkIn!: string;

  @ApiProperty({ example: '2026-12-04' })
  checkOut!: string;

  @ApiProperty({ example: 3 })
  nights!: number;

  @ApiProperty({ type: [ReservedRoomDto] })
  rooms!: ReservedRoomDto[];

  @ApiProperty({ description: 'USD cents' })
  totalAmount!: number;

  @ApiProperty({ example: PLATFORM_CURRENCY })
  currency!: string;

  @ApiProperty({
    description: 'End of the 10-minute hold; pay before this (HTL-18)',
  })
  holdExpiresAt!: Date;

  @ApiProperty({
    type: ReservationPolicyDto,
    description: 'The hotel policy copied when the hold was made',
  })
  policy!: ReservationPolicyDto;

  @ApiProperty({ type: Date, nullable: true })
  confirmedAt!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  cancelledAt!: Date | null;

  @ApiProperty({
    type: RefundDto,
    nullable: true,
    description:
      'For a Cancelled reservation: its refund (PAY-03). Null when there is ' +
      'none, such as a 0% refund',
  })
  refund!: RefundDto | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'For a Cancelled reservation: the refund it is owed, in USD cents, from ' +
      'the tier that applied when it was cancelled (HTL-21). Null until ' +
      'cancelled. When this is above 0 and refund is null or Failed, calling ' +
      'cancel again retries the refund.',
  })
  refundAmount!: number | null;

  @ApiProperty()
  createdAt!: Date;
}

/**
 * HTL-20: one row of "My hotel reservations": reference, hotel, rooms, dates,
 * guests, total and status. The full details come from GET /:id.
 */
export class HotelReservationSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true, example: 'HTL-7K2Q9A' })
  reference!: string | null;

  @ApiProperty({ enum: BOOKING_STATUSES })
  status!: BookingStatus;

  @ApiProperty()
  hotelId!: string;

  @ApiProperty()
  hotelName!: string;

  @ApiProperty({ example: '2026-12-01' })
  checkIn!: string;

  @ApiProperty({ example: '2026-12-04' })
  checkOut!: string;

  @ApiProperty({ example: 3 })
  nights!: number;

  @ApiProperty({
    type: [ReservedRoomDto],
    description: 'Each room with its adults and children',
  })
  rooms!: ReservedRoomDto[];

  @ApiProperty({ description: 'USD cents' })
  totalAmount!: number;

  @ApiProperty({ example: PLATFORM_CURRENCY })
  currency!: string;

  @ApiProperty({
    description: 'End of the hold; shown for Pending Payment only',
    type: Date,
    nullable: true,
  })
  holdExpiresAt!: Date | null;
}

export class HotelReservationsPageDto {
  @ApiProperty({ type: [HotelReservationSummaryDto] })
  data!: HotelReservationSummaryDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

function toRoomDtos(doc: HotelReservationDocument): ReservedRoomDto[] {
  return doc.rooms.map((room) => ({
    roomId: room.roomId.toString(),
    name: room.name,
    type: room.type,
    beds: room.beds,
    pricePerNight: room.pricePerNight,
    adults: room.adults,
    childAges: [...room.childAges],
  }));
}

export function toHotelReservationSummaryDto(
  doc: HotelReservationDocument,
): HotelReservationSummaryDto {
  return {
    id: doc.id,
    reference: doc.reference,
    status: doc.status,
    hotelId: doc.hotelId.toString(),
    hotelName: doc.hotelName,
    checkIn: doc.checkIn,
    checkOut: doc.checkOut,
    nights: nightsBetween(doc.checkIn, doc.checkOut),
    rooms: toRoomDtos(doc),
    totalAmount: doc.totalAmount,
    currency: PLATFORM_CURRENCY,
    holdExpiresAt: doc.status === 'Pending Payment' ? doc.holdExpiresAt : null,
  };
}

export function toHotelReservationDto(
  doc: HotelReservationDocument,
  refund: RefundView | null = null,
): HotelReservationDto {
  return {
    id: doc.id,
    reference: doc.reference,
    status: doc.status,
    hotelId: doc.hotelId.toString(),
    hotelName: doc.hotelName,
    checkIn: doc.checkIn,
    checkOut: doc.checkOut,
    nights: nightsBetween(doc.checkIn, doc.checkOut),
    rooms: toRoomDtos(doc),
    totalAmount: doc.totalAmount,
    currency: PLATFORM_CURRENCY,
    holdExpiresAt: doc.holdExpiresAt,
    policy: {
      checkInTime: doc.policy.checkInTime,
      checkOutTime: doc.policy.checkOutTime,
      cancellationTiers: doc.policy.cancellationTiers.map((tier) => ({
        daysBefore: tier.daysBefore,
        refundPercent: tier.refundPercent,
      })),
    },
    confirmedAt: doc.confirmedAt ?? null,
    cancelledAt: doc.cancelledAt ?? null,
    refund: toRefundDto(refund),
    refundAmount: doc.refundAmount ?? null,
    createdAt: doc.createdAt,
  };
}
