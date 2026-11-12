import { ApiProperty } from '@nestjs/swagger';
import { FlightSearchPageDto } from '../flights/dto/flight-search-response.dto';
import { CabinClass } from '../flights/flight.enums';
import { TRIP_TYPES, TripType } from './dto/lookups.dto';

/** ITN-26: an airport of the destination city. */
export class DestinationAirportView {
  @ApiProperty({ example: 'CAI' })
  iataCode!: string;

  @ApiProperty({ example: 'Cairo International Airport' })
  name!: string;
}

/** ITN-26: the city of the itinerary's first day, and every airport in it. */
export class FlightDestinationView {
  @ApiProperty({ example: 'cairo', description: 'Official city id' })
  cityId!: string;

  @ApiProperty({ example: 'Cairo' })
  name!: string;

  @ApiProperty({
    type: [DestinationAirportView],
    description:
      'Flights to any of these are listed. Empty if the city has no airport.',
  })
  airports!: DestinationAirportView[];
}

export class FlightPassengersView {
  @ApiProperty({ example: 1 })
  adults!: number;

  @ApiProperty({ example: 0 })
  children!: number;

  @ApiProperty({ example: 0 })
  infants!: number;
}

/**
 * ITN-26: what was actually searched. The server fills in the destination and
 * the default dates, so the client can show them (team decision).
 */
export class ItineraryFlightSearchView {
  @ApiProperty({ enum: TRIP_TYPES })
  tripType!: TripType;

  @ApiProperty({ example: 'LHR', description: 'The origin airport' })
  from!: string;

  @ApiProperty({ type: FlightDestinationView })
  destination!: FlightDestinationView;

  @ApiProperty({
    example: '2026-12-20',
    description: 'The outbound date used: yours, or the itinerary’s start date',
  })
  departureDate!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-24',
    description:
      'The return date used: yours, or the date of the itinerary’s last day. Null for a one-way trip.',
  })
  returnDate!: string | null;

  @ApiProperty({ type: FlightPassengersView })
  passengers!: FlightPassengersView;

  @ApiProperty({ enum: CabinClass, enumName: 'CabinClass', nullable: true })
  cabinClass!: CabinClass | null;
}

/**
 * ITN-26: Member 2's flight search result as it is ({ outbound, return? }),
 * with what was searched.
 */
export class ItineraryFlightsView {
  @ApiProperty({ type: ItineraryFlightSearchView })
  search!: ItineraryFlightSearchView;

  @ApiProperty({
    type: FlightSearchPageDto,
    description:
      'Flights from the origin to any airport of the destination city',
  })
  outbound!: FlightSearchPageDto;

  @ApiProperty({
    type: FlightSearchPageDto,
    required: false,
    description:
      'Round trip only: flights from any airport of the destination city back to the origin',
  })
  return?: FlightSearchPageDto;
}
