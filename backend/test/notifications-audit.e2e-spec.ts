import { Types } from 'mongoose';
import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { ProviderType, Role } from '../src/users/user.enums';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

/**
 * Member 6 ports with the real implementations wired in (useFakes: false):
 * CurrencyCatalog (GEN-12), Notifications and Notifier (GEN-01), AuditLog
 * (GEN-07), driven through Member 1's real admin and profile endpoints.
 */
describe('Notifications and audit log (e2e)', () => {
  let ctx: TestContext;
  let admin: string;
  let notifications: NotificationsService;

  beforeAll(async () => {
    ctx = await createTestContext({ useFakes: false });
    admin = await loginAdmin(ctx);
    notifications = ctx.app.get(NotificationsService);
    await ctx.app.get(ReferenceDataService).seed(loadReferenceData());
  });
  afterAll(() => ctx?.close());

  const as = (cookie: string, method: 'get' | 'patch', url: string) =>
    ctx.http()[method](url).set('Cookie', cookie);

  async function newUser() {
    const user = await registerUser(ctx);
    return { ...user, cookie: await login(ctx, user.email) };
  }

  describe('CurrencyCatalog (ACC-09, GEN-12)', () => {
    it('accepts a supported currency and rejects others', async () => {
      const user = await newUser();
      await as(user.cookie, 'patch', '/api/users/me')
        .send({ preferredCurrency: 'EGP' })
        .expect(200);
      const res = await as(user.cookie, 'patch', '/api/users/me')
        .send({ preferredCurrency: 'CAD' })
        .expect(400);
      expect(res.body.message).toBe('preferredCurrency is not supported');
    });
  });

  describe('admin actions write the audit log and notify (GEN-07, GEN-01)', () => {
    it('records suspend and reactivate, and notifies the account', async () => {
      const user = await registerUser(ctx);
      await as(admin, 'patch', `/api/admin/accounts/${user.id}/suspend`).expect(
        204,
      );
      await as(
        admin,
        'patch',
        `/api/admin/accounts/${user.id}/reactivate`,
      ).expect(204);

      const logs = await as(admin, 'get', '/api/admin/audit-logs').expect(200);
      expect(logs.body.data.slice(0, 2)).toEqual([
        expect.objectContaining({
          action: 'ACCOUNT_REACTIVATED',
          targetType: 'account',
          targetId: user.id,
          actor: expect.objectContaining({
            name: 'Admin',
            email: 'admin@test.local',
          }),
        }),
        expect.objectContaining({
          action: 'ACCOUNT_SUSPENDED',
          targetId: user.id,
        }),
      ]);

      const cookie = await login(ctx, user.email);
      const list = await as(cookie, 'get', '/api/notifications').expect(200);
      expect(list.body).toMatchObject({ page: 1, pageSize: 10, total: 2 });
      expect(list.body.data.map((n: { type: string }) => n.type)).toEqual([
        'ACCOUNT_REACTIVATED',
        'ACCOUNT_SUSPENDED',
      ]);
      expect(list.body.data[0]).toMatchObject({ read: false, readAt: null });
    });
  });

  describe('GET /api/admin/audit-logs', () => {
    it('is admin only', async () => {
      await ctx.http().get('/api/admin/audit-logs').expect(401);
      const user = await newUser();
      await as(user.cookie, 'get', '/api/admin/audit-logs').expect(403);
    });

    it('validates the page', async () => {
      const res = await as(admin, 'get', '/api/admin/audit-logs?page=0').expect(
        400,
      );
      expect(res.body.details[0].field).toBe('page');
    });

    it('lists any target type and keeps entries whose admin is gone', async () => {
      const missingAdmin = new Types.ObjectId().toString();
      await ctx.connection.collection('audit_logs').insertOne({
        actorId: new Types.ObjectId(missingAdmin),
        action: 'POST_DELETED',
        targetType: 'post',
        targetId: 'p1',
        createdAt: new Date(Date.now() + 60_000),
      });
      const res = await as(admin, 'get', '/api/admin/audit-logs').expect(200);
      expect(res.body.data[0]).toMatchObject({
        action: 'POST_DELETED',
        targetType: 'post',
        actor: null,
      });
    });
  });

  describe('GET /api/notifications', () => {
    it('requires login', async () => {
      await ctx.http().get('/api/notifications').expect(401);
      await ctx.http().get('/api/notifications/unread-count').expect(401);
    });

    it('returns an empty page for a new user', async () => {
      const user = await newUser();
      const res = await as(user.cookie, 'get', '/api/notifications').expect(
        200,
      );
      expect(res.body).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    it('pages 10 at a time, newest first, showing only my own', async () => {
      const user = await newUser();
      const other = await newUser();
      for (let i = 1; i <= 12; i += 1) {
        await notifications.notify([user.id], 'BOOKING_CONFIRMED', { n: i });
      }
      await notifications.notify([other.id], 'BOOKING_CANCELLED', {});

      const first = await as(user.cookie, 'get', '/api/notifications').expect(
        200,
      );
      expect(first.body).toMatchObject({ total: 12, totalPages: 2 });
      expect(first.body.data).toHaveLength(10);
      expect(first.body.data[0].data).toEqual({ n: 12 });

      const second = await as(
        user.cookie,
        'get',
        '/api/notifications?page=2',
      ).expect(200);
      expect(second.body.data.map((n: { data: object }) => n.data)).toEqual([
        { n: 2 },
        { n: 1 },
      ]);
    });
  });

  describe('unread count and mark as read', () => {
    it('counts unread, marks one read and keeps the first read time', async () => {
      const user = await newUser();
      await notifications.notify([user.id], 'REFUND_UPDATED', { ref: 'A' });
      await notifications.notify([user.id], 'REFUND_UPDATED', { ref: 'B' });
      const count = () =>
        as(user.cookie, 'get', '/api/notifications/unread-count').expect(200);
      expect((await count()).body).toEqual({ count: 2 });

      const list = await as(user.cookie, 'get', '/api/notifications');
      const id = list.body.data[0].id;
      const first = await as(
        user.cookie,
        'patch',
        `/api/notifications/${id}/read`,
      ).expect(200);
      expect(first.body).toMatchObject({ id, read: true });
      expect(first.body.readAt).not.toBeNull();

      const again = await as(
        user.cookie,
        'patch',
        `/api/notifications/${id}/read`,
      ).expect(200);
      expect(again.body.readAt).toBe(first.body.readAt);
      expect((await count()).body).toEqual({ count: 1 });
    });

    it("refuses another user's notification, even for an admin", async () => {
      const owner = await newUser();
      const other = await newUser();
      await notifications.notify([owner.id], 'BOOKING_CANCELLED', {});
      const id = (await as(owner.cookie, 'get', '/api/notifications')).body
        .data[0].id;
      await as(other.cookie, 'patch', `/api/notifications/${id}/read`).expect(
        403,
      );
      await as(admin, 'patch', `/api/notifications/${id}/read`).expect(403);
    });

    it('returns 404 for a missing id and 400 for an invalid one', async () => {
      const user = await newUser();
      const missing = new Types.ObjectId().toString();
      await as(
        user.cookie,
        'patch',
        `/api/notifications/${missing}/read`,
      ).expect(404);
      await as(user.cookie, 'patch', '/api/notifications/abc/read').expect(400);
    });
  });

  describe('NotificationsService', () => {
    it('sends one notification per distinct user, and nothing for none', async () => {
      const user = await registerUser(ctx);
      await notifications.notify([user.id, user.id], 'BOOKING_CONFIRMED', {});
      await notifications.notify([], 'BOOKING_CONFIRMED', {});
      expect(
        await ctx.connection
          .collection('notifications')
          .countDocuments({ userId: new Types.ObjectId(user.id) }),
      ).toBe(1);
    });

    it("notifies a deactivated provider's moderators (ACC-15)", async () => {
      const hotelId = new Types.ObjectId();
      const { insertedId } = await ctx.connection
        .collection('users')
        .insertOne({
          name: 'Hotel Moderator',
          email: 'moderator@hotel.test',
          passwordHash: 'x',
          role: Role.HOTEL_MODERATOR,
          status: 'SUSPENDED',
          assignedProvider: { type: ProviderType.HOTEL, id: hotelId },
        });

      await notifications.publish({
        type: 'PROVIDER_DEACTIVATED',
        providerType: ProviderType.HOTEL,
        providerId: hotelId.toString(),
      });

      const sent = await ctx.connection
        .collection('notifications')
        .findOne({ userId: insertedId });
      expect(sent).toMatchObject({
        type: 'PROVIDER_DEACTIVATED',
        data: { providerType: 'hotel', providerId: hotelId.toString() },
        readAt: null,
      });
    });
  });
});
