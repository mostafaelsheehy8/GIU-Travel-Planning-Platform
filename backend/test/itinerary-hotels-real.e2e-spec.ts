import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';
import { loginHotelModerator } from './hotels/context';

const ITINERARIES = '/api/itineraries';
/** A year ahead, so the stays are in the future whenever the test runs. */
const YEAR = new Date().getUTCFullYear() + 1;
const day = (n: number) => `${YEAR}-03-${String(n).padStart(2, '0')}`;

/**
 * ITN-25 through the whole chain, with no fakes: the itinerary route calls
 * Member 5's real HotelSearchService over Member 4's real hotels and rooms and
 * Member 6's reference data seeded from the official CSVs. Hotels, rooms and
 * availability are created through the API, the same way
 * hotels-integration.e2e-spec.ts does.
 */
describe('Itineraries: hotels lookup against real hotels (ITN-25)', () => {
  let ctx: TestContext;
  let admin: string;
  let traveller: string;

  beforeAll(async () => {
    ctx = await createTestContext({ useFakes: false });
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
    admin = await loginAdmin(ctx);
    const { email } = await registerUser(ctx);
    traveller = await login(ctx, email);
  }, 120_000);

  afterAll(() => ctx.close());

  /**
   * An active hotel with one Double room for 2 guests, open for booking from
   * `openFrom` to `openTo`.
   */
  async function createHotel(
    name: string,
    cityId: string,
    pricePerNight: number,
    openFrom: string,
    openTo: string,
  ) {
    const hotel = await ctx
      .http()
      .post('/api/hotels')
      .set('Cookie', admin)
      .send({ name, address: '1 Main Street', cityId, starClass: 4 })
      .expect(201);
    const hotelId = hotel.body.id as string;
    const moderator = await loginHotelModerator(ctx, admin, hotelId);
    const room = await ctx
      .http()
      .post(`/api/hotels/${hotelId}/rooms`)
      .set('Cookie', moderator)
      .send({
        name: '101',
        type: 'Double',
        beds: 2,
        maxOccupancy: 2,
        pricePerNight,
      })
      .expect(201);
    await ctx
      .http()
      .post(`/api/hotels/${hotelId}/rooms/${room.body.id}/availability`)
      .set('Cookie', moderator)
      .send({ startDate: openFrom, endDate: openTo })
      .expect(201);
    return hotelId;
  }

  let nileView: string;
  let desertInn: string;

  beforeAll(async () => {
    nileView = await createHotel(
      'Nile View',
      'cairo',
      12000,
      `${YEAR}-01-01`,
      `${YEAR}-12-31`,
    );
    desertInn = await createHotel(
      'Desert Inn',
      'dubai',
      9000,
      `${YEAR}-01-01`,
      `${YEAR}-12-31`,
    );
    // In Cairo, but only open in June: never free for the March stay.
    await createHotel(
      'Garden Stay',
      'cairo',
      5000,
      `${YEAR}-06-01`,
      `${YEAR}-06-30`,
    );
  }, 120_000);

  /** Days 1 and 2 in Cairo (group 1), days 3 to 5 in Dubai (group 2). */
  async function cairoThenDubai() {
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', traveller)
      .send({ title: 'Spring trip', countryCodes: ['EG'], startDate: day(10) })
      .expect(201);
    const id = created.body.id as string;
    for (const cityId of ['cairo', 'cairo', 'dubai', 'dubai', 'dubai']) {
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days`)
        .set('Cookie', traveller)
        .send({ cityId })
        .expect(201);
    }
    return id;
  }

  const searchHotels = (id: string, query: Record<string, number>) =>
    ctx
      .http()
      .get(`${ITINERARIES}/${id}/hotels`)
      .query(query)
      .set('Cookie', traveller)
      .expect(200);

  it('finds the real hotels free in the group’s city for the group’s nights', async () => {
    const id = await cairoThenDubai();

    const res = await searchHotels(id, { group: 1, guests: 2 });

    expect(res.body.search).toEqual({
      group: {
        groupNumber: 1,
        cityId: 'cairo',
        cityName: 'Cairo',
        firstDayNumber: 1,
        lastDayNumber: 2,
      },
      checkIn: day(10),
      checkOut: day(12),
      nights: 2,
      guests: 2,
      rooms: 1,
    });
    // Not Desert Inn (another city), not Garden Stay (closed in March).
    expect(res.body).toMatchObject({ page: 1, pageSize: 10, total: 1 });
    expect(res.body.data).toEqual([
      expect.objectContaining({
        id: nileView,
        name: 'Nile View',
        city: { id: 'cairo', name: 'Cairo' },
        country: { code: 'EG', name: 'Egypt' },
        cheapestPricePerNight: 12000,
      }),
    ]);
  });

  it('searches the second group in its own city and dates', async () => {
    const id = await cairoThenDubai();

    const res = await searchHotels(id, { group: 2, guests: 1 });

    expect(res.body.search).toMatchObject({
      group: { groupNumber: 2, cityId: 'dubai', cityName: 'Dubai' },
      checkIn: day(12),
      checkOut: day(15),
      nights: 3,
    });
    expect(res.body.data.map((hotel: { id: string }) => hotel.id)).toEqual([
      desertInn,
    ]);
  });

  it('uses the real room rule: one room for 2 cannot hold 3 guests', async () => {
    const id = await cairoThenDubai();

    const res = await searchHotels(id, { group: 1, guests: 3 });

    expect(res.body.data).toEqual([]);
    expect(res.body.total).toBe(0);
  });
});
