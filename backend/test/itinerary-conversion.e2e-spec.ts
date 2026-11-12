import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { todayInPlatformZone } from '../src/common/time';
import {
  FX_RETRY_AFTER_MS,
  FxRatesService,
} from '../src/itineraries/fx/fx-rates.service';
import { ExchangeRate } from '../src/itineraries/schemas/exchange-rate.schema';
import { login, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
  TEST_RATES,
} from './itineraries/context';

const ITINERARIES = '/api/itineraries';
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * ITN-18. The exchange-rate API is a fake (see itineraries/context.ts) with
 * round rates: 1 USD = 50 EGP = 0.8 EUR = 150 JPY. The standard budget below
 * is 25.00 USD of food and 100.00 EGP of accommodation, so:
 *   in USD: 2500 + 200      = 2700
 *   in EUR: 2000 + 160      = 2160
 *   in EGP: 125000 + 10000  = 135000
 *   in JPY: 3750 + 300      = 4050
 */
describe('Itineraries: currency conversion (ITN-18)', () => {
  let ctx: ItinerariesTestContext;
  let fx: FxRatesService;
  let stored: Model<ExchangeRate>;
  /** The time the server believes it is; each test gets its own day. */
  let now = new Date('2026-11-10T10:00:00.000Z');

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
    fx = ctx.app.get(FxRatesService);
    stored = ctx.app.get(getModelToken(ExchangeRate.name));
    fx.clock = () => now;
  }, 120_000);

  afterAll(() => ctx.close());

  beforeEach(async () => {
    // A new day and an empty cache: no test sees another's rates, and a wait
    // started by one test's failed fetch has long passed.
    now = new Date(now.getTime() + DAY_MS);
    await stored.deleteMany({});
    ctx.itineraryFakes.fx.fetchLatest.mockReset();
    ctx.itineraryFakes.fx.fetchLatest.mockResolvedValue({
      rates: { ...TEST_RATES },
    });
  });

  const apiIsDown = () =>
    ctx.itineraryFakes.fx.fetchLatest.mockRejectedValue(
      new Error('FXRatesAPI answered HTTP 500'),
    );
  const fetchCount = () => ctx.itineraryFakes.fx.fetchLatest.mock.calls.length;

  async function newUser(preferredCurrency?: string) {
    const { email } = await registerUser(ctx);
    const cookie = await login(ctx, email);
    if (preferredCurrency) {
      await ctx
        .http()
        .patch('/api/users/me')
        .set('Cookie', cookie)
        .send({ preferredCurrency })
        .expect(200);
    }
    return cookie;
  }

  /** An itinerary with one Cairo day. */
  async function newItinerary(cookie: string) {
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', cookie)
      .send({ title: 'Trip', countryCodes: ['EG'], startDate: '2026-12-30' })
      .expect(201);
    const id = created.body.id as string;
    const withDay = await ctx
      .http()
      .post(`${ITINERARIES}/${id}/days`)
      .set('Cookie', cookie)
      .send({ cityId: 'cairo' })
      .expect(201);
    return { id, dayId: withDay.body.days[0].id as string };
  }

  const addEntry = (
    cookie: string,
    id: string,
    dayId: string,
    category: string,
    amount: number,
    currency: string,
  ) =>
    ctx
      .http()
      .post(`${ITINERARIES}/${id}/days/${dayId}/budgets`)
      .set('Cookie', cookie)
      .send({ category, amount, currency })
      .expect(201);

  /** 25.00 USD of food and 100.00 EGP of accommodation on one day. */
  async function standardBudget(preferredCurrency?: string) {
    const cookie = await newUser(preferredCurrency);
    const { id, dayId } = await newItinerary(cookie);
    await addEntry(cookie, id, dayId, 'food', 2500, 'USD');
    await addEntry(cookie, id, dayId, 'accommodation', 10000, 'EGP');
    return { cookie, id, dayId };
  }

  const getSummary = (cookie: string, id: string, query = '', status = 200) =>
    ctx
      .http()
      .get(`${ITINERARIES}/${id}/budget-summary${query}`)
      .set('Cookie', cookie)
      .expect(status);

  describe('the display currency', () => {
    it('is USD for a user with no preferred currency', async () => {
      const { cookie, id } = await standardBudget();

      const { body } = await getSummary(cookie, id);

      expect(body.converted).toEqual({
        currency: 'USD',
        rateDate: todayInPlatformZone(now),
        byCategory: {
          food: 2500,
          accommodation: 200,
          inCityTransport: 0,
          activities: 0,
          intercityTransport: 0,
        },
        total: 2700,
      });
    });

    it("is the user's preferred currency (ACC-09)", async () => {
      const { cookie, id } = await standardBudget('EUR');

      const { body } = await getSummary(cookie, id);

      expect(body.converted).toMatchObject({ currency: 'EUR', total: 2160 });
      expect(body.converted.byCategory).toMatchObject({
        food: 2000,
        accommodation: 160,
      });
    });

    it('is ?currency= when given, over the preferred currency', async () => {
      const { cookie, id } = await standardBudget('EUR');

      const { body } = await getSummary(cookie, id, '?currency=EGP');

      expect(body.converted).toMatchObject({ currency: 'EGP', total: 135000 });
    });

    it('can be a currency with no smaller unit', async () => {
      const { cookie, id } = await standardBudget();

      const { body } = await getSummary(cookie, id, '?currency=JPY');

      expect(body.converted).toMatchObject({ currency: 'JPY', total: 4050 });
    });

    it.each(['XXX', ''])(
      'rejects ?currency=%s with 400 on the currency field',
      async (currency) => {
        const { cookie, id } = await standardBudget();

        const res = await getSummary(cookie, id, `?currency=${currency}`, 400);

        expect(res.body.message).toBe('Validation failed');
        expect(res.body.details[0].field).toBe('currency');
        expect(fetchCount()).toBe(0);
      },
    );

    it('rejects an unknown query parameter', async () => {
      const { cookie, id } = await standardBudget();
      await getSummary(cookie, id, '?base=USD', 400);
    });
  });

  describe('what is converted', () => {
    it('converts budget entries, activity costs and transport costs, by day, group and category', async () => {
      const cookie = await newUser();
      const { id, dayId } = await newItinerary(cookie);
      await addEntry(cookie, id, dayId, 'food', 2500, 'USD');
      await addEntry(cookie, id, dayId, 'accommodation', 10000, 'EGP');
      // An activity costing 50.00 EGP = 1.00 USD.
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days/${dayId}/activities`)
        .set('Cookie', cookie)
        .send({
          name: 'Museum',
          description: 'Morning visit',
          cost: { amount: 5000, currency: 'EGP' },
        })
        .expect(201);
      // A flight costing 80.00 EUR = 100.00 USD.
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/transport-costs`)
        .set('Cookie', cookie)
        .send({
          dayId,
          mode: 'flight',
          fromCityId: 'cairo',
          toCityId: 'dubai',
          amount: 8000,
          currency: 'EUR',
        })
        .expect(201);

      const { body } = await getSummary(cookie, id);

      const expected = {
        byCategory: {
          food: 2500,
          accommodation: 200,
          inCityTransport: 0,
          activities: 100,
          intercityTransport: 10000,
        },
        total: 12800,
      };
      expect(body.days[0].converted).toEqual(expected);
      expect(body.groups[0].converted).toEqual({ total: 12800 });
      expect(body.converted).toMatchObject(expected);
    });

    it('keeps the totals as entered next to the converted ones, and each entry in its own currency', async () => {
      const { cookie, id } = await standardBudget('EUR');

      const { body } = await getSummary(cookie, id);

      expect(
        body.totals.map((t: { currency: string; total: number }) => [
          t.currency,
          t.total,
        ]),
      ).toEqual([
        ['EGP', 10000],
        ['USD', 2500],
      ]);
      expect(
        body.days[0].budgetEntries.map(
          (e: { amount: number; currency: string }) => [e.amount, e.currency],
        ),
      ).toEqual([
        [2500, 'USD'],
        [10000, 'EGP'],
      ]);
      const detail = await ctx
        .http()
        .get(`${ITINERARIES}/${id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(detail.body.days[0].budgetEntries[1]).toMatchObject({
        amount: 10000,
        currency: 'EGP',
      });
    });
  });

  describe('fetching and caching the rates', () => {
    it('asks the API for the supported currencies against USD, and stores the rates', async () => {
      const { cookie, id } = await standardBudget();

      await getSummary(cookie, id);

      expect(ctx.itineraryFakes.fx.fetchLatest).toHaveBeenCalledWith(
        'USD',
        Object.keys(TEST_RATES).sort(),
      );
      const rows = await stored.find().lean();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        base: 'USD',
        rateDate: todayInPlatformZone(now),
        rates: TEST_RATES,
      });
    });

    it('fetches once a day, however many summaries are requested', async () => {
      const { cookie, id } = await standardBudget();
      const other = await standardBudget('EUR');

      await getSummary(cookie, id);
      await getSummary(cookie, id, '?currency=JPY');
      await getSummary(other.cookie, other.id);

      expect(fetchCount()).toBe(1);
      expect(await stored.countDocuments()).toBe(1);
    });

    it('does not ask for rates when nothing needs converting, and shows no rate date', async () => {
      const cookie = await newUser();
      const { id, dayId } = await newItinerary(cookie);
      await addEntry(cookie, id, dayId, 'food', 2500, 'USD');
      apiIsDown();

      const { body } = await getSummary(cookie, id);

      expect(body.converted).toMatchObject({
        currency: 'USD',
        rateDate: null,
        total: 2500,
      });
      expect(fetchCount()).toBe(0);
    });

    it('answers normally for an itinerary with no budget while the API is down', async () => {
      const cookie = await newUser('EUR');
      const { id } = await newItinerary(cookie);
      apiIsDown();

      const { body } = await getSummary(cookie, id);

      expect(body.converted).toMatchObject({
        currency: 'EUR',
        rateDate: null,
        total: 0,
      });
    });
  });

  describe('when the exchange-rate API is unavailable', () => {
    const storeRates = (rateDate: string, rates: Record<string, number>) =>
      stored.create({ base: 'USD', rateDate, rates, fetchedAt: new Date() });

    it('uses the last cached rates and shows their older date', async () => {
      const { cookie, id } = await standardBudget();
      // An older day, when 1 USD was 100 EGP: 100.00 EGP = 1.00 USD.
      await storeRates('2026-01-01', { ...TEST_RATES, EGP: 100 });
      apiIsDown();

      const { body } = await getSummary(cookie, id);

      expect(body.converted).toMatchObject({
        currency: 'USD',
        rateDate: '2026-01-01',
        total: 2600,
      });
    });

    it('answers 503 in the shared error shape when no rates are cached', async () => {
      const { cookie, id } = await standardBudget();
      apiIsDown();

      const res = await getSummary(cookie, id, '', 503);

      expect(res.body).toEqual({
        statusCode: 503,
        message:
          'Exchange rates are not available right now. Please try again later.',
        error: 'Service Unavailable',
      });
    });

    it('answers 503 when the cached rates lack a currency that is needed', async () => {
      const { cookie, id } = await standardBudget();
      await storeRates('2026-01-01', { USD: 1, EUR: 0.8 }); // no EGP
      apiIsDown();

      await getSummary(cookie, id, '', 503);
    });

    it('waits 10 minutes before calling the API again, then recovers', async () => {
      const { cookie, id } = await standardBudget();
      apiIsDown();

      await getSummary(cookie, id, '', 503);
      now = new Date(now.getTime() + FX_RETRY_AFTER_MS - 1000);
      await getSummary(cookie, id, '', 503);
      expect(fetchCount()).toBe(1);

      ctx.itineraryFakes.fx.fetchLatest.mockResolvedValue({
        rates: { ...TEST_RATES },
      });
      now = new Date(now.getTime() + 1000);
      const { body } = await getSummary(cookie, id);

      expect(fetchCount()).toBe(2);
      expect(body.converted).toMatchObject({
        rateDate: todayInPlatformZone(now),
        total: 2700,
      });
    });
  });

  describe('access', () => {
    it('is unchanged: 403 for another user and 401 without a login, with or without ?currency=', async () => {
      const { id } = await standardBudget();
      const other = await newUser();

      await getSummary(other, id, '?currency=EUR', 403);
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}/budget-summary?currency=EUR`)
        .expect(401);
      expect(fetchCount()).toBe(0);
    });
  });
});
