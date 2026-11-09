import { NotImplementedException } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { CITY_LOOKUP, cityLookupNotIntegrated } from './hotels.ports';
import { HotelsService } from './hotels.service';
import { Hotel, HotelSchema } from './schemas/hotel.schema';

const CAIRO = { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' };

// A real database, because setActive depends on how MongoDB counts matches and
// the schema rules run in Mongoose validation (same approach as AirlinesService).
describe('HotelsService', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: HotelsService;
  let hotels: Model<Hotel>;
  const cities = { findCity: jest.fn() };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    // Only this service, not HotelsModule, which also loads Member 5's module.
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([{ name: Hotel.name, schema: HotelSchema }]),
      ],
      providers: [HotelsService, { provide: CITY_LOOKUP, useValue: cities }],
    }).compile();
    service = moduleRef.get(HotelsService);
    hotels = moduleRef.get(getModelToken(Hotel.name));
    await hotels.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await hotels.deleteMany({});
    cities.findCity.mockReset();
    cities.findCity.mockImplementation(async (id: string) =>
      id === 'cairo' ? CAIRO : null,
    );
  });

  const createHotel = (fields: Partial<Hotel> = {}) =>
    hotels.create({
      name: 'Nile View',
      address: '1 Corniche St',
      cityId: 'cairo',
      countryCode: 'EG',
      starClass: 4,
      ...fields,
    });

  describe('create (HTL-01)', () => {
    it('takes the country from the city', async () => {
      const hotel = await service.create({
        name: 'Nile View',
        address: '1 Corniche St',
        cityId: 'cairo',
        starClass: 4,
        amenities: ['Pool', 'Wi-Fi'],
      });

      expect(hotel.countryCode).toBe('EG');
      expect(hotel.cityId).toBe('cairo');
      expect(hotel.amenities).toEqual(['Pool', 'Wi-Fi']);
      expect(cities.findCity).toHaveBeenCalledWith('cairo');
    });

    it('rejects a city that is not in the reference data, with a field detail', async () => {
      await expect(
        service.create({
          name: 'Nowhere Inn',
          address: 'x',
          cityId: 'atlantis',
          starClass: 3,
        }),
      ).rejects.toMatchObject({
        status: 400,
        response: { details: [{ field: 'cityId' }] },
      });
      expect(await hotels.countDocuments()).toBe(0);
    });

    it('fails with 501 and saves nothing while the city lookup is not integrated', async () => {
      cities.findCity.mockImplementation(cityLookupNotIntegrated.findCity);

      await expect(
        service.create({
          name: 'Nile View',
          address: 'x',
          cityId: 'cairo',
          starClass: 4,
        }),
      ).rejects.toBeInstanceOf(NotImplementedException);
      expect(await hotels.countDocuments()).toBe(0);
    });
  });

  describe('findById', () => {
    it('returns the hotel including isActive', async () => {
      const { id } = await createHotel();

      const found = await service.findById(id);

      expect(found?.id).toBe(id);
      expect(found?.name).toBe('Nile View');
      expect(found?.isActive).toBe(true);
    });

    it('returns a deactivated hotel, so callers can see isActive is false', async () => {
      const { id } = await createHotel({ isActive: false });

      expect((await service.findById(id))?.isActive).toBe(false);
    });

    it('returns null for an unknown id', async () => {
      await expect(
        service.findById(new Types.ObjectId().toString()),
      ).resolves.toBeNull();
    });

    it('returns null instead of throwing for a malformed id', async () => {
      await expect(service.findById('not-an-id')).resolves.toBeNull();
    });
  });

  describe('setActive (ACC-15)', () => {
    it("returns 'changed' when deactivating an active hotel", async () => {
      const { id } = await createHotel();

      await expect(service.setActive(id, false)).resolves.toBe('changed');
      expect((await hotels.findById(id))?.isActive).toBe(false);
    });

    it("returns 'changed' when reactivating a deactivated hotel", async () => {
      const { id } = await createHotel({ isActive: false });

      await expect(service.setActive(id, true)).resolves.toBe('changed');
      expect((await hotels.findById(id))?.isActive).toBe(true);
    });

    it.each([true, false])(
      "returns 'unchanged' when isActive is already %s",
      async (isActive) => {
        const { id } = await createHotel({ isActive });

        await expect(service.setActive(id, isActive)).resolves.toBe(
          'unchanged',
        );
      },
    );

    it("does not touch updatedAt when the result is 'unchanged'", async () => {
      const created = await createHotel();

      await service.setActive(created.id, true);

      expect((await hotels.findById(created.id))?.updatedAt).toEqual(
        created.updatedAt,
      );
    });

    it("returns 'not_found' for an unknown or malformed id", async () => {
      await expect(
        service.setActive(new Types.ObjectId().toString(), false),
      ).resolves.toBe('not_found');
      await expect(service.setActive('not-an-id', false)).resolves.toBe(
        'not_found',
      );
    });

    it('changes only the requested hotel', async () => {
      const target = await createHotel();
      const other = await createHotel({ name: 'Other' });

      await service.setActive(target.id, false);

      expect((await hotels.findById(other.id))?.isActive).toBe(true);
    });
  });

  describe('Hotel schema', () => {
    it('defaults to active, with no photos and an unset policy', async () => {
      const hotel = await createHotel();

      expect(hotel.isActive).toBe(true);
      expect(hotel.photos).toHaveLength(0);
      expect(hotel.amenities).toHaveLength(0);
      expect(hotel.policy.checkInTime).toBeNull();
      expect(hotel.policy.checkOutTime).toBeNull();
      expect(hotel.policy.cancellationTiers).toHaveLength(0);
    });

    it('allows two hotels with the same name (names are not unique)', async () => {
      await createHotel();
      await expect(createHotel()).resolves.toBeDefined();
    });

    it.each([0, 6, 3.5])('rejects a star class of %s', async (starClass) => {
      await expect(createHotel({ starClass })).rejects.toThrow(/starClass/);
    });

    it('rejects more than 5 photos', async () => {
      const photos = Array.from({ length: 6 }, (_, i) => ({ url: `/u/${i}` }));
      await expect(createHotel({ photos })).rejects.toThrow(/photos/);
    });

    it.each(['24:00', '9:00', '14:60', '2pm'])(
      'rejects the check-in time %s',
      async (time) => {
        await expect(
          createHotel({
            policy: {
              checkInTime: time,
              checkOutTime: null,
              cancellationTiers: [],
            },
          }),
        ).rejects.toThrow(/checkInTime/);
      },
    );

    it('rejects duplicate tier thresholds', async () => {
      await expect(
        createHotel({
          policy: {
            checkInTime: '14:00',
            checkOutTime: '12:00',
            cancellationTiers: [
              { daysBefore: 7, refundPercent: 100 },
              { daysBefore: 7, refundPercent: 50 },
            ],
          },
        }),
      ).rejects.toThrow(/unique/);
    });

    it.each([
      [{ daysBefore: -1, refundPercent: 50 }, /daysBefore/],
      [{ daysBefore: 1.5, refundPercent: 50 }, /daysBefore/],
      [{ daysBefore: 1, refundPercent: 101 }, /refundPercent/],
      [{ daysBefore: 1, refundPercent: -1 }, /refundPercent/],
    ])('rejects the tier %o', async (tier, error) => {
      await expect(
        createHotel({
          policy: {
            checkInTime: null,
            checkOutTime: null,
            cancellationTiers: [tier],
          },
        }),
      ).rejects.toThrow(error);
    });

    it('accepts a decimal refund percentage', async () => {
      const hotel = await createHotel({
        policy: {
          checkInTime: '14:00',
          checkOutTime: '12:00',
          cancellationTiers: [{ daysBefore: 0, refundPercent: 12.5 }],
        },
      });
      expect(hotel.policy.cancellationTiers[0].refundPercent).toBe(12.5);
    });
  });
});
