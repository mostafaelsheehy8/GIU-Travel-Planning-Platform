import { ApiProperty } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { PLATFORM_CURRENCY } from '../../common/currency';
import { Page } from '../../common/pagination';
import { toZonedTime } from '../flight-time';
import { AirlineDocument } from '../schemas/airline.schema';
import { Cabin, FlightDocument } from '../schemas/flight.schema';
import { AirlineResponseDto, toAirlineResponse } from './airline-response.dto';
import {
  CabinResponseDto,
  FlightResponseDto,
  toCabinResponse,
  toFlightResponse,
  ZonedTimeDto,
} from './flight-response.dto';

/** The airline as a search result shows it. Only active airlines appear in search. */
export class SearchAirlineDto {
  id!: string;
  name!: string;
  code!: string;

  /** The airline logo's URL (GEN-08), or null when no logo is set. */
  @ApiProperty({ type: String, nullable: true })
  logoUrl!: string | null;
}

/** FLT-11: one flight in a search result, with only its matching cabins. */
export class FlightSearchItemDto {
  id!: string;
  airline!: SearchAirlineDto;
  flightNumber!: string;

  @ApiProperty({ example: 'CAI' })
  departureAirport!: string;

  @ApiProperty({ example: 'DXB' })
  arrivalAirport!: string;

  departure!: ZonedTimeDto;
  arrival!: ZonedTimeDto;

  /** Arrival minus departure, in UTC. */
  durationMinutes!: number;

  /** The cheapest matching cabin's price, in USD cents (used by sortBy=price). */
  lowestPrice!: number;

  @ApiProperty({ enum: [PLATFORM_CURRENCY] })
  currency!: typeof PLATFORM_CURRENCY;

  /** Only cabins with enough seats that match cabinClass and the price range. */
  @ApiProperty({ type: [CabinResponseDto] })
  cabins!: CabinResponseDto[];
}

/** One leg of a search: Swagger's view of the shared Page<T> (GEN-05). */
export class FlightSearchPageDto implements Page<FlightSearchItemDto> {
  @ApiProperty({ type: [FlightSearchItemDto] })
  data!: FlightSearchItemDto[];
  page!: number;
  @ApiProperty({ example: 10 })
  pageSize!: number;
  total!: number;
  totalPages!: number;
}

export class FlightSearchResponseDto {
  outbound!: FlightSearchPageDto;

  /** Present only when returnDate was sent: flights from `to` back to `from` (FLT-12a). */
  @ApiProperty({ type: FlightSearchPageDto, required: false })
  return?: FlightSearchPageDto;
}

/** What the search aggregation returns for each flight. */
export interface SearchRow {
  _id: Types.ObjectId;
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departureTimeUtc: Date;
  arrivalTimeUtc: Date;
  departureTimeZone: string;
  arrivalTimeZone: string;
  durationMinutes: number;
  lowestPrice: number;
  cabins: Cabin[];
  airline: {
    _id: Types.ObjectId;
    name: string;
    code: string;
    logo?: { url: string };
  };
}

export function toSearchItem(row: SearchRow): FlightSearchItemDto {
  return {
    id: row._id.toString(),
    airline: {
      id: row.airline._id.toString(),
      name: row.airline.name,
      code: row.airline.code,
      logoUrl: row.airline.logo?.url ?? null,
    },
    flightNumber: row.flightNumber,
    departureAirport: row.departureAirport,
    arrivalAirport: row.arrivalAirport,
    departure: toZonedTime(row.departureTimeUtc, row.departureTimeZone),
    arrival: toZonedTime(row.arrivalTimeUtc, row.arrivalTimeZone),
    durationMinutes: row.durationMinutes,
    lowestPrice: row.lowestPrice,
    currency: PLATFORM_CURRENCY,
    cabins: row.cabins.map(toCabinResponse),
  };
}

/**
 * FLT-17: the flight with its airline, including isActive, the logo URL, the
 * extra-bag policy (FLT-08) and the cancellation tiers (FLT-09).
 */
export class FlightDetailsResponseDto extends FlightResponseDto {
  /** isActive is false when the airline is deactivated: the flight shows but cannot be booked. */
  airline!: AirlineResponseDto;
}

export function toFlightDetails(
  flight: FlightDocument,
  airline: AirlineDocument,
): FlightDetailsResponseDto {
  return {
    ...toFlightResponse(flight),
    airline: toAirlineResponse(airline),
  };
}
