import { Types } from 'mongoose';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
} from './flights/context';

const objectId = () => new Types.ObjectId().toString();
/** Next year, so "not in the past" only applies where a test wants it. */
const YEAR = new Date().getUTCFullYear() + 1;

const flightBody = (overrides: Record<string, unknown> = {}) => ({
  flightNumber: 'MS985',
  departureAirport: 'CAI',
  arrivalAirport: 'DXB',
  departureLocal: `${YEAR}-12-01T10:00`,
  arrivalLocal: `${YEAR}-12-01T14:30`,
  ...overrides,
});
const cabinBody = (overrides: Record<string, unknown> = {}) => ({
  class: 'Economy',
  totalSeats: 100,
  price: 15000,
  freeBagsPerPassenger: 1,
  maxBagWeightKg: 23,
  ...overrides,
});

describe('Flights (FLT-03, FLT-04, GEN-06)', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;
  let userCookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    adminCookie = await loginAdmin(ctx);
    const { email } = await registerUser(ctx);
    userCookie = await login(ctx, email);
  });
  afterAll(() => ctx.close());
  beforeEach(() => jest.clearAllMocks());

  /** A fresh airline and a logged-in moderator assigned to it. */
  async function ownAirline() {
    const airline = await createAirline(ctx, adminCookie);
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
    return { airline, cookie };
  }
  const postFlight = (cookie: string, body: Record<string, unknown>) =>
    ctx.http().post('/api/flights').set('Cookie', cookie).send(body);
  const postCabin = (
    cookie: string,
    flightId: string,
    body: Record<string, unknown>,
  ) =>
    ctx
      .http()
      .post(`/api/flights/${flightId}/cabins`)
      .set('Cookie', cookie)
      .send(body);
  const patchCabin = (
    cookie: string,
    flightId: string,
    cabinId: string,
    body: Record<string, unknown>,
  ) =>
    ctx
      .http()
      .patch(`/api/flights/${flightId}/cabins/${cabinId}`)
      .set('Cookie', cookie)
      .send(body);
  const flightsCollection = () => ctx.connection.collection('flights');

  describe('POST /api/flights', () => {
    it("creates a flight for the moderator's airline with { utc, local, timeZone } times", async () => {
      const { airline, cookie } = await ownAirline();

      const res = await postFlight(
        cookie,
        flightBody({
          flightNumber: ' ms985 ',
          departureAirport: 'cai',
          cabins: [cabinBody(), cabinBody({ class: 'Business', price: 60000 })],
        }),
      ).expect(201);

      expect(res.body).toEqual({
        id: expect.any(String),
        airlineId: airline.id,
        flightNumber: 'MS985',
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        departure: {
          utc: `${YEAR}-12-01T08:00:00.000Z`,
          local: `${YEAR}-12-01T10:00:00`,
          timeZone: 'Africa/Cairo',
        },
        arrival: {
          utc: `${YEAR}-12-01T10:30:00.000Z`,
          local: `${YEAR}-12-01T14:30:00`,
          timeZone: 'Asia/Dubai',
        },
        departureLocalDate: `${YEAR}-12-01`,
        durationMinutes: 150,
        status: 'Scheduled',
        cabins: [
          {
            id: expect.any(String),
            class: 'Economy',
            totalSeats: 100,
            seatsAvailable: 100,
            price: 15000,
            currency: 'USD',
            freeBagsPerPassenger: 1,
            maxBagWeightKg: 23,
          },
          expect.objectContaining({ class: 'Business', price: 60000 }),
        ],
      });
    });

    it('accepts a flight with no cabins', async () => {
      const { cookie } = await ownAirline();

      const res = await postFlight(cookie, flightBody()).expect(201);

      expect(res.body.cabins).toEqual([]);
    });

    it('stores the times in UTC', async () => {
      const { cookie } = await ownAirline();
      const res = await postFlight(cookie, flightBody()).expect(201);

      const stored = await flightsCollection().findOne({
        _id: new Types.ObjectId(res.body.id as string),
      });

      expect(stored).toMatchObject({
        departureTimeUtc: new Date(`${YEAR}-12-01T08:00:00Z`),
        arrivalTimeUtc: new Date(`${YEAR}-12-01T10:30:00Z`),
        departureTimeZone: 'Africa/Cairo',
        arrivalTimeZone: 'Asia/Dubai',
      });
    });

    it('handles a flight that crosses midnight, local and UTC', async () => {
      const { cookie } = await ownAirline();

      // LHR 22:00 (22:00Z) -> CAI 04:30 next day (02:30Z next day).
      const res = await postFlight(
        cookie,
        flightBody({
          departureAirport: 'LHR',
          arrivalAirport: 'CAI',
          departureLocal: `${YEAR}-12-31T22:00`,
          arrivalLocal: `${YEAR + 1}-01-01T04:30`,
        }),
      ).expect(201);

      expect(res.body).toMatchObject({
        departureLocalDate: `${YEAR}-12-31`,
        durationMinutes: 270,
        departure: { utc: `${YEAR}-12-31T22:00:00.000Z` },
        arrival: {
          utc: `${YEAR + 1}-01-01T02:30:00.000Z`,
          local: `${YEAR + 1}-01-01T04:30:00`,
        },
      });
    });

    it('rejects a local time that does not exist because of DST (gap)', async () => {
      const { cookie } = await ownAirline();
      // The last Sunday of March in London: 01:00 -> 02:00.
      const gapDay = lastSundayOf(YEAR, 3);

      const res = await postFlight(
        cookie,
        flightBody({
          departureAirport: 'LHR',
          departureLocal: `${gapDay}T01:30`,
          arrivalLocal: `${gapDay}T12:00`,
        }),
      ).expect(400);

      expect(res.body.message).toMatch(
        /^departureLocal .* does not exist in Europe\/London/,
      );
    });

    it('uses the earlier instant for a time that happens twice (overlap)', async () => {
      const { cookie } = await ownAirline();
      // The first Sunday of November in New York: 02:00 -> 01:00.
      const overlapDay = firstSundayOf(YEAR, 11);

      const res = await postFlight(
        cookie,
        flightBody({
          departureAirport: 'JFK',
          arrivalAirport: 'LHR',
          departureLocal: `${overlapDay}T01:30`,
          arrivalLocal: `${overlapDay}T14:00`,
        }),
      ).expect(201);

      // 01:30 EDT (UTC-4), not 01:30 EST (UTC-5).
      expect(res.body.departure).toEqual({
        utc: `${overlapDay}T05:30:00.000Z`,
        local: `${overlapDay}T01:30:00`,
        timeZone: 'America/New_York',
      });
    });

    describe('duplicate flight number', () => {
      it('409s for the same airline, number and local date', async () => {
        const { cookie } = await ownAirline();
        await postFlight(cookie, flightBody()).expect(201);

        const res = await postFlight(
          cookie,
          flightBody({
            flightNumber: 'ms985',
            departureLocal: `${YEAR}-12-01T18:00`,
            arrivalLocal: `${YEAR}-12-01T22:30`,
          }),
        ).expect(409);

        expect(res.body).toEqual({
          statusCode: 409,
          message:
            'This airline already has a flight with this number on that local departure date',
          error: 'Conflict',
        });
      });

      it('allows 23:59 on one local date and 00:01 on the next, though both are the same UTC date', async () => {
        const { cookie } = await ownAirline();

        const late = await postFlight(
          cookie,
          flightBody({
            departureLocal: `${YEAR}-12-01T23:59`,
            arrivalLocal: `${YEAR}-12-02T04:00`,
          }),
        ).expect(201);
        const early = await postFlight(
          cookie,
          flightBody({
            departureLocal: `${YEAR}-12-02T00:01`,
            arrivalLocal: `${YEAR}-12-02T05:00`,
          }),
        ).expect(201);

        expect(late.body.departure.utc).toBe(`${YEAR}-12-01T21:59:00.000Z`);
        expect(early.body.departure.utc).toBe(`${YEAR}-12-01T22:01:00.000Z`);
        expect([
          late.body.departureLocalDate,
          early.body.departureLocalDate,
        ]).toEqual([`${YEAR}-12-01`, `${YEAR}-12-02`]);
      });

      it('allows the same number for another airline', async () => {
        const first = await ownAirline();
        const second = await ownAirline();
        await postFlight(first.cookie, flightBody()).expect(201);

        await postFlight(second.cookie, flightBody()).expect(201);
      });
    });

    it.each([
      ['the same airports', { arrivalAirport: 'CAI' }, /must differ/],
      ['an unknown airport', { arrivalAirport: 'XXX' }, /not in the list/],
      [
        'an arrival not after the departure in UTC',
        { arrivalLocal: `${YEAR}-12-01T12:00` },
        /must be after the departure/,
      ],
      [
        'a departure in the past',
        {
          departureLocal: '2020-01-01T10:00',
          arrivalLocal: '2020-01-01T14:00',
        },
        /cannot be in the past/,
      ],
      [
        'a date that does not exist',
        { departureLocal: `${YEAR}-02-30T10:00` },
        /not a valid date and time/,
      ],
    ])('400s for %s', async (_label, overrides, message) => {
      const { cookie } = await ownAirline();

      const res = await postFlight(cookie, flightBody(overrides)).expect(400);

      expect(res.body.message).toMatch(message);
    });

    it.each([
      [
        'an offset on a local time',
        { departureLocal: `${YEAR}-12-01T10:00+02:00` },
        'departureLocal',
      ],
      ['a blank flight number', { flightNumber: '  ' }, 'flightNumber'],
      ['a bad airport code', { departureAirport: 'CAIRO' }, 'departureAirport'],
      ['an airlineId in the body', { airlineId: objectId() }, 'airlineId'],
      [
        'a bad cabin',
        { cabins: [cabinBody({ totalSeats: 0 })] },
        'cabins.0.totalSeats',
      ],
    ])('400s with field details for %s', async (_label, overrides, field) => {
      const { cookie } = await ownAirline();

      const res = await postFlight(cookie, flightBody(overrides)).expect(400);

      expect(res.body.details).toEqual([expect.objectContaining({ field })]);
    });

    it('409s for a cabin class repeated in the body', async () => {
      const { cookie } = await ownAirline();

      await postFlight(
        cookie,
        flightBody({ cabins: [cabinBody(), cabinBody()] }),
      ).expect(409);
    });

    it('401s for a guest', async () => {
      await ctx.http().post('/api/flights').send(flightBody()).expect(401);
    });

    it.each([
      ['a user', () => userCookie],
      ['an admin', () => adminCookie],
    ])('403s for %s', async (_label, cookie) => {
      await postFlight(cookie(), flightBody()).expect(403);
    });
  });

  describe('cabins', () => {
    async function ownFlight(body: Record<string, unknown> = {}) {
      const { cookie } = await ownAirline();
      const res = await postFlight(
        cookie,
        flightBody({ cabins: [cabinBody({ totalSeats: 10 })], ...body }),
      ).expect(201);
      return {
        cookie,
        flightId: res.body.id as string,
        cabinId: res.body.cabins[0].id as string,
      };
    }
    /** Seats booked or held by Members 3 and 6, written as their atomic $inc. */
    const occupy = (flightId: string, booked: number, held = 0) =>
      flightsCollection().updateOne(
        { _id: new Types.ObjectId(flightId) },
        {
          $inc: {
            'cabins.0.seatsBooked': booked,
            'cabins.0.seatsHeld': held,
            'cabins.0.seatsAvailable': -(booked + held),
          },
        },
      );

    describe('POST /api/flights/:id/cabins', () => {
      it('adds a cabin, even after bookings exist', async () => {
        const { cookie, flightId } = await ownFlight();
        await occupy(flightId, 4);

        const res = await postCabin(
          cookie,
          flightId,
          cabinBody({ class: 'First', totalSeats: 8, price: 90000 }),
        ).expect(201);

        expect(res.body.cabins).toEqual([
          expect.objectContaining({ class: 'Economy', seatsAvailable: 6 }),
          {
            id: expect.any(String),
            class: 'First',
            totalSeats: 8,
            seatsAvailable: 8,
            price: 90000,
            currency: 'USD',
            freeBagsPerPassenger: 1,
            maxBagWeightKg: 23,
          },
        ]);
      });

      it('409s for a class the flight already has', async () => {
        const { cookie, flightId } = await ownFlight();

        const res = await postCabin(cookie, flightId, cabinBody()).expect(409);

        expect(res.body.message).toBe(
          'This flight already has a Economy cabin',
        );
      });

      it('400s on a Cancelled flight', async () => {
        const { cookie, flightId } = await ownFlight();
        await flightsCollection().updateOne(
          { _id: new Types.ObjectId(flightId) },
          { $set: { status: 'Cancelled' } },
        );

        await postCabin(cookie, flightId, cabinBody({ class: 'First' })).expect(
          400,
        );
      });

      it.each([
        ['totalSeats', 0],
        ['price', 12.5],
        ['freeBagsPerPassenger', -1],
        ['maxBagWeightKg', 0],
        ['class', 'Premium'],
      ])('400s for %s = %p', async (field, value) => {
        const { cookie, flightId } = await ownFlight();

        const res = await postCabin(
          cookie,
          flightId,
          cabinBody({ class: 'First', [field]: value }),
        ).expect(400);

        expect(res.body.details).toEqual([expect.objectContaining({ field })]);
      });

      it("403s for another airline's moderator", async () => {
        const { flightId } = await ownFlight();
        const other = await ownAirline();

        await postCabin(
          other.cookie,
          flightId,
          cabinBody({ class: 'First' }),
        ).expect(403);
      });

      it('404s for an unknown flight and 400s for a malformed id', async () => {
        const { cookie } = await ownAirline();

        await postCabin(cookie, objectId(), cabinBody()).expect(404);
        await postCabin(cookie, 'nope', cabinBody()).expect(400);
      });

      it('401s for a guest', async () => {
        await ctx
          .http()
          .post(`/api/flights/${objectId()}/cabins`)
          .send(cabinBody())
          .expect(401);
      });
    });

    describe('PATCH /api/flights/:id/cabins/:cabinId', () => {
      it('raises and lowers the seats and changes the price', async () => {
        const { cookie, flightId, cabinId } = await ownFlight();
        await occupy(flightId, 2, 1);

        const raised = await patchCabin(cookie, flightId, cabinId, {
          totalSeats: 20,
          price: 17500,
        }).expect(200);
        expect(raised.body.cabins[0]).toMatchObject({
          totalSeats: 20,
          seatsAvailable: 17,
          price: 17500,
        });

        const lowered = await patchCabin(cookie, flightId, cabinId, {
          totalSeats: 3,
        }).expect(200);
        expect(lowered.body.cabins[0]).toMatchObject({
          totalSeats: 3,
          seatsAvailable: 0,
        });
      });

      it('409s below booked + held and leaves the counters unchanged', async () => {
        const { cookie, flightId, cabinId } = await ownFlight();
        await occupy(flightId, 5, 2);

        const res = await patchCabin(cookie, flightId, cabinId, {
          totalSeats: 6,
        }).expect(409);

        expect(res.body.message).toBe(
          'totalSeats cannot go below the 7 seats already booked or held',
        );
        const stored = await flightsCollection().findOne({
          _id: new Types.ObjectId(flightId),
        });
        expect(stored!.cabins[0]).toMatchObject({
          totalSeats: 10,
          seatsBooked: 5,
          seatsHeld: 2,
          seatsAvailable: 3,
        });
      });

      it('400s for an empty body or a field this route does not change', async () => {
        const { cookie, flightId, cabinId } = await ownFlight();

        await patchCabin(cookie, flightId, cabinId, {}).expect(400);
        await patchCabin(cookie, flightId, cabinId, {
          seatsAvailable: 99,
        }).expect(400);
        await patchCabin(cookie, flightId, cabinId, { price: 0 }).expect(400);
      });

      it('404s for an unknown cabin', async () => {
        const { cookie, flightId } = await ownFlight();

        const res = await patchCabin(cookie, flightId, objectId(), {
          price: 1,
        }).expect(404);

        expect(res.body.message).toBe('Cabin not found');
      });

      it("403s for another airline's moderator", async () => {
        const { flightId, cabinId } = await ownFlight();
        const other = await ownAirline();

        await patchCabin(other.cookie, flightId, cabinId, {
          price: 1,
        }).expect(403);
      });

      it('403s for a user', async () => {
        const { flightId, cabinId } = await ownFlight();

        await patchCabin(userCookie, flightId, cabinId, { price: 1 }).expect(
          403,
        );
      });
    });
  });
});

/** The real airports from Member 6's ReferenceDataService, seeded from the CSVs. */
describe('Flights with the real reference data', () => {
  let ctx: FlightsTestContext;
  let cookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext({ useFlightFakes: false });
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
    const adminCookie = await loginAdmin(ctx);
    const airline = await createAirline(ctx, adminCookie);
    cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
  });
  afterAll(() => ctx.close());

  it('creates a flight between two seeded airports with their time zones', async () => {
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', cookie)
      .send(
        flightBody({
          arrivalAirport: 'JFK',
          arrivalLocal: `${YEAR}-12-01T15:00`,
        }),
      )
      .expect(201);

    expect(res.body.departure.timeZone).toBe('Africa/Cairo');
    expect(res.body.arrival).toEqual({
      utc: `${YEAR}-12-01T20:00:00.000Z`,
      local: `${YEAR}-12-01T15:00:00`,
      timeZone: 'America/New_York',
    });
  });

  it('400s for an airport that is not seeded', async () => {
    const res = await ctx
      .http()
      .post('/api/flights')
      .set('Cookie', cookie)
      .send(flightBody({ arrivalAirport: 'XXX' }))
      .expect(400);

    expect(res.body.message).toBe(
      'arrivalAirport XXX is not in the list of airports',
    );
  });

  it('serves GET /api/airports from the seeded list', async () => {
    const res = await ctx.http().get('/api/airports').expect(200);

    expect(res.body.total).toBe(8);
  });
});

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function lastSundayOf(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0));
  return isoDate(year, month, last.getUTCDate() - last.getUTCDay());
}

function firstSundayOf(year: number, month: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1));
  return isoDate(year, month, 1 + ((7 - first.getUTCDay()) % 7));
}
