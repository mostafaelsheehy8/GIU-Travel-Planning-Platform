import { getModelToken } from '@nestjs/mongoose';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { Model, Types } from 'mongoose';
import { tmpdir } from 'os';
import { join } from 'path';
import { todayInPlatformZone } from '../src/common/time';
import { FxRatesService } from '../src/itineraries/fx/fx-rates.service';
import { ItinerariesService } from '../src/itineraries/itineraries.service';
import { Activity } from '../src/itineraries/schemas/activity.schema';
import { ExchangeRate } from '../src/itineraries/schemas/exchange-rate.schema';
import { Itinerary } from '../src/itineraries/schemas/itinerary.schema';
import { UploadsService } from '../src/uploads/uploads.service';
import { DELETED_USER_NAME } from '../src/users/public-author';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
  TEST_RATES,
} from './itineraries/context';

const BASE = '/api/itineraries';
const SEARCH = `${BASE}/public/search`;
const DAY_MS = 24 * 60 * 60 * 1000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const png = { filename: 'photo.png', contentType: 'image/png' };

interface Summary {
  id: string;
  title: string;
  dayCount: number;
  countryCodes: string[];
  countries: { code: string; name: string }[];
  cities: { cityId: string; name: string }[];
  author: { id: string | null; name: string };
}
interface ImageBody {
  id: string;
  url: string;
}
interface DayBody {
  id: string;
  dayNumber: number;
  cityId: string;
  notes?: string;
  activities: {
    id: string;
    name: string;
    time: string | null;
    cost: { amount: number; currency: string } | null;
    images: ImageBody[];
  }[];
  budgetEntries: { id: string; category: string; amount: number }[];
  transportCosts: { id: string; mode: string; amount: number }[];
}

/**
 * ITN-20, ITN-21: public search, the public read-only view and clone, through
 * the real routes. Images use Member 6's real upload service in a temporary
 * UPLOAD_DIR. Exchange rates come from the fake client: 1 USD = 50 EGP = 0.8 EUR.
 */
describe('Itineraries: public search, view and clone (ITN-20, ITN-21)', () => {
  let ctx: ItinerariesTestContext;
  let itineraries: Model<Itinerary>;
  let activities: Model<Activity>;
  let rates: Model<ExchangeRate>;
  let fx: FxRatesService;
  let admin: string;
  let dir: string;
  const previousUploadDir = process.env.UPLOAD_DIR;
  /** The time the server believes it is; each test gets its own day. */
  let now = new Date('2026-11-10T10:00:00.000Z');

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'itinerary-public-e2e-'));
    process.env.UPLOAD_DIR = dir;
    ctx = await createItinerariesTestContext();
    itineraries = ctx.app.get(getModelToken(Itinerary.name));
    activities = ctx.app.get(getModelToken(Activity.name));
    rates = ctx.app.get(getModelToken(ExchangeRate.name));
    fx = ctx.app.get(FxRatesService);
    fx.clock = () => now;
    admin = await loginAdmin(ctx);
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
    rmSync(dir, { recursive: true, force: true });
    if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previousUploadDir;
  });

  beforeEach(async () => {
    // Each test starts with no itineraries, so search results are exact, and
    // on a new day with no cached rates, so no test sees another's rates.
    await itineraries.deleteMany({});
    now = new Date(now.getTime() + DAY_MS);
    await rates.deleteMany({});
    ctx.itineraryFakes.fx.fetchLatest.mockReset();
    ctx.itineraryFakes.fx.fetchLatest.mockResolvedValue({
      rates: { ...TEST_RATES },
    });
  });

  afterEach(() => jest.restoreAllMocks());

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  const fileOf = (url: string) => join(dir, url.replace('/uploads/', ''));
  const filesOnDisk = () =>
    existsSync(join(dir, 'activities'))
      ? readdirSync(join(dir, 'activities'))
      : [];

  async function newUser(preferredCurrency?: string) {
    const { id, email } = await registerUser(ctx);
    const cookie = await login(ctx, email);
    if (preferredCurrency) {
      await ctx
        .http()
        .patch('/api/users/me')
        .set('Cookie', cookie)
        .send({ preferredCurrency })
        .expect(200);
    }
    return { id, cookie };
  }

  const setVisibility = (cookie: string, id: string, visibility: string) =>
    ctx
      .http()
      .patch(`${BASE}/${id}`)
      .set('Cookie', cookie)
      .send({ visibility })
      .expect(200);

  /** An itinerary with one day per city given; public unless told otherwise. */
  async function makeItinerary(
    cookie: string,
    options: {
      title?: string;
      countryCodes?: string[];
      cityIds?: string[];
      isPublic?: boolean;
    } = {},
  ) {
    const created = await ctx
      .http()
      .post(BASE)
      .set('Cookie', cookie)
      .send({
        title: options.title ?? 'A trip',
        countryCodes: options.countryCodes ?? ['EG'],
        startDate: '2026-12-30',
      })
      .expect(201);
    const id = created.body.id as string;
    let dayIds: string[] = [];
    for (const cityId of options.cityIds ?? []) {
      const res = await ctx
        .http()
        .post(`${BASE}/${id}/days`)
        .set('Cookie', cookie)
        .send({ cityId })
        .expect(201);
      dayIds = res.body.days.map((day: { id: string }) => day.id);
    }
    if (options.isPublic !== false) await setVisibility(cookie, id, 'PUBLIC');
    return { id, dayIds };
  }

  /**
   * A public itinerary with everything in it: Cairo, Cairo, Dubai; notes; a
   * timed activity with a cost and two images; an activity with nothing; two
   * budget entries; a transport cost. In USD it totals
   * 25.00 + 2.00 (100 EGP) + 1.00 (50 EGP) + 100.00 (80 EUR) = 128.00.
   */
  async function richItinerary(cookie: string) {
    const { id, dayIds } = await makeItinerary(cookie, {
      title: 'Egypt and Dubai',
      countryCodes: ['EG', 'AE'],
      cityIds: ['cairo', 'cairo', 'dubai'],
      isPublic: false,
    });
    const [day1, , day3] = dayIds;
    const post = (path: string, body: object) =>
      ctx.http().post(path).set('Cookie', cookie).send(body).expect(201);

    await ctx
      .http()
      .patch(`${BASE}/${id}/days/${day1}`)
      .set('Cookie', cookie)
      .send({ notes: 'Arrive early' })
      .expect(200);
    const museum = await post(`${BASE}/${id}/days/${day1}/activities`, {
      name: 'Museum',
      description: 'Morning visit',
      time: '09:30',
      cost: { amount: 5000, currency: 'EGP' },
    });
    await ctx
      .http()
      .post(`/api/activities/${museum.body.id}/images`)
      .set('Cookie', cookie)
      .attach('images', PNG, png)
      .attach('images', PNG, png)
      .expect(201);
    await post(`${BASE}/${id}/days/${day3}/activities`, {
      name: 'Walk',
      description: 'Evening walk',
    });
    await post(`${BASE}/${id}/days/${day1}/budgets`, {
      category: 'food',
      amount: 2500,
      currency: 'USD',
    });
    await post(`${BASE}/${id}/days/${day1}/budgets`, {
      category: 'accommodation',
      amount: 10000,
      currency: 'EGP',
    });
    await post(`${BASE}/${id}/transport-costs`, {
      dayId: day3,
      mode: 'flight',
      fromCityId: 'cairo',
      toCityId: 'dubai',
      amount: 8000,
      currency: 'EUR',
    });
    await setVisibility(cookie, id, 'PUBLIC');
    return { id, dayIds, museumId: museum.body.id as string };
  }

  const search = (query = '', cookie?: string) => {
    const req = ctx.http().get(`${SEARCH}${query}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const titles = async (query = '') =>
    ((await search(query).expect(200)).body.data as Summary[]).map(
      (item) => item.title,
    );

  const view = (id: string, cookie?: string, query = '') => {
    const req = ctx.http().get(`${BASE}/public/${id}${query}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  const clone = (id: string, cookie?: string) => {
    const req = ctx.http().post(`${BASE}/${id}/clone`);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  const ownDetail = (id: string, cookie: string) =>
    ctx.http().get(`${BASE}/${id}`).set('Cookie', cookie);

  const deactivate = (cookie: string) =>
    ctx
      .http()
      .delete('/api/users/me')
      .set('Cookie', cookie)
      .send({ confirm: true })
      .expect(204);

  const hide = (id: string) => ctx.app.get(ItinerariesService).hide(id);

  // ---------------------------------------------------------------------------
  // Search
  // ---------------------------------------------------------------------------

  describe('GET /api/itineraries/public/search', () => {
    it('lets a guest search, and shows each result with names and its author', async () => {
      const owner = await newUser();
      const { id } = await makeItinerary(owner.cookie, {
        title: 'Egypt and Dubai',
        countryCodes: ['EG', 'AE'],
        cityIds: ['cairo', 'cairo', 'dubai'],
      });

      const res = await search().expect(200);

      expect(res.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 1,
        totalPages: 1,
      });
      expect(res.body.data).toEqual([
        {
          id,
          title: 'Egypt and Dubai',
          countryCodes: ['EG', 'AE'],
          countries: [
            { code: 'EG', name: 'Egypt' },
            { code: 'AE', name: 'United Arab Emirates' },
          ],
          cities: [
            { cityId: 'cairo', name: 'Cairo' },
            { cityId: 'dubai', name: 'Dubai' },
          ],
          startDate: '2026-12-30',
          dayCount: 3,
          updatedAt: expect.any(String),
          author: { id: owner.id, name: 'Test User' },
        },
      ]);
      expect(JSON.stringify(res.body)).not.toContain('@test.local');
    });

    it('is open to logged-in users of any role too', async () => {
      const owner = await newUser();
      await makeItinerary(owner.cookie);

      expect((await search('', owner.cookie).expect(200)).body.total).toBe(1);
      expect((await search('', admin).expect(200)).body.total).toBe(1);
    });

    it('lists the most recently updated first', async () => {
      const owner = await newUser();
      const first = await makeItinerary(owner.cookie, { title: 'First' });
      await makeItinerary(owner.cookie, { title: 'Second' });
      await ctx
        .http()
        .patch(`${BASE}/${first.id}`)
        .set('Cookie', owner.cookie)
        .send({ startDate: '2027-01-01' })
        .expect(200);

      expect(await titles()).toEqual(['First', 'Second']);
    });

    describe('keyword', () => {
      beforeEach(async () => {
        const { cookie } = await newUser();
        await makeItinerary(cookie, {
          title: 'Pyramids weekend',
          countryCodes: ['EG'],
          cityIds: ['cairo'],
        });
        await makeItinerary(cookie, {
          title: 'Desert and skyline',
          countryCodes: ['AE'],
          cityIds: ['dubai'],
        });
        await makeItinerary(cookie, {
          title: 'Two capitals',
          countryCodes: ['GB', 'FR'],
          cityIds: ['london', 'paris'],
        });
      });

      it.each([
        ['part of a title', 'pyram', ['Pyramids weekend']],
        ['a title in another case', 'SKYLINE', ['Desert and skyline']],
        ['part of a country name', 'egy', ['Pyramids weekend']],
        ['a country name shared by none', 'kingdom', ['Two capitals']],
        ['part of a city name', 'dub', ['Desert and skyline']],
        ['a city name in another case', 'PARIS', ['Two capitals']],
        [
          'a keyword with spaces around it',
          '%20%20cairo%20',
          ['Pyramids weekend'],
        ],
      ])('finds by %s', async (_label, q, expected) => {
        expect(await titles(`?q=${q}`)).toEqual(expected);
      });

      it('finds everything that matches in the title, a country or a city', async () => {
        // "united" is in both "United Arab Emirates" and "United Kingdom".
        expect((await titles('?q=united')).sort()).toEqual([
          'Desert and skyline',
          'Two capitals',
        ]);
      });

      it('finds nothing for a keyword that matches no title, country or city', async () => {
        const res = await search('?q=atlantis').expect(200);
        expect(res.body).toMatchObject({ data: [], total: 0, totalPages: 0 });
      });

      it('treats special characters as plain text', async () => {
        expect(await titles('?q=(.*')).toEqual([]);
        expect(await titles('?q=.')).toEqual([]);
      });

      it('lists everything for an empty keyword', async () => {
        expect(await titles('?q=')).toHaveLength(3);
      });
    });

    it('does not search notes, activities or the author’s name', async () => {
      const { cookie } = await newUser();
      const { id, dayIds } = await makeItinerary(cookie, {
        title: 'Quiet trip',
        cityIds: ['cairo'],
      });
      await ctx
        .http()
        .patch(`${BASE}/${id}/days/${dayIds[0]}`)
        .set('Cookie', cookie)
        .send({ notes: 'hiddenword in notes' })
        .expect(200);
      await ctx
        .http()
        .post(`${BASE}/${id}/days/${dayIds[0]}/activities`)
        .set('Cookie', cookie)
        .send({ name: 'hiddenword', description: 'hiddenword' })
        .expect(201);

      expect(await titles('?q=hiddenword')).toEqual([]);
      expect(await titles('?q=Test%20User')).toEqual([]);
    });

    describe('filters', () => {
      beforeEach(async () => {
        const { cookie } = await newUser();
        await makeItinerary(cookie, { title: 'No days', countryCodes: ['EG'] });
        await makeItinerary(cookie, {
          title: 'One day',
          countryCodes: ['EG'],
          cityIds: ['cairo'],
        });
        await makeItinerary(cookie, {
          title: 'Three days',
          countryCodes: ['AE', 'EG'],
          cityIds: ['dubai', 'dubai', 'cairo'],
        });
        await makeItinerary(cookie, {
          title: 'Five days',
          countryCodes: ['FR'],
          cityIds: ['paris', 'paris', 'paris', 'london', 'paris'],
        });
      });

      const sorted = async (query: string) => (await titles(query)).sort();

      it('shows an itinerary with no days, with a duration of 0', async () => {
        const res = await search('?q=No%20days').expect(200);
        expect(res.body.data[0]).toMatchObject({ dayCount: 0, cities: [] });
      });

      it.each([
        ['minDays=1', ['Five days', 'One day', 'Three days']],
        ['minDays=3', ['Five days', 'Three days']],
        ['minDays=0', ['Five days', 'No days', 'One day', 'Three days']],
        ['maxDays=0', ['No days']],
        ['maxDays=3', ['No days', 'One day', 'Three days']],
        ['minDays=2&maxDays=4', ['Three days']],
        ['minDays=5&maxDays=5', ['Five days']],
        ['minDays=6', []],
      ])('filters by duration: %s', async (query, expected) => {
        expect(await sorted(`?${query}`)).toEqual(expected);
      });

      it('filters by one of the selected countries', async () => {
        expect(await sorted('?countryCode=EG')).toEqual([
          'No days',
          'One day',
          'Three days',
        ]);
        expect(await sorted('?countryCode=AE')).toEqual(['Three days']);
      });

      it('filters by the city of one of the days', async () => {
        expect(await sorted('?cityId=cairo')).toEqual([
          'One day',
          'Three days',
        ]);
        expect(await sorted('?cityId=london')).toEqual(['Five days']);
      });

      it('uses the selected countries, not the countries of the day cities', async () => {
        // "Five days" visits London but did not select GB.
        expect(await sorted('?countryCode=GB')).toEqual([]);
      });

      it('requires every filter given to match', async () => {
        expect(await sorted('?countryCode=EG&cityId=dubai')).toEqual([
          'Three days',
        ]);
        expect(await sorted('?countryCode=EG&minDays=2')).toEqual([
          'Three days',
        ]);
        // "day" is in all four titles; the city and the duration narrow it.
        expect(await sorted('?q=day&cityId=cairo&maxDays=1')).toEqual([
          'One day',
        ]);
        expect(await sorted('?q=day&cityId=cairo')).toEqual([
          'One day',
          'Three days',
        ]);
        expect(await sorted('?q=five&countryCode=EG')).toEqual([]);
      });

      it('lists nothing for a well-formed country or city that is not in the reference data', async () => {
        expect(await sorted('?countryCode=XX')).toEqual([]);
        expect(await sorted('?cityId=atlantis')).toEqual([]);
        expect(await sorted('?cityId=new_york_2')).toEqual([]);
      });
    });

    it.each([
      ['minDays greater than maxDays', '?minDays=5&maxDays=2', 'minDays'],
      ['a negative minDays', '?minDays=-1', 'minDays'],
      ['a maxDays that is not a number', '?maxDays=many', 'maxDays'],
      ['a decimal minDays', '?minDays=1.5', 'minDays'],
      ['an empty countryCode', '?countryCode=', 'countryCode'],
      // Malformed filters (team decision): not in the shape of an official id.
      ['a lowercase countryCode', '?countryCode=eg', 'countryCode'],
      ['a three-letter countryCode', '?countryCode=EGY', 'countryCode'],
      ['a country name as countryCode', '?countryCode=Egypt', 'countryCode'],
      ['an empty cityId', '?cityId=', 'cityId'],
      ['a capitalised cityId', '?cityId=Cairo', 'cityId'],
      ['a cityId with a space', '?cityId=new%20york', 'cityId'],
      ['a cityId with punctuation', '?cityId=cairo!', 'cityId'],
      ['page 0', '?page=0', 'page'],
      ['an unknown parameter', '?sort=title', 'sort'],
    ])('rejects %s with 400 and the field', async (_label, query, field) => {
      const res = await search(query).expect(400);

      expect(res.body.message).toBe('Validation failed');
      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(
        field,
      );
    });

    it('pages 10 at a time', async () => {
      const { cookie } = await newUser();
      for (let i = 0; i < 11; i++) await makeItinerary(cookie);

      const first = await search().expect(200);
      const second = await search('?page=2').expect(200);

      expect(first.body.data).toHaveLength(10);
      expect(second.body).toMatchObject({ page: 2, total: 11, totalPages: 2 });
      expect(second.body.data).toHaveLength(1);
    });

    describe('what is left out (ITN-20, GEN-10, ACC-12)', () => {
      it('never lists a private itinerary, and removes one at once when it is set private', async () => {
        const { cookie } = await newUser();
        await makeItinerary(cookie, { title: 'Private', isPublic: false });
        const shown = await makeItinerary(cookie, { title: 'Public' });

        expect(await titles()).toEqual(['Public']);

        await setVisibility(cookie, shown.id, 'PRIVATE');
        expect(await titles()).toEqual([]);

        await setVisibility(cookie, shown.id, 'PUBLIC');
        expect(await titles()).toEqual(['Public']);
      });

      it('leaves out an itinerary an admin has hidden, and shows it again when unhidden', async () => {
        const { cookie } = await newUser();
        const { id } = await makeItinerary(cookie, { title: 'Reported' });

        await hide(id);
        expect(await titles()).toEqual([]);

        await ctx.app.get(ItinerariesService).unhide(id);
        expect(await titles()).toEqual(['Reported']);
      });

      it('leaves out the itineraries of a deactivated user', async () => {
        const leaving = await newUser();
        const staying = await newUser();
        await makeItinerary(leaving.cookie, { title: 'Gone' });
        await makeItinerary(staying.cookie, { title: 'Still here' });

        await deactivate(leaving.cookie);

        expect(await titles()).toEqual(['Still here']);
      });

      it('still lists the itineraries of a suspended user', async () => {
        const owner = await newUser();
        await makeItinerary(owner.cookie, { title: 'Suspended author' });

        await ctx
          .http()
          .patch(`/api/admin/accounts/${owner.id}/suspend`)
          .set('Cookie', admin)
          .expect(204);

        const res = await search().expect(200);
        expect(res.body.data[0]).toMatchObject({
          title: 'Suspended author',
          author: { id: owner.id, name: 'Test User' },
        });
      });

      it('leaves out a deleted itinerary (ITN-01)', async () => {
        const { cookie } = await newUser();
        const { id } = await makeItinerary(cookie);

        await ctx
          .http()
          .delete(`${BASE}/${id}`)
          .set('Cookie', cookie)
          .send({ confirm: true })
          .expect(204);

        expect(await titles()).toEqual([]);
      });
    });
  });

  // ---------------------------------------------------------------------------
  // Public view
  // ---------------------------------------------------------------------------

  describe('GET /api/itineraries/public/:id', () => {
    it('shows a guest the author, days, activities and budget', async () => {
      const owner = await newUser();
      const { id, dayIds } = await richItinerary(owner.cookie);

      const { body } = await view(id).expect(200);

      expect(body).toMatchObject({
        id,
        title: 'Egypt and Dubai',
        author: { id: owner.id, name: 'Test User' },
        countryCodes: ['EG', 'AE'],
        countries: [
          { code: 'EG', name: 'Egypt' },
          { code: 'AE', name: 'United Arab Emirates' },
        ],
        cities: [
          { cityId: 'cairo', name: 'Cairo' },
          { cityId: 'dubai', name: 'Dubai' },
        ],
        startDate: '2026-12-30',
        endDate: '2027-01-01',
        dayCount: 3,
        visibility: 'PUBLIC',
        isHidden: false,
        clonedFrom: null,
      });

      const days = body.days as DayBody[];
      expect(days.map((d) => [d.id, d.dayNumber, d.cityId])).toEqual([
        [dayIds[0], 1, 'cairo'],
        [dayIds[1], 2, 'cairo'],
        [dayIds[2], 3, 'dubai'],
      ]);
      expect(days[0].notes).toBe('Arrive early');
      expect(days[0].activities).toHaveLength(1);
      expect(days[0].activities[0]).toMatchObject({
        name: 'Museum',
        time: '09:30',
        cost: { amount: 5000, currency: 'EGP' },
      });
      expect(days[0].activities[0].images).toHaveLength(2);
      expect(days[0].budgetEntries.map((e) => e.category)).toEqual([
        'food',
        'accommodation',
      ]);
      expect(days[2].activities[0].name).toBe('Walk');
      expect(days[2].transportCosts[0]).toMatchObject({
        mode: 'flight',
        amount: 8000,
      });
      expect(
        body.groups.map((g: { cityId: string; dayCount: number }) => [
          g.cityId,
          g.dayCount,
        ]),
      ).toEqual([
        ['cairo', 2],
        ['dubai', 1],
      ]);
    });

    it('shows the budget totals as entered and converted to USD for a guest', async () => {
      const owner = await newUser('EUR'); // the owner's currency is not used
      const { id } = await richItinerary(owner.cookie);

      const { body } = await view(id).expect(200);

      expect(
        body.budget.totals.map((t: { currency: string; total: number }) => [
          t.currency,
          t.total,
        ]),
      ).toEqual([
        ['EGP', 15000],
        ['EUR', 8000],
        ['USD', 2500],
      ]);
      expect(body.budget.converted).toEqual({
        currency: 'USD',
        rateDate: todayInPlatformZone(now),
        byCategory: {
          food: 2500,
          accommodation: 200,
          inCityTransport: 0,
          activities: 100,
          intercityTransport: 10000,
        },
        total: 12800,
      });
      expect(
        body.budget.days.map(
          (d: { converted: { total: number } }) => d.converted.total,
        ),
      ).toEqual([2800, 0, 10000]);
      expect(
        body.budget.groups.map(
          (g: { converted: { total: number } }) => g.converted.total,
        ),
      ).toEqual([2800, 10000]);
    });

    it("uses a logged-in reader's preferred currency, or ?currency=", async () => {
      const owner = await newUser();
      const reader = await newUser('EUR');
      const { id } = await richItinerary(owner.cookie);

      const preferred = await view(id, reader.cookie).expect(200);
      const chosen = await view(id, reader.cookie, '?currency=EGP').expect(200);
      const guestChoice = await view(id, undefined, '?currency=EUR').expect(
        200,
      );

      // 128.00 USD = 102.40 EUR = 6400.00 EGP
      expect(preferred.body.budget.converted).toMatchObject({
        currency: 'EUR',
        total: 10240,
      });
      expect(chosen.body.budget.converted).toMatchObject({
        currency: 'EGP',
        total: 640000,
      });
      expect(guestChoice.body.budget.converted.currency).toBe('EUR');
    });

    it('rejects an unsupported ?currency= with 400', async () => {
      const owner = await newUser();
      const { id } = await richItinerary(owner.cookie);

      const res = await view(id, undefined, '?currency=XXX').expect(400);

      expect(res.body.details[0].field).toBe('currency');
    });

    it('still shows the itinerary when no exchange rates are available, with the converted totals null', async () => {
      const owner = await newUser();
      const { id } = await richItinerary(owner.cookie);
      ctx.itineraryFakes.fx.fetchLatest.mockRejectedValue(
        new Error('FXRatesAPI answered HTTP 500'),
      );

      const { body } = await view(id).expect(200);

      expect(body.title).toBe('Egypt and Dubai');
      expect(body.days).toHaveLength(3);
      expect(body.budget.converted).toBeNull();
      expect(
        body.budget.days.map((d: { converted: unknown }) => d.converted),
      ).toEqual([null, null, null]);
      expect(
        body.budget.groups.map((g: { converted: unknown }) => g.converted),
      ).toEqual([null, null]);
      expect(body.budget.totals).toHaveLength(3);
      // The owner's own budget summary still answers 503 (ITN-18).
      await ctx
        .http()
        .get(`${BASE}/${id}/budget-summary`)
        .set('Cookie', owner.cookie)
        .expect(503);
    });

    it('never returns an email address', async () => {
      const owner = await newUser();
      const { id } = await richItinerary(owner.cookie);

      const { body } = await view(id).expect(200);

      expect(JSON.stringify(body)).not.toContain('@test.local');
      expect(Object.keys(body.author).sort()).toEqual(['id', 'name']);
    });

    it('is 404 for a private itinerary, for everyone, the same as one that does not exist', async () => {
      const owner = await newUser();
      const other = await newUser();
      const { id } = await makeItinerary(owner.cookie, { isPublic: false });
      const missing = new Types.ObjectId().toString();

      const forPrivate = await view(id).expect(404);
      const forMissing = await view(missing).expect(404);
      await view(id, other.cookie).expect(404);
      await view(id, admin).expect(404);
      await view(id, owner.cookie).expect(404);

      expect(forPrivate.body).toEqual(forMissing.body);
      // The owner reads a private itinerary through their own route.
      await ownDetail(id, owner.cookie).expect(200);
    });

    it('is 404 at once when a public itinerary is set private (ITN-20)', async () => {
      const owner = await newUser();
      const { id } = await makeItinerary(owner.cookie);
      await view(id).expect(200);

      await setVisibility(owner.cookie, id, 'PRIVATE');

      await view(id).expect(404);
    });

    it('shows a hidden itinerary only to its author and admins, marked hidden (GEN-10)', async () => {
      const owner = await newUser();
      const other = await newUser();
      const { id } = await makeItinerary(owner.cookie);
      await hide(id);

      await view(id).expect(404);
      await view(id, other.cookie).expect(404);
      const forAuthor = await view(id, owner.cookie).expect(200);
      const forAdmin = await view(id, admin).expect(200);

      expect(forAuthor.body.isHidden).toBe(true);
      expect(forAdmin.body.isHidden).toBe(true);
    });

    it('is 404 for the itinerary of a deactivated user, for everyone', async () => {
      const owner = await newUser();
      const { id } = await makeItinerary(owner.cookie);

      await deactivate(owner.cookie);

      await view(id).expect(404);
      await view(id, admin).expect(404);
    });

    it('is 400 for a malformed id', async () => {
      await view('not-an-id').expect(400);
    });

    it('is read-only: another user cannot change a public itinerary (ITN-20)', async () => {
      const owner = await newUser();
      const other = await newUser();
      const { id, dayIds, museumId } = await richItinerary(owner.cookie);
      const as = (method: 'patch' | 'post' | 'delete', path: string) =>
        ctx.http()[method](path).set('Cookie', other.cookie);

      await as('patch', `${BASE}/${id}`).send({ title: 'Hacked' }).expect(403);
      await as('delete', `${BASE}/${id}`).send({ confirm: true }).expect(403);
      await as('post', `${BASE}/${id}/days`)
        .send({ cityId: 'cairo' })
        .expect(403);
      await as('delete', `${BASE}/${id}/days/${dayIds[0]}`)
        .send({ confirm: true })
        .expect(403);
      await as('patch', `/api/activities/${museumId}`)
        .send({ name: 'Hacked' })
        .expect(403);
      await as('post', `${BASE}/${id}/days/${dayIds[0]}/budgets`)
        .send({ category: 'food', amount: 1, currency: 'USD' })
        .expect(403);

      const { body } = await view(id).expect(200);
      expect(body.title).toBe('Egypt and Dubai');
      expect(body.dayCount).toBe(3);
    });
  });

  // ---------------------------------------------------------------------------
  // Clone
  // ---------------------------------------------------------------------------

  describe('POST /api/itineraries/:id/clone', () => {
    it('copies the days, activities, images and budgets into a private itinerary of the user', async () => {
      const owner = await newUser();
      const cloner = await newUser();
      const { id: originalId, dayIds } = await richItinerary(owner.cookie);

      const res = await clone(originalId, cloner.cookie).expect(201);

      const copy = res.body;
      expect(copy.id).not.toBe(originalId);
      expect(copy).toMatchObject({
        title: 'Egypt and Dubai',
        countryCodes: ['EG', 'AE'],
        startDate: '2026-12-30',
        endDate: '2027-01-01',
        dayCount: 3,
        visibility: 'PRIVATE',
        isHidden: false,
        clonedFrom: {
          itineraryId: originalId,
          author: { id: owner.id, name: 'Test User' },
        },
      });

      const days = copy.days as DayBody[];
      expect(days.map((d) => [d.dayNumber, d.cityId])).toEqual([
        [1, 'cairo'],
        [2, 'cairo'],
        [3, 'dubai'],
      ]);
      // New days, not the original's.
      expect(days.map((d) => d.id).some((id) => dayIds.includes(id))).toBe(
        false,
      );
      expect(days[0].notes).toBe('Arrive early');
      expect(days[0].activities[0]).toMatchObject({
        name: 'Museum',
        time: '09:30',
        cost: { amount: 5000, currency: 'EGP' },
      });
      expect(days[0].activities[0].images).toHaveLength(2);
      expect(days[0].budgetEntries.map((e) => [e.category, e.amount])).toEqual([
        ['food', 2500],
        ['accommodation', 10000],
      ]);
      expect(days[2].activities[0]).toMatchObject({
        name: 'Walk',
        time: null,
        cost: null,
        images: [],
      });
      expect(days[2].transportCosts[0]).toMatchObject({
        mode: 'flight',
        amount: 8000,
      });
      expect(copy.groups).toHaveLength(2);
    });

    it('gives the clone to the user: it is in their list, and the original author cannot open it', async () => {
      const owner = await newUser();
      const cloner = await newUser();
      const { id: originalId } = await richItinerary(owner.cookie);

      const copyId = (await clone(originalId, cloner.cookie).expect(201)).body
        .id as string;

      const list = await ctx
        .http()
        .get(BASE)
        .set('Cookie', cloner.cookie)
        .expect(200);
      expect(list.body.data.map((i: { id: string }) => i.id)).toEqual([copyId]);
      await ownDetail(copyId, cloner.cookie).expect(200);
      await ownDetail(copyId, owner.cookie).expect(403);
      // Private: not in public search and not readable through the public route.
      expect(await titles()).toEqual(['Egypt and Dubai']);
      expect((await search().expect(200)).body.data[0].id).toBe(originalId);
      await view(copyId).expect(404);
    });

    it('has the same budget totals as the original', async () => {
      const owner = await newUser();
      const cloner = await newUser();
      const { id: originalId } = await richItinerary(owner.cookie);
      const copyId = (await clone(originalId, cloner.cookie).expect(201)).body
        .id as string;

      const summary = await ctx
        .http()
        .get(`${BASE}/${copyId}/budget-summary`)
        .set('Cookie', cloner.cookie)
        .expect(200);

      expect(summary.body.converted.total).toBe(12800);
    });

    it('copies each image to a new file', async () => {
      const owner = await newUser();
      const cloner = await newUser();
      const { id: originalId } = await richItinerary(owner.cookie);
      const before = filesOnDisk().length;

      const copy = (await clone(originalId, cloner.cookie).expect(201)).body;

      const original = (await view(originalId).expect(200)).body;
      const originalUrls = (original.days as DayBody[])[0].activities[0].images
        .map((i) => i.url)
        .sort();
      const copyUrls = (copy.days as DayBody[])[0].activities[0].images
        .map((i) => i.url)
        .sort();
      expect(copyUrls).toHaveLength(2);
      expect(copyUrls.some((url) => originalUrls.includes(url))).toBe(false);
      expect(filesOnDisk()).toHaveLength(before + 2);
      for (const url of [...originalUrls, ...copyUrls]) {
        expect(existsSync(fileOf(url))).toBe(true);
      }
    });

    describe('independence', () => {
      async function original_and_clone() {
        const owner = await newUser();
        const cloner = await newUser();
        const { id: originalId } = await richItinerary(owner.cookie);
        const copy = (await clone(originalId, cloner.cookie).expect(201)).body;
        return { owner, cloner, originalId, copy };
      }
      const imageUrls = (body: { days: DayBody[] }) =>
        body.days[0].activities[0].images.map((i) => i.url);

      it('changing the clone does not change the original', async () => {
        const { owner, cloner, originalId, copy } = await original_and_clone();
        const days = copy.days as DayBody[];
        const as = (method: 'patch' | 'delete', path: string) =>
          ctx.http()[method](path).set('Cookie', cloner.cookie);

        await as('patch', `${BASE}/${copy.id}`)
          .send({ title: 'My version' })
          .expect(200);
        await as('patch', `/api/activities/${days[0].activities[0].id}`)
          .send({ name: 'Changed' })
          .expect(200);
        await as(
          'delete',
          `/api/budgets/${days[0].budgetEntries[0].id}`,
        ).expect(204);
        await as('delete', `${BASE}/${copy.id}/days/${days[2].id}`)
          .send({ confirm: true })
          .expect(200);

        const original = (await ownDetail(originalId, owner.cookie).expect(200))
          .body;
        expect(original.title).toBe('Egypt and Dubai');
        expect(original.dayCount).toBe(3);
        expect(original.days[0].activities[0].name).toBe('Museum');
        expect(original.days[0].budgetEntries).toHaveLength(2);
        expect(original.days[2].transportCosts).toHaveLength(1);
      });

      it('changing the original does not change the clone', async () => {
        const { owner, cloner, originalId, copy } = await original_and_clone();

        await ctx
          .http()
          .patch(`${BASE}/${originalId}`)
          .set('Cookie', owner.cookie)
          .send({ title: 'Renamed by the author', startDate: '2027-06-01' })
          .expect(200);

        const after = (await ownDetail(copy.id, cloner.cookie).expect(200))
          .body;
        expect(after.title).toBe('Egypt and Dubai');
        expect(after.startDate).toBe('2026-12-30');
      });

      it('deleting the original leaves the clone complete, with its images (ITN-01)', async () => {
        const { owner, cloner, originalId, copy } = await original_and_clone();
        const originalUrls = imageUrls(
          (await ownDetail(originalId, owner.cookie).expect(200)).body,
        );

        await ctx
          .http()
          .delete(`${BASE}/${originalId}`)
          .set('Cookie', owner.cookie)
          .send({ confirm: true })
          .expect(204);

        const after = (await ownDetail(copy.id, cloner.cookie).expect(200))
          .body;
        expect(after.dayCount).toBe(3);
        expect(after.days[0].activities[0].images).toHaveLength(2);
        expect(after.days[0].budgetEntries).toHaveLength(2);
        for (const url of imageUrls(after)) {
          expect(existsSync(fileOf(url))).toBe(true);
          await ctx.http().get(url).expect(200);
        }
        expect(originalUrls.some((url) => existsSync(fileOf(url)))).toBe(false);
        // The credit stays, pointing at the author.
        expect(after.clonedFrom).toEqual({
          itineraryId: originalId,
          author: { id: owner.id, name: 'Test User' },
        });
      });

      it('deleting the clone, or one of its images, leaves the original’s images', async () => {
        const { owner, cloner, originalId, copy } = await original_and_clone();
        const activity = (copy.days as DayBody[])[0].activities[0];

        await ctx
          .http()
          .delete(
            `/api/activities/${activity.id}/images/${activity.images[0].id}`,
          )
          .set('Cookie', cloner.cookie)
          .expect(204);
        await ctx
          .http()
          .delete(`${BASE}/${copy.id}`)
          .set('Cookie', cloner.cookie)
          .send({ confirm: true })
          .expect(204);

        const original = (await ownDetail(originalId, owner.cookie).expect(200))
          .body;
        const urls = imageUrls(original);
        expect(urls).toHaveLength(2);
        expect(urls.every((url) => existsSync(fileOf(url)))).toBe(true);
      });

      it('shows the author as "Deleted user" once the author deactivates (ACC-12)', async () => {
        const { owner, cloner, copy } = await original_and_clone();

        await deactivate(owner.cookie);

        const after = (await ownDetail(copy.id, cloner.cookie).expect(200))
          .body;
        expect(after.clonedFrom.author).toEqual({
          id: null,
          name: DELETED_USER_NAME,
        });
        expect(after.dayCount).toBe(3);
      });
    });

    describe('who can clone what', () => {
      it('is for registered users only: 401 for a guest, 403 for an admin', async () => {
        const owner = await newUser();
        const { id } = await makeItinerary(owner.cookie);

        await clone(id).expect(401);
        await clone(id, admin).expect(403);
        expect(await itineraries.countDocuments()).toBe(1);
      });

      it('lets a user clone their own public itinerary', async () => {
        const owner = await newUser();
        const { id } = await makeItinerary(owner.cookie, { title: 'Mine' });

        const res = await clone(id, owner.cookie).expect(201);

        expect(res.body).toMatchObject({
          title: 'Mine',
          visibility: 'PRIVATE',
          clonedFrom: { itineraryId: id, author: { id: owner.id } },
        });
      });

      it('credits the owner of the itinerary that was cloned, when that is itself a clone', async () => {
        const first = await newUser();
        const second = await newUser();
        const third = await newUser();
        const { id: firstId } = await makeItinerary(first.cookie);
        const secondId = (await clone(firstId, second.cookie).expect(201)).body
          .id as string;
        await setVisibility(second.cookie, secondId, 'PUBLIC');

        const res = await clone(secondId, third.cookie).expect(201);

        expect(res.body.clonedFrom).toEqual({
          itineraryId: secondId,
          author: { id: second.id, name: 'Test User' },
        });
      });

      it('is 404 for a private itinerary, even your own', async () => {
        const owner = await newUser();
        const other = await newUser();
        const { id } = await makeItinerary(owner.cookie, { isPublic: false });

        await clone(id, other.cookie).expect(404);
        await clone(id, owner.cookie).expect(404);
        expect(await itineraries.countDocuments()).toBe(1);
      });

      it('is 404 for a hidden itinerary and for one of a deactivated user', async () => {
        const hiddenOwner = await newUser();
        const leaving = await newUser();
        const cloner = await newUser();
        const hidden = await makeItinerary(hiddenOwner.cookie);
        const gone = await makeItinerary(leaving.cookie);
        await hide(hidden.id);
        await deactivate(leaving.cookie);

        await clone(hidden.id, cloner.cookie).expect(404);
        await clone(hidden.id, hiddenOwner.cookie).expect(404);
        await clone(gone.id, cloner.cookie).expect(404);
        expect(await itineraries.countDocuments()).toBe(2);
      });

      it('is 404 for an unknown itinerary and 400 for a malformed id', async () => {
        const cloner = await newUser();
        await clone(new Types.ObjectId().toString(), cloner.cookie).expect(404);
        await clone('not-an-id', cloner.cookie).expect(400);
      });
    });

    describe('when an image cannot be copied', () => {
      it('makes the clone without an image whose file is missing (team decision)', async () => {
        const owner = await newUser();
        const cloner = await newUser();
        const { id: originalId } = await richItinerary(owner.cookie);
        const original = (await view(originalId).expect(200)).body;
        const [missing] = (original.days as DayBody[])[0].activities[0].images;
        rmSync(fileOf(missing.url));

        const res = await clone(originalId, cloner.cookie).expect(201);

        const copied = (res.body.days as DayBody[])[0].activities[0];
        expect(copied.name).toBe('Museum');
        expect(copied.images).toHaveLength(1);
        expect(res.body.dayCount).toBe(3);
      });

      it('leaves nothing behind when the copy fails for another reason', async () => {
        const owner = await newUser();
        const cloner = await newUser();
        const { id: originalId } = await richItinerary(owner.cookie);
        const filesBefore = filesOnDisk().length;
        const activitiesBefore = await activities.countDocuments();
        const uploads = ctx.app.get(UploadsService);
        const realCopy = uploads.copy.bind(uploads);
        // The first image copies; the second fails as a full disk would.
        jest
          .spyOn(uploads, 'copy')
          .mockImplementationOnce((url) => realCopy(url))
          .mockRejectedValueOnce(new Error('ENOSPC: no space left on device'));

        await clone(originalId, cloner.cookie).expect(500);

        const list = await ctx
          .http()
          .get(BASE)
          .set('Cookie', cloner.cookie)
          .expect(200);
        expect(list.body.total).toBe(0);
        expect(await itineraries.countDocuments()).toBe(1);
        expect(await activities.countDocuments()).toBe(activitiesBefore);
        expect(filesOnDisk()).toHaveLength(filesBefore);
      });
    });
  });
});
