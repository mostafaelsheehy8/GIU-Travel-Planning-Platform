import { ApiProperty } from '@nestjs/swagger';
import { CabinClass, FlightStatus } from '../flight.enums';
import type { FlightBookingViewStatus } from '../flights.ports';

const VIEW_STATUSES: FlightBookingViewStatus[] = [
  'Confirmed',
  'Completed',
  'Cancelled',
];

/** FLT-29: the flight the bookings belong to. */
export class FlightSummaryDto {
  @ApiProperty({ example: '6650f1c2a1b2c3d4e5f60718' })
  id!: string;

  @ApiProperty({ example: 'MS777' })
  flightNumber!: string;

  @ApiProperty({ example: 'CAI' })
  departureAirport!: string;

  @ApiProperty({ example: 'JFK' })
  arrivalAirport!: string;

  @ApiProperty({
    example: '2026-12-20',
    description: 'Local departure date at the departure airport',
  })
  departureLocalDate!: string;

  @ApiProperty({ enum: FlightStatus })
  status!: FlightStatus;
}

/** FLT-29: seats of one cabin class. */
export class FlightCabinSeatsDto {
  @ApiProperty({ example: '6650f1c2a1b2c3d4e5f60719' })
  id!: string;

  @ApiProperty({ enum: CabinClass })
  class!: CabinClass;

  @ApiProperty({ example: 150 })
  totalSeats!: number;

  @ApiProperty({ example: 42, description: 'Seats of Confirmed bookings' })
  seatsBooked!: number;

  @ApiProperty({
    example: 3,
    description: 'Seats held by bookings waiting for payment',
  })
  seatsHeld!: number;

  @ApiProperty({
    example: 105,
    description: 'Seats that can still be booked: total - booked - held',
  })
  seatsRemaining!: number;
}

/** FLT-29: one booking on the flight. */
export class FlightBookingRowDto {
  @ApiProperty({ example: '6650f1c2a1b2c3d4e5f60720' })
  id!: string;

  @ApiProperty({ example: 'FLT-4E5F607200' })
  reference!: string;

  @ApiProperty({ enum: VIEW_STATUSES })
  status!: FlightBookingViewStatus;

  @ApiProperty({
    enum: CabinClass,
    nullable: true,
    description: "The booking's cabin class on this flight",
  })
  cabin!: CabinClass | null;

  @ApiProperty({ example: 2, description: 'Seats on this flight' })
  seats!: number;

  @ApiProperty({ type: [String], example: ['Sara Ali', 'Omar Ali'] })
  passengerNames!: string[];
}

/**
 * FLT-29: a flight's bookings for its airline moderator. `data` and the page
 * fields are the shared pagination; `flight` and `cabins` come with every page.
 */
export class FlightBookingsResponseDto {
  @ApiProperty({ type: FlightSummaryDto })
  flight!: FlightSummaryDto;

  @ApiProperty({ type: [FlightCabinSeatsDto] })
  cabins!: FlightCabinSeatsDto[];

  @ApiProperty({
    type: [FlightBookingRowDto],
    description:
      'Confirmed, Completed and Cancelled bookings, oldest confirmation first. Pending Payment and Expired bookings are not shown.',
  })
  data!: FlightBookingRowDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty({ example: 1 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}
