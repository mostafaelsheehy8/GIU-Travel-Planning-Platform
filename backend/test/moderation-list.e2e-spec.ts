import { Types } from 'mongoose';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();

describe('The admin report list (GEN-09, GEN-10)', () => {
  let ctx: TestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(() => ctx.close());

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }
  type TestUser = Awaited<ReturnType<typeof newUser>>;

  const createPost = async (user: TestUser) =>
    (
      await ctx
        .http()
        .post('/api/posts')
        .set('Cookie', user.cookie)
        .send({ title: 'A post', body: 'Text.', status: 'PUBLISHED' })
        .expect(201)
    ).body.id as string;
  const reportPost = async (user: TestUser, postId: string, reason = 'Spam') =>
    (
      await ctx
        .http()
        .post('/api/reports')
        .set('Cookie', user.cookie)
        .send({ targetType: 'post', targetId: postId, reason })
        .expect(201)
    ).body.id as string;
  const list = (query = '', cookie = adminCookie) =>
    ctx.http().get(`/api/admin/reports${query}`).set('Cookie', cookie);
  const resolve = (id: string, action: string) =>
    ctx
      .http()
      .patch(`/api/admin/reports/${id}`)
      .set('Cookie', adminCookie)
      .send({ action });

  const postIds: string[] = [];
  const reportIds: string[] = [];
  let author: TestUser;
  let reporter: TestUser;

  beforeAll(async () => {
    author = await newUser();
    reporter = await newUser();
    for (let i = 1; i <= 12; i += 1) {
      const postId = await createPost(author);
      postIds.push(postId);
      reportIds.push(await reportPost(reporter, postId, `Reason ${i}`));
    }
  });

  it('is for admins only', async () => {
    await ctx.http().get('/api/admin/reports').expect(401);
    await list('', reporter.cookie).expect(403);
  });

  it('lists the open reports oldest first, 10 per page', async () => {
    const first = await list().expect(200);
    expect(first.body).toMatchObject({
      page: 1,
      pageSize: 10,
      total: 12,
      totalPages: 2,
    });
    expect(first.body.data).toHaveLength(10);
    expect(first.body.data[0]).toMatchObject({
      id: reportIds[0],
      targetType: 'post',
      targetId: postIds[0],
      reason: 'Reason 1',
      status: 'OPEN',
      resolvedAt: null,
      resolvedBy: null,
      reporter: { id: reporter.id, name: 'Test User' },
    });
    expect(first.body.data[0].createdAt).toEqual(expect.any(String));

    const second = await list('?page=2').expect(200);
    expect(second.body.data.map((row: { id: string }) => row.id)).toEqual([
      reportIds[10],
      reportIds[11],
    ]);
  });

  it('filters by type and by status', async () => {
    const commentId = (
      await ctx
        .http()
        .post(`/api/posts/${postIds[0]}/comments`)
        .set('Cookie', author.cookie)
        .send({ content: 'A comment' })
        .expect(201)
    ).body.id as string;
    await ctx
      .http()
      .post('/api/reports')
      .set('Cookie', reporter.cookie)
      .send({ targetType: 'comment', targetId: commentId, reason: 'Rude' })
      .expect(201);
    const comments = await list('?type=comment').expect(200);
    expect(comments.body.total).toBe(1);
    expect(comments.body.data[0].targetType).toBe('comment');

    await resolve(reportIds[0], 'dismiss').expect(200);
    await resolve(reportIds[1], 'hide').expect(200);
    const dismissed = await list('?status=DISMISSED').expect(200);
    expect(dismissed.body.data.map((row: { id: string }) => row.id)).toEqual([
      reportIds[0],
    ]);
    const hidden = await list('?status=HIDDEN').expect(200);
    expect(hidden.body.data.map((row: { id: string }) => row.id)).toEqual([
      reportIds[1],
    ]);
    const open = await list().expect(200);
    expect(open.body.total).toBe(11);
    const none = await list('?status=DELETED').expect(200);
    expect(none.body).toMatchObject({ data: [], total: 0, totalPages: 0 });
  });

  it('rejects an invalid status, type or page', async () => {
    await list('?status=open').expect(400);
    await list('?status=bogus').expect(400);
    await list('?type=hotel').expect(400);
    await list('?page=0').expect(400);
  });

  it('shows a deactivated reporter as "Deleted user"', async () => {
    const leaver = await newUser();
    const postId = await createPost(author);
    const id = await reportPost(leaver, postId, 'From someone who left');
    await ctx
      .http()
      .delete('/api/users/me')
      .set('Cookie', leaver.cookie)
      .send({ confirm: true })
      .expect(204);
    const res = await list('?page=2').expect(200);
    const row = (res.body.data as { id: string; reporter: unknown }[]).find(
      (r) => r.id === id,
    );
    expect(row?.reporter).toEqual({ id: null, name: 'Deleted user' });
  });

  it('keeps unknown report ids out of the list', async () => {
    await resolve(objectId(), 'dismiss').expect(404);
  });
});
