import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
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
import { ProviderType, Role } from '../users/user.enums';
import { CabinDto, CreateFlightDto } from './dto/flight.dto';
import { CabinClass, FlightStatus } from './flight.enums';
import { FlightSeatsService } from './flight-seats.service';
import { FlightsModule } from './flights.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';
import { AirportView, REFERENCE_DATA } from './flights.ports';
import { FlightsService } from './flights.service';
import { Airline } from './schemas/airline.schema';
import { Flight } from './schemas/flight.schema';
import { cabinData, flightData } from '../../test/flights/fixtures';

function airport(iataCode: string, timeZone: string): AirportView {
  return {
    iataCode,
    name: `${iataCode} Airport`,
    timeZone,
    city: { id: iataCode.toLowerCase(), name: iataCode },
    country: { code: 'XX', name: 'X' },
  };
}

const AIRPORTS: Record<string, AirportView> = {
  CAI: airport('CAI', 'Africa/Cairo'),
  DXB: airport('DXB', 'Asia/Dubai'),
  LHR: airport('LHR', 'Europe/London'),
  JFK: airport('JFK', 'America/New_York'),
};

// A real database, because the duplicate and seat rules rely on a unique index
// and conditional updates. Member 6's reference data is replaced by a fake.
describe('FlightsService create and cabins (FLT-03, FLT-04, GEN-06)', () => {
  const referenceData = {
    findByIata: jest.fn(async (code: string) => AIRPORTS[code] ?? null),
    listAirports: jest.fn(),
  };

  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: FlightsService;
  let flights: Model<Flight>;
  let airlines: Model<Airline>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        FlightsIntegrationTestModule,
        FlightsModule,
      ],
    })
      .overrideProvider(REFERENCE_DATA)
      .useValue(referenceData)
      .overrideProvider(FlightBookingsService)
      .useValue({})
      .compile();
    service = moduleRef.get(FlightsService);
    flights = moduleRef.get(getModelToken(Flight.name));
    airlines = moduleRef.get(getModelToken(Airline.name));
    await Promise.all([flights.init(), airlines.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    await Promise.all([flights.deleteMany({}), airlines.deleteMany({})]);
  });

  /** FLT-28: the seat service, to choose seats the way Member 3 will. */
  const seats = () => moduleRef.get(FlightSeatsService);

  const moderatorOf = (airlineId: string) => ({
    id: new Types.ObjectId().toString(),
    role: Role.AIRLINE_MODERATOR,
    assignedProvider: { type: ProviderType.AIRLINE, id: airlineId },
  });

  let codeCounter = 0;
  async function newAirline(overrides: Record<string, unknown> = {}) {
    const airline = await airlines.create({
      name: 'EgyptAir',
      code: `A${codeCounter++}`,
      ...overrides,
    });
    return { airline, actor: moderatorOf(airline.id as string) };
  }

  /** Next year, so "not in the past" only applies where a test wants it. */
  const YEAR = new Date().getUTCFullYear() + 1;
  const dto = (overrides: Partial<CreateFlightDto> = {}): CreateFlightDto => ({
    flightNumber: 'MS985',
    departureAirport: 'CAI',
    arrivalAirport: 'DXB',
    departureLocal: `${YEAR}-12-01T10:00`,
    arrivalLocal: `${YEAR}-12-01T14:30`,
    ...overrides,
  });
  const cabin = (overrides: Partial<CabinDto> = {}): CabinDto => ({
    class: CabinClass.ECONOMY,
    totalSeats: 100,
    price: 15000,
    freeBagsPerPassenger: 1,
    maxBagWeightKg: 23,
    ...overrides,
  });
  /** For the fixed DST dates in 2026 and 2027. */
  const pretendItIs = (iso: string) =>
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse(iso));

  async function rejects(
    promise: Promise<unknown>,
    type: new (...args: never[]) => HttpException,
    message?: string | RegExp,
  ) {
    const error = await promise.then(
      () => {
        throw new Error('Expected the call to fail');
      },
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(type);
    if (message !== undefined) {
      expect((error as HttpException).message).toMatch(message);
    }
  }

  describe('create', () => {
    it('stores UTC times, both time zones, the local date and the duration', async () => {
      const { airline, actor } = await newAirline();

      const flight = await service.create(actor, dto({ cabins: [cabin()] }));

      // Cairo is UTC+2 and Dubai UTC+4 in December.
      expect(flight.departureTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T08:00:00.000Z`,
      );
      expect(flight.arrivalTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T10:30:00.000Z`,
      );
      expect(flight.toObject()).toMatchObject({
        airlineId: airline._id,
        flightNumber: 'MS985',
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        departureTimeZone: 'Africa/Cairo',
        arrivalTimeZone: 'Asia/Dubai',
        departureLocalDate: `${YEAR}-12-01`,
        durationMinutes: 150,
        status: FlightStatus.SCHEDULED,
      });
      expect(flight.cabins[0]).toMatchObject({
        totalSeats: 100,
        seatsBooked: 0,
        seatsHeld: 0,
        seatsAvailable: 100,
      });
    });

    it('handles a flight that lands after midnight local time', async () => {
      const { actor } = await newAirline();

      const flight = await service.create(
        actor,
        dto({
          departureLocal: `${YEAR}-12-01T23:00`,
          arrivalLocal: `${YEAR}-12-02T03:30`,
        }),
      );

      expect(flight.departureLocalDate).toBe(`${YEAR}-12-01`);
      expect(flight.durationMinutes).toBe(150);
    });

    it('accepts a local arrival earlier than the local departure when it is later in UTC', async () => {
      const { actor } = await newAirline();

      // DXB 02:00 is 22:00Z the day before; CAI 01:30 is 23:30Z the day before.
      const flight = await service.create(
        actor,
        dto({
          departureAirport: 'DXB',
          arrivalAirport: 'CAI',
          departureLocal: `${YEAR}-12-01T02:00`,
          arrivalLocal: `${YEAR}-12-01T01:30`,
        }),
      );

      expect(flight.durationMinutes).toBe(90);
      expect(flight.departureLocalDate).toBe(`${YEAR}-12-01`);
    });

    it('stores the earlier instant for a time in a DST overlap', async () => {
      const { actor } = await newAirline();
      pretendItIs('2026-01-01T00:00:00Z');

      // London 01:30 on 25 Oct 2026 happens at 00:30Z (BST) and 01:30Z (GMT).
      const flight = await service.create(
        actor,
        dto({
          departureAirport: 'LHR',
          arrivalAirport: 'CAI',
          departureLocal: '2026-10-25T01:30',
          arrivalLocal: '2026-10-25T08:00',
        }),
      );

      expect(flight.departureTimeUtc.toISOString()).toBe(
        '2026-10-25T00:30:00.000Z',
      );
      expect(flight.durationMinutes).toBe(270); // CAI 08:00 = 06:00Z (EET)
    });

    it('lets a deactivated airline create flights (team decision)', async () => {
      const { actor } = await newAirline({ isActive: false });

      await expect(service.create(actor, dto())).resolves.toBeDefined();
    });

    it.each([
      ['no assigned provider', { assignedProvider: undefined }],
      [
        'a hotel moderator',
        {
          assignedProvider: {
            type: ProviderType.HOTEL,
            id: new Types.ObjectId().toString(),
          },
        },
      ],
    ])('refuses %s with 403', async (_label, change) => {
      const { actor } = await newAirline();

      await rejects(
        service.create({ ...actor, ...change }, dto()),
        ForbiddenException,
        'You do not manage an airline',
      );
    });

    it("404s when the moderator's airline no longer exists", async () => {
      const actor = moderatorOf(new Types.ObjectId().toString());

      await rejects(
        service.create(actor, dto()),
        NotFoundException,
        'Airline not found',
      );
    });

    it('400s for the same airport twice, before any lookup', async () => {
      const { actor } = await newAirline();

      await rejects(
        service.create(actor, dto({ arrivalAirport: 'CAI' })),
        BadRequestException,
        'arrivalAirport must differ from departureAirport',
      );
      expect(referenceData.findByIata).not.toHaveBeenCalled();
    });

    it.each([
      ['departureAirport', { departureAirport: 'XXX' }, 'XXX'],
      ['arrivalAirport', { arrivalAirport: 'ZZZ' }, 'ZZZ'],
    ])('400s when %s is not in the list', async (field, change, code) => {
      const { actor } = await newAirline();

      await rejects(
        service.create(actor, dto(change)),
        BadRequestException,
        `${field} ${code} is not in the list of airports`,
      );
    });

    it('400s for a departure time in a DST gap', async () => {
      const { actor } = await newAirline();
      pretendItIs('2026-01-01T00:00:00Z');

      await rejects(
        service.create(
          actor,
          dto({
            departureAirport: 'LHR',
            departureLocal: '2027-03-28T01:30',
            arrivalLocal: '2027-03-28T12:00',
          }),
        ),
        BadRequestException,
        'departureLocal 2027-03-28T01:30 does not exist in Europe/London: the clocks skip it when daylight saving time starts',
      );
    });

    it('400s for an arrival time in a DST gap', async () => {
      const { actor } = await newAirline();
      pretendItIs('2026-01-01T00:00:00Z');

      await rejects(
        service.create(
          actor,
          dto({
            arrivalAirport: 'JFK',
            departureLocal: '2027-03-14T00:00',
            arrivalLocal: '2027-03-14T02:30',
          }),
        ),
        BadRequestException,
        /^arrivalLocal 2027-03-14T02:30 does not exist in America\/New_York/,
      );
    });

    it('400s for a date that does not exist', async () => {
      const { actor } = await newAirline();

      await rejects(
        service.create(actor, dto({ departureLocal: `${YEAR}-02-30T10:00` })),
        BadRequestException,
        `departureLocal ${YEAR}-02-30T10:00 is not a valid date and time`,
      );
    });

    it.each([
      ['equal to it in UTC', `${YEAR}-12-01T12:00`], // DXB 12:00 = CAI 10:00
      ['before it in UTC', `${YEAR}-12-01T11:59`],
    ])('400s when the arrival is %s', async (_label, arrivalLocal) => {
      const { actor } = await newAirline();

      await rejects(
        service.create(actor, dto({ arrivalLocal })),
        BadRequestException,
        'The arrival must be after the departure (compared in UTC)',
      );
    });

    it('accepts an arrival 1 minute after the departure in UTC', async () => {
      const { actor } = await newAirline();

      const flight = await service.create(
        actor,
        dto({ arrivalLocal: `${YEAR}-12-01T12:01` }),
      );

      expect(flight.durationMinutes).toBe(1);
    });

    it('400s for a departure at or before now, and accepts 1 ms later', async () => {
      const { actor } = await newAirline();
      const departureUtc = `${YEAR}-12-01T08:00:00.000Z`;

      pretendItIs(departureUtc);
      await rejects(
        service.create(actor, dto()),
        BadRequestException,
        'The departure cannot be in the past',
      );

      jest.spyOn(Date, 'now').mockReturnValue(Date.parse(departureUtc) - 1);
      await expect(service.create(actor, dto())).resolves.toBeDefined();
    });

    it('409s for a repeated cabin class in the body', async () => {
      const { actor } = await newAirline();

      await rejects(
        service.create(actor, dto({ cabins: [cabin(), cabin({ price: 1 })] })),
        ConflictException,
        'Each cabin class can be used only once per flight',
      );
      expect(await flights.countDocuments()).toBe(0);
    });

    describe('duplicate rule: airline + flight number + local departure date', () => {
      it('409s on the same local date at another time', async () => {
        const { actor } = await newAirline();
        await service.create(actor, dto());

        await rejects(
          service.create(
            actor,
            dto({
              departureLocal: `${YEAR}-12-01T20:00`,
              arrivalLocal: `${YEAR}-12-01T23:59`,
            }),
          ),
          ConflictException,
          'This airline already has a flight with this number on that local departure date',
        );
      });

      it('compares the local date, not the UTC date', async () => {
        const { actor } = await newAirline();
        // CAI 23:59 on Dec 1 is 21:59Z; CAI 00:01 on Dec 2 is 22:01Z on Dec 1.
        await service.create(
          actor,
          dto({
            departureLocal: `${YEAR}-12-01T23:59`,
            arrivalLocal: `${YEAR}-12-02T04:00`,
          }),
        );

        const next = await service.create(
          actor,
          dto({
            departureLocal: `${YEAR}-12-02T00:01`,
            arrivalLocal: `${YEAR}-12-02T05:00`,
          }),
        );

        expect(next.departureLocalDate).toBe(`${YEAR}-12-02`);
        expect(next.departureTimeUtc.toISOString().slice(0, 10)).toBe(
          `${YEAR}-12-01`,
        );
      });

      it('allows the same number for another airline', async () => {
        const first = await newAirline();
        const second = await newAirline();
        await service.create(first.actor, dto());

        await expect(
          service.create(second.actor, dto()),
        ).resolves.toBeDefined();
      });
    });
  });

  describe('addCabin', () => {
    async function ownFlight(overrides: Record<string, unknown> = {}) {
      const { airline, actor } = await newAirline();
      const flight = await flights.create(
        flightData(airline._id, {
          cabins: [cabinData({ seatsBooked: 40 })],
          ...overrides,
        }),
      );
      return { actor, flightId: flight.id as string };
    }

    it('adds a cabin with every seat available, after bookings exist', async () => {
      const { actor, flightId } = await ownFlight();

      const flight = await service.addCabin(
        actor,
        flightId,
        cabin({ class: CabinClass.FIRST, totalSeats: 8, price: 90000 }),
      );

      expect(flight.cabins).toHaveLength(2);
      expect(flight.cabins[1]).toMatchObject({
        class: CabinClass.FIRST,
        totalSeats: 8,
        seatsBooked: 0,
        seatsHeld: 0,
        seatsAvailable: 8,
        price: 90000,
        freeBagsPerPassenger: 1,
        maxBagWeightKg: 23,
      });
      expect(flight.cabins[0].seatsBooked).toBe(40);
    });

    it("starts with no chosen seats and keeps the other cabins' seats (FLT-28)", async () => {
      const { actor, flightId } = await ownFlight();
      const economy = (await flights.findById(flightId))!.cabins[0];
      await seats().reserveSeats(
        flightId,
        economy._id.toString(),
        ['1A'],
        new Types.ObjectId().toString(),
      );

      const flight = await service.addCabin(
        actor,
        flightId,
        cabin({ class: CabinClass.FIRST, totalSeats: 8 }),
      );

      expect(flight.cabins[1].seatAssignments).toEqual([]);
      expect(flight.cabins[0].seatAssignments.map((s) => s.seat)).toEqual([
        '1A',
      ]);
      const raw = await flights.collection.findOne({ _id: flight._id });
      expect(raw?.cabins[1].seatAssignments).toEqual([]);
    });

    it('409s for a class the flight already has', async () => {
      const { actor, flightId } = await ownFlight();

      await rejects(
        service.addCabin(actor, flightId, cabin()),
        ConflictException,
        'This flight already has a Economy cabin',
      );
    });

    it('lets only one of two concurrent requests add the same class', async () => {
      const { actor, flightId } = await ownFlight();
      const business = cabin({ class: CabinClass.BUSINESS });

      const results = await Promise.allSettled([
        service.addCabin(actor, flightId, business),
        service.addCabin(actor, flightId, business),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      const saved = await flights.findById(flightId);
      expect(
        saved!.cabins.filter((c) => c.class === CabinClass.BUSINESS),
      ).toHaveLength(1);
    });

    it.each([FlightStatus.CANCELLED, FlightStatus.DEPARTED])(
      '400s on a %s flight',
      async (status) => {
        const { actor, flightId } = await ownFlight({ status });

        await rejects(
          service.addCabin(actor, flightId, cabin({ class: CabinClass.FIRST })),
          BadRequestException,
          'Only Scheduled flights that have not departed can be changed',
        );
      },
    );

    it('400s on a Scheduled flight whose departure has passed', async () => {
      const departure = new Date(Date.now() - 60_000);
      const { actor, flightId } = await ownFlight({
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3_600_000),
      });

      await rejects(
        service.addCabin(actor, flightId, cabin({ class: CabinClass.FIRST })),
        BadRequestException,
        'Only Scheduled flights that have not departed can be changed',
      );
    });

    it("403s for another airline's moderator", async () => {
      const { flightId } = await ownFlight();
      const other = moderatorOf(new Types.ObjectId().toString());

      await rejects(
        service.addCabin(other, flightId, cabin({ class: CabinClass.FIRST })),
        ForbiddenException,
      );
    });

    it('404s for an unknown flight', async () => {
      const { actor } = await newAirline();

      await rejects(
        service.addCabin(actor, new Types.ObjectId().toString(), cabin()),
        NotFoundException,
        'Flight not found',
      );
    });
  });

  describe('updateCabin', () => {
    async function ownCabin(cabinOverrides: Record<string, unknown> = {}) {
      const { airline, actor } = await newAirline();
      const flight = await flights.create(
        flightData(airline._id, {
          cabins: [cabinData({ totalSeats: 10, ...cabinOverrides })],
        }),
      );
      return {
        actor,
        flightId: flight.id as string,
        cabinId: flight.cabins[0]._id.toString(),
      };
    }
    const savedCabin = async (flightId: string) =>
      (await flights.findById(flightId))!.cabins[0];

    it('400s for an empty body', async () => {
      const { actor, flightId, cabinId } = await ownCabin();

      await rejects(
        service.updateCabin(actor, flightId, cabinId, {}),
        BadRequestException,
        'Send price, totalSeats or both',
      );
    });

    it('raises the seat count and the available seats together', async () => {
      const { actor, flightId, cabinId } = await ownCabin({ seatsBooked: 3 });

      const flight = await service.updateCabin(actor, flightId, cabinId, {
        totalSeats: 15,
      });

      expect(flight.cabins[0]).toMatchObject({
        totalSeats: 15,
        seatsBooked: 3,
        seatsAvailable: 12,
      });
    });

    it('lowers the seat count down to exactly booked + held', async () => {
      const { actor, flightId, cabinId } = await ownCabin({
        seatsBooked: 3,
        seatsHeld: 2,
      });

      const flight = await service.updateCabin(actor, flightId, cabinId, {
        totalSeats: 5,
      });

      expect(flight.cabins[0]).toMatchObject({
        totalSeats: 5,
        seatsAvailable: 0,
      });
    });

    it('409s below booked + held and changes nothing, not even the price', async () => {
      const { actor, flightId, cabinId } = await ownCabin({
        seatsBooked: 3,
        seatsHeld: 2,
      });

      await rejects(
        service.updateCabin(actor, flightId, cabinId, {
          totalSeats: 4,
          price: 1,
        }),
        ConflictException,
        'totalSeats cannot go below the 5 seats already booked or held',
      );
      expect(await savedCabin(flightId)).toMatchObject({
        totalSeats: 10,
        seatsAvailable: 5,
        price: 15000,
      });
    });

    it('409s when a booking lands between the read and the write', async () => {
      const { actor, flightId, cabinId } = await ownCabin();
      const original = flights.updateOne.bind(flights);
      // Simulates Member 3 booking 8 seats just before our conditional write.
      jest.spyOn(flights, 'updateOne').mockImplementationOnce(((
        filter: object,
        update: object,
      ) =>
        flights.collection
          .updateOne(
            { 'cabins._id': new Types.ObjectId(cabinId) },
            {
              $inc: {
                'cabins.$.seatsBooked': 8,
                'cabins.$.seatsAvailable': -8,
              },
            },
          )
          .then(() => original(filter, update))) as never);

      await rejects(
        service.updateCabin(actor, flightId, cabinId, { totalSeats: 4 }),
        ConflictException,
        'totalSeats cannot go below the 8 seats already booked or held',
      );
      expect(await savedCabin(flightId)).toMatchObject({
        totalSeats: 10,
        seatsBooked: 8,
        seatsAvailable: 2,
      });
    });

    it('changes only the price', async () => {
      const { actor, flightId, cabinId } = await ownCabin({ seatsBooked: 2 });

      const flight = await service.updateCabin(actor, flightId, cabinId, {
        price: 9999,
      });

      expect(flight.cabins[0]).toMatchObject({
        price: 9999,
        totalSeats: 10,
        seatsAvailable: 8,
      });
    });

    it('returns the flight unchanged for the same seat count', async () => {
      const { actor, flightId, cabinId } = await ownCabin();

      const flight = await service.updateCabin(actor, flightId, cabinId, {
        totalSeats: 10,
      });

      expect(flight.cabins[0].totalSeats).toBe(10);
    });

    it('404s for an unknown cabin', async () => {
      const { actor, flightId } = await ownCabin();

      await rejects(
        service.updateCabin(actor, flightId, new Types.ObjectId().toString(), {
          price: 1,
        }),
        NotFoundException,
        'Cabin not found',
      );
    });

    it('400s on a Cancelled flight', async () => {
      const { actor, flightId, cabinId } = await ownCabin();
      await flights.updateOne(
        { _id: flightId },
        { status: FlightStatus.CANCELLED },
      );

      await rejects(
        service.updateCabin(actor, flightId, cabinId, { price: 1 }),
        BadRequestException,
        'Only Scheduled flights that have not departed can be changed',
      );
    });

    it("403s for another airline's moderator", async () => {
      const { flightId, cabinId } = await ownCabin();

      await rejects(
        service.updateCabin(
          moderatorOf(new Types.ObjectId().toString()),
          flightId,
          cabinId,
          { price: 1 },
        ),
        ForbiddenException,
      );
    });

    // 10 Economy seats are 1A-1F and 2A-2D; lowering to 7 removes 2B-2D.
    describe('chosen seats (FLT-28, team decision)', () => {
      const booking = () => new Types.ObjectId().toString();
      const chosenSeats = async (flightId: string) =>
        (await savedCabin(flightId)).seatAssignments.map((s) => s.seat).sort();

      it('409s when lowering would remove a chosen seat, and changes nothing', async () => {
        const { actor, flightId, cabinId } = await ownCabin({ seatsHeld: 2 });
        await seats().reserveSeats(flightId, cabinId, ['2D'], booking());
        await seats().reserveSeats(flightId, cabinId, ['2B'], booking());

        await rejects(
          service.updateCabin(actor, flightId, cabinId, {
            totalSeats: 7,
            price: 1,
          }),
          ConflictException,
          'totalSeats cannot remove seats chosen by passengers: 2B, 2D',
        );
        expect(await savedCabin(flightId)).toMatchObject({
          totalSeats: 10,
          price: 15000,
        });
        expect(await chosenSeats(flightId)).toEqual(['2B', '2D']);
      });

      it('lowers over free seats and keeps the chosen ones', async () => {
        const { actor, flightId, cabinId } = await ownCabin({ seatsHeld: 1 });
        await seats().reserveSeats(flightId, cabinId, ['1A'], booking());

        const flight = await service.updateCabin(actor, flightId, cabinId, {
          totalSeats: 7,
        });

        expect(flight.cabins[0].totalSeats).toBe(7);
        expect(await chosenSeats(flightId)).toEqual(['1A']);
      });

      it('raises the seat count and keeps the chosen seats', async () => {
        const { actor, flightId, cabinId } = await ownCabin({ seatsHeld: 1 });
        await seats().reserveSeats(flightId, cabinId, ['2D'], booking());

        await service.updateCabin(actor, flightId, cabinId, { totalSeats: 20 });

        expect(await chosenSeats(flightId)).toEqual(['2D']);
      });

      it('409s when a seat is chosen between the read and the write', async () => {
        const { actor, flightId, cabinId } = await ownCabin({ seatsHeld: 1 });
        const original = flights.updateOne.bind(flights);
        // Simulates Member 3 choosing 2C just before our conditional write.
        jest.spyOn(flights, 'updateOne').mockImplementationOnce(((
          filter: object,
          update: object,
        ) =>
          seats()
            .reserveSeats(flightId, cabinId, ['2C'], booking())
            .then(() => original(filter, update))) as never);

        await rejects(
          service.updateCabin(actor, flightId, cabinId, { totalSeats: 7 }),
          ConflictException,
          'totalSeats cannot remove seats chosen by passengers: 2C',
        );
        expect((await savedCabin(flightId)).totalSeats).toBe(10);
        expect(await chosenSeats(flightId)).toEqual(['2C']);
      });

      it('lowers a cabin saved before seat selection', async () => {
        const { actor, flightId, cabinId } = await ownCabin();
        await flights.collection.updateOne(
          { _id: new Types.ObjectId(flightId) },
          { $unset: { 'cabins.$[].seatAssignments': '' } },
        );

        const flight = await service.updateCabin(actor, flightId, cabinId, {
          totalSeats: 7,
        });

        expect(flight.cabins[0].totalSeats).toBe(7);
      });
    });
  });
});
