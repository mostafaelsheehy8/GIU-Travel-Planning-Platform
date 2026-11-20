import { BadRequestException, ConflictException } from '@nestjs/common';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Model, Types } from 'mongoose';
import { FlightStatus } from '../flights/flight.enums';
import { Flight, FlightSchema } from '../flights/schemas/flight.schema';
import { flightData } from '../../test/flights/fixtures';
import { FlightBooking, FlightBookingSchema } from './flight-booking.schema';
import { FlightBookingLegView } from './flight-booking-views';
import { FlightBookingsService } from './flight-bookings.service';
import { PassengerValidationService } from './passenger-validation.service';
import { SeatInventoryService } from './seat-inventory.service';
import { FlightBookingChangesService } from './flight-booking-changes.service';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const FARE = 15_000;
const ADULT = {
  fullName: 'Sara Ali',
  dateOfBirth: new Date('1990-01-01T00:00:00.000Z'),
  passportOrIdNumber: 'A1234567',
};
// 30+ days: 100%, 7-29 days: 50%, 0-6 days: 0% (FLT-09 tiers).
const TIERS = [
  { daysBeforeDeparture: 30, refundPercent: 100 },
  { daysBeforeDeparture: 7, refundPercent: 50 },
  { daysBeforeDeparture: 0, refundPercent: 0 },
];

// A real database, because cancellation, refunds and completion rely on
// conditional updates and on reading the flights' live times.
describe('FlightBookingsService (real database)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let bookings: Model<FlightBooking>;
  let flights: Model<Flight>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose.createConnection(mongo.getUri()).asPromise();
    bookings = connection.model(FlightBooking.name, FlightBookingSchema);
    flights = connection.model(Flight.name, FlightSchema);
    await Promise.all([bookings.init(), flights.init()]);
  }, 120_000);

  afterEach(async () => {
    await Promise.all([bookings.deleteMany({}), flights.deleteMany({})]);
  });

  afterAll(async () => {
    await connection.close();
    await mongo.stop();
  });

  function setup() {
    const notifier = { notify: jest.fn().mockResolvedValue(undefined) };
    const refunds = {
      issueRefund: jest.fn(
        async (input: { amount: number; bookingId: string }) => ({
          id: 'refund-1',
          status: 'Pending' as const,
          amount: input.amount,
          currency: 'USD',
          reason: 'USER_CANCELLATION' as const,
          createdAt: new Date(),
        }),
      ),
      findForBooking: jest.fn().mockResolvedValue(null),
    };
    const airlines = {
      findById: jest.fn(async (id: string) => ({
        name: `Airline ${id.slice(-4)}`,
        cancellationTiers: TIERS,
        baggagePolicy: { extraBagPrice: 2_500, maxExtraBagsPerPassenger: 2 },
      })),
    };
    const flightsService = {
      findBookable: jest.fn(async (flightId: string, cabinId: string) => {
        const flight = await flights.findById(flightId);
        const cabin = flight!.cabins.find((c) => c._id.equals(cabinId))!;
        return {
          flight,
          cabin,
          airline: {
            baggagePolicy: {
              extraBagPrice: 2_500,
              maxExtraBagsPerPassenger: 2,
            },
          },
        };
      }),
    };
    const providerStatus = { assertBookable: jest.fn() };
    const inventory = new SeatInventoryService(flights);
    const changes = new FlightBookingChangesService(
      bookings,
      flights,
      flightsService as never,
      inventory,
      notifier,
      refunds as never,
      providerStatus as never,
    );
    const service = new FlightBookingsService(
      bookings,
      flights,
      flightsService as never,
      airlines as never,
      providerStatus as never,
      inventory,
      new PassengerValidationService(),
      changes,
      notifier,
      refunds as never,
    );
    return { service, changes, notifier, refunds, airlines, providerStatus };
  }

  const userId = new Types.ObjectId().toString();

  async function createFlight(
    flightNumber: string,
    departureInMs: number,
    route: [string, string] = ['CAI', 'DXB'],
    airlineId = new Types.ObjectId(),
  ) {
    const departure = new Date(Date.now() + departureInMs);
    const flight = await flights.create(
      flightData(airlineId, {
        flightNumber,
        departureAirport: route[0],
        arrivalAirport: route[1],
        departureTimeZone: route[0] === 'CAI' ? 'Africa/Cairo' : 'Asia/Dubai',
        arrivalTimeZone: route[1] === 'CAI' ? 'Africa/Cairo' : 'Asia/Dubai',
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3 * HOUR),
      }),
    );
    return {
      id: flight.id as string,
      cabinId: flight.cabins[0]._id.toString(),
    };
  }

  async function book(
    service: FlightBookingsService,
    segments: { id: string; cabinId: string }[],
  ): Promise<string[]> {
    const created = await service.createPendingForUser(userId, {
      segments: segments.map(({ id, cabinId }) => ({ flightId: id, cabinId })),
      passengers: [ADULT],
    });
    return Array.isArray(created)
      ? created.map((leg) => leg._id.toString())
      : [created._id.toString()];
  }

  async function seats(flightId: string) {
    const flight = await flights.findById(flightId).lean();
    const { seatsHeld, seatsBooked, seatsAvailable } = flight!.cabins[0];
    return { seatsHeld, seatsBooked, seatsAvailable };
  }

  /** A confirmed round trip, paid under its return leg's id. */
  async function paidRoundTrip(service: FlightBookingsService) {
    const outbound = await createFlight('MS100', 10 * DAY);
    const inbound = await createFlight('MS200', 15 * DAY, ['DXB', 'CAI']);
    const [outboundId, returnId] = await book(service, [outbound, inbound]);
    await expect(service.confirmPaid(returnId, 'pay-1')).resolves.toBe(
      'confirmed',
    );
    return { outbound, inbound, outboundId, returnId };
  }

  describe('booking summary and round-trip rules (FLT-21, FLT-12)', () => {
    it('returns flight number, airports, local times and cabin class', async () => {
      const { service } = setup();
      const flight = await createFlight('MS777', 10 * DAY);

      const created = await service.createPendingForUser(userId, {
        segments: [{ flightId: flight.id, cabinId: flight.cabinId }],
        passengers: [ADULT],
      });

      expect(Array.isArray(created)).toBe(false);
      const trip = created as Exclude<typeof created, FlightBookingLegView[]>;
      expect(trip.tripTotalAmount).toBe(FARE);
      expect(trip.bookingIds).toEqual([trip._id.toString()]);
      expect(trip.segments[0].flight).toMatchObject({
        flightNumber: 'MS777',
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        cabinClass: 'Economy',
        departure: { timeZone: 'Africa/Cairo', local: expect.any(String) },
        arrival: { timeZone: 'Asia/Dubai' },
      });
    });

    it('returns both round-trip legs with the combined total', async () => {
      const { service } = setup();
      const outbound = await createFlight('MS100', 10 * DAY);
      const inbound = await createFlight('MS200', 15 * DAY, ['DXB', 'CAI']);

      const created = (await service.createPendingForUser(userId, {
        segments: [outbound, inbound].map((f) => ({
          flightId: f.id,
          cabinId: f.cabinId,
        })),
        passengers: [ADULT],
      })) as (FlightBookingLegView & { tripTotalAmount: number })[];

      expect(created).toHaveLength(2);
      expect(created.map((leg) => leg.tripTotalAmount)).toEqual([
        2 * FARE,
        2 * FARE,
      ]);
      expect(created[1].segments[0].flight?.flightNumber).toBe('MS200');
    });

    it('rejects a return that is not the reverse route, without holding seats', async () => {
      const { service } = setup();
      const outbound = await createFlight('MS100', 10 * DAY);
      const sameWay = await createFlight('MS300', 15 * DAY);

      await expect(book(service, [outbound, sameWay])).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(await seats(outbound.id)).toMatchObject({ seatsHeld: 0 });
      expect(await bookings.countDocuments()).toBe(0);
    });

    it('rejects a return that leaves before the outbound lands', async () => {
      const { service } = setup();
      const outbound = await createFlight('MS100', 10 * DAY);
      const early = await createFlight('MS200', 10 * DAY + HOUR, [
        'DXB',
        'CAI',
      ]);

      await expect(book(service, [outbound, early])).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects no segments or three segments with 400', async () => {
      const { service } = setup();
      const flight = await createFlight('MS100', 10 * DAY);

      await expect(book(service, [])).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(
        book(service, [flight, flight, flight]),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('payment (FLT-22, FLT-23, PAY-02)', () => {
    it('confirms both legs, books the seats and notifies with the details', async () => {
      const { service, notifier } = setup();
      const { outbound, inbound, outboundId, returnId } =
        await paidRoundTrip(service);

      const legs = await bookings.find({
        _id: { $in: [outboundId, returnId] },
      });
      expect(legs.map((leg) => leg.status)).toEqual(['Confirmed', 'Confirmed']);
      expect(legs[0].reference).toBeTruthy();
      expect(legs[0].reference).toBe(legs[1].reference);
      expect(legs.map((leg) => leg.paidBookingId)).toEqual([
        returnId,
        returnId,
      ]);
      expect(await seats(outbound.id)).toMatchObject({
        seatsHeld: 0,
        seatsBooked: 1,
      });
      expect(await seats(inbound.id)).toMatchObject({ seatsBooked: 1 });
      expect(notifier.notify).toHaveBeenCalledWith(
        [userId],
        'BOOKING_CONFIRMED',
        expect.objectContaining({
          reference: legs[0].reference,
          totalAmount: 2 * FARE,
          passengers: ['Sara Ali'],
          flights: [
            expect.objectContaining({ flightNumber: 'MS100' }),
            expect.objectContaining({ flightNumber: 'MS200' }),
          ],
        }),
      );
    });

    it('is idempotent and refuses an expired hold', async () => {
      const { service } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [id] = await book(service, [flight]);

      expect(await service.confirmPaid(id, 'p')).toBe('confirmed');
      expect(await service.confirmPaid(id, 'p')).toBe('already_confirmed');

      const [late] = await book(service, [flight]);
      await bookings.updateOne(
        { _id: late },
        { $set: { holdExpiresAt: new Date(Date.now() - 1000) } },
      );
      expect(await service.confirmPaid(late, 'p')).toBe('not_payable');
    });

    it('confirms a round trip once and rejects a second payment on the other leg', async () => {
      const { service } = setup();
      const outbound = await createFlight('MS100', 10 * DAY);
      const inbound = await createFlight('MS200', 15 * DAY, ['DXB', 'CAI']);
      const [outboundId, returnId] = await book(service, [outbound, inbound]);

      // Two payments, one per leg, completing at the same time.
      const [first, second] = await Promise.all([
        service.confirmPaid(outboundId, 'pay-out'),
        service.confirmPaid(returnId, 'pay-ret'),
      ]);

      // Exactly one confirms; the other is a duplicate that payments refunds.
      expect([first, second].sort()).toEqual([
        'confirmed',
        'paid_by_other_payment',
      ]);
      const winner = first === 'confirmed' ? outboundId : returnId;
      const loser = winner === outboundId ? returnId : outboundId;
      const legs = await bookings.find({
        _id: { $in: [outboundId, returnId] },
      });
      expect(legs.map((leg) => leg.status)).toEqual(['Confirmed', 'Confirmed']);
      expect(legs.map((leg) => leg.paidBookingId)).toEqual([winner, winner]);
      expect(legs[0].reference).toBe(legs[1].reference);
      expect(await seats(outbound.id)).toMatchObject({
        seatsHeld: 0,
        seatsBooked: 1,
      });

      // Webhook resends: the winner is already confirmed (never refunded),
      // the loser stays a duplicate.
      expect(await service.confirmPaid(winner, 'pay')).toBe(
        'already_confirmed',
      );
      expect(await service.confirmPaid(loser, 'pay')).toBe(
        'paid_by_other_payment',
      );
    });

    it('expires an unpaid hold and releases its seats', async () => {
      const { service } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [id] = await book(service, [flight]);
      expect(await seats(flight.id)).toMatchObject({ seatsHeld: 1 });

      const expired = await service.expireHolds(
        new Date(Date.now() + 11 * 60 * 1000),
      );

      expect(expired).toEqual([id]);
      expect((await bookings.findById(id))!.status).toBe('Expired');
      expect(await seats(flight.id)).toMatchObject({
        seatsHeld: 0,
        seatsAvailable: 100,
      });
    });

    it('returns the policies of both airlines of a round trip', async () => {
      const { service } = setup();
      const outbound = await createFlight('MS100', 10 * DAY);
      const inbound = await createFlight(
        'EK200',
        15 * DAY,
        ['DXB', 'CAI'],
        new Types.ObjectId(),
      );
      const [outboundId, returnId] = await book(service, [outbound, inbound]);

      for (const id of [outboundId, returnId]) {
        const policies = await service.getPolicies(id);
        expect(policies).toHaveLength(2);
        expect(new Set(policies.map((p) => p.providerId)).size).toBe(2);
      }
    });
  });

  describe('user cancellation (FLT-26, FLT-12)', () => {
    it('quotes the refund from the outbound tier on the whole amount', async () => {
      const { service } = setup();
      const { returnId } = await paidRoundTrip(service);

      const quote = await service.quoteCancellation(returnId, userId);

      // 10 days before the outbound flight: the 50% tier.
      expect(quote).toMatchObject({
        refundPercent: 50,
        totalPaid: 2 * FARE,
        refundAmount: FARE,
        currency: 'USD',
      });
      expect(quote.bookingIds).toHaveLength(2);
    });

    it('cancels both legs and refunds once against the paid booking id', async () => {
      const { service, refunds, notifier } = setup();
      const { outbound, inbound, outboundId, returnId } =
        await paidRoundTrip(service);

      const result = await service.cancelConfirmed(outboundId, userId);

      expect(result).toMatchObject({
        cancelled: true,
        refundPercent: 50,
        refundAmount: FARE,
      });
      expect(refunds.issueRefund).toHaveBeenCalledTimes(1);
      expect(refunds.issueRefund).toHaveBeenCalledWith({
        bookingType: 'flight',
        bookingId: returnId,
        amount: FARE,
        reason: 'USER_CANCELLATION',
      });
      const legs = await bookings.find({
        _id: { $in: [outboundId, returnId] },
      });
      expect(legs.map((leg) => leg.status)).toEqual(['Cancelled', 'Cancelled']);
      expect(legs.every((leg) => leg.refundIssued)).toBe(true);
      expect(await seats(outbound.id)).toMatchObject({ seatsBooked: 0 });
      expect(await seats(inbound.id)).toMatchObject({ seatsBooked: 0 });
      expect(notifier.notify).toHaveBeenCalledWith(
        [userId],
        'BOOKING_CANCELLED',
        expect.objectContaining({ refundAmount: FARE }),
      );
    });

    it("uses the flight's live departure, not the copy made at booking", async () => {
      const { service } = setup();
      const { outbound, outboundId } = await paidRoundTrip(service);

      // Moved later to 40 days: the 100% tier applies.
      await flights.updateOne(
        { _id: outbound.id },
        { $set: { departureTimeUtc: new Date(Date.now() + 40 * DAY) } },
      );
      expect(
        (await service.quoteCancellation(outboundId, userId)).refundPercent,
      ).toBe(100);

      // Moved earlier and already departed: cancelling is blocked.
      await flights.updateOne(
        { _id: outbound.id },
        { $set: { departureTimeUtc: new Date(Date.now() - HOUR) } },
      );
      await expect(
        service.cancelConfirmed(outboundId, userId),
      ).rejects.toBeInstanceOf(ConflictException);
      expect((await bookings.findById(outboundId))!.status).toBe('Confirmed');
    });

    it('retries a refund that failed, then refuses a second cancel', async () => {
      const { service, refunds } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [id] = await book(service, [flight]);
      await service.confirmPaid(id, 'p');
      refunds.issueRefund.mockRejectedValueOnce(new Error('Stripe is down'));

      await expect(service.cancelConfirmed(id, userId)).rejects.toThrow(
        'Stripe is down',
      );
      const failed = await bookings.findById(id);
      expect(failed).toMatchObject({
        status: 'Cancelled',
        refundAmount: FARE / 2,
        refundIssued: false,
      });

      await expect(service.cancelConfirmed(id, userId)).resolves.toMatchObject({
        cancelled: true,
        refundAmount: FARE / 2,
      });
      expect(refunds.issueRefund).toHaveBeenCalledTimes(2);
      expect((await bookings.findById(id))!.refundIssued).toBe(true);

      await expect(service.cancelConfirmed(id, userId)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('expires a cancelled pending round trip at once and releases its seats', async () => {
      const { service, refunds } = setup();
      const outbound = await createFlight('MS100', 10 * DAY);
      const inbound = await createFlight('MS200', 15 * DAY, ['DXB', 'CAI']);
      const [outboundId, returnId] = await book(service, [outbound, inbound]);

      await expect(
        service.cancelConfirmed(outboundId, userId),
      ).resolves.toMatchObject({ cancelled: true, refundAmount: 0 });

      const legs = await bookings.find({
        _id: { $in: [outboundId, returnId] },
      });
      expect(legs.map((leg) => leg.status)).toEqual(['Expired', 'Expired']);
      expect(await service.confirmPaid(outboundId, 'p')).toBe('not_payable');
      expect(refunds.issueRefund).not.toHaveBeenCalled();
      expect(await seats(outbound.id)).toMatchObject({ seatsHeld: 0 });
      expect(await seats(inbound.id)).toMatchObject({ seatsHeld: 0 });
    });

    it("returns 404 for another user's booking", async () => {
      const { service } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [id] = await book(service, [flight]);

      await expect(
        service.cancelConfirmed(id, new Types.ObjectId().toString()),
      ).rejects.toThrow('Flight booking not found');
    });
  });

  describe('airline cancellation (FLT-06)', () => {
    it('cancels the whole round trip with one full refund', async () => {
      const { service, refunds } = setup();
      const { inbound, outboundId, returnId } = await paidRoundTrip(service);

      await expect(service.cancelAllForFlight(inbound.id)).resolves.toEqual({
        cancelledCount: 2,
      });

      expect(refunds.issueRefund).toHaveBeenCalledTimes(1);
      expect(refunds.issueRefund).toHaveBeenCalledWith({
        bookingType: 'flight',
        bookingId: returnId,
        amount: 2 * FARE,
        reason: 'PROVIDER_CANCELLATION',
      });
      const legs = await bookings.find({
        _id: { $in: [outboundId, returnId] },
      });
      expect(legs.map((leg) => leg.status)).toEqual(['Cancelled', 'Cancelled']);
    });

    it('keeps going after a failed refund and retries it on the next call', async () => {
      const { service, refunds } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [first] = await book(service, [flight]);
      const [second] = await book(service, [flight]);
      const [pending] = await book(service, [flight]);
      await service.confirmPaid(first, 'p1');
      await service.confirmPaid(second, 'p2');
      refunds.issueRefund.mockImplementation(async (input) => {
        if (input.bookingId === first) {
          throw new Error('Stripe is down');
        }
        return null as never;
      });

      const result = await service.cancelAllForFlight(flight.id);

      expect(result).toEqual({ cancelledCount: 3 });
      const statuses = await bookings
        .find({ _id: { $in: [first, second, pending] } })
        .sort({ _id: 1 });
      expect(statuses.map((b) => b.status)).toEqual([
        'Cancelled',
        'Cancelled',
        'Expired',
      ]);
      expect(await seats(flight.id)).toMatchObject({
        seatsHeld: 0,
        seatsBooked: 0,
        seatsAvailable: 100,
      });

      refunds.issueRefund.mockClear();
      refunds.issueRefund.mockResolvedValue(null as never);
      await expect(service.cancelAllForFlight(flight.id)).resolves.toEqual({
        cancelledCount: 0,
      });
      expect(refunds.issueRefund).toHaveBeenCalledTimes(1);
      expect(refunds.issueRefund).toHaveBeenCalledWith(
        expect.objectContaining({ bookingId: first, amount: FARE }),
      );
    });
  });

  describe('completion (GEN-11)', () => {
    it('completes a trip only after all of its flights have departed', async () => {
      const { service } = setup();
      const { outbound, inbound, outboundId, returnId } =
        await paidRoundTrip(service);

      await flights.updateOne(
        { _id: outbound.id },
        { $set: { status: FlightStatus.DEPARTED } },
      );
      expect(await service.completeDepartedBookings()).toBe(0);

      await flights.updateOne(
        { _id: inbound.id },
        { $set: { status: FlightStatus.DEPARTED } },
      );
      expect(await service.completeDepartedBookings()).toBe(2);
      const legs = await bookings.find({
        _id: { $in: [outboundId, returnId] },
      });
      expect(legs.map((leg) => leg.status)).toEqual(['Completed', 'Completed']);
      expect(legs[0].completedAt).toBeInstanceOf(Date);
      expect(await service.completeDepartedBookings()).toBe(0);
    });
  });

  describe('booking history (FLT-25)', () => {
    it('shows a round trip once, with both legs and flight details', async () => {
      const { service } = setup();
      const { outboundId, returnId } = await paidRoundTrip(service);

      const page = await service.listForUser(userId, 'Upcoming', 1);

      expect(page.total).toBe(1);
      expect(page.data[0].bookingIds).toEqual([outboundId, returnId]);
      expect(page.data[0].tripTotalAmount).toBe(2 * FARE);
      expect(page.data[0].legs[1].segments[0].flight?.flightNumber).toBe(
        'MS200',
      );
    });

    it('puts a trip whose outbound flight has departed in Past', async () => {
      const { service } = setup();
      const { outbound } = await paidRoundTrip(service);
      await flights.updateOne(
        { _id: outbound.id },
        { $set: { departureTimeUtc: new Date(Date.now() - HOUR) } },
      );

      expect((await service.listForUser(userId, 'Upcoming', 1)).total).toBe(0);
      expect((await service.listForUser(userId, 'Past', 1)).total).toBe(1);
    });

    it('shows a live hold in Upcoming and a cancellation in Cancelled', async () => {
      const { service } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [pending] = await book(service, [flight]);
      const [confirmed] = await book(service, [flight]);
      await service.confirmPaid(confirmed, 'p');
      await service.cancelConfirmed(confirmed, userId);

      const upcoming = await service.listForUser(userId, 'Upcoming', 1);
      expect(upcoming.data.map((trip) => trip._id.toString())).toEqual([
        pending,
      ]);
      expect(upcoming.data[0].reference).toBeNull();
      const cancelled = await service.listForUser(userId, 'Cancelled', 1);
      expect(cancelled.data.map((trip) => trip._id.toString())).toEqual([
        confirmed,
      ]);
    });

    it('shows the refund status on booking details (PAY-03)', async () => {
      const { service, refunds } = setup();
      const { outboundId, returnId } = await paidRoundTrip(service);
      await service.cancelConfirmed(outboundId, userId);

      await service.getOwnedTrip(outboundId, userId);

      expect(refunds.findForBooking).toHaveBeenCalledWith('flight', returnId);
    });
  });

  describe('schedule changes (FLT-05)', () => {
    it("copies a moved flight's times onto its bookings", async () => {
      const { service } = setup();
      const { outbound, outboundId, returnId } = await paidRoundTrip(service);
      expect(await service.hasUpcomingConfirmedBooking(userId)).toBe(true);

      // The airline moves the outbound flight into the past.
      const departure = new Date(Date.now() - 2 * HOUR);
      const arrival = new Date(Date.now() - HOUR);
      await flights.updateOne(
        { _id: outbound.id },
        { $set: { departureTimeUtc: departure, arrivalTimeUtc: arrival } },
      );

      expect(await service.syncFlightSchedule(outbound.id)).toBe(1);

      const leg = await bookings.findById(outboundId);
      expect(leg!.segments[0].departureTimeUtc).toEqual(departure);
      expect(leg!.segments[0].arrivalTimeUtc).toEqual(arrival);
      expect(leg!.datesStart).toEqual(departure);
      expect(leg!.datesEnd).toEqual(arrival);
      // The return leg is on another flight and keeps its times.
      const other = await bookings.findById(returnId);
      expect(other!.datesStart.getTime()).toBeGreaterThan(Date.now());
      // Repeating changes nothing; an unknown flight is ignored.
      expect(await service.syncFlightSchedule(outbound.id)).toBe(0);
      expect(
        await service.syncFlightSchedule(new Types.ObjectId().toString()),
      ).toBe(0);
    });

    it('updates the upcoming-booking checks (ACC-12, ACC-15)', async () => {
      const { service } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [id] = await book(service, [flight]);
      await service.confirmPaid(id, 'p');
      const booking = await bookings.findById(id);
      expect(await service.hasUpcomingConfirmedBooking(userId)).toBe(true);
      expect(
        await service.findUserIdsWithUpcomingConfirmedBookings(
          booking!.providerId,
        ),
      ).toEqual([userId]);

      await flights.updateOne(
        { _id: flight.id },
        {
          $set: {
            departureTimeUtc: new Date(Date.now() - 2 * HOUR),
            arrivalTimeUtc: new Date(Date.now() - HOUR),
          },
        },
      );
      await service.syncFlightSchedule(flight.id);

      expect(await service.hasUpcomingConfirmedBooking(userId)).toBe(false);
      expect(
        await service.findUserIdsWithUpcomingConfirmedBookings(
          booking!.providerId,
        ),
      ).toEqual([]);
    });
  });

  describe('account deactivation checks (ACC-12)', () => {
    it('reports a live hold only while it can still be paid', async () => {
      const { service } = setup();
      const flight = await createFlight('MS100', 10 * DAY);
      const [id] = await book(service, [flight]);

      expect(await service.hasLiveHold(userId)).toBe(true);
      expect(
        await service.hasLiveHold(userId, new Date(Date.now() + 11 * 60_000)),
      ).toBe(false);
      await service.confirmPaid(id, 'p');
      expect(await service.hasLiveHold(userId)).toBe(false);
      expect(await service.hasLiveHold('not-an-id')).toBe(false);
    });
  });

  describe('changing a confirmed booking (FLT-27, bonus)', () => {
    const airline = new Types.ObjectId();

    /** A same-airline CAI->DXB flight with this Economy fare. */
    async function sameAirlineFlight(
      flightNumber: string,
      departureInMs: number,
      fare = FARE,
    ) {
      const flight = await createFlight(
        flightNumber,
        departureInMs,
        ['CAI', 'DXB'],
        airline,
      );
      if (fare !== FARE) {
        await flights.updateOne(
          { _id: flight.id },
          { $set: { 'cabins.0.price': fare } },
        );
      }
      return flight;
    }

    /** A paid one-way booking on MS100 (10 days out) of this airline. */
    async function confirmedBooking(service: FlightBookingsService) {
      const flight = await sameAirlineFlight('MS100', 10 * DAY);
      const [id] = await book(service, [flight]);
      await service.confirmPaid(id, 'pay-1');
      return { flight, id };
    }

    it('quotes the fare difference without changing anything', async () => {
      const { service, changes } = setup();
      const { flight, id } = await confirmedBooking(service);
      const later = await sameAirlineFlight('MS102', 12 * DAY, FARE + 4_000);

      const quote = await changes.quote(id, userId, later.id);

      expect(quote).toMatchObject({
        bookingId: id,
        cabinClass: 'Economy',
        seats: 1,
        oldFare: FARE,
        newFare: FARE + 4_000,
        difference: 4_000,
        amountDue: 4_000,
        refundAmount: 0,
        currency: 'USD',
        from: expect.objectContaining({ flightNumber: 'MS100' }),
        to: expect.objectContaining({ flightNumber: 'MS102' }),
      });
      expect(await seats(later.id)).toMatchObject({ seatsHeld: 0 });
      expect(
        (await bookings.findById(id))!.segments[0].flightId.toString(),
      ).toBe(flight.id);
    });

    it('moves the booking at once when the fare is the same', async () => {
      const { service, changes, notifier, refunds } = setup();
      const { flight, id } = await confirmedBooking(service);
      const later = await sameAirlineFlight('MS102', 12 * DAY);

      const result = await changes.request(id, userId, later.id);

      expect(result).toMatchObject({
        status: 'Confirmed',
        difference: 0,
        amountDue: 0,
        payment: null,
        refund: null,
      });
      const booking = await bookings.findById(id);
      expect(booking!.segments[0].flightId.toString()).toBe(later.id);
      expect(booking!.totalAmount).toBe(FARE);
      expect(booking!.reference).toBeTruthy();
      expect(await seats(flight.id)).toMatchObject({ seatsBooked: 0 });
      expect(await seats(later.id)).toMatchObject({
        seatsBooked: 1,
        seatsHeld: 0,
      });
      expect(refunds.issueRefund).not.toHaveBeenCalled();
      expect(notifier.notify).toHaveBeenCalledWith(
        [userId],
        'BOOKING_CHANGED',
        expect.objectContaining({
          from: expect.objectContaining({ flightNumber: 'MS100' }),
          to: expect.objectContaining({ flightNumber: 'MS102' }),
        }),
      );
      expect(await service.hasAnyBooking(flight.id)).toBe(true);
    });

    it('refunds the difference when the new flight is cheaper', async () => {
      const { service, changes, refunds } = setup();
      const { id } = await confirmedBooking(service);
      const cheaper = await sameAirlineFlight('MS104', 12 * DAY, FARE - 3_000);

      const result = await changes.request(id, userId, cheaper.id);

      expect(result).toMatchObject({
        status: 'Confirmed',
        difference: -3_000,
        refundAmount: 3_000,
      });
      expect(refunds.issueRefund).toHaveBeenCalledWith({
        bookingType: 'flight',
        bookingId: id,
        changeId: result.changeId,
        amount: 3_000,
        reason: 'FLIGHT_CHANGE',
      });
      const booking = await bookings.findById(id);
      expect(booking!.totalAmount).toBe(FARE - 3_000);
      expect(booking!.changes[0].refundIssued).toBe(true);
    });

    it('waits for payment when the new flight costs more, then applies it once', async () => {
      const { service, changes } = setup();
      const { flight, id } = await confirmedBooking(service);
      const dearer = await sameAirlineFlight('MS106', 12 * DAY, FARE + 5_000);

      const result = await changes.request(id, userId, dearer.id);

      expect(result).toMatchObject({
        status: 'Pending Payment',
        amountDue: 5_000,
        payment: { bookingType: 'flight', bookingId: id },
      });
      // Held on the new flight, still on the old one until paid.
      expect(await seats(dearer.id)).toMatchObject({ seatsHeld: 1 });
      expect(
        (await bookings.findById(id))!.segments[0].flightId.toString(),
      ).toBe(flight.id);
      await expect(
        service.getChangePayable(result.changeId),
      ).resolves.toMatchObject({
        id: result.changeId,
        bookingId: id,
        changeOf: id,
        userId,
        status: 'Pending Payment',
        totalAmount: 5_000,
        currency: 'USD',
      });

      expect(await service.confirmChangePaid(result.changeId, 'pay-2')).toBe(
        'confirmed',
      );
      const booking = await bookings.findById(id);
      expect(booking!.segments[0].flightId.toString()).toBe(dearer.id);
      expect(booking!.totalAmount).toBe(FARE + 5_000);
      expect(await seats(dearer.id)).toMatchObject({
        seatsHeld: 0,
        seatsBooked: 1,
      });
      expect(await seats(flight.id)).toMatchObject({ seatsBooked: 0 });
      expect(await service.confirmChangePaid(result.changeId, 'pay-2')).toBe(
        'already_confirmed',
      );
    });

    it('expires an unpaid change and refuses a late payment', async () => {
      const { service, changes } = setup();
      const { flight, id } = await confirmedBooking(service);
      const dearer = await sameAirlineFlight('MS106', 12 * DAY, FARE + 5_000);
      const { changeId } = await changes.request(id, userId, dearer.id);

      const expired = await service.expireHolds(
        new Date(Date.now() + 11 * 60 * 1000),
      );

      expect(expired).toContain(changeId);
      expect(await seats(dearer.id)).toMatchObject({ seatsHeld: 0 });
      expect(await service.confirmChangePaid(changeId, 'late')).toBe(
        'not_payable',
      );
      expect(
        (await bookings.findById(id))!.segments[0].flightId.toString(),
      ).toBe(flight.id);
    });

    it('refuses another route, another airline, a second unpaid change and a departed flight', async () => {
      const { service, changes } = setup();
      const { flight, id } = await confirmedBooking(service);
      const otherRoute = await createFlight(
        'MS300',
        12 * DAY,
        ['DXB', 'CAI'],
        airline,
      );
      const otherAirline = await createFlight('EK300', 12 * DAY);
      const dearer = await sameAirlineFlight('MS106', 12 * DAY, FARE + 5_000);
      const other = await sameAirlineFlight('MS108', 13 * DAY);

      await expect(
        changes.request(id, userId, otherRoute.id),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        changes.request(id, userId, otherAirline.id),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        changes.request(id, userId, flight.id),
      ).rejects.toBeInstanceOf(BadRequestException);

      await changes.request(id, userId, dearer.id);
      await expect(
        changes.request(id, userId, other.id),
      ).rejects.toBeInstanceOf(ConflictException);

      // Another booking whose flight has already left.
      const [pendingId] = await book(service, [other]);
      await expect(
        changes.request(pendingId, userId, flight.id),
      ).rejects.toThrow('Only a Confirmed booking can be changed');
      await service.confirmPaid(pendingId, 'p');
      await flights.updateOne(
        { _id: other.id },
        { $set: { departureTimeUtc: new Date(Date.now() - HOUR) } },
      );
      await expect(
        changes.request(pendingId, userId, flight.id),
      ).rejects.toThrow('The flight has already departed');
      await expect(
        changes.request(id, new Types.ObjectId().toString(), other.id),
      ).rejects.toThrow('Flight booking not found');
    });

    it('keeps the outbound of a round trip before its return', async () => {
      const { service, changes } = setup();
      const outbound = await createFlight(
        'MS100',
        10 * DAY,
        ['CAI', 'DXB'],
        airline,
      );
      const inbound = await createFlight(
        'MS200',
        15 * DAY,
        ['DXB', 'CAI'],
        airline,
      );
      const [outboundId] = await book(service, [outbound, inbound]);
      await service.confirmPaid(outboundId, 'p');
      const tooLate = await sameAirlineFlight('MS110', 16 * DAY);

      await expect(
        changes.request(outboundId, userId, tooLate.id),
      ).rejects.toThrow(
        'The outbound flight must land before the return flight leaves',
      );
    });

    it('drops an unpaid change when the booking is cancelled', async () => {
      const { service, changes } = setup();
      const { id } = await confirmedBooking(service);
      const dearer = await sameAirlineFlight('MS106', 12 * DAY, FARE + 5_000);
      const { changeId } = await changes.request(id, userId, dearer.id);

      await service.cancelConfirmed(id, userId);

      expect(await seats(dearer.id)).toMatchObject({ seatsHeld: 0 });
      expect(
        (await bookings.findById(id))!.changes.find((c) =>
          c._id.equals(changeId),
        )?.status,
      ).toBe('Expired');
      expect(await service.confirmChangePaid(changeId, 'late')).toBe(
        'not_payable',
      );
    });

    it('drops an unpaid change when the airline cancels the new flight', async () => {
      const { service, changes } = setup();
      const { id } = await confirmedBooking(service);
      const dearer = await sameAirlineFlight('MS106', 12 * DAY, FARE + 5_000);
      await changes.request(id, userId, dearer.id);

      await service.cancelAllForFlight(dearer.id);

      expect(await seats(dearer.id)).toMatchObject({ seatsHeld: 0 });
      expect((await bookings.findById(id))!.status).toBe('Confirmed');
    });

    it('refunds what was paid in total after a dearer change', async () => {
      const { service, changes, refunds } = setup();
      const { id } = await confirmedBooking(service);
      const dearer = await sameAirlineFlight('MS106', 12 * DAY, FARE + 5_000);
      const { changeId } = await changes.request(id, userId, dearer.id);
      await service.confirmChangePaid(changeId, 'pay-2');

      await service.cancelConfirmed(id, userId);

      // 12 days before the new flight: the 50% tier, on 15,000 + 5,000.
      expect(refunds.issueRefund).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: id,
          amount: (FARE + 5_000) / 2,
          reason: 'USER_CANCELLATION',
        }),
      );
    });

    it('retries a change refund that failed', async () => {
      const { service, changes, refunds } = setup();
      const { id } = await confirmedBooking(service);
      const cheaper = await sameAirlineFlight('MS104', 12 * DAY, FARE - 3_000);
      refunds.issueRefund.mockRejectedValueOnce(new Error('Stripe is down'));

      const result = await changes.request(id, userId, cheaper.id);

      expect(result.refund).toBeNull();
      expect((await bookings.findById(id))!.changes[0].refundIssued).toBe(
        false,
      );
      expect(await changes.retryChangeRefunds()).toBe(1);
      expect((await bookings.findById(id))!.changes[0].refundIssued).toBe(true);
      expect(await changes.retryChangeRefunds()).toBe(0);
    });
  });

  describe('payable and admin list', () => {
    it('uses the grouped round-trip legs as one payable', async () => {
      const { service } = setup();
      const outbound = await createFlight('MS100', 10 * DAY);
      const inbound = await createFlight(
        'EK200',
        15 * DAY,
        ['DXB', 'CAI'],
        new Types.ObjectId(),
      );
      const [outboundId] = await book(service, [outbound, inbound]);

      const payable = await service.getPayable(outboundId);

      expect(payable).toMatchObject({ totalAmount: 2 * FARE });
      expect(payable!.providerIds).toHaveLength(2);
    });

    it('shows a round trip as one row and treats `to` as a whole day (ACC-17)', async () => {
      const { service } = setup();
      const { outboundId } = await paidRoundTrip(service);
      const outbound = await bookings.findById(outboundId);
      const departureDay = new Date(
        `${outbound!.datesStart.toISOString().slice(0, 10)}T00:00:00.000Z`,
      );

      const result = await service.listAdmin({
        page: 1,
        pageSize: 10,
        from: departureDay,
        to: departureDay,
      });

      expect(result.total).toBe(1);
      expect(result.rows[0]).toMatchObject({
        id: outboundId,
        amount: { value: 2 * FARE, currency: 'USD' },
      });

      const dayBefore = new Date(departureDay.getTime() - DAY);
      expect(
        (await service.listAdmin({ page: 1, pageSize: 10, to: dayBefore }))
          .total,
      ).toBe(0);
    });

    it('excludes a round trip whose outbound date is outside the range', async () => {
      const { service } = setup();
      const { returnId } = await paidRoundTrip(service);
      const inbound = await bookings.findById(returnId);
      const returnDay = new Date(
        `${inbound!.datesStart.toISOString().slice(0, 10)}T00:00:00.000Z`,
      );

      const result = await service.listAdmin({
        page: 1,
        pageSize: 10,
        from: returnDay,
      });

      expect(result.total).toBe(0);
    });
  });
});
