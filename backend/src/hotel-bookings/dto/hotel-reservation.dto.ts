import { ApiProperty } from '@nestjs/swagger';
import {
  BOOKING_STATUSES,
  BookingStatus,
} from '../../integration/integration.ports';
import { nightsBetween } from '../rules/dates';
import { HotelReservationDocument } from '../schemas/hotel-reservation.schema';

/** The platform's single currency (PAY-04); amounts are in its cents. */
export const PLATFORM_CURRENCY = 'USD';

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

  @ApiProperty()
  createdAt!: Date;
}

export function toHotelReservationDto(
  doc: HotelReservationDocument,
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
    rooms: doc.rooms.map((room) => ({
      roomId: room.roomId.toString(),
      name: room.name,
      type: room.type,
      beds: room.beds,
      pricePerNight: room.pricePerNight,
      adults: room.adults,
      childAges: [...room.childAges],
    })),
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
    createdAt: doc.createdAt,
  };
}
