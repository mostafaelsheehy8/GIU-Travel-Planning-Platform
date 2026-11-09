import { getConnectionToken } from '@nestjs/mongoose';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { ReservationInventoryService } from '../src/hotel-bookings/reservation-inventory.service';
import { RESERVATION_INVENTORY } from '../src/hotels/hotels.ports';
import { Hotel } from '../src/hotels/schemas/hotel.schema';
import { UsersService } from '../src/users/users.service';
import {
  ADMIN,
  createFakes,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';
import { loginHotelModerator } from './hotels/context';

/**
 * The hotels module with Member 5's real RESERVATION_INVENTORY: the whole
 * AppModule, nothing replaced. Checks that the two modules, which import each
 * other through forwardRef, start together (Member 1's request), and that
 * blocks, deactivation, deletion and the status grid use the real room-night
 * locks and reservations. Holds use transactions, so this needs a replica set;
 * test/hotels.e2e-spec.ts covers the rules with a fake instead.
 */
describe('Hotels with Member 5 reservation inventory (e2e)', () => {
  let ctx: TestContext;
  let replSet: MongoMemoryReplSet;
  let hotelId: string;
  let roomId: string;
  let moderator: string;

  /** Next year, so the dates are never in the past when the suite runs. */
  const year = new Date().getUTCFullYear() + 1;
  const d = (monthDay: string) => `${year}-${monthDay}`;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = replSet.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();

    const connection = app.get<Connection>(getConnectionToken());
    await Promise.all(Object.values(connection.models).map((m) => m.init()));
    await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });

    ctx = {
      app,
      connection,
      fakes: createFakes(),
      http: () => request(app.getHttpServer()),
      close: async () => {
        await app.close();
        await replSet.stop();
      },
    };

    // Saved directly: POST /hotels needs Member 6's city lookup, still a stub.
    const hotel = await connection.model<Hotel>(Hotel.name).create({
      name: 'Nile View',
      address: '1 Corniche',
      cityId: 'cairo',
      countryCode: 'EG',
      starClass: 4,
    });
    hotelId = hotel.id;
    moderator = await loginHotelModerator(ctx, await loginAdmin(ctx), hotelId);

    await ctx
      .http()
      .put(`/api/hotels/${hotelId}/policies`)
      .set('Cookie', moderator)
      .send({
        checkInTime: '14:00',
        checkOutTime: '12:00',
        cancellationTiers: [],
      })
      .expect(200);
    const room = await ctx
      .http()
      .post(`/api/hotels/${hotelId}/rooms`)
      .set('Cookie', moderator)
      .send({
        name: '101',
        type: 'Double',
        beds: 2,
        maxOccupancy: 2,
        pricePerNight: 12000,
      })
      .expect(201);
    roomId = room.body.id;
    await ctx
      .http()
      .post(`/api/hotels/${hotelId}/rooms/${roomId}/availability`)
      .set('Cookie', moderator)
      .send({ startDate: d('01-01'), endDate: d('12-31') })
      .expect(201);
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
  });

  const changeRange = (body: Record<string, unknown>) =>
    ctx
      .http()
      .patch(`/api/hotels/${hotelId}/rooms/${roomId}/availability`)
      .set('Cookie', moderator)
      .send(body);
  const block = (startDate: string, endDate: string) =>
    changeRange({ action: 'block', startDate, endDate });
  const lockCount = () =>
    ctx.connection.collection('roomnightlocks').countDocuments();

  it('starts with both modules and uses Member 5 service for the port', () => {
    expect(ctx.app.get(RESERVATION_INVENTORY)).toBe(
      ctx.app.get(ReservationInventoryService),
    );
  });

  it('blocks with real locks, refuses a second block and frees nights on unblock', async () => {
    const first = await block(d('02-01'), d('02-04')).expect(200);
    const blockId = first.body.blocks[0].id;
    expect(await lockCount()).toBe(3);

    const again = await block(d('02-03'), d('02-05')).expect(409);
    expect(again.body.message).toBe(
      `The night of ${d('02-03')} is already blocked`,
    );
    expect(await lockCount()).toBe(3);

    await changeRange({ action: 'unblock', blockId }).expect(200);
    expect(await lockCount()).toBe(0);
    await block(d('02-03'), d('02-05')).expect(200);
  });

  describe('with a real hold on the room', () => {
    beforeAll(async () => {
      const guest = await login(ctx, (await registerUser(ctx)).email);
      await ctx
        .http()
        .post('/api/hotel-bookings')
        .set('Cookie', guest)
        .send({
          hotelId,
          checkIn: d('03-10'),
          checkOut: d('03-12'),
          rooms: [{ roomId, adults: 2 }],
        })
        .expect(201);
    });

    it('refuses to block the held nights', async () => {
      const res = await block(d('03-11'), d('03-13')).expect(409);
      expect(res.body.message).toBe(
        `The night of ${d('03-11')} is held by a reservation waiting for payment`,
      );
    });

    it('shows the held nights as Booked in the status grid', async () => {
      const res = await ctx
        .http()
        .get(`/api/hotels/${hotelId}/availability`)
        .query({ from: d('03-09'), to: d('03-13') })
        .set('Cookie', moderator)
        .expect(200);

      expect(
        res.body.data[0].nights.map((n: { status: string }) => n.status),
      ).toEqual(['Available', 'Booked', 'Booked', 'Available']);
    });

    it('refuses to deactivate or delete the room', async () => {
      await ctx
        .http()
        .patch(`/api/hotels/${hotelId}/rooms/${roomId}`)
        .set('Cookie', moderator)
        .send({ isActive: false })
        .expect(409);
      await ctx
        .http()
        .delete(`/api/hotels/${hotelId}/rooms/${roomId}`)
        .set('Cookie', moderator)
        .expect(409);

      const room = await ctx
        .http()
        .get(`/api/hotels/${hotelId}/rooms`)
        .set('Cookie', moderator)
        .expect(200);
      expect(room.body.data[0].isActive).toBe(true);
    });
  });

  // Member 5's routes in HotelsController: the logic is his and tested in
  // hotel-bookings; these check routing, access and Swagger.
  describe("Member 5's routes in the hotels controller", () => {
    const unknownId = new Types.ObjectId().toString();
    let closedHotelId: string;
    let otherModerator: string;

    beforeAll(async () => {
      const hotels = ctx.connection.model<Hotel>(Hotel.name);
      const closed = await hotels.create({
        name: 'Closed Inn',
        address: '2 Corniche',
        cityId: 'cairo',
        countryCode: 'EG',
        starClass: 3,
        isActive: false,
      });
      closedHotelId = closed.id;
      otherModerator = await loginHotelModerator(
        ctx,
        await loginAdmin(ctx),
        closedHotelId,
      );
    });

    describe('GET /hotels/:id (HTL-02)', () => {
      it('is open to guests', async () => {
        const res = await ctx.http().get(`/api/hotels/${hotelId}`).expect(200);
        expect(res.body).toMatchObject({
          id: hotelId,
          name: 'Nile View',
          isActive: true,
          availableRooms: null,
        });
      });

      it('returns a deactivated hotel with isActive false', async () => {
        const res = await ctx
          .http()
          .get(`/api/hotels/${closedHotelId}`)
          .expect(200);
        expect(res.body.isActive).toBe(false);
      });

      it('returns 404 for an unknown hotel and 400 for a malformed id', async () => {
        await ctx.http().get(`/api/hotels/${unknownId}`).expect(404);
        await ctx.http().get('/api/hotels/not-an-id').expect(400);
      });
    });

    describe('GET /hotels/:id/rooms/available (HTL-15)', () => {
      it('is open to guests and is not taken by a :roomId route', async () => {
        const res = await ctx
          .http()
          .get(`/api/hotels/${hotelId}/rooms/available`)
          .query({ checkIn: d('06-01'), checkOut: d('06-03') })
          .expect(200);
        expect(res.body.data).toEqual([
          expect.objectContaining({
            id: roomId,
            name: '101',
            totalStayPrice: 24000,
          }),
        ]);
      });

      it('leaves out a room held for those nights', async () => {
        const res = await ctx
          .http()
          .get(`/api/hotels/${hotelId}/rooms/available`)
          .query({ checkIn: d('03-10'), checkOut: d('03-12') })
          .expect(200);
        expect(res.body.data).toEqual([]);
      });

      it('returns 404 for an unknown hotel', async () => {
        await ctx
          .http()
          .get(`/api/hotels/${unknownId}/rooms/available`)
          .query({ checkIn: d('06-01'), checkOut: d('06-03') })
          .expect(404);
      });
    });

    describe('GET /hotels/:id/reservations (HTL-22)', () => {
      const list = (id: string, cookie?: string) => {
        const req = ctx.http().get(`/api/hotels/${id}/reservations`);
        return cookie ? req.set('Cookie', cookie) : req;
      };

      it("lists the hotel's reservations for its moderator", async () => {
        const res = await list(hotelId, moderator).expect(200);
        expect(res.body.data).toEqual([
          expect.objectContaining({
            status: 'Pending Payment',
            reference: null,
            checkIn: d('03-10'),
            checkOut: d('03-12'),
          }),
        ]);
      });

      it('refuses a guest (401), an admin and another hotel moderator (403)', async () => {
        await list(hotelId).expect(401);
        await list(hotelId, await loginAdmin(ctx)).expect(403);
        await list(hotelId, otherModerator).expect(403);
      });

      it('returns 404 for an unknown hotel before checking ownership', async () => {
        await list(unknownId, moderator).expect(404);
      });
    });

    describe('GET /hotels/:id/reviews (HTL-24)', () => {
      it('is open to guests', async () => {
        const res = await ctx
          .http()
          .get(`/api/hotels/${hotelId}/reviews`)
          .expect(200);
        expect(res.body).toMatchObject({ data: [], page: 1, total: 0 });
      });

      it('returns 404 for an unknown hotel', async () => {
        await ctx.http().get(`/api/hotels/${unknownId}/reviews`).expect(404);
      });
    });

    describe('Swagger', () => {
      const document = () =>
        SwaggerModule.createDocument(ctx.app, new DocumentBuilder().build());
      const responses = (path: string) =>
        Object.keys(
          (
            document().paths[path] as Record<
              string,
              { responses: Record<string, unknown> }
            >
          ).get.responses,
        ).sort();

      it('documents each route with its errors', () => {
        expect(responses('/api/hotels/{id}')).toEqual(['200', '400', '404']);
        expect(responses('/api/hotels/{id}/rooms/available')).toEqual([
          '200',
          '400',
          '404',
        ]);
        expect(responses('/api/hotels/{id}/reservations')).toEqual([
          '200',
          '400',
          '401',
          '403',
          '404',
        ]);
        expect(responses('/api/hotels/{id}/reviews')).toEqual([
          '200',
          '400',
          '404',
        ]);
      });

      it('keeps the policy request body apart from the details policy', () => {
        const doc = document();
        const put = (
          doc.paths['/api/hotels/{id}/policies'] as {
            put: {
              requestBody: {
                content: Record<string, { schema: { $ref: string } }>;
              };
            };
          }
        ).put;
        expect(put.requestBody.content['application/json'].schema.$ref).toBe(
          '#/components/schemas/HotelPolicyInputDto',
        );
        expect(doc.components?.schemas).toHaveProperty('HotelPolicyDto');
      });
    });
  });
});
