import { Types } from 'mongoose';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
} from './flights/context';

/** Next year, so "not in the past" only applies where a test wants it. */
const YEAR = new Date().getUTCFullYear() + 1;
const DATE = `${YEAR}-12-01`;

const flightBody = (overrides: Record<string, unknown> = {}) => ({
  flightNumber: 'MS985',
  departureAirport: 'CAI',
  arrivalAirport: 'DXB',
  departureLocal: `${DATE}T10:00`,
  arrivalLocal: `${DATE}T14:30`,
  cabins: [
    {
      class: 'Economy',
      totalSeats: 100,
      price: 15000,
      freeBagsPerPassenger: 1,
      maxBagWeightKg: 23,
    },
  ],
  ...overrides,
});

describe('Flight cancellation (FLT-06)', () => {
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

  /** A fresh airline, its moderator, and one flight (CAI to DXB). */
  async function ownFlight(body: Record<string, unknown> = {}) {
    const airline = await createAirline(ctx, adminCookie);
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', cookie)
      .send(flightBody(body))
      .expect(201);
    return { airline, cookie, flightId: res.body.id as string };
  }
  const cancel = (
    cookie: string | undefined,
    flightId: string,
    body: unknown = { confirm: true },
  ) => {
    const req = ctx.http().post(`/api/flights/${flightId}/cancel`);
    if (cookie) req.set('Cookie', cookie);
    return req.send(body as object);
  };
  const flightsCollection = () => ctx.connection.collection('flights');
  const storedFlight = (flightId: string) =>
    flightsCollection().findOne({ _id: new Types.ObjectId(flightId) });
  const searchIds = async (flightNumber: string) => {
    const res = await ctx
      .http()
      .get('/api/flights/search')
      .query({ from: 'CAI', to: 'DXB', date: DATE, adults: 1 })
      .expect(200);
    return (res.body.outbound.data as { flightNumber: string }[]).filter(
      (item) => item.flightNumber === flightNumber,
    );
  };

  it('cancels own flight, removes it from search, and cancels its bookings', async () => {
    const { airline, cookie, flightId } = await ownFlight({
      flightNumber: 'CX1',
    });
    ctx.flightFakes.bookings.cancelAllForFlight.mockImplementation(
      async () => ({ cancelledCount: 4 }),
    );
    expect(await searchIds('CX1')).toHaveLength(1);

    const res = await cancel(cookie, flightId).expect(200);

    expect(res.body).toMatchObject({
      id: flightId,
      airlineId: airline.id,
      status: 'Cancelled',
      cancelledCount: 4,
      cancelledAt: {
        utc: expect.any(String),
        local: expect.any(String),
        timeZone: 'Africa/Cairo',
      },
    });
    expect(ctx.flightFakes.bookings.cancelAllForFlight).toHaveBeenCalledWith(
      flightId,
    );
    // Member 3 notifies the passengers; the flights module sends nothing.
    expect(ctx.flightFakes.notifier.notify).not.toHaveBeenCalled();
    expect(await searchIds('CX1')).toEqual([]);

    const details = await ctx
      .http()
      .get(`/api/flights/${flightId}`)
      .expect(200);
    expect(details.body.status).toBe('Cancelled');
  });

  it.each([
    ['no body', {}],
    ['confirm false', { confirm: false }],
    ['confirm as a string', { confirm: 'true' }],
    ['an unknown field', { confirm: true, reason: 'x' }],
  ])('400s for %s and leaves the flight', async (_label, body) => {
    const { cookie, flightId } = await ownFlight();

    await cancel(cookie, flightId, body).expect(400);

    expect((await storedFlight(flightId))!.status).toBe('Scheduled');
    expect(ctx.flightFakes.bookings.cancelAllForFlight).not.toHaveBeenCalled();
  });

  it('401s when not logged in', async () => {
    const { flightId } = await ownFlight();
    await cancel(undefined, flightId).expect(401);
  });

  it("403s for another airline's moderator and for a user", async () => {
    const { flightId } = await ownFlight();
    const { cookie: otherCookie } = await ownFlight({ flightNumber: 'XX1' });

    await cancel(otherCookie, flightId).expect(403);
    await cancel(userCookie, flightId).expect(403);
    expect((await storedFlight(flightId))!.status).toBe('Scheduled');
  });

  it('400s for an invalid id and 404s for an unknown flight', async () => {
    const { cookie } = await ownFlight();
    await cancel(cookie, 'not-an-id').expect(400);
    await cancel(cookie, new Types.ObjectId().toString()).expect(404);
  });

  it('400s for a Departed flight', async () => {
    const { cookie, flightId } = await ownFlight();
    await flightsCollection().updateOne(
      { _id: new Types.ObjectId(flightId) },
      { $set: { status: 'Departed' } },
    );

    const res = await cancel(cookie, flightId).expect(400);

    expect(res.body.message).toMatch(/Only Scheduled flights/);
    expect(ctx.flightFakes.bookings.cancelAllForFlight).not.toHaveBeenCalled();
  });

  it('returns the error when cancelAllForFlight fails, and a retry only re-runs it', async () => {
    const { cookie, flightId } = await ownFlight();
    const { cancelAllForFlight } = ctx.flightFakes.bookings;
    cancelAllForFlight.mockImplementationOnce(async () => {
      throw new Error('refund service down');
    });

    await cancel(cookie, flightId).expect(500);
    const afterFailure = (await storedFlight(flightId))!;
    expect(afterFailure.status).toBe('Cancelled');

    cancelAllForFlight.mockImplementationOnce(async () => ({
      cancelledCount: 2,
    }));
    const res = await cancel(cookie, flightId).expect(200);

    expect(res.body).toMatchObject({ status: 'Cancelled', cancelledCount: 2 });
    expect(cancelAllForFlight).toHaveBeenCalledTimes(2);
    // The status change is skipped: cancelledAt keeps the first time.
    expect((await storedFlight(flightId))!.cancelledAt).toEqual(
      afterFailure.cancelledAt,
    );
    expect(res.body.cancelledAt.utc).toBe(
      (afterFailure.cancelledAt as Date).toISOString(),
    );
  });

  it("lets a deactivated airline's moderator cancel (D3)", async () => {
    const { airline, cookie, flightId } = await ownFlight();
    await ctx.connection
      .collection('airlines')
      .updateOne(
        { _id: new Types.ObjectId(airline.id) },
        { $set: { isActive: false } },
      );

    const res = await cancel(cookie, flightId).expect(200);
    expect(res.body.status).toBe('Cancelled');
  });
});
