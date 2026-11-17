import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/decorators';
import { ItineraryFlightsQueryDto } from './dto/lookups.dto';
import {
  FLIGHT_SEARCH,
  ItineraryFlightSearch,
  REFERENCE_LOOKUP,
  ReferenceLookup,
} from './itineraries.ports';
import { ItinerariesService } from './itineraries.service';
import { fieldError } from './itinerary-errors';
import { ItineraryFlightsView } from './lookups.views';

/**
 * ITN-26 (and ITN-25, added with it): looking up flights and hotels from an
 * itinerary. These only search; booking stays with Members 3 and 5. Only the
 * itinerary's owner may use them (team decision).
 */
@Injectable()
export class ItineraryLookupsService {
  constructor(
    private readonly itineraries: ItinerariesService,
    @Inject(REFERENCE_LOOKUP) private readonly reference: ReferenceLookup,
    @Inject(FLIGHT_SEARCH) private readonly flightSearch: ItineraryFlightSearch,
  ) {}

  /**
   * ITN-26: one-way or round-trip flights from the chosen origin airport to
   * any airport in the city of the itinerary's first day, reusing FLT-11 and
   * FLT-12.
   * - The outbound date defaults to the start date (day 1's date) and the
   *   return date to the last day's date.
   * - A return date is only for a round trip, and cannot be before the
   *   outbound date; the same day is allowed (a one-day itinerary).
   * - A city with no airport finds nothing, as the flight search does for an
   *   empty list of airports.
   */
  async flights(
    user: AuthenticatedUser,
    itineraryId: string,
    query: ItineraryFlightsQueryDto,
  ): Promise<ItineraryFlightsView> {
    const { days } = await this.itineraries.getOwnedSchedule(user, itineraryId);
    if (days.length === 0) {
      throw new BadRequestException(
        'The itinerary has no days yet, so it has no first-day city to fly to',
      );
    }
    const firstDay = days[0];
    const lastDay = days[days.length - 1];

    const roundTrip = query.tripType === 'round_trip';
    if (!roundTrip && query.returnDate !== undefined) {
      throw fieldError(
        'returnDate',
        'returnDate can only be sent with tripType round_trip',
      );
    }
    const departureDate = query.departureDate ?? firstDay.date;
    const returnDate = roundTrip
      ? (query.returnDate ?? lastDay.date)
      : undefined;
    // YYYY-MM-DD dates compare correctly as text.
    if (returnDate !== undefined && returnDate < departureDate) {
      throw fieldError(
        'returnDate',
        `returnDate (${returnDate}) cannot be before departureDate (${departureDate})`,
      );
    }
    const infants = query.infants ?? 0;
    if (infants > query.adults) {
      throw fieldError('infants', 'infants cannot be more than adults');
    }

    const [city, airports] = await Promise.all([
      this.reference.findCity(firstDay.cityId),
      this.reference.findAirportsByCity(firstDay.cityId),
    ]);
    const result = await this.flightSearch.search({
      from: query.from,
      toAirports: airports.map((airport) => airport.iataCode),
      date: departureDate,
      returnDate,
      adults: query.adults,
      children: query.children,
      infants: query.infants,
      cabinClass: query.cabinClass,
      page: query.page,
    });

    return {
      search: {
        tripType: query.tripType,
        from: query.from,
        destination: {
          cityId: firstDay.cityId,
          name: city?.name ?? firstDay.cityId,
          airports: airports.map(({ iataCode, name }) => ({ iataCode, name })),
        },
        departureDate,
        returnDate: returnDate ?? null,
        passengers: {
          adults: query.adults,
          children: query.children ?? 0,
          infants,
        },
        cabinClass: query.cabinClass ?? null,
      },
      outbound: result.outbound,
      ...(result.return !== undefined && { return: result.return }),
    };
  }
}
