import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { createAirline, createModeratorCookie } from './flights/context';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const ITINERARIES = '/api/itineraries';
/** A year ahead, so the flights are in the future whenever the test runs. */
const YEAR = new Date().getUTCFullYear() + 1;
const day = (n: number) => `${YEAR}-03-${String(n).padStart(2, '0')}`;

/**
 * ITN-26 through the whole chain, with no fakes: the itinerary route calls
 * Member 2's real FlightsService.searchFlights (with toAirports) and Member
 * 3's real seatsNeeded, over Member 6's reference data seeded from the
 * official CSVs. Flights are created through the API as an airline
 * moderator, the same way Member 3's flight-bookings tests do (createFlight).
 */
describe('Itineraries: flights lookup against real flights (ITN-26)', () => {
  let ctx: TestContext;
  let moderator: string;
  let traveller: string;

  beforeAll(async () => {
    ctx = await createTestContext({ useFakes: false });
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
    const admin = await loginAdmin(ctx);
    const airline = await createAirline(ctx, admin);
    moderator = await createModeratorCookie(ctx, admin, airline.id);
    const { email } = await registerUser(ctx);
    traveller = await login(ctx, email);
  }, 120_000);

  afterAll(() => ctx.close());

  /** A Scheduled flight with one Economy cabin, departing at 10:00 local. */
  async function createFlight(
    flightNumber: string,
    departureAirport: string,
    arrivalAirport: string,
    date: string,
    totalSeats = 20,
  ) {
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', moderator)
      .send({
        flightNumber,
        departureAirport,
        arrivalAirport,
        departureLocal: `${date}T10:00`,
        arrivalLocal: `${date}T16:00`,
        cabins: [
          {
            class: 'Economy',
            totalSeats,
            price: 15000,
            freeBagsPerPassenger: 1,
            maxBagWeightKg: 23,
          },
        ],
      })
      .expect(201);
    return res.body.id as string;
  }

  /** The traveller's itinerary: day 1 and day 2 in Cairo, day 3 in Dubai. */
  async function cairoThenDubai() {
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', traveller)
      .send({ title: 'Cairo trip', countryCodes: ['EG'], startDate: day(10) })
      .expect(201);
    const id = created.body.id as string;
    for (const cityId of ['cairo', 'cairo', 'dubai']) {
      await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days`)
        .set('Cookie', traveller)
        .send({ cityId })
        .expect(201);
    }
    return id;
  }

  const ids = (page: { data: { id: string }[] }) =>
    page.data.map((flight) => flight.id).sort();

  it('finds real flights to the first day’s city and back, on the itinerary’s dates', async () => {
    // Outbound on the start date (day 10), return on the last day (day 12).
    const outbound = await createFlight('TA101', 'LHR', 'CAI', day(10));
    const back = await createFlight('TA102', 'CAI', 'LHR', day(12));
    // Not listed: another destination, another day, the wrong direction.
    await createFlight('TA103', 'LHR', 'DXB', day(10));
    await createFlight('TA104', 'LHR', 'CAI', day(11));
    await createFlight('TA105', 'CAI', 'LHR', day(10));
    const id = await cairoThenDubai();

    const res = await ctx
      .http()
      .get(`${ITINERARIES}/${id}/flights`)
      .query({ from: 'LHR', tripType: 'round_trip' })
      .set('Cookie', traveller)
      .expect(200);

    expect(res.body.search).toMatchObject({
      tripType: 'round_trip',
      from: 'LHR',
      destination: {
        cityId: 'cairo',
        name: 'Cairo',
        airports: [{ iataCode: 'CAI', name: 'Cairo International Airport' }],
      },
      departureDate: day(10),
      returnDate: day(12),
    });
    expect(ids(res.body.outbound)).toEqual([outbound]);
    expect(ids(res.body.return)).toEqual([back]);
    expect(res.body.outbound.data[0]).toMatchObject({
      flightNumber: 'TA101',
      departureAirport: 'LHR',
      arrivalAirport: 'CAI',
    });
  });

  it('uses the real seat rule: a cabin too small for the passengers is not listed', async () => {
    // 2 seats: enough for 1 adult + 1 child + 1 infant (infants take no seat),
    // not for 2 adults + 1 child.
    const small = await createFlight('TA201', 'FRA', 'CAI', day(10), 2);
    const id = await cairoThenDubai();
    const search = (query: Record<string, string | number>) =>
      ctx
        .http()
        .get(`${ITINERARIES}/${id}/flights`)
        .query({ from: 'FRA', tripType: 'one_way', ...query })
        .set('Cookie', traveller)
        .expect(200);

    const fits = await search({ adults: 1, children: 1, infants: 1 });
    const tooMany = await search({ adults: 2, children: 1 });

    expect(ids(fits.body.outbound)).toEqual([small]);
    expect(tooMany.body.outbound.data).toEqual([]);
  });

  it('returns 400 from the real search for an origin that is not in the airport list', async () => {
    const id = await cairoThenDubai();

    const res = await ctx
      .http()
      .get(`${ITINERARIES}/${id}/flights`)
      .query({ from: 'ZZZ', tripType: 'one_way' })
      .set('Cookie', traveller)
      .expect(400);

    expect(JSON.stringify(res.body)).toContain('ZZZ');
  });
});
