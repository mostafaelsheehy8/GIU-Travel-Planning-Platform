import { ConflictException, Global, Module } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FLIGHT_BOOKINGS_FOR_ITINERARY } from '../flight-bookings/itinerary-bookings.port';
import { HOTEL_BOOKINGS_FOR_ITINERARY } from '../hotel-bookings/itinerary-bookings.port';
import { FlightsModule } from '../flights/flights.module';
import { FlightsService } from '../flights/flights.service';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { HotelSearchService } from '../hotel-bookings/hotel-search.service';
import {
  BOOKING_ACTIVITY,
  CURRENCY_CATALOG,
} from '../integration/integration.ports';
import { UploadsService } from '../uploads/uploads.service';
import { DELETED_USER_NAME } from '../users/public-author';
import { User } from '../users/schemas/user.schema';
import { AuthenticatedUser } from '../auth/decorators';
import { AccountStatus, Role } from '../users/user.enums';
import { ItinerariesModule } from './itineraries.module';
import { REFERENCE_LOOKUP } from './itineraries.ports';
import { ItinerariesService } from './itineraries.service';
import { Activity } from './schemas/activity.schema';
import {
  Itinerary,
  ItineraryVisibility,
  MAX_ITINERARY_DAYS,
} from './schemas/itinerary.schema';

const EGYPT = { code: 'EG', name: 'Egypt' };
const CAIRO = { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' };

/**
 * UsersService needs these global tokens, and the itinerary services need
 * UploadsService; the app gets them all from the global IntegrationModule.
 */
@Global()
@Module({
  providers: [
    { provide: CURRENCY_CATALOG, useValue: { isSupported: async () => true } },
    {
      provide: BOOKING_ACTIVITY,
      useValue: { hasUpcomingConfirmedBookings: async () => false },
    },
    UploadsService,
  ],
  exports: [CURRENCY_CATALOG, BOOKING_ACTIVITY, UploadsService],
})
class FakeIntegrationModule {}

/**
 * ItinerariesModule imports Member 2's and Member 3's modules for the flight
 * lookup (ITN-26). Nothing here searches flights, and their real modules need
 * the whole app around them, so these empty stand-ins take their place.
 */
@Module({
  providers: [{ provide: FlightsService, useValue: {} }],
  exports: [FlightsService],
})
class StubFlightsModule {}

@Module({
  providers: [
    { provide: FlightBookingsService, useValue: {} },
    { provide: FLIGHT_BOOKINGS_FOR_ITINERARY, useValue: {} },
  ],
  exports: [FlightBookingsService, FLIGHT_BOOKINGS_FOR_ITINERARY],
})
class StubFlightBookingsModule {}

@Module({
  providers: [
    { provide: HotelSearchService, useValue: {} },
    { provide: HOTEL_BOOKINGS_FOR_ITINERARY, useValue: {} },
  ],
  exports: [HotelSearchService, HOTEL_BOOKINGS_FOR_ITINERARY],
})
class StubHotelBookingsModule {}

// A real database, because hide/unhide depend on how MongoDB counts matches and
// the schema rules run in Mongoose validation (same approach as HotelsService).
describe('ItinerariesService', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: ItinerariesService;
  let itineraries: Model<Itinerary>;
  let users: Model<User>;
  let activities: Model<Activity>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        FakeIntegrationModule,
        ItinerariesModule,
      ],
    })
      // The reference data is Member 6's; these tests supply the two rows used.
      .overrideProvider(REFERENCE_LOOKUP)
      .useValue({
        findCountry: async () => EGYPT,
        findCity: async () => CAIRO,
        listCurrencies: async () => ['EGP', 'USD'],
        listCountries: async () => [EGYPT],
        listCities: async () => [CAIRO],
        findAirportsByCity: async () => [],
      })
      .overrideModule(FlightsModule)
      .useModule(StubFlightsModule)
      .overrideModule(FlightBookingsModule)
      .useModule(StubFlightBookingsModule)
      .overrideModule(HotelBookingsModule)
      .useModule(StubHotelBookingsModule)
      .compile();
    service = moduleRef.get(ItinerariesService);
    itineraries = moduleRef.get(getModelToken(Itinerary.name));
    users = moduleRef.get(getModelToken(User.name));
    activities = moduleRef.get(getModelToken(Activity.name));
    await itineraries.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await itineraries.deleteMany({});
    await activities.deleteMany({});
    await users.deleteMany({});
  });

  let emailCounter = 0;
  const createUser = (status = AccountStatus.ACTIVE, name = 'Baraa') =>
    users.create({
      name,
      email: `user${++emailCounter}@test.local`,
      passwordHash: 'not-a-real-hash',
      status,
    });

  const createItinerary = (
    ownerId: Types.ObjectId,
    fields: Partial<Itinerary> = {},
  ) =>
    itineraries.create({
      ownerId,
      title: 'Five days in Egypt',
      countryCodes: ['EG'],
      startDate: '2026-12-20',
      ...fields,
    });

  /** Sets updatedAt directly, since Mongoose timestamps would overwrite it. */
  const setUpdatedAt = (id: Types.ObjectId, iso: string) =>
    itineraries.collection.updateOne(
      { _id: id },
      { $set: { updatedAt: new Date(iso) } },
    );

  describe('schema (ITN-01, ITN-05)', () => {
    it('is private, not hidden and has no days by default', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id);

      expect(itinerary.visibility).toBe(ItineraryVisibility.PRIVATE);
      expect(itinerary.isHidden).toBe(false);
      expect(itinerary.days).toHaveLength(0);
    });

    it('accepts a 100-character title and rejects 101 characters', async () => {
      const owner = await createUser();
      await expect(
        createItinerary(owner._id, { title: 'a'.repeat(100) }),
      ).resolves.toBeDefined();
      await expect(
        createItinerary(owner._id, { title: 'a'.repeat(101) }),
      ).rejects.toThrow(/title/);
    });

    it('requires at least one country and no repeats', async () => {
      const owner = await createUser();
      await expect(
        createItinerary(owner._id, { countryCodes: [] }),
      ).rejects.toThrow(/countryCodes/);
      await expect(
        createItinerary(owner._id, { countryCodes: ['EG', 'EG'] }),
      ).rejects.toThrow(/countryCodes/);
    });

    it('requires the start date as YYYY-MM-DD', async () => {
      const owner = await createUser();
      await expect(
        createItinerary(owner._id, { startDate: '20/12/2026' }),
      ).rejects.toThrow(/startDate/);
    });

    it(`allows ${MAX_ITINERARY_DAYS} days and rejects one more`, async () => {
      const owner = await createUser();
      const day = { cityId: 'cairo' };
      await expect(
        createItinerary(owner._id, {
          days: Array(MAX_ITINERARY_DAYS).fill(day),
        } as Partial<Itinerary>),
      ).resolves.toBeDefined();
      await expect(
        createItinerary(owner._id, {
          days: Array(MAX_ITINERARY_DAYS + 1).fill(day),
        } as Partial<Itinerary>),
      ).rejects.toThrow(/at most 60 days/);
    });
  });

  describe('exists (GEN-09, GEN-10)', () => {
    it('is true for private, public and hidden itineraries', async () => {
      const owner = await createUser();
      const privateOne = await createItinerary(owner._id);
      const publicOne = await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });
      const hiddenOne = await createItinerary(owner._id, { isHidden: true });

      for (const itinerary of [privateOne, publicOne, hiddenOne]) {
        await expect(service.exists(itinerary.id)).resolves.toBe(true);
      }
    });

    it('is false for an unknown or malformed id', async () => {
      await expect(
        service.exists(new Types.ObjectId().toString()),
      ).resolves.toBe(false);
      await expect(service.exists('not-an-id')).resolves.toBe(false);
    });
  });

  describe('isPublic (GEN-09 reports)', () => {
    it('is true for a public, visible itinerary of an ACTIVE owner', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });

      await expect(service.isPublic(itinerary.id)).resolves.toBe(true);
    });

    it('is true when the owner is SUSPENDED (their content stays visible)', async () => {
      const owner = await createUser(AccountStatus.SUSPENDED);
      const itinerary = await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });

      await expect(service.isPublic(itinerary.id)).resolves.toBe(true);
    });

    it('is false for a private itinerary', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id);

      await expect(service.isPublic(itinerary.id)).resolves.toBe(false);
    });

    it('is false for a hidden itinerary (GEN-10)', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
        isHidden: true,
      });

      await expect(service.isPublic(itinerary.id)).resolves.toBe(false);
    });

    it('is false when the owner is DEACTIVATED (ACC-12) or missing', async () => {
      const deactivated = await createUser(AccountStatus.DEACTIVATED);
      const ofDeactivated = await createItinerary(deactivated._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });
      const ofMissing = await createItinerary(new Types.ObjectId(), {
        visibility: ItineraryVisibility.PUBLIC,
      });

      await expect(service.isPublic(ofDeactivated.id)).resolves.toBe(false);
      await expect(service.isPublic(ofMissing.id)).resolves.toBe(false);
    });

    it('follows visibility changes at once', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });

      await service.hide(itinerary.id);
      await expect(service.isPublic(itinerary.id)).resolves.toBe(false);
      await service.unhide(itinerary.id);
      await expect(service.isPublic(itinerary.id)).resolves.toBe(true);
    });

    it('is false for an unknown or malformed id', async () => {
      await expect(
        service.isPublic(new Types.ObjectId().toString()),
      ).resolves.toBe(false);
      await expect(service.isPublic('not-an-id')).resolves.toBe(false);
    });
  });

  describe('hide and unhide (GEN-10)', () => {
    it('reports changed, then unchanged, and stores the flag', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id);

      await expect(service.hide(itinerary.id)).resolves.toBe('changed');
      await expect(service.hide(itinerary.id)).resolves.toBe('unchanged');
      expect((await itineraries.findById(itinerary.id))?.isHidden).toBe(true);

      await expect(service.unhide(itinerary.id)).resolves.toBe('changed');
      await expect(service.unhide(itinerary.id)).resolves.toBe('unchanged');
      expect((await itineraries.findById(itinerary.id))?.isHidden).toBe(false);
    });

    it('reports not_found for an unknown or malformed id', async () => {
      const unknown = new Types.ObjectId().toString();
      await expect(service.hide(unknown)).resolves.toBe('not_found');
      await expect(service.unhide(unknown)).resolves.toBe('not_found');
      await expect(service.hide('not-an-id')).resolves.toBe('not_found');
    });

    it("does not change the owner's last-updated time (ITN-03 order)", async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id);
      await setUpdatedAt(itinerary._id, '2026-01-01T00:00:00.000Z');

      await service.hide(itinerary.id);

      const stored = await itineraries.findById(itinerary.id).lean();
      expect(stored?.updatedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    });
  });

  describe('delete (GEN-10, ITN-01)', () => {
    it('removes the itinerary and reports whether it existed', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id);

      await expect(service.delete(itinerary.id)).resolves.toBe(true);
      await expect(service.exists(itinerary.id)).resolves.toBe(false);
      await expect(service.delete(itinerary.id)).resolves.toBe(false);
      await expect(service.delete('not-an-id')).resolves.toBe(false);
    });

    it('deletes its activities with it, and no other itinerary’s (ITN-07 team decision)', async () => {
      const owner = await createUser();
      const deleted = await createItinerary(owner._id, {
        days: [{ cityId: 'cairo' }],
      } as Partial<Itinerary>);
      const kept = await createItinerary(owner._id, {
        days: [{ cityId: 'dubai' }],
      } as Partial<Itinerary>);
      const activityOf = (itinerary: typeof deleted) => ({
        itineraryId: itinerary._id,
        dayId: itinerary.days[0]._id,
        name: 'Museum',
        description: 'Morning visit',
      });
      await activities.create([
        activityOf(deleted),
        activityOf(deleted),
        activityOf(kept),
      ]);

      await service.delete(deleted.id);

      expect(
        await activities.countDocuments({ itineraryId: deleted._id }),
      ).toBe(0);
      expect(await activities.countDocuments({ itineraryId: kept._id })).toBe(
        1,
      );
    });

    it("leaves other users' clones unaffected", async () => {
      const author = await createUser();
      const cloner = await createUser(AccountStatus.ACTIVE, 'Ali');
      const original = await createItinerary(author._id, {
        visibility: ItineraryVisibility.PUBLIC,
        days: [{ cityId: 'cairo' }],
      } as Partial<Itinerary>);
      const clone = await createItinerary(cloner._id, {
        days: [{ cityId: 'cairo' }],
        clonedFrom: { itineraryId: original._id, authorId: author._id },
      } as Partial<Itinerary>);

      await service.delete(original.id);

      const stored = await itineraries.findById(clone.id).lean();
      expect(stored).not.toBeNull();
      expect(stored?.days).toHaveLength(1);
      expect(String(stored?.clonedFrom?.authorId)).toBe(author.id);
    });
  });

  describe('findPublicByOwner (BLG-12, ITN-21, ACC-12)', () => {
    it('lists only public, non-hidden itineraries of that owner, newest update first', async () => {
      const owner = await createUser();
      const other = await createUser(AccountStatus.ACTIVE, 'Other');
      const older = await createItinerary(owner._id, {
        title: 'Older',
        visibility: ItineraryVisibility.PUBLIC,
        days: [{ cityId: 'cairo' }, { cityId: 'cairo' }],
      } as Partial<Itinerary>);
      const newer = await createItinerary(owner._id, {
        title: 'Newer',
        visibility: ItineraryVisibility.PUBLIC,
      });
      await createItinerary(owner._id, { title: 'Private' });
      await createItinerary(owner._id, {
        title: 'Hidden',
        visibility: ItineraryVisibility.PUBLIC,
        isHidden: true,
      });
      await createItinerary(other._id, {
        title: 'Not theirs',
        visibility: ItineraryVisibility.PUBLIC,
      });
      await setUpdatedAt(older._id, '2026-01-01T00:00:00.000Z');
      await setUpdatedAt(newer._id, '2026-02-01T00:00:00.000Z');

      const result = await service.findPublicByOwner(owner.id, 1);

      expect(result.data.map((row) => row.title)).toEqual(['Newer', 'Older']);
      expect(result).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 2,
        totalPages: 1,
      });
      expect(result.data[1]).toEqual({
        id: older.id,
        title: 'Older',
        countryCodes: ['EG'],
        // ITN-21: names for readers; two days in Cairo are one city.
        countries: [{ code: 'EG', name: 'Egypt' }],
        cities: [{ cityId: 'cairo', name: 'Cairo' }],
        startDate: '2026-12-20',
        dayCount: 2,
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        author: { id: owner.id, name: 'Baraa' },
      });
      // An itinerary with no days has no cities.
      expect(result.data[0].cities).toEqual([]);
    });

    it('never returns the author email', async () => {
      const owner = await createUser();
      await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });

      const result = await service.findPublicByOwner(owner.id, 1);

      expect(JSON.stringify(result)).not.toContain('@test.local');
      expect(Object.keys(result.data[0].author).sort()).toEqual(['id', 'name']);
    });

    it('pages 10 at a time', async () => {
      const owner = await createUser();
      for (let i = 0; i < 12; i++) {
        await createItinerary(owner._id, {
          visibility: ItineraryVisibility.PUBLIC,
        });
      }

      const first = await service.findPublicByOwner(owner.id, 1);
      const second = await service.findPublicByOwner(owner.id, 2);

      expect(first.data).toHaveLength(10);
      expect(second.data).toHaveLength(2);
      expect(second).toMatchObject({ page: 2, total: 12, totalPages: 2 });
      const ids = new Set([...first.data, ...second.data].map((row) => row.id));
      expect(ids.size).toBe(12);
    });

    it('is empty for a DEACTIVATED owner (ACC-12)', async () => {
      const owner = await createUser(AccountStatus.DEACTIVATED);
      await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });

      const result = await service.findPublicByOwner(owner.id, 1);

      expect(result).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    it("still shows a SUSPENDED owner's itineraries", async () => {
      const owner = await createUser(AccountStatus.SUSPENDED);
      await createItinerary(owner._id, {
        visibility: ItineraryVisibility.PUBLIC,
      });

      const result = await service.findPublicByOwner(owner.id, 1);

      expect(result.total).toBe(1);
      expect(result.data[0].author.name).not.toBe(DELETED_USER_NAME);
    });

    it('is empty for an unknown or malformed owner id', async () => {
      const unknown = await service.findPublicByOwner(
        new Types.ObjectId().toString(),
        1,
      );
      const malformed = await service.findPublicByOwner('not-an-id', 1);

      expect(unknown.total).toBe(0);
      expect(malformed.total).toBe(0);
    });
  });

  describe('findPublicSummaries (BON-02, Member 4)', () => {
    afterEach(() => jest.restoreAllMocks());

    const publicItinerary = (ownerId: Types.ObjectId, title: string) =>
      createItinerary(ownerId, {
        title,
        visibility: ItineraryVisibility.PUBLIC,
      });

    it('returns the same summaries as findPublicByOwner, in the order of the ids', async () => {
      const owner = await createUser();
      const first = await createItinerary(owner._id, {
        title: 'First',
        visibility: ItineraryVisibility.PUBLIC,
        days: [{ cityId: 'cairo' }],
      } as Partial<Itinerary>);
      const second = await publicItinerary(owner._id, 'Second');

      const result = await service.findPublicSummaries([second.id, first.id]);

      expect(result.map((row) => row.title)).toEqual(['Second', 'First']);
      const { data } = await service.findPublicByOwner(owner.id, 1);
      expect(result[1]).toEqual(data.find((row) => row.id === first.id));
      expect(result[1]).toMatchObject({
        author: { id: owner.id, name: 'Baraa' },
        cities: [{ cityId: 'cairo', name: 'Cairo' }],
        dayCount: 1,
      });
    });

    it('leaves out private, hidden, deleted and malformed ids, and repeats nothing', async () => {
      const owner = await createUser();
      const shown = await publicItinerary(owner._id, 'Shown');
      const privateOne = await createItinerary(owner._id, { title: 'Private' });
      const hidden = await createItinerary(owner._id, {
        title: 'Hidden',
        visibility: ItineraryVisibility.PUBLIC,
        isHidden: true,
      });

      const result = await service.findPublicSummaries([
        privateOne.id,
        shown.id,
        hidden.id,
        new Types.ObjectId().toString(),
        'not-an-id',
        shown.id,
      ]);

      expect(result.map((row) => row.title)).toEqual(['Shown']);
    });

    it('leaves out itineraries of a deactivated owner but keeps a suspended one', async () => {
      const deactivated = await createUser(AccountStatus.DEACTIVATED, 'Gone');
      const suspended = await createUser(AccountStatus.SUSPENDED, 'Paused');
      const gone = await publicItinerary(deactivated._id, 'Gone');
      const paused = await publicItinerary(suspended._id, 'Paused');

      const result = await service.findPublicSummaries([gone.id, paused.id]);

      expect(result.map((row) => row.title)).toEqual(['Paused']);
    });

    it('agrees with isPublic for every id', async () => {
      const owner = await createUser();
      const deactivated = await createUser(AccountStatus.DEACTIVATED, 'Gone');
      const ids = [
        (await publicItinerary(owner._id, 'A')).id,
        (await createItinerary(owner._id, { title: 'B' })).id,
        (await publicItinerary(deactivated._id, 'C')).id,
      ];

      const returned = (await service.findPublicSummaries(ids)).map(
        (row) => row.id,
      );

      for (const id of ids) {
        expect(returned.includes(id)).toBe(await service.isPublic(id));
      }
    });

    it('does not query the database when no id is valid', async () => {
      const find = jest.spyOn(itineraries, 'find');

      expect(await service.findPublicSummaries([])).toEqual([]);
      expect(await service.findPublicSummaries(['nope'])).toEqual([]);
      expect(find).not.toHaveBeenCalled();
    });

    it('reads many itineraries with one query for them and one for their owners', async () => {
      const owners = [await createUser(), await createUser()];
      const ids: string[] = [];
      for (let i = 0; i < 6; i++) {
        ids.push((await publicItinerary(owners[i % 2]._id, `T${i}`)).id);
      }
      const findItineraries = jest.spyOn(itineraries, 'find');
      const findUsers = jest.spyOn(users, 'find');

      const result = await service.findPublicSummaries(ids);

      expect(result).toHaveLength(6);
      expect(findItineraries).toHaveBeenCalledTimes(1);
      expect(findUsers).toHaveBeenCalledTimes(1);
    });
  });

  describe('days changed by another request at the same time (ITN-05, ITN-08)', () => {
    afterEach(() => jest.restoreAllMocks());

    const asOwner = (ownerId: Types.ObjectId) =>
      ({ id: ownerId.toString(), role: Role.USER }) as AuthenticatedUser;

    /**
     * Makes the next findById run `change` right after it has read the
     * itinerary, as if another request changed it in that moment.
     */
    function changeAfterNextRead(change: () => Promise<unknown>) {
      const realFindById = itineraries.findById.bind(itineraries);
      jest.spyOn(itineraries, 'findById').mockImplementationOnce(((
        id: string,
      ) =>
        realFindById(id).then(async (doc) => {
          await change();
          return doc;
        })) as never);
    }

    const storedDays = async (id: Types.ObjectId) =>
      (await itineraries.findById(id).lean())!.days.map((day) => ({
        id: String(day._id),
        notes: day.notes,
      }));

    it('a move answers 409 and keeps a day added meanwhile', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id, {
        days: [
          { cityId: 'cairo', notes: 'a' },
          { cityId: 'cairo', notes: 'b' },
        ] as Itinerary['days'],
      });
      const [first, second] = itinerary.days.map((day) => String(day._id));
      changeAfterNextRead(() =>
        itineraries.updateOne(
          { _id: itinerary._id },
          { $push: { days: { cityId: 'cairo', notes: 'added' } } },
        ),
      );

      await expect(
        service.reorderDay(asOwner(owner._id), itinerary.id, {
          dayId: first,
          position: 2,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      const days = await storedDays(itinerary._id);
      expect(days.map((day) => day.notes)).toEqual(['a', 'b', 'added']);
      expect(days.slice(0, 2).map((day) => day.id)).toEqual([first, second]);
    });

    it('an edit answers 409 instead of changing the wrong day after a move', async () => {
      const owner = await createUser();
      const user = asOwner(owner._id);
      const itinerary = await createItinerary(owner._id, {
        days: [
          { cityId: 'cairo', notes: 'a' },
          { cityId: 'cairo', notes: 'b' },
        ] as Itinerary['days'],
      });
      const [first, second] = itinerary.days.map((day) => String(day._id));
      changeAfterNextRead(() =>
        service.reorderDay(user, itinerary.id, { dayId: second, position: 1 }),
      );

      await expect(
        service.updateDay(user, itinerary.id, first, { notes: 'edited' }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(await storedDays(itinerary._id)).toEqual([
        { id: second, notes: 'b' },
        { id: first, notes: 'a' },
      ]);
    });

    it('a move with nothing changed meanwhile is saved', async () => {
      const owner = await createUser();
      const itinerary = await createItinerary(owner._id, {
        days: [
          { cityId: 'cairo', notes: 'a' },
          { cityId: 'cairo', notes: 'b' },
        ] as Itinerary['days'],
      });
      const [first, second] = itinerary.days.map((day) => String(day._id));

      const detail = await service.reorderDay(
        asOwner(owner._id),
        itinerary.id,
        { dayId: first, position: 2 },
      );

      expect(detail.days.map((day) => day.id)).toEqual([second, first]);
      expect(detail.days.map((day) => day.notes)).toEqual(['b', 'a']);
    });
  });
});
