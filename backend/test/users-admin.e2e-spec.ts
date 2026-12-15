import { Types } from 'mongoose';
import { todayInPlatformZone } from '../src/common/time';
import { MAILER, Mailer } from '../src/mail/mail.port';
import { ProviderType } from '../src/users/user.enums';
import { UsersService } from '../src/users/users.service';
import {
  ADMIN,
  createTestContext,
  login,
  loginAdmin,
  PASSWORD,
  registerUser,
  TestContext,
  uniqueEmail,
} from './helpers';

const TEMP_PASSWORD = 'T3mp-password';
const NEW_PASSWORD = 'N3w-password';
const objectId = () => new Types.ObjectId().toString();

describe('Users and administration', () => {
  let ctx: TestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(() => ctx.close());
  beforeEach(() => jest.clearAllMocks());

  const asAdmin = (method: 'get' | 'post' | 'patch', url: string) =>
    ctx.http()[method](url).set('Cookie', adminCookie);
  const createModerator = (overrides: object = {}) =>
    asAdmin('post', '/api/admin/moderators').send({
      name: 'Mod',
      email: uniqueEmail(),
      role: 'HOTEL_MODERATOR',
      providerId: objectId(),
      temporaryPassword: TEMP_PASSWORD,
      ...overrides,
    });

  describe('ACC-09 and ACC-11 own profile', () => {
    const patch = (cookie: string, body: object) =>
      ctx.http().patch('/api/users/me').set('Cookie', cookie).send(body);

    it('returns and updates only the caller', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      const res = await patch(cookie, {
        name: 'Renamed',
        phone: '+20 100 123 4567',
        preferredCurrency: 'EGP',
      }).expect(200);
      expect(res.body).toMatchObject({
        name: 'Renamed',
        phone: '+20 100 123 4567',
        preferredCurrency: 'EGP',
        email,
      });
      const read = await ctx
        .http()
        .get('/api/users/me')
        .set('Cookie', cookie)
        .expect(200);
      expect(read.body.name).toBe('Renamed');
    });

    it.each([
      ['blank name', { name: '  ' }],
      ['null name', { name: null }],
      ['null phone', { phone: null }],
      ['null currency', { preferredCurrency: null }],
      ['invalid phone', { phone: 'call-me' }],
      ['malformed currency', { preferredCurrency: 'egp' }],
      ['unsupported currency', { preferredCurrency: 'XXX' }],
      ['email change', { email: 'other@test.local' }],
      ['role change', { role: 'ADMIN' }],
    ])('rejects %s and saves nothing', async (_label, body) => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await patch(cookie, { name: 'Should Not Save', ...body }).expect(400);
      const read = await ctx.http().get('/api/users/me').set('Cookie', cookie);
      expect(read.body.name).toBe('Test User');
    });

    it('names the field when the currency is not supported (GEN-02)', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      const res = await patch(cookie, { preferredCurrency: 'XXX' }).expect(400);
      expect(res.body.message).toBe('preferredCurrency is not supported');
      expect(res.body.details).toEqual([
        {
          field: 'preferredCurrency',
          messages: ['preferredCurrency is not supported'],
        },
      ]);
    });

    it('clears the saved phone number with an empty string', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await patch(cookie, { phone: '+20 100 123 4567' }).expect(200);
      const cleared = await patch(cookie, { phone: '' }).expect(200);
      expect(cleared.body.phone).toBeUndefined();
      const read = await ctx.http().get('/api/users/me').set('Cookie', cookie);
      expect(read.body.phone).toBeUndefined();
      expect(read.body.name).toBe('Test User');
    });

    it('requires login', async () => {
      await ctx.http().get('/api/users/me').expect(401);
      await ctx.http().patch('/api/users/me').send({}).expect(401);
      await ctx.http().delete('/api/users/me').send({}).expect(401);
    });
  });

  describe('ACC-12 deactivate own account', () => {
    const remove = (cookie: string, body: object) =>
      ctx.http().delete('/api/users/me').set('Cookie', cookie).send(body);

    it('needs confirmation', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await remove(cookie, {}).expect(400);
      await remove(cookie, { confirm: false }).expect(400);
    });

    it('is blocked by upcoming confirmed bookings', async () => {
      const { id, email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      ctx.fakes.bookings.hasUpcomingConfirmedBookings.mockResolvedValueOnce(
        true,
      );
      await remove(cookie, { confirm: true }).expect(409);
      expect(
        ctx.fakes.bookings.hasUpcomingConfirmedBookings,
      ).toHaveBeenCalledWith(id);
      await ctx.http().get('/api/auth/me').set('Cookie', cookie).expect(200);
    });

    it('is blocked while a booking is awaiting payment', async () => {
      const { id, email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      ctx.fakes.bookings.hasLiveHolds.mockResolvedValueOnce(true);
      const res = await remove(cookie, { confirm: true }).expect(409);
      expect(res.body.message).toContain('awaiting payment');
      expect(ctx.fakes.bookings.hasLiveHolds).toHaveBeenCalledWith(id);
      await ctx.http().get('/api/auth/me').set('Cookie', cookie).expect(200);
    });

    it('ends sessions and blocks login with the generic message', async () => {
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await remove(cookie, { confirm: true }).expect(204);
      await ctx.http().get('/api/auth/me').set('Cookie', cookie).expect(401);
      const res = await ctx
        .http()
        .post('/api/auth/login')
        .send({ email, password: PASSWORD })
        .expect(401);
      expect(res.body.message).toBe('Invalid email or password');
    });

    it('is for registered users only', async () => {
      await remove(adminCookie, { confirm: true }).expect(403);
    });
  });

  describe('admin access control', () => {
    const routes: ['get' | 'post' | 'patch', string][] = [
      ['post', '/api/admin/moderators'],
      ['get', '/api/admin/accounts'],
      ['post', `/api/admin/users/${objectId()}/reset-password`],
      ['patch', `/api/admin/accounts/${objectId()}/suspend`],
      ['patch', `/api/admin/accounts/${objectId()}/reactivate`],
      ['patch', `/api/admin/providers/hotel/${objectId()}/deactivate`],
      ['patch', `/api/admin/providers/airline/${objectId()}/reactivate`],
      ['get', '/api/admin/bookings'],
    ];

    it.each(routes)('%s %s rejects guests and users', async (method, url) => {
      await ctx.http()[method](url).expect(401);
      const { email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await ctx.http()[method](url).set('Cookie', cookie).expect(403);
    });
  });

  describe('ACC-13 moderators', () => {
    it('emails the moderator an invitation with the temporary password (GEN-01-B)', async () => {
      const send = jest
        .spyOn(ctx.app.get<Mailer>(MAILER), 'send')
        .mockResolvedValue(undefined);
      const email = uniqueEmail();
      await createModerator({ email }).expect(201);

      for (let i = 0; i < 50 && send.mock.calls.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(send).toHaveBeenCalledTimes(1);
      const message = send.mock.calls[0][0];
      expect(message.to).toBe(email);
      expect(message.subject).toContain('invited');
      expect(message.text).toContain(TEMP_PASSWORD);
      expect(message.text).toContain('/login');
      send.mockRestore();
    });

    it('links the moderator to one provider and forces a password change', async () => {
      const providerId = objectId();
      const email = uniqueEmail();
      const res = await createModerator({
        email,
        providerId,
        role: 'AIRLINE_MODERATOR',
      }).expect(201);
      expect(res.body.assignedProvider).toEqual({
        type: 'airline',
        id: providerId,
      });
      expect(res.body.mustChangePassword).toBe(true);
      expect(ctx.fakes.providers.exists).toHaveBeenCalledWith(
        'airline',
        providerId,
      );

      const cookie = await login(ctx, email, TEMP_PASSWORD);
      await ctx.http().get('/api/auth/me').set('Cookie', cookie).expect(200);
      const blocked = await ctx
        .http()
        .get('/api/users/me')
        .set('Cookie', cookie)
        .expect(403);
      expect(blocked.body.message).toBe('Password change required');

      await ctx
        .http()
        .patch('/api/auth/change-password')
        .set('Cookie', cookie)
        .send({ currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD })
        .expect(204);
      await ctx.http().get('/api/users/me').set('Cookie', cookie).expect(200);
    });

    it('finds only the moderators of the given provider', async () => {
      const providerId = objectId();
      const created = await createModerator({ providerId }).expect(201);
      await createModerator().expect(201);
      await createModerator({
        providerId,
        role: 'AIRLINE_MODERATOR',
      }).expect(201);

      const ids = await ctx.app
        .get(UsersService)
        .findModeratorIdsForProvider(ProviderType.HOTEL, providerId);
      expect(ids).toEqual([created.body.id]);
    });

    it('rejects an unknown provider', async () => {
      ctx.fakes.providers.exists.mockResolvedValueOnce(false);
      await createModerator().expect(404);
    });

    it('rejects a duplicate email', async () => {
      const { email } = await registerUser(ctx);
      await createModerator({ email }).expect(409);
    });

    it.each([
      ['admin role', { role: 'ADMIN' }],
      ['user role', { role: 'USER' }],
      ['invalid provider id', { providerId: 'nope' }],
      ['weak temporary password', { temporaryPassword: 'weak' }],
    ])('rejects %s', async (_label, overrides) => {
      await createModerator(overrides).expect(400);
    });
  });

  describe('ACC-14 account list', () => {
    const list = (query: string) =>
      asAdmin('get', `/api/admin/accounts?${query}`);

    beforeAll(async () => {
      for (let i = 0; i < 11; i += 1) {
        await ctx
          .http()
          .post('/api/auth/register')
          .send({
            name: `Pager Person ${i}`,
            email: `pager${i}@list.local`,
            password: PASSWORD,
            consent: true,
          })
          .expect(201);
      }
    });

    it('pages by 10 with the required fields and no secrets', async () => {
      const first = await list('search=pager').expect(200);
      expect(first.body.data).toHaveLength(10);
      expect(first.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 11,
        totalPages: 2,
      });
      expect(Object.keys(first.body.data[0]).sort()).toEqual(
        ['email', 'id', 'name', 'registrationDate', 'role', 'status'].sort(),
      );
      const second = await list('search=pager&page=2').expect(200);
      expect(second.body.data).toHaveLength(1);
    });

    it('searches by name or email, ignoring case', async () => {
      const byName = await list('search=PERSON%203').expect(200);
      expect(byName.body.total).toBe(1);
      const byEmail = await list('search=pager3@list').expect(200);
      expect(byEmail.body.total).toBe(1);
    });

    it('treats search text literally', async () => {
      const res = await list('search=.*').expect(200);
      expect(res.body.total).toBe(0);
    });

    it('filters by role and status', async () => {
      const admins = await list('role=ADMIN').expect(200);
      expect(admins.body.total).toBe(1);
      expect(admins.body.data[0].email).toBe(ADMIN.email);

      const { id, email } = await registerUser(ctx);
      await asAdmin('patch', `/api/admin/accounts/${id}/suspend`).expect(204);
      const suspended = await list(
        `status=SUSPENDED&search=${encodeURIComponent(email)}`,
      ).expect(200);
      expect(suspended.body.total).toBe(1);
    });

    it.each(['page=0', 'page=abc', 'role=BOSS', 'status=GONE'])(
      'rejects %s',
      async (query) => {
        await list(query).expect(400);
      },
    );
  });

  describe('ACC-07a admin password reset', () => {
    const reset = (id: string, temporaryPassword = TEMP_PASSWORD) =>
      asAdmin('post', `/api/admin/users/${id}/reset-password`).send({
        temporaryPassword,
      });

    it('replaces the password, ends sessions and forces a change', async () => {
      const { id, email } = await registerUser(ctx);
      const oldSession = await login(ctx, email);
      await reset(id).expect(204);

      await ctx
        .http()
        .get('/api/auth/me')
        .set('Cookie', oldSession)
        .expect(401);
      await ctx
        .http()
        .post('/api/auth/login')
        .send({ email, password: PASSWORD })
        .expect(401);

      const cookie = await login(ctx, email, TEMP_PASSWORD);
      await ctx.http().get('/api/users/me').set('Cookie', cookie).expect(403);
      await ctx
        .http()
        .patch('/api/auth/change-password')
        .set('Cookie', cookie)
        .send({ currentPassword: TEMP_PASSWORD, newPassword: 'weak' })
        .expect(400);
      await ctx
        .http()
        .patch('/api/auth/change-password')
        .set('Cookie', cookie)
        .send({ currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD })
        .expect(204);
      await ctx.http().get('/api/users/me').set('Cookie', cookie).expect(200);
    });

    it('rejects weak temporary passwords, unknown ids and bad ids', async () => {
      const { id } = await registerUser(ctx);
      await reset(id, 'weak').expect(400);
      await reset(objectId()).expect(404);
      await reset('not-an-id').expect(400);
    });

    it('cannot target an admin', async () => {
      const admins = await asAdmin('get', '/api/admin/accounts?role=ADMIN');
      await reset(admins.body.data[0].id).expect(403);
    });
  });

  describe('ACC-15 and ACC-16 account suspension', () => {
    const suspend = (id: string) =>
      asAdmin('patch', `/api/admin/accounts/${id}/suspend`);
    const reactivate = (id: string) =>
      asAdmin('patch', `/api/admin/accounts/${id}/reactivate`);

    it('blocks login, ends sessions, audits and notifies', async () => {
      const { id, email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await suspend(id).expect(204);

      await ctx.http().get('/api/auth/me').set('Cookie', cookie).expect(401);
      const res = await ctx
        .http()
        .post('/api/auth/login')
        .send({ email, password: PASSWORD })
        .expect(403);
      expect(res.body.message).toBe('Account suspended');

      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'ACCOUNT_SUSPENDED',
          targetId: id,
        }),
      );
      expect(ctx.fakes.notifications.publish).toHaveBeenCalledWith({
        type: 'ACCOUNT_SUSPENDED',
        userId: id,
      });
    });

    it('applies to moderators too', async () => {
      const email = uniqueEmail();
      const created = await createModerator({ email }).expect(201);
      await suspend(created.body.id).expect(204);
      await ctx
        .http()
        .post('/api/auth/login')
        .send({ email, password: TEMP_PASSWORD })
        .expect(403);
    });

    it('reactivation restores login', async () => {
      const { id, email } = await registerUser(ctx);
      await suspend(id).expect(204);
      await reactivate(id).expect(204);
      await login(ctx, email);
    });

    it('rejects invalid transitions', async () => {
      const { id } = await registerUser(ctx);
      await reactivate(id).expect(409);
      await suspend(id).expect(204);
      await suspend(id).expect(409);
    });

    it('does not reactivate a self-deactivated account', async () => {
      const { id, email } = await registerUser(ctx);
      const cookie = await login(ctx, email);
      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(204);
      await reactivate(id).expect(409);
    });

    it('rejects admins, unknown ids and bad ids', async () => {
      const admins = await asAdmin('get', '/api/admin/accounts?role=ADMIN');
      await suspend(admins.body.data[0].id).expect(403);
      await suspend(objectId()).expect(404);
      await suspend('not-an-id').expect(400);
    });
  });

  describe('ACC-15 provider deactivation', () => {
    const path = (type: string, id: string, action: string) =>
      `/api/admin/providers/${type}/${id}/${action}`;

    it('deactivates, audits and notifies', async () => {
      const id = objectId();
      await asAdmin('patch', path('hotel', id, 'deactivate')).expect(204);
      expect(ctx.fakes.providers.setActive).toHaveBeenCalledWith(
        'hotel',
        id,
        false,
      );
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PROVIDER_DEACTIVATED',
          targetType: 'hotel',
        }),
      );
      expect(ctx.fakes.notifications.publish).toHaveBeenCalledWith({
        type: 'PROVIDER_DEACTIVATED',
        providerType: 'hotel',
        providerId: id,
      });
    });

    it('reactivates', async () => {
      const id = objectId();
      await asAdmin('patch', path('airline', id, 'reactivate')).expect(204);
      expect(ctx.fakes.providers.setActive).toHaveBeenCalledWith(
        'airline',
        id,
        true,
      );
    });

    it('handles missing, unchanged and invalid providers', async () => {
      ctx.fakes.providers.setActive.mockResolvedValueOnce('not_found');
      await asAdmin('patch', path('hotel', objectId(), 'deactivate')).expect(
        404,
      );
      ctx.fakes.providers.setActive.mockResolvedValueOnce('unchanged');
      await asAdmin('patch', path('hotel', objectId(), 'deactivate')).expect(
        409,
      );
      expect(ctx.fakes.notifications.publish).not.toHaveBeenCalled();
      await asAdmin('patch', path('train', objectId(), 'deactivate')).expect(
        400,
      );
      await asAdmin('patch', path('hotel', 'nope', 'deactivate')).expect(400);
    });
  });

  describe('ACC-17 booking list', () => {
    const list = (query: string) =>
      asAdmin('get', `/api/admin/bookings?${query}`);

    it('passes filters to the booking source', async () => {
      await list(
        'type=flight&status=Confirmed&from=2026-01-01&to=2026-02-01&page=2',
      ).expect(200);
      expect(ctx.fakes.adminBookings.list).toHaveBeenCalledWith({
        type: 'flight',
        status: 'Confirmed',
        from: new Date('2026-01-01'),
        // A date-only `to` covers the whole day (ACC-17).
        to: new Date('2026-02-01T23:59:59.999Z'),
        page: 2,
        pageSize: 10,
      });
    });

    it('adds the user name and keeps the source name for an unknown provider', async () => {
      const user = await registerUser(ctx);
      const providerId = objectId();
      ctx.fakes.adminBookings.list.mockResolvedValueOnce({
        rows: [
          {
            id: objectId(),
            reference: 'HTL-1',
            type: 'hotel',
            user: { id: user.id, name: '' },
            provider: { id: providerId, name: 'Old Hotel Name' },
            dates: { start: new Date('2026-12-01') },
            amount: { value: 90, currency: 'EGP' },
            status: 'Confirmed',
          },
        ],
        total: 1,
      } as never);

      const res = await list('').expect(200);

      expect(res.body.data[0]).toMatchObject({
        user: { id: user.id, name: 'Test User' },
        provider: { id: providerId, name: 'Old Hotel Name' },
      });
    });

    it.each([
      'type=train',
      'status=Paid',
      'from=not-a-date',
      'from=2026-02-01&to=2026-01-01',
    ])('rejects %s', async (query) => {
      await list(query).expect(400);
    });
  });

  describe('ACC-18 admin seeding', () => {
    it('refuses an email that belongs to a non-admin account', async () => {
      const { email } = await registerUser(ctx);
      await expect(
        ctx.app
          .get(UsersService)
          .seedAdmin({ name: 'Other', email, password: 'Different-pass1' }),
      ).rejects.toThrow('non-admin');
    });

    it('is idempotent and keeps the existing password', async () => {
      const result = await ctx.app.get(UsersService).seedAdmin({
        name: 'Other',
        email: ADMIN.email,
        password: 'Different-pass1',
      });
      expect(result).toBe('exists');
      await loginAdmin(ctx);
    });
  });
});

describe('Real integration with the other modules (no fakes)', () => {
  let ctx: TestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createTestContext({ useFakes: false });
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(() => ctx.close());

  describe("Member 3's flight bookings (ACC-12, ACC-17)", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const inDays = (days: number) => new Date(Date.now() + days * DAY);

    /**
     * Inserts a booking straight into Member 3's collection. These tests check
     * Member 1's adapter, not the booking flow, which Member 3 tests.
     */
    const insertFlightBooking = (fields: {
      userId: string;
      providerId: string;
      status: string;
      start: Date;
      end: Date;
      totalAmount: number;
      reference?: string | null;
      roundTripGroupId?: string | null;
    }) =>
      ctx.connection.collection('flightbookings').insertOne({
        userId: new Types.ObjectId(fields.userId),
        providerId: fields.providerId,
        status: fields.status,
        reference: fields.reference ?? null,
        totalAmount: fields.totalAmount,
        currency: 'EGP',
        holdExpiresAt: inDays(1),
        passengers: [],
        segments: [],
        datesStart: fields.start,
        datesEnd: fields.end,
        roundTripGroupId: fields.roundTripGroupId ?? null,
        policySnapshots: [],
      });

    it('lists flight bookings with user and airline names, one row per round trip', async () => {
      const airline = await ctx
        .http()
        .post('/api/airlines')
        .set('Cookie', adminCookie)
        .send({ name: 'Ledger Air', code: 'LG3' })
        .expect(201);
      const user = await registerUser(ctx);
      const providerId = airline.body.id as string;

      await insertFlightBooking({
        userId: user.id,
        providerId,
        status: 'Confirmed',
        reference: 'FLT-ONEWAY',
        start: inDays(40),
        end: inDays(40.1),
        totalAmount: 300,
      });
      for (const [start, amount] of [
        [inDays(60), 200],
        [inDays(67), 250],
      ] as const) {
        await insertFlightBooking({
          userId: user.id,
          providerId,
          status: 'Pending Payment',
          roundTripGroupId: 'trip-1',
          start,
          end: new Date(start.getTime() + DAY / 10),
          totalAmount: amount,
        });
      }

      const res = await ctx
        .http()
        .get('/api/admin/bookings?type=flight')
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 2,
        totalPages: 1,
      });
      expect(res.body.data).toMatchObject([
        {
          type: 'flight',
          status: 'Pending Payment',
          reference: null,
          user: { id: user.id, name: 'Test User' },
          provider: { id: providerId, name: 'Ledger Air' },
          amount: { value: 450, currency: 'EGP' },
        },
        {
          type: 'flight',
          status: 'Confirmed',
          reference: 'FLT-ONEWAY',
          user: { id: user.id, name: 'Test User' },
          provider: { id: providerId, name: 'Ledger Air' },
          amount: { value: 300, currency: 'EGP' },
        },
      ]);

      const confirmed = await ctx
        .http()
        .get('/api/admin/bookings?type=flight&status=Confirmed')
        .set('Cookie', adminCookie)
        .expect(200);
      expect(confirmed.body.total).toBe(1);
      expect(confirmed.body.data[0].reference).toBe('FLT-ONEWAY');
    });

    it('includes a flight departing later on the `to` day (ACC-17)', async () => {
      const user = await registerUser(ctx);
      await insertFlightBooking({
        userId: user.id,
        providerId: objectId(),
        status: 'Confirmed',
        reference: 'FLT-LASTDAY',
        start: new Date('2031-03-15T10:00:00Z'),
        end: new Date('2031-03-15T14:00:00Z'),
        totalAmount: 100,
      });
      const res = await ctx
        .http()
        .get('/api/admin/bookings?type=flight&from=2031-03-15&to=2031-03-15')
        .set('Cookie', adminCookie)
        .expect(200);
      expect(
        res.body.data.map((r: { reference: string }) => r.reference),
      ).toEqual(['FLT-LASTDAY']);
    });

    it('blocks deactivation while the user has an upcoming Confirmed flight', async () => {
      const { id, email } = await registerUser(ctx);
      await insertFlightBooking({
        userId: id,
        providerId: objectId(),
        status: 'Confirmed',
        reference: 'FLT-UPCOMING',
        start: inDays(10),
        end: inDays(10.1),
        totalAmount: 120,
      });
      const cookie = await login(ctx, email);

      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(409);
      await ctx.http().get('/api/auth/me').set('Cookie', cookie).expect(200);
    });
  });

  describe("Member 5's hotel reservations (ACC-12, ACC-17)", () => {
    const DAY = 24 * 60 * 60 * 1000;
    /** A Cairo calendar date `days` from today, as Member 5 stores it. */
    const cairoDate = (days: number) =>
      todayInPlatformZone(new Date(Date.now() + days * DAY));

    /** A hotel document with only what the name lookup reads. */
    const insertHotel = async (name: string) => {
      const { insertedId } = await ctx.connection
        .collection('hotels')
        .insertOne({ name, isActive: true });
      return insertedId.toString();
    };

    /**
     * Inserts a reservation straight into Member 5's collection. These tests
     * check Member 1's adapter, not the reservation flow, which Member 5 tests.
     */
    const insertReservation = (fields: {
      userId: string;
      hotelId: string;
      status: string;
      checkIn: string;
      checkOut: string;
      totalAmount: number;
      reference?: string | null;
    }) =>
      ctx.connection.collection('hotelreservations').insertOne({
        userId: new Types.ObjectId(fields.userId),
        hotelId: new Types.ObjectId(fields.hotelId),
        hotelName: 'Name When Booked',
        status: fields.status,
        reference: fields.reference ?? null,
        checkIn: fields.checkIn,
        checkOut: fields.checkOut,
        totalAmount: fields.totalAmount,
        holdExpiresAt: new Date(Date.now() + DAY),
        rooms: [],
      });

    it('lists hotel reservations with user and hotel names, every status', async () => {
      const user = await registerUser(ctx);
      const hotelId = await insertHotel('Nile View Hotel');
      await insertReservation({
        userId: user.id,
        hotelId,
        status: 'Confirmed',
        reference: 'HTL-LEDGER1',
        checkIn: cairoDate(300),
        checkOut: cairoDate(303),
        totalAmount: 900,
      });
      await insertReservation({
        userId: user.id,
        hotelId,
        status: 'Pending Payment',
        checkIn: cairoDate(310),
        checkOut: cairoDate(311),
        totalAmount: 150,
      });

      const res = await ctx
        .http()
        .get(`/api/admin/bookings?type=hotel&from=${cairoDate(299)}`)
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body).toMatchObject({ page: 1, pageSize: 10, total: 2 });
      expect(res.body.data).toMatchObject([
        {
          type: 'hotel',
          status: 'Pending Payment',
          reference: null,
          user: { id: user.id, name: 'Test User' },
          provider: { id: hotelId, name: 'Nile View Hotel' },
          amount: { value: 150, currency: 'EGP' },
        },
        {
          type: 'hotel',
          status: 'Confirmed',
          reference: 'HTL-LEDGER1',
          user: { id: user.id, name: 'Test User' },
          provider: { id: hotelId, name: 'Nile View Hotel' },
          amount: { value: 900, currency: 'EGP' },
        },
      ]);
    });

    it('merges flights and hotels into one list, latest start first', async () => {
      const user = await registerUser(ctx);
      const hotelId = await insertHotel('Merge Hotel');
      await insertReservation({
        userId: user.id,
        hotelId,
        status: 'Cancelled',
        checkIn: cairoDate(500),
        checkOut: cairoDate(502),
        totalAmount: 400,
      });
      const flightStart = new Date(Date.now() + 501.5 * DAY);
      await ctx.connection.collection('flightbookings').insertOne({
        userId: new Types.ObjectId(user.id),
        providerId: objectId(),
        status: 'Cancelled',
        reference: null,
        totalAmount: 250,
        currency: 'EGP',
        holdExpiresAt: new Date(Date.now() + DAY),
        passengers: [],
        segments: [],
        datesStart: flightStart,
        datesEnd: new Date(flightStart.getTime() + DAY / 10),
        roundTripGroupId: null,
        policySnapshots: [],
      });

      const res = await ctx
        .http()
        .get(
          `/api/admin/bookings?status=Cancelled&from=${cairoDate(499)}&to=${cairoDate(510)}`,
        )
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body.total).toBe(2);
      expect(res.body.data.map((row: { type: string }) => row.type)).toEqual([
        'flight',
        'hotel',
      ]);
    });

    it('blocks deactivation during a Confirmed stay that ends today (HTL-20 Upcoming rule)', async () => {
      const { id, email } = await registerUser(ctx);
      await insertReservation({
        userId: id,
        hotelId: await insertHotel('In Progress Hotel'),
        status: 'Confirmed',
        reference: 'HTL-INSTAY1',
        checkIn: cairoDate(-2),
        checkOut: cairoDate(0),
        totalAmount: 300,
      });
      const cookie = await login(ctx, email);

      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(409);
      await ctx.http().get('/api/auth/me').set('Cookie', cookie).expect(200);
    });

    it('allows deactivation when the only stays are past or not Confirmed', async () => {
      const { id, email } = await registerUser(ctx);
      const hotelId = await insertHotel('Past Hotel');
      await insertReservation({
        userId: id,
        hotelId,
        status: 'Confirmed',
        reference: 'HTL-PAST001',
        checkIn: cairoDate(-5),
        checkOut: cairoDate(-1),
        totalAmount: 300,
      });
      await insertReservation({
        userId: id,
        hotelId,
        status: 'Cancelled',
        checkIn: cairoDate(20),
        checkOut: cairoDate(22),
        totalAmount: 300,
      });
      const cookie = await login(ctx, email);

      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(204);
    });
  });

  it('creates moderators for real airlines and rejects unknown providers (ACC-13)', async () => {
    const airline = await ctx
      .http()
      .post('/api/airlines')
      .set('Cookie', adminCookie)
      .send({ name: 'Adapter Air', code: 'AD1' })
      .expect(201);

    const moderator = await ctx
      .http()
      .post('/api/admin/moderators')
      .set('Cookie', adminCookie)
      .send({
        name: 'Airline Mod',
        email: uniqueEmail(),
        role: 'AIRLINE_MODERATOR',
        providerId: airline.body.id,
        temporaryPassword: TEMP_PASSWORD,
      })
      .expect(201);
    expect(moderator.body.assignedProvider).toEqual({
      type: 'airline',
      id: airline.body.id,
    });

    for (const role of ['AIRLINE_MODERATOR', 'HOTEL_MODERATOR']) {
      await ctx
        .http()
        .post('/api/admin/moderators')
        .set('Cookie', adminCookie)
        .send({
          name: 'Unknown Provider Mod',
          email: uniqueEmail(),
          role,
          providerId: objectId(),
          temporaryPassword: TEMP_PASSWORD,
        })
        .expect(404);
    }
  });

  it('deactivates and reactivates a real airline (ACC-15)', async () => {
    const airline = await ctx
      .http()
      .post('/api/airlines')
      .set('Cookie', adminCookie)
      .send({ name: 'Switch Air', code: 'SW2' })
      .expect(201);
    const path = `/api/admin/providers/airline/${airline.body.id}`;

    await ctx
      .http()
      .patch(`${path}/deactivate`)
      .set('Cookie', adminCookie)
      .expect(204);
    const read = await ctx
      .http()
      .get(`/api/airlines/${airline.body.id}`)
      .expect(200);
    expect(read.body.isActive).toBe(false);

    await ctx
      .http()
      .patch(`${path}/deactivate`)
      .set('Cookie', adminCookie)
      .expect(409);
    await ctx
      .http()
      .patch(`${path}/reactivate`)
      .set('Cookie', adminCookie)
      .expect(204);
    await ctx
      .http()
      .patch(`/api/admin/providers/hotel/${objectId()}/deactivate`)
      .set('Cookie', adminCookie)
      .expect(404);
  });
});
