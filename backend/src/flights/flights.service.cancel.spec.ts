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
import { NOTIFIER } from '../integration/payment.ports';
import { ProviderType, Role } from '../users/user.enums';
import { SearchFlightsDto } from './dto/search-flights.dto';
import { CabinClass, FlightStatus } from './flight.enums';
import { FlightSeatsService } from './flight-seats.service';
import { FlightsModule } from './flights.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { AirportView, BOOKINGS, REFERENCE_DATA } from './flights.ports';
import { FlightsService } from './flights.service';
import { Airline } from './schemas/airline.schema';
import { Flight } from './schemas/flight.schema';
import { cabinData, flightData } from '../../test/flights/fixtures';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';

const AIRPORTS: Record<string, Partial<AirportView>> = {
  CAI: { iataCode: 'CAI', timeZone: 'Africa/Cairo' },
  DXB: { iataCode: 'DXB', timeZone: 'Asia/Dubai' },
};

const HOUR = 60 * 60 * 1000;

// A real database, because the cancellation relies on a conditional update.
describe('FlightsService cancel (FLT-06)', () => {
  const bookings = {
    hasAnyBooking: jest.fn(),
    getConfirmedPassengerUserIds: jest.fn(),
    syncFlightSchedule: jest.fn(async (_flightId: string) => 0),
    cancelAllForFlight: jest.fn(async (_flightId: string) => ({
      cancelledCount: 0,
    })),
    seatsNeeded: jest.fn(),
  };
  const notifier = { notify: jest.fn() };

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
      .useValue({
        findByIata: async (code: string) => AIRPORTS[code] ?? null,
        listAirports: jest.fn(),
      })
      .overrideProvider(BOOKINGS)
      .useValue(bookings)
      .overrideProvider(FlightBookingsService)
      .useValue(bookings)
      .overrideProvider(NOTIFIER)
      .useValue(notifier)
      .compile();
    moduleRef.useLogger(false);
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
    jest.clearAllMocks();
    bookings.cancelAllForFlight.mockImplementation(async () => ({
      cancelledCount: 0,
    }));
    await Promise.all([flights.deleteMany({}), airlines.deleteMany({})]);
  });

  const moderatorOf = (airlineId: string) => ({
    id: new Types.ObjectId().toString(),
    role: Role.AIRLINE_MODERATOR,
    assignedProvider: { type: ProviderType.AIRLINE, id: airlineId },
  });

  let codeCounter = 0;
  async function newFlight(
    overrides: Record<string, unknown> = {},
    airlineOverrides: Record<string, unknown> = {},
  ) {
    const airline = await airlines.create({
      name: 'EgyptAir',
      code: `C${codeCounter++}`,
      ...airlineOverrides,
    });
    const flight = await flights.create(
      flightData(airline._id, {
        departureLocalDate: '2099-12-01',
        ...overrides,
      }),
    );
    return {
      actor: moderatorOf(airline.id as string),
      flightId: flight.id as string,
    };
  }

  async function rejects(
    promise: Promise<unknown>,
    type: new (...args: never[]) => HttpException,
    message?: RegExp,
  ) {
    const error = await promise.then(
      () => {
        throw new Error('Expected the call to fail');
      },
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(type);
    if (message) expect((error as HttpException).message).toMatch(message);
  }

  it('cancels a Scheduled flight, then cancels its bookings', async () => {
    const { actor, flightId } = await newFlight();
    bookings.cancelAllForFlight.mockImplementation(async () => ({
      cancelledCount: 3,
    }));
    const before = Date.now();

    const { flight, cancelledCount } = await service.cancel(actor, flightId);

    expect(flight.status).toBe(FlightStatus.CANCELLED);
    expect(flight.cancelledAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(cancelledCount).toBe(3);
    expect(bookings.cancelAllForFlight).toHaveBeenCalledTimes(1);
    expect(bookings.cancelAllForFlight).toHaveBeenCalledWith(flightId);
    // The service itself sends nothing: Member 3 notifies the passengers.
    expect(notifier.notify).not.toHaveBeenCalled();
  });

  it('removes the cancelled flight from search (FLT-11)', async () => {
    const { actor, flightId } = await newFlight();
    const dto = {
      from: 'CAI',
      to: 'DXB',
      date: '2099-12-01',
      adults: 1,
    } as SearchFlightsDto;
    expect((await service.searchFlights(dto, 1)).outbound.total).toBe(1);

    await service.cancel(actor, flightId);

    expect((await service.searchFlights(dto, 1)).outbound.data).toEqual([]);
  });

  it('404s for an unknown flight', async () => {
    const { actor } = await newFlight();
    await rejects(
      service.cancel(actor, new Types.ObjectId().toString()),
      NotFoundException,
    );
    expect(bookings.cancelAllForFlight).not.toHaveBeenCalled();
  });

  it("403s for another airline's moderator and leaves the flight", async () => {
    const { flightId } = await newFlight();
    const { actor: other } = await newFlight({ flightNumber: 'XX1' });

    await rejects(service.cancel(other, flightId), ForbiddenException);
    expect((await flights.findById(flightId))!.status).toBe(
      FlightStatus.SCHEDULED,
    );
    expect(bookings.cancelAllForFlight).not.toHaveBeenCalled();
  });

  it('400s for a Departed flight', async () => {
    const { actor, flightId } = await newFlight({
      status: FlightStatus.DEPARTED,
    });
    await rejects(
      service.cancel(actor, flightId),
      BadRequestException,
      /Only Scheduled flights that have not departed/,
    );
    expect(bookings.cancelAllForFlight).not.toHaveBeenCalled();
  });

  it('400s for a Scheduled flight whose departure has passed', async () => {
    const departure = new Date(Date.now() - HOUR);
    const { actor, flightId } = await newFlight({
      departureTimeUtc: departure,
      arrivalTimeUtc: new Date(departure.getTime() + 3 * HOUR),
    });
    await rejects(service.cancel(actor, flightId), BadRequestException);
    expect((await flights.findById(flightId))!.status).toBe(
      FlightStatus.SCHEDULED,
    );
  });

  it("lets a deactivated airline's moderator cancel (D3)", async () => {
    const { actor, flightId } = await newFlight({}, { isActive: false });
    const { flight } = await service.cancel(actor, flightId);
    expect(flight.status).toBe(FlightStatus.CANCELLED);
  });

  describe('chosen seats (FLT-28)', () => {
    const seats = () => moduleRef.get(FlightSeatsService);
    const chosen = async (flightId: string) =>
      (await flights.findById(flightId))!.cabins.map((cabin) =>
        cabin.seatAssignments.map((s) => s.seat),
      );

    it('clears every cabin in the same update that cancels the flight', async () => {
      const { actor, flightId } = await newFlight({
        cabins: [
          cabinData({ seatsHeld: 1, seatsBooked: 1 }),
          cabinData({
            class: CabinClass.BUSINESS,
            totalSeats: 8,
            seatsHeld: 1,
          }),
        ],
      });
      const [economy, business] = (await flights.findById(flightId))!.cabins;
      const paid = new Types.ObjectId().toString();
      await seats().reserveSeats(
        flightId,
        economy._id.toString(),
        ['1A'],
        paid,
      );
      await seats().confirmSeats(flightId, paid);
      await seats().reserveSeats(
        flightId,
        economy._id.toString(),
        ['2B'],
        new Types.ObjectId().toString(),
      );
      await seats().reserveSeats(
        flightId,
        business._id.toString(),
        ['1C'],
        new Types.ObjectId().toString(),
      );
      // Seats are already cleared when Member 3 runs, so his
      // releaseSeats calls find nothing left to free.
      bookings.cancelAllForFlight.mockImplementation(async () => {
        expect(await chosen(flightId)).toEqual([[], []]);
        return { cancelledCount: 0 };
      });

      await service.cancel(actor, flightId);

      expect(bookings.cancelAllForFlight).toHaveBeenCalledTimes(1);
      expect(await chosen(flightId)).toEqual([[], []]);
    });

    it('leaves the seat counters to Member 3', async () => {
      const { actor, flightId } = await newFlight({
        cabins: [cabinData({ seatsHeld: 2, seatsBooked: 3 })],
      });

      await service.cancel(actor, flightId);

      expect((await flights.findById(flightId))!.cabins[0]).toMatchObject({
        seatsHeld: 2,
        seatsBooked: 3,
        seatsAvailable: 95,
      });
    });

    it('cancels a flight saved before seat selection', async () => {
      const { actor, flightId } = await newFlight();
      await flights.collection.updateOne(
        { _id: new Types.ObjectId(flightId) },
        { $unset: { 'cabins.$[].seatAssignments': '' } },
      );

      const { flight } = await service.cancel(actor, flightId);

      expect(flight.status).toBe(FlightStatus.CANCELLED);
      expect(flight.cabins[0].seatAssignments).toEqual([]);
    });

    it('a retry on a Cancelled flight still works and no seat can be chosen', async () => {
      const { actor, flightId } = await newFlight();
      const cabinId = (await flights.findById(flightId))!.cabins[0]._id;
      await service.cancel(actor, flightId);

      await expect(service.cancel(actor, flightId)).resolves.toBeDefined();
      await expect(
        seats().reserveSeats(
          flightId,
          cabinId.toString(),
          ['1A'],
          new Types.ObjectId().toString(),
        ),
      ).rejects.toThrow(ConflictException);
      expect(await chosen(flightId)).toEqual([[]]);
    });
  });

  describe('safe retry', () => {
    it('returns the error, keeps the flight Cancelled, and a retry only re-runs cancelAllForFlight', async () => {
      const { actor, flightId } = await newFlight();
      const failure = new Error('refund service down');
      bookings.cancelAllForFlight.mockImplementationOnce(async () => {
        throw failure;
      });

      await expect(service.cancel(actor, flightId)).rejects.toBe(failure);
      const afterFailure = (await flights.findById(flightId))!;
      expect(afterFailure.status).toBe(FlightStatus.CANCELLED);

      bookings.cancelAllForFlight.mockImplementationOnce(async () => ({
        cancelledCount: 2,
      }));
      const { flight, cancelledCount } = await service.cancel(actor, flightId);

      expect(cancelledCount).toBe(2);
      expect(bookings.cancelAllForFlight).toHaveBeenCalledTimes(2);
      // The status is not written again: cancelledAt keeps the first time.
      expect(flight.cancelledAt!.getTime()).toBe(
        afterFailure.cancelledAt!.getTime(),
      );
    });

    it('re-runs on a Cancelled flight after its departure time', async () => {
      const departure = new Date(Date.now() - HOUR);
      const cancelledAt = new Date(Date.now() - 2 * HOUR);
      const { actor, flightId } = await newFlight({
        status: FlightStatus.CANCELLED,
        cancelledAt,
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3 * HOUR),
      });

      const { flight } = await service.cancel(actor, flightId);

      expect(flight.status).toBe(FlightStatus.CANCELLED);
      expect(flight.cancelledAt!.getTime()).toBe(cancelledAt.getTime());
      expect(bookings.cancelAllForFlight).toHaveBeenCalledWith(flightId);
    });

    it('still checks ownership on a retry', async () => {
      const { flightId } = await newFlight({
        status: FlightStatus.CANCELLED,
        cancelledAt: new Date(),
      });
      const { actor: other } = await newFlight({ flightNumber: 'XX1' });

      await rejects(service.cancel(other, flightId), ForbiddenException);
      expect(bookings.cancelAllForFlight).not.toHaveBeenCalled();
    });
  });
});
