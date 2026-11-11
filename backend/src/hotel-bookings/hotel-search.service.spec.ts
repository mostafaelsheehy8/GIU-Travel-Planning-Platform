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
import { AuthenticatedUser } from '../auth/decorators';
import { User, UserSchema } from '../users/schemas/user.schema';
import { SearchHotelsDto } from './dto/search-hotels.dto';
import { HotelBookingsModule } from './hotel-bookings.module';
import {
  CatalogRoom,
  CatalogSearchHotel,
  HOTEL_CATALOG,
} from './hotel-catalog.port';
import { HotelReservationsService } from './hotel-reservations.service';
import { HotelSearchService } from './hotel-search.service';
import { PLACE_DIRECTORY } from './place-directory';
import { HotelReservation } from './schemas/hotel-reservation.schema';
import { HotelReview } from './schemas/hotel-review.schema';
import { RoomNightLock } from './schemas/room-night-lock.schema';

// A real database with a replica set: rooms are taken by real holds and
// ratings come from real reviews. Hotels and place names are fakes.
const NOW = new Date('2026-11-10T10:00:00Z'); // 2026-11-10 in Cairo

describe('HotelSearchService (HTL-11, HTL-12)', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let search: HotelSearchService;
  let holds: HotelReservationsService;
  let reservations: Model<HotelReservation>;
  let locks: Model<RoomNightLock>;
  let reviews: Model<HotelReview>;

  let hotels: CatalogSearchHotel[];
  let rooms: CatalogRoom[];
  const catalog = {
    findSearchableHotels: jest.fn(
      async (filter: { cityId?: string; countryCode?: string }) =>
        hotels.filter((h) =>
          filter.cityId !== undefined
            ? h.cityId === filter.cityId
            : h.countryCode === filter.countryCode,
        ),
    ),
    findRoomsForHotels: jest.fn(async (ids: string[]) =>
      rooms.filter((r) => ids.includes(r.hotelId)),
    ),
    findById: jest.fn(async (id: string) => {
      const hotel = hotels.find((h) => h.id === id);
      return hotel ? { id, name: hotel.name, isActive: true } : null;
    }),
    findRooms: jest.fn(async (id: string) =>
      rooms.filter((r) => r.hotelId === id),
    ),
    getPolicy: jest.fn(async () => ({
      checkInTime: null,
      checkOutTime: null,
      cancellationTiers: [],
    })),
  };
  const places = {
    findCity: jest.fn(
      async (id: string) =>
        ({
          cairo: { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' },
          giza: { cityId: 'giza', name: 'Giza', countryCode: 'EG' },
        })[id] ?? null,
    ),
    findCountry: jest.fn(async (code: string) =>
      code === 'EG' ? { code: 'EG', name: 'Egypt' } : null,
    ),
  };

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
      .overrideProvider(PLACE_DIRECTORY)
      .useValue(places)
      .compile();
    search = moduleRef.get(HotelSearchService);
    holds = moduleRef.get(HotelReservationsService);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    locks = moduleRef.get(getModelToken(RoomNightLock.name));
    reviews = moduleRef.get(getModelToken(HotelReview.name));
    await Promise.all([reservations.init(), locks.init(), reviews.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await replSet.stop();
  });

  const hotel = (name: string, cityId = 'cairo'): CatalogSearchHotel => ({
    id: new Types.ObjectId().toHexString(),
    name,
    starClass: 4,
    cityId,
    countryCode: 'EG',
  });
  const room = (
    h: CatalogSearchHotel,
    name: string,
    price: number,
    maxOccupancy = 2,
  ): CatalogRoom => ({
    id: new Types.ObjectId().toHexString(),
    hotelId: h.id,
    name,
    type: 'Double',
    beds: 2,
    maxOccupancy,
    pricePerNight: price,
    availability: [{ startDate: '2026-11-01', endDate: '2027-06-01' }],
    blocks: [],
  });

  let nile: CatalogSearchHotel;
  let pyramids: CatalogSearchHotel;
  let budget: CatalogSearchHotel;

  beforeEach(async () => {
    await Promise.all([
      reservations.deleteMany({}),
      locks.deleteMany({}),
      reviews.deleteMany({}),
    ]);
    jest.clearAllMocks();
    nile = hotel('Nile View');
    pyramids = hotel('Pyramids Inn', 'giza');
    budget = hotel('Budget Stay');
    hotels = [nile, pyramids, budget];
    rooms = [
      room(nile, 'N1', 20000, 2),
      room(nile, 'N2', 15000, 3),
      room(pyramids, 'P1', 30000, 4),
      room(budget, 'B1', 8000, 1),
    ];
  });

  const query = (overrides: Partial<SearchHotelsDto> = {}): SearchHotelsDto =>
    ({
      cityId: 'cairo',
      checkIn: '2026-12-01',
      checkOut: '2026-12-04',
      guests: 1,
      rooms: 1,
      sortBy: 'price',
      order: 'asc',
      page: 1,
      ...overrides,
    }) as SearchHotelsDto;
  const names = async (overrides: Partial<SearchHotelsDto> = {}) =>
    (await search.search(query(overrides), NOW)).data.map((h) => h.name);

  const rate = (h: CatalogSearchHotel, rating: number, hidden = false) =>
    reviews.create({
      reservationId: new Types.ObjectId(),
      hotelId: new Types.ObjectId(h.id),
      userId: new Types.ObjectId(),
      rating,
      hidden,
    });

  const fieldsOf = async (overrides: Partial<SearchHotelsDto>) => {
    try {
      await search.search(query(overrides), NOW);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      return (
        (error as BadRequestException).getResponse() as {
          details: { field: string }[];
        }
      ).details.map((d) => d.field);
    }
    throw new Error('Expected a 400');
  };

  describe('which hotels are listed (HTL-11)', () => {
    it('lists the city hotels with the agreed fields, cheapest first', async () => {
      const page = await search.search(query(), NOW);

      expect(page).toMatchObject({ page: 1, pageSize: 10, total: 2 });
      expect(page.data[0]).toEqual({
        id: budget.id,
        name: 'Budget Stay',
        starClass: 4,
        city: { id: 'cairo', name: 'Cairo' },
        country: { code: 'EG', name: 'Egypt' },
        averageRating: null,
        ratingCount: 0,
        cheapestPricePerNight: 8000,
        currency: 'USD',
      });
      expect(page.data[1].name).toBe('Nile View');
    });

    it('searches a whole country, naming each city', async () => {
      const page = await search.search(
        query({ cityId: undefined, countryCode: 'EG' }),
        NOW,
      );

      expect(page.total).toBe(3);
      expect(page.data.find((h) => h.name === 'Pyramids Inn')?.city).toEqual({
        id: 'giza',
        name: 'Giza',
      });
    });

    it('needs enough rooms whose combined occupancy holds the guests', async () => {
      // Nile: rooms of 2 and 3. Budget: one room of 1.
      expect(await names({ guests: 3 })).toEqual(['Nile View']);
      expect(await names({ guests: 5, rooms: 2 })).toEqual(['Nile View']);
      expect(await names({ guests: 6, rooms: 2 })).toEqual([]);
      expect(await names({ guests: 1, rooms: 2 })).toEqual(['Nile View']);
    });

    it('leaves out a room taken by an unexpired hold for the whole stay', async () => {
      await holds.hold(
        { id: new Types.ObjectId().toHexString() } as AuthenticatedUser,
        {
          hotelId: budget.id,
          checkIn: '2026-12-03',
          checkOut: '2026-12-05',
          rooms: [{ roomId: rooms[3].id, adults: 1, childAges: [] }],
        },
        NOW,
      );

      expect(await names()).toEqual(['Nile View']);
    });

    it('leaves out a room blocked or not bookable on a night', async () => {
      rooms[3].blocks = [{ startDate: '2026-12-02', endDate: '2026-12-03' }];
      rooms[0].availability = [];

      const page = await search.search(query(), NOW);

      expect(page.data.map((h) => h.name)).toEqual(['Nile View']);
      // N1 is not bookable, so the cheapest free room is N2.
      expect(page.data[0].cheapestPricePerNight).toBe(15000);
    });

    it('uses the cheapest of all free rooms as the price (Member 5: option A)', async () => {
      // Guests need N2 (3 people), but the price is the cheapest free room.
      rooms.push(room(nile, 'N0', 12000, 1));

      const [nileResult] = (await search.search(query({ guests: 3 }), NOW))
        .data;

      expect(nileResult.cheapestPricePerNight).toBe(12000);
    });
  });

  describe('filters and sorting (HTL-12)', () => {
    it('filters by an inclusive price range', async () => {
      expect(await names({ minPrice: 8000, maxPrice: 8000 })).toEqual([
        'Budget Stay',
      ]);
      expect(await names({ minPrice: 8001 })).toEqual(['Nile View']);
      expect(await names({ maxPrice: 14999 })).toEqual(['Budget Stay']);
    });

    it('filters by minimum rating and leaves unrated hotels out', async () => {
      await rate(nile, 5);
      await rate(nile, 4);

      expect(await names({ minRating: 4.5 })).toEqual(['Nile View']);
      expect(await names({ minRating: 4.6 })).toEqual([]);
    });

    it('does not count hidden reviews in the rating', async () => {
      await rate(budget, 5, true);

      const result = (await search.search(query(), NOW)).data.find(
        (h) => h.name === 'Budget Stay',
      );

      expect(result).toMatchObject({ averageRating: null, ratingCount: 0 });
    });

    it('sorts by price, either way', async () => {
      expect(await names({ order: 'desc' })).toEqual([
        'Nile View',
        'Budget Stay',
      ]);
    });

    it('sorts by rating with unrated hotels always last', async () => {
      hotels.push(hotel('Corniche Suites'));
      rooms.push(room(hotels[3], 'C1', 9000));
      await rate(nile, 5);
      await rate(budget, 3);

      expect(await names({ sortBy: 'rating' })).toEqual([
        'Budget Stay',
        'Nile View',
        'Corniche Suites',
      ]);
      expect(await names({ sortBy: 'rating', order: 'desc' })).toEqual([
        'Nile View',
        'Budget Stay',
        'Corniche Suites',
      ]);
    });

    it('breaks ties by name', async () => {
      rooms[3].pricePerNight = 15000;

      expect(await names()).toEqual(['Budget Stay', 'Nile View']);
    });

    it('pages 10 at a time', async () => {
      for (let i = 0; i < 12; i += 1) {
        const h = hotel(`Hotel ${String(i).padStart(2, '0')}`);
        hotels.push(h);
        rooms.push(room(h, 'R', 5000 + i));
      }

      const second = await search.search(query({ page: 2 }), NOW);

      expect(second).toMatchObject({ total: 14, totalPages: 2 });
      // 14 hotels: page 2 holds the 11th to 14th cheapest.
      expect(second.data.map((h) => h.name)).toEqual([
        'Hotel 10',
        'Hotel 11',
        'Budget Stay',
        'Nile View',
      ]);
    });
  });

  describe('request rules (400)', () => {
    it.each([
      ['neither cityId nor countryCode', { cityId: undefined }, 'cityId'],
      ['both cityId and countryCode', { countryCode: 'EG' }, 'cityId'],
      ['a check-in in the past', { checkIn: '2026-11-09' }, 'checkIn'],
      ['check-out not after check-in', { checkOut: '2026-12-01' }, 'checkOut'],
      [
        'minPrice above maxPrice',
        { minPrice: 9000, maxPrice: 8000 },
        'maxPrice',
      ],
    ])('rejects %s', async (_label, overrides, field) => {
      expect(await fieldsOf(overrides)).toContain(field);
    });

    it('rejects an unknown city or country (Member 5: option A)', async () => {
      expect(await fieldsOf({ cityId: 'atlantis' })).toEqual(['cityId']);
      expect(await fieldsOf({ cityId: undefined, countryCode: 'ZZ' })).toEqual([
        'countryCode',
      ]);
    });

    it('checks the request before reading any hotel', async () => {
      await fieldsOf({ checkIn: '2026-11-09' });

      expect(catalog.findSearchableHotels).not.toHaveBeenCalled();
    });
  });

  describe("called directly, as Member 7's ITN-25 does", () => {
    it('applies the defaults: rooms 1, price ascending, page 1', async () => {
      // Exactly the agreed call: no rooms, sortBy, order or page.
      const page = await search.search(
        {
          cityId: 'cairo',
          checkIn: '2026-12-01',
          checkOut: '2026-12-04',
          guests: 3,
        },
        NOW,
      );

      // rooms 1: only Nile View has a single room for 3 (N2 holds 3).
      expect(page).toMatchObject({ page: 1, pageSize: 10, total: 1 });
      expect(page.data.map((h) => h.name)).toEqual(['Nile View']);
    });

    it.each([
      ['guests 0', { guests: 0 }, 'guests'],
      ['guests 1.5', { guests: 1.5 }, 'guests'],
      ['rooms 0', { rooms: 0 }, 'rooms'],
      ['page 0', { page: 0 }, 'page'],
    ])('rejects %s with 400', async (_label, overrides, field) => {
      expect(await fieldsOf(overrides as Partial<SearchHotelsDto>)).toContain(
        field,
      );
    });
  });

  it('returns an empty page when no hotel qualifies', async () => {
    expect(await search.search(query({ guests: 50 }), NOW)).toEqual({
      data: [],
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
  });
});
