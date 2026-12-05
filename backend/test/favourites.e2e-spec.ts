import { getConnectionToken } from '@nestjs/mongoose';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { FAVOURITE_ITINERARIES } from '../src/favourites/favourites.ports';
import { Hotel } from '../src/hotels/schemas/hotel.schema';
import { PublicItinerarySummary } from '../src/itineraries/itinerary.views';
import {
  Itinerary,
  ItineraryVisibility,
} from '../src/itineraries/schemas/itinerary.schema';
import { UsersService } from '../src/users/users.service';
import {
  ADMIN,
  createFakes,
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';
import { loginHotelModerator } from './hotels/context';

/** Stands in for Member 7's itineraries: a set of public ids. */
class FakeItineraries {
  readonly publicIds = new Set<string>();

  isPublic = jest.fn(async (id: string) => this.publicIds.has(id));

  findPublicSummaries = jest.fn(async (ids: string[]) =>
    ids.filter((id) => this.publicIds.has(id)).map((id) => summaryOf(id)),
  );
}

const summaryOf = (id: string): PublicItinerarySummary =>
  ({
    id,
    title: `Trip ${id.slice(-4)}`,
    countryCodes: ['EG'],
    countries: [{ code: 'EG', name: 'Egypt' }],
    cities: [],
    startDate: '2027-01-10',
    dayCount: 0,
    updatedAt: new Date('2026-11-01T00:00:00Z'),
    author: { id: null, name: 'Someone' },
  }) as unknown as PublicItinerarySummary;

/**
 * BON-02: favourite hotels and public itineraries. Hotels are real; Member
 * 7's itineraries are a fake here, and the real binding is checked at the end.
 */
describe('Favourites (e2e, BON-02)', () => {
  let ctx: TestContext;
  let mongo: MongoMemoryServer;
  const itineraries = new FakeItineraries();
  let admin: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';
    const fakes = createFakes();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FAVOURITE_ITINERARIES)
      .useValue(itineraries)
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    const connection = app.get<Connection>(getConnectionToken());
    await Promise.all(Object.values(connection.models).map((m) => m.init()));
    await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });
    ctx = {
      app,
      connection,
      fakes,
      http: () => request(app.getHttpServer()),
      close: async () => {
        await app.close();
        await mongo.stop();
      },
    };
    admin = await loginAdmin(ctx);
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  const hotels = () => ctx.connection.model<Hotel>(Hotel.name);
  const newHotel = async (fields: Partial<Hotel> = {}) =>
    (
      await hotels().create({
        name: 'Nile View',
        address: '1 Corniche',
        cityId: 'cairo',
        countryCode: 'EG',
        starClass: 4,
        ...fields,
      })
    ).id as string;
  const newPublicItinerary = () => {
    const id = new Types.ObjectId().toString();
    itineraries.publicIds.add(id);
    return id;
  };
  const newUser = async () => login(ctx, (await registerUser(ctx)).email);

  const save = (cookie: string, type: string, id: string) =>
    ctx.http().put(`/api/favourites/${type}/${id}`).set('Cookie', cookie);
  const unsave = (cookie: string, type: string, id: string) =>
    ctx.http().delete(`/api/favourites/${type}/${id}`).set('Cookie', cookie);
  const list = (cookie: string, query: Record<string, string | number> = {}) =>
    ctx.http().get('/api/favourites').query(query).set('Cookie', cookie);

  describe('hotels', () => {
    it('saves an active hotel and lists it with its details', async () => {
      const user = await newUser();
      const id = await newHotel({
        photos: [
          { url: '/uploads/hotels/a.jpg' },
          { url: '/uploads/hotels/b.jpg' },
        ],
      } as Partial<Hotel>);

      await save(user, 'hotels', id).expect(204);

      const res = await list(user).expect(200);
      expect(res.body).toMatchObject({ page: 1, pageSize: 10, total: 1 });
      expect(res.body.data).toEqual([
        {
          type: 'hotels',
          id,
          savedAt: expect.any(String),
          available: true,
          hotel: {
            id,
            name: 'Nile View',
            cityId: 'cairo',
            countryCode: 'EG',
            starClass: 4,
            photoUrl: '/uploads/hotels/a.jpg',
          },
        },
      ]);
    });

    it('keeps one entry when the same hotel is saved twice', async () => {
      const user = await newUser();
      const id = await newHotel();

      await save(user, 'hotels', id).expect(204);
      await save(user, 'hotels', id).expect(204);

      expect((await list(user).expect(200)).body.total).toBe(1);
    });

    it('refuses a deactivated or unknown hotel with 404', async () => {
      const user = await newUser();
      const closed = await newHotel({ isActive: false });

      await save(user, 'hotels', closed).expect(404);
      await save(user, 'hotels', new Types.ObjectId().toString()).expect(404);
      expect((await list(user).expect(200)).body.total).toBe(0);
    });
  });

  describe('itineraries', () => {
    it('saves a public itinerary and lists its public summary', async () => {
      const user = await newUser();
      const id = newPublicItinerary();

      await save(user, 'itineraries', id).expect(204);

      const res = await list(user).expect(200);
      expect(res.body.data).toEqual([
        {
          type: 'itineraries',
          id,
          savedAt: expect.any(String),
          available: true,
          itinerary: expect.objectContaining({
            id,
            title: summaryOf(id).title,
          }),
        },
      ]);
    });

    it('refuses an itinerary that is not public with 404, as if it did not exist', async () => {
      const user = await newUser();

      await save(user, 'itineraries', new Types.ObjectId().toString()).expect(
        404,
      );
    });
  });

  describe('items that stop being available', () => {
    it('lists them as unavailable with no details, until they are visible again', async () => {
      const user = await newUser();
      const hotelId = await newHotel();
      const itineraryId = newPublicItinerary();
      await save(user, 'hotels', hotelId).expect(204);
      await save(user, 'itineraries', itineraryId).expect(204);

      await hotels().updateOne({ _id: hotelId }, { isActive: false });
      itineraries.publicIds.delete(itineraryId);

      const hidden = await list(user).expect(200);
      expect(hidden.body.data).toEqual([
        {
          type: 'itineraries',
          id: itineraryId,
          savedAt: expect.any(String),
          available: false,
        },
        {
          type: 'hotels',
          id: hotelId,
          savedAt: expect.any(String),
          available: false,
        },
      ]);

      await hotels().updateOne({ _id: hotelId }, { isActive: true });
      itineraries.publicIds.add(itineraryId);
      const back = await list(user).expect(200);
      expect(
        back.body.data.map((f: { available: boolean }) => f.available),
      ).toEqual([true, true]);
    });

    it('can still be removed', async () => {
      const user = await newUser();
      const hotelId = await newHotel();
      await save(user, 'hotels', hotelId).expect(204);
      await hotels().updateOne({ _id: hotelId }, { isActive: false });

      await unsave(user, 'hotels', hotelId).expect(204);

      expect((await list(user).expect(200)).body.total).toBe(0);
    });
  });

  describe('the list', () => {
    it('shows newest first, 10 per page, and filters by type', async () => {
      const user = await newUser();
      const ids: string[] = [];
      for (let i = 0; i < 11; i++) {
        const id = await newHotel({ name: `Hotel ${i}` });
        await save(user, 'hotels', id).expect(204);
        ids.push(id);
      }
      const itineraryId = newPublicItinerary();
      await save(user, 'itineraries', itineraryId).expect(204);

      const first = await list(user).expect(200);
      expect(first.body).toMatchObject({ total: 12, totalPages: 2 });
      expect(first.body.data.map((f: { id: string }) => f.id)).toEqual([
        itineraryId,
        ...ids.slice(2).reverse(),
      ]);
      const second = await list(user, { page: 2 }).expect(200);
      expect(second.body.data.map((f: { id: string }) => f.id)).toEqual(
        ids.slice(0, 2).reverse(),
      );

      const onlyItineraries = await list(user, { type: 'itineraries' }).expect(
        200,
      );
      expect(onlyItineraries.body).toMatchObject({ total: 1 });
      expect((await list(user, { type: 'hotels' })).body.total).toBe(11);
    });

    it("shows only the user's own favourites", async () => {
      const mine = await newUser();
      const theirs = await newUser();
      await save(theirs, 'hotels', await newHotel()).expect(204);

      expect((await list(mine).expect(200)).body.total).toBe(0);
    });

    it('removing an item that is not saved changes nothing', async () => {
      const user = await newUser();
      await unsave(user, 'hotels', await newHotel()).expect(204);
    });
  });

  describe('GET /api/favourites/:type/:id (is it saved?)', () => {
    const status = (cookie: string, type: string, id: string) =>
      ctx.http().get(`/api/favourites/${type}/${id}`).set('Cookie', cookie);

    it('says saved after saving and not saved after removing, for this user only', async () => {
      const user = await newUser();
      const other = await newUser();
      const id = await newHotel();

      expect((await status(user, 'hotels', id).expect(200)).body).toEqual({
        saved: false,
      });
      await save(user, 'hotels', id).expect(204);
      expect((await status(user, 'hotels', id).expect(200)).body).toEqual({
        saved: true,
      });
      expect((await status(other, 'hotels', id).expect(200)).body).toEqual({
        saved: false,
      });
      // The same id as another type is a different item.
      expect(
        (await status(user, 'itineraries', id).expect(200)).body,
      ).toEqual({ saved: false });

      await unsave(user, 'hotels', id).expect(204);
      expect((await status(user, 'hotels', id).expect(200)).body).toEqual({
        saved: false,
      });
    });

    it('says not saved for an unknown item, revealing nothing', async () => {
      const user = await newUser();
      expect(
        (
          await status(
            user,
            'itineraries',
            new Types.ObjectId().toString(),
          ).expect(200)
        ).body,
      ).toEqual({ saved: false });
    });

    it('returns 401 for a guest, 403 for an admin, and 400 for a bad type or id', async () => {
      const user = await newUser();
      const id = await newHotel();

      await ctx.http().get(`/api/favourites/hotels/${id}`).expect(401);
      await status(admin, 'hotels', id).expect(403);
      await status(user, 'flights', id).expect(400);
      await status(user, 'hotels', 'not-an-id').expect(400);
    });
  });

  describe('access and validation', () => {
    it('refuses a guest with 401', async () => {
      const id = await newHotel();
      await ctx.http().get('/api/favourites').expect(401);
      await ctx.http().put(`/api/favourites/hotels/${id}`).expect(401);
      await ctx.http().delete(`/api/favourites/hotels/${id}`).expect(401);
    });

    it('refuses an admin and a moderator with 403', async () => {
      const id = await newHotel();
      const moderator = await loginHotelModerator(ctx, admin, id);

      for (const cookie of [admin, moderator]) {
        await list(cookie).expect(403);
        await save(cookie, 'hotels', id).expect(403);
        await unsave(cookie, 'hotels', id).expect(403);
      }
    });

    it('returns 400 for an unknown type, a malformed id or a bad query', async () => {
      const user = await newUser();
      const id = await newHotel();

      await save(user, 'flights', id).expect(400);
      await save(user, 'hotels', 'not-an-id').expect(400);
      await unsave(user, 'posts', id).expect(400);
      await list(user, { type: 'flights' }).expect(400);
      await list(user, { page: 0 }).expect(400);
    });
  });

  it('documents the routes in Swagger', () => {
    const document = SwaggerModule.createDocument(
      ctx.app,
      new DocumentBuilder().build(),
    );
    const responses = (path: string, method: string) =>
      Object.keys(
        (
          document.paths[path] as Record<
            string,
            { responses: Record<string, unknown> }
          >
        )[method].responses,
      ).sort();

    expect(responses('/api/favourites', 'get')).toEqual([
      '200',
      '400',
      '401',
      '403',
    ]);
    expect(responses('/api/favourites/{type}/{id}', 'get')).toEqual([
      '200',
      '400',
      '401',
      '403',
    ]);
    expect(responses('/api/favourites/{type}/{id}', 'put')).toEqual([
      '204',
      '400',
      '401',
      '403',
      '404',
    ]);
    expect(responses('/api/favourites/{type}/{id}', 'delete')).toEqual([
      '204',
      '400',
      '401',
      '403',
    ]);
    expect(document.components?.schemas).toHaveProperty('FavouriteDto');
  });
});

/** The real binding over Member 7's ItinerariesService. */
describe('Favourites with Member 7 itineraries (e2e, BON-02)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  it("saves and lists with Member 7's isPublic and findPublicSummaries", async () => {
    const owner = await registerUser(ctx);
    const user = await login(ctx, (await registerUser(ctx)).email);
    const itineraries = ctx.connection.model<Itinerary>(Itinerary.name);
    const base = {
      ownerId: owner.id,
      title: 'Five days in Egypt',
      countryCodes: ['EG'],
      startDate: '2027-01-10',
    };
    const open = await itineraries.create({
      ...base,
      visibility: ItineraryVisibility.PUBLIC,
    });
    const closed = await itineraries.create({
      ...base,
      visibility: ItineraryVisibility.PRIVATE,
    });

    await ctx
      .http()
      .put(`/api/favourites/itineraries/${closed.id}`)
      .set('Cookie', user)
      .expect(404);
    await ctx
      .http()
      .put(`/api/favourites/itineraries/${open.id}`)
      .set('Cookie', user)
      .expect(204);

    const listed = await ctx
      .http()
      .get('/api/favourites')
      .set('Cookie', user)
      .expect(200);
    expect(listed.body.data).toEqual([
      expect.objectContaining({
        type: 'itineraries',
        id: open.id,
        available: true,
        itinerary: expect.objectContaining({
          id: open.id,
          title: 'Five days in Egypt',
          startDate: '2027-01-10',
          dayCount: 0,
          author: { id: owner.id, name: 'Test User' },
        }),
      }),
    ]);

    await itineraries.updateOne(
      { _id: open.id },
      { visibility: ItineraryVisibility.PRIVATE },
    );
    const hidden = await ctx
      .http()
      .get('/api/favourites')
      .set('Cookie', user)
      .expect(200);
    expect(hidden.body.data).toEqual([
      {
        type: 'itineraries',
        id: open.id,
        savedAt: expect.any(String),
        available: false,
      },
    ]);
  });
});
