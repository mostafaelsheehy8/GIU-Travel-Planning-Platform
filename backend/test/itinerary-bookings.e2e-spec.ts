import { Types } from 'mongoose';
import { login, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const ITINERARIES = '/api/itineraries';

interface Detail {
  field: string;
  messages: string[];
}
const fieldsOf = (body: { details: Detail[] }) =>
  body.details.map((detail) => detail.field);

interface Link {
  id: string;
  type: string;
  dayId: string;
  dayNumber: number;
  date: string;
  status: string;
  counted: boolean;
  amount: { amount: number; currency: string } | null;
}

interface Totals {
  currency: string;
  byCategory: Record<string, number>;
  total: number;
}

const newId = () => new Types.ObjectId().toString();

describe('Itineraries: linked bookings (ITN-27)', () => {
  let ctx: ItinerariesTestContext;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
  }, 120_000);

  afterAll(() => ctx.close());

  const bookings = () => ctx.itineraryFakes.bookings;

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { userId: id, cookie: await login(ctx, email) };
  }

  /**
   * A new user with a three-day itinerary: day 1 2026-12-30 (Cairo), day 2
   * 2026-12-31 (Dubai), day 3 2027-01-01 (London).
   */
  async function newItinerary() {
    const user = await newUser();
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', user.cookie)
      .send({
        title: 'Booked trip',
        countryCodes: ['EG'],
        startDate: '2026-12-30',
      })
      .expect(201);
    const id = created.body.id as string;
    let dayIds: string[] = [];
    for (const cityId of ['cairo', 'dubai', 'london']) {
      const day = await ctx
        .http()
        .post(`${ITINERARIES}/${id}/days`)
        .set('Cookie', user.cookie)
        .send({ cityId })
        .expect(201);
      dayIds = day.body.days.map((d: { id: string }) => d.id);
    }
    return { ...user, id, dayIds };
  }
  type Trip = Awaited<ReturnType<typeof newItinerary>>;

  const link = (cookie: string, id: string, body: object, status = 201) =>
    ctx
      .http()
      .post(`${ITINERARIES}/${id}/bookings`)
      .set('Cookie', cookie)
      .send(body)
      .expect(status);

  const linkStay = (
    cookie: string,
    id: string,
    bookingId: string,
    status = 201,
  ) => link(cookie, id, { type: 'hotel', bookingId }, status);

  const linkTrip = (
    cookie: string,
    id: string,
    bookingId: string,
    status = 201,
  ) => link(cookie, id, { type: 'flight', bookingId }, status);

  const list = async (cookie: string, id: string) =>
    (
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}/bookings`)
        .set('Cookie', cookie)
        .expect(200)
    ).body as Link[];

  const summary = async (cookie: string, id: string) =>
    (
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}/budget-summary?currency=USD`)
        .set('Cookie', cookie)
        .expect(200)
    ).body;

  const unlink = (cookie: string, id: string, linkId: string, status = 204) =>
    ctx
      .http()
      .delete(`${ITINERARIES}/${id}/bookings/${linkId}`)
      .set('Cookie', cookie)
      .expect(status);

  /** Adds a Confirmed stay checking in on `checkIn` and links it. */
  async function linkedStay(trip: Trip, checkIn = '2026-12-31') {
    const stayId = newId();
    bookings().addStay(trip.userId, { id: stayId, checkIn });
    const res = await linkStay(trip.cookie, trip.id, stayId);
    return { stayId, linkId: res.body.id as string };
  }

  const usdTotals = (body: { totals: Totals[] }) =>
    body.totals.find((totals) => totals.currency === 'USD');

  describe('POST /api/itineraries/:id/bookings: a hotel stay', () => {
    it('links it to the day of its check-in and lists it', async () => {
      const trip = await newItinerary();
      const stayId = newId();
      bookings().addStay(trip.userId, {
        id: stayId,
        checkIn: '2026-12-31',
        checkOut: '2027-01-02',
        reference: 'HTL-000042',
        hotelName: 'Burj View',
      });

      const res = await linkStay(trip.cookie, trip.id, stayId);

      expect(res.body).toMatchObject({
        type: 'hotel',
        dayId: trip.dayIds[1],
        dayNumber: 2,
        date: '2026-12-31',
        status: 'Confirmed',
        counted: true,
        reference: 'HTL-000042',
        amount: { amount: 24000, currency: 'USD' },
        hotel: {
          hotelName: 'Burj View',
          checkIn: '2026-12-31',
          checkOut: '2027-01-02',
        },
        flight: null,
      });
      expect(typeof res.body.id).toBe('string');

      const listed = await list(trip.cookie, trip.id);
      expect(listed).toEqual([res.body]);
    });

    it('is 409 when the same stay is linked twice', async () => {
      const trip = await newItinerary();
      const { stayId } = await linkedStay(trip);

      await linkStay(trip.cookie, trip.id, stayId, 409);

      expect(await list(trip.cookie, trip.id)).toHaveLength(1);
    });
  });

  describe('POST /api/itineraries/:id/bookings: a flight trip', () => {
    it('links a round trip once, from either leg, on the outbound day', async () => {
      const trip = await newItinerary();
      const outboundId = newId();
      const returnId = newId();
      bookings().addTrip(
        trip.userId,
        {
          id: outboundId,
          returnLocalDate: '2027-01-01',
          flightNumbers: ['MS777', 'MS778'],
        },
        [outboundId, returnId],
      );

      const res = await linkTrip(trip.cookie, trip.id, returnId);

      expect(res.body).toMatchObject({
        type: 'flight',
        dayId: trip.dayIds[0],
        dayNumber: 1,
        date: '2026-12-30',
        status: 'Confirmed',
        counted: true,
        amount: { amount: 50000, currency: 'USD' },
        hotel: null,
        flight: {
          flightNumbers: ['MS777', 'MS778'],
          departureDate: '2026-12-30',
          returnDate: '2027-01-01',
          returnDayNumber: 3,
        },
      });

      // The same trip, found from its outbound leg, is already linked.
      await linkTrip(trip.cookie, trip.id, outboundId, 409);
      expect(await list(trip.cookie, trip.id)).toHaveLength(1);
    });

    it('has no return day for a one-way trip', async () => {
      const trip = await newItinerary();
      const tripId = newId();
      bookings().addTrip(trip.userId, { id: tripId });

      const res = await linkTrip(trip.cookie, trip.id, tripId);

      expect(res.body.flight).toMatchObject({
        returnDate: null,
        returnDayNumber: null,
      });
    });
  });

  describe('the status of the booking', () => {
    it('links a Completed booking', async () => {
      const trip = await newItinerary();
      const stayId = newId();
      bookings().addStay(trip.userId, { id: stayId, status: 'Completed' });

      const res = await linkStay(trip.cookie, trip.id, stayId);

      expect(res.body).toMatchObject({ status: 'Completed', counted: true });
    });

    it.each(['Pending Payment', 'Cancelled', 'Expired'] as const)(
      'refuses a %s booking with 409',
      async (status) => {
        const trip = await newItinerary();
        const stayId = newId();
        const tripId = newId();
        bookings().addStay(trip.userId, { id: stayId, status });
        bookings().addTrip(trip.userId, { id: tripId, status });

        await linkStay(trip.cookie, trip.id, stayId, 409);
        await linkTrip(trip.cookie, trip.id, tripId, 409);

        expect(await list(trip.cookie, trip.id)).toEqual([]);
      },
    );
  });

  describe('which booking and which day', () => {
    it('is 404 for an unknown booking', async () => {
      const trip = await newItinerary();

      await linkStay(trip.cookie, trip.id, newId(), 404);
      await linkTrip(trip.cookie, trip.id, newId(), 404);
    });

    it("is 404 for another user's booking", async () => {
      const trip = await newItinerary();
      const other = await newUser();
      const stayId = newId();
      const tripId = newId();
      bookings().addStay(other.userId, { id: stayId });
      bookings().addTrip(other.userId, { id: tripId });

      await linkStay(trip.cookie, trip.id, stayId, 404);
      await linkTrip(trip.cookie, trip.id, tripId, 404);
    });

    it('is 400 for a malformed booking id', async () => {
      const trip = await newItinerary();

      const res = await link(
        trip.cookie,
        trip.id,
        { type: 'hotel', bookingId: 'not-an-id' },
        400,
      );

      expect(fieldsOf(res.body)).toContain('bookingId');
    });

    it('is 400 for a bad type', async () => {
      const trip = await newItinerary();

      const res = await link(
        trip.cookie,
        trip.id,
        { type: 'train', bookingId: newId() },
        400,
      );

      expect(fieldsOf(res.body)).toContain('type');
    });

    it('is 400 when the itinerary has no day on the booking date', async () => {
      const trip = await newItinerary();
      const stayId = newId();
      const tripId = newId();
      bookings().addStay(trip.userId, { id: stayId, checkIn: '2026-12-25' });
      bookings().addTrip(trip.userId, {
        id: tripId,
        departureLocalDate: '2027-02-01',
      });

      await linkStay(trip.cookie, trip.id, stayId, 400);
      await linkTrip(trip.cookie, trip.id, tripId, 400);

      expect(await list(trip.cookie, trip.id)).toEqual([]);
    });
  });

  describe('the budget', () => {
    it('counts a stay as accommodation and a flight as intercity transport', async () => {
      const trip = await newItinerary();
      await linkedStay(trip); // 24000 on day 2
      const tripId = newId();
      bookings().addTrip(trip.userId, { id: tripId }); // 50000 on day 1
      await linkTrip(trip.cookie, trip.id, tripId);

      const body = await summary(trip.cookie, trip.id);

      expect(usdTotals(body)).toMatchObject({
        total: 74000,
        byCategory: { accommodation: 24000, intercityTransport: 50000 },
      });
      const [day1, day2, day3] = body.days;
      expect(usdTotals(day1)).toMatchObject({
        total: 50000,
        byCategory: { intercityTransport: 50000, accommodation: 0 },
      });
      expect(usdTotals(day2)).toMatchObject({
        total: 24000,
        byCategory: { accommodation: 24000, intercityTransport: 0 },
      });
      expect(day3.totals).toEqual([]);
      expect(day1.bookings.map((b: Link) => b.type)).toEqual(['flight']);
      expect(day2.bookings.map((b: Link) => b.type)).toEqual(['hotel']);
      expect(day3.bookings).toEqual([]);
    });

    it('still lists a booking cancelled after linking, but stops counting it', async () => {
      const trip = await newItinerary();
      const { stayId } = await linkedStay(trip);
      expect(usdTotals(await summary(trip.cookie, trip.id))?.total).toBe(24000);

      bookings().updateStay(stayId, { status: 'Cancelled' });

      const listed = await list(trip.cookie, trip.id);
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({ status: 'Cancelled', counted: false });
      const body = await summary(trip.cookie, trip.id);
      expect(usdTotals(body)).toBeUndefined();
      expect(body.days[1].bookings).toHaveLength(1);
    });

    it('shows a booking the module no longer returns as Unavailable', async () => {
      const trip = await newItinerary();
      await linkedStay(trip);
      bookings().hotelStays.findLinkableMany.mockResolvedValueOnce([]);

      const listed = await list(trip.cookie, trip.id);

      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        status: 'Unavailable',
        counted: false,
        amount: null,
      });
    });
  });

  describe('DELETE /api/itineraries/:id/bookings/:linkId', () => {
    it('unlinks it, so the list is empty and the total drops', async () => {
      const trip = await newItinerary();
      const { linkId } = await linkedStay(trip);
      expect(usdTotals(await summary(trip.cookie, trip.id))?.total).toBe(24000);

      await unlink(trip.cookie, trip.id, linkId);

      expect(await list(trip.cookie, trip.id)).toEqual([]);
      expect(usdTotals(await summary(trip.cookie, trip.id))).toBeUndefined();
    });

    it('is 404 when unlinked again', async () => {
      const trip = await newItinerary();
      const { linkId } = await linkedStay(trip);
      await unlink(trip.cookie, trip.id, linkId);

      await unlink(trip.cookie, trip.id, linkId, 404);
    });

    it('is 400 for a malformed link id', async () => {
      const trip = await newItinerary();

      await unlink(trip.cookie, trip.id, 'nope', 400);
    });
  });

  describe('when the itinerary changes', () => {
    it('deletes the link with its day', async () => {
      const trip = await newItinerary();
      await linkedStay(trip); // on day 2

      await ctx
        .http()
        .delete(`${ITINERARIES}/${trip.id}/days/${trip.dayIds[1]}`)
        .set('Cookie', trip.cookie)
        .send({ confirm: true })
        .expect(200);

      expect(await list(trip.cookie, trip.id)).toEqual([]);
    });

    it('moves the link with its day when the day is reordered', async () => {
      const trip = await newItinerary();
      await linkedStay(trip); // on day 2

      await ctx
        .http()
        .patch(`${ITINERARIES}/${trip.id}/days/reorder`)
        .set('Cookie', trip.cookie)
        .send({ dayId: trip.dayIds[1], position: 3 })
        .expect(200);

      const [moved] = await list(trip.cookie, trip.id);
      expect(moved.dayId).toBe(trip.dayIds[1]);
      expect(moved.dayNumber).toBe(3);
    });

    it('keeps the link on the same day when the start date changes', async () => {
      const trip = await newItinerary();
      await linkedStay(trip); // on day 2

      await ctx
        .http()
        .patch(`${ITINERARIES}/${trip.id}`)
        .set('Cookie', trip.cookie)
        .send({ startDate: '2027-02-10' })
        .expect(200);

      const [kept] = await list(trip.cookie, trip.id);
      expect(kept.dayId).toBe(trip.dayIds[1]);
      expect(kept.dayNumber).toBe(2);
      expect(kept.date).toBe('2027-02-11');
    });

    it('deletes its links with the itinerary', async () => {
      const trip = await newItinerary();
      await linkedStay(trip);
      const links = ctx.connection.collection('itinerary_booking_links');
      const mine = { itineraryId: new Types.ObjectId(trip.id) };
      expect(await links.countDocuments(mine)).toBe(1);

      await ctx
        .http()
        .delete(`${ITINERARIES}/${trip.id}`)
        .set('Cookie', trip.cookie)
        .send({ confirm: true })
        .expect(204);

      expect(await links.countDocuments(mine)).toBe(0);
    });
  });

  describe('public view and clones', () => {
    it('leaves the booking out of the public budget', async () => {
      const trip = await newItinerary();
      await linkedStay(trip);
      await ctx
        .http()
        .patch(`${ITINERARIES}/${trip.id}`)
        .set('Cookie', trip.cookie)
        .send({ visibility: 'PUBLIC' })
        .expect(200);

      const res = await ctx
        .http()
        .get(`${ITINERARIES}/public/${trip.id}`)
        .expect(200);

      expect(res.body.budget.totals).toEqual([]);
      for (const day of res.body.budget.days) {
        expect(day.bookings).toEqual([]);
      }
    });

    it('is not copied into a clone', async () => {
      const trip = await newItinerary();
      await linkedStay(trip);
      await ctx
        .http()
        .patch(`${ITINERARIES}/${trip.id}`)
        .set('Cookie', trip.cookie)
        .send({ visibility: 'PUBLIC' })
        .expect(200);
      const other = await newUser();

      const copy = await ctx
        .http()
        .post(`${ITINERARIES}/${trip.id}/clone`)
        .set('Cookie', other.cookie)
        .expect(201);

      expect(await list(other.cookie, copy.body.id as string)).toEqual([]);
      expect(await list(trip.cookie, trip.id)).toHaveLength(1);
    });
  });

  describe('access', () => {
    it('is 401 without a login', async () => {
      const id = newId();

      await ctx.http().post(`${ITINERARIES}/${id}/bookings`).expect(401);
      await ctx.http().get(`${ITINERARIES}/${id}/bookings`).expect(401);
      await ctx
        .http()
        .delete(`${ITINERARIES}/${id}/bookings/${newId()}`)
        .expect(401);
    });

    it("is 403 on another user's itinerary", async () => {
      const trip = await newItinerary();
      const { linkId } = await linkedStay(trip);
      const other = await newUser();
      const stayId = newId();
      bookings().addStay(other.userId, { id: stayId });

      await linkStay(other.cookie, trip.id, stayId, 403);
      await ctx
        .http()
        .get(`${ITINERARIES}/${trip.id}/bookings`)
        .set('Cookie', other.cookie)
        .expect(403);
      await unlink(other.cookie, trip.id, linkId, 403);
      expect(await list(trip.cookie, trip.id)).toHaveLength(1);
    });

    it('is 404 for an unknown itinerary', async () => {
      const user = await newUser();
      const id = newId();

      await linkStay(user.cookie, id, newId(), 404);
      await ctx
        .http()
        .get(`${ITINERARIES}/${id}/bookings`)
        .set('Cookie', user.cookie)
        .expect(404);
      await unlink(user.cookie, id, newId(), 404);
    });

    it('is 400 for a malformed itinerary id', async () => {
      const user = await newUser();

      await linkStay(user.cookie, 'nope', newId(), 400);
      await ctx
        .http()
        .get(`${ITINERARIES}/nope/bookings`)
        .set('Cookie', user.cookie)
        .expect(400);
      await unlink(user.cookie, 'nope', newId(), 400);
    });
  });

  describe('PDF', () => {
    it('still downloads with a linked booking', async () => {
      const trip = await newItinerary();
      await linkedStay(trip);

      const res = await ctx
        .http()
        .get(`${ITINERARIES}/${trip.id}/pdf`)
        .set('Cookie', trip.cookie)
        .expect(200);

      expect(res.headers['content-type']).toMatch(/^application\/pdf/);
    });
  });
});
