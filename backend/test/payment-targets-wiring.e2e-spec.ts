import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { FlightBookingsService } from '../src/flight-bookings/flight-bookings.service';
import { HotelPaymentTarget } from '../src/hotel-bookings/hotel-payment-target';
import { NotificationsService } from '../src/notifications/notifications.service';
import { HoldExpiryWorker } from '../src/payments/hold-expiry.worker';
import { PaymentTargets } from '../src/payments/payment-targets';
import { STRIPE_GATEWAY } from '../src/payments/stripe.gateway';
import { UsersService } from '../src/users/users.service';
import {
  ADMIN,
  createFakes,
  login,
  registerUser,
  TestContext,
} from './helpers';

const stripe = {
  createPaymentIntent: jest.fn(),
  retrievePaymentIntent: jest.fn(),
  cancelPaymentIntent: jest.fn(async () => 'canceled'),
  createRefund: jest.fn(),
  constructWebhookEvent: jest.fn(),
};

/**
 * Member 1 wiring: the real booking modules (Members 3 and 5) reach payments
 * and notifications (Member 6) in the real app, with no fake booking module.
 * Only Stripe is faked.
 */
describe('Payment targets wiring (e2e)', () => {
  let ctx: TestContext;
  let mongo: MongoMemoryServer;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(STRIPE_GATEWAY)
      .useValue(stripe)
      .compile();
    const app = moduleRef.createNestApplication({
      logger: false,
      rawBody: true,
    });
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
        await mongo.stop();
      },
    };
  });
  afterAll(() => ctx?.close());
  afterEach(() => jest.restoreAllMocks());

  it('gives payments both booking modules instead of a 501', async () => {
    const targets = ctx.app.get(PaymentTargets);
    const flights = jest.spyOn(
      ctx.app.get(FlightBookingsService),
      'getPayable',
    );
    const hotels = jest.spyOn(ctx.app.get(HotelPaymentTarget), 'getPayable');
    const id = new Types.ObjectId().toString();

    await expect(targets.get('flight').getPayable(id)).resolves.toBeNull();
    await expect(targets.get('hotel').getPayable(id)).resolves.toBeNull();
    expect(flights).toHaveBeenCalledWith(id);
    expect(hotels).toHaveBeenCalledWith(id);
  });

  it('reaches the real booking module through POST /api/payments (PAY-01)', async () => {
    const user = await registerUser(ctx);
    const cookie = await login(ctx, user.email);
    const spy = jest.spyOn(ctx.app.get(FlightBookingsService), 'getPayable');
    const bookingId = new Types.ObjectId().toString();

    const res = await ctx
      .http()
      .post('/api/payments')
      .set('Cookie', cookie)
      .send({ bookingType: 'flight', bookingId });

    expect(res.status).not.toBe(501);
    expect(spy).toHaveBeenCalledWith(bookingId);
  });

  it('lets the hold-expiry job reach both booking modules (GEN-11)', async () => {
    const flights = jest.spyOn(
      ctx.app.get(FlightBookingsService),
      'expireHolds',
    );
    const hotels = jest.spyOn(ctx.app.get(HotelPaymentTarget), 'expireHolds');
    const now = new Date();

    await expect(ctx.app.get(HoldExpiryWorker).run(now)).resolves.toBe(0);
    expect(flights).toHaveBeenCalledWith(now);
    expect(hotels).toHaveBeenCalledWith(now);
  });

  it('lets notifications ask both booking modules for affected users (ACC-15)', async () => {
    const notifications = ctx.app.get(NotificationsService) as unknown as {
      flightBookings?: unknown;
      hotelReservations?: unknown;
    };
    const flights = jest.spyOn(
      ctx.app.get(FlightBookingsService),
      'findUserIdsWithUpcomingConfirmedBookings',
    );
    const hotels = jest.spyOn(
      ctx.app.get(HotelPaymentTarget),
      'findUserIdsWithUpcomingConfirmedBookings',
    );
    const providerId = new Types.ObjectId().toString();

    const targets = [
      notifications.flightBookings,
      notifications.hotelReservations,
    ] as Array<{
      findUserIdsWithUpcomingConfirmedBookings(id: string): Promise<string[]>;
    }>;
    for (const target of targets) {
      await expect(
        target.findUserIdsWithUpcomingConfirmedBookings(providerId),
      ).resolves.toEqual([]);
    }
    expect(flights).toHaveBeenCalledWith(providerId);
    expect(hotels).toHaveBeenCalledWith(providerId);
  });
});
