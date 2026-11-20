import { Logger } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Types } from 'mongoose';
import { FlightsService } from '../src/flights/flights.service';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
} from './flights/context';

/** Next year, so "not in the past" only applies where a test wants it. */
const YEAR = new Date().getUTCFullYear() + 1;

const flightBody = (overrides: Record<string, unknown> = {}) => ({
  flightNumber: 'MS985',
  departureAirport: 'CAI',
  arrivalAirport: 'DXB',
  departureLocal: `${YEAR}-12-01T10:00`,
  arrivalLocal: `${YEAR}-12-01T14:30`,
  ...overrides,
});

describe('Flight edit and Departed (FLT-05, FLT-30)', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;
  let userCookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    adminCookie = await loginAdmin(ctx);
    const { email } = await registerUser(ctx);
    userCookie = await login(ctx, email);
  });
  afterAll(() => ctx.close());
  beforeEach(() => {
    jest.clearAllMocks();
    const { bookings, notifier } = ctx.flightFakes;
    bookings.hasAnyBooking.mockImplementation(async () => false);
    bookings.getConfirmedPassengerUserIds.mockImplementation(async () => []);
    bookings.syncFlightSchedule.mockImplementation(async () => 0);
    notifier.notify.mockImplementation(async () => undefined);
  });

  /** A fresh airline, its moderator, and one flight (CAI 10:00 to DXB 14:30). */
  async function ownFlight(body: Record<string, unknown> = {}) {
    const airline = await createAirline(ctx, adminCookie);
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', cookie)
      .send(flightBody(body))
      .expect(201);
    return { airline, cookie, flightId: res.body.id as string };
  }
  const patchFlight = (
    cookie: string,
    flightId: string,
    body: Record<string, unknown>,
  ) =>
    ctx
      .http()
      .patch(`/api/flights/${flightId}`)
      .set('Cookie', cookie)
      .send(body);
  const flightsCollection = () => ctx.connection.collection('flights');

  describe('PATCH /api/flights/:id', () => {
    it('changes a time and returns { utc, local, timeZone } times', async () => {
      const { airline, cookie, flightId } = await ownFlight();

      const res = await patchFlight(cookie, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      }).expect(200);

      expect(res.body).toMatchObject({
        id: flightId,
        airlineId: airline.id,
        flightNumber: 'MS985',
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        departure: {
          utc: `${YEAR}-12-01T09:00:00.000Z`,
          local: `${YEAR}-12-01T11:00:00`,
          timeZone: 'Africa/Cairo',
        },
        arrival: {
          utc: `${YEAR}-12-01T10:30:00.000Z`,
          local: `${YEAR}-12-01T14:30:00`,
          timeZone: 'Asia/Dubai',
        },
        departureLocalDate: `${YEAR}-12-01`,
        durationMinutes: 90,
        status: 'Scheduled',
      });
    });

    it('keeps the local time when only an airport changes', async () => {
      const { cookie, flightId } = await ownFlight();

      const res = await patchFlight(cookie, flightId, {
        departureAirport: 'lhr',
      }).expect(200);

      expect(res.body.departure).toEqual({
        utc: `${YEAR}-12-01T10:00:00.000Z`,
        local: `${YEAR}-12-01T10:00:00`,
        timeZone: 'Europe/London',
      });
      expect(res.body.durationMinutes).toBe(30);
    });

    it('400s for an empty body, an unknown field or a bad time', async () => {
      const { cookie, flightId } = await ownFlight();

      await patchFlight(cookie, flightId, {}).expect(400);
      await patchFlight(cookie, flightId, { flightNumber: 'X1' }).expect(400);
      const res = await patchFlight(cookie, flightId, {
        departureLocal: `${YEAR}-12-01T11:00Z`,
      }).expect(400);
      expect(res.body.details).toEqual([
        expect.objectContaining({ field: 'departureLocal' }),
      ]);
    });

    it('400s for a local time in a DST gap', async () => {
      // London skips 01:00-02:00 on the last Sunday of March.
      const lastSunday = new Date(Date.UTC(YEAR, 3, 0)); // 31 March
      lastSunday.setUTCDate(lastSunday.getUTCDate() - lastSunday.getUTCDay());
      const day = lastSunday.toISOString().slice(0, 10);
      const { cookie, flightId } = await ownFlight({
        departureAirport: 'LHR',
        arrivalAirport: 'CAI',
        departureLocal: `${day}T10:00`,
        arrivalLocal: `${day}T17:00`,
      });

      const res = await patchFlight(cookie, flightId, {
        departureLocal: `${day}T01:30`,
      }).expect(400);
      expect(res.body.message).toMatch(/does not exist in Europe\/London/);
    });

    it.each(['Cancelled', 'Departed'])(
      '400s on a %s flight',
      async (status) => {
        const { cookie, flightId } = await ownFlight();
        await flightsCollection().updateOne(
          { _id: new Types.ObjectId(flightId) },
          { $set: { status } },
        );

        const res = await patchFlight(cookie, flightId, {
          departureLocal: `${YEAR}-12-01T11:00`,
        }).expect(400);
        expect(res.body.message).toMatch(/Only Scheduled flights/);
      },
    );

    it('409s for an airport change once the flight has a booking', async () => {
      const { cookie, flightId } = await ownFlight();
      ctx.flightFakes.bookings.hasAnyBooking.mockImplementation(
        async () => true,
      );

      const res = await patchFlight(cookie, flightId, {
        arrivalAirport: 'LHR',
      }).expect(409);
      expect(res.body.message).toMatch(/airports cannot be changed/);
      expect(ctx.flightFakes.bookings.hasAnyBooking).toHaveBeenCalledWith(
        flightId,
      );
    });

    it('409s when the new local date repeats the flight number', async () => {
      const { cookie } = await ownFlight();
      // Same airline: create a second MS985 a day later with this moderator.
      const second = await ctx
        .http()
        .post('/api/flights')
        .set('Cookie', cookie)
        .send(
          flightBody({
            departureLocal: `${YEAR}-12-02T10:00`,
            arrivalLocal: `${YEAR}-12-02T14:30`,
          }),
        )
        .expect(201);

      const res = await patchFlight(cookie, second.body.id as string, {
        departureLocal: `${YEAR}-12-01T09:00`,
        arrivalLocal: `${YEAR}-12-01T13:00`,
      }).expect(409);
      expect(res.body.message).toMatch(/already has a flight with this number/);
    });

    it('notifies Confirmed passengers with the UTC and local times on a time change', async () => {
      const { cookie, flightId } = await ownFlight();
      ctx.flightFakes.bookings.getConfirmedPassengerUserIds.mockImplementation(
        async () => ['user-1'],
      );

      await patchFlight(cookie, flightId, {
        arrivalLocal: `${YEAR}-12-01T15:00`,
      }).expect(200);

      expect(ctx.flightFakes.notifier.notify).toHaveBeenCalledWith(
        ['user-1'],
        'FLIGHT_SCHEDULE_CHANGED',
        {
          flightId,
          flightNumber: 'MS985',
          oldDeparture: `${YEAR}-12-01T08:00:00.000Z`,
          newDeparture: `${YEAR}-12-01T08:00:00.000Z`,
          oldArrival: `${YEAR}-12-01T10:30:00.000Z`,
          newArrival: `${YEAR}-12-01T11:00:00.000Z`,
          oldDepartureLocal: `${YEAR}-12-01T10:00:00`,
          newDepartureLocal: `${YEAR}-12-01T10:00:00`,
          oldArrivalLocal: `${YEAR}-12-01T14:30:00`,
          newArrivalLocal: `${YEAR}-12-01T15:00:00`,
          departureTimeZone: 'Africa/Cairo',
          arrivalTimeZone: 'Asia/Dubai',
        },
      );
    });

    it('does not notify when no time changes', async () => {
      const { cookie, flightId } = await ownFlight();
      ctx.flightFakes.bookings.getConfirmedPassengerUserIds.mockImplementation(
        async () => ['user-1'],
      );

      await patchFlight(cookie, flightId, {
        departureAirport: 'CAI',
      }).expect(200);
      expect(ctx.flightFakes.notifier.notify).not.toHaveBeenCalled();
    });

    it('still returns 200 and saves the change when notify fails', async () => {
      const { cookie, flightId } = await ownFlight();
      ctx.flightFakes.bookings.getConfirmedPassengerUserIds.mockImplementation(
        async () => ['user-1'],
      );
      ctx.flightFakes.notifier.notify.mockImplementation(async () => {
        throw new Error('notifications are down');
      });

      await patchFlight(cookie, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      }).expect(200);
      const stored = await flightsCollection().findOne({
        _id: new Types.ObjectId(flightId),
      });
      expect((stored?.departureTimeUtc as Date).toISOString()).toBe(
        `${YEAR}-12-01T09:00:00.000Z`,
      );
    });

    it("syncs the bookings' times once on a time change (FLT-05)", async () => {
      const { cookie, flightId } = await ownFlight();

      await patchFlight(cookie, flightId, {
        arrivalLocal: `${YEAR}-12-01T15:00`,
      }).expect(200);

      const { syncFlightSchedule } = ctx.flightFakes.bookings;
      expect(syncFlightSchedule).toHaveBeenCalledTimes(1);
      expect(syncFlightSchedule).toHaveBeenCalledWith(flightId);
    });

    it("does not sync the bookings' times when no time changes", async () => {
      const { cookie, flightId } = await ownFlight();

      await patchFlight(cookie, flightId, {
        departureAirport: 'CAI',
      }).expect(200);

      expect(
        ctx.flightFakes.bookings.syncFlightSchedule,
      ).not.toHaveBeenCalled();
    });

    it('returns 200, saves, logs and still notifies when the sync fails', async () => {
      const logError = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      try {
        const { cookie, flightId } = await ownFlight();
        const { bookings, notifier } = ctx.flightFakes;
        bookings.getConfirmedPassengerUserIds.mockImplementation(async () => [
          'user-1',
        ]);
        bookings.syncFlightSchedule.mockImplementation(async () => {
          throw new Error('bookings are down');
        });

        const res = await patchFlight(cookie, flightId, {
          departureLocal: `${YEAR}-12-01T11:00`,
        }).expect(200);

        expect(res.body.departure.utc).toBe(`${YEAR}-12-01T09:00:00.000Z`);
        const stored = await flightsCollection().findOne({
          _id: new Types.ObjectId(flightId),
        });
        expect((stored?.departureTimeUtc as Date).toISOString()).toBe(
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

    it("lets a deactivated airline's moderator edit (D3)", async () => {
      const { airline, cookie, flightId } = await ownFlight();
      await ctx.connection
        .collection('airlines')
        .updateOne(
          { _id: new Types.ObjectId(airline.id) },
          { $set: { isActive: false } },
        );

      await patchFlight(cookie, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      }).expect(200);
    });

    it("403s for another airline's moderator and for a user", async () => {
      const { flightId } = await ownFlight();
      const { cookie: otherCookie } = await ownFlight({ flightNumber: 'XX1' });
      const body = { departureLocal: `${YEAR}-12-01T11:00` };

      await patchFlight(otherCookie, flightId, body).expect(403);
      await patchFlight(userCookie, flightId, body).expect(403);
    });

    it('401s for a guest, 404s for an unknown flight, 400s for a malformed id', async () => {
      const { cookie, flightId } = await ownFlight();
      const body = { departureLocal: `${YEAR}-12-01T11:00` };

      await ctx.http().patch(`/api/flights/${flightId}`).send(body).expect(401);
      await patchFlight(cookie, new Types.ObjectId().toString(), body).expect(
        404,
      );
      await patchFlight(cookie, 'not-an-id', body).expect(400);
    });
  });

  describe('Departed (FLT-30)', () => {
    it('registers the every-minute job on the app scheduler', () => {
      const job = ctx.app
        .get(SchedulerRegistry)
        .getCronJob('flights-mark-departed');
      expect(job).toBeDefined();
    });

    it('markDeparted sets past Scheduled flights to Departed, which then cannot be edited', async () => {
      const { cookie, flightId } = await ownFlight();
      const departure = new Date(`${YEAR}-12-01T08:00:00.000Z`);

      await ctx.app
        .get(FlightsService)
        .markDeparted(new Date(departure.getTime() - 1));
      let stored = await flightsCollection().findOne({
        _id: new Types.ObjectId(flightId),
      });
      expect(stored?.status).toBe('Scheduled');

      await ctx.app.get(FlightsService).markDeparted(departure);
      stored = await flightsCollection().findOne({
        _id: new Types.ObjectId(flightId),
      });
      expect(stored?.status).toBe('Departed');

      await patchFlight(cookie, flightId, {
        departureLocal: `${YEAR}-12-01T11:00`,
      }).expect(400);
    });
  });
});
