import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { fakeIntegrationModule } from '../../test/hotel-bookings/fake-integration.module';
import { AuthenticatedUser } from '../auth/decorators';
import { IssueRefundInput, RefundView } from '../integration/payment.ports';
import { HotelBookingsModule } from './hotel-bookings.module';
import { CatalogRoom, HOTEL_CATALOG } from './hotel-catalog.port';
import { HotelCancellationsService } from './hotel-cancellations.service';
import { HotelPaymentTarget } from './hotel-payment-target';
import { HotelReservationsService } from './hotel-reservations.service';
import { HotelReservation } from './schemas/hotel-reservation.schema';
import { RoomNightLock } from './schemas/room-night-lock.schema';

// A real database with a replica set; Member 6's refunds and notifier are fakes.
const NOW = new Date('2026-11-08T10:00:00Z'); // 2026-11-08 in Cairo
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const refundFor = (input: IssueRefundInput): RefundView | null =>
  input.amount === 0
    ? null
    : {
        id: `refund-${input.bookingId}`,
        status: 'Pending',
        amount: input.amount,
        currency: 'EGP',
        reason: input.reason,
        createdAt: NOW,
      };

describe('HotelCancellationsService (HTL-21)', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let cancellations: HotelCancellationsService;
  let holds: HotelReservationsService;
  let payments: HotelPaymentTarget;
  let reservations: Model<HotelReservation>;
  let locks: Model<RoomNightLock>;

  const hotelId = new Types.ObjectId().toHexString();
  let room: CatalogRoom;
  let tiers: { daysBefore: number; refundPercent: number }[];

  const notifier = { notify: jest.fn(async () => undefined) };
  const refunds = {
    issueRefund: jest.fn(async (input: IssueRefundInput) => refundFor(input)),
    findForBooking: jest.fn(async () => null as RefundView | null),
  };
  const catalog = {
    findById: jest.fn(async () => ({
      id: hotelId,
      name: 'Nile View',
      isActive: true,
    })),
    findRooms: jest.fn(async () => [room]),
    getPolicy: jest.fn(async () => ({
      checkInTime: '14:00',
      checkOutTime: '12:00',
      cancellationTiers: tiers,
    })),
  };

  const owner = {
    id: new Types.ObjectId().toHexString(),
  } as AuthenticatedUser;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        fakeIntegrationModule({
          providers: {
            exists: async () => true,
            isActive: async () => true,
            setActive: async () => 'changed',
          },
          notifier,
          refunds,
        }),
        HotelBookingsModule,
      ],
    })
      .overrideProvider(HOTEL_CATALOG)
      .useValue(catalog)
      .compile();
    cancellations = moduleRef.get(HotelCancellationsService);
    holds = moduleRef.get(HotelReservationsService);
    payments = moduleRef.get(HotelPaymentTarget);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    locks = moduleRef.get(getModelToken(RoomNightLock.name));
    await Promise.all([reservations.init(), locks.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([reservations.deleteMany({}), locks.deleteMany({})]);
    jest.clearAllMocks();
    refunds.issueRefund.mockImplementation(async (input) => refundFor(input));
    room = {
      id: new Types.ObjectId().toHexString(),
      hotelId,
      name: '101',
      type: 'Double',
      beds: 2,
      maxOccupancy: 2,
      pricePerNight: 10000,
      availability: [{ startDate: '2026-11-01', endDate: '2027-06-01' }],
      blocks: [],
    };
    tiers = [
      { daysBefore: 14, refundPercent: 100 },
      { daysBefore: 7, refundPercent: 50 },
    ];
  });

  /** A Confirmed 3-night stay (total 300.00) starting 10 days after NOW. */
  const confirmedStay = async (
    checkIn = '2026-11-18',
    checkOut = '2026-11-21',
  ) => {
    const held = await holds.hold(
      owner,
      {
        hotelId,
        checkIn,
        checkOut,
        rooms: [{ roomId: room.id, adults: 2, childAges: [] }],
      },
      NOW,
    );
    await payments.confirmPaid(held.id, 'pay_1', NOW);
    notifier.notify.mockClear();
    return held.id;
  };

  const failure = async (call: Promise<unknown>) => {
    try {
      await call;
    } catch (error) {
      return error as Error;
    }
    throw new Error('Expected the call to fail');
  };

  describe('quote', () => {
    it('uses the tier in force on the full total, rounded down', async () => {
      const id = await confirmedStay();

      expect(await cancellations.quote(owner.id, id, NOW)).toEqual({
        daysBeforeCheckIn: 10,
        refundPercent: 50,
        refundAmount: 15000,
        currency: 'EGP',
      });
    });

    it('uses the tiers copied at hold time, not later changes', async () => {
      const id = await confirmedStay();
      tiers = [{ daysBefore: 0, refundPercent: 0 }];

      expect((await cancellations.quote(owner.id, id, NOW)).refundPercent).toBe(
        50,
      );
    });

    it('gives 0 when no tier applies', async () => {
      tiers = [{ daysBefore: 30, refundPercent: 100 }];
      const id = await confirmedStay();

      expect(await cancellations.quote(owner.id, id, NOW)).toMatchObject({
        refundPercent: 0,
        refundAmount: 0,
      });
    });

    it('is refused on the check-in date (409)', async () => {
      const id = await confirmedStay();
      const checkInDay = new Date('2026-11-18T10:00:00Z');

      await expect(
        cancellations.quote(owner.id, id, checkInDay),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('is refused for a hold that is not paid yet (409)', async () => {
      const held = await holds.hold(
        owner,
        {
          hotelId,
          checkIn: '2026-11-18',
          checkOut: '2026-11-21',
          rooms: [{ roomId: room.id, adults: 2, childAges: [] }],
        },
        NOW,
      );

      const error = await failure(cancellations.quote(owner.id, held.id, NOW));

      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toMatch(/Only Confirmed/);
    });

    it("returns 404 for another user's reservation", async () => {
      const id = await confirmedStay();

      await expect(
        cancellations.quote(new Types.ObjectId().toHexString(), id, NOW),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('cancel', () => {
    it('cancels as a whole, releases every room and creates the refund', async () => {
      const id = await confirmedStay();

      const result = await cancellations.cancel(owner.id, id, NOW);

      expect(result).toMatchObject({
        id,
        status: 'Cancelled',
        cancelledAt: NOW,
        refund: {
          amount: 15000,
          status: 'Pending',
          reason: 'USER_CANCELLATION',
        },
      });
      expect(await locks.countDocuments({ ownerId: id })).toBe(0);
      expect(refunds.issueRefund).toHaveBeenCalledWith({
        bookingType: 'hotel',
        bookingId: id,
        amount: 15000,
        reason: 'USER_CANCELLATION',
      });
      const saved = await reservations.findById(id).lean();
      expect(saved).toMatchObject({ refundAmount: 15000, refundPercent: 50 });
    });

    it('frees the nights for another booking', async () => {
      const id = await confirmedStay();
      await cancellations.cancel(owner.id, id, NOW);

      await expect(
        holds.hold(
          { id: new Types.ObjectId().toHexString() } as AuthenticatedUser,
          {
            hotelId,
            checkIn: '2026-11-18',
            checkOut: '2026-11-21',
            rooms: [{ roomId: room.id, adults: 1, childAges: [] }],
          },
          NOW,
        ),
      ).resolves.toBeDefined();
    });

    it('notifies the user once (BOOKING_CANCELLED)', async () => {
      const id = await confirmedStay();

      await cancellations.cancel(owner.id, id, NOW);

      const { reference } = (await reservations.findById(id).lean())!;
      expect(notifier.notify).toHaveBeenCalledTimes(1);
      expect(notifier.notify).toHaveBeenCalledWith(
        [owner.id],
        'BOOKING_CANCELLED',
        {
          bookingType: 'hotel',
          reservationId: id,
          reference,
          hotelId,
          hotelName: 'Nile View',
          checkIn: '2026-11-18',
          checkOut: '2026-11-21',
          refundPercent: 50,
          refundAmount: 15000,
          currency: 'EGP',
        },
      );
    });

    it('still cancels with a 0% refund (no refund created)', async () => {
      tiers = [];
      const id = await confirmedStay();

      const result = await cancellations.cancel(owner.id, id, NOW);

      expect(result).toMatchObject({ status: 'Cancelled', refund: null });
      expect(refunds.issueRefund).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 0 }),
      );
    });

    it('cancels the day before check-in but not on it', async () => {
      const id = await confirmedStay();
      const dayBefore = new Date(NOW.getTime() + 9 * DAY);
      const checkInDay = new Date(NOW.getTime() + 10 * DAY);

      await expect(
        cancellations.cancel(owner.id, id, checkInDay),
      ).rejects.toBeInstanceOf(ConflictException);
      expect((await reservations.findById(id).lean())?.status).toBe(
        'Confirmed',
      );
      expect(refunds.issueRefund).not.toHaveBeenCalled();

      await expect(
        cancellations.cancel(owner.id, id, dayBefore),
      ).resolves.toMatchObject({ status: 'Cancelled' });
    });

    // Completed is shown in Past but cannot be cancelled (409); Expired is
    // hidden from every group, so it is not found (404).
    it.each([
      ['Completed', ConflictException],
      ['Expired', NotFoundException],
    ] as const)('does not cancel a %s reservation', async (status, kind) => {
      const id = await confirmedStay();
      await reservations.updateOne({ _id: id }, { status });

      const error = await failure(cancellations.cancel(owner.id, id, NOW));

      expect(error).toBeInstanceOf(kind);
      expect(refunds.issueRefund).not.toHaveBeenCalled();
    });

    it("returns 404 for another user's reservation, changing nothing", async () => {
      const id = await confirmedStay();

      await expect(
        cancellations.cancel(new Types.ObjectId().toHexString(), id, NOW),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect((await reservations.findById(id).lean())?.status).toBe(
        'Confirmed',
      );
    });

    it('keeps it Cancelled if the refund fails, and a retry only retries the refund', async () => {
      const id = await confirmedStay();
      refunds.issueRefund.mockRejectedValueOnce(new Error('Stripe is down'));

      await expect(cancellations.cancel(owner.id, id, NOW)).rejects.toThrow(
        'Stripe is down',
      );
      expect((await reservations.findById(id).lean())?.status).toBe(
        'Cancelled',
      );
      expect(await locks.countDocuments({ ownerId: id })).toBe(0);

      const retried = await cancellations.cancel(owner.id, id, NOW);

      expect(retried.refund).toMatchObject({ amount: 15000 });
      expect(refunds.issueRefund).toHaveBeenCalledTimes(2);
      expect(refunds.issueRefund).toHaveBeenLastCalledWith(
        expect.objectContaining({ bookingId: id, amount: 15000 }),
      );
      expect(notifier.notify).toHaveBeenCalledTimes(1);
    });

    it('cancels once when 5 cancels arrive together', async () => {
      const id = await confirmedStay();

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          cancellations.cancel(owner.id, id, NOW),
        ),
      );

      expect(results.every((r) => r.status === 'Cancelled')).toBe(true);
      expect(notifier.notify).toHaveBeenCalledTimes(1);
      for (const [input] of refunds.issueRefund.mock.calls) {
        expect(input).toMatchObject({ bookingId: id, amount: 15000 });
      }
    });
  });

  describe('details show the refund (PAY-03)', () => {
    it("asks Member 6 for a cancelled reservation's refund", async () => {
      const id = await confirmedStay();
      await cancellations.cancel(owner.id, id, NOW);
      refunds.findForBooking.mockResolvedValueOnce(
        refundFor({
          bookingType: 'hotel',
          bookingId: id,
          amount: 15000,
          reason: 'USER_CANCELLATION',
        }),
      );

      const details = await holds.getOwned(owner.id, id, NOW);

      expect(refunds.findForBooking).toHaveBeenCalledWith('hotel', id);
      expect(details.refund).toMatchObject({ amount: 15000 });
    });

    it('does not ask for a refund while the reservation is Confirmed', async () => {
      const id = await confirmedStay();

      const details = await holds.getOwned(owner.id, id, NOW);

      expect(details.refund).toBeNull();
      expect(details.refundAmount).toBeNull();
      expect(refunds.findForBooking).not.toHaveBeenCalled();
    });

    // The page offers "Retry refund" from this: owed money but no refund yet.
    it('shows the amount owed when the refund failed, so the page can offer a retry', async () => {
      const id = await confirmedStay();
      refunds.issueRefund.mockRejectedValueOnce(new Error('Stripe is down'));
      await expect(cancellations.cancel(owner.id, id, NOW)).rejects.toThrow();
      refunds.findForBooking.mockResolvedValueOnce(null);

      const details = await holds.getOwned(owner.id, id, NOW);

      expect(details).toMatchObject({
        status: 'Cancelled',
        refund: null,
        refundAmount: 15000,
      });
    });

    it('shows 0 owed for a 0% cancellation, so no retry is offered', async () => {
      tiers = [];
      const id = await confirmedStay();
      await cancellations.cancel(owner.id, id, NOW);

      expect((await holds.getOwned(owner.id, id, NOW)).refundAmount).toBe(0);
    });
  });
});
