import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const ITINERARIES = '/api/itineraries';

interface Detail {
  field: string;
  messages: string[];
}
interface DayBody {
  id: string;
  dayNumber: number;
  cityId: string;
}
const fieldsOf = (body: { details: Detail[] }) =>
  body.details.map((detail) => detail.field);

describe('Itineraries: flights lookup (ITN-26)', () => {
  let ctx: ItinerariesTestContext;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
  }, 120_000);

  afterAll(() => ctx.close());

  beforeEach(() => {
    ctx.itineraryFakes.flights.search.mockClear();
  });

  const searchMock = () => ctx.itineraryFakes.flights.search;
  const lastCall = () => searchMock().mock.calls[0][0];

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }

  /** A new user with an itinerary that has one day per city given. */
  async function newItinerary(
    cityIds: string[] = ['london', 'cairo', 'dubai'],
    startDate = '2026-12-30',
  ) {
    const { cookie } = await newUser();
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', cookie)
      .send({ title: 'Winter trip', countryCodes: ['EG'], startDate })
      .expect(201);
    const id = created.body.id as string;
    let days: DayBody[] = [];
    for (const cityId of cityIds) {
      const res = await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days`)
        .set('Cookie', cookie)
        .send({ cityId })
        .expect(201);
      days = res.body.days;
    }
    return { cookie, id, dayIds: days.map((day) => day.id) };
  }

  const getFlights = (
    cookie: string,
    id: string,
    query: Record<string, string | number>,
    status = 200,
  ) =>
    ctx
      .http()
      .get(`${ITINERARIES}/${id}/flights`)
      .set('Cookie', cookie)
      .query(query)
      .expect(status);

  describe('trip types', () => {
    it('one way: no return date, no return page', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
      });
      expect(res.body.search.tripType).toBe('one_way');
      expect(res.body.search.returnDate).toBeNull();
      expect(res.body).not.toHaveProperty('return');
      expect(res.body).toHaveProperty('outbound');
      expect(searchMock()).toHaveBeenCalledTimes(1);
      expect(lastCall().returnDate).toBeUndefined();
    });

    it('round trip: the response has a return page', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'round_trip',
      });
      expect(res.body.search.tripType).toBe('round_trip');
      expect(res.body).toHaveProperty('return');
      expect(res.body).toHaveProperty('outbound');
    });
  });

  describe('dates', () => {
    it('default to the start date and the last day across a year end', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'round_trip',
      });
      expect(res.body.search.departureDate).toBe('2026-12-30');
      expect(res.body.search.returnDate).toBe('2027-01-01');
      expect(lastCall().date).toBe('2026-12-30');
      expect(lastCall().returnDate).toBe('2027-01-01');
    });

    it('one way uses the start date and sends no return date', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
      });
      expect(res.body.search.departureDate).toBe('2026-12-30');
      expect(lastCall().date).toBe('2026-12-30');
    });

    it('sent dates override the defaults', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'round_trip',
        departureDate: '2027-02-10',
        returnDate: '2027-02-20',
      });
      expect(res.body.search.departureDate).toBe('2027-02-10');
      expect(res.body.search.returnDate).toBe('2027-02-20');
      expect(lastCall().date).toBe('2027-02-10');
      expect(lastCall().returnDate).toBe('2027-02-20');
    });

    it('allows a return on the same day as the departure', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'round_trip',
        departureDate: '2027-02-10',
        returnDate: '2027-02-10',
      });
      expect(res.body.search.returnDate).toBe('2027-02-10');
    });

    it('a past start date searches that date and finds nothing (like FLT-11)', async () => {
      const { cookie, id } = await newItinerary(
        ['london', 'cairo'],
        '2020-01-01',
      );
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
      });
      expect(res.body.search.departureDate).toBe('2020-01-01');
      expect(res.body.outbound.data).toEqual([]);
      expect(lastCall().date).toBe('2020-01-01');
    });
  });

  describe('destination', () => {
    it('is every airport in the city of day 1', async () => {
      const { cookie, id } = await newItinerary(['london', 'cairo', 'dubai']);
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
      });
      expect(lastCall().toAirports).toEqual(['LGW', 'LHR']);
      expect(res.body.search.destination).toEqual({
        cityId: 'london',
        name: 'London',
        airports: [
          { iataCode: 'LGW', name: 'Gatwick Airport' },
          { iataCode: 'LHR', name: 'Heathrow Airport' },
        ],
      });
    });

    it('changes when another day is moved to position 1', async () => {
      const { cookie, id, dayIds } = await newItinerary([
        'london',
        'cairo',
        'dubai',
      ]);
      await ctx
        .http()
        .patch(`${ITINERARIES}/${id}/days/reorder`)
        .set('Cookie', cookie)
        .send({ dayId: dayIds[2], position: 1 })
        .expect(200);
      const res = await getFlights(cookie, id, {
        from: 'LHR',
        tripType: 'one_way',
      });
      expect(lastCall().toAirports).toEqual(['DXB']);
      expect(res.body.search.destination.cityId).toBe('dubai');
      expect(res.body.search.destination.name).toBe('Dubai');
    });

    it('a first-day city with no airport gives an empty result, not an error', async () => {
      const { cookie, id } = await newItinerary(['paris', 'cairo']);
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
      });
      expect(res.body.search.destination.airports).toEqual([]);
      expect(lastCall().toAirports).toEqual([]);
      expect(res.body.outbound.data).toEqual([]);
    });
  });

  describe('passengers, cabin class and paging', () => {
    it('defaults to 1 adult, no children, no infants, no cabin class', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
      });
      expect(res.body.search.passengers).toEqual({
        adults: 1,
        children: 0,
        infants: 0,
      });
      expect(res.body.search.cabinClass).toBeNull();
      expect(lastCall().adults).toBe(1);
      expect(lastCall().page).toBe(1);
    });

    it('passes sent passengers, cabin class and page to the search', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
        adults: 3,
        children: 2,
        infants: 1,
        cabinClass: 'Business',
        page: 2,
      });
      expect(res.body.search.passengers).toEqual({
        adults: 3,
        children: 2,
        infants: 1,
      });
      expect(res.body.search.cabinClass).toBe('Business');
      expect(lastCall()).toEqual(
        expect.objectContaining({
          adults: 3,
          children: 2,
          infants: 1,
          cabinClass: 'Business',
          page: 2,
        }),
      );
    });

    it('allows as many infants as adults', async () => {
      const { cookie, id } = await newItinerary();
      await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
        adults: 2,
        infants: 2,
      });
    });
  });

  describe('origin and results', () => {
    it('uppercases and trims the origin code', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, {
        from: ' lhr ',
        tripType: 'one_way',
      });
      expect(lastCall().from).toBe('LHR');
      expect(res.body.search.from).toBe('LHR');
    });

    it('passes the flight search result through unchanged', async () => {
      const { cookie, id } = await newItinerary();
      const outbound = {
        data: [{ id: 'f1' }],
        page: 1,
        pageSize: 10,
        total: 1,
        totalPages: 1,
      };
      searchMock().mockResolvedValueOnce({ outbound } as never);
      const res = await getFlights(cookie, id, {
        from: 'CAI',
        tripType: 'one_way',
      });
      expect(res.body.outbound).toEqual(outbound);
      expect(res.body).not.toHaveProperty('return');
    });
  });

  describe('errors', () => {
    const validationCases: [string, Record<string, string | number>, string][] =
      [
        ['missing tripType', { from: 'CAI' }, 'tripType'],
        ['unknown tripType', { from: 'CAI', tripType: 'return' }, 'tripType'],
        ['missing from', { tripType: 'one_way' }, 'from'],
        ['from too long', { from: 'LONDON', tripType: 'one_way' }, 'from'],
        ['from not letters', { from: '12', tripType: 'one_way' }, 'from'],
        [
          'returnDate on a one-way trip',
          { from: 'CAI', tripType: 'one_way', returnDate: '2027-01-02' },
          'returnDate',
        ],
        [
          'returnDate before departureDate',
          {
            from: 'CAI',
            tripType: 'round_trip',
            departureDate: '2027-01-10',
            returnDate: '2027-01-09',
          },
          'returnDate',
        ],
        [
          'returnDate before the default departure date',
          {
            from: 'CAI',
            tripType: 'round_trip',
            returnDate: '2026-12-29',
          },
          'returnDate',
        ],
        [
          'impossible departureDate',
          { from: 'CAI', tripType: 'one_way', departureDate: '2026-02-30' },
          'departureDate',
        ],
        [
          'wrongly formatted returnDate',
          { from: 'CAI', tripType: 'round_trip', returnDate: '20/12/2026' },
          'returnDate',
        ],
        ['adults 0', { from: 'CAI', tripType: 'one_way', adults: 0 }, 'adults'],
        [
          'negative children',
          { from: 'CAI', tripType: 'one_way', children: -1 },
          'children',
        ],
        [
          'more infants than adults',
          { from: 'CAI', tripType: 'one_way', infants: 3, adults: 2 },
          'infants',
        ],
        [
          'unknown cabinClass',
          { from: 'CAI', tripType: 'one_way', cabinClass: 'Luxury' },
          'cabinClass',
        ],
        ['page 0', { from: 'CAI', tripType: 'one_way', page: 0 }, 'page'],
        [
          'unknown parameter',
          { from: 'CAI', tripType: 'one_way', sortBy: 'price' },
          'sortBy',
        ],
      ];

    it.each(validationCases)('400 for %s', async (_name, query, field) => {
      const { cookie, id } = await newItinerary();
      const res = await getFlights(cookie, id, query, 400);
      expect(fieldsOf(res.body)).toContain(field);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('400 for an itinerary with no days', async () => {
      const { cookie, id } = await newItinerary([]);
      await getFlights(cookie, id, { from: 'CAI', tripType: 'one_way' }, 400);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('400 for a malformed itinerary id', async () => {
      const { cookie } = await newUser();
      await getFlights(
        cookie,
        'not-an-id',
        { from: 'CAI', tripType: 'one_way' },
        400,
      );
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('404 for an unknown itinerary id', async () => {
      const { cookie } = await newUser();
      await getFlights(
        cookie,
        '507f1f77bcf86cd799439011',
        { from: 'CAI', tripType: 'one_way' },
        404,
      );
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it("403 for another user's itinerary", async () => {
      const { id } = await newItinerary();
      const other = await newUser();
      await getFlights(
        other.cookie,
        id,
        { from: 'CAI', tripType: 'one_way' },
        403,
      );
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it("403 for an admin on someone's itinerary", async () => {
      const { id } = await newItinerary();
      const admin = await loginAdmin(ctx);
      await getFlights(admin, id, { from: 'CAI', tripType: 'one_way' }, 403);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('401 without a login', async () => {
      const { id } = await newItinerary();
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}/flights`)
        .query({ from: 'CAI', tripType: 'one_way' })
        .expect(401);
      expect(searchMock()).not.toHaveBeenCalled();
    });
  });
});
