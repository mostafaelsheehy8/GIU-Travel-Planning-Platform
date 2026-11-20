import { Types } from 'mongoose';
import { MAILER, Mailer, MailMessage } from '../src/mail/mail.port';
import {
  createTestContext,
  login,
  PASSWORD,
  registerUnverifiedUser,
  registerUser,
  TestContext,
  uniqueEmail,
} from './helpers';

const NEW_PASSWORD = 'N3w-password-ok';

describe('Email verification and password reset (ACC-02, ACC-07)', () => {
  let ctx: TestContext;
  let sent: MailMessage[];

  beforeAll(async () => {
    ctx = await createTestContext();
    const mailer = ctx.app.get<Mailer>(MAILER);
    jest.spyOn(mailer, 'send').mockImplementation(async (message) => {
      sent.push(message);
    });
  });
  beforeEach(() => {
    sent = [];
  });
  afterAll(() => ctx.close());

  const tokens = () => ctx.connection.collection('auth_tokens');

  /** The token in the last link emailed to this address. */
  function tokenSentTo(email: string, page: string): string {
    const message = [...sent].reverse().find((m) => m.to === email);
    const match = message?.text.match(new RegExp(`/${page}\\?token=(\\S+)`));
    if (!match) throw new Error(`No ${page} link sent to ${email}`);
    return match[1];
  }

  /** forgot-password sends after answering, so wait for the reset email. */
  async function waitForEmailTo(email: string, count = 1) {
    for (let i = 0; i < 50; i++) {
      const resets = sent.filter(
        (m) => m.to === email && m.text.includes('/reset-password?token='),
      );
      if (resets.length >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`No email sent to ${email}`);
  }

  const forgot = (email: string) =>
    ctx.http().post('/api/auth/forgot-password').send({ email });
  const reset = (token: string, newPassword = NEW_PASSWORD) =>
    ctx.http().post('/api/auth/reset-password').send({ token, newPassword });

  describe('ACC-02 email verification', () => {
    it('emails a link after registration and verifies the email once', async () => {
      const user = await registerUnverifiedUser(ctx);
      expect(sent.map((m) => m.to)).toEqual([user.email]);
      const token = tokenSentTo(user.email, 'verify-email');
      const cookie = await login(ctx, user.email);

      let me = await ctx.http().get('/api/auth/me').set('Cookie', cookie);
      expect(me.body.emailVerified).toBe(false);

      await ctx
        .http()
        .post('/api/auth/verify-email')
        .send({ token })
        .expect(204);
      me = await ctx.http().get('/api/auth/me').set('Cookie', cookie);
      expect(me.body.emailVerified).toBe(true);

      // Single use.
      await ctx
        .http()
        .post('/api/auth/verify-email')
        .send({ token })
        .expect(400);
    });

    it('stores only a hash of the token', async () => {
      const user = await registerUnverifiedUser(ctx);
      const token = tokenSentTo(user.email, 'verify-email');
      const stored = await tokens().findOne({
        type: 'EMAIL_VERIFICATION',
        userId: new Types.ObjectId(user.id),
      });
      expect(stored).not.toBeNull();
      expect(JSON.stringify(stored)).not.toContain(token);
    });

    it('blocks flight and hotel booking until the email is verified', async () => {
      const user = await registerUnverifiedUser(ctx);
      const cookie = await login(ctx, user.email);
      for (const path of ['/api/flight-bookings', '/api/hotel-bookings']) {
        const res = await ctx
          .http()
          .post(path)
          .set('Cookie', cookie)
          .send({})
          .expect(403);
        expect(res.body.message).toBe('Email not verified');
      }

      await ctx
        .http()
        .post('/api/auth/verify-email')
        .send({ token: tokenSentTo(user.email, 'verify-email') })
        .expect(204);
      // Past the check now, so the request reaches the booking itself.
      for (const path of ['/api/flight-bookings', '/api/hotel-bookings']) {
        const res = await ctx.http().post(path).set('Cookie', cookie).send({});
        expect(res.status).not.toBe(403);
      }
    });

    it('does not block anything else, such as reading own bookings', async () => {
      const user = await registerUnverifiedUser(ctx);
      const cookie = await login(ctx, user.email);
      await ctx
        .http()
        .get('/api/flight-bookings')
        .set('Cookie', cookie)
        .expect(200);
    });

    it('resends a new link that replaces the old one', async () => {
      const user = await registerUnverifiedUser(ctx);
      const first = tokenSentTo(user.email, 'verify-email');
      const cookie = await login(ctx, user.email);

      await ctx
        .http()
        .post('/api/auth/resend-verification')
        .set('Cookie', cookie)
        .expect(204);
      const second = tokenSentTo(user.email, 'verify-email');
      expect(second).not.toBe(first);

      await ctx
        .http()
        .post('/api/auth/verify-email')
        .send({ token: first })
        .expect(400);
      await ctx
        .http()
        .post('/api/auth/verify-email')
        .send({ token: second })
        .expect(204);
      await ctx
        .http()
        .post('/api/auth/resend-verification')
        .set('Cookie', cookie)
        .expect(409);
    });

    it('rejects an expired link', async () => {
      const user = await registerUnverifiedUser(ctx);
      const token = tokenSentTo(user.email, 'verify-email');
      await tokens().updateMany(
        { type: 'EMAIL_VERIFICATION' },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );
      await ctx
        .http()
        .post('/api/auth/verify-email')
        .send({ token })
        .expect(400);
    });

    it('treats the admin and accounts made before ACC-02 as verified', async () => {
      const admin = await ctx.connection
        .collection('users')
        .findOne({ role: 'ADMIN' });
      expect(admin?.emailVerifiedAt).toBeUndefined();
      const legacy = await registerUnverifiedUser(ctx);
      await ctx.connection
        .collection('users')
        .updateOne(
          { email: legacy.email },
          { $unset: { emailVerifiedAt: '' } },
        );
      const cookie = await login(ctx, legacy.email);
      const me = await ctx.http().get('/api/auth/me').set('Cookie', cookie);
      expect(me.body.emailVerified).toBe(true);
    });

    it('requires login to resend and a token to verify', async () => {
      await ctx.http().post('/api/auth/resend-verification').expect(401);
      await ctx.http().post('/api/auth/verify-email').send({}).expect(400);
    });
  });

  describe('ACC-07 forgot password', () => {
    it('gives the same answer for a known and an unknown email', async () => {
      const user = await registerUser(ctx);
      sent = [];
      const known = await forgot(user.email).expect(202);
      const unknown = await forgot(uniqueEmail()).expect(202);
      expect(known.body).toEqual(unknown.body);
      await waitForEmailTo(user.email);
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toBe('Reset your password');
    });

    it('resets the password once, signs out every session and clears the lock', async () => {
      const user = await registerUser(ctx);
      const oldCookie = await login(ctx, user.email);
      await ctx.connection.collection('users').updateOne(
        { email: user.email },
        {
          $set: {
            failedLoginAttempts: 5,
            lockedUntil: new Date(Date.now() + 60_000),
          },
        },
      );

      await forgot(user.email).expect(202);
      await waitForEmailTo(user.email);
      const token = tokenSentTo(user.email, 'reset-password');
      await reset(token).expect(204);

      await ctx.http().get('/api/auth/me').set('Cookie', oldCookie).expect(401);
      await ctx
        .http()
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD })
        .expect(401);
      await login(ctx, user.email, NEW_PASSWORD);

      // Single use.
      await reset(token, 'An0ther-password').expect(400);
    });

    it('invalidates the previous link when a newer one is requested', async () => {
      const user = await registerUser(ctx);
      await forgot(user.email).expect(202);
      await waitForEmailTo(user.email, 1);
      const first = tokenSentTo(user.email, 'reset-password');
      await forgot(user.email).expect(202);
      await waitForEmailTo(user.email, 2);
      const second = tokenSentTo(user.email, 'reset-password');

      await reset(first).expect(400);
      await reset(second).expect(204);
    });

    it('expires the link after 30 minutes', async () => {
      const user = await registerUser(ctx);
      await forgot(user.email).expect(202);
      await waitForEmailTo(user.email);
      const token = tokenSentTo(user.email, 'reset-password');
      const stored = await tokens().findOne({
        type: 'PASSWORD_RESET',
        userId: new Types.ObjectId(user.id),
      });
      const ttl =
        (stored!.expiresAt as Date).getTime() -
        (stored!.createdAt as Date).getTime();
      expect(Math.round(ttl / 60_000)).toBe(30);

      await tokens().updateMany(
        { type: 'PASSWORD_RESET' },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );
      await reset(token).expect(400);
    });

    it('validates the new password and the email', async () => {
      const user = await registerUser(ctx);
      await forgot(user.email).expect(202);
      await waitForEmailTo(user.email);
      await reset(tokenSentTo(user.email, 'reset-password'), 'short').expect(
        400,
      );
      await forgot('not-an-email').expect(400);
    });
  });
});
