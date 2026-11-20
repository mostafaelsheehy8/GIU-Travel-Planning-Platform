import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { CabinClass, FlightStatus } from '../flight.enums';
import { FlightsModule } from '../flights.module';
import { FlightBookingsService } from '../../flight-bookings/flight-bookings.service';
import { FlightsIntegrationTestModule } from '../../../test/flights/integration-test.module';
import { cabinData, flightData } from '../../../test/flights/fixtures';
import { Flight } from './flight.schema';

// A real database, because the duplicate rule depends on a real unique index.
describe('Flight and Cabin schemas (FLT-03, FLT-04, FLT-30)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let flights: Model<Flight>;
  const airlineId = new Types.ObjectId();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        FlightsIntegrationTestModule,
        FlightsModule,
      ],
    })
      .overrideProvider(FlightBookingsService)
      .useValue({})
      .compile();
    flights = moduleRef.get(getModelToken(Flight.name));
    await flights.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() => flights.deleteMany({}));

  const create = (overrides: Record<string, unknown> = {}) =>
    flights.create(flightData(airlineId, overrides));
  const withCabin = (overrides: Record<string, unknown>) =>
    create({ cabins: [cabinData(overrides)] });

  describe('enums', () => {
    it('has exactly the three FLT-30 statuses', () => {
      expect(Object.values(FlightStatus)).toEqual([
        'Scheduled',
        'Cancelled',
        'Departed',
      ]);
    });

    it('has exactly the four FLT-04 cabin classes', () => {
      expect(Object.values(CabinClass)).toEqual([
        'Economy',
        'PremiumEconomy',
        'Business',
        'First',
      ]);
    });
  });

  describe('Flight', () => {
    it('stores a valid flight as Scheduled, with times in UTC', async () => {
      const departure = new Date('2026-12-01T08:00:00.000Z');
      const flight = await create({
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date('2026-12-01T11:30:00.000Z'),
      });

      expect(flight.status).toBe(FlightStatus.SCHEDULED);
      expect(flight.departureTimeUtc.toISOString()).toBe(
        '2026-12-01T08:00:00.000Z',
      );
      expect(flight.cancelledAt).toBeUndefined();
    });

    it('stores airlineId as an ObjectId, not a string', async () => {
      const { _id } = await create();

      const raw = await flights.collection.findOne({ _id });

      expect(raw?.airlineId).toBeInstanceOf(Types.ObjectId);
      expect(raw?.airlineId.equals(airlineId)).toBe(true);
    });

    it('trims and uppercases the flight number', async () => {
      const flight = await create({ flightNumber: '  ms101 ' });

      expect(flight.flightNumber).toBe('MS101');
    });

    it.each(['cai', 'CAIR', 'CA', 'C1I', ''])(
      'rejects the airport code "%s"',
      async (code) => {
        await expect(create({ departureAirport: code })).rejects.toThrow(
          /departureAirport/,
        );
      },
    );

    it('rejects identical departure and arrival airports', async () => {
      await expect(create({ arrivalAirport: 'CAI' })).rejects.toThrow(
        /must differ/,
      );
    });

    it.each([
      ['equal to departure', 0],
      ['before departure', -60_000],
    ])('rejects an arrival %s', async (_label, offset) => {
      const departure = new Date('2026-12-01T08:00:00.000Z');

      await expect(
        create({
          departureTimeUtc: departure,
          arrivalTimeUtc: new Date(departure.getTime() + offset),
        }),
      ).rejects.toThrow(/must be after/);
    });

    it('accepts an arrival 1 ms after departure', async () => {
      const departure = new Date('2026-12-01T08:00:00.000Z');

      await expect(
        create({
          departureTimeUtc: departure,
          arrivalTimeUtc: new Date(departure.getTime() + 1),
        }),
      ).resolves.toBeDefined();
    });

    it.each(['2026-12-1', '01-12-2026', '2026-12-01T00:00'])(
      'rejects the local date "%s"',
      async (date) => {
        await expect(create({ departureLocalDate: date })).rejects.toThrow(
          /departureLocalDate/,
        );
      },
    );

    it.each([0, -5, 90.5])(
      'rejects a duration of %s minutes',
      async (minutes) => {
        await expect(create({ durationMinutes: minutes })).rejects.toThrow(
          /durationMinutes/,
        );
      },
    );

    it('rejects an unknown status', async () => {
      await expect(create({ status: 'Delayed' })).rejects.toThrow(/status/);
    });

    it.each(['airlineId', 'flightNumber', 'departureTimeUtc'])(
      'requires %s',
      async (field) => {
        await expect(create({ [field]: undefined })).rejects.toThrow(
          new RegExp(field),
        );
      },
    );

    it('allows a flight with no cabins yet', async () => {
      const flight = await create({ cabins: [] });

      expect(flight.cabins).toHaveLength(0);
    });
  });

  describe('Cabin', () => {
    it('starts with nothing booked or held and every seat available', async () => {
      const [cabin] = (await withCabin({ totalSeats: 120 })).cabins;

      expect(cabin.seatsBooked).toBe(0);
      expect(cabin.seatsHeld).toBe(0);
      expect(cabin.seatsAvailable).toBe(120);
      expect(cabin._id).toBeInstanceOf(Types.ObjectId);
    });

    it('computes seatsAvailable as total - booked - held', async () => {
      const [cabin] = (
        await withCabin({ totalSeats: 100, seatsBooked: 30, seatsHeld: 5 })
      ).cabins;

      expect(cabin.seatsAvailable).toBe(65);
    });

    it('rejects a seatsAvailable that does not match the counters', async () => {
      await expect(
        withCabin({ totalSeats: 100, seatsBooked: 10, seatsAvailable: 100 }),
      ).rejects.toThrow(/seatsAvailable must equal/);
    });

    it('rejects booked + held above the total', async () => {
      await expect(
        withCabin({ totalSeats: 10, seatsBooked: 8, seatsHeld: 3 }),
      ).rejects.toThrow(/seatsAvailable/);
    });

    it('accepts a full cabin with 0 seats available', async () => {
      const [cabin] = (
        await withCabin({ totalSeats: 10, seatsBooked: 7, seatsHeld: 3 })
      ).cabins;

      expect(cabin.seatsAvailable).toBe(0);
    });

    it.each(Object.values(CabinClass))('accepts the class %s', async (cls) => {
      await expect(withCabin({ class: cls })).resolves.toBeDefined();
    });

    it.each(['Premium Economy', 'economy', 'Luxury'])(
      'rejects the class "%s"',
      async (cls) => {
        await expect(withCabin({ class: cls })).rejects.toThrow(/class/);
      },
    );

    it('rejects the same class twice on one flight', async () => {
      await expect(
        create({ cabins: [cabinData(), cabinData({ price: 9000 })] }),
      ).rejects.toThrow(/only once per flight/);
    });

    it('accepts all four classes on one flight', async () => {
      const cabins = Object.values(CabinClass).map((cls) =>
        cabinData({ class: cls }),
      );

      expect((await create({ cabins })).cabins).toHaveLength(4);
    });

    it.each([
      ['totalSeats', 0],
      ['totalSeats', 1.5],
      ['price', 0],
      ['price', 149.99],
      ['freeBagsPerPassenger', -1],
      ['freeBagsPerPassenger', 0.5],
      ['maxBagWeightKg', 0],
      ['maxBagWeightKg', -1],
      ['seatsBooked', -1],
      ['seatsHeld', -1],
    ])('rejects %s = %s', async (field, value) => {
      await expect(withCabin({ [field]: value })).rejects.toThrow(
        new RegExp(field),
      );
    });

    it('accepts the smallest valid values', async () => {
      const [cabin] = (
        await withCabin({
          totalSeats: 1,
          price: 1,
          freeBagsPerPassenger: 0,
          maxBagWeightKg: 0.5,
        })
      ).cabins;

      expect(cabin.seatsAvailable).toBe(1);
      expect(cabin.maxBagWeightKg).toBe(0.5);
    });
  });

  describe('seatAssignments (FLT-28)', () => {
    const assignment = (overrides: Record<string, unknown> = {}) => ({
      seat: '12C',
      bookingId: new Types.ObjectId(),
      state: 'held',
      updatedAt: new Date(),
      ...overrides,
    });

    it('starts empty on a new cabin', async () => {
      const [cabin] = (await withCabin({})).cabins;

      expect(cabin.seatAssignments).toEqual([]);
    });

    it('reads a flight saved before seat selection with an empty list', async () => {
      const { _id } = await withCabin({});
      // A document as it was stored before this change: no seatAssignments.
      await flights.collection.updateOne(
        { _id },
        { $unset: { 'cabins.$[].seatAssignments': '' } },
      );
      const raw = await flights.collection.findOne({ _id });
      expect(raw?.cabins[0]).not.toHaveProperty('seatAssignments');

      const flight = await flights.findById(_id);

      expect(flight?.cabins[0].seatAssignments).toEqual([]);
    });

    it('stores a taken seat with its booking as an ObjectId and no _id', async () => {
      const bookingId = new Types.ObjectId();
      const { _id } = await withCabin({
        seatAssignments: [assignment({ bookingId, state: 'booked' })],
      });

      const raw = await flights.collection.findOne({ _id });
      const [stored] = raw?.cabins[0].seatAssignments ?? [];

      expect(stored).toMatchObject({ seat: '12C', state: 'booked' });
      expect(stored.bookingId).toBeInstanceOf(Types.ObjectId);
      expect(stored.bookingId.equals(bookingId)).toBe(true);
      expect(stored).not.toHaveProperty('_id');
    });

    it('rejects the same seat twice in one cabin', async () => {
      await expect(
        withCabin({
          seatAssignments: [assignment(), assignment({ state: 'booked' })],
        }),
      ).rejects.toThrow(/only once per cabin/);
    });

    it('allows the same label in two different cabins', async () => {
      const flight = await create({
        cabins: [
          cabinData({ seatAssignments: [assignment({ seat: '1A' })] }),
          cabinData({
            class: CabinClass.BUSINESS,
            seatAssignments: [assignment({ seat: '1A' })],
          }),
        ],
      });

      expect(
        flight.cabins.map((cabin) => cabin.seatAssignments.length),
      ).toEqual([1, 1]);
    });

    it.each(['12c', '0A', '12', '12G'])(
      'rejects the seat label "%s"',
      async (seat) => {
        await expect(
          withCabin({ seatAssignments: [assignment({ seat })] }),
        ).rejects.toThrow(/seat/);
      },
    );

    it('rejects an unknown state', async () => {
      await expect(
        withCabin({ seatAssignments: [assignment({ state: 'reserved' })] }),
      ).rejects.toThrow(/state/);
    });

    it.each(['seat', 'bookingId', 'state', 'updatedAt'])(
      'requires %s',
      async (field) => {
        await expect(
          withCabin({ seatAssignments: [assignment({ [field]: undefined })] }),
        ).rejects.toThrow(new RegExp(field));
      },
    );
  });

  describe('indexes (design section 2)', () => {
    it('rejects a duplicate flight number for the same airline and local date', async () => {
      await create();

      await expect(create({ flightNumber: 'ms101' })).rejects.toMatchObject({
        code: 11000,
      });
    });

    it('allows the same flight number on another local date', async () => {
      await create();

      await expect(
        create({ departureLocalDate: '2026-12-02' }),
      ).resolves.toBeDefined();
    });

    it('allows the same flight number for another airline', async () => {
      await create();

      await expect(
        flights.create(flightData(new Types.ObjectId())),
      ).resolves.toBeDefined();
    });

    it('still reserves the number when the earlier flight is Cancelled', async () => {
      await create({ status: FlightStatus.CANCELLED });

      await expect(create()).rejects.toMatchObject({ code: 11000 });
    });

    it('has the unique duplicate index and the search index', async () => {
      const indexes = await flights.collection.indexes();
      const find = (key: Record<string, number>) =>
        indexes.find(
          (index) => JSON.stringify(index.key) === JSON.stringify(key),
        );

      expect(
        find({ airlineId: 1, flightNumber: 1, departureLocalDate: 1 })?.unique,
      ).toBe(true);
      expect(
        find({
          departureAirport: 1,
          arrivalAirport: 1,
          departureLocalDate: 1,
          status: 1,
        }),
      ).toBeDefined();
    });
  });
});
