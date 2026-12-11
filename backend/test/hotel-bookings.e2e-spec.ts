import { getConnectionToken } from '@nestjs/mongoose';
import { SchedulerRegistry } from '@nestjs/schedule';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthenticatedUser } from '../src/auth/decorators';
import { HotelModeratorViewService } from '../src/hotel-bookings/hotel-moderator-view.service';
import { SearchHotelsDto } from '../src/hotel-bookings/dto/search-hotels.dto';
import {
  HotelAdminBookingsSource,
  HotelBookingActivitySource,
} from '../src/hotel-bookings/booking-sources';
import { HotelDetailsService } from '../src/hotel-bookings/hotel-details.service';
import { HotelReviewsService } from '../src/hotel-bookings/hotel-reviews.service';
import { HotelReview } from '../src/hotel-bookings/schemas/hotel-review.schema';
import {
  ModerationTarget,
  REVIEW_MODERATION,
} from '../src/moderation/moderation.ports';
import { HotelSearchService } from '../src/hotel-bookings/hotel-search.service';
import { HotelPaymentTarget } from '../src/hotel-bookings/hotel-payment-target';
import {
  HOTEL_BOOKINGS_FOR_ITINERARY,
  HotelBookingsForItinerary,
} from '../src/hotel-bookings/itinerary-bookings.port';
import { HotelReservation } from '../src/hotel-bookings/schemas/hotel-reservation.schema';
import { ProviderType, Role } from '../src/users/user.enums';
import { Hotel } from '../src/hotels/schemas/hotel.schema';
import { Room } from '../src/hotels/schemas/room.schema';
import { UsersService } from '../src/users/users.service';
import {
  ADMIN,
  createFakes,
  loginAdmin,
  login,
  registerUser,
  TestContext,
} from './helpers';
import { createModeratorCookie } from './flights/context';

/**
 * HTL-16, HTL-18 over HTTP. Holds use transactions, which need a replica set,
 * so this suite builds its own app instead of createTestContext (whose
 * standalone server cannot run transactions). Hotel data and the provider
 * check are real: Member 4's hotels module and Member 1's provider adapter.
 */
describe('Hotel bookings (e2e)', () => {
  let ctx: TestContext;
  let replSet: MongoMemoryReplSet;

  let hotelId: string;
  let roomId: string;
  let inactiveHotelId: string;
  let inactiveRoomId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = replSet.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';

    const fakes = createFakes();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();

    const connection = app.get<Connection>(getConnectionToken());
    await Promise.all(Object.values(connection.models).map((m) => m.init()));
    await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });

    // Saved straight into Member 4's collections, as the moderator would.
    const hotels = connection.model<Hotel>(Hotel.name);
    const rooms = connection.model<Room>(Room.name);
    const hotelData = {
      address: '1 Corniche',
      cityId: 'cairo',
      countryCode: 'EG',
      starClass: 4,
      policy: { checkInTime: '14:00', checkOutTime: '12:00' },
    };
    const roomData = {
      name: '101',
      type: 'Double',
      beds: 2,
      maxOccupancy: 2,
      pricePerNight: 12000,
      availability: [{ startDate: '2026-01-01', endDate: '2099-01-01' }],
    };
    const hotel = await hotels.create({ name: 'Nile View', ...hotelData });
    const closed = await hotels.create({
      name: 'Closed Inn',
      isActive: false,
      ...hotelData,
    });
    hotelId = hotel.id;
    roomId = (await rooms.create({ hotelId: hotel._id, ...roomData })).id;
    inactiveHotelId = closed.id;
    inactiveRoomId = (await rooms.create({ hotelId: closed._id, ...roomData }))
      .id;

    ctx = {
      app,
      connection,
      fakes,
      http: () => request(app.getHttpServer()),
      close: async () => {
        await app.close();
        await replSet.stop();
      },
    };
  });

  afterAll(async () => {
    await ctx?.close();
  });

  /** Next year, so the dates are never in the past when the suite runs. */
  const year = new Date().getUTCFullYear() + 1;
  const body = (overrides: Record<string, unknown> = {}) => ({
    hotelId,
    checkIn: `${year}-03-10`,
    checkOut: `${year}-03-12`,
    rooms: [{ roomId, adults: 2 }],
    ...overrides,
  });

  const asUser = async () => login(ctx, (await registerUser(ctx)).email);

  // The backend is evaluated through Swagger UI, so check what it will show.
  it('documents POST /api/hotel-bookings with every response', () => {
    const doc = SwaggerModule.createDocument(
      ctx.app,
      new DocumentBuilder().build(),
    );
    const op = (
      doc.paths['/api/hotel-bookings'] as Record<
        string,
        { responses: Record<string, unknown> }
      >
    ).post;

    expect(Object.keys(op.responses).sort()).toEqual(
      ['201', '400', '401', '403', '404', '409'].sort(),
    );
  });

  it.each([
    ['/api/hotel-bookings', 'get', ['200', '400', '401', '403']],
    ['/api/hotel-bookings/{id}', 'get', ['200', '400', '401', '403', '404']],
  ])('documents %s %s with every response', (path, method, statuses) => {
    const doc = SwaggerModule.createDocument(
      ctx.app,
      new DocumentBuilder().build(),
    );
    const op = (
      doc.paths[path] as Record<string, { responses: Record<string, unknown> }>
    )[method];

    expect(Object.keys(op.responses).sort()).toEqual([...statuses].sort());
  });

  describe('cancellation (HTL-21)', () => {
    /** A hold for its own dates, confirmed as if Stripe had succeeded. */
    const confirmed = async (cookie: string, month: string) => {
      const res = await ctx
        .http()
        .post('/api/hotel-bookings')
        .set('Cookie', cookie)
        .send(
          body({
            checkIn: `${year}-${month}-01`,
            checkOut: `${year}-${month}-03`,
          }),
        )
        .expect(201);
      await ctx.app.get(HotelPaymentTarget).confirmPaid(res.body.id, 'pay_e2e');
      return res.body.id as string;
    };

    it.each([
      [
        '/api/hotel-bookings/{id}/cancellation-quote',
        'get',
        ['200', '400', '401', '403', '404', '409'],
      ],
      [
        '/api/hotel-bookings/{id}/cancel',
        'post',
        ['200', '400', '401', '403', '404', '409'],
      ],
    ])('documents %s %s with every response', (path, method, statuses) => {
      const doc = SwaggerModule.createDocument(
        ctx.app,
        new DocumentBuilder().build(),
      );
      const op = (
        doc.paths[path] as Record<
          string,
          { responses: Record<string, unknown> }
        >
      )[method];

      expect(Object.keys(op.responses).sort()).toEqual([...statuses].sort());
    });

    it('shows the refund quote to the owner (no tiers set: 0%)', async () => {
      const cookie = await asUser();
      const id = await confirmed(cookie, '08');

      const res = await ctx
        .http()
        .get(`/api/hotel-bookings/${id}/cancellation-quote`)
        .set('Cookie', cookie)
        .expect(200);

      expect(res.body).toMatchObject({
        refundPercent: 0,
        refundAmount: 0,
        currency: 'EGP',
      });
    });

    it('requires { confirm: true } (400)', async () => {
      const cookie = await asUser();
      const id = await confirmed(cookie, '09');

      const res = await ctx
        .http()
        .post(`/api/hotel-bookings/${id}/cancel`)
        .set('Cookie', cookie)
        .send({ confirm: false })
        .expect(400);

      expect(res.body.details).toEqual([
        expect.objectContaining({ field: 'confirm' }),
      ]);
    });

    it('refuses a partial cancellation: only the whole reservation (400)', async () => {
      const cookie = await asUser();
      const id = await confirmed(cookie, '12');

      const res = await ctx
        .http()
        .post(`/api/hotel-bookings/${id}/cancel`)
        .set('Cookie', cookie)
        .send({ confirm: true, roomIds: [roomId] })
        .expect(400);

      expect(res.body.details).toEqual([
        expect.objectContaining({ field: 'roomIds' }),
      ]);
    });

    it('cancels a Confirmed reservation and frees its rooms (0% refund: no Stripe call)', async () => {
      const cookie = await asUser();
      const id = await confirmed(cookie, '10');

      const res = await ctx
        .http()
        .post(`/api/hotel-bookings/${id}/cancel`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(200);

      expect(res.body).toMatchObject({ id, status: 'Cancelled', refund: null });
    });

    it("hides another user's reservation (404)", async () => {
      const id = await confirmed(await asUser(), '11');
      // Logged in before the request starts: a login inside it closes it.
      const stranger = await asUser();

      await ctx
        .http()
        .get(`/api/hotel-bookings/${id}/cancellation-quote`)
        .set('Cookie', stranger)
        .expect(404);
    });
  });

  it('schedules the Completed job in the real app (HTL-23)', () => {
    const cron = ctx.app
      .get(SchedulerRegistry)
      .getCronJob('complete-ended-hotel-stays');

    expect(cron.cronTime.source).toBe('5 0 * * *');
    expect(cron.cronTime.timeZone).toBe('Africa/Cairo');
  });

  describe('reviewing my stay (HTL-23)', () => {
    /** A hold, paid, then marked Completed as the daily job would. */
    const completedStay = async (cookie: string, month: string) => {
      const res = await ctx
        .http()
        .post('/api/hotel-bookings')
        .set('Cookie', cookie)
        .send(
          body({
            checkIn: `${year}-${month}-15`,
            checkOut: `${year}-${month}-17`,
          }),
        )
        .expect(201);
      await ctx.app.get(HotelPaymentTarget).confirmPaid(res.body.id, 'pay_e2e');
      await ctx.connection
        .model(HotelReservation.name)
        .updateOne({ _id: res.body.id }, { status: 'Completed' });
      return res.body.id as string;
    };

    it.each([
      ['get', ['200', '400', '401', '403', '404']],
      ['post', ['201', '400', '401', '403', '404', '409']],
      ['patch', ['200', '400', '401', '403', '404', '409']],
      ['delete', ['204', '400', '401', '403', '404']],
    ])('documents %s /api/hotel-bookings/{id}/review', (method, statuses) => {
      const doc = SwaggerModule.createDocument(
        ctx.app,
        new DocumentBuilder().build(),
      );
      const op = (
        doc.paths['/api/hotel-bookings/{id}/review'] as Record<
          string,
          { responses: Record<string, unknown> }
        >
      )[method];

      expect(Object.keys(op.responses).sort()).toEqual([...statuses].sort());
    });

    it('posts, edits and deletes my review', async () => {
      const cookie = await asUser();
      const id = await completedStay(cookie, '01');
      const url = `/api/hotel-bookings/${id}/review`;

      // No review yet: the page offers "write a review".
      await ctx.http().get(url).set('Cookie', cookie).expect(404);

      const posted = await ctx
        .http()
        .post(url)
        .set('Cookie', cookie)
        .send({ rating: 4, text: 'Lovely' })
        .expect(201);
      expect(posted.body).toMatchObject({
        reservationId: id,
        rating: 4,
        text: 'Lovely',
        hidden: false,
        author: { name: 'Test User' },
      });

      const edited = await ctx
        .http()
        .patch(url)
        .set('Cookie', cookie)
        .send({ rating: 5 })
        .expect(200);
      expect(edited.body).toMatchObject({ rating: 5, text: 'Lovely' });

      // The page reads it back to show it and offer edit or delete.
      const read = await ctx.http().get(url).set('Cookie', cookie).expect(200);
      expect(read.body).toMatchObject({
        reservationId: id,
        rating: 5,
        text: 'Lovely',
        reply: null,
      });
      // Another user cannot read it (404, as for any reservation not theirs).
      const otherUser = await asUser();
      await ctx.http().get(url).set('Cookie', otherUser).expect(404);

      await ctx.http().delete(url).set('Cookie', cookie).expect(204);
      await ctx.http().delete(url).set('Cookie', cookie).expect(404);
      await ctx.http().get(url).set('Cookie', cookie).expect(404);
    });

    // Each case books its own month: the same room twice would be a 409.
    it.each([
      ['a rating of 0', { rating: 0 }, 'rating', '02'],
      ['a rating of 6', { rating: 6 }, 'rating', '05'],
      ['a rating of 4.5', { rating: 4.5 }, 'rating', '07'],
      ['no rating', { text: 'Nice' }, 'rating', '09'],
      ['1001 characters', { rating: 4, text: 'a'.repeat(1001) }, 'text', '11'],
    ])('rejects %s with 400', async (_label, review, field, month) => {
      const cookie = await asUser();
      const id = await completedStay(cookie, month);

      const res = await ctx
        .http()
        .post(`/api/hotel-bookings/${id}/review`)
        .set('Cookie', cookie)
        .send(review)
        .expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field })]),
      );
    });

    it('accepts exactly 1000 characters', async () => {
      const cookie = await asUser();
      const id = await completedStay(cookie, '03');

      await ctx
        .http()
        .post(`/api/hotel-bookings/${id}/review`)
        .set('Cookie', cookie)
        .send({ rating: 4, text: 'a'.repeat(1000) })
        .expect(201);
    });

    it('refuses a stay that is not Completed yet (409)', async () => {
      const cookie = await asUser();
      const held = await ctx
        .http()
        .post('/api/hotel-bookings')
        .set('Cookie', cookie)
        .send(body({ checkIn: `${year}-04-20`, checkOut: `${year}-04-22` }))
        .expect(201);

      await ctx
        .http()
        .post(`/api/hotel-bookings/${held.body.id}/review`)
        .set('Cookie', cookie)
        .send({ rating: 4 })
        .expect(409);
    });

    it('rejects a guest (401) and an admin (403)', async () => {
      const admin = await loginAdmin(ctx);
      const url = `/api/hotel-bookings/${new Types.ObjectId().toHexString()}/review`;

      await ctx.http().post(url).send({ rating: 4 }).expect(401);
      await ctx
        .http()
        .post(url)
        .set('Cookie', admin)
        .send({ rating: 4 })
        .expect(403);
    });
  });

  describe("the hotel moderator's reply to a review (HTL-26, Bonus)", () => {
    let moderator: string;
    let otherModerator: string;

    beforeAll(async () => {
      const admin = await loginAdmin(ctx);
      moderator = await createModeratorCookie(
        ctx,
        admin,
        hotelId,
        'HOTEL_MODERATOR',
      );
      otherModerator = await createModeratorCookie(
        ctx,
        admin,
        inactiveHotelId,
        'HOTEL_MODERATOR',
      );
    });

    const review = async () =>
      (
        await ctx.connection.model(HotelReview.name).create({
          reservationId: new Types.ObjectId(),
          hotelId: new Types.ObjectId(hotelId),
          userId: new Types.ObjectId(),
          rating: 4,
          text: 'Lovely',
        })
      ).id as string;

    it.each([
      ['post', ['201', '400', '401', '403', '404', '409']],
      ['patch', ['200', '400', '401', '403', '404']],
      ['delete', ['204', '400', '401', '403', '404']],
    ])('documents %s /api/reviews/{id}/reply', (method, statuses) => {
      const doc = SwaggerModule.createDocument(
        ctx.app,
        new DocumentBuilder().build(),
      );
      const op = (
        doc.paths['/api/reviews/{id}/reply'] as Record<
          string,
          { responses: Record<string, unknown> }
        >
      )[method];

      expect(Object.keys(op.responses).sort()).toEqual([...statuses].sort());
    });

    it('replies, edits and deletes; the public list shows the reply', async () => {
      const id = await review();
      const url = `/api/reviews/${id}/reply`;

      const posted = await ctx
        .http()
        .post(url)
        .set('Cookie', moderator)
        .send({ text: '  Thank you!  ' })
        .expect(201);
      expect(posted.body).toMatchObject({
        id,
        reply: { text: 'Thank you!' },
      });
      expect(posted.body.reply).not.toHaveProperty('moderatorId');

      // Anyone can read the hotel's reviews (HTL-24, Member 4's route).
      const list = await ctx
        .http()
        .get(`/api/hotels/${hotelId}/reviews`)
        .expect(200);
      expect(
        list.body.data.find((r: { id: string }) => r.id === id).reply,
      ).toMatchObject({ text: 'Thank you!' });

      await ctx
        .http()
        .post(url)
        .set('Cookie', moderator)
        .send({ text: 'Again' })
        .expect(409);

      const edited = await ctx
        .http()
        .patch(url)
        .set('Cookie', moderator)
        .send({ text: 'Thanks a lot' })
        .expect(200);
      expect(edited.body.reply.text).toBe('Thanks a lot');

      await ctx.http().delete(url).set('Cookie', moderator).expect(204);
      await ctx.http().delete(url).set('Cookie', moderator).expect(404);
    });

    it.each([
      ['blank text', { text: '   ' }],
      ['no text', {}],
      ['1001 characters', { text: 'a'.repeat(1001) }],
      ['an unknown field', { text: 'Hi', rating: 5 }],
    ])('rejects %s with 400', async (_label, payload) => {
      const id = await review();

      await ctx
        .http()
        .post(`/api/reviews/${id}/reply`)
        .set('Cookie', moderator)
        .send(payload)
        .expect(400);
    });

    it('accepts exactly 1000 characters', async () => {
      const id = await review();

      await ctx
        .http()
        .post(`/api/reviews/${id}/reply`)
        .set('Cookie', moderator)
        .send({ text: 'a'.repeat(1000) })
        .expect(201);
    });

    it("refuses another hotel's moderator (403)", async () => {
      const id = await review();

      await ctx
        .http()
        .post(`/api/reviews/${id}/reply`)
        .set('Cookie', otherModerator)
        .send({ text: 'Not mine' })
        .expect(403);
    });

    it('404 for an unknown or hidden review, 400 for an invalid id', async () => {
      const hidden = await review();
      await ctx.app.get(HotelReviewsService).hide(hidden);

      for (const id of [new Types.ObjectId().toHexString(), hidden]) {
        await ctx
          .http()
          .post(`/api/reviews/${id}/reply`)
          .set('Cookie', moderator)
          .send({ text: 'Hi' })
          .expect(404);
      }
      await ctx
        .http()
        .post('/api/reviews/not-an-id/reply')
        .set('Cookie', moderator)
        .send({ text: 'Hi' })
        .expect(400);
    });

    it('rejects a guest (401), and a user and an admin (403)', async () => {
      const id = await review();
      const url = `/api/reviews/${id}/reply`;

      await ctx.http().post(url).send({ text: 'Hi' }).expect(401);
      for (const cookie of [await asUser(), await loginAdmin(ctx)]) {
        await ctx
          .http()
          .post(url)
          .set('Cookie', cookie)
          .send({ text: 'Hi' })
          .expect(403);
      }
    });
  });

  // Member 7's ITN-27 (Bonus) injects this token in his ItinerariesModule, so
  // it must resolve in the real app and read a real paid booking.
  it("provides HOTEL_BOOKINGS_FOR_ITINERARY for Member 7's ITN-27", async () => {
    const { email } = await registerUser(ctx);
    const cookie = await login(ctx, email);
    const held = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body({ checkIn: `${year}-07-20`, checkOut: `${year}-07-22` }))
      .expect(201);
    await ctx.app.get(HotelPaymentTarget).confirmPaid(held.body.id, 'pay_itn');
    const user = await ctx.connection.collection('users').findOne({ email });
    const bookings = ctx.app.get<HotelBookingsForItinerary>(
      HOTEL_BOOKINGS_FOR_ITINERARY,
    );

    expect(
      await bookings.findLinkable(user!._id.toString(), held.body.id),
    ).toMatchObject({
      id: held.body.id,
      hotelId,
      checkIn: `${year}-07-20`,
      checkOut: `${year}-07-22`,
      status: 'Confirmed',
      reference: expect.stringMatching(/^HTL-/),
    });
    expect(
      await bookings.findLinkableMany(new Types.ObjectId().toHexString(), [
        held.body.id,
      ]),
    ).toEqual([]);
  });

  // Member 1 swaps his hotel stubs for these after the merge (ACC-12, ACC-17),
  // so they must resolve from the real app, exported by HotelBookingsModule.
  it("provides Member 1's two hotel booking sources in the real app", async () => {
    const { email } = await registerUser(ctx);
    const user = await ctx.connection.collection('users').findOne({ email });

    await expect(
      ctx.app
        .get(HotelBookingActivitySource)
        .hasUpcomingConfirmedBookings(user!._id.toString()),
    ).resolves.toBe(false);
    await expect(
      ctx.app.get(HotelAdminBookingsSource).list({ page: 1, pageSize: 10 }),
    ).resolves.toEqual(expect.objectContaining({ total: expect.any(Number) }));
  });

  // GEN-09: Member 8's moderation asks REVIEW_MODERATION.isReportable, which
  // uses HotelReviewsService.isPublic when it exists. A hidden review can't be
  // reported, but moderation can still find it (exists) to unhide or delete.
  it("makes a hidden review unreportable through Member 8's real moderation", async () => {
    const review = await ctx.connection.model(HotelReview.name).create({
      reservationId: new Types.ObjectId(),
      hotelId: new Types.ObjectId(hotelId),
      userId: new Types.ObjectId(),
      rating: 4,
    });
    const target = ctx.app.get<ModerationTarget>(REVIEW_MODERATION);
    const reviews = ctx.app.get(HotelReviewsService);

    expect(await target.isReportable(review.id)).toBe(true);
    await reviews.hide(review.id);
    expect(await target.isReportable(review.id)).toBe(false);
    expect(await reviews.exists(review.id)).toBe(true);
  });

  describe('search (HTL-11, HTL-12)', () => {
    // The route goes in Member 4's HotelsController; until then the service is
    // called inside the real app: Member 4's hotels, Member 6's real
    // ReferenceDataService (the city and country are saved for this test).
    it('finds the real hotel with real city and country names', async () => {
      await ctx.connection
        .collection('cities')
        .updateOne(
          { cityId: 'cairo' },
          { $set: { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' } },
          { upsert: true },
        );
      await ctx.connection
        .collection('countries')
        .updateOne(
          { code: 'EG' },
          { $set: { code: 'EG', name: 'Egypt', currency: 'EGP' } },
          { upsert: true },
        );

      const page = await ctx.app.get(HotelSearchService).search({
        cityId: 'cairo',
        checkIn: `${year}-08-24`,
        checkOut: `${year}-08-26`,
        guests: 2,
        rooms: 1,
        sortBy: 'price',
        order: 'asc',
        page: 1,
      } as SearchHotelsDto);

      expect(page.data).toEqual([
        expect.objectContaining({
          id: hotelId,
          name: 'Nile View',
          city: { id: 'cairo', name: 'Cairo' },
          country: { code: 'EG', name: 'Egypt' },
          cheapestPricePerNight: 12000,
          currency: 'EGP',
        }),
      ]);
    });

    it('rejects an unknown city with 400', async () => {
      await expect(
        ctx.app.get(HotelSearchService).search({
          cityId: 'atlantis',
          checkIn: `${year}-08-24`,
          checkOut: `${year}-08-26`,
          guests: 1,
          rooms: 1,
          sortBy: 'price',
          order: 'asc',
          page: 1,
        } as SearchHotelsDto),
      ).rejects.toMatchObject({ status: 400 });
    });

    // Over HTTP, through the route in Member 4's HotelsController.
    const searchUrl = (params: Record<string, string | number>) =>
      '/api/hotels/search?' +
      new URLSearchParams(
        Object.entries(params).map(([k, v]) => [k, String(v)]),
      ).toString();
    const validSearch = {
      cityId: 'cairo',
      checkIn: `${year}-08-24`,
      checkOut: `${year}-08-26`,
      guests: 2,
    };

    it('answers a guest (no login) over HTTP, as the search route not :id', async () => {
      const res = await ctx.http().get(searchUrl(validSearch)).expect(200);

      expect(res.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 1,
        data: [{ id: hotelId, city: { id: 'cairo', name: 'Cairo' } }],
      });
    });

    it.each([
      ['no guests', { ...validSearch, guests: undefined }, 'guests'],
      ['guests 0', { ...validSearch, guests: 0 }, 'guests'],
      ['rooms 0', { ...validSearch, rooms: 0 }, 'rooms'],
      ['minRating 6', { ...validSearch, minRating: 6 }, 'minRating'],
      ['a negative price', { ...validSearch, minPrice: -1 }, 'minPrice'],
      ['an unknown sort', { ...validSearch, sortBy: 'stars' }, 'sortBy'],
      ['an unknown order', { ...validSearch, order: 'up' }, 'order'],
      ['an unknown filter', { ...validSearch, wifi: 'yes' }, 'wifi'],
      [
        'minPrice above maxPrice',
        { ...validSearch, minPrice: 9, maxPrice: 8 },
        'maxPrice',
      ],
      [
        'both city and country',
        { ...validSearch, countryCode: 'EG' },
        'cityId',
      ],
      ['an unknown city', { ...validSearch, cityId: 'atlantis' }, 'cityId'],
    ])(
      'rejects %s with the shared 400 shape',
      async (_label, params, field) => {
        const clean = Object.fromEntries(
          Object.entries(params).filter(([, v]) => v !== undefined),
        ) as Record<string, string | number>;

        const res = await ctx.http().get(searchUrl(clean)).expect(400);

        expect(res.body).toMatchObject({
          statusCode: 400,
          error: 'Bad Request',
        });
        expect(res.body.details).toEqual(
          expect.arrayContaining([expect.objectContaining({ field })]),
        );
      },
    );

    it('documents GET /api/hotels/search with its responses and filters', () => {
      const doc = SwaggerModule.createDocument(
        ctx.app,
        new DocumentBuilder().build(),
      );
      const op = (
        doc.paths['/api/hotels/search'] as Record<
          string,
          {
            responses: Record<string, unknown>;
            parameters: { name: string }[];
          }
        >
      ).get;

      expect(Object.keys(op.responses).sort()).toEqual(['200', '400']);
      expect(op.parameters.map((p) => p.name)).toEqual(
        expect.arrayContaining([
          'cityId',
          'countryCode',
          'checkIn',
          'checkOut',
          'guests',
          'rooms',
          'minPrice',
          'maxPrice',
          'minRating',
          'sortBy',
          'order',
          // `page` comes from the shared PageQueryDto, which the Swagger
          // plugin documents in `nest build` only (not under ts-jest).
        ]),
      );
    });
  });

  describe('details page and free rooms (HTL-02, HTL-15)', () => {
    // The routes go in Member 4's HotelsController; until then the service is
    // called inside the real app, on Member 4's real hotel and room.
    it("shows a real hotel's details and its free room", async () => {
      const details = await ctx.app.get(HotelDetailsService).details(hotelId, {
        // No other test books these dates for this room.
        checkIn: `${year}-08-20`,
        checkOut: `${year}-08-22`,
      });

      expect(details).toMatchObject({
        name: 'Nile View',
        isActive: true,
        cityId: 'cairo',
        policy: { checkInTime: '14:00', checkOutTime: '12:00' },
        availableRooms: {
          nights: 2,
          total: 1,
          data: [{ id: roomId, totalStayPrice: 24000 }],
        },
      });
    });

    it('shows a deactivated hotel with no free rooms', async () => {
      const details = await ctx.app
        .get(HotelDetailsService)
        .details(inactiveHotelId, {
          checkIn: `${year}-12-01`,
          checkOut: `${year}-12-03`,
        });

      expect(details.isActive).toBe(false);
      expect(details.availableRooms?.total).toBe(0);
    });
  });

  describe("the hotel's reservations for its moderator (HTL-22)", () => {
    // The route goes in Member 4's HotelsController; until then the service is
    // called directly, inside the real app with Member 1's User model.
    it("lists this hotel's reservations with the guest's name and email", async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await ctx
        .http()
        .post('/api/hotel-bookings')
        .set('Cookie', cookie)
        .send(body({ checkIn: `${year}-06-10`, checkOut: `${year}-06-12` }))
        .expect(201);
      const moderator = {
        id: new Types.ObjectId().toHexString(),
        role: Role.HOTEL_MODERATOR,
        assignedProvider: { type: ProviderType.HOTEL, id: hotelId },
      } as AuthenticatedUser;

      const page = await ctx.app
        .get(HotelModeratorViewService)
        .listForHotel(moderator, hotelId, {
          page: 1,
          status: 'Pending Payment',
        });

      expect(page.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            checkIn: `${year}-06-10`,
            guest: expect.objectContaining({ name: 'Test User', email }),
          }),
        ]),
      );
    });
  });

  describe('my reservations (HTL-20)', () => {
    it('rejects a guest with 401', async () => {
      await ctx.http().get('/api/hotel-bookings').expect(401);
    });

    it('rejects an admin with 403: only registered users have reservations', async () => {
      const cookie = await loginAdmin(ctx);

      await ctx
        .http()
        .get('/api/hotel-bookings')
        .set('Cookie', cookie)
        .expect(403);
      await ctx
        .http()
        .get(`/api/hotel-bookings/${new Types.ObjectId().toHexString()}`)
        .set('Cookie', cookie)
        .expect(403);
    });

    it('rejects an unknown group with 400', async () => {
      const cookie = await asUser();

      const res = await ctx
        .http()
        .get('/api/hotel-bookings?group=Soon')
        .set('Cookie', cookie)
        .expect(400);

      expect(res.body.details).toEqual([
        expect.objectContaining({ field: 'group' }),
      ]);
    });

    it('shows a new hold in Upcoming, and its details to its owner only', async () => {
      const owner = await asUser();
      const stranger = await asUser();
      const held = await ctx
        .http()
        .post('/api/hotel-bookings')
        .set('Cookie', owner)
        .send(body({ checkIn: `${year}-07-01`, checkOut: `${year}-07-04` }))
        .expect(201);

      const list = await ctx
        .http()
        .get('/api/hotel-bookings')
        .set('Cookie', owner)
        .expect(200);
      expect(list.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 1,
        data: [
          { id: held.body.id, status: 'Pending Payment', reference: null },
        ],
      });

      const past = await ctx
        .http()
        .get('/api/hotel-bookings?group=Past')
        .set('Cookie', owner)
        .expect(200);
      expect(past.body.total).toBe(0);

      await ctx
        .http()
        .get(`/api/hotel-bookings/${held.body.id}`)
        .set('Cookie', owner)
        .expect(200);
      await ctx
        .http()
        .get(`/api/hotel-bookings/${held.body.id}`)
        .set('Cookie', stranger)
        .expect(404);
    });

    it('rejects an invalid id with 400', async () => {
      const cookie = await asUser();

      await ctx
        .http()
        .get('/api/hotel-bookings/not-an-id')
        .set('Cookie', cookie)
        .expect(400);
    });
  });

  it('rejects a guest with 401', async () => {
    await ctx.http().post('/api/hotel-bookings').send(body()).expect(401);
  });

  it('rejects an admin with 403: only registered users book', async () => {
    const cookie = await loginAdmin(ctx);

    await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body())
      .expect(403);
  });

  it('holds the room for a registered user (201)', async () => {
    const cookie = await asUser();

    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body({ checkIn: `${year}-04-01`, checkOut: `${year}-04-03` }))
      .expect(201);

    expect(res.body).toMatchObject({
      status: 'Pending Payment',
      reference: null,
      nights: 2,
      totalAmount: 24000,
      currency: 'EGP',
      rooms: [{ roomId, name: '101', adults: 2, childAges: [] }],
      policy: { checkInTime: '14:00', checkOutTime: '12:00' },
    });
  });

  it('rejects a second hold on the same nights with 409', async () => {
    const dates = { checkIn: `${year}-05-01`, checkOut: `${year}-05-03` };
    const first = await asUser();
    const second = await asUser();
    await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', first)
      .send(body(dates))
      .expect(201);

    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', second)
      .send(body(dates))
      .expect(409);

    expect(res.body).toMatchObject({ statusCode: 409, error: 'Conflict' });
  });

  // Functions, because roomId is only known once beforeAll has run.
  it.each([
    ['an invalid hotel id', () => ({ hotelId: 'nope' }), 'hotelId'],
    ['no rooms', () => ({ rooms: [] }), 'rooms'],
    [
      'a child aged 18',
      () => ({ rooms: [{ roomId, adults: 1, childAges: [18] }] }),
      'rooms.0.childAges',
    ],
    ['an unknown field', () => ({ promoCode: 'X' }), 'promoCode'],
    [
      "another hotel's room",
      () => ({ rooms: [{ roomId: inactiveRoomId, adults: 1 }] }),
      'rooms.0.roomId',
    ],
  ])('rejects %s with the shared 400 shape', async (_label, change, field) => {
    const cookie = await asUser();
    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body(change()))
      .expect(400);

    expect(res.body).toMatchObject({
      statusCode: 400,
      message: 'Validation failed',
      error: 'Bad Request',
    });
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
  });

  it('rejects a deactivated hotel with 409 (ACC-15, real provider check)', async () => {
    const cookie = await asUser();

    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(
        body({
          hotelId: inactiveHotelId,
          rooms: [{ roomId: inactiveRoomId, adults: 1 }],
        }),
      )
      .expect(409);

    expect(res.body.message).toMatch(/deactivated/);
  });

  it('rejects an unknown hotel with 404', async () => {
    const cookie = await asUser();

    await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body({ hotelId: new Types.ObjectId().toHexString() }))
      .expect(404);
  });

  it('rejects a check-in in the past with a field error', async () => {
    const cookie = await asUser();
    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body({ checkIn: '2020-01-01', checkOut: '2020-01-03' }))
      .expect(400);

    expect(res.body.details).toEqual([
      { field: 'checkIn', messages: ['checkIn cannot be in the past'] },
    ]);
  });
});
