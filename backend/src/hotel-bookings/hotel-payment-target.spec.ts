import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { HOTEL_PAYMENT_TARGET } from '../integration/payment.ports';
import { HotelBookingsModule } from './hotel-bookings.module';
import { CatalogRoom, HOTEL_CATALOG } from './hotel-catalog.port';
import { HotelPaymentTarget } from './hotel-payment-target';
import { HotelReservationsService } from './hotel-reservations.service';
import * as referenceRules from './rules/reference';
import {
  HotelReservation,
  RESERVATION_REFERENCE_PATTERN,
} from './schemas/hotel-reservation.schema';
import { RoomNightLock } from './schemas/room-night-lock.schema';
import { fakeIntegrationModule } from '../../test/hotel-bookings/fake-integration.module';

// A real database with a replica set, because confirming uses a transaction.
const providers = {
  exists: jest.fn(async () => true),
  isActive: jest.fn(async () => true),
  setActive: jest.fn(),
};
const notifier = { notify: jest.fn(async () => undefined) };

const hotelId = new Types.ObjectId().toHexString();
const NOW = new Date('2026-11-08T10:00:00Z'); // 2026-11-08 in Cairo
const MINUTE = 60_000;
const BEFORE_EXPIRY = new Date(NOW.getTime() + 9 * MINUTE);
const AFTER_EXPIRY = new Date(NOW.getTime() + 10 * MINUTE);

describe('HotelPaymentTarget (HTL-17, GEN-11, PAY-02, ACC-15)', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let target: HotelPaymentTarget;
  let holds: HotelReservationsService;
  let reservations: Model<HotelReservation>;
  let locks: Model<RoomNightLock>;

  let rooms: CatalogRoom[];
  let policyTimes: { checkInTime: string | null; checkOutTime: string | null };
  const catalog = {
    findById: jest.fn(async () => ({
      id: hotelId,
      name: 'Nile View',
      isActive: true,
    })),
    findRooms: jest.fn(async () => rooms),
    getPolicy: jest.fn(async () => ({
      ...policyTimes,
      cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
    })),
  };

  const userId = new Types.ObjectId().toHexString();
  const user = { id: userId } as AuthenticatedUser;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        fakeIntegrationModule({ providers, notifier }),
        HotelBookingsModule,
      ],
    })
      .overrideProvider(HOTEL_CATALOG)
      .useValue(catalog)
      .compile();
    target = moduleRef.get(HotelPaymentTarget);
    holds = moduleRef.get(HotelReservationsService);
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
    notifier.notify.mockResolvedValue(undefined);
    rooms = [
      {
        id: new Types.ObjectId().toHexString(),
        hotelId,
        name: '101',
        type: 'Double',
        beds: 2,
        maxOccupancy: 2,
        pricePerNight: 10000,
        availability: [{ startDate: '2026-11-01', endDate: '2027-03-01' }],
        blocks: [],
      },
    ];
    policyTimes = { checkInTime: '14:00', checkOutTime: '12:00' };
  });

  /** A real 3-night hold on room 101, made at NOW. */
  const hold = (checkIn = '2026-12-01', checkOut = '2026-12-04') =>
    holds.hold(
      user,
      {
        hotelId,
        checkIn,
        checkOut,
        rooms: [{ roomId: rooms[0].id, adults: 2, childAges: [] }],
      },
      NOW,
    );

  /** Saves a reservation directly, for states a hold cannot produce. */
  const saved = (overrides: Record<string, unknown> = {}) =>
    reservations.create({
      userId: new Types.ObjectId(),
      hotelId: new Types.ObjectId(hotelId),
      hotelName: 'Nile View',
      checkIn: '2026-12-01',
      checkOut: '2026-12-04',
      status: 'Confirmed',
      reference: referenceRules.newReservationReference(),
      holdExpiresAt: NOW,
      rooms: [
        {
          roomId: new Types.ObjectId(),
          name: '101',
          type: 'Double',
          beds: 2,
          pricePerNight: 10000,
          adults: 2,
          childAges: [],
        },
      ],
      totalAmount: 30000,
      policy: { checkInTime: null, checkOutTime: null, cancellationTiers: [] },
      ...overrides,
    });

  it('is what HOTEL_PAYMENT_TARGET provides', () => {
    expect(moduleRef.get(HOTEL_PAYMENT_TARGET)).toBe(target);
  });

  describe('getPayable', () => {
    it('returns what payments needs to charge the hold', async () => {
      const { id, holdExpiresAt } = await hold();

      expect(await target.getPayable(id)).toEqual({
        id,
        userId,
        status: 'Pending Payment',
        totalAmount: 30000,
        currency: 'EGP',
        holdExpiresAt,
        providerIds: [hotelId],
      });
    });

    it.each([new Types.ObjectId().toHexString(), 'not-an-id'])(
      'returns null for the unknown id %s',
      async (id) => {
        expect(await target.getPayable(id)).toBeNull();
      },
    );
  });

  describe('confirmPaid (HTL-17)', () => {
    it('confirms an unexpired hold with a unique HTL- reference', async () => {
      const { id } = await hold();

      expect(await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY)).toBe(
        'confirmed',
      );

      const confirmed = await reservations.findById(id).lean();
      expect(confirmed).toMatchObject({
        status: 'Confirmed',
        paymentId: 'pay_1',
        confirmedAt: BEFORE_EXPIRY,
      });
      expect(confirmed?.reference).toMatch(RESERVATION_REFERENCE_PATTERN);
    });

    it('makes the room locks permanent', async () => {
      const { id } = await hold();

      await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY);

      const own = await locks.find({ ownerId: id }).lean();
      expect(own).toHaveLength(3);
      expect(own.every((lock) => lock.expiresAt === null)).toBe(true);
    });

    it('keeps the rooms taken after the original hold time has passed', async () => {
      const { id } = await hold();
      await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY);

      await expect(
        holds.hold(
          { id: new Types.ObjectId().toHexString() } as AuthenticatedUser,
          {
            hotelId,
            checkIn: '2026-12-02',
            checkOut: '2026-12-03',
            rooms: [{ roomId: rooms[0].id, adults: 1, childAges: [] }],
          },
          new Date(NOW.getTime() + 60 * MINUTE),
        ),
      ).rejects.toThrow(/not available/);
    });

    it('notifies the user once (BOOKING_CONFIRMED)', async () => {
      const { id } = await hold();

      await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY);

      const { reference } = (await reservations.findById(id).lean())!;
      expect(notifier.notify).toHaveBeenCalledTimes(1);
      expect(notifier.notify).toHaveBeenCalledWith(
        [userId],
        'BOOKING_CONFIRMED',
        {
          bookingType: 'hotel',
          reservationId: id,
          reference,
          hotelId,
          hotelName: 'Nile View',
          checkIn: '2026-12-01',
          checkOut: '2026-12-04',
          rooms: [{ name: '101', type: 'Double', adults: 2, childAges: [] }],
          totalAmount: 30000,
          currency: 'EGP',
        },
      );
    });

    it('is safe to call twice: already_confirmed, nothing changes', async () => {
      const { id } = await hold();
      await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY);
      const first = await reservations.findById(id).lean();

      expect(await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY)).toBe(
        'already_confirmed',
      );

      const second = await reservations.findById(id).lean();
      expect(second?.reference).toBe(first?.reference);
      expect(notifier.notify).toHaveBeenCalledTimes(1);
    });

    it('confirms exactly once when 10 calls arrive together', async () => {
      const { id } = await hold();

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY),
        ),
      );

      expect(results.filter((r) => r === 'confirmed')).toHaveLength(1);
      expect(results.filter((r) => r === 'already_confirmed')).toHaveLength(9);
      expect(notifier.notify).toHaveBeenCalledTimes(1);
    });

    it('refuses an expired hold: not_payable, nothing changes', async () => {
      const { id } = await hold();

      expect(await target.confirmPaid(id, 'pay_1', AFTER_EXPIRY)).toBe(
        'not_payable',
      );

      const after = await reservations.findById(id).lean();
      expect(after).toMatchObject({
        status: 'Pending Payment',
        reference: null,
      });
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it.each(['Expired', 'Cancelled', 'Completed'])(
      'refuses a %s reservation',
      async (status) => {
        const { id } = await saved({ status, holdExpiresAt: AFTER_EXPIRY });

        expect(await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY)).toBe(
          'not_payable',
        );
      },
    );

    it.each([new Types.ObjectId().toHexString(), 'not-an-id'])(
      'refuses the unknown id %s',
      async (id) => {
        expect(await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY)).toBe(
          'not_payable',
        );
      },
    );

    it('undoes the confirmation if a room lock is missing', async () => {
      const { id } = await hold();
      await locks.deleteOne({ ownerId: id, night: '2026-12-02' });

      expect(await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY)).toBe(
        'not_payable',
      );

      const after = await reservations.findById(id).lean();
      expect(after).toMatchObject({
        status: 'Pending Payment',
        reference: null,
      });
      expect(await locks.countDocuments({ ownerId: id, expiresAt: null })).toBe(
        0,
      );
    });

    it('tries a new reference when one is already used', async () => {
      await saved({ reference: 'HTL-AAAAAA' });
      const { id } = await hold();
      jest
        .spyOn(referenceRules, 'newReservationReference')
        .mockReturnValueOnce('HTL-AAAAAA')
        .mockReturnValueOnce('HTL-BBBBBB');

      expect(await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY)).toBe(
        'confirmed',
      );
      expect((await reservations.findById(id).lean())?.reference).toBe(
        'HTL-BBBBBB',
      );
    });

    it('still confirms if the notification fails, since payment succeeded', async () => {
      const { id } = await hold();
      notifier.notify.mockRejectedValueOnce(new Error('down'));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      expect(await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY)).toBe(
        'confirmed',
      );
    });
  });

  describe('expireHolds (GEN-11)', () => {
    it('expires ended holds, frees their rooms and returns their ids', async () => {
      const { id } = await hold();

      expect(await target.expireHolds(AFTER_EXPIRY)).toEqual([id]);

      expect((await reservations.findById(id).lean())?.status).toBe('Expired');
      expect(await locks.countDocuments({ ownerId: id })).toBe(0);
    });

    it('leaves holds that have not ended, and returns nothing twice', async () => {
      const { id } = await hold();

      expect(await target.expireHolds(BEFORE_EXPIRY)).toEqual([]);
      expect(await target.expireHolds(AFTER_EXPIRY)).toEqual([id]);
      expect(await target.expireHolds(AFTER_EXPIRY)).toEqual([]);
    });

    it('never expires a Confirmed reservation', async () => {
      const { id } = await hold();
      await target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY);

      expect(await target.expireHolds(AFTER_EXPIRY)).toEqual([]);
      expect((await reservations.findById(id).lean())?.status).toBe(
        'Confirmed',
      );
      expect(await locks.countDocuments({ ownerId: id })).toBe(3);
    });

    it('lets only one of a payment and an expiry win at the same moment', async () => {
      for (let run = 0; run < 5; run += 1) {
        await Promise.all([reservations.deleteMany({}), locks.deleteMany({})]);
        const { id } = await hold();

        const [result, expired] = await Promise.all([
          target.confirmPaid(id, 'pay_1', BEFORE_EXPIRY),
          target.expireHolds(AFTER_EXPIRY),
        ]);

        const status = (await reservations.findById(id).lean())?.status;
        const lockCount = await locks.countDocuments({ ownerId: id });
        if (result === 'confirmed') {
          expect(expired).toEqual([]);
          expect(status).toBe('Confirmed');
          expect(lockCount).toBe(3);
        } else {
          expect(result).toBe('not_payable');
          expect(expired).toEqual([id]);
          expect(status).toBe('Expired');
          expect(lockCount).toBe(0);
        }
      }
    });
  });

  describe('getPolicies (PAY-02)', () => {
    it('returns the policy copied when the hold was made', async () => {
      const { id } = await hold();

      expect(await target.getPolicies(id)).toEqual([
        {
          providerId: hotelId,
          providerName: 'Nile View',
          cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
          checkInTime: '14:00',
          checkOutTime: '12:00',
        },
      ]);
    });

    it('leaves out times the hotel has not set', async () => {
      policyTimes = { checkInTime: null, checkOutTime: null };
      const { id } = await hold();

      const [policy] = await target.getPolicies(id);

      expect(policy).not.toHaveProperty('checkInTime');
      expect(policy).not.toHaveProperty('checkOutTime');
    });

    it('returns no policies for an unknown reservation', async () => {
      expect(
        await target.getPolicies(new Types.ObjectId().toHexString()),
      ).toEqual([]);
    });
  });

  describe('findUserIdsWithUpcomingConfirmedBookings (ACC-15)', () => {
    it('lists each user with a Confirmed stay from today on, once', async () => {
      const today = new Types.ObjectId();
      const future = new Types.ObjectId();
      await saved({
        userId: today,
        checkIn: '2026-11-08',
        checkOut: '2026-11-10',
      });
      await saved({ userId: future, checkIn: '2026-12-01' });
      await saved({
        userId: future,
        checkIn: '2026-12-20',
        checkOut: '2026-12-22',
      });
      // Not included: already started, not Confirmed, or another hotel.
      await saved({ checkIn: '2026-11-07', checkOut: '2026-11-09' });
      await saved({ status: 'Pending Payment', reference: null });
      await saved({ status: 'Cancelled' });
      await saved({ hotelId: new Types.ObjectId() });

      const ids = await target.findUserIdsWithUpcomingConfirmedBookings(
        hotelId,
        NOW,
      );

      expect(ids.sort()).toEqual(
        [today.toHexString(), future.toHexString()].sort(),
      );
    });

    it('returns nothing for an invalid hotel id', async () => {
      expect(
        await target.findUserIdsWithUpcomingConfirmedBookings('nope', NOW),
      ).toEqual([]);
    });
  });
});
