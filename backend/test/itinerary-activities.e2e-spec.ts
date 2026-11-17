import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ItinerariesService } from '../src/itineraries/itineraries.service';
import { Activity } from '../src/itineraries/schemas/activity.schema';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const ITINERARIES = '/api/itineraries';
const ACTIVITIES = '/api/activities';
const VALID = {
  name: 'Giza Pyramids',
  description: 'Guided tour of the pyramids and the Sphinx',
};

interface ActivityBody {
  id: string;
  itineraryId: string;
  dayId: string;
  name: string;
  description: string;
  time: string | null;
  cost: { amount: number; currency: string } | null;
}
interface DayBody {
  id: string;
  dayNumber: number;
  cityId: string;
  activities: ActivityBody[];
}

describe('Itineraries: activities (ITN-10)', () => {
  let ctx: ItinerariesTestContext;
  let activities: Model<Activity>;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
    activities = ctx.app.get(getModelToken(Activity.name));
  }, 120_000);

  afterAll(() => ctx.close());

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }

  /** A new user with an itinerary that has one day per city given. */
  async function newItinerary(cityIds: string[] = ['cairo', 'dubai']) {
    const { cookie } = await newUser();
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', cookie)
      .send({
        title: 'Winter trip',
        countryCodes: ['EG'],
        startDate: '2026-12-30',
      })
      .expect(201);
    const id = created.body.id as string;
    let days: DayBody[] = [];
    for (const cityId of cityIds) {
      const res = await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days`)
        .set('Cookie', cookie)
        .send({ cityId })
        .expect(201);
      days = res.body.days;
    }
    return { cookie, id, dayIds: days.map((day) => day.id) };
  }

  const addActivity = (
    cookie: string,
    id: string,
    dayId: string,
    body: object = VALID,
    status = 201,
  ) =>
    ctx
      .http()
      .post(`${ITINERARIES}/${id}/days/${dayId}/activities`)
      .set('Cookie', cookie)
      .send(body)
      .expect(status);

  const getDays = async (cookie: string, id: string): Promise<DayBody[]> =>
    (
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}`)
        .set('Cookie', cookie)
        .expect(200)
    ).body.days;

  const fieldsOf = (body: { details: { field: string }[] }) =>
    body.details.map((detail) => detail.field);

  describe('POST /api/itineraries/:id/days/:dayId/activities', () => {
    it('adds an activity with only a name and description', async () => {
      const { cookie, id, dayIds } = await newItinerary();

      const res = await addActivity(cookie, id, dayIds[0], {
        name: '  Giza Pyramids  ',
        description: '  Guided tour  ',
      });

      expect(res.body).toEqual({
        id: expect.any(String),
        itineraryId: id,
        dayId: dayIds[0],
        name: 'Giza Pyramids',
        description: 'Guided tour',
        time: null,
        cost: null,
        images: [],
      });
    });

    it('adds an activity with a time and a cost, shown under its day', async () => {
      const { cookie, id, dayIds } = await newItinerary();

      const res = await addActivity(cookie, id, dayIds[1], {
        ...VALID,
        time: '09:30',
        cost: { amount: 1500, currency: 'USD' },
      });

      expect(res.body).toMatchObject({
        time: '09:30',
        cost: { amount: 1500, currency: 'USD' },
      });
      const days = await getDays(cookie, id);
      expect(days[0].activities).toEqual([]);
      expect(days[1].activities).toEqual([res.body]);
    });

    it('accepts a free activity (cost 0) and a currency with no minor unit', async () => {
      const { cookie, id, dayIds } = await newItinerary();
      await addActivity(cookie, id, dayIds[0], {
        ...VALID,
        cost: { amount: 0, currency: 'EGP' },
      });
      await addActivity(cookie, id, dayIds[0], {
        ...VALID,
        cost: { amount: 3000, currency: 'JPY' },
      });
    });

    it('lists a day’s activities by time, with untimed ones last', async () => {
      const { cookie, id, dayIds } = await newItinerary();
      const add = (name: string, time?: string) =>
        addActivity(cookie, id, dayIds[0], { ...VALID, name, time });
      await add('No time');
      await add('Afternoon', '14:00');
      await add('Morning', '09:30');

      const days = await getDays(cookie, id);

      expect(days[0].activities.map((a) => a.name)).toEqual([
        'Morning',
        'Afternoon',
        'No time',
      ]);
    });

    it.each([
      ['a missing name', { description: 'x' }, 'name'],
      ['a blank name', { ...VALID, name: '   ' }, 'name'],
      ['a missing description', { name: 'x' }, 'description'],
      ['a blank description', { ...VALID, description: '' }, 'description'],
      ['an hour past 23', { ...VALID, time: '24:00' }, 'time'],
      ['a time without two-digit hours', { ...VALID, time: '9:30' }, 'time'],
      ['a time with seconds', { ...VALID, time: '09:30:00' }, 'time'],
      [
        'a negative cost',
        { ...VALID, cost: { amount: -1, currency: 'USD' } },
        'cost.amount',
      ],
      [
        'a cost with decimals',
        { ...VALID, cost: { amount: 15.5, currency: 'USD' } },
        'cost.amount',
      ],
      [
        'a cost as text',
        { ...VALID, cost: { amount: '1500', currency: 'USD' } },
        'cost.amount',
      ],
      [
        'a cost with no currency',
        { ...VALID, cost: { amount: 1 } },
        'cost.currency',
      ],
      ['a cost that is not an object', { ...VALID, cost: 1500 }, 'cost'],
      [
        'an unknown field in the cost',
        { ...VALID, cost: { amount: 1, currency: 'USD', rate: 2 } },
        'cost.rate',
      ],
      ['an unknown field', { ...VALID, images: [] }, 'images'],
    ])('rejects %s with 400 and the field', async (_label, body, field) => {
      const { cookie, id, dayIds } = await newItinerary();

      const res = await addActivity(cookie, id, dayIds[0], body, 400);

      expect(res.body.message).toBe('Validation failed');
      expect(fieldsOf(res.body)).toContain(field);
      expect(await activities.countDocuments({ itineraryId: id })).toBe(0);
    });

    it('rejects a currency that is not supported, and adds nothing', async () => {
      const { cookie, id, dayIds } = await newItinerary();

      const res = await addActivity(
        cookie,
        id,
        dayIds[0],
        { ...VALID, cost: { amount: 100, currency: 'XXX' } },
        400,
      );

      expect(res.body.details).toEqual([
        {
          field: 'cost.currency',
          messages: [expect.stringContaining('XXX')],
        },
      ]);
      expect(await activities.countDocuments({ itineraryId: id })).toBe(0);
    });

    it('moves the itinerary to the top of the owner’s list (ITN-03)', async () => {
      const { cookie, id, dayIds } = await newItinerary();
      await ctx
        .http()
        .post(ITINERARIES)
        .set('Cookie', cookie)
        .send({ title: 'Newer', countryCodes: ['EG'], startDate: '2026-12-01' })
        .expect(201);

      await addActivity(cookie, id, dayIds[0]);

      const list = await ctx
        .http()
        .get(ITINERARIES)
        .set('Cookie', cookie)
        .expect(200);
      expect(list.body.data[0].id).toBe(id);
    });

    it('is 404 for an unknown day, a day of another itinerary, or an unknown itinerary', async () => {
      const first = await newItinerary();
      const second = await newItinerary();
      const unknown = new Types.ObjectId().toString();

      await addActivity(first.cookie, first.id, unknown, VALID, 404);
      await addActivity(first.cookie, first.id, second.dayIds[0], VALID, 404);
      await addActivity(first.cookie, unknown, first.dayIds[0], VALID, 404);
      await addActivity(first.cookie, first.id, 'not-an-id', VALID, 400);
    });

    it("is 403 on another user's itinerary, for users and admins", async () => {
      const { id, dayIds } = await newItinerary();
      const other = await newUser();
      const admin = await loginAdmin(ctx);

      await addActivity(other.cookie, id, dayIds[0], VALID, 403);
      await addActivity(admin, id, dayIds[0], VALID, 403);
      expect(await activities.countDocuments({ itineraryId: id })).toBe(0);
    });

    it('requires a login (401)', async () => {
      const { id, dayIds } = await newItinerary();
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days/${dayIds[0]}/activities`)
        .send(VALID)
        .expect(401);
    });
  });

  describe('PATCH /api/activities/:id', () => {
    const patch = (cookie: string, id: string, body: object, status = 200) =>
      ctx
        .http()
        .patch(`${ACTIVITIES}/${id}`)
        .set('Cookie', cookie)
        .send(body)
        .expect(status);

    async function newActivity(body: object = VALID) {
      const itinerary = await newItinerary();
      const res = await addActivity(
        itinerary.cookie,
        itinerary.id,
        itinerary.dayIds[0],
        body,
      );
      return { ...itinerary, activity: res.body as ActivityBody };
    }

    it('edits the name, description, time and cost', async () => {
      const { cookie, activity } = await newActivity();

      const res = await patch(cookie, activity.id, {
        name: 'Egyptian Museum',
        description: 'Tahrir Square',
        time: '14:00',
        cost: { amount: 45000, currency: 'EGP' },
      });

      expect(res.body).toEqual({
        ...activity,
        name: 'Egyptian Museum',
        description: 'Tahrir Square',
        time: '14:00',
        cost: { amount: 45000, currency: 'EGP' },
      });
    });

    it('changes only the fields sent', async () => {
      const { cookie, activity } = await newActivity({
        ...VALID,
        time: '09:30',
        cost: { amount: 1500, currency: 'USD' },
      });

      const res = await patch(cookie, activity.id, { name: 'Renamed' });

      expect(res.body).toEqual({ ...activity, name: 'Renamed' });
    });

    it('removes the time and the cost when they are sent as null', async () => {
      const { cookie, id, activity } = await newActivity({
        ...VALID,
        time: '09:30',
        cost: { amount: 1500, currency: 'USD' },
      });

      const res = await patch(cookie, activity.id, { time: null, cost: null });

      expect(res.body).toEqual({ ...activity, time: null, cost: null });
      const days = await getDays(cookie, id);
      expect(days[0].activities[0]).toMatchObject({ time: null, cost: null });
    });

    it.each([
      ['a null name', { name: null }, 'name'],
      ['a blank description', { description: ' ' }, 'description'],
      ['a bad time', { time: 'noon' }, 'time'],
      [
        'a negative cost',
        { cost: { amount: -5, currency: 'USD' } },
        'cost.amount',
      ],
      ['a day change', { dayId: new Types.ObjectId() }, 'dayId'],
    ])('rejects %s with 400', async (_label, body, field) => {
      const { cookie, activity } = await newActivity();
      const res = await patch(cookie, activity.id, body, 400);
      expect(fieldsOf(res.body)).toContain(field);
    });

    it('rejects a currency that is not supported, and changes nothing', async () => {
      const { cookie, activity } = await newActivity({
        ...VALID,
        cost: { amount: 1500, currency: 'USD' },
      });

      await patch(
        cookie,
        activity.id,
        { name: 'Changed', cost: { amount: 1, currency: 'XXX' } },
        400,
      );

      const stored = await activities.findById(activity.id).lean();
      expect(stored?.name).toBe(VALID.name);
      expect(stored?.cost).toMatchObject({ amount: 1500, currency: 'USD' });
    });

    it("is 403 for another user's activity, 404 for an unknown one, 400 for a malformed id", async () => {
      const { cookie, activity } = await newActivity();
      const other = await newUser();

      await patch(other.cookie, activity.id, { name: 'Hacked' }, 403);
      await patch(cookie, new Types.ObjectId().toString(), { name: 'x' }, 404);
      await patch(cookie, 'not-an-id', { name: 'x' }, 400);
      await ctx
        .http()
        .patch(`${ACTIVITIES}/${activity.id}`)
        .send({ name: 'x' })
        .expect(401);
      expect((await activities.findById(activity.id).lean())?.name).toBe(
        VALID.name,
      );
    });
  });

  describe('DELETE /api/activities/:id', () => {
    it('deletes the activity; it leaves the itinerary detail', async () => {
      const { cookie, id, dayIds } = await newItinerary();
      const kept = (await addActivity(cookie, id, dayIds[0])).body;
      const removed = (await addActivity(cookie, id, dayIds[0])).body;

      await ctx
        .http()
        .delete(`${ACTIVITIES}/${removed.id}`)
        .set('Cookie', cookie)
        .expect(204);

      const days = await getDays(cookie, id);
      expect(days[0].activities.map((a) => a.id)).toEqual([kept.id]);
      await ctx
        .http()
        .delete(`${ACTIVITIES}/${removed.id}`)
        .set('Cookie', cookie)
        .expect(404);
    });

    it("is 403 for another user's activity and keeps it", async () => {
      const { cookie, id, dayIds } = await newItinerary();
      const activity = (await addActivity(cookie, id, dayIds[0])).body;
      const other = await newUser();

      await ctx
        .http()
        .delete(`${ACTIVITIES}/${activity.id}`)
        .set('Cookie', other.cookie)
        .expect(403);
      await ctx.http().delete(`${ACTIVITIES}/${activity.id}`).expect(401);
      expect(await activities.exists({ _id: activity.id })).not.toBeNull();
    });
  });

  describe('with day and itinerary changes (ITN-07, ITN-08)', () => {
    it('deleting a day deletes its activities and keeps the other days’', async () => {
      const { cookie, id, dayIds } = await newItinerary();
      await addActivity(cookie, id, dayIds[0]);
      await addActivity(cookie, id, dayIds[0]);
      const other = (await addActivity(cookie, id, dayIds[1])).body;

      const res = await ctx
        .http()
        .delete(`${ITINERARIES}/${id}/days/${dayIds[0]}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(200);

      expect(res.body.days).toHaveLength(1);
      expect(
        res.body.days[0].activities.map((a: ActivityBody) => a.id),
      ).toEqual([other.id]);
      expect(await activities.countDocuments({ itineraryId: id })).toBe(1);
    });

    it('deleting an itinerary deletes all its activities, and nobody else’s', async () => {
      const first = await newItinerary();
      const second = await newItinerary();
      await addActivity(first.cookie, first.id, first.dayIds[0]);
      await addActivity(first.cookie, first.id, first.dayIds[1]);
      await addActivity(second.cookie, second.id, second.dayIds[0]);

      await ctx
        .http()
        .delete(`${ITINERARIES}/${first.id}`)
        .set('Cookie', first.cookie)
        .send({ confirm: true })
        .expect(204);

      expect(await activities.countDocuments({ itineraryId: first.id })).toBe(
        0,
      );
      expect(await activities.countDocuments({ itineraryId: second.id })).toBe(
        1,
      );
    });

    it('an admin delete (GEN-10, Member 8) also deletes the activities', async () => {
      const { cookie, id, dayIds } = await newItinerary();
      await addActivity(cookie, id, dayIds[0]);

      await ctx.app.get(ItinerariesService).delete(id);

      expect(await activities.countDocuments({ itineraryId: id })).toBe(0);
    });

    it('moving a day keeps its activities with it', async () => {
      const { cookie, id, dayIds } = await newItinerary();
      const activity = (await addActivity(cookie, id, dayIds[0])).body;

      const res = await ctx
        .http()
        .patch(`${ITINERARIES}/${id}/days/reorder`)
        .set('Cookie', cookie)
        .send({ dayId: dayIds[0], position: 2 })
        .expect(200);

      const days = res.body.days as DayBody[];
      expect(days.map((day) => [day.dayNumber, day.cityId])).toEqual([
        [1, 'dubai'],
        [2, 'cairo'],
      ]);
      expect(days[0].activities).toEqual([]);
      expect(days[1].activities.map((a) => a.id)).toEqual([activity.id]);
    });
  });
});
