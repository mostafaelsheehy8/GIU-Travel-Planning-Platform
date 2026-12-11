import { Model, Types } from 'mongoose';
import { Flight } from '../src/flights/schemas/flight.schema';
import { loginAdmin } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
} from './flights/context';
import { cabinData, flightData } from './flights/fixtures';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DATE = '2026-12-01';
const RETURN_DATE = '2026-12-08';

describe('Flight search and details (FLT-11, FLT-12, FLT-15, FLT-17)', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;
  let flights: Model<Flight>;
  let numberCounter = 0;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    adminCookie = await loginAdmin(ctx);
    flights = ctx.connection.model<Flight>(Flight.name);
  });
  afterAll(() => ctx.close());
  beforeEach(async () => {
    jest.clearAllMocks();
    await flights.deleteMany({});
  });

  async function newFlight(
    airlineId: string,
    overrides: Record<string, unknown> = {},
  ) {
    return flights.create(
      flightData(new Types.ObjectId(airlineId), {
        flightNumber: `MS${500 + numberCounter++}`,
        departureLocalDate: DATE,
        ...overrides,
      }),
    );
  }

  const search = (query: Record<string, string | number>) =>
    ctx.http().get('/api/flights/search').query(query);
  const baseQuery = { from: 'CAI', to: 'DXB', date: DATE, adults: 1 };

  describe('GET /api/flights/search', () => {
    it('is open to guests and is not read as a flight id', async () => {
      const airline = await createAirline(ctx, adminCookie);
      const flight = await newFlight(airline.id);

      const res = await search(baseQuery).expect(200);

      expect(res.body).toEqual({
        outbound: {
          data: [
            expect.objectContaining({
              id: flight.id,
              airline: expect.objectContaining({ id: airline.id }),
              departure: expect.objectContaining({ timeZone: 'Africa/Cairo' }),
              lowestPrice: 15000,
              currency: 'EGP',
            }),
          ],
          page: 1,
          pageSize: 10,
          total: 1,
          totalPages: 1,
        },
      });
    });

    it("asks Member 3's port for seatsNeeded with the passenger counts", async () => {
      const airline = await createAirline(ctx, adminCookie);
      // 2 adults + 1 child = 3 seats with the fake; infants take no seat.
      await newFlight(airline.id, {
        cabins: [cabinData({ seatsBooked: 97, seatsAvailable: 3 })],
      });
      await newFlight(airline.id, {
        cabins: [cabinData({ seatsBooked: 98, seatsAvailable: 2 })],
      });

      const res = await search({
        ...baseQuery,
        adults: 2,
        children: 1,
        infants: 1,
      }).expect(200);

      expect(ctx.flightFakes.bookings.seatsNeeded).toHaveBeenCalledWith({
        adults: 2,
        children: 1,
        infants: 1,
      });
      expect(res.body.outbound.total).toBe(1);
      expect(res.body.outbound.data[0].cabins[0].seatsAvailable).toBe(3);
    });

    it('applies the filters and sort from the query string', async () => {
      const airline = await createAirline(ctx, adminCookie);
      await newFlight(airline.id, {
        cabins: [cabinData({ class: 'Business', price: 90000 })],
      });
      const cheap = await newFlight(airline.id, {
        cabins: [cabinData({ class: 'Business', price: 40000 })],
      });
      await newFlight(airline.id, { cabins: [cabinData({ price: 100 })] });

      const res = await search({
        ...baseQuery,
        cabinClass: 'Business',
        minPrice: 40000,
        maxPrice: 90000,
        sortBy: 'price',
        order: 'asc',
      }).expect(200);

      expect(res.body.outbound.data.map((f: { id: string }) => f.id)).toEqual([
        cheap.id,
        expect.any(String),
      ]);
      expect(res.body.outbound.total).toBe(2);
    });

    it('hides an inactive airline and returns data: [] with no match', async () => {
      const airline = await createAirline(ctx, adminCookie);
      await newFlight(airline.id);
      await ctx.connection
        .collection('airlines')
        .updateOne(
          { _id: new Types.ObjectId(airline.id) },
          { $set: { isActive: false } },
        );

      const res = await search(baseQuery).expect(200);

      expect(res.body.outbound).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    it('returns both legs when returnDate is set', async () => {
      const airline = await createAirline(ctx, adminCookie);
      const out = await newFlight(airline.id);
      const back = await newFlight(airline.id, {
        departureAirport: 'DXB',
        arrivalAirport: 'CAI',
        departureLocalDate: RETURN_DATE,
      });

      const res = await search({
        ...baseQuery,
        returnDate: RETURN_DATE,
      }).expect(200);

      expect(res.body.outbound.data.map((f: { id: string }) => f.id)).toEqual([
        out.id,
      ]);
      expect(res.body.return.data.map((f: { id: string }) => f.id)).toEqual([
        back.id,
      ]);
    });

    it('returns 400 when returnDate is before date (FLT-12a)', async () => {
      const res = await search({
        ...baseQuery,
        returnDate: '2026-11-30',
      }).expect(400);

      expect(res.body).toEqual({
        statusCode: 400,
        message: 'Validation failed',
        error: 'Bad Request',
        details: [
          {
            field: 'returnDate',
            messages: ['returnDate cannot be before date'],
          },
        ],
      });
    });

    it('accepts a returnDate on the same day as date (FLT-12a)', async () => {
      const airline = await createAirline(ctx, adminCookie);
      const back = await newFlight(airline.id, {
        departureAirport: 'DXB',
        arrivalAirport: 'CAI',
      });

      const res = await search({ ...baseQuery, returnDate: DATE }).expect(200);

      expect(res.body.return.data.map((f: { id: string }) => f.id)).toEqual([
        back.id,
      ]);
    });

    it('searches one way when returnDate is not sent (FLT-12a)', async () => {
      const airline = await createAirline(ctx, adminCookie);
      const out = await newFlight(airline.id);

      const res = await search(baseQuery).expect(200);

      expect(res.body.outbound.data.map((f: { id: string }) => f.id)).toEqual([
        out.id,
      ]);
      expect(res.body).not.toHaveProperty('return');
    });

    it('does not reject a past date', async () => {
      const res = await search({ ...baseQuery, date: '2020-01-01' }).expect(
        200,
      );

      expect(res.body.outbound.data).toEqual([]);
    });

    it('returns 400 when minPrice is greater than maxPrice', async () => {
      const res = await search({
        ...baseQuery,
        minPrice: 2,
        maxPrice: 1,
      }).expect(400);

      expect(res.body).toMatchObject({
        statusCode: 400,
        message: 'minPrice cannot be greater than maxPrice',
        error: 'Bad Request',
      });
    });

    it('returns 400 for an airport not in the list', async () => {
      const res = await search({ ...baseQuery, to: 'ZZZ' }).expect(400);

      expect(res.body.message).toBe('to ZZZ is not in the list of airports');
    });

    it('returns 400 with field details for invalid query fields', async () => {
      const res = await search({
        ...baseQuery,
        date: '2026-02-30',
        adults: 1,
        infants: 2,
        sortBy: 'airline',
        extra: 'x',
      }).expect(400);

      expect(res.body).toMatchObject({
        statusCode: 400,
        message: 'Validation failed',
        error: 'Bad Request',
      });
      expect(
        res.body.details.map((d: { field: string }) => d.field).sort(),
      ).toEqual(['date', 'extra', 'infants', 'sortBy']);
    });
  });

  describe('airline logo in search and details (GEN-08)', () => {
    it("returns the uploaded logo's URL as logoUrl in search and FLT-17", async () => {
      const airline = await createAirline(ctx, adminCookie);
      const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
      const upload = await ctx
        .http()
        .patch(`/api/airlines/${airline.id}`)
        .set('Cookie', cookie)
        .attach('logo', PNG, { filename: 'logo.png', contentType: 'image/png' })
        .expect(200);
      const logoUrl = upload.body.logoUrl as string;
      expect(logoUrl).toMatch(/^\/uploads\/airline-logos\/[0-9a-f-]{36}\.png$/);
      const flight = await newFlight(airline.id);

      const found = await search(baseQuery).expect(200);
      const details = await ctx
        .http()
        .get(`/api/flights/${flight.id}`)
        .expect(200);

      expect(found.body.outbound.data[0].airline).toEqual({
        id: airline.id,
        name: airline.name,
        code: airline.code,
        logoUrl,
      });
      expect(details.body.airline.logoUrl).toBe(logoUrl);
    });

    it('returns logoUrl null in search for an airline without a logo', async () => {
      const airline = await createAirline(ctx, adminCookie);
      await newFlight(airline.id);

      const res = await search(baseQuery).expect(200);

      expect(res.body.outbound.data[0].airline.logoUrl).toBeNull();
    });
  });

  describe('GET /api/flights/:id', () => {
    it('is open to guests and returns the FLT-17 details', async () => {
      const airline = await createAirline(ctx, adminCookie, {
        baggagePolicy: { extraBagPrice: 5000, maxExtraBagsPerPassenger: 2 },
      });
      const flight = await newFlight(airline.id, {
        cabins: [
          cabinData({ class: 'Economy' }),
          cabinData({
            class: 'Business',
            price: 80000,
            freeBagsPerPassenger: 2,
          }),
        ],
      });

      const res = await ctx.http().get(`/api/flights/${flight.id}`).expect(200);

      expect(res.body).toMatchObject({
        id: flight.id,
        airlineId: airline.id,
        flightNumber: flight.flightNumber,
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        departure: { timeZone: 'Africa/Cairo' },
        arrival: { timeZone: 'Asia/Dubai' },
        durationMinutes: 210,
        status: 'Scheduled',
        airline: {
          id: airline.id,
          name: airline.name,
          code: airline.code,
          logoUrl: null,
          isActive: true,
          baggagePolicy: {
            extraBagPrice: 5000,
            maxExtraBagsPerPassenger: 2,
            currency: 'EGP',
          },
          cancellationTiers: [],
        },
      });
      expect(res.body.cabins).toHaveLength(2);
      expect(res.body.cabins[1]).toMatchObject({
        class: 'Business',
        price: 80000,
        seatsAvailable: 100,
        freeBagsPerPassenger: 2,
        maxBagWeightKg: 23,
      });
    });

    it('returns 200 with isActive false for a deactivated airline', async () => {
      const airline = await createAirline(ctx, adminCookie);
      const flight = await newFlight(airline.id);
      await ctx.connection
        .collection('airlines')
        .updateOne(
          { _id: new Types.ObjectId(airline.id) },
          { $set: { isActive: false } },
        );

      const res = await ctx.http().get(`/api/flights/${flight.id}`).expect(200);

      expect(res.body.airline.isActive).toBe(false);
    });

    it.each(['Cancelled', 'Departed'])(
      'returns 200 for a %s flight with its status',
      async (status) => {
        const airline = await createAirline(ctx, adminCookie);
        const flight = await newFlight(airline.id, { status });

        const res = await ctx
          .http()
          .get(`/api/flights/${flight.id}`)
          .expect(200);

        expect(res.body.status).toBe(status);
      },
    );

    it('returns 404 for an unknown id and 400 for a malformed one', async () => {
      await ctx
        .http()
        .get(`/api/flights/${new Types.ObjectId().toString()}`)
        .expect(404);
      const res = await ctx.http().get('/api/flights/not-an-id').expect(400);

      expect(res.body.message).toBe('Invalid id');
    });
  });
});
