import { Types } from 'mongoose';
import { todayInPlatformZone } from '../src/common/time';
import { addDays } from '../src/itineraries/itinerary-dates';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const ITINERARIES = '/api/itineraries';
// Next year, so the stay dates are never in the past.
const YEAR = new Date().getUTCFullYear() + 1;

interface Detail {
  field: string;
  messages: string[];
}
const fieldsOf = (body: { details: Detail[] }) =>
  body.details.map((detail) => detail.field);
const messagesOf = (body: { details: Detail[] }) =>
  body.details.flatMap((detail) => detail.messages).join(' ');

describe('Itineraries: hotels lookup (ITN-25)', () => {
  let ctx: ItinerariesTestContext;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
  }, 120_000);

  afterAll(() => ctx.close());

  beforeEach(() => {
    ctx.itineraryFakes.hotels.search.mockClear();
  });

  const searchMock = () => ctx.itineraryFakes.hotels.search;
  const searchArgs = () => searchMock().mock.calls[0];

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }

  /** A new user with an itinerary that has one day per city given. */
  async function newItinerary(
    cityIds: string[] = ['cairo', 'cairo', 'dubai', 'dubai', 'dubai'],
    startDate = `${YEAR}-03-10`,
  ) {
    const { cookie } = await newUser();
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', cookie)
      .send({ title: 'Hotel trip', countryCodes: ['EG'], startDate })
      .expect(201);
    const id = created.body.id as string;
    for (const cityId of cityIds) {
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days`)
        .set('Cookie', cookie)
        .send({ cityId })
        .expect(201);
    }
    return { cookie, id };
  }

  const getHotels = (
    cookie: string,
    id: string,
    query: Record<string, string | number>,
    status = 200,
  ) =>
    ctx
      .http()
      .get(`${ITINERARIES}/${id}/hotels`)
      .set('Cookie', cookie)
      .query(query)
      .expect(status);

  describe('the stay comes from the group', () => {
    it('group 1: first group of a two-city trip', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getHotels(cookie, id, { group: 1, guests: 2 });
      expect(res.body.search.group).toEqual({
        groupNumber: 1,
        cityId: 'cairo',
        cityName: 'Cairo',
        firstDayNumber: 1,
        lastDayNumber: 2,
      });
      expect(res.body.search.checkIn).toBe(`${YEAR}-03-10`);
      expect(res.body.search.checkOut).toBe(`${YEAR}-03-12`);
      expect(res.body.search.nights).toBe(2);

      expect(searchMock()).toHaveBeenCalledTimes(1);
      const [input, now] = searchArgs();
      expect(input).toEqual({
        cityId: 'cairo',
        checkIn: `${YEAR}-03-10`,
        checkOut: `${YEAR}-03-12`,
        guests: 2,
        rooms: 1,
        page: 1,
      });
      expect(now).toBeInstanceOf(Date);
    });

    it('group 2: the second city, days 3 to 5', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getHotels(cookie, id, { group: 2, guests: 2 });
      expect(res.body.search.group).toEqual({
        groupNumber: 2,
        cityId: 'dubai',
        cityName: 'Dubai',
        firstDayNumber: 3,
        lastDayNumber: 5,
      });
      expect(res.body.search.checkIn).toBe(`${YEAR}-03-12`);
      expect(res.body.search.checkOut).toBe(`${YEAR}-03-15`);
      expect(res.body.search.nights).toBe(3);

      expect(searchMock()).toHaveBeenCalledTimes(1);
      const [input, now] = searchArgs();
      expect(input).toEqual({
        cityId: 'dubai',
        checkIn: `${YEAR}-03-12`,
        checkOut: `${YEAR}-03-15`,
        guests: 2,
        rooms: 1,
        page: 1,
      });
      expect(now).toBeInstanceOf(Date);
    });

    it('check-out rolls over a month and year end', async () => {
      const { cookie, id } = await newItinerary(
        ['london', 'london', 'london'],
        `${YEAR}-12-30`,
      );
      const res = await getHotels(cookie, id, { group: 1, guests: 1 });
      expect(res.body.search.checkIn).toBe(`${YEAR}-12-30`);
      expect(res.body.search.checkOut).toBe(`${YEAR + 1}-01-02`);
      expect(res.body.search.nights).toBe(3);
    });

    it('a city visited twice is two groups', async () => {
      const { cookie, id } = await newItinerary(['cairo', 'dubai', 'cairo']);
      const res = await getHotels(cookie, id, { group: 3, guests: 1 });
      expect(res.body.search.group).toEqual({
        groupNumber: 3,
        cityId: 'cairo',
        cityName: 'Cairo',
        firstDayNumber: 3,
        lastDayNumber: 3,
      });
      expect(res.body.search.checkIn).toBe(`${YEAR}-03-12`);
      expect(res.body.search.checkOut).toBe(`${YEAR}-03-13`);
      expect(res.body.search.nights).toBe(1);
    });
  });

  describe('defaults and passing through', () => {
    it('rooms defaults to 1 and page to 1', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getHotels(cookie, id, { group: 1, guests: 2 });
      expect(res.body.search.rooms).toBe(1);
      expect(searchMock().mock.calls[0][0]).toEqual(
        expect.objectContaining({ rooms: 1, page: 1 }),
      );
    });

    it('passes sent guests, rooms and page to the search', async () => {
      const { cookie, id } = await newItinerary();
      const res = await getHotels(cookie, id, {
        group: 1,
        guests: 4,
        rooms: 2,
        page: 3,
      });
      expect(res.body.search.guests).toBe(4);
      expect(res.body.search.rooms).toBe(2);
      expect(searchMock().mock.calls[0][0]).toEqual(
        expect.objectContaining({ guests: 4, rooms: 2, page: 3 }),
      );
    });
  });

  describe('the response', () => {
    it('passes the hotel search page through unchanged', async () => {
      const { cookie, id } = await newItinerary();
      const data = [{ id: 'h1', name: 'Nile View', pricePerNight: 100 }];
      searchMock().mockResolvedValueOnce({
        data,
        page: 2,
        pageSize: 10,
        total: 11,
        totalPages: 2,
      } as never);
      const res = await getHotels(cookie, id, {
        group: 1,
        guests: 2,
        page: 2,
      });
      expect(res.body.data).toEqual(data);
      expect(res.body.page).toBe(2);
      expect(res.body.pageSize).toBe(10);
      expect(res.body.total).toBe(11);
      expect(res.body.totalPages).toBe(2);
      expect(res.body.search).toBeDefined();
    });
  });

  describe('check-in date', () => {
    it('a group that started yesterday is a 400 on group', async () => {
      const yesterday = addDays(todayInPlatformZone(), -1);
      const { cookie, id } = await newItinerary(['cairo', 'dubai'], yesterday);
      const res = await getHotels(cookie, id, { group: 1, guests: 1 }, 400);
      expect(fieldsOf(res.body)).toEqual(['group']);
      expect(messagesOf(res.body)).toContain(yesterday);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('a group that starts today is allowed', async () => {
      const yesterday = addDays(todayInPlatformZone(), -1);
      const { cookie, id } = await newItinerary(['cairo', 'dubai'], yesterday);
      const res = await getHotels(cookie, id, { group: 2, guests: 1 });
      expect(res.body.search.checkIn).toBe(todayInPlatformZone());
      expect(searchMock()).toHaveBeenCalledTimes(1);
    });
  });

  describe('errors', () => {
    it('400 on group for a group number that does not exist', async () => {
      const { cookie, id } = await newItinerary(['cairo', 'dubai']);
      const res = await getHotels(cookie, id, { group: 3, guests: 1 }, 400);
      expect(fieldsOf(res.body)).toEqual(['group']);
      expect(messagesOf(res.body)).toBe(
        'group must be between 1 and 2, the number of city groups',
      );
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('400 for an itinerary with no days', async () => {
      const { cookie, id } = await newItinerary([]);
      await getHotels(cookie, id, { group: 1, guests: 1 }, 400);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    const validationCases: [string, Record<string, string | number>, string][] =
      [
        ['missing group', { guests: 2 }, 'group'],
        ['missing guests', { group: 1 }, 'guests'],
        ['group 0', { group: 0, guests: 2 }, 'group'],
        ['guests 0', { group: 1, guests: 0 }, 'guests'],
        ['rooms 0', { group: 1, guests: 2, rooms: 0 }, 'rooms'],
        ['group not a number', { group: 'abc', guests: 2 }, 'group'],
        ['guests not a whole number', { group: 1, guests: 1.5 }, 'guests'],
        ['page 0', { group: 1, guests: 2, page: 0 }, 'page'],
      ];

    it.each(validationCases)('400 for %s', async (_name, query, field) => {
      const { cookie, id } = await newItinerary();
      const res = await getHotels(cookie, id, query, 400);
      expect(fieldsOf(res.body)).toContain(field);
      expect(searchMock()).not.toHaveBeenCalled();
    });
  });

  describe('access', () => {
    const query = { group: 1, guests: 2 };

    it('401 without a login', async () => {
      const { id } = await newItinerary();
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}/hotels`)
        .query(query)
        .expect(401);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it("403 for another user's itinerary", async () => {
      const { id } = await newItinerary();
      const other = await newUser();
      await getHotels(other.cookie, id, query, 403);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it("403 for an admin on someone's itinerary", async () => {
      const { id } = await newItinerary();
      const admin = await loginAdmin(ctx);
      await getHotels(admin, id, query, 403);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('404 for an unknown itinerary id', async () => {
      const { cookie } = await newUser();
      await getHotels(cookie, new Types.ObjectId().toString(), query, 404);
      expect(searchMock()).not.toHaveBeenCalled();
    });

    it('400 for a malformed itinerary id', async () => {
      const { cookie } = await newUser();
      await getHotels(cookie, 'abc', query, 400);
      expect(searchMock()).not.toHaveBeenCalled();
    });
  });
});
