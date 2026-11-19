import {
  ConflictException,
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
import { CabinClass, FlightStatus } from './flight.enums';
import { FlightsModule } from './flights.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';
import { FlightsService } from './flights.service';
import { Airline } from './schemas/airline.schema';
import { Flight } from './schemas/flight.schema';
import { cabinData, flightData } from '../../test/flights/fixtures';

describe('FlightsService.findBookable (FLT-22 contract, FLT-30)', () => {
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
    await Promise.all([flights.deleteMany({}), airlines.deleteMany({})]);
  });

  async function setup(
    flightOverrides: Record<string, unknown> = {},
    airlineOverrides: Record<string, unknown> = {},
  ) {
    const airline = await airlines.create({
      name: 'EgyptAir',
      code: 'MS',
      ...airlineOverrides,
    });
    const flight = await flights.create({
      ...flightData(airline._id, {
        cabins: [
          cabinData({ class: CabinClass.ECONOMY }),
          cabinData({ class: CabinClass.BUSINESS, price: 60000 }),
        ],
      }),
      ...flightOverrides,
    });
    return {
      airline,
      flight,
      flightId: flight.id as string,
      economyId: flight.cabins[0]._id.toString(),
      // Undefined when a test replaces the cabins with a single one.
      businessId: flight.cabins[1]?._id.toString() as string,
    };
  }

  async function expectError(
    promise: Promise<unknown>,
    type: typeof NotFoundException | typeof ConflictException,
    message: string,
  ) {
    const error = await promise.then(
      () => {
        throw new Error('Expected findBookable to fail');
      },
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(type);
    expect((error as HttpException).message).toBe(message);
  }

  describe('success', () => {
    it('returns the flight, the requested cabin and the airline', async () => {
      const { airline, flightId, businessId } = await setup();

      const result = await service.findBookable(flightId, businessId);

      expect(result.flight.id).toBe(flightId);
      expect(result.cabin._id.toString()).toBe(businessId);
      expect(result.cabin.class).toBe(CabinClass.BUSINESS);
      expect(result.cabin.price).toBe(60000);
      expect(result.airline.id).toBe(airline.id);
    });

    it('returns the cabin counters Member 3 needs', async () => {
      const { flightId, economyId } = await setup();

      const { cabin } = await service.findBookable(flightId, economyId);

      expect(cabin).toMatchObject({
        totalSeats: 100,
        seatsBooked: 0,
        seatsHeld: 0,
        seatsAvailable: 100,
      });
    });

    it('does not check whether the airline is active', async () => {
      const { flightId, economyId } = await setup({}, { isActive: false });

      const { airline } = await service.findBookable(flightId, economyId);

      expect(airline.isActive).toBe(false);
    });

    it('still returns a cabin with no seats left; seat checks are atomic', async () => {
      const { flightId, economyId } = await setup({
        cabins: [cabinData({ totalSeats: 2, seatsBooked: 2 })],
      });

      const { cabin } = await service.findBookable(flightId, economyId);

      expect(cabin.seatsAvailable).toBe(0);
    });
  });

  describe('404', () => {
    it.each(['not-an-id', '', '123'])(
      'for the malformed flight id "%s"',
      async (id) => {
        const { economyId } = await setup();

        await expectError(
          service.findBookable(id, economyId),
          NotFoundException,
          'Flight not found',
        );
      },
    );

    it('for an unknown flight id', async () => {
      const { economyId } = await setup();

      await expectError(
        service.findBookable(new Types.ObjectId().toString(), economyId),
        NotFoundException,
        'Flight not found',
      );
    });

    it('for a malformed cabin id', async () => {
      const { flightId } = await setup();

      await expectError(
        service.findBookable(flightId, 'not-an-id'),
        NotFoundException,
        'Cabin not found',
      );
    });

    it('for an unknown cabin id', async () => {
      const { flightId } = await setup();

      await expectError(
        service.findBookable(flightId, new Types.ObjectId().toString()),
        NotFoundException,
        'Cabin not found',
      );
    });

    it("for another flight's cabin", async () => {
      const first = await setup();
      const other = await flights.create(
        flightData(first.airline._id, { flightNumber: 'MS202' }),
      );

      await expectError(
        service.findBookable(first.flightId, other.cabins[0]._id.toString()),
        NotFoundException,
        'Cabin not found',
      );
    });

    it('when the airline record no longer exists', async () => {
      const { airline, flightId, economyId } = await setup();
      await airlines.deleteOne({ _id: airline._id });

      await expectError(
        service.findBookable(flightId, economyId),
        NotFoundException,
        'Airline not found',
      );
    });
  });

  describe('409', () => {
    it.each([FlightStatus.CANCELLED, FlightStatus.DEPARTED])(
      'for a %s flight',
      async (status) => {
        const { flightId, economyId } = await setup({ status });

        await expectError(
          service.findBookable(flightId, economyId),
          ConflictException,
          `The flight is ${status} and cannot be booked`,
        );
      },
    );

    it('for a Scheduled flight whose departure has passed', async () => {
      const departure = new Date(Date.now() - 60_000);
      const { flightId, economyId } = await setup({
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3_600_000),
      });

      await expectError(
        service.findBookable(flightId, economyId),
        ConflictException,
        'The flight has already departed',
      );
    });

    it('at the exact departure moment', async () => {
      const { flight, flightId, economyId } = await setup();
      jest
        .spyOn(Date, 'now')
        .mockReturnValue(flight.departureTimeUtc.getTime());

      await expectError(
        service.findBookable(flightId, economyId),
        ConflictException,
        'The flight has already departed',
      );
    });

    it('not 1 ms before departure', async () => {
      const { flight, flightId, economyId } = await setup();
      jest
        .spyOn(Date, 'now')
        .mockReturnValue(flight.departureTimeUtc.getTime() - 1);

      await expect(
        service.findBookable(flightId, economyId),
      ).resolves.toBeDefined();
    });

    it('checks that the flight exists before its status', async () => {
      await expectError(
        service.findBookable(
          new Types.ObjectId().toString(),
          new Types.ObjectId().toString(),
        ),
        NotFoundException,
        'Flight not found',
      );
    });
  });
});
