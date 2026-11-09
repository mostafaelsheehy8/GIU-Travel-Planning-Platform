import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { referenceLookupNotIntegrated } from '../src/itineraries/itineraries.ports';
import { ItinerariesService } from '../src/itineraries/itineraries.service';
import { BudgetEntry } from '../src/itineraries/schemas/budget-entry.schema';
import { TransportCost } from '../src/itineraries/schemas/transport-cost.schema';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const ITINERARIES = '/api/itineraries';
const BUDGETS = '/api/budgets';
const TRANSPORT = '/api/transport-costs';

const ENTRY = { category: 'food', amount: 2500, currency: 'USD' };

interface Detail {
  field: string;
  messages: string[];
}
interface DayBody {
  id: string;
  dayNumber: number;
  cityId: string;
  budgetEntries: { id: string }[];
  transportCosts: { id: string }[];
}
const fieldsOf = (body: { details: Detail[] }) =>
  body.details.map((detail) => detail.field);

const NO_CATEGORIES = {
  food: 0,
  accommodation: 0,
  inCityTransport: 0,
  activities: 0,
  intercityTransport: 0,
};

describe('Itineraries: budgets and transport costs (ITN-14, ITN-16, ITN-09)', () => {
  let ctx: ItinerariesTestContext;
  let entries: Model<BudgetEntry>;
  let transport: Model<TransportCost>;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
    entries = ctx.app.get(getModelToken(BudgetEntry.name));
    transport = ctx.app.get(getModelToken(TransportCost.name));
  }, 120_000);

  afterAll(() => ctx.close());

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }

  /** A new user with an itinerary that has one day per city given. */
  async function newItinerary(cityIds: string[] = ['cairo', 'cairo', 'dubai']) {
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

  const addEntry = (
    cookie: string,
    id: string,
    dayId: string,
    body: object = ENTRY,
    status = 201,
  ) =>
    ctx
      .http()
      .post(`${ITINERARIES}/${id}/days/${dayId}/budgets`)
      .set('Cookie', cookie)
      .send(body)
      .expect(status);

  const flight = (dayId: string, fields: object = {}) => ({
    dayId,
    mode: 'flight',
    fromCityId: 'cairo',
    toCityId: 'dubai',
    amount: 30000,
    currency: 'USD',
    ...fields,
  });

  const addTransport = (
    cookie: string,
    id: string,
    body: object,
    status = 201,
  ) =>
    ctx
      .http()
      .post(`${ITINERARIES}/${id}/transport-costs`)
      .set('Cookie', cookie)
      .send(body)
      .expect(status);

  const getDetail = async (cookie: string, id: string) =>
    (
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}`)
        .set('Cookie', cookie)
        .expect(200)
    ).body as { days: DayBody[] };

  const getSummary = (cookie: string, id: string, status = 200) =>
    ctx
      .http()
      .get(`${ITINERARIES}/${id}/budget-summary`)
      .set('Cookie', cookie)
      .expect(status);

  // ---------------------------------------------------------------------------

  describe('POST /api/itineraries/:id/days/:dayId/budgets (ITN-14)', () => {
    it('adds a budget entry to the day', async () => {
      const { cookie, id, dayIds } = await newItinerary();

      const res = await addEntry(cookie, id, dayIds[0]);

      expect(res.body).toEqual({
        id: expect.any(String),
        itineraryId: id,
        dayId: dayIds[0],
        category: 'food',
        amount: 2500,
        currency: 'USD',
      });
    });

    it.each(['food', 'accommodation', 'in_city_transport', 'activities'])(
      'accepts the %s category',
      async (category) => {
        const { cookie, id, dayIds } = await newItinerary(['cairo']);
        await addEntry(cookie, id, dayIds[0], { ...ENTRY, category });
      },
    );

    it('allows several entries in the same category on one day, and an amount of 0', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);

      await addEntry(cookie, id, dayIds[0]);
      await addEntry(cookie, id, dayIds[0]);
      await addEntry(cookie, id, dayIds[0], { ...ENTRY, amount: 0 });

      expect(await entries.countDocuments({ itineraryId: id })).toBe(3);
    });

    it.each([
      ['a missing category', { amount: 1, currency: 'USD' }, 'category'],
      ['an unknown category', { ...ENTRY, category: 'shopping' }, 'category'],
      [
        'intercity transport as a category',
        { ...ENTRY, category: 'intercity_transport' },
        'category',
      ],
      ['an uppercase category', { ...ENTRY, category: 'FOOD' }, 'category'],
      ['a negative amount', { ...ENTRY, amount: -1 }, 'amount'],
      ['an amount with decimals', { ...ENTRY, amount: 25.5 }, 'amount'],
      ['an amount as text', { ...ENTRY, amount: '2500' }, 'amount'],
      ['a missing amount', { category: 'food', currency: 'USD' }, 'amount'],
      ['a missing currency', { category: 'food', amount: 1 }, 'currency'],
      ['an unknown field', { ...ENTRY, note: 'lunch' }, 'note'],
    ])('rejects %s with 400 and the field', async (_label, body, field) => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);

      const res = await addEntry(cookie, id, dayIds[0], body, 400);

      expect(res.body.message).toBe('Validation failed');
      expect(fieldsOf(res.body)).toContain(field);
      expect(await entries.countDocuments({ itineraryId: id })).toBe(0);
    });

    it('rejects a currency that is not supported, and adds nothing', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);

      const res = await addEntry(
        cookie,
        id,
        dayIds[0],
        { ...ENTRY, currency: 'XXX' },
        400,
      );

      expect(res.body.details).toEqual([
        { field: 'currency', messages: [expect.stringContaining('XXX')] },
      ]);
      expect(await entries.countDocuments({ itineraryId: id })).toBe(0);
    });

    it('is 404 for an unknown day or itinerary, 403 for another user or an admin, 401 without a login', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      const other = await newItinerary(['dubai']);
      const admin = await loginAdmin(ctx);
      const unknown = new Types.ObjectId().toString();

      await addEntry(cookie, id, unknown, ENTRY, 404);
      await addEntry(cookie, id, other.dayIds[0], ENTRY, 404);
      await addEntry(cookie, unknown, dayIds[0], ENTRY, 404);
      await addEntry(other.cookie, id, dayIds[0], ENTRY, 403);
      await addEntry(admin, id, dayIds[0], ENTRY, 403);
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days/${dayIds[0]}/budgets`)
        .send(ENTRY)
        .expect(401);
      expect(await entries.countDocuments({ itineraryId: id })).toBe(0);
    });
  });

  describe('PATCH and DELETE /api/budgets/:id (ITN-14)', () => {
    async function newEntry() {
      const itinerary = await newItinerary(['cairo', 'dubai']);
      const res = await addEntry(
        itinerary.cookie,
        itinerary.id,
        itinerary.dayIds[0],
      );
      return { ...itinerary, entry: res.body as { id: string } };
    }
    const patch = (cookie: string, id: string, body: object, status = 200) =>
      ctx
        .http()
        .patch(`${BUDGETS}/${id}`)
        .set('Cookie', cookie)
        .send(body)
        .expect(status);

    it('edits the category, amount and currency', async () => {
      const { cookie, entry } = await newEntry();

      const res = await patch(cookie, entry.id, {
        category: 'accommodation',
        amount: 90000,
        currency: 'EGP',
      });

      expect(res.body).toEqual({
        ...entry,
        category: 'accommodation',
        amount: 90000,
        currency: 'EGP',
      });
    });

    it('changes only the fields sent', async () => {
      const { cookie, entry } = await newEntry();
      const res = await patch(cookie, entry.id, { amount: 100 });
      expect(res.body).toEqual({ ...entry, amount: 100 });
    });

    it.each([
      ['a negative amount', { amount: -5 }, 'amount'],
      ['a null amount', { amount: null }, 'amount'],
      ['an unknown category', { category: 'fun' }, 'category'],
      ['a day change', { dayId: new Types.ObjectId() }, 'dayId'],
    ])('rejects %s with 400', async (_label, body, field) => {
      const { cookie, entry } = await newEntry();
      const res = await patch(cookie, entry.id, body, 400);
      expect(fieldsOf(res.body)).toContain(field);
    });

    it('rejects a currency that is not supported, and changes nothing', async () => {
      const { cookie, entry } = await newEntry();

      await patch(cookie, entry.id, { amount: 1, currency: 'XXX' }, 400);

      const stored = await entries.findById(entry.id).lean();
      expect(stored).toMatchObject({ amount: 2500, currency: 'USD' });
    });

    it('deletes the entry with no confirmation body', async () => {
      const { cookie, id, entry } = await newEntry();

      await ctx
        .http()
        .delete(`${BUDGETS}/${entry.id}`)
        .set('Cookie', cookie)
        .expect(204);

      expect((await getDetail(cookie, id)).days[0].budgetEntries).toEqual([]);
      await ctx
        .http()
        .delete(`${BUDGETS}/${entry.id}`)
        .set('Cookie', cookie)
        .expect(404);
    });

    it("is 403 for another user's entry, 404 for an unknown one, 400 for a malformed id, 401 without a login", async () => {
      const { cookie, entry } = await newEntry();
      const other = await newUser();

      await patch(other.cookie, entry.id, { amount: 1 }, 403);
      await ctx
        .http()
        .delete(`${BUDGETS}/${entry.id}`)
        .set('Cookie', other.cookie)
        .expect(403);
      await patch(cookie, new Types.ObjectId().toString(), { amount: 1 }, 404);
      await patch(cookie, 'not-an-id', { amount: 1 }, 400);
      await ctx
        .http()
        .patch(`${BUDGETS}/${entry.id}`)
        .send({ amount: 1 })
        .expect(401);
      expect((await entries.findById(entry.id).lean())?.amount).toBe(2500);
    });
  });

  // ---------------------------------------------------------------------------

  describe('POST /api/itineraries/:id/transport-costs (ITN-16)', () => {
    it('adds a transport cost with mode, cities, amount, currency and day', async () => {
      const { cookie, id, dayIds } = await newItinerary();

      const res = await addTransport(cookie, id, flight(dayIds[2]));

      expect(res.body).toEqual({
        id: expect.any(String),
        itineraryId: id,
        dayId: dayIds[2],
        mode: 'flight',
        fromCityId: 'cairo',
        toCityId: 'dubai',
        amount: 30000,
        currency: 'USD',
      });
    });

    it.each(['flight', 'train', 'bus', 'car', 'ferry', 'other'])(
      'accepts the %s mode',
      async (mode) => {
        const { cookie, id, dayIds } = await newItinerary(['cairo']);
        await addTransport(cookie, id, flight(dayIds[0], { mode }));
      },
    );

    it('accepts cities that are not cities of the itinerary’s days (team decision)', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      await addTransport(
        cookie,
        id,
        flight(dayIds[0], { fromCityId: 'london', toCityId: 'paris' }),
      );
    });

    it.each([
      ['an unknown mode', { mode: 'rocket' }, 'mode'],
      ['an uppercase mode', { mode: 'FLIGHT' }, 'mode'],
      ['a negative amount', { amount: -1 }, 'amount'],
      ['an amount with decimals', { amount: 1.5 }, 'amount'],
      ['an empty from-city', { fromCityId: '' }, 'fromCityId'],
      ['a malformed day id', { dayId: 'day-1' }, 'dayId'],
      ['an unknown field', { notes: 'x' }, 'notes'],
    ])('rejects %s with 400 and the field', async (_label, fields, field) => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);

      const res = await addTransport(
        cookie,
        id,
        flight(dayIds[0], fields),
        400,
      );

      expect(fieldsOf(res.body)).toContain(field);
      expect(await transport.countDocuments({ itineraryId: id })).toBe(0);
    });

    it.each([
      ['mode'],
      ['fromCityId'],
      ['toCityId'],
      ['amount'],
      ['currency'],
      ['dayId'],
    ])('rejects a missing %s', async (field) => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      const body: Record<string, unknown> = flight(dayIds[0]);
      delete body[field];

      const res = await addTransport(cookie, id, body, 400);

      expect(fieldsOf(res.body)).toContain(field);
    });

    it('rejects the same from-city and to-city', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);

      const res = await addTransport(
        cookie,
        id,
        flight(dayIds[0], { toCityId: 'cairo' }),
        400,
      );

      expect(res.body.details).toEqual([
        {
          field: 'toCityId',
          messages: ['toCityId must be different from fromCityId'],
        },
      ]);
    });

    it.each([
      ['fromCityId', { fromCityId: 'atlantis' }],
      ['toCityId', { toCityId: 'atlantis' }],
    ])(
      'rejects a %s that is not in the reference data',
      async (field, fields) => {
        const { cookie, id, dayIds } = await newItinerary(['cairo']);

        const res = await addTransport(
          cookie,
          id,
          flight(dayIds[0], fields),
          400,
        );

        expect(res.body.details).toEqual([
          { field, messages: [expect.stringContaining('atlantis')] },
        ]);
      },
    );

    it('rejects a currency that is not supported', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      const res = await addTransport(
        cookie,
        id,
        flight(dayIds[0], { currency: 'XXX' }),
        400,
      );
      expect(fieldsOf(res.body)).toEqual(['currency']);
    });

    it('rejects a day that is not in this itinerary, with the field', async () => {
      const { cookie, id } = await newItinerary(['cairo']);
      const other = await newItinerary(['dubai']);

      for (const dayId of [other.dayIds[0], new Types.ObjectId().toString()]) {
        const res = await addTransport(cookie, id, flight(dayId), 400);
        expect(res.body.details).toEqual([
          {
            field: 'dayId',
            messages: ['dayId must be a day of this itinerary'],
          },
        ]);
      }
      expect(await transport.countDocuments({ itineraryId: id })).toBe(0);
    });

    it('returns 501 while the city lookup is not integrated (Member 6)', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      ctx.itineraryFakes.reference.findCity.mockImplementationOnce(
        referenceLookupNotIntegrated.findCity,
      );
      await addTransport(cookie, id, flight(dayIds[0]), 501);
    });

    it('is 404 for an unknown itinerary, 403 for another user or an admin, 401 without a login', async () => {
      const { id, dayIds } = await newItinerary(['cairo']);
      const other = await newUser();
      const admin = await loginAdmin(ctx);

      await addTransport(
        other.cookie,
        new Types.ObjectId().toString(),
        flight(dayIds[0]),
        404,
      );
      await addTransport(other.cookie, id, flight(dayIds[0]), 403);
      await addTransport(admin, id, flight(dayIds[0]), 403);
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/transport-costs`)
        .send(flight(dayIds[0]))
        .expect(401);
    });
  });

  describe('PATCH and DELETE /api/transport-costs/:id (ITN-16)', () => {
    async function newTransport() {
      const itinerary = await newItinerary(['cairo', 'dubai']);
      const res = await addTransport(
        itinerary.cookie,
        itinerary.id,
        flight(itinerary.dayIds[0]),
      );
      return { ...itinerary, cost: res.body as { id: string } };
    }
    const patch = (cookie: string, id: string, body: object, status = 200) =>
      ctx
        .http()
        .patch(`${TRANSPORT}/${id}`)
        .set('Cookie', cookie)
        .send(body)
        .expect(status);

    it('edits the mode, cities, amount and currency', async () => {
      const { cookie, cost } = await newTransport();

      const res = await patch(cookie, cost.id, {
        mode: 'train',
        fromCityId: 'london',
        toCityId: 'paris',
        amount: 12000,
        currency: 'EUR',
      });

      expect(res.body).toEqual({
        ...cost,
        mode: 'train',
        fromCityId: 'london',
        toCityId: 'paris',
        amount: 12000,
        currency: 'EUR',
      });
    });

    it('moves the cost to another day of the same itinerary', async () => {
      const { cookie, id, dayIds, cost } = await newTransport();

      const res = await patch(cookie, cost.id, { dayId: dayIds[1] });

      expect(res.body).toEqual({ ...cost, dayId: dayIds[1] });
      const { days } = await getDetail(cookie, id);
      expect(days[0].transportCosts).toEqual([]);
      expect(days[1].transportCosts.map((c) => c.id)).toEqual([cost.id]);
    });

    it('rejects a day of another itinerary, and keeps the day', async () => {
      const { cookie, dayIds, cost } = await newTransport();
      const other = await newItinerary(['cairo']);

      const res = await patch(cookie, cost.id, { dayId: other.dayIds[0] }, 400);

      expect(fieldsOf(res.body)).toEqual(['dayId']);
      expect(String((await transport.findById(cost.id).lean())?.dayId)).toBe(
        dayIds[0],
      );
    });

    it('rejects a change that would make the two cities the same', async () => {
      const { cookie, cost } = await newTransport();

      // The stored cost is cairo -> dubai.
      const toSame = await patch(cookie, cost.id, { toCityId: 'cairo' }, 400);
      const fromSame = await patch(
        cookie,
        cost.id,
        { fromCityId: 'dubai' },
        400,
      );

      expect(fieldsOf(toSame.body)).toEqual(['toCityId']);
      expect(fieldsOf(fromSame.body)).toEqual(['toCityId']);
      // Swapping both at once is fine.
      await patch(cookie, cost.id, { fromCityId: 'dubai', toCityId: 'cairo' });
    });

    it.each([
      ['an unknown city', { toCityId: 'atlantis' }, 'toCityId'],
      ['an unsupported currency', { currency: 'XXX' }, 'currency'],
      ['an unknown mode', { mode: 'rocket' }, 'mode'],
      ['a negative amount', { amount: -1 }, 'amount'],
    ])(
      'rejects %s with 400, and changes nothing',
      async (_label, body, field) => {
        const { cookie, cost } = await newTransport();

        const res = await patch(cookie, cost.id, { amount: 1, ...body }, 400);

        expect(fieldsOf(res.body)).toContain(field);
        expect((await transport.findById(cost.id).lean())?.amount).toBe(30000);
      },
    );

    it('deletes the cost with no confirmation body', async () => {
      const { cookie, id, cost } = await newTransport();

      await ctx
        .http()
        .delete(`${TRANSPORT}/${cost.id}`)
        .set('Cookie', cookie)
        .expect(204);

      expect((await getDetail(cookie, id)).days[0].transportCosts).toEqual([]);
      await ctx
        .http()
        .delete(`${TRANSPORT}/${cost.id}`)
        .set('Cookie', cookie)
        .expect(404);
    });

    it("is 403 for another user's cost, 404 for an unknown one, 400 for a malformed id, 401 without a login", async () => {
      const { cookie, cost } = await newTransport();
      const other = await newUser();

      await patch(other.cookie, cost.id, { amount: 1 }, 403);
      await ctx
        .http()
        .delete(`${TRANSPORT}/${cost.id}`)
        .set('Cookie', other.cookie)
        .expect(403);
      await patch(cookie, new Types.ObjectId().toString(), { amount: 1 }, 404);
      await patch(cookie, 'not-an-id', { amount: 1 }, 400);
      await ctx
        .http()
        .patch(`${TRANSPORT}/${cost.id}`)
        .send({ amount: 1 })
        .expect(401);
      expect((await transport.findById(cost.id).lean())?.amount).toBe(30000);
    });
  });

  // ---------------------------------------------------------------------------

  describe('GET /api/itineraries/:id/budget-summary (ITN-14, ITN-09)', () => {
    it('totals entries, activity costs and transport costs by category, day and city group', async () => {
      // Days: 1 cairo, 2 cairo (one group), 3 dubai.
      const { cookie, id, dayIds } = await newItinerary();
      const [day1, day2, day3] = dayIds;
      await addEntry(cookie, id, day1, {
        category: 'food',
        amount: 2000,
        currency: 'USD',
      });
      await addEntry(cookie, id, day1, {
        category: 'food',
        amount: 500,
        currency: 'USD',
      });
      await addEntry(cookie, id, day1, {
        category: 'accommodation',
        amount: 10000,
        currency: 'USD',
      });
      await addEntry(cookie, id, day2, {
        category: 'in_city_transport',
        amount: 300,
        currency: 'EGP',
      });
      await addEntry(cookie, id, day3, {
        category: 'activities',
        amount: 1000,
        currency: 'USD',
      });
      const addActivity = (dayId: string, cost?: object) =>
        ctx
          .http()
          .post(`${ITINERARIES}/${id}/days/${dayId}/activities`)
          .set('Cookie', cookie)
          .send({ name: 'Visit', description: 'A visit', cost })
          .expect(201);
      await addActivity(day1, { amount: 1500, currency: 'USD' });
      await addActivity(day2);
      await addActivity(day3, { amount: 200, currency: 'EGP' });
      await addTransport(cookie, id, flight(day3));

      const { body } = await getSummary(cookie, id);

      expect(body.itineraryId).toBe(id);
      expect(
        body.days.map(
          (d: { dayNumber: number; date: string; cityId: string }) => [
            d.dayNumber,
            d.date,
            d.cityId,
          ],
        ),
      ).toEqual([
        [1, '2026-12-30', 'cairo'],
        [2, '2026-12-31', 'cairo'],
        [3, '2027-01-01', 'dubai'],
      ]);
      expect(body.days[0].budgetEntries).toHaveLength(3);
      expect(body.days[2].transportCosts).toHaveLength(1);
      expect(body.days[0].totals).toEqual([
        {
          currency: 'USD',
          byCategory: {
            ...NO_CATEGORIES,
            food: 2500,
            accommodation: 10000,
            activities: 1500,
          },
          total: 14000,
        },
      ]);
      expect(body.days[2].totals).toEqual([
        {
          currency: 'EGP',
          byCategory: { ...NO_CATEGORIES, activities: 200 },
          total: 200,
        },
        {
          currency: 'USD',
          byCategory: {
            ...NO_CATEGORIES,
            activities: 1000,
            intercityTransport: 30000,
          },
          total: 31000,
        },
      ]);
      expect(body.groups).toEqual([
        {
          groupNumber: 1,
          cityId: 'cairo',
          firstDayNumber: 1,
          lastDayNumber: 2,
          dayCount: 2,
          totals: [
            { currency: 'EGP', total: 300 },
            { currency: 'USD', total: 14000 },
          ],
        },
        {
          groupNumber: 2,
          cityId: 'dubai',
          firstDayNumber: 3,
          lastDayNumber: 3,
          dayCount: 1,
          totals: [
            { currency: 'EGP', total: 200 },
            { currency: 'USD', total: 31000 },
          ],
        },
      ]);
      expect(body.totals).toEqual([
        {
          currency: 'EGP',
          byCategory: {
            ...NO_CATEGORIES,
            inCityTransport: 300,
            activities: 200,
          },
          total: 500,
        },
        {
          currency: 'USD',
          byCategory: {
            food: 2500,
            accommodation: 10000,
            inCityTransport: 0,
            activities: 2500,
            intercityTransport: 30000,
          },
          total: 45000,
        },
      ]);
    });

    it('has empty totals for an itinerary with no budget, and no days at all for one with no days', async () => {
      const withDays = await newItinerary(['cairo']);
      const noDays = await newItinerary([]);

      const first = await getSummary(withDays.cookie, withDays.id);
      const second = await getSummary(noDays.cookie, noDays.id);

      expect(first.body.days).toHaveLength(1);
      expect(first.body.days[0].totals).toEqual([]);
      expect(first.body.totals).toEqual([]);
      expect(second.body).toEqual({
        itineraryId: noDays.id,
        days: [],
        groups: [],
        totals: [],
      });
    });

    it('recalculates after an entry is edited or deleted', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      const first = (await addEntry(cookie, id, dayIds[0])).body;
      const second = (await addEntry(cookie, id, dayIds[0])).body;

      await ctx
        .http()
        .patch(`${BUDGETS}/${first.id}`)
        .set('Cookie', cookie)
        .send({ amount: 100 })
        .expect(200);
      await ctx
        .http()
        .delete(`${BUDGETS}/${second.id}`)
        .set('Cookie', cookie)
        .expect(204);

      const { body } = await getSummary(cookie, id);
      expect(body.totals).toEqual([
        {
          currency: 'USD',
          byCategory: { ...NO_CATEGORIES, food: 100 },
          total: 100,
        },
      ]);
    });

    it('regroups the subtotals when a day is moved (ITN-08)', async () => {
      // cairo, cairo, dubai -> move day 3 to position 2 -> cairo, dubai, cairo.
      const { cookie, id, dayIds } = await newItinerary();
      await addEntry(cookie, id, dayIds[0], { ...ENTRY, amount: 100 });
      await addEntry(cookie, id, dayIds[1], { ...ENTRY, amount: 200 });
      await addEntry(cookie, id, dayIds[2], { ...ENTRY, amount: 400 });

      await ctx
        .http()
        .patch(`${ITINERARIES}/${id}/days/reorder`)
        .set('Cookie', cookie)
        .send({ dayId: dayIds[2], position: 2 })
        .expect(200);

      const { body } = await getSummary(cookie, id);
      expect(
        body.groups.map(
          (g: { cityId: string; totals: { total: number }[] }) => [
            g.cityId,
            g.totals[0].total,
          ],
        ),
      ).toEqual([
        ['cairo', 100],
        ['dubai', 400],
        ['cairo', 200],
      ]);
      expect(body.totals[0].total).toBe(700);
    });

    it('is 403 for another user and an admin, 404 for an unknown itinerary, 401 without a login', async () => {
      const { cookie, id } = await newItinerary(['cairo']);
      const other = await newUser();
      const admin = await loginAdmin(ctx);

      await getSummary(other.cookie, id, 403);
      await getSummary(admin, id, 403);
      await getSummary(cookie, new Types.ObjectId().toString(), 404);
      await getSummary(cookie, 'not-an-id', 400);
      await ctx.http().get(`${ITINERARIES}/${id}/budget-summary`).expect(401);
    });
  });

  // ---------------------------------------------------------------------------

  describe('in the itinerary detail, and with day and itinerary changes', () => {
    it('lists each day’s budget entries and transport costs in the detail, in the order added', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo', 'dubai']);
      const first = (await addEntry(cookie, id, dayIds[0])).body;
      const second = (
        await addEntry(cookie, id, dayIds[0], {
          ...ENTRY,
          category: 'accommodation',
        })
      ).body;
      const cost = (await addTransport(cookie, id, flight(dayIds[1]))).body;

      const { days } = await getDetail(cookie, id);

      expect(days[0].budgetEntries).toEqual([first, second]);
      expect(days[0].transportCosts).toEqual([]);
      expect(days[1].budgetEntries).toEqual([]);
      expect(days[1].transportCosts).toEqual([cost]);
    });

    it('moves the itinerary to the top of the owner’s list on a budget change (ITN-03)', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      await ctx
        .http()
        .post(ITINERARIES)
        .set('Cookie', cookie)
        .send({ title: 'Newer', countryCodes: ['EG'], startDate: '2026-12-01' })
        .expect(201);

      await addEntry(cookie, id, dayIds[0]);

      const list = await ctx
        .http()
        .get(ITINERARIES)
        .set('Cookie', cookie)
        .expect(200);
      expect(list.body.data[0].id).toBe(id);
    });

    it('deleting a day deletes its entries and transport costs, and the totals drop (ITN-07)', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo', 'dubai']);
      await addEntry(cookie, id, dayIds[0], { ...ENTRY, amount: 100 });
      await addTransport(cookie, id, flight(dayIds[0]));
      await addEntry(cookie, id, dayIds[1], { ...ENTRY, amount: 400 });

      await ctx
        .http()
        .delete(`${ITINERARIES}/${id}/days/${dayIds[0]}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(200);

      expect(await entries.countDocuments({ itineraryId: id })).toBe(1);
      expect(await transport.countDocuments({ itineraryId: id })).toBe(0);
      const { body } = await getSummary(cookie, id);
      expect(body.days).toHaveLength(1);
      expect(body.totals).toEqual([
        {
          currency: 'USD',
          byCategory: { ...NO_CATEGORIES, food: 400 },
          total: 400,
        },
      ]);
    });

    it('deleting an itinerary deletes all its entries and transport costs, and nobody else’s', async () => {
      const first = await newItinerary(['cairo']);
      const second = await newItinerary(['cairo']);
      await addEntry(first.cookie, first.id, first.dayIds[0]);
      await addTransport(first.cookie, first.id, flight(first.dayIds[0]));
      await addEntry(second.cookie, second.id, second.dayIds[0]);
      await addTransport(second.cookie, second.id, flight(second.dayIds[0]));

      await ctx
        .http()
        .delete(`${ITINERARIES}/${first.id}`)
        .set('Cookie', first.cookie)
        .send({ confirm: true })
        .expect(204);

      expect(await entries.countDocuments({ itineraryId: first.id })).toBe(0);
      expect(await transport.countDocuments({ itineraryId: first.id })).toBe(0);
      expect(await entries.countDocuments({ itineraryId: second.id })).toBe(1);
      expect(await transport.countDocuments({ itineraryId: second.id })).toBe(
        1,
      );
    });

    it('an admin delete (GEN-10, Member 8) also deletes them', async () => {
      const { cookie, id, dayIds } = await newItinerary(['cairo']);
      await addEntry(cookie, id, dayIds[0]);
      await addTransport(cookie, id, flight(dayIds[0]));

      await ctx.app.get(ItinerariesService).delete(id);

      expect(await entries.countDocuments({ itineraryId: id })).toBe(0);
      expect(await transport.countDocuments({ itineraryId: id })).toBe(0);
    });
  });
});
