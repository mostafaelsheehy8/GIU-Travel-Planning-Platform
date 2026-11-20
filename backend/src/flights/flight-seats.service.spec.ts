import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';
import { cabinData, flightData } from '../../test/flights/fixtures';
import { BOOKING_SEATS } from './booking-seats.port';
import { CabinClass, FlightStatus } from './flight.enums';
import { FlightSeatsService } from './flight-seats.service';
import { FlightsModule } from './flights.module';
import { Flight } from './schemas/flight.schema';

// A real database: the guarantees under test are MongoDB's single-document
// atomicity and the update filters, which a mock cannot show.
describe('FlightSeatsService (FLT-28)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let flights: Model<Flight>;
  let seats: FlightSeatsService;

  const airlineId = new Types.ObjectId();
  const bookingA = new Types.ObjectId().toString();
  const bookingB = new Types.ObjectId().toString();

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
    seats = moduleRef.get(FlightSeatsService);
    await flights.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() => flights.deleteMany({}));

  /** A Scheduled flight with Economy (100 seats) and Business (8 seats). */
  async function createFlight(overrides: Record<string, unknown> = {}) {
    const flight = await flights.create(
      flightData(airlineId, {
        cabins: [
          cabinData({ totalSeats: 100, seatsHeld: 4, seatsBooked: 10 }),
          cabinData({ class: CabinClass.BUSINESS, totalSeats: 8 }),
        ],
        ...overrides,
      }),
    );
    return {
      flightId: flight.id as string,
      economy: flight.cabins[0]._id.toString(),
      business: flight.cabins[1]._id.toString(),
    };
  }

  /** The taken seats of a cabin as "seat:state:booking" strings, sorted. */
  async function taken(flightId: string, cabinId: string): Promise<string[]> {
    const flight = await flights.findById(flightId).lean();
    const cabin = flight!.cabins.find((c) => c._id.equals(cabinId))!;
    return (cabin.seatAssignments ?? [])
      .map((a) => `${a.seat}:${a.state}:${a.bookingId.toString()}`)
      .sort();
  }

  const entry = (seat: string, state: string, booking: string) =>
    `${seat}:${state}:${booking}`;

  it('is the BOOKING_SEATS port Member 3 injects', () => {
    expect(moduleRef.get(BOOKING_SEATS)).toBe(seats);
  });

  describe('reserve, confirm and release', () => {
    it('reserves free seats as held for the booking', async () => {
      const { flightId, economy } = await createFlight();

      await seats.reserveSeats(flightId, economy, ['12C', '12D'], bookingA);

      expect(await taken(flightId, economy)).toEqual([
        entry('12C', 'held', bookingA),
        entry('12D', 'held', bookingA),
      ]);
    });

    it('confirms held seats as booked and returns how many changed', async () => {
      const { flightId, economy, business } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['1A', '1B'], bookingA);
      await seats.reserveSeats(flightId, business, ['2C'], bookingB);

      await expect(seats.confirmSeats(flightId, bookingA)).resolves.toBe(2);

      expect(await taken(flightId, economy)).toEqual([
        entry('1A', 'booked', bookingA),
        entry('1B', 'booked', bookingA),
      ]);
      // Another booking's held seat is not touched.
      expect(await taken(flightId, business)).toEqual([
        entry('2C', 'held', bookingB),
      ]);
    });

    it('returns 0 for a repeat confirm or a booking with no seats', async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['1A'], bookingA);
      await seats.confirmSeats(flightId, bookingA);

      await expect(seats.confirmSeats(flightId, bookingA)).resolves.toBe(0);
      await expect(seats.confirmSeats(flightId, bookingB)).resolves.toBe(0);
      await expect(
        seats.confirmSeats(new Types.ObjectId().toString(), bookingA),
      ).resolves.toBe(0);
    });

    it('releases listed seats, then all, and a second release is a no-op', async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['1A', '1B', '1C'], bookingA);

      await seats.releaseSeats(flightId, bookingA, ['1B']);
      expect(await taken(flightId, economy)).toEqual([
        entry('1A', 'held', bookingA),
        entry('1C', 'held', bookingA),
      ]);

      await seats.releaseSeats(flightId, bookingA);
      expect(await taken(flightId, economy)).toEqual([]);

      await expect(
        seats.releaseSeats(flightId, bookingA),
      ).resolves.toBeUndefined();
      await expect(
        seats.releaseSeats(flightId, bookingA, []),
      ).resolves.toBeUndefined();
    });

    it('releases booked seats too (cancellation)', async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['5F'], bookingA);
      await seats.confirmSeats(flightId, bookingA);

      await seats.releaseSeats(flightId, bookingA);

      expect(await taken(flightId, economy)).toEqual([]);
    });

    it('never changes the cabin counters', async () => {
      const { flightId, economy } = await createFlight();
      const counters = async () => {
        const flight = await flights.findById(flightId).lean();
        const { totalSeats, seatsAvailable, seatsHeld, seatsBooked } =
          flight!.cabins[0];
        return { totalSeats, seatsAvailable, seatsHeld, seatsBooked };
      };
      const before = await counters();

      await seats.reserveSeats(flightId, economy, ['1A', '1B'], bookingA);
      await seats.confirmSeats(flightId, bookingA);
      await seats.releaseSeats(flightId, bookingA, ['1A']);
      await seats.releaseSeats(flightId, bookingA);

      expect(await counters()).toEqual(before);
      expect(before).toEqual({
        totalSeats: 100,
        seatsAvailable: 86,
        seatsHeld: 4,
        seatsBooked: 10,
      });
    });
  });

  describe("the booking's own seats (agreed with Member 3)", () => {
    it('keeps a seat the booking already has, with its state', async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['1A'], bookingA);
      await seats.confirmSeats(flightId, bookingA);

      await seats.reserveSeats(flightId, economy, ['1A'], bookingA);

      expect(await taken(flightId, economy)).toEqual([
        entry('1A', 'booked', bookingA),
      ]);
    });

    it('adds only the new seat when old and new are listed (seat change)', async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['1A'], bookingA);
      await seats.confirmSeats(flightId, bookingA);

      await seats.reserveSeats(flightId, economy, ['1A', '2B'], bookingA);

      expect(await taken(flightId, economy)).toEqual([
        entry('1A', 'booked', bookingA),
        entry('2B', 'held', bookingA),
      ]);
    });

    it('changes nothing when the same reserve is repeated', async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['3C', '3D'], bookingA);
      const before = await flights.findById(flightId).lean();

      await seats.reserveSeats(flightId, economy, ['3C', '3D'], bookingA);

      const after = await flights.findById(flightId).lean();
      expect(after!.cabins[0].seatAssignments).toEqual(
        before!.cabins[0].seatAssignments,
      );
    });
  });

  describe('reserve errors', () => {
    it("gives 409 for another booking's seat and adds nothing", async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['7A'], bookingA);

      await expect(
        seats.reserveSeats(flightId, economy, ['7B', '7A'], bookingB),
      ).rejects.toThrow(
        new ConflictException('Already taken by another booking: 7A'),
      );
      expect(await taken(flightId, economy)).toEqual([
        entry('7A', 'held', bookingA),
      ]);
    });

    it.each([
      [[], 'Choose at least one seat'],
      [['1A', '1A'], 'A seat is listed more than once'],
      [['1G'], 'Not a seat of this Economy cabin: 1G'],
      [['17E', '40A'], 'Not a seat of this Economy cabin: 17E, 40A'],
      [['1a'], 'Not a seat of this Economy cabin: 1a'],
    ])('gives 400 for %j', async (list, message) => {
      const { flightId, economy } = await createFlight();

      await expect(
        seats.reserveSeats(flightId, economy, list, bookingA),
      ).rejects.toThrow(new BadRequestException(message));
    });

    it('gives 400 for a letter the class does not have (1E in Business)', async () => {
      const { flightId, business } = await createFlight();

      await expect(
        seats.reserveSeats(flightId, business, ['1E'], bookingA),
      ).rejects.toThrow(BadRequestException);
    });

    it.each(['flightId', 'cabinId', 'bookingId'])(
      'gives 400 for a malformed %s',
      async (field) => {
        const { flightId, economy } = await createFlight();
        const ids = { flightId, cabinId: economy, bookingId: bookingA };

        await expect(
          seats.reserveSeats(
            field === 'flightId' ? 'nope' : ids.flightId,
            field === 'cabinId' ? 'nope' : ids.cabinId,
            ['1A'],
            field === 'bookingId' ? 'nope' : ids.bookingId,
          ),
        ).rejects.toThrow(
          new BadRequestException(`${field} must be a valid id`),
        );
      },
    );

    it('gives 404 for an unknown flight or cabin', async () => {
      const { flightId } = await createFlight();
      const unknown = new Types.ObjectId().toString();

      await expect(
        seats.reserveSeats(unknown, unknown, ['1A'], bookingA),
      ).rejects.toThrow(new NotFoundException('Flight not found'));
      await expect(
        seats.reserveSeats(flightId, unknown, ['1A'], bookingA),
      ).rejects.toThrow(new NotFoundException('Cabin not found'));
    });

    it.each([FlightStatus.CANCELLED, FlightStatus.DEPARTED])(
      'gives 409 on a %s flight',
      async (status) => {
        const { flightId, economy } = await createFlight({ status });

        await expect(
          seats.reserveSeats(flightId, economy, ['1A'], bookingA),
        ).rejects.toThrow(ConflictException);
        expect(await taken(flightId, economy)).toEqual([]);
      },
    );

    it('gives 409 once the departure time has passed, before the Departed job', async () => {
      const departure = new Date(Date.now() - 60_000);
      const { flightId, economy } = await createFlight({
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3_600_000),
      });

      await expect(
        seats.reserveSeats(flightId, economy, ['1A'], bookingA),
      ).rejects.toThrow(
        new ConflictException('The flight has already departed'),
      );
    });
  });

  describe('release only frees this booking (agreed with Member 3)', () => {
    it("ignores a listed seat that is another booking's or free", async () => {
      const { flightId, economy } = await createFlight();
      await seats.reserveSeats(flightId, economy, ['1A'], bookingA);
      await seats.reserveSeats(flightId, economy, ['1B'], bookingB);

      // An outdated list from booking A: 1B is B's now, 1C is free.
      await seats.releaseSeats(flightId, bookingA, ['1B', '1C']);

      expect(await taken(flightId, economy)).toEqual([
        entry('1A', 'held', bookingA),
        entry('1B', 'held', bookingB),
      ]);
    });

    it('is a no-op for an unknown flight', async () => {
      await expect(
        seats.releaseSeats(new Types.ObjectId().toString(), bookingA),
      ).resolves.toBeUndefined();
    });

    it('gives 400 for a malformed id', async () => {
      await expect(seats.releaseSeats('nope', bookingA)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('flights saved before seat selection', () => {
    it('reserve, confirm, release and the map all work without the field', async () => {
      const { flightId, economy } = await createFlight();
      await flights.collection.updateOne(
        { _id: new Types.ObjectId(flightId) },
        { $unset: { 'cabins.$[].seatAssignments': '' } },
      );
      const raw = await flights.collection.findOne({
        _id: new Types.ObjectId(flightId),
      });
      expect(raw?.cabins[0]).not.toHaveProperty('seatAssignments');

      const map = await seats.getSeatMap(flightId, economy);
      expect(
        map.rows.flatMap((r) => r.seats).every((s) => s.status === 'free'),
      ).toBe(true);
      await expect(
        seats.releaseSeats(flightId, bookingA),
      ).resolves.toBeUndefined();
      await expect(seats.confirmSeats(flightId, bookingA)).resolves.toBe(0);

      await seats.reserveSeats(flightId, economy, ['9A'], bookingA);
      expect(await taken(flightId, economy)).toEqual([
        entry('9A', 'held', bookingA),
      ]);
    });
  });

  describe('concurrency', () => {
    it('lets exactly one of many bookings take the same seat', async () => {
      const { flightId, economy } = await createFlight();
      const bookings = Array.from({ length: 8 }, () =>
        new Types.ObjectId().toString(),
      );

      const results = await Promise.allSettled(
        bookings.map((id) => seats.reserveSeats(flightId, economy, ['1A'], id)),
      );

      const won = results.filter((r) => r.status === 'fulfilled');
      const lost = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(7);
      for (const result of lost) {
        expect(result.reason).toBeInstanceOf(ConflictException);
      }
      expect(await taken(flightId, economy)).toHaveLength(1);
    });

    it('never leaves a partial reserve when requests overlap', async () => {
      const { flightId, economy } = await createFlight();

      const results = await Promise.allSettled([
        seats.reserveSeats(flightId, economy, ['4A', '4B'], bookingA),
        seats.reserveSeats(flightId, economy, ['4B', '4C'], bookingB),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const stored = await taken(flightId, economy);
      expect(stored).toHaveLength(2);
      const winner = results[0].status === 'fulfilled' ? bookingA : bookingB;
      expect(stored.every((item) => item.endsWith(winner))).toBe(true);
    });

    it('lets different seats in the same cabin be reserved at the same time', async () => {
      const { flightId, economy } = await createFlight();
      const labels = ['10A', '10B', '10C', '10D', '10E', '10F'];

      await Promise.all(
        labels.map((seat) =>
          seats.reserveSeats(
            flightId,
            economy,
            [seat],
            new Types.ObjectId().toString(),
          ),
        ),
      );

      expect(await taken(flightId, economy)).toHaveLength(6);
    });
  });

  describe('getSeatMap', () => {
    it('lists every seat by row with its status and no booking ids', async () => {
      const { flightId, business } = await createFlight();
      await seats.reserveSeats(flightId, business, ['1B'], bookingA);
      await seats.reserveSeats(flightId, business, ['2A'], bookingB);
      await seats.confirmSeats(flightId, bookingB);

      const map = await seats.getSeatMap(flightId, business);

      expect(map).toEqual({
        flightId,
        flightStatus: FlightStatus.SCHEDULED,
        cabinId: business,
        cabinClass: CabinClass.BUSINESS,
        totalSeats: 8,
        letters: ['A', 'B', 'C', 'D'],
        rows: [
          {
            row: 1,
            seats: [
              { seat: '1A', status: 'free' },
              { seat: '1B', status: 'held' },
              { seat: '1C', status: 'free' },
              { seat: '1D', status: 'free' },
            ],
          },
          {
            row: 2,
            seats: [
              { seat: '2A', status: 'booked' },
              { seat: '2B', status: 'free' },
              { seat: '2C', status: 'free' },
              { seat: '2D', status: 'free' },
            ],
          },
        ],
      });
      expect(JSON.stringify(map)).not.toContain(bookingA);
      expect(JSON.stringify(map)).not.toContain(bookingB);
    });

    it('returns the map of a Cancelled flight (any status, like FLT-17)', async () => {
      const { flightId, economy } = await createFlight({
        status: FlightStatus.CANCELLED,
      });

      const map = await seats.getSeatMap(flightId, economy);

      expect(map.flightStatus).toBe(FlightStatus.CANCELLED);
      expect(map.rows).toHaveLength(17);
    });

    it('gives 404 for an unknown or malformed flight or cabin', async () => {
      const { flightId } = await createFlight();
      const unknown = new Types.ObjectId().toString();

      await expect(seats.getSeatMap(unknown, unknown)).rejects.toThrow(
        new NotFoundException('Flight not found'),
      );
      await expect(seats.getSeatMap('nope', unknown)).rejects.toThrow(
        NotFoundException,
      );
      await expect(seats.getSeatMap(flightId, unknown)).rejects.toThrow(
        new NotFoundException('Cabin not found'),
      );
    });
  });
});
