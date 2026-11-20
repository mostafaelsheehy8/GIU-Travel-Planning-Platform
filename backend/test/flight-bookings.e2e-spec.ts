import { Types } from 'mongoose';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
} from './flights/context';
import { login, loginAdmin, registerUser } from './helpers';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { loadReferenceData } from '../src/reference-data/reference-data.loader';

const YEAR = new Date().getUTCFullYear() + 1;
const PASSENGER = {
  fullName: 'Test Passenger',
  dateOfBirth: '1990-01-01',
  passportOrIdNumber: 'P123456',
  baggageBags: 1,
  baggageWeightKg: 20,
};

describe('Flight bookings', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;
  let userCookie: string;
  let otherUserCookie: string;
  let moderatorCookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
    adminCookie = await loginAdmin(ctx);
    const user = await registerUser(ctx);
    userCookie = await login(ctx, user.email);
    const otherUser = await registerUser(ctx);
    otherUserCookie = await login(ctx, otherUser.email);
    const airline = await createAirline(ctx, adminCookie);
    moderatorCookie = await createModeratorCookie(ctx, adminCookie, airline.id);
  });

  afterAll(() => ctx.close());

  async function createFlight(
    flightNumber: string,
    departureDay: number,
    departureAirport = 'CAI',
    arrivalAirport = 'DXB',
  ) {
    const response = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', moderatorCookie)
      .send({
        flightNumber,
        departureAirport,
        arrivalAirport,
        departureLocal: `${YEAR}-12-${String(departureDay).padStart(2, '0')}T10:00`,
        arrivalLocal: `${YEAR}-12-${String(departureDay).padStart(2, '0')}T14:00`,
        cabins: [
          {
            class: 'Economy',
            totalSeats: 20,
            price: 15000,
            freeBagsPerPassenger: 1,
            maxBagWeightKg: 23,
          },
        ],
      })
      .expect(201);
    return {
      id: response.body.id as string,
      cabinId: response.body.cabins[0].id as string,
    };
  }

  async function createBooking(
    cookie: string,
    segments: { id: string; cabinId: string }[],
  ) {
    const response = await ctx
      .http()
      .post('/api/flight-bookings')
      .set('Cookie', cookie)
      .send({
        segments: segments.map(({ id, cabinId }) => ({
          flightId: id,
          cabinId,
        })),
        passengers: [PASSENGER],
      })
      .expect(201);
    if (segments.length === 1) {
      expect(Array.isArray(response.body)).toBe(false);
      expect(response.body).toMatchObject({
        _id: expect.any(String),
        status: 'Pending Payment',
      });
      return [response.body._id as string];
    }

    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body).toHaveLength(2);
    expect(response.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          _id: expect.any(String),
          status: 'Pending Payment',
        }),
      ]),
    );
    return (response.body as { _id: string }[]).map((booking) => booking._id);
  }

  async function confirmBooking(bookingId: string) {
    await ctx.connection.collection('flightbookings').updateOne(
      { _id: new Types.ObjectId(bookingId) },
      {
        $set: {
          status: 'Confirmed',
          reference: `FLT-E2E-${bookingId.slice(-6)}`,
          confirmedAt: new Date(),
        },
      },
    );
  }

  it('creates a one-way booking and a grouped round-trip booking', async () => {
    const outbound = await createFlight('BK-ONE-WAY', 1);
    const returning = await createFlight('BK-RETURN', 8, 'DXB', 'CAI');

    const oneWayIds = await createBooking(userCookie, [outbound]);
    const roundTripIds = await createBooking(userCookie, [outbound, returning]);

    expect(oneWayIds).toHaveLength(1);
    expect(roundTripIds).toHaveLength(2);
    const stored = await ctx.connection
      .collection('flightbookings')
      .find({ _id: { $in: roundTripIds.map((id) => new Types.ObjectId(id)) } })
      .toArray();
    expect(stored).toHaveLength(2);
    expect(stored[0].roundTripGroupId).toBeTruthy();
    expect(stored[0].roundTripGroupId).toBe(stored[1].roundTripGroupId);
  });

  it('returns 401 without login and 404 for another user’s booking', async () => {
    const flight = await createFlight('BK-AUTH', 2);
    const [bookingId] = await createBooking(userCookie, [flight]);

    await ctx.http().get(`/api/flight-bookings/${bookingId}`).expect(401);
    await ctx
      .http()
      .get(`/api/flight-bookings/${bookingId}`)
      .set('Cookie', otherUserCookie)
      .expect(404);
  });

  it('returns 400 for an invalid booking id', async () => {
    await ctx
      .http()
      .get('/api/flight-bookings/abc')
      .set('Cookie', userCookie)
      .expect(400);
    await ctx
      .http()
      .post('/api/flight-bookings/abc/cancel')
      .set('Cookie', userCookie)
      .send({ confirm: true })
      .expect(400);
    await ctx
      .http()
      .get('/api/flight-bookings/abc/e-ticket')
      .set('Cookie', userCookie)
      .expect(400);
  });

  it('allows only registered users (USER role) to book or list', async () => {
    const flight = await createFlight('BK-ROLE', 3);
    for (const cookie of [adminCookie, moderatorCookie]) {
      await ctx
        .http()
        .post('/api/flight-bookings')
        .set('Cookie', cookie)
        .send({
          segments: [{ flightId: flight.id, cabinId: flight.cabinId }],
          passengers: [PASSENGER],
        })
        .expect(403);
      await ctx
        .http()
        .get('/api/flight-bookings')
        .set('Cookie', cookie)
        .expect(403);
    }
  });

  it('rejects invalid passengers with 400', async () => {
    const flight = await createFlight('BK-PASSENGER', 3);

    await ctx
      .http()
      .post('/api/flight-bookings')
      .set('Cookie', userCookie)
      .send({
        segments: [{ flightId: flight.id, cabinId: flight.cabinId }],
        passengers: [
          {
            ...PASSENGER,
            dateOfBirth: 'not-a-date',
          },
        ],
      })
      .expect(400);
  });

  it('requires confirm true and cancels a pending booking', async () => {
    const flight = await createFlight('BK-CANCEL', 4);
    const [bookingId] = await createBooking(userCookie, [flight]);

    await ctx
      .http()
      .post(`/api/flight-bookings/${bookingId}/cancel`)
      .set('Cookie', userCookie)
      .send({})
      .expect(400);
    await ctx
      .http()
      .post(`/api/flight-bookings/${bookingId}/cancel`)
      .set('Cookie', userCookie)
      .send({ confirm: true })
      .expect(200);
  });

  it('serves a confirmed e-ticket and rejects a pending e-ticket', async () => {
    const confirmedFlight = await createFlight('BK-TICKET-CONFIRMED', 5);
    const pendingFlight = await createFlight('BK-TICKET-PENDING', 6);
    const [confirmedId] = await createBooking(userCookie, [confirmedFlight]);
    const [pendingId] = await createBooking(userCookie, [pendingFlight]);

    await confirmBooking(confirmedId);
    const ticket = await ctx
      .http()
      .get(`/api/flight-bookings/${confirmedId}/e-ticket`)
      .set('Cookie', userCookie);
    if (ticket.status !== 200) {
      throw new Error(
        `Ticket request failed: ${ticket.status} ${JSON.stringify(ticket.body)}`,
      );
    }
    expect(ticket.headers['content-type']).toMatch(/application\/pdf/);
    expect(ticket.body.subarray(0, 5).toString()).toBe('%PDF-');

    await ctx
      .http()
      .get(`/api/flight-bookings/${pendingId}/e-ticket`)
      .set('Cookie', userCookie)
      .expect(409);
  });
});
