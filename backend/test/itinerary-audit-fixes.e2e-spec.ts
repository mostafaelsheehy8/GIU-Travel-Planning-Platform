import { MAX_AMOUNT } from '../src/itineraries/dto/money.dto';
import { login, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const BASE = '/api/itineraries';

interface Detail {
  field: string;
  messages: string[];
}

/**
 * Fixes from the Milestone 1 audit (2026-11-20) in the itineraries module:
 * the last supported date (ITN-05, ITN-01), the largest amount (ITN-10,
 * ITN-14, ITN-16) and a clearer ITN-26 message. The reorder race is tested
 * in itineraries.service.spec.ts, where the timing can be controlled.
 */
describe('Itineraries: audit fixes', () => {
  let ctx: ItinerariesTestContext;
  let cookie: string;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
    const { email } = await registerUser(ctx);
    cookie = await login(ctx, email);
  }, 120_000);

  afterAll(() => ctx.close());

  const http = () => ctx.http();

  async function makeItinerary(startDate: string, cityIds: string[]) {
    const created = await http()
      .post(BASE)
      .set('Cookie', cookie)
      .send({ title: 'Trip', countryCodes: ['EG'], startDate })
      .expect(201);
    const id = created.body.id as string;
    let dayIds: string[] = [];
    for (const cityId of cityIds) {
      const res = await addDay(id, cityId).expect(201);
      dayIds = res.body.days.map((day: { id: string }) => day.id);
    }
    return { id, dayIds };
  }

  const addDay = (id: string, cityId = 'cairo') =>
    http().post(`${BASE}/${id}/days`).set('Cookie', cookie).send({ cityId });

  const fields = (body: { details?: Detail[] }) =>
    (body.details ?? []).map((detail) => detail.field);

  describe('no day after 9999-12-31 (ITN-05, ITN-01)', () => {
    it('adds days up to 9999-12-31 and refuses the next one', async () => {
      const { id } = await makeItinerary('9999-12-30', ['cairo', 'cairo']);

      const res = await addDay(id).expect(400);

      expect(JSON.stringify(res.body)).toContain('9999-12-31');
      const detail = await http()
        .get(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(detail.body.days.map((d: { date: string }) => d.date)).toEqual([
        '9999-12-30',
        '9999-12-31',
      ]);
    });

    it('refuses a start date that would put the last day after it', async () => {
      const { id } = await makeItinerary('2026-12-30', ['cairo', 'cairo']);

      const res = await http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({ startDate: '9999-12-31' })
        .expect(400);

      expect(fields(res.body)).toEqual(['startDate']);
    });

    it('accepts the latest start date the days still fit in', async () => {
      const { id } = await makeItinerary('2026-12-30', ['cairo', 'cairo']);

      const res = await http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({ startDate: '9999-12-30' })
        .expect(200);

      expect(res.body.endDate).toBe('9999-12-31');
    });

    it('accepts 9999-12-31 as the start of an itinerary with no days', async () => {
      const { id } = await makeItinerary('2026-12-30', []);

      await http()
        .patch(`${BASE}/${id}`)
        .set('Cookie', cookie)
        .send({ startDate: '9999-12-31' })
        .expect(200);
    });
  });

  describe(`amounts up to ${MAX_AMOUNT} (ITN-10, ITN-14, ITN-16)`, () => {
    let id: string;
    let dayId: string;

    beforeAll(async () => {
      ({
        id,
        dayIds: [dayId],
      } = await makeItinerary('2026-12-30', ['cairo', 'dubai']));
    });

    const entry = (amount: number) =>
      http()
        .post(`${BASE}/${id}/days/${dayId}/budgets`)
        .set('Cookie', cookie)
        .send({ category: 'food', amount, currency: 'USD' });

    it('accepts the largest amount in a budget entry', async () => {
      const res = await entry(MAX_AMOUNT).expect(201);

      expect(res.body.amount).toBe(MAX_AMOUNT);
    });

    it('refuses one more in a new or edited budget entry', async () => {
      const created = await entry(MAX_AMOUNT + 1).expect(400);
      expect(fields(created.body)).toEqual(['amount']);

      const ok = await entry(100).expect(201);
      const edited = await http()
        .patch(`/api/budgets/${ok.body.id}`)
        .set('Cookie', cookie)
        .send({ amount: MAX_AMOUNT + 1 })
        .expect(400);
      expect(fields(edited.body)).toEqual(['amount']);
    });

    it('refuses one more in a transport cost', async () => {
      const res = await http()
        .post(`${BASE}/${id}/transport-costs`)
        .set('Cookie', cookie)
        .send({
          dayId,
          mode: 'flight',
          fromCityId: 'cairo',
          toCityId: 'dubai',
          amount: MAX_AMOUNT + 1,
          currency: 'USD',
        })
        .expect(400);

      expect(fields(res.body)).toEqual(['amount']);
    });

    it('refuses one more in an activity cost', async () => {
      const res = await http()
        .post(`${BASE}/${id}/days/${dayId}/activities`)
        .set('Cookie', cookie)
        .send({
          name: 'Museum',
          description: 'Visit',
          cost: { amount: MAX_AMOUNT + 1, currency: 'USD' },
        })
        .expect(400);

      expect(fields(res.body)).toEqual(['cost.amount']);
    });
  });

  describe('ITN-26: the default return date', () => {
    it('says where the return date came from when none was sent', async () => {
      // Days 2026-12-30 to 2027-01-01; the outbound is after the last day.
      const { id } = await makeItinerary('2026-12-30', [
        'cairo',
        'cairo',
        'dubai',
      ]);

      const res = await http()
        .get(`${BASE}/${id}/flights`)
        .query({
          from: 'LHR',
          tripType: 'round_trip',
          departureDate: '2027-01-05',
        })
        .set('Cookie', cookie)
        .expect(400);

      expect(res.body.details).toEqual([
        {
          field: 'returnDate',
          messages: [
            "No returnDate was sent, so the return date is the itinerary's last day (2027-01-01), which is before departureDate (2027-01-05); send a returnDate",
          ],
        },
      ]);
    });

    it('keeps the plain message when the user sent the return date', async () => {
      const { id } = await makeItinerary('2026-12-30', ['cairo']);

      const res = await http()
        .get(`${BASE}/${id}/flights`)
        .query({
          from: 'LHR',
          tripType: 'round_trip',
          departureDate: '2027-01-05',
          returnDate: '2027-01-02',
        })
        .set('Cookie', cookie)
        .expect(400);

      expect(res.body.details[0].messages).toEqual([
        'returnDate (2027-01-02) cannot be before departureDate (2027-01-05)',
      ]);
    });
  });
});
