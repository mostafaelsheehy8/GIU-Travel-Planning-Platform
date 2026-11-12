import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { SearchFlightsDto } from '../flights/dto/search-flights.dto';
import { FlightsService } from '../flights/flights.service';
import {
  ItineraryFlightQuery,
  ItineraryFlightSearch,
} from './itineraries.ports';

/**
 * ITN-26 over the real flight search (agreed with Members 2 and 3):
 * - Member 2's `FlightsService.searchFlights(dto, seatsNeeded, { toAirports })`
 *   searches from `dto.from` to any of the airports in one query, so sorting
 *   and paging are right across all of them; the return leg leaves from any
 *   of them. With `toAirports`, `dto.to` is ignored; it is filled only because
 *   the DTO has the field. An empty list finds nothing.
 * - Member 3's `FlightBookingsService.seatsNeeded` owns the seat rule
 *   (adults and children take a seat, infants do not), so it stays in one place.
 * Sorting and the price filter (FLT-15) are left at Member 2's defaults.
 */
export function createFlightSearch(
  flights: Pick<FlightsService, 'searchFlights'>,
  bookings: Pick<FlightBookingsService, 'seatsNeeded'>,
): ItineraryFlightSearch {
  return {
    search(query: ItineraryFlightQuery) {
      const dto = Object.assign(new SearchFlightsDto(), {
        from: query.from,
        to: query.toAirports[0] ?? query.from,
        date: query.date,
        returnDate: query.returnDate,
        adults: query.adults,
        children: query.children,
        infants: query.infants,
        cabinClass: query.cabinClass,
        page: query.page,
      });
      const seatsNeeded = bookings.seatsNeeded({
        adults: query.adults,
        children: query.children,
        infants: query.infants,
      });
      return flights.searchFlights(dto, seatsNeeded, {
        toAirports: query.toAirports,
      });
    },
  };
}
