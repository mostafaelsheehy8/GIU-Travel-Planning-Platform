import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { fakeIntegrationModule } from '../../test/hotel-bookings/fake-integration.module';
import { HotelsModule } from '../hotels/hotels.module';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { Room } from '../hotels/schemas/room.schema';
import { HotelCatalogAdapter } from './hotel-catalog.adapter';

// Member 4's real HotelsService and RoomsService, on a real database.
describe("HotelCatalogAdapter (Member 4's hotel data)", () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let adapter: HotelCatalogAdapter;
  let hotels: Model<Hotel>;
  let rooms: Model<Room>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        HotelsModule,
        // HotelsModule imports HotelBookingsModule (RESERVATION_INVENTORY),
        // which needs the global integration services.
        fakeIntegrationModule({
          providers: {
            exists: jest.fn(),
            isActive: jest.fn(),
            setActive: jest.fn(),
          },
          notifier: { notify: jest.fn() },
        }),
      ],
      providers: [HotelCatalogAdapter],
    }).compile();
    adapter = moduleRef.get(HotelCatalogAdapter);
    hotels = moduleRef.get(getModelToken(Hotel.name));
    rooms = moduleRef.get(getModelToken(Room.name));
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() => Promise.all([hotels.deleteMany({}), rooms.deleteMany({})]));

  const createHotel = (overrides: Record<string, unknown> = {}) =>
    hotels.create({
      name: 'Nile View',
      address: '1 Corniche',
      cityId: 'cairo',
      countryCode: 'EG',
      starClass: 4,
      ...overrides,
    });

  const createRoom = (
    hotelId: Types.ObjectId,
    overrides: Record<string, unknown> = {},
  ) =>
    rooms.create({
      hotelId,
      name: '101',
      type: 'Double',
      beds: 2,
      maxOccupancy: 3,
      pricePerNight: 12000,
      availability: [{ startDate: '2026-12-01', endDate: '2027-01-01' }],
      blocks: [{ startDate: '2026-12-24', endDate: '2026-12-26' }],
      ...overrides,
    });

  describe('findById', () => {
    it('returns the id, name and active flag', async () => {
      const hotel = await createHotel();

      expect(await adapter.findById(hotel.id)).toEqual({
        id: hotel.id,
        name: 'Nile View',
        isActive: true,
      });
    });

    it('still returns a deactivated hotel, with isActive false', async () => {
      const hotel = await createHotel({ isActive: false });

      expect((await adapter.findById(hotel.id))?.isActive).toBe(false);
    });

    it.each([new Types.ObjectId().toHexString(), 'not-an-id'])(
      'returns null for the unknown hotel %s',
      async (id) => {
        expect(await adapter.findById(id)).toBeNull();
      },
    );
  });

  describe('search reads (HTL-11)', () => {
    it('finds active hotels in a city or a country', async () => {
      const cairo = await createHotel();
      await createHotel({ name: 'Closed', isActive: false });
      const alex = await createHotel({ name: 'Sea', cityId: 'alexandria' });

      expect(
        (await adapter.findSearchableHotels({ cityId: 'cairo' })).map(
          (h) => h.id,
        ),
      ).toEqual([cairo.id]);
      expect(
        (await adapter.findSearchableHotels({ countryCode: 'EG' }))
          .map((h) => h.id)
          .sort(),
      ).toEqual([cairo.id, alex.id].sort());
      expect(
        (await adapter.findSearchableHotels({ cityId: 'cairo' }))[0],
      ).toEqual({
        id: cairo.id,
        name: 'Nile View',
        starClass: 4,
        cityId: 'cairo',
        countryCode: 'EG',
      });
    });

    it("reads many hotels' active rooms in one call", async () => {
      const a = await createHotel();
      const b = await createHotel({ name: 'Other' });
      await createRoom(a._id);
      await createRoom(b._id);
      await createRoom(b._id, { name: '102', isActive: false });

      const found = await adapter.findRoomsForHotels([a.id, b.id]);

      expect(found.map((r) => r.hotelId).sort()).toEqual([a.id, b.id].sort());
    });
  });

  describe('getProfile (HTL-02)', () => {
    it('returns the profile, photos, amenities and policy', async () => {
      const hotel = await createHotel({
        description: 'On the river',
        amenities: ['Pool'],
        photos: [{ url: '/uploads/a.jpg' }],
        policy: {
          checkInTime: '14:00',
          checkOutTime: '12:00',
          cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
        },
      });

      expect(await adapter.getProfile(hotel.id)).toEqual({
        id: hotel.id,
        name: 'Nile View',
        isActive: true,
        address: '1 Corniche',
        cityId: 'cairo',
        countryCode: 'EG',
        description: 'On the river',
        starClass: 4,
        amenities: ['Pool'],
        photos: [
          {
            id: String((hotel.photos[0] as unknown as { _id: unknown })._id),
            url: '/uploads/a.jpg',
          },
        ],
        policy: {
          checkInTime: '14:00',
          checkOutTime: '12:00',
          cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
        },
      });
    });

    it('fills in a hotel with no description, photos or policy', async () => {
      const hotel = await createHotel();

      expect(await adapter.getProfile(hotel.id)).toMatchObject({
        description: null,
        amenities: [],
        photos: [],
        policy: {
          checkInTime: null,
          checkOutTime: null,
          cancellationTiers: [],
        },
      });
    });

    it('returns null for an unknown hotel', async () => {
      expect(
        await adapter.getProfile(new Types.ObjectId().toHexString()),
      ).toBeNull();
    });
  });

  describe('findRooms', () => {
    it('converts each active room, with its ranges and blocks', async () => {
      const hotel = await createHotel();
      const room = await createRoom(hotel._id);

      expect(await adapter.findRooms(hotel.id)).toEqual([
        {
          id: room.id,
          hotelId: hotel.id,
          name: '101',
          type: 'Double',
          beds: 2,
          maxOccupancy: 3,
          pricePerNight: 12000,
          availability: [{ startDate: '2026-12-01', endDate: '2027-01-01' }],
          blocks: [{ startDate: '2026-12-24', endDate: '2026-12-26' }],
        },
      ]);
    });

    it('leaves out inactive rooms and other hotels', async () => {
      const hotel = await createHotel();
      await createRoom(hotel._id, { name: '102', isActive: false });
      await createRoom((await createHotel({ name: 'Other' }))._id);

      expect(await adapter.findRooms(hotel.id)).toEqual([]);
    });
  });

  describe('getPolicy', () => {
    it('returns the times and tiers the moderator set', async () => {
      const hotel = await createHotel({
        policy: {
          checkInTime: '14:00',
          checkOutTime: '12:00',
          cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
        },
      });

      expect(await adapter.getPolicy(hotel.id)).toEqual({
        checkInTime: '14:00',
        checkOutTime: '12:00',
        cancellationTiers: [{ daysBefore: 7, refundPercent: 50 }],
      });
    });

    it('gives null times and no tiers before the moderator sets them', async () => {
      const hotel = await createHotel();

      expect(await adapter.getPolicy(hotel.id)).toEqual({
        checkInTime: null,
        checkOutTime: null,
        cancellationTiers: [],
      });
    });

    it('gives the same empty policy for an unknown hotel', async () => {
      expect(
        await adapter.getPolicy(new Types.ObjectId().toHexString()),
      ).toEqual({
        checkInTime: null,
        checkOutTime: null,
        cancellationTiers: [],
      });
    });
  });
});
