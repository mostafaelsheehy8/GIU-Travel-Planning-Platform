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
  ChangePayable,
  Payable,
  PaymentTarget,
  ProviderPolicy,
} from '../src/integration/payment.ports';
import {
  STRIPE_GATEWAY,
  StripeApiGateway,
} from '../src/payments/stripe.gateway';
import { HoldExpiryWorker } from '../src/payments/hold-expiry.worker';
import { REFUNDS, Refunds } from '../src/integration/payment.ports';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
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
      currency: 'EGP',
      holdExpiresAt: new Date(Date.now() + 10 * 60_000),
      providerIds: [new Types.ObjectId().toString()],
      ...overrides,
    });
    return id;
  }

  /** FLT-27: pending booking changes, by change id. */
  readonly changes = new Map<string, ChangePayable>();

  addChange(
    userId: string,
    bookingId: string,
    overrides: Partial<ChangePayable> = {},
  ): string {
    const id = new Types.ObjectId().toString();
    this.changes.set(id, {
      id,
      bookingId,
      changeOf: bookingId,
      userId,
      status: 'Pending Payment',
      totalAmount: 5_000,
      currency: 'EGP',
      holdExpiresAt: new Date(Date.now() + 10 * 60_000),
      providerIds: [new Types.ObjectId().toString()],
      ...overrides,
    });
    return id;
  }

  getPayable = jest.fn(async (id: string) => this.bookings.get(id) ?? null);
  getChangePayable = jest.fn(
    async (id: string) => this.changes.get(id) ?? null,
  );
  confirmChangePaid = jest.fn();
  getPolicies = jest.fn(async () => this.policies);
  confirmPaid = jest.fn();
  expireHolds = jest.fn(async (): Promise<string[]> => []);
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

const WEBHOOK_SECRET = 'whsec_test_secret';
let intentCount = 0;
let refundCount = 0;
const stripe = {
  createPaymentIntent: jest.fn(async () => {
    intentCount += 1;
    return {
      id: `pi_test_${intentCount}`,
      clientSecret: `pi_test_${intentCount}_secret_abc`,
      status: 'requires_payment_method' as const,
    };
  }),
  retrievePaymentIntent: jest.fn(async (id: string) => ({
    id,
    clientSecret: `${id}_secret_abc`,
    status: 'requires_payment_method' as string,
  })),
  cancelPaymentIntent: jest.fn(async () => 'canceled' as string),
  createRefund: jest.fn(async () => {
    refundCount += 1;
    return { id: `re_test_${refundCount}`, status: 'pending' };
  }),
  // The real signature check, with a test webhook secret.
  constructWebhookEvent: (rawBody: Buffer, signature: string) =>
    new StripeApiGateway({
      get: () => WEBHOOK_SECRET,
    } as unknown as ConfigService).constructWebhookEvent(rawBody, signature),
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
      // IntegrationModule binds the real booking modules (Member 1), so the
      // fakes replace those bindings.
      .overrideProvider(FLIGHT_PAYMENT_TARGET)
      .useValue(flights)
      .overrideProvider(HOTEL_PAYMENT_TARGET)
      .useValue(hotels)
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
    stripe.cancelPaymentIntent.mockClear();
    stripe.createRefund.mockClear();
    flights.confirmPaid.mockReset();
    flights.expireHolds.mockReset().mockResolvedValue([]);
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

    it('creates a Stripe PaymentIntent in EGP cents and returns its client secret', async () => {
      const { user, id } = await readyBooking();
      const res = await pay(user.cookie, 'flight', id).expect(201);
      expect(res.body).toMatchObject({
        bookingType: 'flight',
        bookingId: id,
        amount: 25_000,
        currency: 'EGP',
        status: 'Pending',
        clientSecret: expect.stringMatching(/_secret_/),
      });
      expect(stripe.createPaymentIntent).toHaveBeenCalledWith({
        amount: 25_000,
        currency: 'EGP',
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
      const { user, id } = await readyBooking({ currency: 'USD' });
      const res = await pay(user.cookie, 'flight', id).expect(409);
      expect(res.body.message).toBe('Bookings must be priced in EGP, not USD');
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

  // -------------------------------------------------------------------------
  // Webhook, retry, hold expiry (PAY-01, GEN-11) and refunds (PAY-03)
  // -------------------------------------------------------------------------

  /** A user with a policy-accepted flight booking and a started payment. */
  async function startedPayment() {
    const user = await newUser();
    const bookingId = flights.add(user.id);
    await accept(user.cookie, 'flight', bookingId).expect(200);
    const res = await pay(user.cookie, 'flight', bookingId).expect(201);
    const stored = await ctx.connection
      .collection('payments')
      .findOne({ _id: new Types.ObjectId(res.body.id) });
    return {
      user,
      bookingId,
      paymentId: res.body.id as string,
      intentId: stored!.stripePaymentIntentId as string,
    };
  }

  let eventCount = 0;
  /** Sends a webhook signed the way Stripe signs it. */
  function sendEvent(
    type: string,
    object: Record<string, unknown>,
    id = `evt_${++eventCount}`,
  ) {
    const payload = JSON.stringify({
      id,
      object: 'event',
      type,
      data: { object },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret: WEBHOOK_SECRET,
    });
    return ctx
      .http()
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signature)
      .send(payload);
  }

  const paymentStatus = async (id: string) =>
    (
      await ctx.connection
        .collection('payments')
        .findOne({ _id: new Types.ObjectId(id) })
    )?.status;

  const notificationsOf = (userId: string, type: string) =>
    ctx.connection
      .collection('notifications')
      .find({ userId: new Types.ObjectId(userId), type })
      .sort({ _id: 1 })
      .toArray();

  describe('GET /api/bookings/:type/:id/payment (PAY-01 resume)', () => {
    const paymentOf = (cookie: string, type: string, id: string) =>
      ctx
        .http()
        .get(`/api/bookings/${type}/${id}/payment`)
        .set('Cookie', cookie);

    it('is 404 until a payment starts, then returns it without the secret', async () => {
      const user = await newUser();
      const id = flights.add(user.id);
      await accept(user.cookie, 'flight', id).expect(200);

      const none = await paymentOf(user.cookie, 'flight', id).expect(404);
      expect(none.body.message).toMatch(/No payment has started/);

      const created = await pay(user.cookie, 'flight', id).expect(201);
      const res = await paymentOf(user.cookie, 'flight', id).expect(200);
      expect(res.body).toMatchObject({
        id: created.body.id,
        bookingType: 'flight',
        bookingId: id,
        amount: 25_000,
        currency: 'EGP',
        status: 'Pending',
      });
      expect(res.body.clientSecret).toBeUndefined();
    });

    it('lets the page resume with retry after a reload', async () => {
      const user = await newUser();
      const id = hotels.add(user.id);
      await accept(user.cookie, 'hotel', id).expect(200);
      await pay(user.cookie, 'hotel', id).expect(201);
      await pay(user.cookie, 'hotel', id).expect(409);

      const found = await paymentOf(user.cookie, 'hotel', id).expect(200);
      const resumed = await ctx
        .http()
        .post(`/api/payments/${found.body.id}/retry`)
        .set('Cookie', user.cookie)
        .expect(200);
      expect(resumed.body.id).toBe(found.body.id);
      expect(resumed.body.clientSecret).toEqual(expect.any(String));
      expect(resumed.body.holdExpiresAt).toEqual(expect.any(String));
    });

    it("refuses someone else's booking, non-users and guests", async () => {
      const user = await newUser();
      const id = flights.add(user.id);
      await accept(user.cookie, 'flight', id).expect(200);
      await pay(user.cookie, 'flight', id).expect(201);

      const other = await newUser();
      await paymentOf(other.cookie, 'flight', id).expect(403);
      await paymentOf(await loginAdmin(ctx), 'flight', id).expect(403);
      await ctx.http().get(`/api/bookings/flight/${id}/payment`).expect(401);
    });

    it('returns 404 for an unknown booking and 400 for invalid params', async () => {
      const user = await newUser();
      await paymentOf(
        user.cookie,
        'flight',
        new Types.ObjectId().toString(),
      ).expect(404);
      const res = await paymentOf(user.cookie, 'bus', 'abc').expect(400);
      expect(res.body.details.map((d: { field: string }) => d.field)).toEqual([
        'type',
        'id',
      ]);
    });
  });

  describe('POST /api/payments/webhook (PAY-01)', () => {
    it('needs no login but rejects a missing or wrong signature', async () => {
      const payload = JSON.stringify({
        id: 'evt_x',
        type: 'payment_intent.succeeded',
      });
      const missing = await ctx
        .http()
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .send(payload)
        .expect(400);
      expect(missing.body.message).toBe('Missing Stripe-Signature header');

      const forged = Stripe.webhooks.generateTestHeaderString({
        payload,
        secret: 'whsec_attacker',
      });
      const wrong = await ctx
        .http()
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('stripe-signature', forged)
        .send(payload)
        .expect(400);
      expect(wrong.body).toMatchObject({
        statusCode: 400,
        message: 'Invalid Stripe signature',
        error: 'Bad Request',
      });
    });

    it('refunds a duplicate payment in full as DUPLICATE_PAYMENT', async () => {
      const { bookingId, intentId } = await startedPayment();
      flights.confirmPaid.mockResolvedValue('paid_by_other_payment');
      stripe.createRefund.mockClear();

      await sendEvent('payment_intent.succeeded', { id: intentId }).expect(200);

      expect(stripe.createRefund).toHaveBeenCalledWith(
        expect.objectContaining({ paymentIntentId: intentId, amount: 25_000 }),
      );
      const refund = await ctx.app
        .get<Refunds>(REFUNDS)
        .findForBooking('flight', bookingId);
      expect(refund).toMatchObject({
        amount: 25_000,
        reason: 'DUPLICATE_PAYMENT',
      });
    });

    it('never refunds a resent event for the payment that confirmed the booking', async () => {
      const { intentId } = await startedPayment();
      flights.confirmPaid.mockResolvedValue('confirmed');
      await sendEvent('payment_intent.succeeded', { id: intentId }).expect(200);
      flights.confirmPaid.mockResolvedValue('already_confirmed');
      stripe.createRefund.mockClear();

      // Stripe resends the success under a new event id.
      await sendEvent('payment_intent.succeeded', { id: intentId }).expect(200);

      expect(stripe.createRefund).not.toHaveBeenCalled();
    });

    it('confirms the booking only after a verified success', async () => {
      const { user, bookingId, paymentId, intentId } = await startedPayment();
      flights.confirmPaid.mockResolvedValue('confirmed');
      expect(flights.confirmPaid).not.toHaveBeenCalled();

      await sendEvent('payment_intent.succeeded', { id: intentId }).expect(
        200,
        {
          received: true,
        },
      );
      expect(flights.confirmPaid).toHaveBeenCalledWith(bookingId, paymentId);
      const res = await ctx
        .http()
        .get(`/api/payments/${paymentId}`)
        .set('Cookie', user.cookie)
        .expect(200);
      expect(res.body.status).toBe('Succeeded');
    });

    it('processes a repeated event only once', async () => {
      const { intentId } = await startedPayment();
      flights.confirmPaid.mockResolvedValue('confirmed');
      await sendEvent(
        'payment_intent.succeeded',
        { id: intentId },
        'evt_repeat',
      ).expect(200);
      await sendEvent(
        'payment_intent.succeeded',
        { id: intentId },
        'evt_repeat',
      ).expect(200);
      expect(flights.confirmPaid).toHaveBeenCalledTimes(1);
    });

    it('refunds in full when the payment succeeds after the hold expired', async () => {
      const { user, bookingId, intentId } = await startedPayment();
      flights.confirmPaid.mockResolvedValue('not_payable');

      await sendEvent('payment_intent.succeeded', { id: intentId }).expect(200);
      expect(stripe.createRefund).toHaveBeenCalledWith({
        paymentIntentId: intentId,
        amount: 25_000,
        metadata: expect.objectContaining({ bookingType: 'flight', bookingId }),
        idempotencyKey: `refund-flight-${bookingId}`,
      });
      const refund = await ctx.connection
        .collection('refunds')
        .findOne({ bookingId: new Types.ObjectId(bookingId) });
      expect(refund).toMatchObject({
        reason: 'HOLD_EXPIRED',
        amount: 25_000,
        status: 'Pending',
      });
      expect(await notificationsOf(user.id, 'REFUND_UPDATED')).toHaveLength(1);
    });

    it('records a failed attempt, which the user can then retry', async () => {
      const { user, paymentId, intentId } = await startedPayment();
      await sendEvent('payment_intent.payment_failed', { id: intentId }).expect(
        200,
      );
      expect(await paymentStatus(paymentId)).toBe('Failed');

      const res = await ctx
        .http()
        .post(`/api/payments/${paymentId}/retry`)
        .set('Cookie', user.cookie)
        .expect(200);
      expect(res.body).toMatchObject({
        id: paymentId,
        status: 'Pending',
        clientSecret: `${intentId}_secret_abc`,
      });
      expect(stripe.createPaymentIntent).toHaveBeenCalledTimes(1);
    });

    it('ignores payments this platform did not create', async () => {
      await sendEvent('payment_intent.succeeded', { id: 'pi_unknown' }).expect(
        200,
      );
      expect(flights.confirmPaid).not.toHaveBeenCalled();
    });

    it('lets Stripe redeliver an event whose processing failed', async () => {
      const { intentId } = await startedPayment();
      flights.confirmPaid
        .mockRejectedValueOnce(new Error('database down'))
        .mockResolvedValue('confirmed');
      await sendEvent(
        'payment_intent.succeeded',
        { id: intentId },
        'evt_retry',
      ).expect(500);
      await sendEvent(
        'payment_intent.succeeded',
        { id: intentId },
        'evt_retry',
      ).expect(200);
      expect(flights.confirmPaid).toHaveBeenCalledTimes(2);
    });
  });

  describe('POST /api/payments/:id/retry (PAY-01)', () => {
    const retry = (cookie: string, id: string) =>
      ctx.http().post(`/api/payments/${id}/retry`).set('Cookie', cookie);

    it('is refused once the hold has ended', async () => {
      const { user, bookingId, paymentId } = await startedPayment();
      flights.bookings.get(bookingId)!.holdExpiresAt = new Date(
        Date.now() - 1000,
      );
      const res = await retry(user.cookie, paymentId).expect(409);
      expect(res.body.message).toBe('The hold on this booking has expired');
    });

    it('is refused for a deactivated provider (ACC-15)', async () => {
      const { user, paymentId } = await startedPayment();
      ctx.fakes.providers.isActive.mockResolvedValue(false);
      await retry(user.cookie, paymentId).expect(409);
    });

    it('is refused for a paid booking and for someone else', async () => {
      const { user, paymentId, intentId } = await startedPayment();
      const other = await newUser();
      await retry(other.cookie, paymentId).expect(403);
      flights.confirmPaid.mockResolvedValue('confirmed');
      await sendEvent('payment_intent.succeeded', { id: intentId }).expect(200);
      const res = await retry(user.cookie, paymentId).expect(409);
      expect(res.body.message).toBe('This booking is already paid');
    });
  });

  describe('Hold-expiry worker (GEN-11)', () => {
    it('cancels the PaymentIntent of every booking whose hold expired', async () => {
      const { user, bookingId, paymentId, intentId } = await startedPayment();
      const unpaid = flights.add(user.id);
      flights.expireHolds.mockResolvedValue([bookingId, unpaid]);

      const cancelled = await ctx.app.get(HoldExpiryWorker).run(new Date());
      // At least this one; payments other tests left open on bookings that no
      // longer await them are cancelled in the same run (PAY-01).
      expect(cancelled).toBeGreaterThanOrEqual(1);
      expect(flights.expireHolds).toHaveBeenCalled();
      expect(hotels.expireHolds).toHaveBeenCalled();
      expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith(intentId);
      expect(await paymentStatus(paymentId)).toBe('Cancelled');

      const res = await ctx
        .http()
        .post(`/api/payments/${paymentId}/retry`)
        .set('Cookie', user.cookie)
        .expect(409);
      expect(res.body.message).toMatch(/hold expired/);
    });

    it('cancels a payment left open on a booking no longer awaiting it', async () => {
      // A pending booking the user cancelled: Expired at once, never
      // returned by expireHolds.
      const cancelledBooking = await startedPayment();
      flights.bookings.get(cancelledBooking.bookingId)!.status = 'Expired';
      // A trip already Confirmed by another payment: this one is a duplicate.
      const duplicate = await startedPayment();
      flights.bookings.get(duplicate.bookingId)!.status = 'Confirmed';
      // Still awaiting payment: left alone.
      const live = await startedPayment();
      flights.expireHolds.mockResolvedValue([]);
      stripe.cancelPaymentIntent.mockClear();

      await ctx.app.get(HoldExpiryWorker).run(new Date());

      expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith(
        cancelledBooking.intentId,
      );
      expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith(
        duplicate.intentId,
      );
      expect(stripe.cancelPaymentIntent).not.toHaveBeenCalledWith(
        live.intentId,
      );
      expect(await paymentStatus(cancelledBooking.paymentId)).toBe('Cancelled');
      expect(await paymentStatus(duplicate.paymentId)).toBe('Cancelled');
      expect(await paymentStatus(live.paymentId)).toBe('Pending');
    });

    it('leaves a payment that succeeded just before the cancel', async () => {
      const { bookingId, paymentId } = await startedPayment();
      flights.expireHolds.mockResolvedValue([bookingId]);
      stripe.cancelPaymentIntent.mockResolvedValueOnce('succeeded');
      expect(await ctx.app.get(HoldExpiryWorker).run(new Date())).toBe(0);
      expect(await paymentStatus(paymentId)).toBe('Pending');
    });
  });

  describe('Refunds (PAY-03)', () => {
    const refunds = () => ctx.app.get<Refunds>(REFUNDS);

    async function paidBooking() {
      const started = await startedPayment();
      flights.confirmPaid.mockResolvedValue('confirmed');
      await sendEvent('payment_intent.succeeded', {
        id: started.intentId,
      }).expect(200);
      return started;
    }

    it('issues nothing for a refund of 0', async () => {
      const { bookingId } = await paidBooking();
      const result = await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        amount: 0,
        reason: 'USER_CANCELLATION',
      });
      expect(result).toBeNull();
      expect(stripe.createRefund).not.toHaveBeenCalled();
    });

    it('issues a Stripe refund once, shows its status and notifies the user', async () => {
      const { user, bookingId } = await paidBooking();
      const input = {
        bookingType: 'flight' as const,
        bookingId,
        amount: 12_500,
        reason: 'USER_CANCELLATION' as const,
      };
      const first = await refunds().issueRefund(input);
      expect(first).toMatchObject({
        status: 'Pending',
        amount: 12_500,
        currency: 'EGP',
        reason: 'USER_CANCELLATION',
      });
      const again = await refunds().issueRefund(input);
      expect(again!.id).toBe(first!.id);
      expect(stripe.createRefund).toHaveBeenCalledTimes(1);
      expect(await refunds().findForBooking('flight', bookingId)).toMatchObject(
        {
          id: first!.id,
        },
      );

      const res = await ctx
        .http()
        .get(`/api/refunds/${first!.id}`)
        .set('Cookie', user.cookie)
        .expect(200);
      expect(res.body).toMatchObject({
        id: first!.id,
        bookingId,
        status: 'Pending',
      });
      const other = await newUser();
      await ctx
        .http()
        .get(`/api/refunds/${first!.id}`)
        .set('Cookie', other.cookie)
        .expect(403);
      await ctx
        .http()
        .get(`/api/refunds/${new Types.ObjectId().toString()}`)
        .set('Cookie', user.cookie)
        .expect(404);

      expect(await notificationsOf(user.id, 'REFUND_UPDATED')).toHaveLength(1);
    });

    it('moves to Refunded when Stripe reports success, and notifies again', async () => {
      const { user, bookingId } = await paidBooking();
      const refund = await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        amount: 25_000,
        reason: 'PROVIDER_CANCELLATION',
      });
      const stored = await ctx.connection
        .collection('refunds')
        .findOne({ _id: new Types.ObjectId(refund!.id) });

      await sendEvent('refund.updated', {
        id: stored!.stripeRefundId,
        object: 'refund',
        status: 'succeeded',
      }).expect(200);
      expect(
        (await refunds().findForBooking('flight', bookingId))!.status,
      ).toBe('Refunded');
      const sent = await notificationsOf(user.id, 'REFUND_UPDATED');
      expect(sent.map((n) => n.data.status)).toEqual(['Pending', 'Refunded']);
    });

    it('records Failed when Stripe refuses the refund, and retries on the next call', async () => {
      const { bookingId } = await paidBooking();
      const input = {
        bookingType: 'flight' as const,
        bookingId,
        amount: 100,
        reason: 'USER_CANCELLATION' as const,
      };
      stripe.createRefund.mockRejectedValueOnce(new Error('network down'));
      const failed = await refunds().issueRefund(input);
      expect(failed!.status).toBe('Failed');

      const retried = await refunds().issueRefund(input);
      expect(retried).toMatchObject({ id: failed!.id, status: 'Pending' });
      expect(stripe.createRefund).toHaveBeenCalledTimes(2);
      const keys = stripe.createRefund.mock.calls.map(
        (call) =>
          (call as unknown as [{ idempotencyKey: string }])[0].idempotencyKey,
      );
      expect(new Set(keys)).toEqual(new Set([`refund-flight-${bookingId}`]));

      // Accepted by Stripe now, so a third call changes nothing.
      await refunds().issueRefund(input);
      expect(stripe.createRefund).toHaveBeenCalledTimes(2);
    });

    it('keeps refunding after several refunds Stripe never accepted', async () => {
      // Each Failed refund has no Stripe id; they must not collide in the
      // unique index on stripeRefundId.
      for (let i = 0; i < 2; i++) {
        const { bookingId } = await paidBooking();
        stripe.createRefund.mockRejectedValueOnce(new Error('network down'));
        const failed = await refunds().issueRefund({
          bookingType: 'flight',
          bookingId,
          amount: 100,
          reason: 'USER_CANCELLATION',
        });
        expect(failed!.status).toBe('Failed');
      }
      const { bookingId } = await paidBooking();
      const next = await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        amount: 100,
        reason: 'USER_CANCELLATION',
      });
      expect(next!.status).toBe('Pending');
    });

    it('refuses a booking that was never paid, or more than was paid', async () => {
      const { bookingId: unpaid } = await startedPayment();
      await expect(
        refunds().issueRefund({
          bookingType: 'flight',
          bookingId: unpaid,
          amount: 100,
          reason: 'USER_CANCELLATION',
        }),
      ).rejects.toThrow('This booking has no successful payment');

      const { bookingId } = await paidBooking();
      await expect(
        refunds().issueRefund({
          bookingType: 'flight',
          bookingId,
          amount: 25_001,
          reason: 'USER_CANCELLATION',
        }),
      ).rejects.toThrow('A refund cannot exceed the amount paid');
    });
  });
  describe('Booking changes (FLT-27, bonus)', () => {
    const refunds = () => ctx.app.get<Refunds>(REFUNDS);
    const payChange = (
      cookie: string,
      bookingId: string,
      changeId: string,
      bookingType = 'flight',
    ) =>
      ctx
        .http()
        .post('/api/payments')
        .set('Cookie', cookie)
        .send({ bookingType, bookingId, changeId });

    /** A paid booking (25,000) with a pending change costing 5,000 more. */
    async function bookingWithChange() {
      const started = await startedPayment();
      flights.confirmPaid.mockResolvedValue('confirmed');
      await sendEvent('payment_intent.succeeded', {
        id: started.intentId,
      }).expect(200);
      const changeId = flights.addChange(started.user.id, started.bookingId);
      return { ...started, changeId };
    }

    it('starts a payment for the difference only, stored under the change id', async () => {
      const { user, bookingId, changeId } = await bookingWithChange();

      const res = await payChange(user.cookie, bookingId, changeId).expect(201);

      expect(res.body).toMatchObject({
        bookingType: 'flight',
        bookingId: changeId,
        changeOf: bookingId,
        amount: 5_000,
        status: 'Pending',
        clientSecret: expect.any(String),
      });
      expect(stripe.createPaymentIntent).toHaveBeenLastCalledWith(
        expect.objectContaining({
          amount: 5_000,
          idempotencyKey: `payment-flight-change-${changeId}`,
        }),
      );
      await payChange(user.cookie, bookingId, changeId).expect(409);
    });

    it('refuses a change of another booking, user or type', async () => {
      const { user, bookingId, changeId } = await bookingWithChange();
      const other = await newUser();

      await payChange(
        user.cookie,
        new Types.ObjectId().toString(),
        changeId,
      ).expect(404);
      await payChange(other.cookie, bookingId, changeId).expect(403);
      await payChange(user.cookie, bookingId, changeId, 'hotel').expect(404);
      await payChange(
        user.cookie,
        bookingId,
        new Types.ObjectId().toString(),
      ).expect(404);
    });

    it('refuses a change whose hold has ended', async () => {
      const { user, bookingId } = await bookingWithChange();
      const expired = flights.addChange(user.id, bookingId, {
        holdExpiresAt: new Date(Date.now() - 1000),
      });
      await payChange(user.cookie, bookingId, expired).expect(409);
    });

    it('confirms the change, not the booking, on a verified success', async () => {
      const { user, bookingId, changeId } = await bookingWithChange();
      const res = await payChange(user.cookie, bookingId, changeId).expect(201);
      const stored = await ctx.connection
        .collection('payments')
        .findOne({ _id: new Types.ObjectId(res.body.id) });
      flights.confirmPaid.mockClear();
      flights.confirmChangePaid.mockResolvedValue('confirmed');

      await sendEvent('payment_intent.succeeded', {
        id: stored!.stripePaymentIntentId,
      }).expect(200);

      expect(flights.confirmChangePaid).toHaveBeenCalledWith(
        changeId,
        res.body.id,
      );
      expect(flights.confirmPaid).not.toHaveBeenCalled();
      expect(await paymentStatus(res.body.id)).toBe('Succeeded');
      expect(stripe.createRefund).not.toHaveBeenCalled();
    });

    it('refunds a change payment in full when the change can no longer be applied', async () => {
      const { user, bookingId, changeId } = await bookingWithChange();
      const res = await payChange(user.cookie, bookingId, changeId).expect(201);
      const stored = await ctx.connection
        .collection('payments')
        .findOne({ _id: new Types.ObjectId(res.body.id) });
      flights.confirmChangePaid.mockResolvedValue('not_payable');

      await sendEvent('payment_intent.succeeded', {
        id: stored!.stripePaymentIntentId,
      }).expect(200);

      expect(stripe.createRefund).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentIntentId: stored!.stripePaymentIntentId,
          amount: 5_000,
        }),
      );
      expect(await refunds().findForBooking('flight', changeId)).toMatchObject({
        amount: 5_000,
        reason: 'HOLD_EXPIRED',
      });
    });

    it('retries a failed change payment while the change hold lasts', async () => {
      const { user, bookingId, changeId } = await bookingWithChange();
      const res = await payChange(user.cookie, bookingId, changeId).expect(201);
      await ctx.connection
        .collection('payments')
        .updateOne(
          { _id: new Types.ObjectId(res.body.id) },
          { $set: { status: 'Failed' } },
        );

      const retry = await ctx
        .http()
        .post(`/api/payments/${res.body.id}/retry`)
        .set('Cookie', user.cookie)
        .expect(200);
      expect(retry.body).toMatchObject({
        status: 'Pending',
        changeOf: bookingId,
      });
    });

    it('splits a cancellation refund across the booking and change payments', async () => {
      const { user, bookingId, changeId } = await bookingWithChange();
      const res = await payChange(user.cookie, bookingId, changeId).expect(201);
      const changePayment = await ctx.connection
        .collection('payments')
        .findOne({ _id: new Types.ObjectId(res.body.id) });
      flights.confirmChangePaid.mockResolvedValue('confirmed');
      await sendEvent('payment_intent.succeeded', {
        id: changePayment!.stripePaymentIntentId,
      }).expect(200);
      stripe.createRefund.mockClear();

      // 25,000 + 5,000 were paid; Stripe refunds each payment separately.
      const refund = await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        amount: 30_000,
        reason: 'PROVIDER_CANCELLATION',
      });

      expect(refund).toMatchObject({ amount: 25_000 });
      expect(stripe.createRefund).toHaveBeenCalledTimes(2);
      expect(stripe.createRefund).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentIntentId: changePayment!.stripePaymentIntentId,
          amount: 5_000,
        }),
      );
      expect(await refunds().findForBooking('flight', changeId)).toMatchObject({
        amount: 5_000,
        reason: 'PROVIDER_CANCELLATION',
      });
      void user;
    });

    it('refunds a cheaper flight under the change id and leaves the rest refundable', async () => {
      const { bookingId } = await bookingWithChange();
      const cheaperChange = new Types.ObjectId().toString();

      const partial = await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        changeId: cheaperChange,
        amount: 3_000,
        reason: 'FLIGHT_CHANGE',
      });
      expect(partial).toMatchObject({ amount: 3_000, reason: 'FLIGHT_CHANGE' });
      // Repeating returns the same refund.
      const again = await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        changeId: cheaperChange,
        amount: 3_000,
        reason: 'FLIGHT_CHANGE',
      });
      expect(again!.id).toBe(partial!.id);

      // 25,000 paid - 3,000 refunded: at most 22,000 is left to refund.
      await expect(
        refunds().issueRefund({
          bookingType: 'flight',
          bookingId,
          amount: 22_001,
          reason: 'USER_CANCELLATION',
        }),
      ).rejects.toThrow('A refund cannot exceed the amount paid');
      await expect(
        refunds().issueRefund({
          bookingType: 'flight',
          bookingId,
          amount: 22_000,
          reason: 'USER_CANCELLATION',
        }),
      ).resolves.toMatchObject({ amount: 22_000 });
    });

    it('notifies a change refund with the trip booking id, not the change id (GEN-01)', async () => {
      const { user, bookingId } = await bookingWithChange();
      const cheaperChange = new Types.ObjectId().toString();

      await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        changeId: cheaperChange,
        amount: 3_000,
        reason: 'FLIGHT_CHANGE',
      });

      // The link is built from bookingId, so it must open the real booking.
      const [sent] = await notificationsOf(user.id, 'REFUND_UPDATED');
      expect(sent.data).toMatchObject({
        bookingType: 'flight',
        bookingId,
        changeId: cheaperChange,
        amount: 3_000,
      });
      expect(sent.data.bookingId).not.toBe(cheaperChange);
    });

    it('notifies a split cancellation part with the trip booking id (GEN-01)', async () => {
      const { user, bookingId, changeId } = await bookingWithChange();
      const res = await payChange(user.cookie, bookingId, changeId).expect(201);
      const changePayment = await ctx.connection
        .collection('payments')
        .findOne({ _id: new Types.ObjectId(res.body.id) });
      flights.confirmChangePaid.mockResolvedValue('confirmed');
      await sendEvent('payment_intent.succeeded', {
        id: changePayment!.stripePaymentIntentId,
      }).expect(200);

      await refunds().issueRefund({
        bookingType: 'flight',
        bookingId,
        amount: 30_000,
        reason: 'PROVIDER_CANCELLATION',
      });

      const sent = await notificationsOf(user.id, 'REFUND_UPDATED');
      expect(sent.map((n) => n.data.bookingId)).toEqual([bookingId, bookingId]);
      // Only the part recorded under the change id carries changeId.
      expect(sent.map((n) => n.data.changeId)).toEqual([undefined, changeId]);
    });

    describe('GET /api/bookings/flight/:id/payment?changeId= (resume a change)', () => {
      const changePaymentOf = (
        cookie: string,
        bookingId: string,
        changeId: string,
      ) =>
        ctx
          .http()
          .get(`/api/bookings/flight/${bookingId}/payment`)
          .query({ changeId })
          .set('Cookie', cookie);

      it("returns the change's payment, not the booking's paid one, and lets the page retry it", async () => {
        const { user, bookingId, changeId } = await bookingWithChange();

        const none = await changePaymentOf(
          user.cookie,
          bookingId,
          changeId,
        ).expect(404);
        expect(none.body.message).toMatch(/No payment has started/);

        const created = await payChange(
          user.cookie,
          bookingId,
          changeId,
        ).expect(201);
        // A reload cannot start it again...
        await payChange(user.cookie, bookingId, changeId).expect(409);
        // ...so the page finds it here and retries it.
        const found = await changePaymentOf(
          user.cookie,
          bookingId,
          changeId,
        ).expect(200);
        expect(found.body).toMatchObject({
          id: created.body.id,
          bookingId: changeId,
          changeOf: bookingId,
          amount: 5_000,
          status: 'Pending',
        });
        expect(found.body.clientSecret).toBeUndefined();

        const resumed = await ctx
          .http()
          .post(`/api/payments/${found.body.id}/retry`)
          .set('Cookie', user.cookie)
          .expect(200);
        expect(resumed.body.id).toBe(created.body.id);
        expect(resumed.body.clientSecret).toEqual(expect.any(String));

        // Without changeId the booking's own, already paid payment is unchanged.
        const original = await ctx
          .http()
          .get(`/api/bookings/flight/${bookingId}/payment`)
          .set('Cookie', user.cookie)
          .expect(200);
        expect(original.body).toMatchObject({ bookingId, status: 'Succeeded' });
        expect(original.body.id).not.toBe(created.body.id);
      });

      it("refuses another booking's change, another user, hotels and invalid ids", async () => {
        const { user, bookingId, changeId } = await bookingWithChange();
        await payChange(user.cookie, bookingId, changeId).expect(201);

        await changePaymentOf(
          user.cookie,
          new Types.ObjectId().toString(),
          changeId,
        ).expect(404);
        await changePaymentOf(
          user.cookie,
          bookingId,
          new Types.ObjectId().toString(),
        ).expect(404);
        await changePaymentOf(
          (await newUser()).cookie,
          bookingId,
          changeId,
        ).expect(403);
        await ctx
          .http()
          .get(`/api/bookings/hotel/${bookingId}/payment`)
          .query({ changeId })
          .set('Cookie', user.cookie)
          .expect(404);
        const bad = await changePaymentOf(user.cookie, bookingId, 'abc').expect(
          400,
        );
        expect(bad.body.details.map((d: { field: string }) => d.field)).toEqual(
          ['changeId'],
        );
      });
    });
  });
});
