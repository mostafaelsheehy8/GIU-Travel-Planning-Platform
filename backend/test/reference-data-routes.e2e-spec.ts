import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { createTestContext, login, registerUser, TestContext } from './helpers';

/** GEN-12 routes over the seeded reference data (the official CSVs). */
describe('Reference data routes (GEN-12)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
  });
  afterAll(() => ctx.close());

  describe('GET /api/countries', () => {
    it('is open to guests and lists every country by name', async () => {
      const res = await ctx.http().get('/api/countries').expect(200);

      expect(res.body).toHaveLength(8);
      expect(res.body[0]).toEqual({
        code: 'EG',
        name: 'Egypt',
        currency: 'EGP',
      });
      const names = (res.body as { name: string }[]).map((c) => c.name);
      expect(names).toEqual([...names].sort());
    });
  });

  describe('GET /api/cities', () => {
    it('is open to guests and lists every city by name', async () => {
      const res = await ctx.http().get('/api/cities').expect(200);

      expect(res.body).toHaveLength(8);
      expect(res.body).toContainEqual({
        cityId: 'cairo',
        name: 'Cairo',
        countryCode: 'EG',
      });
      const names = (res.body as { name: string }[]).map((c) => c.name);
      expect(names).toEqual([...names].sort());
    });

    it('filters by countryCode', async () => {
      const res = await ctx
        .http()
        .get('/api/cities?countryCode=EG')
        .expect(200);

      expect(res.body.length).toBeGreaterThan(0);
      for (const city of res.body as { countryCode: string }[]) {
        expect(city.countryCode).toBe('EG');
      }
    });

    it('gives an empty list for a well-formed code not in the data', async () => {
      const res = await ctx
        .http()
        .get('/api/cities?countryCode=XX')
        .expect(200);

      expect(res.body).toEqual([]);
    });

    it.each(['eg', 'EGY', 'E1', ''])(
      'rejects a malformed countryCode %p',
      async (code) => {
        const res = await ctx
          .http()
          .get(`/api/cities?countryCode=${code}`)
          .expect(400);

        expect(res.body.details).toEqual([
          expect.objectContaining({ field: 'countryCode' }),
        ]);
      },
    );

    it('rejects unknown query fields', async () => {
      await ctx.http().get('/api/cities?country=EG').expect(400);
    });
  });

  describe('GET /api/currencies', () => {
    it('is open to guests and lists the supported currencies by code', async () => {
      const res = await ctx.http().get('/api/currencies').expect(200);

      expect(res.body).toEqual(
        ['AED', 'EGP', 'EUR', 'GBP', 'JPY', 'SAR', 'USD'].map((code) => ({
          code,
        })),
      );
    });
  });

  it('works for a logged-in user too', async () => {
    const { email } = await registerUser(ctx);
    const cookie = await login(ctx, email);

    for (const path of ['/api/countries', '/api/cities', '/api/currencies']) {
      await ctx.http().get(path).set('Cookie', cookie).expect(200);
    }
  });

  it.each(
    (['post', 'put', 'patch', 'delete'] as const).flatMap((method) =>
      ['/api/countries', '/api/cities', '/api/currencies'].map(
        (path) => [method, path] as const,
      ),
    ),
  )('is read-only: %s %s has no route', async (method, path) => {
    await ctx.http()[method](path).expect(404);
  });
});
