import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { referenceLookupNotIntegrated } from '../src/itineraries/itineraries.ports';
import { ItinerariesService } from '../src/itineraries/itineraries.service';
import {
  Itinerary,
  ItineraryVisibility,
} from '../src/itineraries/schemas/itinerary.schema';
import { DELETED_USER_NAME } from '../src/users/public-author';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const BASE = '/api/itineraries';
const VALID = {
  title: 'Five days in Egypt',
  countryCodes: ['EG'],
  startDate: '2026-12-20',
};

describe('Itineraries: lifecycle (ITN-01, ITN-03, ITN-20)', () => {
  let ctx: ItinerariesTestContext;
  let itineraries: Model<Itinerary>;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
    itineraries = ctx.app.get(getModelToken(Itinerary.name));
  }, 120_000);

  afterAll(() => ctx.close());

  beforeEach(() => {
    ctx.itineraryFakes.reference.findCountry.mockClear();
  });

  /** A new USER account and its session cookie. */
  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }

  async function createItinerary(cookie: string, body: object = VALID) {
    const res = await ctx
      .http()
      .post(BASE)
      .set('Cookie', cookie)
      .send(body)
      .expect(201);
    return res.body as { id: string };
  }

  /** Days are added through ITN-05 in the next step; here they are stored directly. */
  const setDays = (id: string, cityIds: string[]) =>
    itineraries.updateOne(
      { _id: id },
      { $set: { days: cityIds.map((cityId) => ({ cityId })) } },
    );

  describe('POST /api/itineraries (ITN-01)', () => {
    it('creates a private itinerary with no days', async () => {
      const { id: userId, cookie } = await newUser();

      const res = await ctx
        .http()
        .post(BASE)
        .set('Cookie', cookie)
        .send({
          ...VALID,
          title: '  Five days in Egypt  ',
          countryCodes: ['EG', 'AE'],
        })
        .expect(201);

      expect(res.body).toMatchObject({
        title: 'Five days in Egypt',
        countryCodes: ['EG', 'AE'],
        startDate: '2026-12-20',
        endDate: null,
        dayCount: 0,
        days: [],
        visibility: ItineraryVisibility.PRIVATE,
        isHidden: false,
        clonedFrom: null,
      });
      const stored = await itineraries.findById(res.body.id).lean();
      expect(String(stored?.ownerId)).toBe(userId);
    });

    it('allows a start date in the past (team decision)', async () => {
      const { cookie } = await newUser();
      await createItinerary(cookie, { ...VALID, startDate: '2020-01-01' });
    });

    it('accepts a 100-character title', async () => {
      const { cookie } = await newUser();
      await createItinerary(cookie, { ...VALID, title: 'a'.repeat(100) });
    });

    it.each([
      ['a missing title', { ...VALID, title: undefined }, 'title'],
      ['a blank title', { ...VALID, title: '   ' }, 'title'],
      ['a 101-character title', { ...VALID, title: 'a'.repeat(101) }, 'title'],
      ['no countries', { ...VALID, countryCodes: [] }, 'countryCodes'],
      [
        'a repeated country',
        { ...VALID, countryCodes: ['EG', 'EG'] },
        'countryCodes',
      ],
      [
        'countries not as a list',
        { ...VALID, countryCodes: 'EG' },
        'countryCodes',
      ],
      ['a missing start date', { ...VALID, startDate: undefined }, 'startDate'],
      [
        'an impossible date',
        { ...VALID, startDate: '2026-02-30' },
        'startDate',
      ],
      [
        'a date with a time',
        { ...VALID, startDate: '2026-12-20T10:00:00Z' },
        'startDate',
      ],
      ['an unknown field', { ...VALID, visibility: 'PUBLIC' }, 'visibility'],
    ])('rejects %s with 400 and the field', async (_label, body, field) => {
      const { cookie } = await newUser();

      const res = await ctx
        .http()
        .post(BASE)
        .set('Cookie', cookie)
        .send(body)
        .expect(400);

      expect(res.body).toMatchObject({
        statusCode: 400,
        message: 'Validation failed',
        error: 'Bad Request',
      });
      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(
        field,
      );
    });

    it('rejects a country that is not in the reference data', async () => {
      const { id: userId, cookie } = await newUser();

      const res = await ctx
        .http()
        .post(BASE)
        .set('Cookie', cookie)
        .send({ ...VALID, countryCodes: ['EG', 'XX'] })
        .expect(400);

      expect(res.body.details).toEqual([
        {
          field: 'countryCodes',
          messages: [expect.stringContaining('XX')],
        },
      ]);
      expect(await itineraries.countDocuments({ ownerId: userId })).toBe(0);
    });

    it('returns 501 while the country lookup is not integrated (Member 6)', async () => {
      const { cookie } = await newUser();
      ctx.itineraryFakes.reference.findCountry.mockImplementationOnce(
        referenceLookupNotIntegrated.findCountry,
      );

      await ctx.http().post(BASE).set('Cookie', cookie).send(VALID).expect(501);
    });

    it('requires a login (401)', async () => {
      await ctx.http().post(BASE).send(VALID).expect(401);
    });

    it('is for registered users only: an admin gets 403', async () => {
      const admin = await loginAdmin(ctx);
      await ctx.http().post(BASE).set('Cookie', admin).send(VALID).expect(403);
    });
  });

  describe('GET /api/itineraries (ITN-03)', () => {
    it("lists only the user's own itineraries, most recently updated first", async () => {
      const { cookie } = await newUser();
      const other = await newUser();
      const first = await createItinerary(cookie, { ...VALID, title: 'First' });
      await createItinerary(cookie, { ...VALID, title: 'Second' });
      await createItinerary(other.cookie, { ...VALID, title: 'Not mine' });
      await setDays(first.id, ['cairo', 'cairo']);

      // Editing the first one makes it the most recently updated.
      await ctx
        .http()
        .patch(`${BASE}/${first.id}`)
        .set('Cookie', cookie)
        .send({ visibility: ItineraryVisibility.PUBLIC })
        .expect(200);

      const res = await ctx.http().get(BASE).set('Cookie', cookie).expect(200);

      expect(res.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 2,
        totalPages: 1,
      });
      expect(res.body.data.map((row: { title: string }) => row.title)).toEqual([
        'First',
        'Second',
      ]);
      expect(Object.keys(res.body.data[0]).sort()).toEqual([
        'countryCodes',
        'dayCount',
        'id',
        'startDate',
        'title',
        'updatedAt',
        'visibility',
      ]);
      expect(res.body.data[0]).toMatchObject({
        dayCount: 2,
        visibility: ItineraryVisibility.PUBLIC,
      });
    });

    it('pages 10 at a time', async () => {
      const { cookie } = await newUser();
      for (let i = 0; i < 11; i++) await createItinerary(cookie);

      const second = await ctx
        .http()
        .get(`${BASE}?page=2`)
        .set('Cookie', cookie)
        .expect(200);

      expect(second.body).toMatchObject({ page: 2, total: 11, totalPages: 2 });
      expect(second.body.data).toHaveLength(1);
    });

    it('rejects page 0', async () => {
      const { cookie } = await newUser();
      await ctx.http().get(`${BASE}?page=0`).set('Cookie', cookie).expect(400);
    });

    it('requires a login (401)', async () => {
      await ctx.http().get(BASE).expect(401);
    });
  });

  describe('GET /api/itineraries/:id (ITN-03)', () => {
    it('shows the full itinerary with numbered, dated days', async () => {
      const { cookie } = await newUser();
      const { id } = await createItinerary(cookie, {
        ...VALID,
        startDate: '2026-12-30',
      });
      await setDays(id, ['cairo', 'dubai', 'dubai']);

      const res = await ctx
        .http()
        .get(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .expect(200);

      expect(res.body.endDate).toBe('2027-01-01');
      expect(res.body.dayCount).toBe(3);
      expect(
        res.body.days.map(
          (d: { dayNumber: number; date: string; cityId: string }) => [
            d.dayNumber,
            d.date,
            d.cityId,
          ],
        ),
      ).toEqual([
        [1, '2026-12-30', 'cairo'],
        [2, '2026-12-31', 'dubai'],
        [3, '2027-01-01', 'dubai'],
      ]);
    });

    it("is 403 for another user and for an admin (private itineraries are the owner's only)", async () => {
      const { cookie } = await newUser();
      const other = await newUser();
      const { id } = await createItinerary(cookie);

      await ctx
        .http()
        .get(`${BASE}/${id}`)
        .set('Cookie', other.cookie)
        .expect(403);
      const admin = await loginAdmin(ctx);
      await ctx.http().get(`${BASE}/${id}`).set('Cookie', admin).expect(403);
    });

    it('is still visible to its owner when hidden by an admin (GEN-10)', async () => {
      const { cookie } = await newUser();
      const { id } = await createItinerary(cookie);
      await ctx.app.get(ItinerariesService).hide(id);

      const res = await ctx
        .http()
        .get(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(res.body.isHidden).toBe(true);
    });

    it('is 404 for an unknown id and 400 for a malformed one', async () => {
      const { cookie } = await newUser();
      const unknown = new Types.ObjectId().toString();

      await ctx
        .http()
        .get(`${BASE}/${unknown}`)
        .set('Cookie', cookie)
        .expect(404);
      await ctx
        .http()
        .get(`${BASE}/not-an-id`)
        .set('Cookie', cookie)
        .expect(400);
    });

    it('credits the original author of a clone, as "Deleted user" once deactivated (ITN-21, ACC-12)', async () => {
      const author = await newUser();
      const { id: userId, cookie } = await newUser();
      const original = await createItinerary(author.cookie);
      const clone = await itineraries.create({
        ownerId: userId,
        title: 'My copy',
        countryCodes: ['EG'],
        startDate: '2026-12-20',
        clonedFrom: { itineraryId: original.id, authorId: author.id },
      });

      const before = await ctx
        .http()
        .get(`${BASE}/${clone.id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(before.body.clonedFrom).toEqual({
        itineraryId: original.id,
        author: { id: author.id, name: 'Test User' },
      });

      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', author.cookie)
        .send({ confirm: true })
        .expect(204);

      const after = await ctx
        .http()
        .get(`${BASE}/${clone.id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(after.body.clonedFrom.author).toEqual({
        id: null,
        name: DELETED_USER_NAME,
      });
      expect(JSON.stringify(after.body)).not.toContain('@test.local');
    });
  });

  describe('PATCH /api/itineraries/:id (ITN-01, ITN-20)', () => {
    it('edits title, countries and start date; days move with the start date', async () => {
      const { cookie } = await newUser();
      const { id } = await createItinerary(cookie);
      await setDays(id, ['cairo', 'cairo']);

      const res = await ctx
        .http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({
          title: 'Egypt and France',
          countryCodes: ['EG', 'FR'],
          startDate: '2027-02-28',
        })
        .expect(200);

      expect(res.body).toMatchObject({
        title: 'Egypt and France',
        countryCodes: ['EG', 'FR'],
        startDate: '2027-02-28',
        endDate: '2027-03-01',
      });
      expect(res.body.days.map((d: { date: string }) => d.date)).toEqual([
        '2027-02-28',
        '2027-03-01',
      ]);
    });

    it('changes only the fields sent', async () => {
      const { cookie } = await newUser();
      const { id } = await createItinerary(cookie);

      const res = await ctx
        .http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({ title: 'Renamed' })
        .expect(200);

      expect(res.body).toMatchObject({ ...VALID, title: 'Renamed' });
    });

    it('PUBLIC shows it to others and PRIVATE removes it at once (ITN-20)', async () => {
      const { id: userId, cookie } = await newUser();
      const { id } = await createItinerary(cookie);
      const service = ctx.app.get(ItinerariesService);
      const setVisibility = (visibility: ItineraryVisibility) =>
        ctx
          .http()
          .patch(`${BASE}/${id}`)
          .set('Cookie', cookie)
          .send({ visibility })
          .expect(200);

      expect((await service.findPublicByOwner(userId, 1)).total).toBe(0);
      await setVisibility(ItineraryVisibility.PUBLIC);
      expect((await service.findPublicByOwner(userId, 1)).total).toBe(1);
      await setVisibility(ItineraryVisibility.PRIVATE);
      expect((await service.findPublicByOwner(userId, 1)).total).toBe(0);
    });

    it.each([
      ['a blank title', { title: '' }, 'title'],
      ['a null title', { title: null }, 'title'],
      ['a 101-character title', { title: 'a'.repeat(101) }, 'title'],
      ['no countries', { countryCodes: [] }, 'countryCodes'],
      ['an impossible date', { startDate: '2026-13-01' }, 'startDate'],
      ['an unknown visibility', { visibility: 'FRIENDS' }, 'visibility'],
      [
        'a field that cannot be edited',
        { ownerId: new Types.ObjectId() },
        'ownerId',
      ],
    ])('rejects %s with 400', async (_label, body, field) => {
      const { cookie } = await newUser();
      const { id } = await createItinerary(cookie);

      const res = await ctx
        .http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send(body)
        .expect(400);

      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(
        field,
      );
    });

    it('rejects a country that is not in the reference data', async () => {
      const { cookie } = await newUser();
      const { id } = await createItinerary(cookie);

      await ctx
        .http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({ countryCodes: ['ZZ'] })
        .expect(400);

      const stored = await itineraries.findById(id).lean();
      expect(stored?.countryCodes).toEqual(['EG']);
    });

    it("is 403 for another user's itinerary and changes nothing", async () => {
      const { cookie } = await newUser();
      const other = await newUser();
      const { id } = await createItinerary(cookie);

      await ctx
        .http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', other.cookie)
        .send({ visibility: ItineraryVisibility.PUBLIC })
        .expect(403);

      const stored = await itineraries.findById(id).lean();
      expect(stored?.visibility).toBe(ItineraryVisibility.PRIVATE);
    });
  });

  describe('DELETE /api/itineraries/:id (ITN-01)', () => {
    it.each([
      ['no body', undefined],
      ['confirm false', { confirm: false }],
      ['confirm as a string', { confirm: 'true' }],
    ])(
      'needs { confirm: true }: %s is 400 and deletes nothing',
      async (_label, body) => {
        const { cookie } = await newUser();
        const { id } = await createItinerary(cookie);

        const req = ctx.http().delete(`${BASE}/${id}`).set('Cookie', cookie);
        const res = await (body === undefined ? req : req.send(body)).expect(
          400,
        );

        expect(
          res.body.details.map((d: { field: string }) => d.field),
        ).toContain('confirm');
        expect(await itineraries.exists({ _id: id })).not.toBeNull();
      },
    );

    it('deletes after confirmation and leaves clones unaffected', async () => {
      const { id: userId, cookie } = await newUser();
      const cloner = await newUser();
      const { id } = await createItinerary(cookie);
      const clone = await itineraries.create({
        ownerId: cloner.id,
        title: 'My copy',
        countryCodes: ['EG'],
        startDate: '2026-12-20',
        days: [{ cityId: 'cairo' }],
        clonedFrom: { itineraryId: id, authorId: userId },
      });

      await ctx
        .http()
        .delete(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(204);

      await ctx.http().get(`${BASE}/${id}`).set('Cookie', cookie).expect(404);
      const copy = await ctx
        .http()
        .get(`${BASE}/${clone.id}`)
        .set('Cookie', cloner.cookie)
        .expect(200);
      expect(copy.body.dayCount).toBe(1);
      expect(copy.body.clonedFrom.itineraryId).toBe(id);
    });

    it("is 403 for another user's itinerary and keeps it", async () => {
      const { cookie } = await newUser();
      const other = await newUser();
      const { id } = await createItinerary(cookie);

      await ctx
        .http()
        .delete(`${BASE}/${id}`)
        .set('Cookie', other.cookie)
        .send({ confirm: true })
        .expect(403);
      expect(await itineraries.exists({ _id: id })).not.toBeNull();
    });

    it('is 404 for an unknown id and 401 without a login', async () => {
      const { cookie } = await newUser();
      const unknown = new Types.ObjectId().toString();

      await ctx
        .http()
        .delete(`${BASE}/${unknown}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(404);
      await ctx
        .http()
        .delete(`${BASE}/${unknown}`)
        .send({ confirm: true })
        .expect(401);
    });
  });
});
