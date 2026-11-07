import { Global, Module } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PROVIDER_DIRECTORY } from '../src/integration/integration.ports';
import {
  FLIGHT_PAYMENT_TARGET,
  HOTEL_PAYMENT_TARGET,
  Payable,
  PaymentTarget,
  ProviderPolicy,
} from '../src/integration/payment.ports';
import { STRIPE_GATEWAY } from '../src/payments/stripe.gateway';
import { UsersService } from '../src/users/users.service';
import {
  ADMIN,
  createFakes,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

/** Stands in for Members 3 and 5 through the agreed PaymentTarget port. */
class FakeBookings implements PaymentTarget {
  readonly bookings = new Map<string, Payable>();
  readonly policies: ProviderPolicy[];

  constructor(policy: Partial<ProviderPolicy>) {
    this.policies = [
      {
        providerId: 'p1',
        providerName: 'Provider',
        cancellationTiers: [{ daysBefore: 7, refundPercent: 100 }],
        ...policy,
      },
    ];
  }

  add(userId: string, overrides: Partial<Payable> = {}): string {
    const id = new Types.ObjectId().toString();
    this.bookings.set(id, {
      id,
      userId,
      status: 'Pending Payment',
      totalAmount: 25_000,
      currency: 'USD',
      holdExpiresAt: new Date(Date.now() + 10 * 60_000),
      providerIds: [new Types.ObjectId().toString()],
      ...overrides,
    });
    return id;
  }

  getPayable = jest.fn(async (id: string) => this.bookings.get(id) ?? null);
  getPolicies = jest.fn(async () => this.policies);
  confirmPaid = jest.fn();
  expireHolds = jest.fn(async () => []);
  findUserIdsWithUpcomingConfirmedBookings = jest.fn(async () => []);
}

const flights = new FakeBookings({
  providerName: 'Nile Air',
  baggage: {
    freeBags: 1,
    maxWeightKg: 23,
    extraBagPrice: 5000,
    maxExtraBags: 2,
  },
});
const hotels = new FakeBookings({
  providerName: 'Cairo Hotel',
  checkInTime: '14:00',
  checkOutTime: '12:00',
});

@Global()
@Module({
  providers: [
    { provide: FLIGHT_PAYMENT_TARGET, useValue: flights },
    { provide: HOTEL_PAYMENT_TARGET, useValue: hotels },
  ],
  exports: [FLIGHT_PAYMENT_TARGET, HOTEL_PAYMENT_TARGET],
})
class FakeBookingsModule {}

let intentCount = 0;
const stripe = {
  createPaymentIntent: jest.fn(async () => {
    intentCount += 1;
    return {
      id: `pi_test_${intentCount}`,
      clientSecret: `pi_test_${intentCount}_secret_abc`,
      status: 'requires_payment_method' as const,
    };
  }),
  retrievePaymentIntent: jest.fn(),
};

/** PAY-01 and PAY-02 through HTTP, with the real app and a fake Stripe. */
describe('Payments and policies (e2e)', () => {
  let ctx: TestContext;
  let mongo: MongoMemoryServer;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';
    const fakes = createFakes();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, FakeBookingsModule],
    })
      .overrideProvider(STRIPE_GATEWAY)
      .useValue(stripe)
      .overrideProvider(PROVIDER_DIRECTORY)
      .useValue(fakes.providers)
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
      fakes,
      http: () => request(app.getHttpServer()),
      close: async () => {
        await app.close();
        await mongo.stop();
      },
    };
  });
  afterAll(() => ctx?.close());

  beforeEach(() => {
    stripe.createPaymentIntent.mockClear();
    ctx.fakes.providers.exists.mockResolvedValue(true);
    ctx.fakes.providers.isActive.mockResolvedValue(true);
  });

  async function newUser() {
    const user = await registerUser(ctx);
    return { ...user, cookie: await login(ctx, user.email) };
  }

  const policies = (cookie: string, type: string, id: string) =>
    ctx
      .http()
      .get(`/api/bookings/${type}/${id}/policies`)
      .set('Cookie', cookie);
  const accept = (cookie: string, type: string, id: string, accepted = true) =>
    ctx
      .http()
      .post(`/api/bookings/${type}/${id}/accept-policies`)
      .set('Cookie', cookie)
      .send({ accepted });
  const pay = (cookie: string, bookingType: string, bookingId: string) =>
    ctx
      .http()
      .post('/api/payments')
      .set('Cookie', cookie)
      .send({ bookingType, bookingId });

  describe('GET /api/bookings/:type/:id/policies (PAY-02)', () => {
    it("shows an airline's cancellation and baggage policies", async () => {
      const user = await newUser();
      const id = flights.add(user.id);
      const res = await policies(user.cookie, 'flight', id).expect(200);
      expect(res.body).toEqual({
        bookingType: 'flight',
        bookingId: id,
        policies: flights.policies,
        acceptedAt: null,
      });
    });

    it("shows a hotel's cancellation policy and check-in/out times", async () => {
      const user = await newUser();
      const id = hotels.add(user.id);
      const res = await policies(user.cookie, 'hotel', id).expect(200);
      expect(res.body.policies[0]).toMatchObject({
        checkInTime: '14:00',
        checkOutTime: '12:00',
      });
    });

    it('requires login, the owner, an existing booking and valid params', async () => {
      const owner = await newUser();
      const other = await newUser();
      const id = flights.add(owner.id);
      await ctx.http().get(`/api/bookings/flight/${id}/policies`).expect(401);
      await policies(other.cookie, 'flight', id).expect(403);
      await policies(
        owner.cookie,
        'flight',
        new Types.ObjectId().toString(),
      ).expect(404);
      const bad = await policies(owner.cookie, 'train', 'abc').expect(400);
      expect(bad.body.details.map((d: { field: string }) => d.field)).toEqual([
        'type',
        'id',
      ]);
    });

    it('is for registered users only', async () => {
      const admin = await loginAdmin(ctx);
      const id = flights.add(new Types.ObjectId().toString());
      await policies(admin, 'flight', id).expect(403);
    });
  });

  describe('POST /api/bookings/:type/:id/accept-policies (PAY-02)', () => {
    it('stores the acceptance with a timestamp and the policies shown', async () => {
      const user = await newUser();
      const id = hotels.add(user.id);
      const before = Date.now();
      const res = await accept(user.cookie, 'hotel', id).expect(200);
      expect(new Date(res.body.acceptedAt).getTime()).toBeGreaterThanOrEqual(
        before,
      );

      const stored = await ctx.connection
        .collection('policy_acceptances')
        .findOne({ bookingId: new Types.ObjectId(id) });
      expect(stored).toMatchObject({
        bookingType: 'hotel',
        userId: new Types.ObjectId(user.id),
        policies: hotels.policies,
      });
      const shown = await policies(user.cookie, 'hotel', id).expect(200);
      expect(shown.body.acceptedAt).toBe(res.body.acceptedAt);
    });

    it('keeps the first acceptance when accepted again', async () => {
      const user = await newUser();
      const id = hotels.add(user.id);
      const first = await accept(user.cookie, 'hotel', id).expect(200);
      const second = await accept(user.cookie, 'hotel', id).expect(200);
      expect(second.body.acceptedAt).toBe(first.body.acceptedAt);
    });

    it('requires the checkbox to be ticked', async () => {
      const user = await newUser();
      const id = hotels.add(user.id);
      const res = await accept(user.cookie, 'hotel', id, false).expect(400);
      expect(res.body.details).toEqual([
        {
          field: 'accepted',
          messages: ['accepted must be true to continue to payment'],
        },
      ]);
    });

    it('refuses a booking that is not awaiting payment or whose hold ended', async () => {
      const user = await newUser();
      const confirmed = hotels.add(user.id, { status: 'Confirmed' });
      const expired = hotels.add(user.id, {
        holdExpiresAt: new Date(Date.now() - 1000),
      });
      await accept(user.cookie, 'hotel', confirmed).expect(409);
      await accept(user.cookie, 'hotel', expired).expect(409);
    });
  });

  describe('POST /api/payments (PAY-01)', () => {
    async function readyBooking(overrides: Partial<Payable> = {}) {
      const user = await newUser();
      const id = flights.add(user.id, overrides);
      await accept(user.cookie, 'flight', id).expect(200);
      return { user, id };
    }

    it('creates a Stripe PaymentIntent in USD cents and returns its client secret', async () => {
      const { user, id } = await readyBooking();
      const res = await pay(user.cookie, 'flight', id).expect(201);
      expect(res.body).toMatchObject({
        bookingType: 'flight',
        bookingId: id,
        amount: 25_000,
        currency: 'USD',
        status: 'Pending',
        clientSecret: expect.stringMatching(/_secret_/),
      });
      expect(stripe.createPaymentIntent).toHaveBeenCalledWith({
        amount: 25_000,
        currency: 'USD',
        metadata: { bookingType: 'flight', bookingId: id, userId: user.id },
        idempotencyKey: `payment-flight-${id}`,
      });
    });

    it('stores only the Stripe id, amount, currency and status, never the secret', async () => {
      const { user, id } = await readyBooking();
      const res = await pay(user.cookie, 'flight', id).expect(201);
      const stored = await ctx.connection
        .collection('payments')
        .findOne({ _id: new Types.ObjectId(res.body.id) });
      expect(Object.keys(stored!).sort()).toEqual([
        '__v',
        '_id',
        'amount',
        'bookingId',
        'bookingType',
        'createdAt',
        'currency',
        'status',
        'stripePaymentIntentId',
        'updatedAt',
        'userId',
      ]);
      expect(JSON.stringify(stored)).not.toContain('secret');
    });

    it('blocks payment until the policies are accepted', async () => {
      const user = await newUser();
      const id = flights.add(user.id);
      const res = await pay(user.cookie, 'flight', id).expect(409);
      expect(res.body.message).toBe(
        'Accept the provider policies before paying',
      );
      expect(stripe.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('refuses a second payment for the same booking', async () => {
      const { user, id } = await readyBooking();
      await pay(user.cookie, 'flight', id).expect(201);
      const res = await pay(user.cookie, 'flight', id).expect(409);
      expect(res.body.message).toMatch(/retry it instead/);
    });

    it('refuses a booking whose hold has ended or that is not pending', async () => {
      const { user, id } = await readyBooking();
      flights.bookings.get(id)!.holdExpiresAt = new Date(Date.now() - 1000);
      const expired = await pay(user.cookie, 'flight', id).expect(409);
      expect(expired.body.message).toBe('The hold on this booking has expired');

      flights.bookings.get(id)!.status = 'Expired';
      await pay(user.cookie, 'flight', id).expect(409);
    });

    it('refuses a deactivated (409) or unknown (404) provider (ACC-15)', async () => {
      const { user, id } = await readyBooking();
      ctx.fakes.providers.isActive.mockResolvedValue(false);
      const deactivated = await pay(user.cookie, 'flight', id).expect(409);
      expect(deactivated.body.message).toBe(
        'The airline is deactivated and cannot be booked',
      );
      ctx.fakes.providers.exists.mockResolvedValue(false);
      await pay(user.cookie, 'flight', id).expect(404);
      expect(stripe.createPaymentIntent).not.toHaveBeenCalled();
    });

    it('checks every airline of a round trip', async () => {
      const second = new Types.ObjectId().toString();
      const { user, id } = await readyBooking({
        providerIds: [new Types.ObjectId().toString(), second],
      });
      (ctx.fakes.providers.isActive as jest.Mock).mockImplementation(
        async (_type: unknown, providerId: unknown) => providerId !== second,
      );
      await pay(user.cookie, 'flight', id).expect(409);
      expect(ctx.fakes.providers.isActive).toHaveBeenCalledWith(
        'airline',
        second,
      );
    });

    it('refuses a booking priced in another currency (PAY-04)', async () => {
      const { user, id } = await readyBooking({ currency: 'EGP' });
      const res = await pay(user.cookie, 'flight', id).expect(409);
      expect(res.body.message).toBe('Bookings must be priced in USD, not EGP');
    });

    it("refuses someone else's booking and non-users", async () => {
      const { id } = await readyBooking();
      const other = await newUser();
      await pay(other.cookie, 'flight', id).expect(403);
      await pay(await loginAdmin(ctx), 'flight', id).expect(403);
      await ctx
        .http()
        .post('/api/payments')
        .send({ bookingType: 'flight', bookingId: id })
        .expect(401);
    });

    it('validates the body', async () => {
      const user = await newUser();
      const res = await pay(user.cookie, 'bus', 'abc').expect(400);
      expect(res.body.details.map((d: { field: string }) => d.field)).toEqual([
        'bookingType',
        'bookingId',
      ]);
    });
  });

  describe('GET /api/payments/:id (PAY-01)', () => {
    it('shows the owner the status without the client secret', async () => {
      const user = await newUser();
      const id = hotels.add(user.id);
      await accept(user.cookie, 'hotel', id).expect(200);
      const created = await pay(user.cookie, 'hotel', id).expect(201);

      const res = await ctx
        .http()
        .get(`/api/payments/${created.body.id}`)
        .set('Cookie', user.cookie)
        .expect(200);
      expect(res.body).toMatchObject({
        id: created.body.id,
        bookingType: 'hotel',
        status: 'Pending',
      });
      expect(res.body.clientSecret).toBeUndefined();

      const other = await newUser();
      await ctx
        .http()
        .get(`/api/payments/${created.body.id}`)
        .set('Cookie', other.cookie)
        .expect(403);
    });

    it('returns 404 for a missing payment and 400 for an invalid id', async () => {
      const user = await newUser();
      await ctx
        .http()
        .get(`/api/payments/${new Types.ObjectId().toString()}`)
        .set('Cookie', user.cookie)
        .expect(404);
      await ctx
        .http()
        .get('/api/payments/abc')
        .set('Cookie', user.cookie)
        .expect(400);
    });
  });
});
