import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { referenceLookupNotIntegrated } from '../src/itineraries/itineraries.ports';
import {
  Itinerary,
  MAX_ITINERARY_DAYS,
} from '../src/itineraries/schemas/itinerary.schema';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const BASE = '/api/itineraries';

interface DayView {
  id: string;
  dayNumber: number;
  date: string;
  cityId: string;
  notes?: string;
}
interface GroupView {
  groupNumber: number;
  cityId: string;
  firstDayNumber: number;
  lastDayNumber: number;
  startDate: string;
  endDate: string;
  dayCount: number;
  dayIds: string[];
}

/** [dayNumber, date, cityId] for each day, for short assertions. */
const summary = (days: DayView[]) =>
  days.map((d) => [d.dayNumber, d.date, d.cityId]);

describe('Itineraries: days (ITN-05, ITN-07, ITN-08, ITN-09)', () => {
  let ctx: ItinerariesTestContext;
  let itineraries: Model<Itinerary>;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
    itineraries = ctx.app.get(getModelToken(Itinerary.name));
  }, 120_000);

  afterAll(() => ctx.close());

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }

  /** A new user with an itinerary starting 2026-12-30 (to cross a year end). */
  async function newItinerary() {
    const { cookie } = await newUser();
    const res = await ctx
      .http()
      .post(BASE)
      .set('Cookie', cookie)
      .send({
        title: 'Winter trip',
        countryCodes: ['EG', 'AE'],
        startDate: '2026-12-30',
      })
      .expect(201);
    return { cookie, id: res.body.id as string };
  }

  const addDay = (cookie: string, id: string, body: object, status = 201) =>
    ctx
      .http()
      .post(`${BASE}/${id}/days`)
      .set('Cookie', cookie)
      .send(body)
      .expect(status);

  /** Adds days for these cities in order and returns the last response body. */
  async function addDays(cookie: string, id: string, cityIds: string[]) {
    let body: { days: DayView[]; groups: GroupView[] } = {
      days: [],
      groups: [],
    };
    for (const cityId of cityIds) {
      body = (await addDay(cookie, id, { cityId })).body;
    }
    return body;
  }

  describe('POST /:id/days (ITN-05)', () => {
    it('adds days at the end, numbered in order and dated from the start date', async () => {
      const { cookie, id } = await newItinerary();

      await addDay(cookie, id, { cityId: 'cairo', notes: '  Pyramids  ' });
      const res = await addDay(cookie, id, { cityId: 'cairo' });
      const last = await addDay(cookie, id, { cityId: 'dubai' });

      expect(res.body.dayCount).toBe(2);
      expect(summary(last.body.days)).toEqual([
        [1, '2026-12-30', 'cairo'],
        [2, '2026-12-31', 'cairo'],
        [3, '2027-01-01', 'dubai'],
      ]);
      expect(last.body.days[0].notes).toBe('Pyramids');
      expect(last.body.days[1]).not.toHaveProperty('notes');
      expect(last.body.endDate).toBe('2027-01-01');
    });

    it('allows a city outside the itinerary countries (team decision)', async () => {
      const { cookie, id } = await newItinerary();
      await addDay(cookie, id, { cityId: 'paris' });
    });

    it('rejects a city that is not in the reference data, and adds nothing', async () => {
      const { cookie, id } = await newItinerary();

      const res = await addDay(cookie, id, { cityId: 'atlantis' }, 400);

      expect(res.body.details).toEqual([
        { field: 'cityId', messages: [expect.stringContaining('atlantis')] },
      ]);
      expect((await itineraries.findById(id).lean())?.days).toHaveLength(0);
    });

    it.each([
      ['a missing city', {}],
      ['an empty city', { cityId: '' }],
      ['notes that are not text', { cityId: 'cairo', notes: 5 }],
      ['an unknown field', { cityId: 'cairo', date: '2026-12-30' }],
    ])('rejects %s with 400', async (_label, body) => {
      const { cookie, id } = await newItinerary();
      const res = await addDay(cookie, id, body, 400);
      expect(res.body.message).toBe('Validation failed');
    });

    it(`allows ${MAX_ITINERARY_DAYS} days and rejects the next one`, async () => {
      const { cookie, id } = await newItinerary();
      await itineraries.updateOne(
        { _id: id },
        {
          $set: {
            days: Array.from({ length: MAX_ITINERARY_DAYS - 1 }, () => ({
              cityId: 'cairo',
            })),
          },
        },
      );

      const sixtieth = await addDay(cookie, id, { cityId: 'dubai' });
      expect(sixtieth.body.dayCount).toBe(MAX_ITINERARY_DAYS);
      expect(sixtieth.body.endDate).toBe('2027-02-27');

      const res = await addDay(cookie, id, { cityId: 'dubai' }, 400);
      expect(res.body.message).toBe(
        `An itinerary can have at most ${MAX_ITINERARY_DAYS} days`,
      );
      expect((await itineraries.findById(id).lean())?.days).toHaveLength(
        MAX_ITINERARY_DAYS,
      );
    });

    it('keeps the limit when many days are added at the same moment', async () => {
      const { cookie, id } = await newItinerary();
      await itineraries.updateOne(
        { _id: id },
        {
          $set: {
            days: Array.from({ length: MAX_ITINERARY_DAYS - 2 }, () => ({
              cityId: 'cairo',
            })),
          },
        },
      );

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          ctx
            .http()
            .post(`${BASE}/${id}/days`)
            .set('Cookie', cookie)
            .send({ cityId: 'dubai' }),
        ),
      );

      expect(results.filter((r) => r.status === 201)).toHaveLength(2);
      expect(results.filter((r) => r.status === 400)).toHaveLength(3);
      expect((await itineraries.findById(id).lean())?.days).toHaveLength(
        MAX_ITINERARY_DAYS,
      );
    });

    it('moves the itinerary to the top of the owner’s list (ITN-03)', async () => {
      const { cookie, id } = await newItinerary();
      await ctx
        .http()
        .post(BASE)
        .set('Cookie', cookie)
        .send({ title: 'Newer', countryCodes: ['EG'], startDate: '2026-12-01' })
        .expect(201);

      await addDay(cookie, id, { cityId: 'cairo' });

      const list = await ctx.http().get(BASE).set('Cookie', cookie).expect(200);
      expect(list.body.data[0].id).toBe(id);
    });

    it('returns 501 while the city lookup is not integrated (Member 6)', async () => {
      const { cookie, id } = await newItinerary();
      ctx.itineraryFakes.reference.findCity.mockImplementationOnce(
        referenceLookupNotIntegrated.findCity,
      );
      await addDay(cookie, id, { cityId: 'cairo' }, 501);
    });

    it("is 403 for another user's itinerary and 404 for an unknown one", async () => {
      const { id } = await newItinerary();
      const other = await newUser();

      await addDay(other.cookie, id, { cityId: 'cairo' }, 403);
      await addDay(
        other.cookie,
        new Types.ObjectId().toString(),
        { cityId: 'cairo' },
        404,
      );
      const admin = await loginAdmin(ctx);
      await addDay(admin, id, { cityId: 'cairo' }, 403);
    });

    it('requires a login (401)', async () => {
      const { id } = await newItinerary();
      await ctx
        .http()
        .post(`${BASE}/${id}/days`)
        .send({ cityId: 'cairo' })
        .expect(401);
    });
  });

  describe('city groups (ITN-09)', () => {
    it('groups consecutive days in the same city, also in GET /:id', async () => {
      const { cookie, id } = await newItinerary();
      await addDays(cookie, id, ['cairo', 'cairo', 'dubai', 'cairo']);

      const res = await ctx
        .http()
        .get(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .expect(200);

      const days = res.body.days as DayView[];
      expect(res.body.groups).toEqual([
        {
          groupNumber: 1,
          cityId: 'cairo',
          firstDayNumber: 1,
          lastDayNumber: 2,
          startDate: '2026-12-30',
          endDate: '2026-12-31',
          dayCount: 2,
          dayIds: [days[0].id, days[1].id],
        },
        {
          groupNumber: 2,
          cityId: 'dubai',
          firstDayNumber: 3,
          lastDayNumber: 3,
          startDate: '2027-01-01',
          endDate: '2027-01-01',
          dayCount: 1,
          dayIds: [days[2].id],
        },
        {
          groupNumber: 3,
          cityId: 'cairo',
          firstDayNumber: 4,
          lastDayNumber: 4,
          startDate: '2027-01-02',
          endDate: '2027-01-02',
          dayCount: 1,
          dayIds: [days[3].id],
        },
      ]);
    });

    it('has no groups when there are no days', async () => {
      const { cookie, id } = await newItinerary();
      const res = await ctx
        .http()
        .get(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(res.body.groups).toEqual([]);
    });
  });

  describe('PATCH /:id/days/:dayId (ITN-05)', () => {
    it("edits a day's city and notes, and regroups", async () => {
      const { cookie, id } = await newItinerary();
      const before = await addDays(cookie, id, ['cairo', 'dubai', 'cairo']);
      const middle = before.days[1].id;

      const res = await ctx
        .http()
        .patch(`${BASE}/${id}/days/${middle}`)
        .set('Cookie', cookie)
        .send({ cityId: 'cairo', notes: 'Khan el-Khalili' })
        .expect(200);

      expect(res.body.days[1]).toMatchObject({
        id: middle,
        dayNumber: 2,
        cityId: 'cairo',
        notes: 'Khan el-Khalili',
      });
      expect(res.body.groups).toHaveLength(1);
      expect(res.body.groups[0].dayCount).toBe(3);
    });

    it('clears the notes with an empty string and keeps the city', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = (
        await addDay(cookie, id, { cityId: 'cairo', notes: 'Old note' })
      ).body as { days: DayView[] };

      const res = await ctx
        .http()
        .patch(`${BASE}/${id}/days/${days[0].id}`)
        .set('Cookie', cookie)
        .send({ notes: '' })
        .expect(200);

      expect(res.body.days[0]).toEqual({
        id: days[0].id,
        dayNumber: 1,
        date: '2026-12-30',
        cityId: 'cairo',
        activities: [],
        budgetEntries: [],
        transportCosts: [],
      });
    });

    it('rejects a city that is not in the reference data, and changes nothing', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo']);

      await ctx
        .http()
        .patch(`${BASE}/${id}/days/${days[0].id}`)
        .set('Cookie', cookie)
        .send({ cityId: 'atlantis' })
        .expect(400);

      const stored = await itineraries.findById(id).lean();
      expect(stored?.days[0].cityId).toBe('cairo');
    });

    it.each([
      ['an empty city', { cityId: '' }],
      ['a null city', { cityId: null }],
    ])('rejects %s with 400', async (_label, body) => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo']);

      await ctx
        .http()
        .patch(`${BASE}/${id}/days/${days[0].id}`)
        .set('Cookie', cookie)
        .send(body)
        .expect(400);
    });

    it('is 404 for an unknown day, 400 for a malformed one, 403 for another user', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo']);
      const other = await newUser();

      await ctx
        .http()
        .patch(`${BASE}/${id}/days/${new Types.ObjectId()}`)
        .set('Cookie', cookie)
        .send({ notes: 'x' })
        .expect(404);
      await ctx
        .http()
        .patch(`${BASE}/${id}/days/not-an-id`)
        .set('Cookie', cookie)
        .send({ notes: 'x' })
        .expect(400);
      await ctx
        .http()
        .patch(`${BASE}/${id}/days/${days[0].id}`)
        .set('Cookie', other.cookie)
        .send({ notes: 'x' })
        .expect(403);
    });
  });

  describe('DELETE /:id/days/:dayId (ITN-07)', () => {
    it('needs { confirm: true } and deletes nothing without it', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo', 'dubai']);

      for (const body of [undefined, { confirm: false }]) {
        const req = ctx
          .http()
          .delete(`${BASE}/${id}/days/${days[0].id}`)
          .set('Cookie', cookie);
        await (body === undefined ? req : req.send(body)).expect(400);
      }
      expect((await itineraries.findById(id).lean())?.days).toHaveLength(2);
    });

    it('renumbers the remaining days, recalculates dates and regroups', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo', 'dubai', 'cairo']);

      const res = await ctx
        .http()
        .delete(`${BASE}/${id}/days/${days[1].id}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(200);

      expect(summary(res.body.days)).toEqual([
        [1, '2026-12-30', 'cairo'],
        [2, '2026-12-31', 'cairo'],
      ]);
      expect(res.body.days.map((d: DayView) => d.id)).toEqual([
        days[0].id,
        days[2].id,
      ]);
      expect(res.body.groups).toHaveLength(1);
      expect(res.body.groups[0].dayCount).toBe(2);
      expect(res.body.endDate).toBe('2026-12-31');
    });

    it('can delete the last remaining day', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo']);

      const res = await ctx
        .http()
        .delete(`${BASE}/${id}/days/${days[0].id}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(200);

      expect(res.body).toMatchObject({
        dayCount: 0,
        days: [],
        groups: [],
        endDate: null,
      });
    });

    it('is 404 for an unknown day and 403 for another user', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo']);
      const other = await newUser();

      await ctx
        .http()
        .delete(`${BASE}/${id}/days/${new Types.ObjectId()}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(404);
      await ctx
        .http()
        .delete(`${BASE}/${id}/days/${days[0].id}`)
        .set('Cookie', other.cookie)
        .send({ confirm: true })
        .expect(403);
      expect((await itineraries.findById(id).lean())?.days).toHaveLength(1);
    });
  });

  describe('PATCH /:id/days/reorder (ITN-08)', () => {
    const reorder = (cookie: string, id: string, body: object, status = 200) =>
      ctx
        .http()
        .patch(`${BASE}/${id}/days/reorder`)
        .set('Cookie', cookie)
        .send(body)
        .expect(status);

    it('moves the last day to the front: renumbered, redated and regrouped', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo', 'cairo', 'dubai']);

      const res = await reorder(cookie, id, { dayId: days[2].id, position: 1 });

      expect(summary(res.body.days)).toEqual([
        [1, '2026-12-30', 'dubai'],
        [2, '2026-12-31', 'cairo'],
        [3, '2027-01-01', 'cairo'],
      ]);
      expect(res.body.days.map((d: DayView) => d.id)).toEqual([
        days[2].id,
        days[0].id,
        days[1].id,
      ]);
      expect(
        res.body.groups.map((g: GroupView) => [g.cityId, g.dayCount]),
      ).toEqual([
        ['dubai', 1],
        ['cairo', 2],
      ]);
    });

    it('moves a day backwards and keeps its notes', async () => {
      const { cookie, id } = await newItinerary();
      await addDay(cookie, id, { cityId: 'cairo', notes: 'First' });
      const { days } = await addDays(cookie, id, ['dubai', 'london']);

      const res = await reorder(cookie, id, { dayId: days[0].id, position: 3 });

      expect(summary(res.body.days)).toEqual([
        [1, '2026-12-30', 'dubai'],
        [2, '2026-12-31', 'london'],
        [3, '2027-01-01', 'cairo'],
      ]);
      expect(res.body.days[2].notes).toBe('First');
    });

    it('accepts the current position and changes nothing', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo', 'dubai']);

      const res = await reorder(cookie, id, { dayId: days[1].id, position: 2 });

      expect(res.body.days.map((d: DayView) => d.id)).toEqual(
        days.map((d) => d.id),
      );
    });

    it('rejects a position past the last day, with the field', async () => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo', 'dubai']);

      const res = await reorder(
        cookie,
        id,
        { dayId: days[0].id, position: 3 },
        400,
      );

      expect(res.body.details).toEqual([
        {
          field: 'position',
          messages: ['position must be between 1 and 2, the number of days'],
        },
      ]);
    });

    it.each([
      ['position 0', { position: 0 }],
      ['a decimal position', { position: 1.5 }],
      ['a position as text', { position: '1' }],
      ['a malformed day id', { dayId: 'not-an-id', position: 1 }],
    ])('rejects %s with 400', async (_label, body) => {
      const { cookie, id } = await newItinerary();
      const { days } = await addDays(cookie, id, ['cairo', 'dubai']);
      await reorder(cookie, id, { dayId: days[0].id, ...body }, 400);
    });

    it("is 404 for a day that is not in this itinerary, 403 for another user's", async () => {
      const first = await newItinerary();
      const second = await newItinerary();
      const { days: firstDays } = await addDays(first.cookie, first.id, [
        'cairo',
      ]);
      await addDays(second.cookie, second.id, ['dubai']);

      // A real day id, but from a different itinerary.
      await reorder(
        second.cookie,
        second.id,
        { dayId: firstDays[0].id, position: 1 },
        404,
      );
      await reorder(
        second.cookie,
        first.id,
        { dayId: firstDays[0].id, position: 1 },
        403,
      );
    });
  });
});
