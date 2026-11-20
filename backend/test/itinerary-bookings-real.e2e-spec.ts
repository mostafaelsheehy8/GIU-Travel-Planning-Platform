import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { FlightBookingsService } from '../src/flight-bookings/flight-bookings.service';
import { HotelPaymentTarget } from '../src/hotel-bookings/hotel-payment-target';
import { HotelReservation } from '../src/hotel-bookings/schemas/hotel-reservation.schema';
import { Hotel } from '../src/hotels/schemas/hotel.schema';
import { Room } from '../src/hotels/schemas/room.schema';
import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { UsersService } from '../src/users/users.service';
import { createAirline, createModeratorCookie } from './flights/context';
import {
  ADMIN,
  createFakes,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const ITINERARIES = '/api/itineraries';
/** A year ahead, so every booking date is in the future when the suite runs. */
const YEAR = new Date().getUTCFullYear() + 1;
const dec = (day: number) => `${YEAR}-12-${String(day).padStart(2, '0')}`;

/**
 * ITN-27 through the whole chain, with no fakes for the booking modules: the
 * itinerary routes read Member 5's real HOTEL_BOOKINGS_FOR_ITINERARY and
 * Member 3's real FLIGHT_BOOKINGS_FOR_ITINERARY. The hotel stay and the round
 * trip are booked through the API and confirmed with each module's own
 * confirmPaid, as a successful payment would. Hotel holds use transactions,
 * so the app runs on a replica set, as in hotel-bookings.e2e-spec.ts.
 */
describe('Itineraries: linked bookings against real bookings (ITN-27)', () => {
  let ctx: TestContext;
  let replSet: MongoMemoryReplSet;
  let traveller: string;
  let hotelId: string;
  let roomId: string;
  let secondRoomId: string;
  let outbound: { id: string; cabinId: string };
  let inbound: { id: string; cabinId: string };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = replSet.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    const connection = app.get<Connection>(getConnectionToken());
    await Promise.all(Object.values(connection.models).map((m) => m.init()));
    await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });
    await app.get(ReferenceDataService).seed(loadReferenceData());
    ctx = {
      app,
      connection,
      fakes: createFakes(),
      http: () => request(app.getHttpServer()),
      close: async () => {
        await app.close();
        await replSet.stop();
      },
    };

    // A Cairo hotel with one room, saved as Member 4's module stores them.
    const hotel = await connection.model<Hotel>(Hotel.name).create({
      name: 'Nile View',
      address: '1 Corniche',
      cityId: 'cairo',
      countryCode: 'EG',
      starClass: 4,
      policy: { checkInTime: '14:00', checkOutTime: '12:00' },
    });
    hotelId = hotel.id;
    const room = async (name: string) =>
      (
        await connection.model<Room>(Room.name).create({
          hotelId: hotel._id,
          name,
          type: 'Double',
          beds: 2,
          maxOccupancy: 2,
          pricePerNight: 12000,
          availability: [
            { startDate: `${YEAR}-01-01`, endDate: `${YEAR + 1}-01-01` },
          ],
        })
      ).id as string;
    roomId = await room('101');
    secondRoomId = await room('102');

    // Cairo to Dubai on Dec 12, back on Dec 14, created by an airline moderator.
    const admin = await loginAdmin(ctx);
    const airline = await createAirline(ctx, admin);
    const moderator = await createModeratorCookie(ctx, admin, airline.id);
    const flight = async (
      number: string,
      from: string,
      to: string,
      day: number,
    ) => {
      const res = await ctx
        .http()
        .post('/api/flights')
        .set('Cookie', moderator)
        .send({
          flightNumber: number,
          departureAirport: from,
          arrivalAirport: to,
          departureLocal: `${dec(day)}T10:00`,
          arrivalLocal: `${dec(day)}T14:00`,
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
        id: res.body.id as string,
        cabinId: res.body.cabins[0].id as string,
      };
    };
    outbound = await flight('IT701', 'CAI', 'DXB', 12);
    inbound = await flight('IT702', 'DXB', 'CAI', 14);

    traveller = await login(ctx, (await registerUser(ctx)).email);
  }, 180_000);

  afterAll(async () => {
    await ctx?.close();
  });

  /** Two nights in Cairo from Dec 10 in the given room, paid. */
  async function bookStay(room = roomId) {
    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', traveller)
      .send({
        hotelId,
        checkIn: dec(10),
        checkOut: dec(12),
        rooms: [{ roomId: room, adults: 2 }],
      })
      .expect(201);
    await ctx.app.get(HotelPaymentTarget).confirmPaid(res.body.id, 'pay_itn27');
    return res.body.id as string;
  }

  /** The Dec 12 / Dec 14 round trip, paid; returns both leg ids, outbound first. */
  async function bookRoundTrip() {
    const res = await ctx
      .http()
      .post('/api/flight-bookings')
      .set('Cookie', traveller)
      .send({
        segments: [outbound, inbound].map(({ id, cabinId }) => ({
          flightId: id,
          cabinId,
        })),
        passengers: [
          {
            fullName: 'Test Passenger',
            dateOfBirth: '1990-01-01',
            passportOrIdNumber: 'P123456',
            baggageBags: 1,
            baggageWeightKg: 20,
          },
        ],
      })
      .expect(201);
    const legs = (res.body as { _id: string; datesStart: string }[])
      .slice()
      .sort((a, b) => a.datesStart.localeCompare(b.datesStart))
      .map((leg) => leg._id);
    expect(
      await ctx.app
        .get(FlightBookingsService)
        .confirmPaid(legs[0], 'pay_itn27'),
    ).toBe('confirmed');
    return legs;
  }

  /** Dec 10 to Dec 14: two days in Cairo, then three in Dubai. */
  async function makeItinerary() {
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', traveller)
      .send({
        title: 'Cairo and Dubai',
        countryCodes: ['EG', 'AE'],
        startDate: dec(10),
      })
      .expect(201);
    const id = created.body.id as string;
    for (const cityId of ['cairo', 'cairo', 'dubai', 'dubai', 'dubai']) {
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days`)
        .set('Cookie', traveller)
        .send({ cityId })
        .expect(201);
    }
    return id;
  }

  const link = (id: string, type: string, bookingId: string, status = 201) =>
    ctx
      .http()
      .post(`${ITINERARIES}/${id}/bookings`)
      .set('Cookie', traveller)
      .send({ type, bookingId })
      .expect(status);

  it('links a real paid stay and round trip to their days and counts them once', async () => {
    const stayId = await bookStay();
    const [outboundLeg, returnLeg] = await bookRoundTrip();
    const id = await makeItinerary();

    const stay = await link(id, 'hotel', stayId);
    // The return leg's id finds the whole trip, linked on the outbound day.
    const trip = await link(id, 'flight', returnLeg);

    expect(stay.body).toMatchObject({
      type: 'hotel',
      dayNumber: 1,
      date: dec(10),
      status: 'Confirmed',
      counted: true,
      reference: expect.stringMatching(/^HTL-/),
      amount: { amount: 24000, currency: 'USD' },
      hotel: {
        hotelId,
        hotelName: 'Nile View',
        checkIn: dec(10),
        checkOut: dec(12),
      },
      flight: null,
    });
    expect(trip.body).toMatchObject({
      type: 'flight',
      dayNumber: 3,
      date: dec(12),
      status: 'Confirmed',
      counted: true,
      hotel: null,
      flight: {
        flightNumbers: ['IT701', 'IT702'],
        departureDate: dec(12),
        returnDate: dec(14),
        returnDayNumber: 5,
      },
    });
    const tripTotal = trip.body.amount.amount as number;
    expect(tripTotal).toBeGreaterThan(0);

    // The outbound leg is the same trip: already linked.
    await link(id, 'flight', outboundLeg, 409);

    const summary = await ctx
      .http()
      .get(`${ITINERARIES}/${id}/budget-summary`)
      .query({ currency: 'USD' })
      .set('Cookie', traveller)
      .expect(200);
    expect(summary.body.totals).toEqual([
      {
        currency: 'USD',
        byCategory: {
          food: 0,
          accommodation: 24000,
          inCityTransport: 0,
          activities: 0,
          intercityTransport: tripTotal,
        },
        total: 24000 + tripTotal,
      },
    ]);
    expect(summary.body.days[0].bookings).toHaveLength(1);
    expect(summary.body.days[2].bookings).toHaveLength(1);
  });

  it('refuses a stay that is still waiting for payment', async () => {
    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', traveller)
      .send({
        hotelId,
        checkIn: dec(20),
        checkOut: dec(21),
        rooms: [{ roomId, adults: 1 }],
      })
      .expect(201);
    const id = await makeItinerary();

    const refused = await link(id, 'hotel', res.body.id, 409);

    expect(refused.body.message).toMatch(/Pending Payment/);
  });

  it('keeps a stay cancelled after linking, but stops counting it', async () => {
    // Room 101 is already booked for these nights by the first test.
    const stayId = await bookStay(secondRoomId);
    const id = await makeItinerary();
    await link(id, 'hotel', stayId);
    // As a cancellation leaves it in Member 5's module.
    await ctx.connection
      .model(HotelReservation.name)
      .updateOne({ _id: stayId }, { status: 'Cancelled' });

    const list = await ctx
      .http()
      .get(`${ITINERARIES}/${id}/bookings`)
      .set('Cookie', traveller)
      .expect(200);
    const summary = await ctx
      .http()
      .get(`${ITINERARIES}/${id}/budget-summary`)
      .query({ currency: 'USD' })
      .set('Cookie', traveller)
      .expect(200);

    expect(list.body).toEqual([
      expect.objectContaining({ status: 'Cancelled', counted: false }),
    ]);
    expect(summary.body.totals).toEqual([]);
  });
});
