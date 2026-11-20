import { BadRequestException } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { fakeIntegrationModule } from '../../test/hotel-bookings/fake-integration.module';
import { HotelBookingsModule } from './hotel-bookings.module';
import { HOTEL_CATALOG } from './hotel-catalog.port';
import { ReservationInventoryService } from './reservation-inventory.service';
import { HotelReservation } from './schemas/hotel-reservation.schema';
import { RoomNightLock } from './schemas/room-night-lock.schema';

// A real database with a replica set, because locking uses a transaction.
const NOW = new Date('2026-11-08T10:00:00Z');
const MINUTE = 60_000;

describe('ReservationInventoryService (RESERVATION_INVENTORY for Member 4)', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let inventory: ReservationInventoryService;
  let reservations: Model<HotelReservation>;
  let locks: Model<RoomNightLock>;

  const roomA = new Types.ObjectId();
  const roomB = new Types.ObjectId();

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
          notifier: { notify: async () => undefined },
        }),
        HotelBookingsModule,
      ],
    })
      .overrideProvider(HOTEL_CATALOG)
      .useValue({})
      .compile();
    inventory = moduleRef.get(ReservationInventoryService);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    locks = moduleRef.get(getModelToken(RoomNightLock.name));
    await Promise.all([reservations.init(), locks.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await replSet.stop();
  });

  beforeEach(() =>
    Promise.all([reservations.deleteMany({}), locks.deleteMany({})]),
  );

  /** A reservation on the given rooms, with locks like a real hold. */
  const reserve = async (overrides: Record<string, unknown> = {}) => {
    const data = {
      userId: new Types.ObjectId(),
      hotelId: new Types.ObjectId(),
      hotelName: 'Nile View',
      checkIn: '2026-12-01',
      checkOut: '2026-12-04',
      status: 'Pending Payment',
      reference: null,
      holdExpiresAt: new Date(NOW.getTime() + 10 * MINUTE),
      roomIds: [roomA],
      totalAmount: 30000,
      policy: { checkInTime: null, checkOutTime: null, cancellationTiers: [] },
      ...overrides,
    };
    const { roomIds, ...fields } = data as typeof data & {
      roomIds: Types.ObjectId[];
    };
    const reservation = await reservations.create({
      ...fields,
      rooms: roomIds.map((roomId, i) => ({
        roomId,
        name: `10${i + 1}`,
        type: 'Double',
        beds: 2,
        pricePerNight: 10000,
        adults: 1,
        childAges: [],
      })),
    });
    return reservation;
  };

  const lockFor = (
    roomId: Types.ObjectId,
    night: string,
    ownerKind: string,
    ownerId: string,
    expiresAt: Date | null = null,
  ) => locks.create({ roomId, night, ownerKind, ownerId, expiresAt });

  describe('lockNights', () => {
    it('locks every night of [from, to) for a block', async () => {
      const result = await inventory.lockNights(
        roomA.toHexString(),
        '2026-12-01',
        '2026-12-04',
        { kind: 'BLOCK', blockId: 'b1' },
        NOW,
      );

      expect(result).toEqual({ ok: true });
      const saved = await locks.find().sort({ night: 1 }).lean();
      expect(saved.map((lock) => lock.night)).toEqual([
        '2026-12-01',
        '2026-12-02',
        '2026-12-03',
      ]);
      for (const lock of saved) {
        expect(lock).toMatchObject({
          ownerKind: 'BLOCK',
          ownerId: 'b1',
          expiresAt: null,
        });
      }
    });

    it('reports an unexpired hold with its status and no reference', async () => {
      const hold = await reserve();
      await lockFor(
        roomA,
        '2026-12-02',
        'RESERVATION',
        hold.id,
        hold.holdExpiresAt,
      );

      const result = await inventory.lockNights(
        roomA.toHexString(),
        '2026-12-01',
        '2026-12-04',
        { kind: 'BLOCK', blockId: 'b1' },
        NOW,
      );

      expect(result).toEqual({
        ok: false,
        conflict: {
          night: '2026-12-02',
          owner: { kind: 'RESERVATION', reservationId: hold.id },
          reference: null,
          status: 'Pending Payment',
        },
      });
    });

    it('reports a Confirmed reservation with its reference', async () => {
      const confirmed = await reserve({
        status: 'Confirmed',
        reference: 'HTL-AB12CD',
      });
      await lockFor(roomA, '2026-12-03', 'RESERVATION', confirmed.id);

      const result = await inventory.lockNights(
        roomA.toHexString(),
        '2026-12-01',
        '2026-12-04',
        { kind: 'MAINTENANCE', opId: 'op1' },
        NOW,
      );

      expect(result).toMatchObject({
        ok: false,
        conflict: {
          night: '2026-12-03',
          reference: 'HTL-AB12CD',
          status: 'Confirmed',
        },
      });
    });

    it.each([
      ['BLOCK', { kind: 'BLOCK', blockId: 'other' }],
      ['MAINTENANCE', { kind: 'MAINTENANCE', opId: 'other' }],
    ] as const)('reports another %s as the owner', async (kind, owner) => {
      await lockFor(roomA, '2026-12-01', kind, 'other');

      const result = await inventory.lockNights(
        roomA.toHexString(),
        '2026-12-01',
        '2026-12-02',
        { kind: 'BLOCK', blockId: 'b1' },
        NOW,
      );

      expect(result).toEqual({
        ok: false,
        conflict: { night: '2026-12-01', owner },
      });
    });

    it('locks nothing when one night is taken (all or nothing)', async () => {
      await lockFor(roomA, '2026-12-03', 'BLOCK', 'other');

      await inventory.lockNights(
        roomA.toHexString(),
        '2026-12-01',
        '2026-12-04',
        { kind: 'BLOCK', blockId: 'b1' },
        NOW,
      );

      expect(await locks.countDocuments({ ownerId: 'b1' })).toBe(0);
    });

    it("treats an expired hold's locks as free and leaves its status alone", async () => {
      const hold = await reserve({ holdExpiresAt: NOW });
      await lockFor(roomA, '2026-12-02', 'RESERVATION', hold.id, NOW);

      const result = await inventory.lockNights(
        roomA.toHexString(),
        '2026-12-01',
        '2026-12-04',
        { kind: 'BLOCK', blockId: 'b1' },
        NOW,
      );

      expect(result).toEqual({ ok: true });
      expect(await locks.countDocuments({ ownerId: hold.id })).toBe(0);
      expect((await reservations.findById(hold.id).lean())?.status).toBe(
        'Pending Payment',
      );
    });

    it('allows the night after another lock (half-open ranges)', async () => {
      await lockFor(roomA, '2026-11-30', 'BLOCK', 'other');

      await expect(
        inventory.lockNights(
          roomA.toHexString(),
          '2026-12-01',
          '2026-12-02',
          { kind: 'BLOCK', blockId: 'b1' },
          NOW,
        ),
      ).resolves.toEqual({ ok: true });
    });

    it('lets exactly one of 5 simultaneous blocks take the same nights', async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          inventory.lockNights(
            roomA.toHexString(),
            '2026-12-01',
            '2026-12-04',
            { kind: 'BLOCK', blockId: `b${i}` },
            NOW,
          ),
        ),
      );

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(await locks.countDocuments()).toBe(3);
    });

    it.each([
      ['2026-12-04', '2026-12-01'],
      ['2026-12-01', '2026-12-01'],
      ['2026-02-30', '2026-03-02'],
    ])('rejects from %s to %s with 400', async (from, to) => {
      await expect(
        inventory.lockNights(
          roomA.toHexString(),
          from,
          to,
          { kind: 'BLOCK', blockId: 'b1' },
          NOW,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unlockNights', () => {
    it("releases only that owner's locks, and is safe to repeat", async () => {
      await lockFor(roomA, '2026-12-01', 'BLOCK', 'b1');
      await lockFor(roomA, '2026-12-02', 'BLOCK', 'b1');
      await lockFor(roomA, '2026-12-03', 'BLOCK', 'b2');

      await inventory.unlockNights({ kind: 'BLOCK', blockId: 'b1' });
      await inventory.unlockNights({ kind: 'BLOCK', blockId: 'b1' });

      expect(await locks.find().lean()).toEqual([
        expect.objectContaining({ ownerId: 'b2' }),
      ]);
    });

    it('does not release a different kind with the same id', async () => {
      await lockFor(roomA, '2026-12-01', 'MAINTENANCE', 'x');

      await inventory.unlockNights({ kind: 'BLOCK', blockId: 'x' });

      expect(await locks.countDocuments()).toBe(1);
    });
  });

  describe('findOverlapping', () => {
    it('returns Confirmed reservations and unexpired holds, one row per room', async () => {
      const confirmed = await reserve({
        status: 'Confirmed',
        reference: 'HTL-AB12CD',
        roomIds: [roomA, roomB],
      });
      const hold = await reserve({
        checkIn: '2026-12-10',
        checkOut: '2026-12-12',
      });

      const rows = await inventory.findOverlapping(
        [roomA.toHexString(), roomB.toHexString()],
        '2026-12-01',
        '2026-12-31',
        NOW,
      );

      expect(rows).toEqual([
        {
          roomId: roomA.toHexString(),
          reservationId: confirmed.id,
          reference: 'HTL-AB12CD',
          status: 'Confirmed',
          checkIn: '2026-12-01',
          checkOut: '2026-12-04',
        },
        {
          roomId: roomB.toHexString(),
          reservationId: confirmed.id,
          reference: 'HTL-AB12CD',
          status: 'Confirmed',
          checkIn: '2026-12-01',
          checkOut: '2026-12-04',
        },
        {
          roomId: roomA.toHexString(),
          reservationId: hold.id,
          reference: null,
          status: 'Pending Payment',
          checkIn: '2026-12-10',
          checkOut: '2026-12-12',
        },
      ]);
    });

    it.each([
      ['an expired hold', { holdExpiresAt: NOW }],
      [
        'a Cancelled reservation',
        { status: 'Cancelled', reference: 'HTL-AB12CD' },
      ],
      ['an Expired reservation', { status: 'Expired' }],
    ])('leaves out %s', async (_label, overrides) => {
      await reserve(overrides);

      expect(
        await inventory.findOverlapping(
          [roomA.toHexString()],
          '2026-12-01',
          '2026-12-31',
          NOW,
        ),
      ).toEqual([]);
    });

    describe('a Completed stay (HTL-08 grid, past nights)', () => {
      const completed = () =>
        reserve({
          status: 'Completed',
          reference: 'HTL-AB12CD',
          checkIn: '2026-11-01',
          checkOut: '2026-11-05',
        });

      it('is returned for past nights, with its reference', async () => {
        const stay = await completed();

        expect(
          await inventory.findOverlapping(
            [roomA.toHexString()],
            '2026-11-01',
            '2026-11-08',
            NOW,
          ),
        ).toEqual([
          {
            roomId: roomA.toHexString(),
            reservationId: stay.id,
            reference: 'HTL-AB12CD',
            status: 'Completed',
            checkIn: '2026-11-01',
            checkOut: '2026-11-05',
          },
        ]);
      });

      it('is never seen from today on, so it cannot block deactivating a room', async () => {
        await completed();

        // NOW is 2026-11-08 in Cairo; the deactivate check asks from today.
        expect(
          await inventory.findOverlapping([roomA.toHexString()], '2026-11-08'),
        ).toEqual([]);
      });
    });

    it('only counts shared nights: adjacent stays do not overlap', async () => {
      await reserve({ status: 'Confirmed', reference: 'HTL-AB12CD' });
      const room = [roomA.toHexString()];

      expect(
        await inventory.findOverlapping(room, '2026-12-04', '2026-12-06', NOW),
      ).toEqual([]);
      expect(
        await inventory.findOverlapping(room, '2026-11-28', '2026-12-01', NOW),
      ).toEqual([]);
      expect(
        await inventory.findOverlapping(room, '2026-12-03', '2026-12-05', NOW),
      ).toHaveLength(1);
    });

    it('with no end date, finds everything from that day on', async () => {
      await reserve({
        status: 'Confirmed',
        reference: 'HTL-AB12CD',
        checkIn: '2027-06-01',
        checkOut: '2027-06-03',
      });

      expect(
        await inventory.findOverlapping([roomA.toHexString()], '2026-11-08'),
      ).toHaveLength(1);
    });

    it('includes a stay already in progress', async () => {
      await reserve({
        status: 'Confirmed',
        reference: 'HTL-AB12CD',
        checkIn: '2026-11-06',
        checkOut: '2026-11-10',
      });

      expect(
        await inventory.findOverlapping([roomA.toHexString()], '2026-11-08'),
      ).toHaveLength(1);
    });

    it('never returns blocks or maintenance locks, or other rooms', async () => {
      await lockFor(roomA, '2026-12-01', 'BLOCK', 'b1');
      await reserve({
        status: 'Confirmed',
        reference: 'HTL-AB12CD',
        roomIds: [roomB],
      });

      expect(
        await inventory.findOverlapping([roomA.toHexString()], '2026-12-01'),
      ).toEqual([]);
    });

    it('returns nothing for no or invalid room ids', async () => {
      expect(await inventory.findOverlapping([], '2026-12-01')).toEqual([]);
      expect(await inventory.findOverlapping(['nope'], '2026-12-01')).toEqual(
        [],
      );
    });
  });

  describe('hasEverBeenReserved (HTL-06)', () => {
    it.each([
      'Pending Payment',
      'Confirmed',
      'Completed',
      'Expired',
      'Cancelled',
    ])('is true after a %s reservation', async (status) => {
      await reserve({
        status,
        reference: ['Confirmed', 'Completed', 'Cancelled'].includes(status)
          ? 'HTL-AB12CD'
          : null,
      });

      expect(await inventory.hasEverBeenReserved(roomA.toHexString())).toBe(
        true,
      );
    });

    it('is false for a room never reserved, or an invalid id', async () => {
      await reserve();

      expect(await inventory.hasEverBeenReserved(roomB.toHexString())).toBe(
        false,
      );
      expect(await inventory.hasEverBeenReserved('nope')).toBe(false);
    });
  });
});
