import { ApiProperty } from '@nestjs/swagger';
import { BOOKING_STATUSES } from '../integration/integration.ports';

/**
 * Swagger-only shapes of what the flight-booking routes return. The service
 * returns the Mongoose documents, so these classes mirror FlightBooking in
 * flight-booking.schema.ts and are never instantiated.
 */
export class FlightBookingPassengerResponseDto {
  @ApiProperty()
  _id!: string;

  @ApiProperty({ example: 'Sara Ali' })
  fullName!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  dateOfBirth!: Date;

  @ApiProperty({ example: 'A12345678' })
  passportOrIdNumber!: string;

  @ApiProperty({ enum: ['adult', 'child', 'infant'] })
  type!: string;

  @ApiProperty({ minimum: 0 })
  baggageBags!: number;

  @ApiProperty({ minimum: 0 })
  baggageWeightKg!: number;

  @ApiProperty({ minimum: 0 })
  baggageFee!: number;
}

export class ZonedTimeDto {
  @ApiProperty({ example: '2026-12-01T08:00:00.000Z' })
  utc!: string;

  @ApiProperty({
    example: '2026-12-01T10:00:00',
    description: 'Wall-clock time at the airport (GEN-06)',
  })
  local!: string;

  @ApiProperty({ example: 'Africa/Cairo' })
  timeZone!: string;
}

export class SegmentFlightDto {
  @ApiProperty({ example: 'MS777' })
  flightNumber!: string;

  @ApiProperty({ example: 'CAI' })
  departureAirport!: string;

  @ApiProperty({ example: 'DXB' })
  arrivalAirport!: string;

  @ApiProperty({
    type: ZonedTimeDto,
    description: "The flight's current time, so a schedule change shows",
  })
  departure!: ZonedTimeDto;

  @ApiProperty({ type: ZonedTimeDto })
  arrival!: ZonedTimeDto;

  @ApiProperty({ example: 'Economy', nullable: true })
  cabinClass!: string | null;

  @ApiProperty({ example: 'Scheduled' })
  status!: string;
}

export class FlightBookingSegmentResponseDto {
  @ApiProperty()
  _id!: string;

  @ApiProperty()
  flightId!: string;

  @ApiProperty()
  cabinId!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  departureTimeUtc!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  arrivalTimeUtc!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  startDate!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endDate!: Date;

  @ApiProperty({ minimum: 0 })
  seatsHeld!: number;

  @ApiProperty({ minimum: 0 })
  seatsBooked!: number;

  @ApiProperty({ minimum: 0 })
  cabinFare!: number;

  @ApiProperty({
    description: 'FLT-28: chosen seats on this flight, if any',
    example: [{ passengerId: '6650f1c2a9b8c7d6e5f4a3b2', seat: '12C' }],
  })
  seatAssignments!: { passengerId: string; seat: string }[];

  @ApiProperty({
    type: SegmentFlightDto,
    nullable: true,
    description: 'Flight number, airports, local times and cabin class',
  })
  flight!: SegmentFlightDto | null;
}

export class FlightBookingCancellationTierDto {
  @ApiProperty({ example: 7 })
  daysBefore!: number;

  @ApiProperty({ example: 50 })
  refundPercent!: number;
}

export class FlightBookingBaggagePolicyDto {
  @ApiProperty()
  freeBags!: number;

  @ApiProperty()
  maxWeightKg!: number;

  @ApiProperty()
  extraBagPrice!: number;

  @ApiProperty()
  maxExtraBags!: number;
}

export class FlightBookingPolicySnapshotResponseDto {
  @ApiProperty()
  providerId!: string;

  @ApiProperty()
  providerName!: string;

  @ApiProperty({ type: [FlightBookingCancellationTierDto] })
  cancellationTiers!: FlightBookingCancellationTierDto[];

  @ApiProperty({ type: FlightBookingBaggagePolicyDto, nullable: true })
  baggage!: FlightBookingBaggagePolicyDto | null;
}

export class FlightBookingRefundDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ['Pending', 'Refunded', 'Failed'] })
  status!: string;

  @ApiProperty({ description: 'Cents' })
  amount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({
    enum: ['USER_CANCELLATION', 'PROVIDER_CANCELLATION', 'HOLD_EXPIRED'],
  })
  reason!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

/** FLT-27: one change of a leg to another flight. */
export class FlightBookingChangeResponseDto {
  @ApiProperty({ description: 'The change id (used to pay a difference)' })
  _id!: string;

  @ApiProperty({ enum: ['Pending Payment', 'Confirmed', 'Expired'] })
  status!: string;

  @ApiProperty()
  fromFlightId!: string;

  @ApiProperty()
  toFlightId!: string;

  @ApiProperty({ description: 'Seats moved' })
  seats!: number;

  @ApiProperty({ description: 'Cents' })
  oldFare!: number;

  @ApiProperty({ description: 'Cents' })
  newFare!: number;

  @ApiProperty({ description: 'newFare - oldFare, in cents' })
  difference!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  holdExpiresAt!: Date | null;

  @ApiProperty({ description: 'Refund for a cheaper flight, in cents' })
  refundAmount!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmedAt!: Date | null;
}

/** One leg (booking document). A one-way trip has one, a round trip two. */
export class FlightBookingLegResponseDto {
  @ApiProperty()
  _id!: string;

  @ApiProperty()
  userId!: string;

  @ApiProperty({ description: 'Airline id' })
  providerId!: string;

  @ApiProperty({ enum: BOOKING_STATUSES })
  status!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Set when the booking is Confirmed',
    example: 'FLT-1A2B3C4D5E',
  })
  reference!: string | null;

  @ApiProperty({ minimum: 0 })
  totalAmount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When an unpaid hold expires',
  })
  holdExpiresAt!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  completedAt!: Date | null;

  @ApiProperty({ type: [FlightBookingPassengerResponseDto] })
  passengers!: FlightBookingPassengerResponseDto[];

  @ApiProperty({ type: [FlightBookingSegmentResponseDto] })
  segments!: FlightBookingSegmentResponseDto[];

  @ApiProperty({ type: String, format: 'date-time' })
  datesStart!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  datesEnd!: Date;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Shared by the two legs of a round trip',
  })
  roundTripGroupId!: string | null;

  @ApiProperty({ type: [FlightBookingPolicySnapshotResponseDto] })
  policySnapshots!: FlightBookingPolicySnapshotResponseDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The booking id the payment was made under',
  })
  paidBookingId!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Refund owed for the whole trip once cancelled, in cents',
  })
  refundAmount!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  refundPercent!: number | null;

  @ApiProperty()
  refundIssued!: boolean;

  @ApiProperty({
    type: [FlightBookingChangeResponseDto],
    description: 'FLT-27: changes of this leg to another flight, newest last',
  })
  changes!: FlightBookingChangeResponseDto[];

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

/**
 * A booking as the user sees it: a round trip is one booking. The top-level
 * fields are the outbound leg's.
 */
export class FlightBookingResponseDto extends FlightBookingLegResponseDto {
  @ApiProperty({
    description: 'Total paid for the whole trip (both legs), in cents',
  })
  tripTotalAmount!: number;

  @ApiProperty({
    type: [String],
    description: 'The booking ids of every leg, outbound first',
  })
  bookingIds!: string[];

  @ApiProperty({ type: [FlightBookingLegResponseDto] })
  legs!: FlightBookingLegResponseDto[];
}

/** FLT-25 details: also the refund and its status (PAY-03). */
export class FlightBookingDetailsResponseDto extends FlightBookingResponseDto {
  @ApiProperty({ type: FlightBookingRefundDto, nullable: true })
  refund!: FlightBookingRefundDto | null;
}

/** A round-trip leg as returned by POST, with the trip totals. */
export class FlightBookingCreatedLegDto extends FlightBookingLegResponseDto {
  @ApiProperty()
  tripTotalAmount!: number;

  @ApiProperty({ type: [String] })
  bookingIds!: string[];
}

export class FlightCancellationQuoteDto {
  @ApiProperty({ description: 'The outbound leg' })
  bookingId!: string;

  @ApiProperty({ type: [String] })
  bookingIds!: string[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: "The outbound flight's current departure",
  })
  departureTimeUtc!: Date;

  @ApiProperty({ example: 12 })
  daysRemaining!: number;

  @ApiProperty({ example: 50 })
  refundPercent!: number;

  @ApiProperty({ example: 15000, description: 'Cents, rounded down' })
  refundAmount!: number;

  @ApiProperty({ example: 30000, description: 'Paid for the whole trip' })
  totalPaid!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}

export class FlightBookingsPageDto {
  @ApiProperty({ type: [FlightBookingResponseDto] })
  data!: FlightBookingResponseDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class FlightBookingCancelledDto {
  @ApiProperty({ example: true })
  cancelled!: true;

  @ApiProperty({ example: 50 })
  refundPercent!: number;

  @ApiProperty({ example: 15000, description: 'Cents' })
  refundAmount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;

  @ApiProperty({
    type: FlightBookingRefundDto,
    nullable: true,
    description: 'Null for a pending booking or a 0% refund',
  })
  refund!: FlightBookingRefundDto | null;
}
