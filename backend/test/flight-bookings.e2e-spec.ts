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

  it('returns 400 for a malformed booking id on every :id route', async () => {
    await ctx
      .http()
      .get('/api/flight-bookings/abc')
      .set('Cookie', userCookie)
      .expect(400);
    await ctx
      .http()
      .get('/api/flight-bookings/abc/cancellation-quote')
      .set('Cookie', userCookie)
      .expect(400);
    await ctx
      .http()
      .get('/api/flight-bookings/abc/e-ticket')
      .set('Cookie', userCookie)
      .expect(400);
    await ctx
      .http()
      .post('/api/flight-bookings/abc/cancel')
      .set('Cookie', userCookie)
      .send({ confirm: true })
      .expect(400);
  });

  it('returns a booking summary with flight details and local times (FLT-21, GEN-06)', async () => {
    const flight = await createFlight('BK-SUMMARY', 9);
    const response = await ctx
      .http()
      .post('/api/flight-bookings')
      .set('Cookie', userCookie)
      .send({
        segments: [{ flightId: flight.id, cabinId: flight.cabinId }],
        passengers: [PASSENGER],
      })
      .expect(201);

    expect(response.body.tripTotalAmount).toBe(response.body.totalAmount);
    expect(response.body.segments[0].flight).toMatchObject({
      flightNumber: 'BK-SUMMARY',
      departureAirport: 'CAI',
      arrivalAirport: 'DXB',
      cabinClass: 'Economy',
      departure: {
        local: `${YEAR}-12-09T10:00:00`,
        timeZone: 'Africa/Cairo',
      },
    });
  });

  it('rejects an invalid round trip with 400 (FLT-12)', async () => {
    const outbound = await createFlight('BK-RT-OUT', 10);
    const sameWay = await createFlight('BK-RT-SAME', 12);
    const segment = (flight: { id: string; cabinId: string }) => ({
      flightId: flight.id,
      cabinId: flight.cabinId,
    });

    for (const segments of [
      [],
      [segment(outbound), segment(sameWay)],
      [segment(outbound), segment(outbound), segment(outbound)],
    ]) {
      await ctx
        .http()
        .post('/api/flight-bookings')
        .set('Cookie', userCookie)
        .send({ segments, passengers: [PASSENGER] })
        .expect(400);
    }
  });

  it('lists a round trip once with both legs (FLT-25)', async () => {
    const cookie = await login(ctx, (await registerUser(ctx)).email);
    const outbound = await createFlight('BK-LIST-OUT', 13);
    const returning = await createFlight('BK-LIST-RET', 15, 'DXB', 'CAI');
    const ids = await createBooking(cookie, [outbound, returning]);

    const list = await ctx
      .http()
      .get('/api/flight-bookings?group=Upcoming')
      .set('Cookie', cookie)
      .expect(200);

    expect(list.body.total).toBe(1);
    expect(list.body.data[0].bookingIds).toEqual(ids);
    expect(
      list.body.data[0].legs.map(
        (leg: { segments: { flight: { flightNumber: string } }[] }) =>
          leg.segments[0].flight.flightNumber,
      ),
    ).toEqual(['BK-LIST-OUT', 'BK-LIST-RET']);

    const details = await ctx
      .http()
      .get(`/api/flight-bookings/${ids[1]}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(details.body.bookingIds).toEqual(ids);
    expect(details.body.refund).toBeNull();
  });

  it('quotes the refund for a Confirmed booking and 409 otherwise (FLT-26)', async () => {
    const flight = await createFlight('BK-QUOTE', 16);
    const [confirmedId] = await createBooking(userCookie, [flight]);
    const [pendingId] = await createBooking(userCookie, [flight]);
    await confirmBooking(confirmedId);

    const quote = await ctx
      .http()
      .get(`/api/flight-bookings/${confirmedId}/cancellation-quote`)
      .set('Cookie', userCookie)
      .expect(200);
    expect(quote.body).toMatchObject({
      bookingId: confirmedId,
      totalPaid: 15000,
      currency: 'USD',
    });
    expect(quote.body.refundAmount).toBe(
      Math.floor((15000 * quote.body.refundPercent) / 100),
    );

    await ctx
      .http()
      .get(`/api/flight-bookings/${pendingId}/cancellation-quote`)
      .set('Cookie', userCookie)
      .expect(409);
  });

  it('never holds more seats than the cabin has under concurrent bookings (FLT-22)', async () => {
    const flight = await createFlight('BK-RACE', 17);
    const attempts = 25; // the cabin has 20 seats

    const responses = await Promise.all(
      Array.from({ length: attempts }, () =>
        ctx
          .http()
          .post('/api/flight-bookings')
          .set('Cookie', userCookie)
          .send({
            segments: [{ flightId: flight.id, cabinId: flight.cabinId }],
            passengers: [PASSENGER],
          }),
      ),
    );

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(20);
    expect(statuses.filter((status) => status === 409)).toHaveLength(5);
    const stored = await ctx.connection
      .collection('flights')
      .findOne({ _id: new Types.ObjectId(flight.id) });
    expect(stored!.cabins[0]).toMatchObject({
      seatsHeld: 20,
      seatsAvailable: 0,
    });
  });

  it('quotes and changes a confirmed booking to another flight (FLT-27)', async () => {
    const cookie = await login(ctx, (await registerUser(ctx)).email);
    const flight = await createFlight('BK-CHG-OLD', 18);
    const later = await createFlight('BK-CHG-NEW', 19);
    const [bookingId] = await createBooking(cookie, [flight]);

    // Only a Confirmed booking can be changed.
    await ctx
      .http()
      .get(
        `/api/flight-bookings/${bookingId}/change-quote?flightId=${later.id}`,
      )
      .set('Cookie', cookie)
      .expect(409);
    await confirmBooking(bookingId);

    const quote = await ctx
      .http()
      .get(
        `/api/flight-bookings/${bookingId}/change-quote?flightId=${later.id}`,
      )
      .set('Cookie', cookie)
      .expect(200);
    expect(quote.body).toMatchObject({
      bookingId,
      seats: 1,
      difference: 0,
      amountDue: 0,
      to: expect.objectContaining({ flightNumber: 'BK-CHG-NEW' }),
    });

    await ctx
      .http()
      .patch(`/api/flight-bookings/${bookingId}/change-flight`)
      .set('Cookie', cookie)
      .send({ flightId: later.id })
      .expect(400);
    const changed = await ctx
      .http()
      .patch(`/api/flight-bookings/${bookingId}/change-flight`)
      .set('Cookie', cookie)
      .send({ flightId: later.id, confirm: true })
      .expect(200);
    expect(changed.body).toMatchObject({
      bookingId,
      status: 'Confirmed',
      payment: null,
    });

    const details = await ctx
      .http()
      .get(`/api/flight-bookings/${bookingId}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(details.body.segments[0].flight.flightNumber).toBe('BK-CHG-NEW');
    expect(details.body.changes).toHaveLength(1);
  });

  it('rejects a change to another route, a bad id or another user (FLT-27)', async () => {
    const cookie = await login(ctx, (await registerUser(ctx)).email);
    const flight = await createFlight('BK-CHG-A', 20);
    const otherRoute = await createFlight('BK-CHG-B', 21, 'DXB', 'CAI');
    const [bookingId] = await createBooking(cookie, [flight]);
    await confirmBooking(bookingId);

    await ctx
      .http()
      .patch(`/api/flight-bookings/${bookingId}/change-flight`)
      .set('Cookie', cookie)
      .send({ flightId: otherRoute.id, confirm: true })
      .expect(400);
    await ctx
      .http()
      .patch('/api/flight-bookings/abc/change-flight')
      .set('Cookie', cookie)
      .send({ flightId: otherRoute.id, confirm: true })
      .expect(400);
    await ctx
      .http()
      .get(`/api/flight-bookings/${bookingId}/change-quote?flightId=bad`)
      .set('Cookie', cookie)
      .expect(400);
    await ctx
      .http()
      .patch(`/api/flight-bookings/${bookingId}/change-flight`)
      .set('Cookie', otherUserCookie)
      .send({ flightId: flight.id, confirm: true })
      .expect(404);
  });

  it('holds chosen seats and changes them through PATCH /seat (FLT-28)', async () => {
    const cookie = await login(ctx, (await registerUser(ctx)).email);
    const flight = await createFlight('BK-SEATS', 22);
    const seatMap = async () => {
      const res = await ctx
        .http()
        .get(`/api/flights/${flight.id}/seats?cabinId=${flight.cabinId}`)
        .expect(200);
      return (res.body.rows as { seats: { seat: string; status: string }[] }[])
        .flatMap((row) => row.seats)
        .filter((seat) => seat.status !== 'free');
    };

    const created = await ctx
      .http()
      .post('/api/flight-bookings')
      .set('Cookie', cookie)
      .send({
        segments: [
          {
            flightId: flight.id,
            cabinId: flight.cabinId,
            seats: [{ passenger: 0, seat: '1A' }],
          },
        ],
        passengers: [PASSENGER],
      })
      .expect(201);
    const bookingId = created.body._id as string;
    const passengerId = created.body.passengers[0]._id as string;
    expect(created.body.segments[0].seatAssignments).toEqual([
      { passengerId, seat: '1A' },
    ]);
    expect(await seatMap()).toEqual([{ seat: '1A', status: 'held' }]);

    const changed = await ctx
      .http()
      .patch(`/api/flight-bookings/${bookingId}/seat`)
      .set('Cookie', cookie)
      .send({ seats: [{ passengerId, seat: '3D' }] })
      .expect(200);
    expect(changed.body.seatAssignments).toEqual([{ passengerId, seat: '3D' }]);
    expect(await seatMap()).toEqual([{ seat: '3D', status: 'held' }]);

    // Another booking cannot take 3D (the cabin has 20 seats: rows 1-3 and 4A-4B).
    await ctx
      .http()
      .post('/api/flight-bookings')
      .set('Cookie', cookie)
      .send({
        segments: [
          {
            flightId: flight.id,
            cabinId: flight.cabinId,
            seats: [{ passenger: 0, seat: '3D' }],
          },
        ],
        passengers: [PASSENGER],
      })
      .expect(409);

    // Not yours, bad id, bad body.
    await ctx
      .http()
      .patch(`/api/flight-bookings/${bookingId}/seat`)
      .set('Cookie', otherUserCookie)
      .send({ seats: [] })
      .expect(404);
    await ctx
      .http()
      .patch('/api/flight-bookings/abc/seat')
      .set('Cookie', cookie)
      .send({ seats: [] })
      .expect(400);
    await ctx
      .http()
      .patch(`/api/flight-bookings/${bookingId}/seat`)
      .set('Cookie', cookie)
      .send({ seats: [{ passengerId: 'nope', seat: '1A' }] })
      .expect(400);

    // Cancelling frees the seat.
    await ctx
      .http()
      .post(`/api/flight-bookings/${bookingId}/cancel`)
      .set('Cookie', cookie)
      .send({ confirm: true })
      .expect(200);
    expect(await seatMap()).toEqual([]);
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
