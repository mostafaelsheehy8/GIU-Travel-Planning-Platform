import { ApiProperty } from '@nestjs/swagger';
import { CabinClass, FlightStatus } from '../flight.enums';
import { toZonedTime } from '../flight-time';
import { Cabin, FlightDocument } from '../schemas/flight.schema';
import { PLATFORM_CURRENCY } from './airline-response.dto';

/** GEN-06: every flight time, in UTC and at the airport. */
export class ZonedTimeDto {
  @ApiProperty({ example: '2026-12-01T08:00:00.000Z' })
  utc!: string;

  /** Wall-clock time at the airport; clients show it as it is. */
  @ApiProperty({ example: '2026-12-01T10:00:00' })
  local!: string;

  /** The airport's IANA time zone. */
  @ApiProperty({ example: 'Africa/Cairo' })
  timeZone!: string;
}

export class CabinResponseDto {
  id!: string;

  @ApiProperty({ enum: CabinClass, enumName: 'CabinClass' })
  class!: CabinClass;

  totalSeats!: number;

  /** totalSeats minus the seats booked or held. */
  seatsAvailable!: number;

  /** Per seat, in USD cents. */
  price!: number;

  @ApiProperty({ enum: [PLATFORM_CURRENCY] })
  currency!: typeof PLATFORM_CURRENCY;

  freeBagsPerPassenger!: number;

  /** Per bag, also the limit for each extra bag (FLT-08). */
  maxBagWeightKg!: number;
}

export class FlightResponseDto {
  id!: string;
  airlineId!: string;
  flightNumber!: string;

  @ApiProperty({ example: 'CAI' })
  departureAirport!: string;

  @ApiProperty({ example: 'DXB' })
  arrivalAirport!: string;

  departure!: ZonedTimeDto;
  arrival!: ZonedTimeDto;

  /** The departure date at the departure airport, YYYY-MM-DD. */
  @ApiProperty({ example: '2026-12-01' })
  departureLocalDate!: string;

  /** Arrival minus departure, in UTC. */
  durationMinutes!: number;

  @ApiProperty({ enum: FlightStatus, enumName: 'FlightStatus' })
  status!: FlightStatus;

  @ApiProperty({ type: [CabinResponseDto] })
  cabins!: CabinResponseDto[];
}

/** FLT-06: the cancelled flight and how many bookings this call cancelled. */
export class CancelFlightResponseDto extends FlightResponseDto {
  /** When the flight was first cancelled; a retry keeps the original time. */
  cancelledAt!: ZonedTimeDto;

  /** Bookings cancelled by this call (a retry counts only the remaining ones). */
  cancelledCount!: number;
}

export function toCabinResponse(cabin: Cabin): CabinResponseDto {
  return {
    id: cabin._id.toString(),
    class: cabin.class,
    totalSeats: cabin.totalSeats,
    seatsAvailable: cabin.seatsAvailable,
    price: cabin.price,
    currency: PLATFORM_CURRENCY,
    freeBagsPerPassenger: cabin.freeBagsPerPassenger,
    maxBagWeightKg: cabin.maxBagWeightKg,
  };
}

export function toFlightResponse(flight: FlightDocument): FlightResponseDto {
  return {
    id: flight.id as string,
    airlineId: flight.airlineId.toString(),
    flightNumber: flight.flightNumber,
    departureAirport: flight.departureAirport,
    arrivalAirport: flight.arrivalAirport,
    departure: toZonedTime(flight.departureTimeUtc, flight.departureTimeZone),
    arrival: toZonedTime(flight.arrivalTimeUtc, flight.arrivalTimeZone),
    departureLocalDate: flight.departureLocalDate,
    durationMinutes: flight.durationMinutes,
    status: flight.status,
    cabins: flight.cabins.map(toCabinResponse),
  };
}

export function toCancelFlightResponse(
  flight: FlightDocument,
  cancelledCount: number,
): CancelFlightResponseDto {
  return {
    ...toFlightResponse(flight),
    // Shown at the departure airport, like the other flight times (GEN-06).
    cancelledAt: toZonedTime(flight.cancelledAt!, flight.departureTimeZone),
    cancelledCount,
  };
}
