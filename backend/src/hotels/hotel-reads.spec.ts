import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { CITY_LOOKUP } from './hotels.ports';
import { HotelsService } from './hotels.service';
import { RoomsService } from './rooms.service';
import { Hotel, HotelSchema } from './schemas/hotel.schema';
import { Room, RoomSchema } from './schemas/room.schema';

// The read methods Member 5 uses for search and booking (HOTELS-DESIGN.md section 8).
describe('Hotel read methods for Member 5', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let hotelsService: HotelsService;
  let roomsService: RoomsService;
  let hotels: Model<Hotel>;
  let rooms: Model<Room>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    // Only these services, not HotelsModule, which also loads Member 5's module.
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: Hotel.name, schema: HotelSchema },
          { name: Room.name, schema: RoomSchema },
        ]),
      ],
      providers: [
        HotelsService,
        RoomsService,
        // These reads never look up a city.
        { provide: CITY_LOOKUP, useValue: { findCity: jest.fn() } },
      ],
    }).compile();
    hotelsService = moduleRef.get(HotelsService);
    roomsService = moduleRef.get(RoomsService);
    hotels = moduleRef.get(getModelToken(Hotel.name));
    rooms = moduleRef.get(getModelToken(Room.name));
    await Promise.all([hotels.init(), rooms.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await hotels.deleteMany({});
    await rooms.deleteMany({});
  });

  const hotel = (fields: Partial<Hotel> = {}) =>
    hotels.create({
      name: 'Nile View',
      address: 'x',
      cityId: 'cairo',
      countryCode: 'EG',
      starClass: 4,
      ...fields,
    });
  const room = (hotelId: Types.ObjectId, fields: Partial<Room> = {}) =>
    rooms.create({
      hotelId,
      name: '101',
      type: 'Double',
      beds: 2,
      maxOccupancy: 2,
      pricePerNight: 12000,
      ...fields,
    });

  describe('findSearchableHotels', () => {
    it('returns active hotels in the city, not inactive ones or other cities', async () => {
      const cairo = await hotel();
      await hotel({ name: 'Closed', isActive: false });
      await hotel({ name: 'Dubai', cityId: 'dubai', countryCode: 'AE' });

      const found = await hotelsService.findSearchableHotels({
        cityId: 'cairo',
      });

      expect(found.map((h) => h.id)).toEqual([cairo.id]);
    });

    it('filters by country', async () => {
      await hotel();
      const dubai = await hotel({ cityId: 'dubai', countryCode: 'AE' });

      const found = await hotelsService.findSearchableHotels({
        countryCode: 'AE',
      });

      expect(found.map((h) => h.id)).toEqual([dubai.id]);
    });
  });

  describe('getPolicy', () => {
    it('returns the policy, unset by default', async () => {
      const { id } = await hotel();

      await expect(hotelsService.getPolicy(id)).resolves.toMatchObject({
        checkInTime: null,
        checkOutTime: null,
        cancellationTiers: [],
      });
    });

    it('returns null for an unknown or malformed hotel id', async () => {
      await expect(
        hotelsService.getPolicy(new Types.ObjectId().toString()),
      ).resolves.toBeNull();
      await expect(hotelsService.getPolicy('nope')).resolves.toBeNull();
    });
  });

  describe('findRooms and findRoomsForHotels', () => {
    it('returns only active rooms, with their ranges and blocks', async () => {
      const h = await hotel();
      await room(h._id, {
        name: '101',
        availability: [{ startDate: '2026-12-01', endDate: '2026-12-10' }],
        blocks: [{ startDate: '2026-12-03', endDate: '2026-12-04' }],
      });
      await room(h._id, { name: '102', isActive: false });

      const found = await roomsService.findRooms(h.id);

      expect(found).toHaveLength(1);
      expect(found[0].name).toBe('101');
      expect(found[0].availability).toHaveLength(1);
      expect(found[0].blocks).toHaveLength(1);
    });

    it('reads several hotels in one call and skips malformed ids', async () => {
      const a = await hotel();
      const b = await hotel({ name: 'Other' });
      const c = await hotel({ name: 'Not asked' });
      await room(a._id);
      await room(b._id);
      await room(c._id);

      const found = await roomsService.findRoomsForHotels([
        a.id,
        b.id,
        'not-an-id',
      ]);

      expect(found.map((r) => r.hotelId.toString()).sort()).toEqual(
        [a.id, b.id].sort(),
      );
      await expect(roomsService.findRoomsForHotels(['x'])).resolves.toEqual([]);
    });
  });
});
