import { SearchFlightsDto } from '../flights/dto/search-flights.dto';
import { CabinClass, FlightSortBy, SortOrder } from '../flights/flight.enums';
import { createFlightSearch } from './flight-search.adapter';

const RESULT = {
  outbound: { data: [], page: 1, pageSize: 10, total: 0, totalPages: 0 },
};

describe('flight search adapter (ITN-26)', () => {
  const flights = { searchFlights: jest.fn() };
  const bookings = { seatsNeeded: jest.fn() };
  const search = createFlightSearch(flights, bookings);

  beforeEach(() => {
    flights.searchFlights.mockReset().mockResolvedValue(RESULT);
    bookings.seatsNeeded.mockReset().mockReturnValue(3);
  });

  const query = {
    from: 'LHR',
    toAirports: ['CAI', 'SPX'],
    date: '2026-12-20',
    returnDate: '2026-12-24',
    adults: 2,
    children: 1,
    infants: 1,
    cabinClass: CabinClass.BUSINESS,
    page: 2,
  };

  it('searches to every airport of the city through toAirports', async () => {
    const result = await search.search(query);

    const [, , options] = flights.searchFlights.mock.calls[0];
    expect(options).toEqual({ toAirports: ['CAI', 'SPX'] });
    expect(result).toBe(RESULT);
  });

  it('passes the origin, dates, passengers, cabin class and page in Member 2’s DTO', async () => {
    await search.search(query);

    const [dto] = flights.searchFlights.mock.calls[0];
    expect(dto).toBeInstanceOf(SearchFlightsDto);
    expect(dto).toMatchObject({
      from: 'LHR',
      date: '2026-12-20',
      returnDate: '2026-12-24',
      adults: 2,
      children: 1,
      infants: 1,
      cabinClass: CabinClass.BUSINESS,
      page: 2,
    });
  });

  it('leaves sorting at Member 2’s defaults and sends no price filter (team decision)', async () => {
    await search.search(query);

    const [dto] = flights.searchFlights.mock.calls[0];
    expect(dto.sortBy).toBe(FlightSortBy.DEPARTURE);
    expect(dto.order).toBe(SortOrder.ASC);
    expect(dto.minPrice).toBeUndefined();
    expect(dto.maxPrice).toBeUndefined();
  });

  it('takes the seats needed from Member 3’s rule', async () => {
    await search.search(query);

    expect(bookings.seatsNeeded).toHaveBeenCalledWith({
      adults: 2,
      children: 1,
      infants: 1,
    });
    expect(flights.searchFlights.mock.calls[0][1]).toBe(3);
  });

  it('sends no return date for a one-way trip', async () => {
    await search.search({ ...query, returnDate: undefined });

    expect(flights.searchFlights.mock.calls[0][0].returnDate).toBeUndefined();
  });

  it('still searches when the city has no airport, with an empty list', async () => {
    await search.search({ ...query, toAirports: [] });

    const [dto, , options] = flights.searchFlights.mock.calls[0];
    expect(options).toEqual({ toAirports: [] });
    // `to` is ignored by the search when toAirports is given.
    expect(typeof dto.to).toBe('string');
  });
});
