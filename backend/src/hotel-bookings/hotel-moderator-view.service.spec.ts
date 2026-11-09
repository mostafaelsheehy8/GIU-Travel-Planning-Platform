import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { User, UserSchema } from '../users/schemas/user.schema';
import { AccountStatus, ProviderType, Role } from '../users/user.enums';
import { HOTEL_CATALOG } from './hotel-catalog.port';
import { HotelModeratorViewService } from './hotel-moderator-view.service';
import {
  HotelReservation,
  HotelReservationSchema,
} from './schemas/hotel-reservation.schema';

// A real database: the guest's name and email come from Member 1's User model.
describe('HotelModeratorViewService (HTL-22)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: HotelModeratorViewService;
  let reservations: Model<HotelReservation>;
  let users: Model<User>;

  const hotelId = new Types.ObjectId().toHexString();
  const otherHotelId = new Types.ObjectId().toHexString();

  const moderatorOf = (id: string, role = Role.HOTEL_MODERATOR) =>
    ({
      id: new Types.ObjectId().toHexString(),
      role,
      assignedProvider: { type: ProviderType.HOTEL, id },
    }) as AuthenticatedUser;
  const moderator = moderatorOf(hotelId);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: HotelReservation.name, schema: HotelReservationSchema },
          { name: User.name, schema: UserSchema },
        ]),
      ],
      providers: [
        HotelModeratorViewService,
        // Member 4's hotels: only hotelId and otherHotelId exist.
        {
          provide: HOTEL_CATALOG,
          useValue: {
            findById: async (id: string) =>
              [hotelId, otherHotelId].includes(id)
                ? { id, name: 'A hotel', isActive: true }
                : null,
          },
        },
      ],
    }).compile();
    service = moduleRef.get(HotelModeratorViewService);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    users = moduleRef.get(getModelToken(User.name));
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() =>
    Promise.all([reservations.deleteMany({}), users.deleteMany({})]),
  );

  let emailCounter = 0;
  const createGuest = (overrides: Record<string, unknown> = {}) => {
    emailCounter += 1;
    return users.create({
      name: 'Sara Ali',
      email: `guest${emailCounter}@test.local`,
      passwordHash: 'not-a-real-hash',
      ...overrides,
    });
  };

  const reserve = (
    userId: Types.ObjectId,
    overrides: Record<string, unknown> = {},
  ) =>
    reservations.create({
      userId,
      hotelId: new Types.ObjectId(hotelId),
      hotelName: 'Nile View',
      checkIn: '2026-12-01',
      checkOut: '2026-12-04',
      status: 'Confirmed',
      reference: null,
      holdExpiresAt: new Date('2026-11-08T10:10:00Z'),
      rooms: [
        {
          roomId: new Types.ObjectId(),
          name: '101',
          type: 'Double',
          beds: 2,
          pricePerNight: 10000,
          adults: 2,
          childAges: [6],
        },
      ],
      totalAmount: 30000,
      policy: { checkInTime: null, checkOutTime: null, cancellationTiers: [] },
      ...overrides,
    });

  it('shows guest, dates and status, plus reference, rooms and guest count', async () => {
    const guest = await createGuest();
    const reservation = await reserve(guest._id, { reference: 'HTL-AB12CD' });

    const page = await service.listForHotel(moderator, hotelId, { page: 1 });

    expect(page).toEqual({
      data: [
        {
          id: reservation.id,
          reference: 'HTL-AB12CD',
          status: 'Confirmed',
          guest: {
            id: guest.id,
            name: 'Sara Ali',
            email: guest.email,
          },
          checkIn: '2026-12-01',
          checkOut: '2026-12-04',
          nights: 3,
          rooms: [{ name: '101', type: 'Double', adults: 2, childAges: [6] }],
          guestCount: 3,
        },
      ],
      page: 1,
      pageSize: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it('never returns the guest password or other private fields', async () => {
    const guest = await createGuest({ phone: '+201000000000' });
    await reserve(guest._id);

    const [row] = (await service.listForHotel(moderator, hotelId, { page: 1 }))
      .data;

    expect(Object.keys(row.guest).sort()).toEqual(['email', 'id', 'name']);
  });

  it("shows a deactivated guest's real name (a private record, not public content)", async () => {
    const guest = await createGuest({ status: AccountStatus.DEACTIVATED });
    await reserve(guest._id);

    const [row] = (await service.listForHotel(moderator, hotelId, { page: 1 }))
      .data;

    expect(row.guest.name).toBe('Sara Ali');
  });

  it('keeps the reservation if the user no longer exists', async () => {
    const missing = new Types.ObjectId();
    await reserve(missing);

    const [row] = (await service.listForHotel(moderator, hotelId, { page: 1 }))
      .data;

    expect(row.guest).toEqual({
      id: missing.toHexString(),
      name: null,
      email: null,
    });
  });

  it('lists every status by default, and one status when asked', async () => {
    const guest = await createGuest();
    for (const status of [
      'Pending Payment',
      'Confirmed',
      'Completed',
      'Expired',
      'Cancelled',
    ]) {
      await reserve(guest._id, { status });
    }

    expect(
      (await service.listForHotel(moderator, hotelId, { page: 1 })).total,
    ).toBe(5);
    const cancelled = await service.listForHotel(moderator, hotelId, {
      page: 1,
      status: 'Cancelled',
    });
    expect(cancelled.data.map((r) => r.status)).toEqual(['Cancelled']);
  });

  it("never shows another hotel's reservations", async () => {
    const guest = await createGuest();
    await reserve(guest._id, { hotelId: new Types.ObjectId(otherHotelId) });

    expect(
      (await service.listForHotel(moderator, hotelId, { page: 1 })).total,
    ).toBe(0);
  });

  it('pages 10 at a time, newest stay first', async () => {
    const guest = await createGuest();
    for (let day = 1; day <= 12; day += 1) {
      const d = String(day).padStart(2, '0');
      await reserve(guest._id, {
        checkIn: `2027-01-${d}`,
        checkOut: `2027-02-${d}`,
      });
    }

    const first = await service.listForHotel(moderator, hotelId, { page: 1 });
    const second = await service.listForHotel(moderator, hotelId, { page: 2 });

    expect(first).toMatchObject({ total: 12, totalPages: 2 });
    expect(first.data[0].checkIn).toBe('2027-01-12');
    expect(second.data.map((r) => r.checkIn)).toEqual([
      '2027-01-02',
      '2027-01-01',
    ]);
  });

  it.each([
    ["the hotel's moderator", moderator],
    ['an admin', { id: 'a', role: Role.ADMIN } as AuthenticatedUser],
  ])(
    'returns 404 for an unknown hotel, before checking access (%s)',
    async (_label, actor) => {
      const unknown = new Types.ObjectId().toHexString();

      await expect(
        service.listForHotel(actor, unknown, { page: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    },
  );

  describe('who may see it', () => {
    it.each([
      ["another hotel's moderator", moderatorOf(otherHotelId)],
      ['an admin', { id: 'a', role: Role.ADMIN } as AuthenticatedUser],
      ['a regular user', { id: 'u', role: Role.USER } as AuthenticatedUser],
      [
        'an airline moderator with the same id',
        {
          id: 'm',
          role: Role.AIRLINE_MODERATOR,
          assignedProvider: { type: ProviderType.AIRLINE, id: hotelId },
        } as AuthenticatedUser,
      ],
    ])('refuses %s (403)', async (_label, actor) => {
      await expect(
        service.listForHotel(actor, hotelId, { page: 1 }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
