import { Types } from 'mongoose';
import {
  BOOKING_SEATS,
  BookingSeatsPort,
} from '../src/flights/booking-seats.port';
import { loginAdmin } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
} from './flights/context';

/** Next year, so "not in the past" only applies where a test wants it. */
const YEAR = new Date().getUTCFullYear() + 1;
const DATE = `${YEAR}-12-01`;

const cabin = (cls: string, totalSeats: number) => ({
  class: cls,
  totalSeats,
  price: 15000,
  freeBagsPerPassenger: 1,
  maxBagWeightKg: 23,
});

describe('Seat map (FLT-28)', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;
  let seats: BookingSeatsPort;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    adminCookie = await loginAdmin(ctx);
    seats = ctx.app.get(BOOKING_SEATS);
  });
  afterAll(() => ctx.close());
  beforeEach(() => {
    jest.clearAllMocks();
    ctx.flightFakes.bookings.cancelAllForFlight.mockImplementation(
      async () => ({ cancelledCount: 0 }),
    );
  });

  let flightCount = 0;
  /** A new flight with Economy (100 seats) and Business (6 seats). */
  async function newFlight() {
    const airline = await createAirline(ctx, adminCookie);
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', cookie)
      .send({
        flightNumber: `MS${700 + ++flightCount}`,
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        departureLocal: `${DATE}T10:00`,
        arrivalLocal: `${DATE}T14:30`,
        cabins: [cabin('Economy', 100), cabin('Business', 6)],
      })
      .expect(201);
    const cabins = res.body.cabins as { id: string; class: string }[];
    return {
      cookie,
      flightId: res.body.id as string,
      economy: cabins.find((c) => c.class === 'Economy')!.id,
      business: cabins.find((c) => c.class === 'Business')!.id,
    };
  }

  const seatMap = (flightId: string, cabinId?: string) =>
    ctx
      .http()
      .get(`/api/flights/${flightId}/seats`)
      .query(cabinId === undefined ? {} : { cabinId });

  it('is open to guests and shows each seat by row', async () => {
    const { flightId, business } = await newFlight();

    const res = await seatMap(flightId, business).expect(200);

    expect(res.body).toEqual({
      flightId,
      flightStatus: 'Scheduled',
      cabinId: business,
      cabinClass: 'Business',
      totalSeats: 6,
      letters: ['A', 'B', 'C', 'D'],
      rows: [
        {
          row: 1,
          seats: ['1A', '1B', '1C', '1D'].map((seat) => ({
            seat,
            status: 'free',
          })),
        },
        {
          row: 2,
          seats: ['2A', '2B'].map((seat) => ({ seat, status: 'free' })),
        },
      ],
    });
  });

  it('shows held and booked seats without saying whose they are', async () => {
    const { flightId, economy } = await newFlight();
    const bookingA = new Types.ObjectId().toString();
    const bookingB = new Types.ObjectId().toString();
    await seats.reserveSeats(flightId, economy, ['1A'], bookingA);
    await seats.reserveSeats(flightId, economy, ['17D'], bookingB);
    await seats.confirmSeats(flightId, bookingB);

    const res = await seatMap(flightId, economy).expect(200);

    const statuses = Object.fromEntries(
      (res.body.rows as { seats: { seat: string; status: string }[] }[])
        .flatMap((row) => row.seats)
        .map((s) => [s.seat, s.status]),
    );
    expect(statuses['1A']).toBe('held');
    expect(statuses['17D']).toBe('booked');
    expect(statuses['1B']).toBe('free');
    expect(Object.keys(statuses)).toHaveLength(100);
    expect(res.body.rows).toHaveLength(17);
    expect(JSON.stringify(res.body)).not.toContain(bookingA);
    expect(JSON.stringify(res.body)).not.toContain(bookingB);
  });

  it('shows a seat as free again after it is released', async () => {
    const { flightId, economy } = await newFlight();
    const booking = new Types.ObjectId().toString();
    await seats.reserveSeats(flightId, economy, ['3C'], booking);
    await seats.releaseSeats(flightId, booking);

    const res = await seatMap(flightId, economy).expect(200);

    expect(res.body.rows[2].seats[2]).toEqual({ seat: '3C', status: 'free' });
  });

  it('is shown for a Cancelled flight, with its status', async () => {
    const { cookie, flightId, economy } = await newFlight();
    await ctx
      .http()
      .post(`/api/flights/${flightId}/cancel`)
      .set('Cookie', cookie)
      .send({ confirm: true })
      .expect(200);

    const res = await seatMap(flightId, economy).expect(200);

    expect(res.body.flightStatus).toBe('Cancelled');
  });

  it.each([
    ['a missing cabinId', undefined],
    ['a malformed cabinId', 'nope'],
  ])('answers 400 for %s', async (_label, cabinId) => {
    const { flightId } = await newFlight();

    const res = await seatMap(flightId, cabinId).expect(400);

    expect(res.body).toMatchObject({ statusCode: 400, message: 'Invalid id' });
  });

  it('answers 400 for a malformed flight id', async () => {
    await seatMap('nope', new Types.ObjectId().toString()).expect(400);
  });

  it('answers 404 for an unknown flight', async () => {
    const unknown = new Types.ObjectId().toString();

    const res = await seatMap(unknown, unknown).expect(404);

    expect(res.body).toMatchObject({
      statusCode: 404,
      message: 'Flight not found',
    });
  });

  it("answers 404 for a cabin that is not this flight's", async () => {
    const first = await newFlight();
    const second = await newFlight();

    const res = await seatMap(first.flightId, second.economy).expect(404);

    expect(res.body).toMatchObject({
      statusCode: 404,
      message: 'Cabin not found',
    });
  });

  it('does not add seat assignments to the flight details', async () => {
    const { flightId, economy } = await newFlight();
    await seats.reserveSeats(
      flightId,
      economy,
      ['1A'],
      new Types.ObjectId().toString(),
    );

    const res = await ctx.http().get(`/api/flights/${flightId}`).expect(200);

    expect(JSON.stringify(res.body)).not.toContain('seatAssignments');
  });
});
