import { BadRequestException, NotFoundException } from '@nestjs/common';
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
import { User, UserSchema } from '../users/schemas/user.schema';
import { HotelBookingsModule } from './hotel-bookings.module';
import {
  CatalogHotelProfile,
  CatalogRoom,
  HOTEL_CATALOG,
} from './hotel-catalog.port';
import { HotelDetailsService } from './hotel-details.service';
import { HotelPaymentTarget } from './hotel-payment-target';
import { HotelReservationsService } from './hotel-reservations.service';
import { HotelReservation } from './schemas/hotel-reservation.schema';
import { RoomNightLock } from './schemas/room-night-lock.schema';

// A real database with a replica set: rooms are taken by real holds.
const NOW = new Date('2026-11-08T10:00:00Z'); // 2026-11-08 in Cairo
const MINUTE = 60_000;

describe('HotelDetailsService (HTL-02, HTL-15)', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let service: HotelDetailsService;
  let holds: HotelReservationsService;
  let payments: HotelPaymentTarget;
  let reservations: Model<HotelReservation>;
  let locks: Model<RoomNightLock>;

  const hotelId = new Types.ObjectId().toHexString();
  let profile: CatalogHotelProfile | null;
  let rooms: CatalogRoom[];
  const catalog = {
    findById: jest.fn(async () => profile),
    getProfile: jest.fn(async () => profile),
    findRooms: jest.fn(async () => rooms),
    getPolicy: jest.fn(async () => profile!.policy),
  };

  const user = { id: new Types.ObjectId().toHexString() } as AuthenticatedUser;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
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
      .useValue(catalog)
      .compile();
    service = moduleRef.get(HotelDetailsService);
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

  const makeRoom = (
    name: string,
    price: number,
    extra: Partial<CatalogRoom> = {},
  ) => ({
    id: new Types.ObjectId().toHexString(),
    hotelId,
    name,
    type: 'Double',
    beds: 2,
    maxOccupancy: 3,
    pricePerNight: price,
    availability: [{ startDate: '2026-11-01', endDate: '2027-06-01' }],
    blocks: [],
    ...extra,
  });

  beforeEach(async () => {
    await Promise.all([reservations.deleteMany({}), locks.deleteMany({})]);
    profile = {
      id: hotelId,
      name: 'Nile View',
      isActive: true,
      address: '1 Corniche',
      cityId: 'cairo',
      countryCode: 'EG',
      description: 'On the river',
      starClass: 4,
      amenities: ['Pool', 'Wi-Fi'],
      photos: [{ id: 'p1', url: '/uploads/p1.jpg' }],
      policy: {
        checkInTime: '14:00',
        checkOutTime: '12:00',
        cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
      },
    };
    rooms = [
      makeRoom('201', 20000),
      makeRoom('101', 10000),
      makeRoom('102', 10000),
    ];
  });

  const stay = { checkIn: '2026-12-01', checkOut: '2026-12-04' };
  const freeNames = async (dates = stay, now = NOW) =>
    (await service.listFreeRooms(hotelId, { ...dates, page: 1 }, now)).data.map(
      (room) => room.name,
    );
  const holdRoom = (room: CatalogRoom, checkIn: string, checkOut: string) =>
    holds.hold(
      user,
      {
        hotelId,
        checkIn,
        checkOut,
        rooms: [{ roomId: room.id, adults: 1, childAges: [] }],
      },
      NOW,
    );

  describe('free rooms (HTL-15)', () => {
    it('lists type, beds, occupancy, price per night and total stay price, cheapest first', async () => {
      const page = await service.listFreeRooms(
        hotelId,
        { ...stay, page: 1 },
        NOW,
      );

      expect(page).toMatchObject({
        checkIn: '2026-12-01',
        checkOut: '2026-12-04',
        nights: 3,
        total: 3,
        page: 1,
        pageSize: 10,
      });
      expect(page.data.map((r) => r.name)).toEqual(['101', '102', '201']);
      expect(page.data[0]).toEqual({
        id: rooms[1].id,
        name: '101',
        type: 'Double',
        beds: 2,
        maxOccupancy: 3,
        pricePerNight: 10000,
        totalStayPrice: 30000,
        currency: 'EGP',
      });
    });

    it('leaves out a room held by an unexpired hold or a Confirmed reservation', async () => {
      const held = await holdRoom(rooms[1], '2026-12-03', '2026-12-05');
      await holdRoom(rooms[2], '2026-11-28', '2026-12-02');
      await payments.confirmPaid(held.id, 'pay_1', NOW);

      expect(await freeNames()).toEqual(['201']);
    });

    it('counts an expired hold as free', async () => {
      await holdRoom(rooms[1], '2026-12-01', '2026-12-04');
      const later = new Date(NOW.getTime() + 11 * MINUTE);

      expect(await freeNames(stay, later)).toEqual(['101', '102', '201']);
    });

    it('leaves out a room blocked by a lock or by a blocked range', async () => {
      await locks.create({
        roomId: new Types.ObjectId(rooms[1].id),
        night: '2026-12-02',
        ownerKind: 'BLOCK',
        ownerId: 'b1',
        expiresAt: null,
      });
      rooms[2].blocks = [{ startDate: '2026-12-03', endDate: '2026-12-10' }];

      expect(await freeNames()).toEqual(['201']);
    });

    it('leaves out a room not bookable on every night', async () => {
      rooms[0].availability = [
        { startDate: '2026-11-01', endDate: '2026-12-03' },
      ];
      rooms[1].availability = [];

      expect(await freeNames()).toEqual(['102']);
    });

    it('counts a room free when another stay ends on its check-in day', async () => {
      await holdRoom(rooms[1], '2026-11-28', '2026-12-01');

      expect(await freeNames()).toContain('101');
    });

    it('pages 10 at a time', async () => {
      rooms = Array.from({ length: 12 }, (_, i) =>
        makeRoom(`R${String(i).padStart(2, '0')}`, 10000 + i),
      );

      const second = await service.listFreeRooms(
        hotelId,
        { ...stay, page: 2 },
        NOW,
      );

      expect(second).toMatchObject({ total: 12, totalPages: 2 });
      expect(second.data.map((r) => r.name)).toEqual(['R10', 'R11']);
    });

    it('shows no rooms for a deactivated hotel', async () => {
      profile!.isActive = false;

      expect(
        await service.listFreeRooms(hotelId, { ...stay, page: 1 }, NOW),
      ).toMatchObject({ data: [], total: 0 });
    });

    it.each([
      [
        'a check-in in the past',
        { checkIn: '2026-11-07', checkOut: '2026-11-09' },
        'checkIn',
      ],
      [
        'check-out on check-in day',
        { checkIn: '2026-12-01', checkOut: '2026-12-01' },
        'checkOut',
      ],
      [
        'an invalid date',
        { checkIn: '2026-02-30', checkOut: '2026-03-02' },
        'checkIn',
      ],
    ])('rejects %s (400)', async (_label, dates, field) => {
      try {
        await service.listFreeRooms(hotelId, { ...dates, page: 1 }, NOW);
        throw new Error('Expected a 400');
      } catch (error) {
        expect(error).toBeInstanceOf(BadRequestException);
        expect((error as BadRequestException).getResponse()).toMatchObject({
          details: [{ field }],
        });
      }
    });

    it('returns 404 for an unknown hotel', async () => {
      profile = null;

      await expect(
        service.listFreeRooms(hotelId, { ...stay, page: 1 }, NOW),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('details page (HTL-02)', () => {
    it('shows the profile, photos, amenities, times, policy and rating', async () => {
      const details = await service.details(hotelId, {}, undefined, NOW);

      expect(details).toMatchObject({
        id: hotelId,
        name: 'Nile View',
        isActive: true,
        address: '1 Corniche',
        cityId: 'cairo',
        countryCode: 'EG',
        description: 'On the river',
        starClass: 4,
        amenities: ['Pool', 'Wi-Fi'],
        photos: [{ id: 'p1', url: '/uploads/p1.jpg' }],
        policy: {
          checkInTime: '14:00',
          checkOutTime: '12:00',
          cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
        },
        reviews: { averageRating: null, ratingCount: 0, data: [], page: 1 },
        availableRooms: null,
      });
    });

    it('shows the first page of available rooms when both dates are given', async () => {
      const details = await service.details(hotelId, stay, undefined, NOW);

      expect(details.availableRooms).toMatchObject({ nights: 3, total: 3 });
      expect(details.availableRooms!.data[0].name).toBe('101');
    });

    it('shows a deactivated hotel with isActive false and no rooms (not 404)', async () => {
      profile!.isActive = false;

      const details = await service.details(hotelId, stay, undefined, NOW);

      expect(details.isActive).toBe(false);
      expect(details.availableRooms).toMatchObject({ data: [], total: 0 });
    });

    it.each([
      [{ checkIn: '2026-12-01' }, 'checkOut'],
      [{ checkOut: '2026-12-04' }, 'checkIn'],
    ])('rejects only one date %j (400)', async (dates, field) => {
      try {
        await service.details(hotelId, dates, undefined, NOW);
        throw new Error('Expected a 400');
      } catch (error) {
        expect(error).toBeInstanceOf(BadRequestException);
        expect((error as BadRequestException).getResponse()).toMatchObject({
          details: [{ field }],
        });
      }
    });

    it('returns 404 for an unknown hotel', async () => {
      profile = null;

      await expect(
        service.details(hotelId, {}, undefined, NOW),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
