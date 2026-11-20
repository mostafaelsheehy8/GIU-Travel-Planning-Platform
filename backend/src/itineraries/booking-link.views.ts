import { ApiProperty } from '@nestjs/swagger';
import { BOOKING_STATUSES } from '../integration/integration.ports';
import { MoneyView } from './activity.views';
import {
  LINKED_BOOKING_TYPES,
  LinkedBookingType,
} from './schemas/booking-link.schema';

/** The booking's stored status, or Unavailable when it can no longer be read. */
export const LINKED_BOOKING_STATUSES = [
  ...BOOKING_STATUSES,
  'Unavailable',
] as const;
export type LinkedBookingStatus = (typeof LINKED_BOOKING_STATUSES)[number];

/** ITN-27: the linked hotel stay, read from Member 5's module. */
export class LinkedHotelView {
  @ApiProperty()
  hotelId!: string;

  @ApiProperty({ example: 'Nile View' })
  hotelName!: string;

  @ApiProperty({
    example: '2026-12-20',
    description: 'The day it is linked to',
  })
  checkIn!: string;

  @ApiProperty({
    example: '2026-12-23',
    description: 'First night not included',
  })
  checkOut!: string;
}

/** ITN-27: the linked flight trip, read from Member 3's module. */
export class LinkedFlightView {
  @ApiProperty({
    type: [String],
    example: ['MS777', 'MS778'],
    description: 'Outbound first, then the return flight of a round trip',
  })
  flightNumbers!: string[];

  @ApiProperty({
    example: '2026-12-20',
    description:
      'The outbound departure date at its airport; the day it is linked to',
  })
  departureDate!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-24',
    description: 'The return departure date at its airport; null for one-way',
  })
  returnDate!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 5,
    description:
      'The itinerary day on the return date, shown as a "return flight" note there; null if there is none. The trip is still counted once, on the day it is linked to.',
  })
  returnDayNumber!: number | null;
}

/** ITN-27: one booking linked to an itinerary day. */
export class BookingLinkView {
  @ApiProperty({ description: 'Used to unlink it' })
  id!: string;

  @ApiProperty({ enum: LINKED_BOOKING_TYPES })
  type!: LinkedBookingType;

  @ApiProperty()
  dayId!: string;

  @ApiProperty({ example: 1 })
  dayNumber!: number;

  @ApiProperty({ example: '2026-12-20', description: "The day's date" })
  date!: string;

  @ApiProperty({
    enum: LINKED_BOOKING_STATUSES,
    description:
      'Read again every time. Unavailable when the booking can no longer be read.',
  })
  status!: LinkedBookingStatus;

  @ApiProperty({
    description:
      'True when it counts in the budget: Confirmed or Completed (team decision)',
  })
  counted!: boolean;

  @ApiProperty({ type: String, nullable: true, example: 'HTL-4F2A9C' })
  reference!: string | null;

  @ApiProperty({
    type: MoneyView,
    nullable: true,
    description:
      'What was paid for the whole booking (a round trip: both legs); null when Unavailable',
  })
  amount!: MoneyView | null;

  @ApiProperty({ type: LinkedHotelView, nullable: true })
  hotel!: LinkedHotelView | null;

  @ApiProperty({ type: LinkedFlightView, nullable: true })
  flight!: LinkedFlightView | null;
}
