import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { CreateHotelReservationDto } from './dto/create-hotel-reservation.dto';
import { HotelBookingsModule } from './hotel-bookings.module';
import {
  CatalogHotel,
  CatalogPolicy,
  CatalogRoom,
  HOTEL_CATALOG,
} from './hotel-catalog.port';
import { HotelReservationsService } from './hotel-reservations.service';
import { HISTORY_GROUPS, historyGroup } from './rules/grouping';
import { HotelReservation } from './schemas/hotel-reservation.schema';
import { RoomNightLock } from './schemas/room-night-lock.schema';
import { fakeIntegrationModule } from '../../test/hotel-bookings/fake-integration.module';

// Member 1's provider directory and Member 4's hotel data are fakes; the
// database is real, with a replica set, because holds use transactions.
const providers = {
  exists: jest.fn(async () => true),
  isActive: jest.fn(async () => true),
  setActive: jest.fn(),
};
const FakeIntegrationModule = fakeIntegrationModule({
  providers,
  notifier: { notify: jest.fn(async () => undefined) },
});

const hotelId = new Types.ObjectId().toHexString();
const NOW = new Date('2026-11-08T10:00:00Z'); // 2026-11-08 in Cairo
const MINUTE = 60_000;

const makeRoom = (overrides: Partial<CatalogRoom> = {}): CatalogRoom => ({
  id: new Types.ObjectId().toHexString(),
  hotelId,
  name: '101',
  type: 'Double',
  beds: 2,
  maxOccupancy: 3,
  pricePerNight: 10000,
  availability: [{ startDate: '2026-11-01', endDate: '2027-03-01' }],
  blocks: [],
  ...overrides,
});

describe('HotelReservationsService.hold (HTL-16, HTL-18)', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let service: HotelReservationsService;
  let reservations: Model<HotelReservation>;
  let locks: Model<RoomNightLock>;

  let hotel: CatalogHotel;
  let rooms: CatalogRoom[];
  let policy: CatalogPolicy;
  const catalog = {
    findById: jest.fn(async () => hotel),
    findRooms: jest.fn(async () => rooms),
    getPolicy: jest.fn(async () => policy),
  };

  const user = {
    id: new Types.ObjectId().toHexString(),
  } as AuthenticatedUser;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        FakeIntegrationModule,
        HotelBookingsModule,
      ],
    })
      .overrideProvider(HOTEL_CATALOG)
      .useValue(catalog)
      .compile();
    service = moduleRef.get(HotelReservationsService);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    locks = moduleRef.get(getModelToken(RoomNightLock.name));
    // Collections must exist before a transaction writes to them.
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
    providers.exists.mockResolvedValue(true);
    providers.isActive.mockResolvedValue(true);
    hotel = { id: hotelId, name: 'Nile View', isActive: true };
    rooms = [
      makeRoom(),
      makeRoom({ name: '102', pricePerNight: 15000, maxOccupancy: 2 }),
    ];
    policy = {
      checkInTime: '14:00',
      checkOutTime: '12:00',
      cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
    };
  });

  const request = (
    overrides: Partial<CreateHotelReservationDto> = {},
  ): CreateHotelReservationDto => ({
    hotelId,
    checkIn: '2026-12-01',
    checkOut: '2026-12-04',
    rooms: [{ roomId: rooms[0].id, adults: 2, childAges: [] }],
    ...overrides,
  });

  const bothRooms = [
    { roomId: '', adults: 2, childAges: [] },
    { roomId: '', adults: 0, childAges: [6] },
  ];
  const withBothRooms = () =>
    request({
      rooms: bothRooms.map((room, index) => ({
        ...room,
        roomId: rooms[index].id,
      })),
    });

  /** Runs a call that should fail, and returns its error. */
  const failure = async (call: Promise<unknown>) => {
    try {
      await call;
    } catch (error) {
      return error as Error & { getResponse?: () => unknown };
    }
    throw new Error('Expected the call to fail');
  };

  describe('a successful hold', () => {
    it('holds every room as one Pending Payment reservation for 10 minutes', async () => {
      const result = await service.hold(user, withBothRooms(), NOW);

      expect(result).toMatchObject({
        status: 'Pending Payment',
        reference: null,
        hotelId,
        hotelName: 'Nile View',
        checkIn: '2026-12-01',
        checkOut: '2026-12-04',
        nights: 3,
        currency: 'EGP',
      });
      expect(result.holdExpiresAt).toEqual(
        new Date(NOW.getTime() + 10 * MINUTE),
      );
      expect(await reservations.countDocuments()).toBe(1);
    });

    it('totals each room price x nights, in cents', async () => {
      const result = await service.hold(user, withBothRooms(), NOW);

      // (100.00 + 150.00) x 3 nights
      expect(result.totalAmount).toBe(75000);
    });

    it('copies the rooms, guests and policy into the reservation', async () => {
      const result = await service.hold(user, withBothRooms(), NOW);

      expect(result.rooms).toEqual([
        {
          roomId: rooms[0].id,
          name: '101',
          type: 'Double',
          beds: 2,
          pricePerNight: 10000,
          adults: 2,
          childAges: [],
        },
        {
          roomId: rooms[1].id,
          name: '102',
          type: 'Double',
          beds: 2,
          pricePerNight: 15000,
          adults: 0,
          childAges: [6],
        },
      ]);
      expect(result.policy).toEqual(policy);
    });

    it('keeps the booking-time price when the room price changes later', async () => {
      const { id } = await service.hold(user, request(), NOW);
      rooms[0].pricePerNight = 99999;

      const saved = await reservations.findById(id).lean();

      expect(saved?.rooms[0].pricePerNight).toBe(10000);
      expect(saved?.totalAmount).toBe(30000);
    });

    it('takes one lock per room per night, ending with the hold', async () => {
      const { id, holdExpiresAt } = await service.hold(
        user,
        withBothRooms(),
        NOW,
      );

      const saved = await locks.find().lean();

      expect(saved).toHaveLength(6);
      expect(new Set(saved.map((lock) => lock.night))).toEqual(
        new Set(['2026-12-01', '2026-12-02', '2026-12-03']),
      );
      for (const lock of saved) {
        expect(lock).toMatchObject({ ownerKind: 'RESERVATION', ownerId: id });
        expect(lock.expiresAt).toEqual(holdExpiresAt);
      }
    });

    it('accepts a check-in today (Cairo date)', async () => {
      await expect(
        service.hold(
          user,
          request({ checkIn: '2026-11-08', checkOut: '2026-11-09' }),
          NOW,
        ),
      ).resolves.toBeDefined();
    });

    it('lets the next guest check in on the previous check-out day', async () => {
      await service.hold(user, request(), NOW);

      await expect(
        service.hold(
          user,
          request({ checkIn: '2026-12-04', checkOut: '2026-12-06' }),
          NOW,
        ),
      ).resolves.toBeDefined();
    });
  });

  describe('all or nothing', () => {
    it('rejects a room held by an unexpired hold with 409', async () => {
      await service.hold(user, request(), NOW);

      const error = await failure(
        service.hold(
          user,
          request({ checkIn: '2026-12-03', checkOut: '2026-12-05' }),
          NOW,
        ),
      );

      expect(error).toBeInstanceOf(ConflictException);
    });

    it('leaves no lock and no reservation behind when one of two rooms is taken', async () => {
      await service.hold(
        user,
        request({ rooms: [{ roomId: rooms[1].id, adults: 1, childAges: [] }] }),
        NOW,
      );

      const error = await failure(service.hold(user, withBothRooms(), NOW));

      expect(error).toBeInstanceOf(ConflictException);
      expect(await reservations.countDocuments()).toBe(1);
      expect(await locks.countDocuments({ roomId: rooms[0].id })).toBe(0);
      expect(await locks.countDocuments()).toBe(3);
    });

    it('lets exactly one of 10 simultaneous requests hold the same room', async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 10 }, () => service.hold(user, request(), NOW)),
      );

      const held = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(held).toHaveLength(1);
      expect(rejected).toHaveLength(9);
      for (const r of rejected) {
        expect(r.reason).toBeInstanceOf(ConflictException);
      }
      expect(await reservations.countDocuments()).toBe(1);
      expect(await locks.countDocuments()).toBe(3);
    });
  });

  describe('nights taken by other lock owners', () => {
    it.each([
      ['a Confirmed reservation (lock with no expiry)', 'RESERVATION'],
      ["Member 4's block", 'BLOCK'],
      ["Member 4's maintenance lock", 'MAINTENANCE'],
    ])('rejects a night taken by %s with 409', async (_label, ownerKind) => {
      await locks.create({
        roomId: new Types.ObjectId(rooms[0].id),
        night: '2026-12-02',
        ownerKind,
        ownerId: 'other-owner',
        expiresAt: null,
      });

      await expect(service.hold(user, request(), NOW)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(await reservations.countDocuments()).toBe(0);
      expect(await locks.countDocuments()).toBe(1);
    });

    it('never frees a lock with no expiry, even long after', async () => {
      await locks.create({
        roomId: new Types.ObjectId(rooms[0].id),
        night: '2026-12-02',
        ownerKind: 'RESERVATION',
        ownerId: 'confirmed-one',
        expiresAt: null,
      });
      const muchLater = new Date('2026-11-30T10:00:00Z');

      await expect(
        service.hold(user, request(), muchLater),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(await locks.countDocuments({ ownerId: 'confirmed-one' })).toBe(1);
    });
  });

  describe('expired holds', () => {
    it('treats an expired hold as free and leaves its status to Member 6', async () => {
      const first = await service.hold(user, request(), NOW);
      const later = new Date(NOW.getTime() + 11 * MINUTE);

      const second = await service.hold(user, request(), later);

      expect(second.id).not.toBe(first.id);
      const old = await reservations.findById(first.id).lean();
      expect(old?.status).toBe('Pending Payment');
      expect(await locks.countDocuments({ ownerId: first.id })).toBe(0);
      expect(await locks.countDocuments({ ownerId: second.id })).toBe(3);
    });

    it('still blocks one second before the hold ends', async () => {
      await service.hold(user, request(), NOW);
      const almost = new Date(NOW.getTime() + 10 * MINUTE - 1000);

      await expect(
        service.hold(user, request(), almost),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('hotel and room checks', () => {
    it('rejects an unknown hotel with 404', async () => {
      providers.exists.mockResolvedValue(false);

      await expect(service.hold(user, request(), NOW)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects a deactivated hotel with 409 and saves nothing', async () => {
      providers.isActive.mockResolvedValue(false);

      await expect(service.hold(user, request(), NOW)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(await reservations.countDocuments()).toBe(0);
    });

    it('rejects a room that is not an active room of this hotel with 400', async () => {
      const error = await failure(
        service.hold(
          user,
          request({
            rooms: [
              {
                roomId: new Types.ObjectId().toHexString(),
                adults: 1,
                childAges: [],
              },
            ],
          }),
          NOW,
        ),
      );

      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.getResponse?.()).toMatchObject({
        details: [{ field: 'rooms.0.roomId' }],
      });
    });

    it.each([
      [
        'a gap in the bookable ranges',
        { availability: [{ startDate: '2026-11-01', endDate: '2026-12-02' }] },
        /not bookable on 2026-12-02/,
      ],
      [
        'no bookable range at all',
        { availability: [] },
        /not bookable on 2026-12-01/,
      ],
      [
        'a blocked night',
        { blocks: [{ startDate: '2026-12-03', endDate: '2026-12-05' }] },
        /blocked on 2026-12-03/,
      ],
    ])('rejects %s with 409', async (_label, change, message) => {
      Object.assign(rooms[0], change);

      const error = await failure(service.hold(user, request(), NOW));

      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toMatch(message);
      expect(await locks.countDocuments()).toBe(0);
    });
  });

  describe('request rules (400)', () => {
    const fieldsOf = async (dto: CreateHotelReservationDto) => {
      const error = await failure(service.hold(user, dto, NOW));
      expect(error).toBeInstanceOf(BadRequestException);
      return (
        error.getResponse?.() as { details: { field: string }[] }
      ).details.map((d) => d.field);
    };

    it('rejects a check-in in the past', async () => {
      expect(
        await fieldsOf(
          request({ checkIn: '2026-11-07', checkOut: '2026-11-09' }),
        ),
      ).toEqual(['checkIn']);
    });

    it('rejects a check-out that is not after check-in', async () => {
      expect(
        await fieldsOf(
          request({ checkIn: '2026-12-04', checkOut: '2026-12-04' }),
        ),
      ).toEqual(['checkOut']);
    });

    it('rejects a reservation with no adult', async () => {
      expect(
        await fieldsOf(
          request({
            rooms: [{ roomId: rooms[0].id, adults: 0, childAges: [9] }],
          }),
        ),
      ).toEqual(['rooms']);
    });

    it('rejects more guests than the room holds (children count)', async () => {
      expect(
        await fieldsOf(
          request({
            rooms: [{ roomId: rooms[0].id, adults: 2, childAges: [4, 8] }],
          }),
        ),
      ).toEqual(['rooms.0']);
    });

    it('rejects the same room twice', async () => {
      expect(
        await fieldsOf(
          request({
            rooms: [
              { roomId: rooms[0].id, adults: 1, childAges: [] },
              { roomId: rooms[0].id, adults: 1, childAges: [] },
            ],
          }),
        ),
      ).toEqual(['rooms.1.roomId']);
    });

    it('checks the request before touching the database', async () => {
      await failure(
        service.hold(user, request({ checkIn: '2026-11-01' }), NOW),
      );

      expect(catalog.findRooms).not.toHaveBeenCalled();
      expect(await reservations.countDocuments()).toBe(0);
    });
  });

  describe('history (HTL-20)', () => {
    const otherUser = new Types.ObjectId();

    /** A reservation saved directly, for states a hold cannot produce. */
    const saved = (overrides: Record<string, unknown> = {}) =>
      reservations.create({
        userId: new Types.ObjectId(user.id),
        hotelId: new Types.ObjectId(hotelId),
        hotelName: 'Nile View',
        checkIn: '2026-12-01',
        checkOut: '2026-12-04',
        status: 'Confirmed',
        reference: null,
        holdExpiresAt: NOW,
        rooms: [
          {
            roomId: new Types.ObjectId(),
            name: '101',
            type: 'Double',
            beds: 2,
            pricePerNight: 10000,
            adults: 2,
            childAges: [5],
          },
        ],
        totalAmount: 30000,
        policy: {
          checkInTime: '14:00',
          checkOutTime: '12:00',
          cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
        },
        ...overrides,
      });

    /** Today in Cairo is 2026-11-08 at NOW. */
    const cases = {
      future: { checkIn: '2026-12-01', checkOut: '2026-12-04' },
      inProgress: { checkIn: '2026-11-06', checkOut: '2026-11-10' },
      checkOutToday: { checkIn: '2026-11-05', checkOut: '2026-11-08' },
      endedYesterday: { checkIn: '2026-11-01', checkOut: '2026-11-07' },
      completed: {
        status: 'Completed',
        checkIn: '2026-10-01',
        checkOut: '2026-10-03',
      },
      cancelled: { status: 'Cancelled', cancelledAt: NOW },
      activeHold: {
        status: 'Pending Payment',
        holdExpiresAt: new Date(NOW.getTime() + 5 * MINUTE),
      },
      endedHold: {
        status: 'Pending Payment',
        holdExpiresAt: new Date(NOW.getTime() - MINUTE),
      },
      expired: { status: 'Expired' },
      otherUsers: { userId: otherUser },
    };

    const saveAll = async () => {
      const ids: Record<string, string> = {};
      for (const [name, overrides] of Object.entries(cases)) {
        ids[name] = (await saved(overrides)).id;
      }
      return ids;
    };

    const idsIn = async (group: 'Upcoming' | 'Past' | 'Cancelled') =>
      (await service.listForUser(user.id, group, 1, NOW)).data
        .map((row) => row.id)
        .sort();

    it('puts each reservation in the right group', async () => {
      const ids = await saveAll();

      expect(await idsIn('Upcoming')).toEqual(
        [ids.future, ids.inProgress, ids.checkOutToday, ids.activeHold].sort(),
      );
      expect(await idsIn('Past')).toEqual(
        [ids.endedYesterday, ids.completed].sort(),
      );
      expect(await idsIn('Cancelled')).toEqual([ids.cancelled]);
    });

    it('lists exactly what historyGroup says, for every case', async () => {
      await saveAll();
      const today = '2026-11-08';
      const mine = await reservations.find({
        userId: new Types.ObjectId(user.id),
      });

      for (const group of HISTORY_GROUPS) {
        const expected = mine
          .filter((r) => historyGroup(r, today, NOW) === group)
          .map((r) => r.id)
          .sort();
        expect(await idsIn(group)).toEqual(expected);
      }
    });

    it('never lists Expired, ended holds or other users', async () => {
      const ids = await saveAll();
      const all = [
        ...(await idsIn('Upcoming')),
        ...(await idsIn('Past')),
        ...(await idsIn('Cancelled')),
      ];

      expect(all).not.toContain(ids.expired);
      expect(all).not.toContain(ids.endedHold);
      expect(all).not.toContain(ids.otherUsers);
    });

    it('shows reference, hotel, rooms, dates, guests, total and status', async () => {
      await saved({ reference: 'HTL-AB12CD', confirmedAt: NOW });

      const [row] = (await service.listForUser(user.id, 'Upcoming', 1, NOW))
        .data;

      expect(row).toMatchObject({
        reference: 'HTL-AB12CD',
        status: 'Confirmed',
        hotelId,
        hotelName: 'Nile View',
        checkIn: '2026-12-01',
        checkOut: '2026-12-04',
        nights: 3,
        rooms: [{ name: '101', adults: 2, childAges: [5] }],
        totalAmount: 30000,
        currency: 'EGP',
        holdExpiresAt: null,
      });
    });

    it('shows the hold end time only for Pending Payment', async () => {
      const holdEnd = new Date(NOW.getTime() + 5 * MINUTE);
      await saved({ status: 'Pending Payment', holdExpiresAt: holdEnd });

      const [row] = (await service.listForUser(user.id, 'Upcoming', 1, NOW))
        .data;

      expect(row).toMatchObject({ reference: null, holdExpiresAt: holdEnd });
    });

    it('pages 10 at a time, newest stay first', async () => {
      for (let day = 1; day <= 25; day += 1) {
        const date = `2027-01-${String(day).padStart(2, '0')}`;
        await saved({
          checkIn: date,
          checkOut: `2027-02-${String(day).padStart(2, '0')}`,
        });
      }

      const first = await service.listForUser(user.id, 'Upcoming', 1, NOW);
      const last = await service.listForUser(user.id, 'Upcoming', 3, NOW);

      expect(first).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 25,
        totalPages: 3,
      });
      expect(first.data.map((r) => r.checkIn).slice(0, 2)).toEqual([
        '2027-01-25',
        '2027-01-24',
      ]);
      expect(last.data.map((r) => r.checkIn)).toEqual([
        '2027-01-05',
        '2027-01-04',
        '2027-01-03',
        '2027-01-02',
        '2027-01-01',
      ]);
    });

    it('returns an empty page when there is nothing', async () => {
      expect(await service.listForUser(user.id, 'Past', 1, NOW)).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    describe('details', () => {
      it('returns the full reservation with its policy and dates', async () => {
        const reservation = await saved({
          reference: 'HTL-AB12CD',
          confirmedAt: NOW,
          paymentId: 'pay_1',
        });

        expect(
          await service.getOwned(user.id, reservation.id, NOW),
        ).toMatchObject({
          id: reservation.id,
          reference: 'HTL-AB12CD',
          status: 'Confirmed',
          policy: {
            checkInTime: '14:00',
            checkOutTime: '12:00',
            cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
          },
          confirmedAt: NOW,
          cancelledAt: null,
        });
      });

      it.each(['otherUsers', 'expired', 'endedHold'] as const)(
        'returns 404 for the %s case',
        async (name) => {
          const reservation = await saved(cases[name]);

          await expect(
            service.getOwned(user.id, reservation.id, NOW),
          ).rejects.toBeInstanceOf(NotFoundException);
        },
      );

      it('returns 404 for an unknown id', async () => {
        await expect(
          service.getOwned(user.id, new Types.ObjectId().toHexString(), NOW),
        ).rejects.toBeInstanceOf(NotFoundException);
      });
    });
  });

  describe('check after commit (HOTELS-DESIGN.md section 4)', () => {
    it('removes the hold if a room was deactivated while it was saved', async () => {
      catalog.findRooms
        .mockResolvedValueOnce(rooms)
        .mockResolvedValueOnce([rooms[1]]);

      const error = await failure(service.hold(user, request(), NOW));

      expect(error).toBeInstanceOf(ConflictException);
      expect(await reservations.countDocuments()).toBe(0);
      expect(await locks.countDocuments()).toBe(0);
    });

    it('removes the hold if the hotel was deactivated while it was saved', async () => {
      catalog.findById
        .mockResolvedValueOnce(hotel)
        .mockResolvedValueOnce({ ...hotel, isActive: false });

      const error = await failure(service.hold(user, request(), NOW));

      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toMatch(/deactivated/);
      expect(await reservations.countDocuments()).toBe(0);
      expect(await locks.countDocuments()).toBe(0);
    });

    it('removes the hold if a night stopped being bookable while it was saved', async () => {
      catalog.findRooms
        .mockResolvedValueOnce(rooms)
        .mockResolvedValueOnce([{ ...rooms[0], availability: [] }, rooms[1]]);

      await expect(service.hold(user, request(), NOW)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(await reservations.countDocuments()).toBe(0);
      expect(await locks.countDocuments()).toBe(0);
    });
  });
});
