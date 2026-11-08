import { login, registerUser } from './helpers';
import {
  createFlightsTestContext,
  FlightsTestContext,
  TEST_AIRPORTS,
} from './flights/context';

describe('GET /api/airports (FLT-02)', () => {
  let ctx: FlightsTestContext;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
  });
  afterAll(() => ctx.close());
  beforeEach(() => jest.clearAllMocks());

  it("is open to guests and returns Member 6's page as it is", async () => {
    const res = await ctx.http().get('/api/airports').expect(200);

    expect(res.body).toEqual({
      data: Object.values(TEST_AIRPORTS),
      page: 1,
      pageSize: 10,
      total: 4,
      totalPages: 1,
    });
  });

  it('lists each airport with its time zone and city and country names', async () => {
    const res = await ctx.http().get('/api/airports').expect(200);

    expect(res.body.data[0]).toEqual({
      iataCode: 'CAI',
      name: 'Cairo International Airport',
      timeZone: 'Africa/Cairo',
      city: { id: 'cairo', name: 'Cairo' },
      country: { code: 'EG', name: 'Egypt' },
    });
  });

  it('defaults to page 1 with no search text', async () => {
    await ctx.http().get('/api/airports').expect(200);

    expect(ctx.flightFakes.referenceData.listAirports).toHaveBeenCalledWith({
      q: undefined,
      page: 1,
    });
  });

  it('passes q, trimmed, and page to the reference data', async () => {
    await ctx.http().get('/api/airports?q=%20cairo%20&page=2').expect(200);

    expect(ctx.flightFakes.referenceData.listAirports).toHaveBeenCalledWith({
      q: 'cairo',
      page: 2,
    });
  });

  it('works for a logged-in user too', async () => {
    const { email } = await registerUser(ctx);
    const cookie = await login(ctx, email);

    await ctx.http().get('/api/airports').set('Cookie', cookie).expect(200);
  });

  it.each(['0', '-1', 'abc', '1.5'])('rejects page=%s', async (page) => {
    const res = await ctx.http().get(`/api/airports?page=${page}`).expect(400);

    expect(res.body.details).toEqual([
      expect.objectContaining({ field: 'page' }),
    ]);
    expect(ctx.flightFakes.referenceData.listAirports).not.toHaveBeenCalled();
  });

  it('rejects unknown query fields', async () => {
    await ctx.http().get('/api/airports?country=EG').expect(400);
  });

  it.each(['post', 'put', 'patch', 'delete'] as const)(
    'is read-only: %s has no route',
    async (method) => {
      await ctx.http()[method]('/api/airports').expect(404);
    },
  );
});
