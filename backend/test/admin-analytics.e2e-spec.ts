import { Types } from 'mongoose';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const URL = '/api/admin/analytics/providers';

/**
 * BON-01 (bonus): bookings and revenue per provider over a period, through the
 * real ACC-17 booking sources (no fakes). Bookings are inserted straight into
 * Member 3's and Member 5's collections, as in the ACC-17 tests: this checks
 * Member 1's analytics, not the booking flows. Each test uses its own month in
 * 2031, so the tests do not see each other's bookings.
 */
describe('Admin analytics per provider (BON-01)', () => {
  let ctx: TestContext;
  let adminCookie: string;
  let userId: string;
  let codes = 0;

  beforeAll(async () => {
    ctx = await createTestContext({ useFakes: false });
    adminCookie = await loginAdmin(ctx);
    userId = (await registerUser(ctx)).id;
  });
  afterAll(() => ctx.close());

  const get = (query: string) =>
    ctx.http().get(`${URL}?${query}`).set('Cookie', adminCookie);

  const createAirline = async (name: string): Promise<string> => {
    codes += 1;
    const res = await ctx
      .http()
      .post('/api/airlines')
      .set('Cookie', adminCookie)
      .send({ name, code: `B${String.fromCharCode(64 + codes)}${codes % 10}` })
      .expect(201);
    return res.body.id as string;
  };

  /** A hotel document with only what the name lookup reads. */
  const insertHotel = async (name: string): Promise<string> => {
    const { insertedId } = await ctx.connection
      .collection('hotels')
      .insertOne({ name, isActive: true });
    return insertedId.toString();
  };

  const insertFlight = (fields: {
    providerId: string;
    status: string;
    start: string;
    totalAmount: number;
    roundTripGroupId?: string;
  }) => {
    const start = new Date(fields.start);
    return ctx.connection.collection('flightbookings').insertOne({
      userId: new Types.ObjectId(userId),
      providerId: fields.providerId,
      status: fields.status,
      reference: fields.status === 'Confirmed' ? 'FLT-REF' : null,
      totalAmount: fields.totalAmount,
      currency: 'USD',
      holdExpiresAt: start,
      passengers: [],
      segments: [],
      datesStart: start,
      datesEnd: new Date(start.getTime() + 3 * 60 * 60 * 1000),
      roundTripGroupId: fields.roundTripGroupId ?? null,
      policySnapshots: [],
    });
  };

  const insertStay = (fields: {
    hotelId: string;
    status: string;
    checkIn: string;
    totalAmount: number;
  }) =>
    ctx.connection.collection('hotelreservations').insertOne({
      userId: new Types.ObjectId(userId),
      hotelId: new Types.ObjectId(fields.hotelId),
      hotelName: 'Name When Booked',
      status: fields.status,
      reference: null,
      checkIn: fields.checkIn,
      checkOut: fields.checkIn,
      totalAmount: fields.totalAmount,
      holdExpiresAt: new Date(),
      rooms: [],
    });

  it('counts paid bookings per provider, revenue from Confirmed and Completed, best first', async () => {
    const airlineId = await createAirline('Analytics Air');
    const hotelId = await insertHotel('Analytics Hotel');
    for (const [status, totalAmount] of [
      ['Confirmed', 30000],
      ['Completed', 20000],
      ['Cancelled', 50000],
      ['Pending Payment', 10000],
      ['Expired', 5000],
    ] as const) {
      await insertFlight({
        providerId: airlineId,
        status,
        start: '2031-01-10T08:00:00Z',
        totalAmount,
      });
    }
    await insertStay({
      hotelId,
      status: 'Confirmed',
      checkIn: '2031-01-12',
      totalAmount: 100000,
    });

    const res = await get('from=2031-01-01&to=2031-01-31').expect(200);

    expect(res.body.totals).toEqual({
      bookings: 4,
      confirmed: 2,
      completed: 1,
      cancelled: 1,
      revenue: 150000,
      currency: 'USD',
    });
    expect(res.body.providers).toMatchObject({
      page: 1,
      pageSize: 10,
      total: 2,
      totalPages: 1,
    });
    expect(res.body.providers.data).toEqual([
      {
        provider: { type: 'hotel', id: hotelId, name: 'Analytics Hotel' },
        bookings: 1,
        confirmed: 1,
        completed: 0,
        cancelled: 0,
        revenue: 100000,
      },
      {
        provider: { type: 'flight', id: airlineId, name: 'Analytics Air' },
        bookings: 3,
        confirmed: 1,
        completed: 1,
        cancelled: 1,
        revenue: 50000,
      },
    ]);
  });

  it('counts a round trip once, with both legs in its revenue', async () => {
    const airlineId = await createAirline('Round Trip Air');
    await insertFlight({
      providerId: airlineId,
      status: 'Confirmed',
      start: '2031-02-05T08:00:00Z',
      totalAmount: 20000,
      roundTripGroupId: 'analytics-trip',
    });
    await insertFlight({
      providerId: airlineId,
      status: 'Confirmed',
      start: '2031-02-12T08:00:00Z',
      totalAmount: 25000,
      roundTripGroupId: 'analytics-trip',
    });

    const res = await get('from=2031-02-01&to=2031-02-28').expect(200);

    expect(res.body.providers.data).toEqual([
      expect.objectContaining({ bookings: 1, confirmed: 1, revenue: 45000 }),
    ]);
  });

  it('uses the booking start date; from and to are inclusive and a date-only to covers that day', async () => {
    const airlineId = await createAirline('Period Air');
    const hotelId = await insertHotel('Period Hotel');
    // In: the last evening of the period, and a stay on its first day.
    await insertFlight({
      providerId: airlineId,
      status: 'Confirmed',
      start: '2031-03-10T20:00:00Z',
      totalAmount: 1000,
    });
    await insertStay({
      hotelId,
      status: 'Confirmed',
      checkIn: '2031-03-01',
      totalAmount: 2000,
    });
    // Out: the day after and the day before.
    await insertFlight({
      providerId: airlineId,
      status: 'Confirmed',
      start: '2031-03-11T00:30:00Z',
      totalAmount: 4000,
    });
    await insertStay({
      hotelId,
      status: 'Confirmed',
      checkIn: '2031-02-28',
      totalAmount: 8000,
    });

    const res = await get('from=2031-03-01&to=2031-03-10').expect(200);

    expect(res.body.totals).toMatchObject({ bookings: 2, revenue: 3000 });
    expect(res.body.to).toBe('2031-03-10T23:59:59.999Z');
  });

  it('filters by type', async () => {
    const airlineId = await createAirline('Type Air');
    const hotelId = await insertHotel('Type Hotel');
    await insertFlight({
      providerId: airlineId,
      status: 'Confirmed',
      start: '2031-04-10T08:00:00Z',
      totalAmount: 1000,
    });
    await insertStay({
      hotelId,
      status: 'Confirmed',
      checkIn: '2031-04-10',
      totalAmount: 2000,
    });

    const hotels = await get('from=2031-04-01&to=2031-04-30&type=hotel').expect(
      200,
    );
    const flights = await get(
      'from=2031-04-01&to=2031-04-30&type=flight',
    ).expect(200);

    expect(
      hotels.body.providers.data.map(
        (row: { provider: { id: string } }) => row.provider.id,
      ),
    ).toEqual([hotelId]);
    expect(flights.body.totals).toMatchObject({ bookings: 1, revenue: 1000 });
  });

  it('pages the providers 10 at a time; the totals cover every provider', async () => {
    for (let i = 0; i < 11; i += 1) {
      await insertStay({
        hotelId: await insertHotel(`Page Hotel ${i}`),
        status: 'Confirmed',
        checkIn: '2031-05-10',
        totalAmount: 1000 * (i + 1),
      });
    }

    const first = await get('from=2031-05-01&to=2031-05-31').expect(200);
    const second = await get('from=2031-05-01&to=2031-05-31&page=2').expect(
      200,
    );

    expect(first.body.providers).toMatchObject({ total: 11, totalPages: 2 });
    expect(first.body.providers.data).toHaveLength(10);
    expect(first.body.providers.data[0].revenue).toBe(11000);
    expect(second.body.providers.data).toEqual([
      expect.objectContaining({ revenue: 1000 }),
    ]);
    expect(second.body.totals).toMatchObject({ bookings: 11, revenue: 66000 });
  });

  it('returns empty results for a period with no bookings', async () => {
    const res = await get('from=2031-06-01&to=2031-06-30').expect(200);

    expect(res.body.totals).toMatchObject({ bookings: 0, revenue: 0 });
    expect(res.body.providers).toMatchObject({ data: [], total: 0 });
  });

  it.each([
    ['no from', 'to=2031-01-31'],
    ['no to', 'from=2031-01-01'],
    ['not a date', 'from=nope&to=2031-01-31'],
    ['from after to', 'from=2031-02-01&to=2031-01-31'],
    ['an unknown type', 'from=2031-01-01&to=2031-01-31&type=train'],
    ['page 0', 'from=2031-01-01&to=2031-01-31&page=0'],
  ])('answers 400 for %s', async (_case, query) => {
    await get(query).expect(400);
  });

  it('is for admins only', async () => {
    const user = await registerUser(ctx);
    const cookie = await login(ctx, user.email);

    await ctx
      .http()
      .get(`${URL}?from=2031-01-01&to=2031-01-31`)
      .set('Cookie', cookie)
      .expect(403);
    await ctx.http().get(`${URL}?from=2031-01-01&to=2031-01-31`).expect(401);
  });
});
