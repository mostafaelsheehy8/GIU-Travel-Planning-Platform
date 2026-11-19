import { ApiProperty } from '@nestjs/swagger';
import { FlightSearchPageDto } from '../flights/dto/flight-search-response.dto';
import { HotelSearchResultDto } from '../hotel-bookings/dto/search-hotels.dto';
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

/** ITN-25: the city group the hotels are for. */
export class HotelGroupView {
  @ApiProperty({ example: 1 })
  groupNumber!: number;

  @ApiProperty({ example: 'cairo', description: 'Official city id' })
  cityId!: string;

  @ApiProperty({ example: 'Cairo' })
  cityName!: string;

  @ApiProperty({ example: 1 })
  firstDayNumber!: number;

  @ApiProperty({ example: 3 })
  lastDayNumber!: number;
}

/**
 * ITN-25: what was actually searched. The stay comes from the group: check-in
 * is its first day and check-out the day after its last day (team decision:
 * shown so the client sees the dates the server worked out).
 */
export class ItineraryHotelSearchView {
  @ApiProperty({ type: HotelGroupView })
  group!: HotelGroupView;

  @ApiProperty({ example: '2026-12-20', description: "The group's first day" })
  checkIn!: string;

  @ApiProperty({
    example: '2026-12-23',
    description: "The day after the group's last day",
  })
  checkOut!: string;

  @ApiProperty({ example: 3, description: 'Nights in the stay' })
  nights!: number;

  @ApiProperty({ example: 2 })
  guests!: number;

  @ApiProperty({ example: 1 })
  rooms!: number;
}

/**
 * ITN-25: Member 5's hotel search page as it is
 * ({ data, page, pageSize, total, totalPages }), with what was searched.
 */
export class ItineraryHotelsView {
  @ApiProperty({ type: ItineraryHotelSearchView })
  search!: ItineraryHotelSearchView;

  @ApiProperty({
    type: [HotelSearchResultDto],
    description: 'Hotels with enough free rooms for the stay, cheapest first',
  })
  data!: HotelSearchResultDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}
