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

export class FlightBookingResponseDto {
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

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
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
}
