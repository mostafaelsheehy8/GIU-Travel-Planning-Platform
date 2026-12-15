import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { ProviderType, Role } from '../users/user.enums';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';
import { flightData } from '../../test/flights/fixtures';
import { AirlineActor } from './airlines.service';
import { FlightStatus } from './flight.enums';
import { FlightsModule } from './flights.module';
import { FlightsService } from './flights.service';
import { Airline } from './schemas/airline.schema';
import { Flight } from './schemas/flight.schema';

const HOUR = 60 * 60 * 1000;

describe('FlightsService.listForAirline (airline dashboard list)', () => {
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
    await Promise.all([flights.deleteMany({}), airlines.deleteMany({})]);
  });

  function moderatorOf(airlineId: Types.ObjectId | string): AirlineActor {
    return {
      id: new Types.ObjectId().toString(),
      role: Role.AIRLINE_MODERATOR,
      assignedProvider: {
        type: ProviderType.AIRLINE,
        id: airlineId.toString(),
      },
    };
  }

  /** `count` flights of the airline, departing 1, 2, 3... days from now. */
  async function addFlights(
    airlineId: Types.ObjectId,
    count: number,
    overrides: Record<string, unknown> = {},
  ) {
    const docs = Array.from({ length: count }, (_, i) => {
      const departure = new Date(Date.now() + (i + 1) * 24 * HOUR);
      return flightData(airlineId, {
        flightNumber: `MS${100 + i}`,
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3.5 * HOUR),
        departureLocalDate: departure.toISOString().slice(0, 10),
        ...overrides,
      });
    });
    return flights.insertMany(docs);
  }

  it("lists only the airline's own flights, newest departure first, as FlightResponseDto", async () => {
    const own = await airlines.create({ name: 'EgyptAir', code: 'MS' });
    const other = await airlines.create({ name: 'Emirates', code: 'EK' });
    await addFlights(own._id, 3);
    await addFlights(other._id, 2);

    const page = await service.listForAirline(moderatorOf(own._id), own.id, {
      page: 1,
    });

    expect(page).toMatchObject({
      page: 1,
      pageSize: 10,
      total: 3,
      totalPages: 1,
    });
    expect(page.data.map((f) => f.flightNumber)).toEqual([
      'MS102',
      'MS101',
      'MS100',
    ]);
    expect(page.data.every((f) => f.airlineId === own.id)).toBe(true);
    // GEN-06: the same time shape as the other flight routes.
    expect(page.data[0].departure).toEqual({
      utc: expect.any(String),
      local: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/),
      timeZone: 'Africa/Cairo',
    });
    expect(page.data[0].cabins[0]).toMatchObject({
      price: 15000,
      currency: 'EGP',
    });
  });

  it('filters by status', async () => {
    const own = await airlines.create({ name: 'EgyptAir', code: 'MS' });
    await addFlights(own._id, 2);
    await addFlights(own._id, 1, {
      flightNumber: 'MS900',
      status: FlightStatus.CANCELLED,
      cancelledAt: new Date(),
    });
    const actor = moderatorOf(own._id);

    const cancelled = await service.listForAirline(actor, own.id, {
      status: FlightStatus.CANCELLED,
      page: 1,
    });
    expect(cancelled.total).toBe(1);
    expect(cancelled.data.map((f) => [f.flightNumber, f.status])).toEqual([
      ['MS900', FlightStatus.CANCELLED],
    ]);

    const scheduled = await service.listForAirline(actor, own.id, {
      status: FlightStatus.SCHEDULED,
      page: 1,
    });
    expect(scheduled.total).toBe(2);
    expect(
      scheduled.data.every((f) => f.status === FlightStatus.SCHEDULED),
    ).toBe(true);

    const departed = await service.listForAirline(actor, own.id, {
      status: FlightStatus.DEPARTED,
      page: 1,
    });
    expect(departed).toMatchObject({ data: [], total: 0, totalPages: 0 });
  });

  it('pages 10 at a time without repeating or skipping a flight', async () => {
    const own = await airlines.create({ name: 'EgyptAir', code: 'MS' });
    await addFlights(own._id, 12);
    const actor = moderatorOf(own._id);

    const first = await service.listForAirline(actor, own.id, { page: 1 });
    const second = await service.listForAirline(actor, own.id, { page: 2 });
    const third = await service.listForAirline(actor, own.id, { page: 3 });

    expect(first).toMatchObject({ page: 1, total: 12, totalPages: 2 });
    expect(first.data).toHaveLength(10);
    expect(second).toMatchObject({ page: 2, total: 12, totalPages: 2 });
    expect(second.data).toHaveLength(2);
    expect(third.data).toEqual([]);
    const ids = [...first.data, ...second.data].map((f) => f.id);
    expect(new Set(ids).size).toBe(12);
  });

  it("answers 403 for another airline's moderator, before reading anything", async () => {
    const own = await airlines.create({ name: 'EgyptAir', code: 'MS' });
    const other = await airlines.create({ name: 'Emirates', code: 'EK' });
    const find = jest.spyOn(flights, 'find');

    await expect(
      service.listForAirline(moderatorOf(other._id), own.id, { page: 1 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(find).not.toHaveBeenCalled();
    find.mockRestore();
  });

  it('answers 403 for a moderator with no airline', async () => {
    const own = await airlines.create({ name: 'EgyptAir', code: 'MS' });
    const actor: AirlineActor = {
      id: new Types.ObjectId().toString(),
      role: Role.AIRLINE_MODERATOR,
    };
    await expect(
      service.listForAirline(actor, own.id, { page: 1 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("answers 404 when the moderator's own airline no longer exists", async () => {
    const missing = new Types.ObjectId();
    await expect(
      service.listForAirline(moderatorOf(missing), missing.toString(), {
        page: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("still lists a deactivated airline's flights for its moderator (D3)", async () => {
    const own = await airlines.create({
      name: 'EgyptAir',
      code: 'MS',
      isActive: false,
    });
    await addFlights(own._id, 1);
    const page = await service.listForAirline(moderatorOf(own._id), own.id, {
      page: 1,
    });
    expect(page.total).toBe(1);
  });
});
