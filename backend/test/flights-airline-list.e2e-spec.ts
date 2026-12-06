import { Types } from 'mongoose';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
} from './flights/context';

/** Next year, so "not in the past" never gets in the way. */
const YEAR = new Date().getUTCFullYear() + 1;
const DATE = `${YEAR}-12-01`;

/** A CAI to DXB flight on DATE, leaving at `hour` local time. */
const flightBody = (flightNumber: string, hour = 10) => {
  const hh = String(hour).padStart(2, '0');
  const arrival = String(hour + 4).padStart(2, '0');
  return {
    flightNumber,
    departureAirport: 'CAI',
    arrivalAirport: 'DXB',
    departureLocal: `${DATE}T${hh}:00`,
    arrivalLocal: `${DATE}T${arrival}:30`,
    cabins: [
      {
        class: 'Economy',
        totalSeats: 100,
        price: 15000,
        freeBagsPerPassenger: 1,
        maxBagWeightKg: 23,
      },
    ],
  };
};

interface ListBody {
  data: {
    id: string;
    airlineId: string;
    flightNumber: string;
    status: string;
    departure: { utc: string; local: string; timeZone: string };
    arrival: { utc: string; local: string; timeZone: string };
  }[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

describe('GET /api/airlines/:id/flights (airline dashboard list)', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;
  let userCookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    adminCookie = await loginAdmin(ctx);
    const { email } = await registerUser(ctx);
    userCookie = await login(ctx, email);
  });
  afterAll(() => ctx.close());
  beforeEach(() => {
    jest.clearAllMocks();
    ctx.flightFakes.bookings.cancelAllForFlight.mockImplementation(
      async () => ({ cancelledCount: 0 }),
    );
  });

  /** A fresh airline and its logged-in moderator. */
  async function ownAirline() {
    const airline = await createAirline(ctx, adminCookie);
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
    return { airline, cookie };
  }

  async function createFlight(cookie: string, flightNumber: string, hour = 10) {
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', cookie)
      .send(flightBody(flightNumber, hour))
      .expect(201);
    return res.body.id as string;
  }

  const list = (
    airlineId: string,
    cookie?: string,
    query: Record<string, string | number> = {},
  ) => {
    const req = ctx
      .http()
      .get(`/api/airlines/${airlineId}/flights`)
      .query(query);
    if (cookie) req.set('Cookie', cookie);
    return req;
  };

  it("lists the moderator's own flights, newest departure first, with zoned times", async () => {
    const { airline, cookie } = await ownAirline();
    const other = await ownAirline();
    await createFlight(cookie, 'AA1', 8);
    await createFlight(cookie, 'AA2', 16);
    await createFlight(cookie, 'AA3', 12);
    await createFlight(other.cookie, 'ZZ9', 9);

    const res = await list(airline.id, cookie).expect(200);
    const body = res.body as ListBody;

    expect(body).toMatchObject({
      page: 1,
      pageSize: 10,
      total: 3,
      totalPages: 1,
    });
    expect(body.data.map((f) => f.flightNumber)).toEqual(['AA2', 'AA3', 'AA1']);
    expect(body.data.every((f) => f.airlineId === airline.id)).toBe(true);
    expect(body.data[0].departure).toEqual({
      utc: `${DATE}T14:00:00.000Z`,
      local: `${DATE}T16:00:00`,
      timeZone: 'Africa/Cairo',
    });
    expect(body.data[0].arrival.timeZone).toBe('Asia/Dubai');
  });

  it('filters by status (Cancelled, Scheduled, Departed)', async () => {
    const { airline, cookie } = await ownAirline();
    await createFlight(cookie, 'BB1', 8);
    const cancelledId = await createFlight(cookie, 'BB2', 12);
    await ctx
      .http()
      .post(`/api/flights/${cancelledId}/cancel`)
      .set('Cookie', cookie)
      .send({ confirm: true })
      .expect(200);

    const cancelled = (
      await list(airline.id, cookie, { status: 'Cancelled' }).expect(200)
    ).body as ListBody;
    expect(cancelled.total).toBe(1);
    expect(cancelled.data.map((f) => [f.id, f.status])).toEqual([
      [cancelledId, 'Cancelled'],
    ]);

    const scheduled = (
      await list(airline.id, cookie, { status: 'Scheduled' }).expect(200)
    ).body as ListBody;
    expect(scheduled.data.map((f) => f.flightNumber)).toEqual(['BB1']);

    const departed = (
      await list(airline.id, cookie, { status: 'Departed' }).expect(200)
    ).body as ListBody;
    expect(departed).toMatchObject({ data: [], total: 0, totalPages: 0 });

    const all = (await list(airline.id, cookie).expect(200)).body as ListBody;
    expect(all.total).toBe(2);
  });

  it('pages 10 at a time (GEN-05)', async () => {
    const { airline, cookie } = await ownAirline();
    for (let i = 0; i < 11; i++) await createFlight(cookie, `PG${i}`, 6 + i);

    const first = (await list(airline.id, cookie).expect(200)).body as ListBody;
    const second = (await list(airline.id, cookie, { page: 2 }).expect(200))
      .body as ListBody;

    expect(first).toMatchObject({ page: 1, total: 11, totalPages: 2 });
    expect(first.data).toHaveLength(10);
    expect(second).toMatchObject({ page: 2, total: 11, totalPages: 2 });
    expect(second.data.map((f) => f.flightNumber)).toEqual(['PG0']);
  });

  it("answers 403 to another airline's moderator", async () => {
    const { airline } = await ownAirline();
    const other = await ownAirline();
    const res = await list(airline.id, other.cookie).expect(403);
    expect(res.body.message).toBe('You do not manage this provider');
  });

  it('answers 403 to a user and to an admin', async () => {
    const { airline } = await ownAirline();
    await list(airline.id, userCookie).expect(403);
    await list(airline.id, adminCookie).expect(403);
  });

  it('answers 401 without a session', async () => {
    const { airline } = await ownAirline();
    await list(airline.id).expect(401);
  });

  it("answers 404 when the moderator's assigned airline does not exist", async () => {
    const missingId = new Types.ObjectId().toString();
    const cookie = await createModeratorCookie(ctx, adminCookie, missingId);
    const res = await list(missingId, cookie).expect(404);
    expect(res.body.message).toBe('Airline not found');
  });

  it('answers 400 for a bad status, page or id, or an unknown field', async () => {
    const { airline, cookie } = await ownAirline();
    await list(airline.id, cookie, { status: 'Landed' }).expect(400);
    await list(airline.id, cookie, { page: 0 }).expect(400);
    await list(airline.id, cookie, { sort: 'asc' }).expect(400);
    await list('not-an-id', cookie).expect(400);
  });
});
