import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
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
      imports: [MongooseModule.forRoot(mongo.getUri()), HotelsModule],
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
