import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ItinerariesService } from '../src/itineraries/itineraries.service';
import { ExchangeRate } from '../src/itineraries/schemas/exchange-rate.schema';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
  TEST_RATES,
} from './itineraries/context';

const BASE = '/api/itineraries';

/** Page objects stay readable in a compressed pdfkit file. */
const pageCount = (pdf: Buffer) =>
  pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;

describe('Itineraries: PDF export (ITN-28, Bonus)', () => {
  let ctx: ItinerariesTestContext;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
  }, 120_000);

  afterAll(() => ctx.close());

  async function newUser() {
    const { email } = await registerUser(ctx);
    return login(ctx, email);
  }

  /** An itinerary with one day per city given. */
  async function makeItinerary(
    cookie: string,
    { title = 'Egypt and Dubai', cityIds = ['cairo', 'cairo', 'dubai'] } = {},
  ) {
    const created = await ctx
      .http()
      .post(BASE)
      .set('Cookie', cookie)
      .send({ title, countryCodes: ['EG', 'AE'], startDate: '2026-12-30' })
      .expect(201);
    const id = created.body.id as string;
    let dayIds: string[] = [];
    for (const cityId of cityIds) {
      const res = await ctx
        .http()
        .post(`${BASE}/${id}/days`)
        .set('Cookie', cookie)
        .send({ cityId })
        .expect(201);
      dayIds = res.body.days.map((day: { id: string }) => day.id);
    }
    return { id, dayIds };
  }

  /** Adds an activity, two budget entries and a transport cost in 3 currencies. */
  async function addCosts(cookie: string, id: string, dayIds: string[]) {
    const post = (path: string, body: object) =>
      ctx.http().post(path).set('Cookie', cookie).send(body).expect(201);
    await post(`${BASE}/${id}/days/${dayIds[0]}/activities`, {
      name: 'Museum',
      description: 'Morning visit',
      time: '09:30',
      cost: { amount: 5000, currency: 'EGP' },
    });
    await post(`${BASE}/${id}/days/${dayIds[0]}/budgets`, {
      category: 'food',
      amount: 2500,
      currency: 'USD',
    });
    await post(`${BASE}/${id}/transport-costs`, {
      dayId: dayIds[2],
      mode: 'flight',
      fromCityId: 'cairo',
      toCityId: 'dubai',
      amount: 8000,
      currency: 'EUR',
    });
  }

  const getPdf = (cookie: string | null, id: string, query = {}) => {
    const req = ctx.http().get(`${BASE}/${id}/pdf`).query(query);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  it('downloads the itinerary as a PDF named after its title', async () => {
    const cookie = await newUser();
    const { id, dayIds } = await makeItinerary(cookie);
    await addCosts(cookie, id, dayIds);

    const res = await getPdf(cookie, id).expect(200);

    expect(res.headers['content-type']).toMatch(/^application\/pdf/);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="egypt-and-dubai.pdf"',
    );
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(res.body)).toBeGreaterThanOrEqual(1);
  });

  it('accepts a display currency', async () => {
    const cookie = await newUser();
    const { id, dayIds } = await makeItinerary(cookie);
    await addCosts(cookie, id, dayIds);

    await getPdf(cookie, id, { currency: 'EUR' }).expect(200);
  });

  it('exports an itinerary with no days', async () => {
    const cookie = await newUser();
    const { id } = await makeItinerary(cookie, { cityIds: [] });

    const res = await getPdf(cookie, id).expect(200);

    expect(pageCount(res.body)).toBe(1);
  });

  it('runs onto more pages for a long itinerary', async () => {
    const cookie = await newUser();
    const { id } = await makeItinerary(cookie, {
      cityIds: Array.from({ length: 25 }, (_, i) =>
        i % 2 ? 'cairo' : 'dubai',
      ),
    });

    const res = await getPdf(cookie, id).expect(200);

    expect(pageCount(res.body)).toBeGreaterThan(1);
  });

  it('names the file "itinerary.pdf" when the title has no Latin letters', async () => {
    const cookie = await newUser();
    const { id } = await makeItinerary(cookie, { title: 'رحلة إلى القاهرة' });

    const res = await getPdf(cookie, id).expect(200);

    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="itinerary.pdf"',
    );
  });

  it('lets the owner export an itinerary an admin has hidden', async () => {
    const cookie = await newUser();
    const { id } = await makeItinerary(cookie);
    await ctx
      .http()
      .patch(`${BASE}/${id}`)
      .set('Cookie', cookie)
      .send({ visibility: 'PUBLIC' })
      .expect(200);
    await ctx.app.get(ItinerariesService).hide(id);

    await getPdf(cookie, id).expect(200);
  });

  describe('access', () => {
    let owner: string;
    let id: string;

    beforeAll(async () => {
      owner = await newUser();
      ({ id } = await makeItinerary(owner));
    });

    it('401 without a login', async () => {
      await getPdf(null, id).expect(401);
    });

    it("403 for another user's itinerary", async () => {
      await getPdf(await newUser(), id).expect(403);
    });

    it("403 for an admin on someone's itinerary", async () => {
      await getPdf(await loginAdmin(ctx), id).expect(403);
    });

    it('404 for an unknown itinerary', async () => {
      await getPdf(owner, new Types.ObjectId().toString()).expect(404);
    });

    it('400 for a malformed id', async () => {
      await getPdf(owner, 'abc').expect(400);
    });

    // The shared currency fake (test/helpers.ts) treats only XXX as unsupported.
    it('400 for a currency that is not supported', async () => {
      await getPdf(owner, id, { currency: 'XXX' }).expect(400);
    });
  });

  // Last, because a failed fetch makes the rates service wait before trying again.
  describe('when no exchange rates are available', () => {
    afterAll(() => {
      ctx.itineraryFakes.fx.fetchLatest.mockReset();
      ctx.itineraryFakes.fx.fetchLatest.mockResolvedValue({
        rates: { ...TEST_RATES },
      });
    });

    it('still exports the PDF, where the budget summary answers 503 (team decision)', async () => {
      const cookie = await newUser();
      const { id, dayIds } = await makeItinerary(cookie);
      await addCosts(cookie, id, dayIds);
      await ctx.app
        .get<Model<ExchangeRate>>(getModelToken(ExchangeRate.name))
        .deleteMany({});
      ctx.itineraryFakes.fx.fetchLatest.mockRejectedValue(
        new Error('FXRatesAPI answered HTTP 500'),
      );

      await ctx
        .http()
        .get(`${BASE}/${id}/budget-summary`)
        .set('Cookie', cookie)
        .expect(503);
      const res = await getPdf(cookie, id).expect(200);

      expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
    });
  });
});
