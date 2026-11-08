import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { BOOKING_STATUSES } from '../../integration/integration.ports';
import {
  HotelReservation,
  HotelReservationSchema,
} from './hotel-reservation.schema';
import { HotelReview, HotelReviewSchema } from './hotel-review.schema';
import { RoomNightLock, RoomNightLockSchema } from './room-night-lock.schema';

// A real database, because the duplicate rules depend on real unique indexes.
// Transactions are not needed yet, so a standalone server is enough here.
describe('Hotel booking schemas (HTL-16 to HTL-24)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let reservations: Model<HotelReservation>;
  let locks: Model<RoomNightLock>;
  let reviews: Model<HotelReview>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: HotelReservation.name, schema: HotelReservationSchema },
          { name: RoomNightLock.name, schema: RoomNightLockSchema },
          { name: HotelReview.name, schema: HotelReviewSchema },
        ]),
      ],
    }).compile();
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    locks = moduleRef.get(getModelToken(RoomNightLock.name));
    reviews = moduleRef.get(getModelToken(HotelReview.name));
    await Promise.all([reservations.init(), locks.init(), reviews.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() =>
    Promise.all([
      reservations.deleteMany({}),
      locks.deleteMany({}),
      reviews.deleteMany({}),
    ]),
  );

  const roomData = (overrides: Record<string, unknown> = {}) => ({
    roomId: new Types.ObjectId(),
    name: '101',
    type: 'Double',
    beds: 2,
    pricePerNight: 10000,
    adults: 2,
    childAges: [],
    ...overrides,
  });

  const reservationData = (overrides: Record<string, unknown> = {}) => ({
    userId: new Types.ObjectId(),
    hotelId: new Types.ObjectId(),
    hotelName: 'Nile View',
    checkIn: '2026-12-01',
    checkOut: '2026-12-04',
    holdExpiresAt: new Date('2026-11-08T10:10:00Z'),
    rooms: [roomData()],
    totalAmount: 30000,
    policy: {
      checkInTime: '14:00',
      checkOutTime: '12:00',
      cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
    },
    ...overrides,
  });

  const createReservation = (overrides: Record<string, unknown> = {}) =>
    reservations.create(reservationData(overrides));

  const withRoom = (overrides: Record<string, unknown>) =>
    createReservation({ rooms: [roomData(overrides)] });

  const withPolicy = (overrides: Record<string, unknown>) =>
    createReservation({
      policy: {
        checkInTime: '14:00',
        checkOutTime: '12:00',
        cancellationTiers: [],
        ...overrides,
      },
    });

  const hasIndex = async (
    model: Model<unknown>,
    key: Record<string, number>,
  ) => {
    const indexes = await model.collection.indexes();
    return indexes.find(
      (index) => JSON.stringify(index.key) === JSON.stringify(key),
    );
  };

  describe('HotelReservation', () => {
    it('stores a new hold as Pending Payment with no reference', async () => {
      const reservation = await createReservation();

      expect(reservation.status).toBe('Pending Payment');
      expect(reservation.reference).toBeNull();
      expect(reservation.paymentId).toBeUndefined();
      expect(reservation.cancelledAt).toBeUndefined();
    });

    it('stores the ids as ObjectIds, not strings', async () => {
      const { _id } = await createReservation();

      const raw = await reservations.collection.findOne({ _id });

      expect(raw?.userId).toBeInstanceOf(Types.ObjectId);
      expect(raw?.hotelId).toBeInstanceOf(Types.ObjectId);
      expect(raw?.rooms[0].roomId).toBeInstanceOf(Types.ObjectId);
    });

    it.each(['2026-02-30', '2026-12-1', '01-12-2026', 'tomorrow'])(
      'rejects the check-in date %p',
      async (date) => {
        await expect(createReservation({ checkIn: date })).rejects.toThrow(
          /checkIn/,
        );
      },
    );

    it.each(['2026-12-01', '2026-11-30'])(
      'rejects a check-out of %s for a 2026-12-01 check-in',
      async (checkOut) => {
        await expect(createReservation({ checkOut })).rejects.toThrow(
          /checkOut must be after checkIn/,
        );
      },
    );

    it('accepts a one-night stay', async () => {
      await expect(
        createReservation({ checkOut: '2026-12-02' }),
      ).resolves.toBeDefined();
    });

    it.each([...BOOKING_STATUSES])('accepts the status %s', async (status) => {
      await expect(createReservation({ status })).resolves.toBeDefined();
    });

    it('rejects an unknown status', async () => {
      await expect(createReservation({ status: 'Refunded' })).rejects.toThrow(
        /status/,
      );
    });

    it('accepts an HTL- reference with 6 capital letters or digits', async () => {
      const reservation = await createReservation({ reference: 'HTL-AB12CD' });

      expect(reservation.reference).toBe('HTL-AB12CD');
    });

    it.each(['FLT-AB12CD', 'HTL-ab12cd', 'HTL-AB12C', 'HTL-AB12CDE'])(
      'rejects the reference %s',
      async (reference) => {
        await expect(createReservation({ reference })).rejects.toThrow(
          /reference/,
        );
      },
    );

    it.each([0, -100, 10.5])('rejects a total of %s', async (totalAmount) => {
      await expect(createReservation({ totalAmount })).rejects.toThrow(
        /totalAmount/,
      );
    });

    it.each(['userId', 'hotelId', 'hotelName', 'holdExpiresAt', 'policy'])(
      'requires %s',
      async (field) => {
        await expect(createReservation({ [field]: undefined })).rejects.toThrow(
          new RegExp(field),
        );
      },
    );

    describe('rooms', () => {
      it('rejects a reservation with no rooms', async () => {
        await expect(createReservation({ rooms: [] })).rejects.toThrow(
          /at least one room/,
        );
      });

      it('rejects the same room twice', async () => {
        const roomId = new Types.ObjectId();

        await expect(
          createReservation({
            rooms: [roomData({ roomId }), roomData({ roomId, name: '102' })],
          }),
        ).rejects.toThrow(/cannot be reserved twice/);
      });

      it('keeps several different rooms with their own guests', async () => {
        const reservation = await createReservation({
          rooms: [
            roomData({ adults: 2 }),
            roomData({ name: '102', adults: 0, childAges: [4, 17] }),
          ],
        });

        expect(reservation.rooms).toHaveLength(2);
        expect(reservation.rooms[1].childAges).toEqual([4, 17]);
      });

      it.each([[[-1]], [[18]], [[3.5]]])(
        'rejects the child ages %j',
        async (childAges) => {
          await expect(withRoom({ childAges })).rejects.toThrow(/child's age/);
        },
      );

      it.each([
        ['pricePerNight', 0],
        ['pricePerNight', 99.5],
        ['adults', -1],
        ['adults', 1.5],
        ['beds', 0],
      ])('rejects %s = %s', async (field, value) => {
        await expect(withRoom({ [field]: value })).rejects.toThrow(
          new RegExp(field),
        );
      });

      it.each(['roomId', 'name', 'type', 'pricePerNight'])(
        'requires the room %s',
        async (field) => {
          await expect(withRoom({ [field]: undefined })).rejects.toThrow(
            new RegExp(field),
          );
        },
      );
    });

    describe('policy copy', () => {
      it('accepts a hotel that has not set its policy yet', async () => {
        const reservation = await withPolicy({
          checkInTime: null,
          checkOutTime: null,
        });

        expect(reservation.policy.checkInTime).toBeNull();
        expect(reservation.policy.cancellationTiers).toEqual([]);
      });

      it.each(['24:00', '9:00', '14:60', '2pm'])(
        'rejects the time %s',
        async (time) => {
          await expect(withPolicy({ checkInTime: time })).rejects.toThrow(
            /checkInTime/,
          );
        },
      );

      it('keeps decimal refund percentages', async () => {
        const reservation = await withPolicy({
          cancellationTiers: [{ daysBefore: 3, refundPercent: 33.5 }],
        });

        expect(reservation.policy.cancellationTiers[0].refundPercent).toBe(
          33.5,
        );
      });

      it.each([
        ['refundPercent', { daysBefore: 3, refundPercent: 101 }],
        ['refundPercent', { daysBefore: 3, refundPercent: -1 }],
        ['daysBefore', { daysBefore: -1, refundPercent: 50 }],
        ['daysBefore', { daysBefore: 1.5, refundPercent: 50 }],
      ])('rejects a tier with a bad %s', async (field, tier) => {
        await expect(withPolicy({ cancellationTiers: [tier] })).rejects.toThrow(
          new RegExp(field),
        );
      });
    });

    describe('indexes', () => {
      it('rejects a duplicate reference', async () => {
        await createReservation({ reference: 'HTL-AB12CD' });

        await expect(
          createReservation({ reference: 'HTL-AB12CD' }),
        ).rejects.toMatchObject({ code: 11000 });
      });

      it('allows many reservations without a reference', async () => {
        await createReservation();

        await expect(createReservation()).resolves.toBeDefined();
      });

      it('has the history, moderator, room and status indexes', async () => {
        const keys: Record<string, number>[] = [
          { userId: 1, checkIn: -1 },
          { hotelId: 1, checkIn: -1 },
          { 'rooms.roomId': 1, status: 1 },
          { status: 1, holdExpiresAt: 1 },
          { status: 1, checkOut: 1 },
        ];
        for (const key of keys) {
          expect(await hasIndex(reservations, key)).toBeDefined();
        }
        expect((await hasIndex(reservations, { reference: 1 }))?.unique).toBe(
          true,
        );
      });
    });
  });

  describe('RoomNightLock', () => {
    const roomId = new Types.ObjectId();
    const lock = (overrides: Record<string, unknown> = {}) =>
      locks.create({
        roomId,
        night: '2026-12-01',
        ownerKind: 'RESERVATION',
        ownerId: new Types.ObjectId().toHexString(),
        ...overrides,
      });

    it('stores a lock with no expiry by default', async () => {
      const saved = await lock();

      expect(saved.expiresAt).toBeNull();
      expect(saved.createdAt).toBeInstanceOf(Date);
    });

    it('rejects a second owner for the same room and night', async () => {
      await lock();

      await expect(
        lock({ ownerKind: 'BLOCK', ownerId: 'block-1' }),
      ).rejects.toMatchObject({ code: 11000 });
    });

    it('allows the same night for another room and the next night for this room', async () => {
      await lock();

      await expect(
        lock({ roomId: new Types.ObjectId() }),
      ).resolves.toBeDefined();
      await expect(lock({ night: '2026-12-02' })).resolves.toBeDefined();
    });

    it.each(['RESERVATION', 'BLOCK', 'MAINTENANCE'])(
      'accepts the owner kind %s',
      async (ownerKind) => {
        await expect(lock({ ownerKind })).resolves.toBeDefined();
      },
    );

    it('rejects an unknown owner kind', async () => {
      await expect(lock({ ownerKind: 'ADMIN' })).rejects.toThrow(/ownerKind/);
    });

    it.each(['2026-02-30', '2026-12-1'])(
      'rejects the night %s',
      async (night) => {
        await expect(lock({ night })).rejects.toThrow(/night/);
      },
    );

    it('has the unique room-night index and the owner index', async () => {
      expect((await hasIndex(locks, { roomId: 1, night: 1 }))?.unique).toBe(
        true,
      );
      expect(await hasIndex(locks, { ownerKind: 1, ownerId: 1 })).toBeDefined();
    });
  });

  describe('HotelReview', () => {
    const review = (overrides: Record<string, unknown> = {}) =>
      reviews.create({
        reservationId: new Types.ObjectId(),
        hotelId: new Types.ObjectId(),
        userId: new Types.ObjectId(),
        rating: 4,
        text: 'Great stay',
        ...overrides,
      });

    it('stores a new review as visible and not deleted', async () => {
      const saved = await review();

      expect(saved.hidden).toBe(false);
      expect(saved.deletedAt).toBeNull();
    });

    it.each([0, 6, 4.5])('rejects the rating %s', async (rating) => {
      await expect(review({ rating })).rejects.toThrow(/rating/);
    });

    it('accepts text of exactly 1000 characters and rejects 1001', async () => {
      await expect(review({ text: 'a'.repeat(1000) })).resolves.toBeDefined();
      await expect(review({ text: 'a'.repeat(1001) })).rejects.toThrow(/text/);
    });

    it('trims the text', async () => {
      expect((await review({ text: '  Nice  ' })).text).toBe('Nice');
    });

    it.each(['', '   '])(
      'treats the blank text %p as no text',
      async (text) => {
        expect((await review({ text })).text).toBeUndefined();
      },
    );

    it('allows a rating with no text', async () => {
      expect((await review({ text: undefined })).text).toBeUndefined();
    });

    it('allows one review per stay, even after an admin deletes it', async () => {
      const reservationId = new Types.ObjectId();
      await review({ reservationId, deletedAt: new Date() });

      await expect(review({ reservationId })).rejects.toMatchObject({
        code: 11000,
      });
    });

    it('has the unique stay index and the hotel listing index', async () => {
      expect((await hasIndex(reviews, { reservationId: 1 }))?.unique).toBe(
        true,
      );
      expect(
        await hasIndex(reviews, {
          hotelId: 1,
          hidden: 1,
          deletedAt: 1,
          createdAt: -1,
        }),
      ).toBeDefined();
    });
  });
});
