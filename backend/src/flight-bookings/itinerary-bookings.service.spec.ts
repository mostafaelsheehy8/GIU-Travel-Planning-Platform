import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Model, Types } from 'mongoose';
import { Flight, FlightSchema } from '../flights/schemas/flight.schema';
import { flightData } from '../../test/flights/fixtures';
import { FlightBooking, FlightBookingSchema } from './flight-booking.schema';
import { ItineraryBookingsService } from './itinerary-bookings.service';

const HOUR = 60 * 60 * 1000;

// A real database: the trip is assembled from two documents per round trip.
describe('ItineraryBookingsService (FLIGHT_BOOKINGS_FOR_ITINERARY, ITN-27)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let bookings: Model<FlightBooking>;
  let flights: Model<Flight>;
  let service: ItineraryBookingsService;

  const userId = new Types.ObjectId();
  const otherUserId = new Types.ObjectId();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose.createConnection(mongo.getUri()).asPromise();
    bookings = connection.model(FlightBooking.name, FlightBookingSchema);
    flights = connection.model(Flight.name, FlightSchema);
    await Promise.all([bookings.init(), flights.init()]);
    service = new ItineraryBookingsService(bookings, flights);
  }, 120_000);

  afterEach(async () => {
    await Promise.all([bookings.deleteMany({}), flights.deleteMany({})]);
  });

  afterAll(async () => {
    await connection.close();
    await mongo.stop();
  });

  /** A flight leaving DXB (UTC+4) at 22:00 UTC: 02:00 the next day locally. */
  async function createFlight(
    flightNumber: string,
    departureUtc: string,
    route: [string, string] = ['DXB', 'CAI'],
  ) {
    const departure = new Date(departureUtc);
    return flights.create(
      flightData(new Types.ObjectId(), {
        flightNumber,
        departureAirport: route[0],
        arrivalAirport: route[1],
        departureTimeZone: route[0] === 'DXB' ? 'Asia/Dubai' : 'Africa/Cairo',
        arrivalTimeZone: route[1] === 'DXB' ? 'Asia/Dubai' : 'Africa/Cairo',
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3 * HOUR),
      }),
    );
  }

  /** Stored directly: this service only reads bookings. */
  async function storeLeg(
    flight: { _id: Types.ObjectId; departureTimeUtc: Date },
    overrides: Record<string, unknown> = {},
  ): Promise<string> {
    const _id = new Types.ObjectId();
    await bookings.collection.insertOne({
      _id,
      userId,
      providerId: new Types.ObjectId().toString(),
      status: 'Confirmed',
      reference: 'FLT-ABC123',
      totalAmount: 15_000,
      currency: 'USD',
      holdExpiresAt: new Date(),
      passengers: [],
      segments: [
        {
          _id: new Types.ObjectId(),
          flightId: flight._id,
          cabinId: new Types.ObjectId(),
          departureTimeUtc: flight.departureTimeUtc,
          arrivalTimeUtc: flight.departureTimeUtc,
          startDate: flight.departureTimeUtc,
          endDate: flight.departureTimeUtc,
          seatsHeld: 0,
          seatsBooked: 1,
          cabinFare: 15_000,
        },
      ],
      datesStart: flight.departureTimeUtc,
      datesEnd: flight.departureTimeUtc,
      roundTripGroupId: null,
      ...overrides,
    });
    return _id.toString();
  }

  async function roundTrip() {
    const out = await createFlight('EK10', '2027-03-01T22:00:00.000Z');
    const back = await createFlight('MS20', '2027-03-08T09:00:00.000Z', [
      'CAI',
      'DXB',
    ]);
    const group = new Types.ObjectId().toString();
    const outboundId = await storeLeg(out, { roundTripGroupId: group });
    const returnId = await storeLeg(back, {
      roundTripGroupId: group,
      totalAmount: 12_000,
    });
    return { out, back, outboundId, returnId };
  }

  it('returns a one-way trip with the local departure date', async () => {
    const flight = await createFlight('EK10', '2027-03-01T22:00:00.000Z');
    const id = await storeLeg(flight);

    expect(await service.findLinkable(userId.toString(), id)).toEqual({
      id,
      reference: 'FLT-ABC123',
      flightNumbers: ['EK10'],
      // 22:00 UTC is 02:00 on 2 March in Dubai.
      departureLocalDate: '2027-03-02',
      returnLocalDate: null,
      totalAmount: 15_000,
      currency: 'USD',
      status: 'Confirmed',
    });
  });

  it('finds a round trip from either leg, as one trip', async () => {
    const { outboundId, returnId } = await roundTrip();

    for (const id of [outboundId, returnId]) {
      expect(await service.findLinkable(userId.toString(), id)).toEqual({
        id: outboundId,
        reference: 'FLT-ABC123',
        flightNumbers: ['EK10', 'MS20'],
        departureLocalDate: '2027-03-02',
        returnLocalDate: '2027-03-08',
        totalAmount: 27_000,
        currency: 'USD',
        status: 'Confirmed',
      });
    }
  });

  it('follows the flights when the airline moves them', async () => {
    const { out, back, outboundId } = await roundTrip();
    await flights.updateOne(
      { _id: out._id },
      { $set: { departureTimeUtc: new Date('2027-03-03T06:00:00.000Z') } },
    );
    await flights.updateOne(
      { _id: back._id },
      { $set: { departureTimeUtc: new Date('2027-03-09T23:30:00.000Z') } },
    );

    const trip = await service.findLinkable(userId.toString(), outboundId);

    expect(trip).toMatchObject({
      departureLocalDate: '2027-03-03',
      // 23:30 UTC is 01:30 on 10 March in Cairo (UTC+2).
      returnLocalDate: '2027-03-10',
    });
  });

  it('returns any stored status, with no reference before Confirmed', async () => {
    const flight = await createFlight('EK10', '2027-03-01T22:00:00.000Z');
    const pending = await storeLeg(flight, {
      status: 'Pending Payment',
      reference: null,
    });
    const cancelled = await storeLeg(flight, { status: 'Cancelled' });
    const expired = await storeLeg(flight, {
      status: 'Expired',
      reference: null,
    });

    expect(
      await service.findLinkable(userId.toString(), pending),
    ).toMatchObject({ status: 'Pending Payment', reference: null });
    expect(
      (await service.findLinkable(userId.toString(), cancelled))?.status,
    ).toBe('Cancelled');
    expect(
      (await service.findLinkable(userId.toString(), expired))?.status,
    ).toBe('Expired');
  });

  it('returns null for a missing, foreign or invalid id, without throwing', async () => {
    const flight = await createFlight('EK10', '2027-03-01T22:00:00.000Z');
    const id = await storeLeg(flight);

    expect(await service.findLinkable(otherUserId.toString(), id)).toBeNull();
    expect(
      await service.findLinkable(
        userId.toString(),
        new Types.ObjectId().toString(),
      ),
    ).toBeNull();
    expect(
      await service.findLinkable(userId.toString(), 'not-an-id'),
    ).toBeNull();
    expect(await service.findLinkable('not-a-user', id)).toBeNull();
  });

  it("findLinkableMany: the user's trips, each once, others left out", async () => {
    const { outboundId, returnId } = await roundTrip();
    const flight = await createFlight('EK30', '2027-04-01T08:00:00.000Z');
    const oneWay = await storeLeg(flight);
    const foreign = await storeLeg(flight, { userId: otherUserId });

    const trips = await service.findLinkableMany(userId.toString(), [
      returnId,
      outboundId,
      oneWay,
      oneWay,
      foreign,
      'bad',
      new Types.ObjectId().toString(),
    ]);

    expect(trips.map((trip) => trip.id).sort()).toEqual(
      [outboundId, oneWay].sort(),
    );
    expect(trips.find((trip) => trip.id === outboundId)?.totalAmount).toBe(
      27_000,
    );
  });

  it('findLinkableMany: an empty or invalid list returns [] without a query', async () => {
    const find = jest.spyOn(bookings, 'find');

    expect(await service.findLinkableMany(userId.toString(), [])).toEqual([]);
    expect(await service.findLinkableMany(userId.toString(), ['bad'])).toEqual(
      [],
    );
    expect(find).not.toHaveBeenCalled();
    find.mockRestore();
  });
});
