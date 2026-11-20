import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { DateTime } from 'luxon';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { NOTIFIER } from '../integration/payment.ports';
import { ProviderType, Role } from '../users/user.enums';
import { CreateFlightDto } from './dto/flight.dto';
import { FlightStatusJob } from './flight-status.job';
import { FlightStatus } from './flight.enums';
import { FlightsModule } from './flights.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { AirportView, BOOKINGS, REFERENCE_DATA } from './flights.ports';
import { FlightsService } from './flights.service';
import { Airline } from './schemas/airline.schema';
import { Flight } from './schemas/flight.schema';
import { flightData } from '../../test/flights/fixtures';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';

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
  // Same time zone as DXB: changing DXB to AUH moves no UTC time.
  AUH: airport('AUH', 'Asia/Dubai'),
  LHR: airport('LHR', 'Europe/London'),
  JFK: airport('JFK', 'America/New_York'),
};

/** Next year, so "not in the past" only applies where a test wants it. */
const YEAR = new Date().getUTCFullYear() + 1;

/** London's clock changes next year: the last Sunday of March and October. */
function lastSunday(month: number): string {
  let day = DateTime.utc(YEAR, month, 1).endOf('month').startOf('day');
  while (day.weekday !== 7) day = day.minus({ days: 1 });
  return day.toFormat('yyyy-MM-dd');
}
/** London skips 01:00-02:00 local. */
const GAP_DAY = lastSunday(3);
/** London has 01:00-02:00 local twice: first BST (UTC+1), then GMT. */
const OVERLAP_DAY = lastSunday(10);

const MINUTE = 60_000;

// A real database, because the duplicate rule relies on the unique index and
// the edit on a conditional update. The other members' ports are fakes.
describe('FlightsService update and Departed (FLT-05, FLT-30)', () => {
  const referenceData = {
    findByIata: jest.fn(async (code: string) => AIRPORTS[code] ?? null),
    listAirports: jest.fn(),
  };
  const bookings = {
    hasAnyBooking: jest.fn(async (_flightId: string) => false),
    getConfirmedPassengerUserIds: jest.fn(
      async (_flightId: string): Promise<string[]> => [],
    ),
    syncFlightSchedule: jest.fn(async (_flightId: string) => 0),
    cancelAllForFlight: jest.fn(),
    seatsNeeded: jest.fn(),
  };
  const notifier = {
    notify: jest.fn(
      async (
        _userIds: string[],
        _type: string,
        _payload: Record<string, unknown>,
      ) => undefined,
    ),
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
      .overrideProvider(BOOKINGS)
      .useValue(bookings)
      .overrideProvider(FlightBookingsService)
      .useValue(bookings)
      .overrideProvider(NOTIFIER)
      .useValue(notifier)
      .compile();
    // Nest's logger would print the expected notification errors.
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
    bookings.hasAnyBooking.mockImplementation(async () => false);
    bookings.getConfirmedPassengerUserIds.mockImplementation(async () => []);
    bookings.syncFlightSchedule.mockImplementation(async () => 0);
    notifier.notify.mockImplementation(async () => undefined);
    await Promise.all([flights.deleteMany({}), airlines.deleteMany({})]);
  });

  const moderatorOf = (airlineId: string) => ({
    id: new Types.ObjectId().toString(),
    role: Role.AIRLINE_MODERATOR,
    assignedProvider: { type: ProviderType.AIRLINE, id: airlineId },
  });

  let codeCounter = 0;
  async function newAirline(overrides: Record<string, unknown> = {}) {
    const airline = await airlines.create({
      name: 'EgyptAir',
      code: `B${codeCounter++}`,
      ...overrides,
    });
    return { airline, actor: moderatorOf(airline.id as string) };
  }

  /** CAI 10:00 (08:00Z) to DXB 14:30 (10:30Z) on 1 Dec next year. */
  const createDto = (
    overrides: Partial<CreateFlightDto> = {},
  ): CreateFlightDto => ({
    flightNumber: 'MS985',
    departureAirport: 'CAI',
    arrivalAirport: 'DXB',
    departureLocal: `${YEAR}-12-01T10:00`,
    arrivalLocal: `${YEAR}-12-01T14:30`,
    ...overrides,
  });

  /** A flight created through the service, so the stored values are real. */
  async function newFlight(overrides: Partial<CreateFlightDto> = {}) {
    const { airline, actor } = await newAirline();
    const flight = await service.create(actor, createDto(overrides));
    return { airline, actor, flight, flightId: flight.id as string };
  }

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

  describe('update: access and status', () => {
    it('400s for an empty body', async () => {
      const { actor, flightId } = await newFlight();
      await rejects(
        service.update(actor, flightId, {}),
        BadRequestException,
        /Send departureLocal/,
      );
    });

    it('404s for an unknown flight', async () => {
      const { actor } = await newAirline();
      await rejects(
        service.update(actor, new Types.ObjectId().toString(), {
          departureLocal: `${YEAR}-12-01T11:00`,
        }),
        NotFoundException,
      );
    });

    it("403s for another airline's moderator", async () => {
      const { flightId } = await newFlight();
      const { actor: other } = await newAirline();
      await rejects(
        service.update(other, flightId, {
          departureLocal: `${YEAR}-12-01T11:00`,
        }),
        ForbiddenException,
      );
    });

    it.each([FlightStatus.CANCELLED, FlightStatus.DEPARTED])(
      '400s for a %s flight',
      async (status) => {
        const { actor, flightId } = await newFlight();
        await flights.updateOne({ _id: flightId }, { status });
        await rejects(
          service.update(actor, flightId, {
            departureLocal: `${YEAR}-12-01T11:00`,
          }),
          BadRequestException,
          /Only Scheduled flights/,
        );
      },
    );

    it('400s for a Scheduled flight whose departure has passed', async () => {
      const { airline, actor } = await newAirline();
      const past = new Date(Date.now() - 60 * MINUTE);
      const flight = await flights.create(
        flightData(airline._id, {
          departureTimeUtc: past,
          arrivalTimeUtc: new Date(past.getTime() + 180 * MINUTE),
        }),
      );
      await rejects(
        service.update(actor, flight.id as string, {
          departureLocal: `${YEAR}-12-01T11:00`,
        }),
        BadRequestException,
        /Only Scheduled flights/,
      );
    });

    it("lets a deactivated airline's moderator edit (team decision D3)", async () => {
      const { airline, actor, flightId } = await newFlight();
      await airlines.updateOne({ _id: airline._id }, { isActive: false });

      const updated = await service.update(actor, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      });
      expect(updated.departureTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T09:00:00.000Z`,
      );
    });
  });

  describe('update: times and airports', () => {
    it('recomputes UTC, the local date and the duration; the other time keeps its value', async () => {
      const { actor, flightId } = await newFlight();

      // Cairo 30 Nov 23:00 = 21:00Z; DXB arrival stays 1 Dec 14:30 = 10:30Z.
      const updated = await service.update(actor, flightId, {
        departureLocal: `${YEAR}-11-30T23:00`,
      });
      expect(updated.departureTimeUtc.toISOString()).toBe(
        `${YEAR}-11-30T21:00:00.000Z`,
      );
      expect(updated.arrivalTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T10:30:00.000Z`,
      );
      expect(updated.departureLocalDate).toBe(`${YEAR}-11-30`);
      expect(updated.durationMinutes).toBe(13 * 60 + 30);
    });

    it('keeps the local time when only an airport changes and recomputes UTC and the time zone', async () => {
      const { actor, flightId } = await newFlight();

      // Departure stays 10:00 local, now in London (GMT in December) = 10:00Z.
      const updated = await service.update(actor, flightId, {
        departureAirport: 'LHR',
      });
      expect(updated.departureAirport).toBe('LHR');
      expect(updated.departureTimeZone).toBe('Europe/London');
      expect(updated.departureTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T10:00:00.000Z`,
      );
      expect(updated.arrivalTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T10:30:00.000Z`,
      );
      expect(updated.durationMinutes).toBe(30);
      expect(updated.departureLocalDate).toBe(`${YEAR}-12-01`);
    });

    it('400s for an airport that is not in the list', async () => {
      const { actor, flightId } = await newFlight();
      await rejects(
        service.update(actor, flightId, { arrivalAirport: 'ZZZ' }),
        BadRequestException,
        /not in the list of airports/,
      );
    });

    it('400s when the airports end up the same', async () => {
      const { actor, flightId } = await newFlight();
      await rejects(
        service.update(actor, flightId, { arrivalAirport: 'CAI' }),
        BadRequestException,
        /must differ/,
      );
    });

    it('400s when the arrival is not after the departure (UTC)', async () => {
      const { actor, flightId } = await newFlight();
      // DXB 12:00 = 08:00Z, the same instant as the departure.
      await rejects(
        service.update(actor, flightId, {
          arrivalLocal: `${YEAR}-12-01T12:00`,
        }),
        BadRequestException,
        /arrival must be after/,
      );
    });

    it('400s for a departure in the past', async () => {
      const { actor, flightId } = await newFlight();
      const lastYear = new Date().getUTCFullYear() - 1;
      await rejects(
        service.update(actor, flightId, {
          departureLocal: `${lastYear}-12-01T10:00`,
        }),
        BadRequestException,
        /cannot be in the past/,
      );
    });

    it('400s for a departure in a DST gap', async () => {
      const { actor, flightId } = await newFlight({
        departureAirport: 'LHR',
        arrivalAirport: 'CAI',
        departureLocal: `${GAP_DAY}T10:00`,
        arrivalLocal: `${GAP_DAY}T17:00`,
      });
      await rejects(
        service.update(actor, flightId, { departureLocal: `${GAP_DAY}T01:30` }),
        BadRequestException,
        /does not exist in Europe\/London/,
      );
    });

    it('400s for an arrival in a DST gap', async () => {
      const { actor, flightId } = await newFlight({
        departureAirport: 'CAI',
        arrivalAirport: 'LHR',
        departureLocal: `${GAP_DAY}T00:30`,
        arrivalLocal: `${GAP_DAY}T05:00`,
      });
      await rejects(
        service.update(actor, flightId, { arrivalLocal: `${GAP_DAY}T01:30` }),
        BadRequestException,
        /arrivalLocal .* does not exist/,
      );
    });

    it('uses the earlier instant for a time in a DST overlap', async () => {
      const { actor, flightId } = await newFlight({
        departureAirport: 'LHR',
        arrivalAirport: 'CAI',
        departureLocal: `${OVERLAP_DAY}T10:00`,
        arrivalLocal: `${OVERLAP_DAY}T17:00`,
      });
      const updated = await service.update(actor, flightId, {
        departureLocal: `${OVERLAP_DAY}T01:30`,
      });
      // 01:30 BST (00:30Z), not 01:30 GMT (01:30Z).
      expect(updated.departureTimeUtc.toISOString()).toBe(
        `${OVERLAP_DAY}T00:30:00.000Z`,
      );
    });

    it('409s when the new local date repeats the flight number', async () => {
      const { actor } = await newAirline();
      await service.create(actor, createDto());
      const second = await service.create(
        actor,
        createDto({
          departureLocal: `${YEAR}-12-02T10:00`,
          arrivalLocal: `${YEAR}-12-02T14:30`,
        }),
      );

      // Moving the 2 Dec flight to 1 Dec would make two MS985 on 1 Dec.
      await rejects(
        service.update(actor, second.id as string, {
          departureLocal: `${YEAR}-12-01T09:00`,
          arrivalLocal: `${YEAR}-12-01T13:00`,
        }),
        ConflictException,
        /already has a flight with this number/,
      );
      const unchanged = await flights.findById(second.id);
      expect(unchanged?.departureLocalDate).toBe(`${YEAR}-12-02`);
    });
  });

  describe('update: airports locked by bookings', () => {
    it('409s for an airport change once the flight has any booking', async () => {
      const { actor, flightId } = await newFlight();
      bookings.hasAnyBooking.mockImplementation(async () => true);

      await rejects(
        service.update(actor, flightId, { arrivalAirport: 'LHR' }),
        ConflictException,
        /airports cannot be changed/,
      );
      expect(bookings.hasAnyBooking).toHaveBeenCalledWith(flightId);
      const unchanged = await flights.findById(flightId);
      expect(unchanged?.arrivalAirport).toBe('DXB');
    });

    it('still allows a time change, and resending the same airports, on a booked flight', async () => {
      const { actor, flightId } = await newFlight();
      bookings.hasAnyBooking.mockImplementation(async () => true);

      const updated = await service.update(actor, flightId, {
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        departureLocal: `${YEAR}-12-01T11:00`,
      });
      expect(updated.departureTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T09:00:00.000Z`,
      );
      expect(bookings.hasAnyBooking).not.toHaveBeenCalled();
    });
  });

  describe('update: schedule-change notification', () => {
    it('notifies Confirmed passengers with the old and new UTC and local times (GEN-06)', async () => {
      const { actor, flightId } = await newFlight();
      bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
        'user-1',
        'user-2',
      ]);

      await service.update(actor, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
        arrivalLocal: `${YEAR}-12-01T15:30`,
      });

      expect(bookings.getConfirmedPassengerUserIds).toHaveBeenCalledWith(
        flightId,
      );
      expect(notifier.notify).toHaveBeenCalledTimes(1);
      expect(notifier.notify).toHaveBeenCalledWith(
        ['user-1', 'user-2'],
        'FLIGHT_SCHEDULE_CHANGED',
        {
          flightId,
          flightNumber: 'MS985',
          oldDeparture: `${YEAR}-12-01T08:00:00.000Z`,
          newDeparture: `${YEAR}-12-01T09:00:00.000Z`,
          oldArrival: `${YEAR}-12-01T10:30:00.000Z`,
          newArrival: `${YEAR}-12-01T11:30:00.000Z`,
          // Cairo is UTC+2 and Dubai UTC+4: each uses its own airport's zone.
          oldDepartureLocal: `${YEAR}-12-01T10:00:00`,
          newDepartureLocal: `${YEAR}-12-01T11:00:00`,
          oldArrivalLocal: `${YEAR}-12-01T14:30:00`,
          newArrivalLocal: `${YEAR}-12-01T15:30:00`,
          departureTimeZone: 'Africa/Cairo',
          arrivalTimeZone: 'Asia/Dubai',
        },
      );
    });

    it('gives each local time at its own offset across a daylight-saving change (GEN-06)', async () => {
      // London is GMT (UTC+0) the day before the March change, BST (UTC+1) on it.
      const dayBefore = DateTime.fromISO(GAP_DAY)
        .minus({ days: 1 })
        .toFormat('yyyy-MM-dd');
      const { actor, flightId } = await newFlight({
        departureAirport: 'LHR',
        departureLocal: `${dayBefore}T10:00`,
        arrivalLocal: `${dayBefore}T20:00`,
      });
      bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
        'user-1',
      ]);

      await service.update(actor, flightId, {
        departureLocal: `${GAP_DAY}T10:00`,
        arrivalLocal: `${GAP_DAY}T20:00`,
      });

      expect(notifier.notify).toHaveBeenCalledWith(
        ['user-1'],
        'FLIGHT_SCHEDULE_CHANGED',
        expect.objectContaining({
          oldDeparture: `${dayBefore}T10:00:00.000Z`,
          newDeparture: `${GAP_DAY}T09:00:00.000Z`,
          oldDepartureLocal: `${dayBefore}T10:00:00`,
          newDepartureLocal: `${GAP_DAY}T10:00:00`,
          oldArrivalLocal: `${dayBefore}T20:00:00`,
          newArrivalLocal: `${GAP_DAY}T20:00:00`,
          departureTimeZone: 'Europe/London',
          arrivalTimeZone: 'Asia/Dubai',
        }),
      );
    });

    it('does not notify when no time changes (airport in the same time zone)', async () => {
      const { actor, flightId } = await newFlight();
      bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
        'user-1',
      ]);

      const updated = await service.update(actor, flightId, {
        arrivalAirport: 'AUH',
      });
      expect(updated.arrivalAirport).toBe('AUH');
      expect(updated.arrivalTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T10:30:00.000Z`,
      );
      expect(bookings.getConfirmedPassengerUserIds).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('does not notify when the same local time is sent again', async () => {
      const { actor, flightId } = await newFlight();
      bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
        'user-1',
      ]);

      await service.update(actor, flightId, {
        departureLocal: `${YEAR}-12-01T10:00`,
      });
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('does not call notify when nobody has a Confirmed booking', async () => {
      const { actor, flightId } = await newFlight();
      await service.update(actor, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      });
      expect(bookings.getConfirmedPassengerUserIds).toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('still saves and resolves when notify fails', async () => {
      const { actor, flightId } = await newFlight();
      bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
        'user-1',
      ]);
      notifier.notify.mockImplementation(async () => {
        throw new Error('notifications are down');
      });

      const updated = await service.update(actor, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      });
      expect(updated.departureTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T09:00:00.000Z`,
      );
      expect(notifier.notify).toHaveBeenCalledTimes(1);
      const stored = await flights.findById(flightId);
      expect(stored?.departureTimeUtc.toISOString()).toBe(
        `${YEAR}-12-01T09:00:00.000Z`,
      );
    });

    it('still saves and resolves when the passenger lookup fails', async () => {
      const { actor, flightId } = await newFlight();
      bookings.getConfirmedPassengerUserIds.mockImplementation(async () => {
        throw new Error('bookings are down');
      });

      await expect(
        service.update(actor, flightId, {
          departureLocal: `${YEAR}-12-01T11:00`,
        }),
      ).resolves.toBeDefined();
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe("update: booking time sync (FLT-05, Member 3's syncFlightSchedule)", () => {
    it('syncs the bookings once with the flight id, before notifying', async () => {
      const { actor, flightId } = await newFlight();
      bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
        'user-1',
      ]);

      await service.update(actor, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      });

      expect(bookings.syncFlightSchedule).toHaveBeenCalledTimes(1);
      expect(bookings.syncFlightSchedule).toHaveBeenCalledWith(flightId);
      expect(notifier.notify).toHaveBeenCalledTimes(1);
      expect(
        bookings.syncFlightSchedule.mock.invocationCallOrder[0],
      ).toBeLessThan(notifier.notify.mock.invocationCallOrder[0]);
    });

    it('does not sync when only an airport in the same time zone changes', async () => {
      const { actor, flightId } = await newFlight();

      await service.update(actor, flightId, { arrivalAirport: 'AUH' });

      expect(bookings.syncFlightSchedule).not.toHaveBeenCalled();
    });

    it('does not sync when the same local time is sent again', async () => {
      const { actor, flightId } = await newFlight();

      await service.update(actor, flightId, {
        departureLocal: `${YEAR}-12-01T10:00`,
      });

      expect(bookings.syncFlightSchedule).not.toHaveBeenCalled();
    });

    it('logs a failed sync, still saves the edit and still notifies', async () => {
      const logError = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      try {
        const { actor, flightId } = await newFlight();
        bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
          'user-1',
        ]);
        bookings.syncFlightSchedule.mockImplementation(async () => {
          throw new Error('bookings are down');
        });

        const updated = await service.update(actor, flightId, {
          departureLocal: `${YEAR}-12-01T11:00`,
        });

        expect(updated.departureTimeUtc.toISOString()).toBe(
          `${YEAR}-12-01T09:00:00.000Z`,
        );
        const stored = await flights.findById(flightId);
        expect(stored?.departureTimeUtc.toISOString()).toBe(
          `${YEAR}-12-01T09:00:00.000Z`,
        );
        expect(logError).toHaveBeenCalledWith(
          `Booking time sync failed for flight ${flightId}`,
          expect.stringContaining('bookings are down'),
        );
        expect(notifier.notify).toHaveBeenCalledTimes(1);
      } finally {
        logError.mockRestore();
      }
    });
  });

  describe('markDeparted (FLT-30)', () => {
    async function insert(
      airlineId: Types.ObjectId,
      flightNumber: string,
      departure: Date,
      status = FlightStatus.SCHEDULED,
    ) {
      return flights.create(
        flightData(airlineId, {
          flightNumber,
          status,
          departureTimeUtc: departure,
          arrivalTimeUtc: new Date(departure.getTime() + 180 * MINUTE),
        }),
      );
    }

    it('marks Scheduled flights departing at or before now, and nothing else', async () => {
      const { airline } = await newAirline();
      const now = new Date(Date.now() + 60 * MINUTE);
      const atNow = await insert(airline._id, 'F1', now);
      const before = await insert(
        airline._id,
        'F2',
        new Date(now.getTime() - 1),
      );
      const after = await insert(
        airline._id,
        'F3',
        new Date(now.getTime() + 1),
      );
      const cancelled = await insert(
        airline._id,
        'F4',
        new Date(now.getTime() - MINUTE),
        FlightStatus.CANCELLED,
      );
      const departed = await insert(
        airline._id,
        'F5',
        new Date(now.getTime() - MINUTE),
        FlightStatus.DEPARTED,
      );

      await expect(service.markDeparted(now)).resolves.toBe(2);

      const statusOf = async (id: unknown) =>
        (await flights.findById(id))?.status;
      expect(await statusOf(atNow._id)).toBe(FlightStatus.DEPARTED);
      expect(await statusOf(before._id)).toBe(FlightStatus.DEPARTED);
      expect(await statusOf(after._id)).toBe(FlightStatus.SCHEDULED);
      expect(await statusOf(cancelled._id)).toBe(FlightStatus.CANCELLED);
      expect(await statusOf(departed._id)).toBe(FlightStatus.DEPARTED);

      // A second run changes nothing.
      await expect(service.markDeparted(now)).resolves.toBe(0);
    });

    it('uses the current time by default', async () => {
      const { airline } = await newAirline();
      const past = await insert(airline._id, 'F1', new Date(Date.now() - 1000));
      const future = await insert(
        airline._id,
        'F2',
        new Date(Date.now() + 60 * MINUTE),
      );

      await expect(service.markDeparted()).resolves.toBe(1);
      expect((await flights.findById(past._id))?.status).toBe(
        FlightStatus.DEPARTED,
      );
      expect((await flights.findById(future._id))?.status).toBe(
        FlightStatus.SCHEDULED,
      );
    });

    it('the every-minute job calls markDeparted and does not throw if it fails', async () => {
      const job = moduleRef.get(FlightStatusJob);
      const spy = jest
        .spyOn(service, 'markDeparted')
        .mockResolvedValueOnce(3)
        .mockRejectedValueOnce(new Error('database down'));

      await expect(job.markDeparted()).resolves.toBeUndefined();
      await expect(job.markDeparted()).resolves.toBeUndefined();
      expect(spy).toHaveBeenCalledTimes(2);
      spy.mockRestore();
    });
  });
});
