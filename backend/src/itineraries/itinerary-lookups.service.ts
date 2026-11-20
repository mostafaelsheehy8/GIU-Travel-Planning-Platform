import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/decorators';
import { todayInPlatformZone } from '../common/time';
import { HotelSearchService } from '../hotel-bookings/hotel-search.service';
import {
  ItineraryFlightsQueryDto,
  ItineraryHotelsQueryDto,
} from './dto/lookups.dto';
import {
  FLIGHT_SEARCH,
  ItineraryFlightSearch,
  REFERENCE_LOOKUP,
  ReferenceLookup,
} from './itineraries.ports';
import { ItinerariesService } from './itineraries.service';
import { checkOutDate } from './itinerary-days';
import { fieldError } from './itinerary-errors';
import { ItineraryFlightsView, ItineraryHotelsView } from './lookups.views';

/**
 * ITN-25 and ITN-26: looking up hotels and flights from an itinerary. These
 * only search; booking stays with Members 3 and 5. Only the itinerary's owner
 * may use them (team decision).
 */
@Injectable()
export class ItineraryLookupsService {
  constructor(
    private readonly itineraries: ItinerariesService,
    @Inject(REFERENCE_LOOKUP) private readonly reference: ReferenceLookup,
    @Inject(FLIGHT_SEARCH) private readonly flightSearch: ItineraryFlightSearch,
    private readonly hotelSearch: HotelSearchService,
  ) {}

  /**
   * ITN-25: hotels for one city group, reusing Member 5's hotel search
   * (HTL-11) as it is. Check-in is the group's first day and check-out the
   * day after its last day. Team decisions:
   * - the group is picked by its number; an unknown one is a 400 on `group`;
   * - a group whose check-in is before today (Cairo date, the same rule as
   *   the hotel search) is a 400 on `group`, checked here so the error points
   *   at what the user sent, not at the search's `checkIn`;
   * - only the base inputs are passed: city, dates, guests, rooms and page.
   */
  async hotels(
    user: AuthenticatedUser,
    itineraryId: string,
    query: ItineraryHotelsQueryDto,
    now: Date = new Date(),
  ): Promise<ItineraryHotelsView> {
    const { groups } = await this.itineraries.getOwnedSchedule(
      user,
      itineraryId,
    );
    if (groups.length === 0) {
      throw new BadRequestException(
        'The itinerary has no days yet, so it has no city groups',
      );
    }
    const group = groups.find((g) => g.groupNumber === query.group);
    if (!group) {
      throw fieldError(
        'group',
        `group must be between 1 and ${groups.length}, the number of city groups`,
      );
    }

    const checkIn = group.startDate;
    const checkOut = checkOutDate(group);
    // YYYY-MM-DD dates compare correctly as text.
    if (checkIn < todayInPlatformZone(now)) {
      throw fieldError(
        'group',
        `group ${group.groupNumber} starts on ${checkIn}, which is in the past`,
      );
    }

    const [city, page] = await Promise.all([
      this.reference.findCity(group.cityId),
      this.hotelSearch.search(
        {
          cityId: group.cityId,
          checkIn,
          checkOut,
          guests: query.guests,
          rooms: query.rooms,
          page: query.page,
        },
        now,
      ),
    ]);

    return {
      search: {
        group: {
          groupNumber: group.groupNumber,
          cityId: group.cityId,
          cityName: city?.name ?? group.cityId,
          firstDayNumber: group.firstDayNumber,
          lastDayNumber: group.lastDayNumber,
        },
        checkIn,
        checkOut,
        nights: group.dayCount,
        guests: query.guests,
        rooms: query.rooms,
      },
      ...page,
    };
  }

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
        query.returnDate !== undefined
          ? `returnDate (${returnDate}) cannot be before departureDate (${departureDate})`
          : // The user did not send it, so say where the date came from.
            `No returnDate was sent, so the return date is the itinerary's last day (${returnDate}), which is before departureDate (${departureDate}); send a returnDate`,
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
