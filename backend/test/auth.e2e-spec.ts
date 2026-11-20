import { Types } from 'mongoose';
import {
  cookiesFrom,
  createTestContext,
  login,
  PASSWORD,
  registerUser,
  TestContext,
  uniqueEmail,
} from './helpers';

describe('Authentication', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(() => ctx.close());

  const users = () => ctx.connection.collection('users');
  const sessions = () => ctx.connection.collection('sessions');
  const attempt = (email: string, password: string) =>
    ctx.http().post('/api/auth/login').send({ email, password });
  const me = (cookie: string) =>
    ctx.http().get('/api/auth/me').set('Cookie', cookie);

  describe('ACC-01 register', () => {
    const valid = () => ({
      name: 'New User',
      email: uniqueEmail(),
      password: PASSWORD,
      consent: true,
    });

    it('creates a USER and never returns the password', async () => {
      const res = await ctx
        .http()
        .post('/api/auth/register')
        .send(valid())
        .expect(201);
      expect(res.body.role).toBe('USER');
      expect(res.body.status).toBe('ACTIVE');
      expect(res.body.password).toBeUndefined();
      expect(res.body.passwordHash).toBeUndefined();
    });

    it.each([
      ['invalid email', { email: 'not-an-email' }],
      ['short password', { password: 'Ab1' }],
      ['7-character password', { password: 'Abcde12' }],
      ['password with no digit', { password: 'OnlyLetters' }],
      ['password with no letter', { password: '1234567890' }],
      ['consent false', { consent: false }],
      ['consent as a string', { consent: 'true' }],
      ['missing name', { name: '   ' }],
    ])('rejects %s', async (_label, override) => {
      await ctx
        .http()
        .post('/api/auth/register')
        .send({ ...valid(), ...override })
        .expect(400);
    });

    it('names the failing field in each validation message', async () => {
      const res = await ctx
        .http()
        .post('/api/auth/register')
        .send({ ...valid(), email: 'bad', password: 'weak', consent: false })
        .expect(400);
      expect(res.body).toMatchObject({
        statusCode: 400,
        message: 'Validation failed',
        error: 'Bad Request',
      });
      const fields = res.body.details.map((d: { field: string }) => d.field);
      expect(fields.sort()).toEqual(['consent', 'email', 'password']);
    });

    it('accepts an 8-character password at the boundary', async () => {
      await ctx
        .http()
        .post('/api/auth/register')
        .send({ ...valid(), password: 'Abcdef12' })
        .expect(201);
    });

    it('rejects missing consent', async () => {
      const { consent: _consent, ...body } = valid();
      await ctx.http().post('/api/auth/register').send(body).expect(400);
    });

    it('rejects a duplicate email regardless of case', async () => {
      const email = uniqueEmail();
      await registerUser(ctx, email);
      const res = await ctx
        .http()
        .post('/api/auth/register')
        .send({ ...valid(), email: email.toUpperCase() })
        .expect(409);
      // Named field, like a validation error, so the form can show it inline.
      expect(res.body).toMatchObject({
        message: 'Email is already registered',
        details: [
          { field: 'email', messages: ['Email is already registered'] },
        ],
      });
    });

    it('ACC-18: does not allow choosing a role', async () => {
      await ctx
        .http()
        .post('/api/auth/register')
        .send({ ...valid(), role: 'ADMIN' })
        .expect(400);
    });
  });

  describe('GEN-13 password storage', () => {
    it('stores salted hashes only', async () => {
      const [a, b] = [uniqueEmail(), uniqueEmail()];
      await registerUser(ctx, a);
      await registerUser(ctx, b);
      const rowA = await users().findOne({ email: a });
      const rowB = await users().findOne({ email: b });
      expect(rowA?.passwordHash).toMatch(/^\$argon2id\$/);
      expect(rowA?.passwordHash).not.toBe(rowB?.passwordHash);
    });
  });

  describe('ACC-04 and ACC-19 login', () => {
    it('sets httpOnly, Secure, SameSite cookies and keeps tokens out of the body', async () => {
      const { email } = await registerUser(ctx);
      const res = await attempt(email, PASSWORD).expect(200);
      const cookies = res.headers['set-cookie'] as unknown as string[];

      expect(cookies).toHaveLength(2);
      for (const cookie of cookies) {
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/Secure/i);
        expect(cookie).toMatch(/SameSite=Lax/i);
      }
      expect(res.body.role).toBe('USER');
      expect(JSON.stringify(res.body)).not.toMatch(/token/i);
    });

    it('gives the same response for a wrong password and an unknown email', async () => {
      const { email } = await registerUser(ctx);
      const wrong = await attempt(email, 'Wr0ng-password').expect(401);
      const unknown = await attempt(uniqueEmail(), PASSWORD).expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.message).toBe('Invalid email or password');
    });

    it('shows "account suspended" to suspended accounts', async () => {
      const { email } = await registerUser(ctx);
      await users().updateOne({ email }, { $set: { status: 'SUSPENDED' } });
      const res = await attempt(email, PASSWORD).expect(403);
      expect(res.body.message).toBe('Account suspended');
    });

    it('does not reveal suspension without the right password', async () => {
      const { email } = await registerUser(ctx);
      await users().updateOne({ email }, { $set: { status: 'SUSPENDED' } });
      await attempt(email, 'Wr0ng-password').expect(401);
    });

    it('/auth/me returns the user and rejects guests', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      const res = await me(cookie).expect(200);
      expect(res.body.email).toBe(email);
      expect(res.body.sessionId).toBeUndefined();
      await ctx.http().get('/api/auth/me').expect(401);
    });

    it('rejects a forged access token', async () => {
      await me('access_token=forged.token.value').expect(401);
    });
  });

  describe('ACC-05 lockout', () => {
    const fail = (email: string) => attempt(email, 'Wr0ng-password');

    it('locks on the 5th consecutive failure, even for the right password', async () => {
      const { email } = await registerUser(ctx);
      for (let i = 0; i < 4; i += 1) await fail(email).expect(401);
      const locked = await fail(email).expect(423);
      expect(locked.body.message).toMatch(/15 minutes/);
      await attempt(email, PASSWORD).expect(423);
    });

    it('locks for 15 minutes', async () => {
      const { email } = await registerUser(ctx);
      for (let i = 0; i < 5; i += 1) await fail(email);
      const row = await users().findOne({ email });
      const minutes = (row?.lockedUntil.getTime() - Date.now()) / 60000;
      expect(minutes).toBeGreaterThan(14.9);
      expect(minutes).toBeLessThanOrEqual(15);
    });

    it('resets the counter after a successful login', async () => {
      const { email } = await registerUser(ctx);
      for (let i = 0; i < 4; i += 1) await fail(email).expect(401);
      await attempt(email, PASSWORD).expect(200);
      for (let i = 0; i < 4; i += 1) await fail(email).expect(401);
      await attempt(email, PASSWORD).expect(200);
    });

    it('allows login once the lock has run out', async () => {
      const { email } = await registerUser(ctx);
      for (let i = 0; i < 5; i += 1) await fail(email);
      await users().updateOne(
        { email },
        { $set: { lockedUntil: new Date(Date.now() - 1000) } },
      );
      await attempt(email, PASSWORD).expect(200);
    });

    it('starts a new count after an expired lock', async () => {
      const { email } = await registerUser(ctx);
      for (let i = 0; i < 5; i += 1) await fail(email);
      await users().updateOne(
        { email },
        { $set: { lockedUntil: new Date(Date.now() - 1000) } },
      );
      await fail(email).expect(401);
      expect((await users().findOne({ email }))?.failedLoginAttempts).toBe(1);
    });

    it('counts concurrent failures without losing any', async () => {
      const { email } = await registerUser(ctx);
      await Promise.all([1, 2, 3].map(() => fail(email)));
      expect((await users().findOne({ email }))?.failedLoginAttempts).toBe(3);
    });
  });

  describe('ACC-06 logout and idle expiry', () => {
    it('clears cookies and revokes the refresh token', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);

      const res = await ctx
        .http()
        .post('/api/auth/logout')
        .set('Cookie', cookie)
        .expect(204);
      const cleared = res.headers['set-cookie'] as unknown as string[];
      expect(cleared.join()).toMatch(/access_token=;/);
      expect(cleared.join()).toMatch(/refresh_token=;/);

      await ctx
        .http()
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(401);
    });

    it('rejects the old access token after logout', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await ctx.http().post('/api/auth/logout').set('Cookie', cookie);
      await me(cookie).expect(401);
    });

    it('expires a session after 30 idle minutes', async () => {
      const { id, email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await expireSessions(id);
      await me(cookie).expect(401);
      await ctx
        .http()
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(401);
    });

    it('extends the idle window on an authenticated request', async () => {
      const { id, email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      const before = await findSession(id);
      await sessions().updateOne(
        { _id: before?._id },
        { $set: { expiresAt: new Date(Date.now() + 1000) } },
      );
      await me(cookie).expect(200);
      const after = await findSession(id);
      const minutes = (after?.expiresAt.getTime() - Date.now()) / 60000;
      expect(minutes).toBeGreaterThan(29.9);
    });

    it('does not extend the idle window on refresh', async () => {
      const { id, email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      const shortened = new Date(Date.now() + 60000);
      await sessions().updateOne(
        { _id: (await findSession(id))?._id },
        { $set: { expiresAt: shortened } },
      );
      await ctx
        .http()
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(204);
      expect((await findSession(id))?.expiresAt).toEqual(shortened);
    });

    const findSession = (id: string) =>
      sessions().findOne({ userId: new Types.ObjectId(id) });
    const expireSessions = (id: string) =>
      sessions().updateMany(
        { userId: new Types.ObjectId(id) },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );
  });

  describe('ACC-19 refresh', () => {
    it('issues new cookies and accepts each refresh token only once', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);

      const res = await ctx
        .http()
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(204);
      await me(cookiesFrom(res)).expect(200);

      await ctx
        .http()
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(401);
    });

    it('rejects a missing refresh token', async () => {
      await ctx.http().post('/api/auth/refresh').expect(401);
    });

    it('rejects refresh for an account suspended since login', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await users().updateOne({ email }, { $set: { status: 'SUSPENDED' } });
      await ctx
        .http()
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(401);
    });
  });

  describe('ACC-08 change password', () => {
    const change = (cookie: string, body: object) =>
      ctx
        .http()
        .patch('/api/auth/change-password')
        .set('Cookie', cookie)
        .send(body);
    const NEW_PASSWORD = 'N3w-password';

    it('replaces the password', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await change(cookie, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      await attempt(email, PASSWORD).expect(401);
      await attempt(email, NEW_PASSWORD).expect(200);
    });

    it('keeps this session and ends the others', async () => {
      const { email } = await registerUser(ctx);
      const current = await login(ctx, email);
      const other = await login(ctx, email);
      await change(current, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      await me(current).expect(200);
      await me(other).expect(401);
    });

    it('rejects a wrong current password', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await change(cookie, {
        currentPassword: 'Wr0ng-password',
        newPassword: NEW_PASSWORD,
      }).expect(400);
    });

    it('locks the account after five wrong current passwords (ACC-05)', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      const other = await login(ctx, email);
      const wrong = {
        currentPassword: 'Wr0ng-password',
        newPassword: NEW_PASSWORD,
      };
      for (let i = 0; i < 4; i++) await change(cookie, wrong).expect(400);
      await change(cookie, wrong).expect(423);

      // Every session is signed out and login waits for the lock.
      await me(cookie).expect(401);
      await me(other).expect(401);
      await attempt(email, PASSWORD).expect(423);
    });

    it('resets the count after a correct current password', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      const wrong = {
        currentPassword: 'Wr0ng-password',
        newPassword: NEW_PASSWORD,
      };
      for (let i = 0; i < 4; i++) await change(cookie, wrong).expect(400);
      await change(cookie, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      await change(cookie, {
        currentPassword: 'Wr0ng-password',
        newPassword: 'An0ther-password',
      }).expect(400);
      await me(cookie).expect(200);
    });

    it('rejects a weak or unchanged new password', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await change(cookie, {
        currentPassword: PASSWORD,
        newPassword: 'weak',
      }).expect(400);
      await change(cookie, {
        currentPassword: PASSWORD,
        newPassword: PASSWORD,
      }).expect(400);
    });

    it('requires login', async () => {
      await ctx
        .http()
        .patch('/api/auth/change-password')
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(401);
    });
  });
});
