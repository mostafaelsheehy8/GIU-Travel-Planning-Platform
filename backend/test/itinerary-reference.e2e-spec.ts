import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { createTestContext, login, registerUser, TestContext } from './helpers';

const BASE = '/api/itineraries';

/**
 * The other itinerary e2e files use a fake reference lookup. This one uses
 * the real wiring: Member 6's ReferenceDataService and currency catalog,
 * over the official CSV data seeded into the test database (GEN-12).
 */
describe('Itineraries: real reference data (ITN-01, ITN-05, ITN-14, ITN-16, GEN-12)', () => {
  let ctx: TestContext;
  let cookie: string;

  beforeAll(async () => {
    ctx = await createTestContext({ useFakes: false });
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
    const { email } = await registerUser(ctx);
    cookie = await login(ctx, email);
  }, 120_000);

  afterAll(() => ctx.close());

  const createItinerary = (countryCodes: string[], status = 201) =>
    ctx
      .http()
      .post(BASE)
      .set('Cookie', cookie)
      .send({ title: 'Trip', countryCodes, startDate: '2026-12-20' })
      .expect(status);

  /** An itinerary with one Cairo day, for the day-level routes. */
  async function itineraryWithDay() {
    const id = (await createItinerary(['EG'])).body.id as string;
    const res = await ctx
      .http()
      .post(`${BASE}/${id}/days`)
      .set('Cookie', cookie)
      .send({ cityId: 'cairo' })
      .expect(201);
    return { id, dayId: res.body.days[0].id as string };
  }

  describe('countries (ITN-01)', () => {
    it('accepts every country in Countries.csv', async () => {
      const codes = loadReferenceData().countries.map((c) => c.code);
      expect(codes.length).toBeGreaterThan(0);

      const res = await createItinerary(codes);

      expect(res.body.countryCodes).toEqual(codes);
    });

    it.each([
      ['a code that is not in the list', 'XX'],
      ['a code in the wrong case', 'eg'],
      ['a country name instead of its code', 'Egypt'],
    ])('rejects %s with 400 on countryCodes', async (_label, code) => {
      const res = await createItinerary(['EG', code], 400);

      expect(res.body.details).toEqual([
        { field: 'countryCodes', messages: [expect.stringContaining(code)] },
      ]);
    });
  });

  describe('day cities (ITN-05)', () => {
    it('accepts every city in Cities.csv', async () => {
      const id = (await createItinerary(['EG'])).body.id as string;
      const cityIds = loadReferenceData().cities.map((c) => c.cityId);

      for (const cityId of cityIds) {
        await ctx
          .http()
          .post(`${BASE}/${id}/days`)
          .set('Cookie', cookie)
          .send({ cityId })
          .expect(201);
      }
    });

    it.each([
      ['a city that is not in the list', 'atlantis'],
      ['a city id in the wrong case', 'Cairo'],
      ['an airport code instead of a city id', 'CAI'],
    ])('rejects %s with 400 on cityId', async (_label, cityId) => {
      const { id } = await itineraryWithDay();

      const res = await ctx
        .http()
        .post(`${BASE}/${id}/days`)
        .set('Cookie', cookie)
        .send({ cityId })
        .expect(400);

      expect(res.body.details).toEqual([
        { field: 'cityId', messages: [expect.stringContaining(cityId)] },
      ]);
    });
  });

  describe('currencies and transport cities (ITN-14, ITN-16)', () => {
    it('accepts every supported currency for a budget entry', async () => {
      const { id, dayId } = await itineraryWithDay();
      const currencies = loadReferenceData().currencies;
      expect(currencies).toContain('USD');

      for (const currency of currencies) {
        await ctx
          .http()
          .post(`${BASE}/${id}/days/${dayId}/budgets`)
          .set('Cookie', cookie)
          .send({ category: 'food', amount: 1000, currency })
          .expect(201);
      }
    });

    it.each(['XXX', 'usd', 'CAD'])(
      'rejects the unsupported currency %s',
      async (currency) => {
        const { id, dayId } = await itineraryWithDay();

        const res = await ctx
          .http()
          .post(`${BASE}/${id}/days/${dayId}/budgets`)
          .set('Cookie', cookie)
          .send({ category: 'food', amount: 1000, currency })
          .expect(400);

        expect(res.body.details[0].field).toBe('currency');
      },
    );

    it('accepts a transport cost between two reference cities, and rejects an unknown one', async () => {
      const { id, dayId } = await itineraryWithDay();
      const cost = {
        dayId,
        mode: 'flight',
        fromCityId: 'cairo',
        toCityId: 'dubai',
        amount: 30000,
        currency: 'USD',
      };
      const post = (body: object, status: number) =>
        ctx
          .http()
          .post(`${BASE}/${id}/transport-costs`)
          .set('Cookie', cookie)
          .send(body)
          .expect(status);

      await post(cost, 201);
      const res = await post({ ...cost, toCityId: 'atlantis' }, 400);

      expect(res.body.details[0].field).toBe('toCityId');
    });
  });

  describe('public search and view by real names (ITN-21)', () => {
    it('finds an itinerary by a country name and by a city name from the CSVs, and shows the names', async () => {
      const id = (await createItinerary(['AE'])).body.id as string;
      await ctx
        .http()
        .post(`${BASE}/${id}/days`)
        .set('Cookie', cookie)
        .send({ cityId: 'tokyo' })
        .expect(201);
      await ctx
        .http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({ visibility: 'PUBLIC' })
        .expect(200);
      const idsFor = async (q: string) =>
        (
          (await ctx.http().get(`${BASE}/public/search?q=${q}`).expect(200))
            .body.data as { id: string }[]
        ).map((item) => item.id);

      expect(await idsFor('emirates')).toEqual([id]);
      expect(await idsFor('TOKYO')).toEqual([id]);
      expect(await idsFor('atlantis')).toEqual([]);

      const view = await ctx.http().get(`${BASE}/public/${id}`).expect(200);
      expect(view.body.countries).toEqual([
        { code: 'AE', name: 'United Arab Emirates' },
      ]);
      expect(view.body.cities).toEqual([{ cityId: 'tokyo', name: 'Tokyo' }]);
    });
  });
});
