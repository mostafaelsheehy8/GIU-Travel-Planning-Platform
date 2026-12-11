import { Types } from 'mongoose';
import {
  ITINERARY_MODERATION,
  ModerationTarget,
  REVIEW_MODERATION,
} from '../src/moderation/moderation.ports';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();

describe('Reports and moderation (GEN-09, GEN-10, GEN-07)', () => {
  let ctx: TestContext;
  let adminCookie: string;
  let adminId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    adminCookie = await loginAdmin(ctx);
    const me = await ctx
      .http()
      .get('/api/auth/me')
      .set('Cookie', adminCookie)
      .expect(200);
    adminId = me.body.id as string;
  });
  afterAll(() => ctx.close());
  beforeEach(() => jest.clearAllMocks());

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }
  type TestUser = Awaited<ReturnType<typeof newUser>>;

  const createPost = async (
    user: TestUser,
    status: 'DRAFT' | 'PUBLISHED' = 'PUBLISHED',
  ) =>
    (
      await ctx
        .http()
        .post('/api/posts')
        .set('Cookie', user.cookie)
        .send({ title: 'A post', body: 'Text of the post.', status })
        .expect(201)
    ).body.id as string;
  const createComment = async (
    user: TestUser,
    postId: string,
    content = 'A comment',
  ) =>
    (
      await ctx
        .http()
        .post(`/api/posts/${postId}/comments`)
        .set('Cookie', user.cookie)
        .send({ content })
        .expect(201)
    ).body.id as string;
  const report = (cookie: string, body: object) =>
    ctx.http().post('/api/reports').set('Cookie', cookie).send(body);
  const reportContent = (
    user: TestUser,
    targetType: string,
    targetId: string,
    reason = 'Spam',
  ) => report(user.cookie, { targetType, targetId, reason });
  const reportId = async (
    user: TestUser,
    targetType: string,
    targetId: string,
  ) =>
    (await reportContent(user, targetType, targetId).expect(201)).body
      .id as string;
  const asAdmin = (method: 'get' | 'patch' | 'delete', url: string) =>
    ctx.http()[method](url).set('Cookie', adminCookie);
  const resolve = (id: string, action: unknown, cookie = adminCookie) =>
    ctx
      .http()
      .patch(`/api/admin/reports/${id}`)
      .set('Cookie', cookie)
      .send({ action });
  const hideContent = (type: string, id: string, cookie = adminCookie) =>
    ctx
      .http()
      .patch(`/api/admin/content/${type}/${id}/hide`)
      .set('Cookie', cookie);
  const deleteContent = (type: string, id: string, cookie = adminCookie) =>
    ctx.http().delete(`/api/admin/content/${type}/${id}`).set('Cookie', cookie);
  const readPost = (id: string, cookie?: string) => {
    const req = ctx.http().get(`/api/posts/${id}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const readComments = (postId: string, cookie?: string) => {
    const req = ctx.http().get(`/api/posts/${postId}/comments`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const setHidden = (collection: 'posts' | 'comments', id: string) =>
    ctx.connection
      .collection(collection)
      .updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { hiddenAt: new Date() } },
      );
  /** Looks through the pages of the admin list for one report. */
  async function findReport(id: string, status: string) {
    for (let page = 1; page <= 50; page += 1) {
      const res = await asAdmin(
        'get',
        `/api/admin/reports?status=${status}&page=${page}`,
      ).expect(200);
      const hit = (res.body.data as { id: string }[]).find(
        (row) => row.id === id,
      );
      if (hit) return hit as Record<string, unknown>;
      if (page >= res.body.totalPages) return undefined;
    }
    return undefined;
  }
  const reviewTarget = () => ctx.app.get<ModerationTarget>(REVIEW_MODERATION);
  const itineraryTarget = () =>
    ctx.app.get<ModerationTarget>(ITINERARY_MODERATION);
  const auditEntry = (
    action: string,
    targetType: string,
    targetId: string,
  ) => ({
    actorId: adminId,
    action,
    targetType,
    targetId,
  });

  describe('GEN-09 reporting content', () => {
    it('requires login and the USER role', async () => {
      await ctx
        .http()
        .post('/api/reports')
        .send({ targetType: 'post', targetId: objectId(), reason: 'x' })
        .expect(401);
      await report(adminCookie, {
        targetType: 'post',
        targetId: objectId(),
        reason: 'x',
      }).expect(403);
    });

    it('reports a published post with a reason', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const res = await reportContent(
        reporter,
        'post',
        postId,
        '  Spam  ',
      ).expect(201);
      expect(res.body).toMatchObject({
        targetType: 'post',
        targetId: postId,
        reason: 'Spam',
        status: 'OPEN',
      });
      expect(res.body.id).toEqual(expect.any(String));
    });

    it('validates the request', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const send = (body: object) => report(reporter.cookie, body);
      await send({ targetType: 'post', targetId: postId }).expect(400);
      await send({
        targetType: 'post',
        targetId: postId,
        reason: '   ',
      }).expect(400);
      await send({
        targetType: 'post',
        targetId: postId,
        reason: 'x'.repeat(501),
      }).expect(400);
      await send({ targetType: 'hotel', targetId: postId, reason: 'x' }).expect(
        400,
      );
      await send({ targetId: postId, reason: 'x' }).expect(400);
      await send({
        targetType: 'post',
        targetId: 'not-an-id',
        reason: 'x',
      }).expect(400);
      await send({
        targetType: 'post',
        targetId: postId,
        reason: 'x',
        status: 'DISMISSED',
      }).expect(400);
      await send({
        targetType: 'post',
        targetId: postId,
        reason: 'x'.repeat(500),
      }).expect(201);
    });

    it('gives 404 for content that does not exist or that the user could not open', async () => {
      const author = await newUser();
      const reporter = await newUser();
      await reportContent(reporter, 'post', objectId()).expect(404);
      await reportContent(reporter, 'comment', objectId()).expect(404);

      const draftId = await createPost(author, 'DRAFT');
      await reportContent(reporter, 'post', draftId).expect(404);

      const hiddenPost = await createPost(author);
      const commentOnHiddenPost = await createComment(reporter, hiddenPost);
      await setHidden('posts', hiddenPost);
      await reportContent(reporter, 'post', hiddenPost).expect(404);
      await reportContent(reporter, 'comment', commentOnHiddenPost).expect(404);

      const openPost = await createPost(author);
      const hiddenComment = await createComment(author, openPost);
      await setHidden('comments', hiddenComment);
      await reportContent(reporter, 'comment', hiddenComment).expect(404);

      const gone = await newUser();
      const goneId = await createPost(gone);
      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', gone.cookie)
        .send({ confirm: true })
        .expect(204);
      await reportContent(reporter, 'post', goneId).expect(404);
    });

    it('lets a user report an item only once', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const other = await newUser();
      const postId = await createPost(author);
      const otherPostId = await createPost(author);
      await reportContent(reporter, 'post', postId).expect(201);
      const again = await reportContent(
        reporter,
        'post',
        postId,
        'Different reason',
      ).expect(409);
      expect(again.body.statusCode).toBe(409);
      await reportContent(other, 'post', postId).expect(201);
      await reportContent(reporter, 'post', otherPostId).expect(201);
    });

    it('creates one report when the same user sends many requests at once', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          reportContent(reporter, 'post', postId),
        ),
      );
      expect(results.map((res) => res.status).sort()).toEqual([
        201, 409, 409, 409, 409,
      ]);
    });

    it('reports a comment', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const commentId = await createComment(author, postId);
      const res = await reportContent(reporter, 'comment', commentId).expect(
        201,
      );
      expect(res.body).toMatchObject({
        targetType: 'comment',
        targetId: commentId,
      });
    });

    it('links each report to the page that shows the content', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const commentId = await createComment(author, postId);
      const onPost = await reportId(reporter, 'post', postId);
      const onComment = await reportId(reporter, 'comment', commentId);
      const itineraryId = objectId();
      const spy = jest
        .spyOn(itineraryTarget(), 'isReportable')
        .mockResolvedValue(true);
      let onItinerary: string;
      try {
        onItinerary = await reportId(reporter, 'itinerary', itineraryId);
      } finally {
        spy.mockRestore();
      }

      expect((await findReport(onPost, 'OPEN'))?.contentPath).toBe(
        `/blog/${postId}`,
      );
      expect((await findReport(onComment, 'OPEN'))?.contentPath).toBe(
        `/blog/${postId}`,
      );
      expect((await findReport(onItinerary, 'OPEN'))?.contentPath).toBe(
        `/itineraries/${itineraryId}`,
      );

      const resolved = await resolve(onPost, 'delete').expect(200);
      expect(resolved.body.contentPath).toBeNull();
    });

    it.each(['review', 'itinerary'])(
      'gives 404 when reporting a %s that does not exist',
      async (type) => {
        const reporter = await newUser();
        await reportContent(reporter, type, objectId()).expect(404);
      },
    );
    it.each([
      ['review', reviewTarget],
      ['itinerary', itineraryTarget],
    ])(
      'reports a %s that its owner says can be opened',
      async (type, target) => {
        const reporter = await newUser();
        const id = objectId();
        const spy = jest
          .spyOn(target(), 'isReportable')
          .mockResolvedValue(true);
        try {
          const res = await reportContent(reporter, type, id).expect(201);
          expect(res.body).toMatchObject({ targetType: type, targetId: id });
          expect(spy).toHaveBeenCalledWith(id);
          spy.mockResolvedValue(false);
          await reportContent(await newUser(), type, id).expect(404);
        } finally {
          spy.mockRestore();
        }
      },
    );
  });

  describe('GEN-10 resolving a report', () => {
    it('dismisses a report and leaves the content alone', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const id = await reportId(reporter, 'post', postId);
      const res = await resolve(id, 'dismiss').expect(200);
      expect(res.body).toMatchObject({
        id,
        status: 'DISMISSED',
        resolvedBy: adminId,
        reporter: { id: reporter.id, name: 'Test User' },
      });
      expect(res.body.resolvedAt).toEqual(expect.any(String));
      await readPost(postId).expect(200);
      expect(ctx.fakes.audit.record).not.toHaveBeenCalled();
      expect(await findReport(id, 'OPEN')).toBeUndefined();
      expect(await findReport(id, 'DISMISSED')).toBeDefined();
    });

    it('hides a post, audits it and resolves the other reports about it', async () => {
      const author = await newUser();
      const first = await newUser();
      const second = await newUser();
      const postId = await createPost(author);
      const firstId = await reportId(first, 'post', postId);
      const secondId = await reportId(second, 'post', postId);

      const res = await resolve(firstId, 'hide').expect(200);
      expect(res.body).toMatchObject({
        id: firstId,
        status: 'HIDDEN',
        resolvedBy: adminId,
      });

      await readPost(postId).expect(404);
      const own = await readPost(postId, author.cookie).expect(200);
      expect(own.body.hidden).toBe(true);
      await readPost(postId, adminCookie).expect(200);

      expect(ctx.fakes.audit.record).toHaveBeenCalledTimes(1);
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        auditEntry('POST_HIDDEN', 'post', postId),
      );

      const other = await findReport(secondId, 'HIDDEN');
      expect(other).toMatchObject({ status: 'HIDDEN', resolvedBy: adminId });
      expect(await findReport(secondId, 'OPEN')).toBeUndefined();
    });

    it('deletes a post with its comments and likes, and audits it', async () => {
      const author = await newUser();
      const reader = await newUser();
      const second = await newUser();
      const postId = await createPost(author);
      await createComment(reader, postId);
      await ctx
        .http()
        .post(`/api/posts/${postId}/like`)
        .set('Cookie', reader.cookie)
        .expect(201);
      const firstId = await reportId(reader, 'post', postId);
      const secondId = await reportId(second, 'post', postId);

      const res = await resolve(firstId, 'delete').expect(200);
      expect(res.body.status).toBe('DELETED');

      await readPost(postId).expect(404);
      await readPost(postId, author.cookie).expect(404);
      const filter = { postId: new Types.ObjectId(postId) };
      expect(
        await ctx.connection.collection('comments').countDocuments(filter),
      ).toBe(0);
      expect(
        await ctx.connection.collection('likes').countDocuments(filter),
      ).toBe(0);
      expect(ctx.fakes.audit.record).toHaveBeenCalledTimes(1);
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        auditEntry('POST_DELETED', 'post', postId),
      );
      expect(await findReport(secondId, 'DELETED')).toBeDefined();
    });

    it('hides a comment and lowers the comment count', async () => {
      const author = await newUser();
      const commenter = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const commentId = await createComment(commenter, postId, 'Rude comment');
      await createComment(author, postId, 'Fine comment');
      const id = await reportId(reporter, 'comment', commentId);
      expect((await readPost(postId).expect(200)).body.commentCount).toBe(2);

      await resolve(id, 'hide').expect(200);

      const guest = await readComments(postId).expect(200);
      expect(
        guest.body.data.map((c: { content: string }) => c.content),
      ).toEqual(['Fine comment']);
      const own = await readComments(postId, commenter.cookie).expect(200);
      expect(own.body.data[0]).toMatchObject({
        content: 'Rude comment',
        hidden: true,
      });
      expect((await readPost(postId).expect(200)).body.commentCount).toBe(1);
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        auditEntry('COMMENT_HIDDEN', 'comment', commentId),
      );
    });

    it('deletes a comment through a report and audits it', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const commentId = await createComment(author, postId);
      const id = await reportId(reporter, 'comment', commentId);
      await resolve(id, 'delete').expect(200);
      expect((await readComments(postId).expect(200)).body.total).toBe(0);
      expect((await readPost(postId).expect(200)).body.commentCount).toBe(0);
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        auditEntry('COMMENT_DELETED', 'comment', commentId),
      );
    });

    it('does not count a hidden comment twice when it is hidden and then deleted', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const c1 = await createComment(author, postId, 'one');
      const c2 = await createComment(author, postId, 'two');
      const count = async () =>
        (await readPost(postId).expect(200)).body.commentCount as number;
      expect(await count()).toBe(2);
      await hideContent('comment', c1).expect(204);
      expect(await count()).toBe(1);
      await deleteContent('comment', c1).expect(204);
      expect(await count()).toBe(1);
      await deleteContent('comment', c2).expect(204);
      expect(await count()).toBe(0);
    });

    it('rejects a bad resolution request', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const id = await reportId(reporter, 'post', postId);
      await resolve(objectId(), 'dismiss').expect(404);
      await resolve('not-an-id', 'dismiss').expect(400);
      await resolve(id, 'ban').expect(400);
      await resolve(id, undefined).expect(400);
      await ctx
        .http()
        .patch(`/api/admin/reports/${id}`)
        .send({ action: 'dismiss' })
        .expect(401);
      await resolve(id, 'dismiss', reporter.cookie).expect(403);
      await resolve(id, 'dismiss').expect(200);
      const twice = await resolve(id, 'hide').expect(409);
      expect(twice.body.statusCode).toBe(409);
      await readPost(postId).expect(200);
    });

    it('cannot hide or delete content the author already deleted, but can dismiss', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const postId = await createPost(author);
      const hideId = await reportId(reporter, 'post', postId);
      await ctx
        .http()
        .delete(`/api/posts/${postId}`)
        .set('Cookie', author.cookie)
        .expect(204);
      const hide = await resolve(hideId, 'hide').expect(404);
      expect(hide.body.message).toContain('dismiss');
      await resolve(hideId, 'delete').expect(404);
      await resolve(hideId, 'dismiss').expect(200);
      expect(ctx.fakes.audit.record).not.toHaveBeenCalled();
    });

    it.each([
      ['review', reviewTarget],
      ['itinerary', itineraryTarget],
    ])('hides and deletes a %s through its owner', async (type, target) => {
      const reporter = await newUser();
      const second = await newUser();
      const id = objectId();
      const upper = type.toUpperCase();
      const spies = [
        jest.spyOn(target(), 'isReportable').mockResolvedValue(true),
        jest.spyOn(target(), 'hide').mockResolvedValue('changed'),
        jest.spyOn(target(), 'delete').mockResolvedValue(true),
      ];
      try {
        const hideReport = await reportId(reporter, type, id);
        await resolve(hideReport, 'hide').expect(200);
        expect(target().hide).toHaveBeenCalledWith(id, adminId);
        expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
          auditEntry(`${upper}_HIDDEN`, type, id),
        );

        const deleteReport = await reportId(second, type, id);
        const res = await resolve(deleteReport, 'delete').expect(200);
        expect(res.body.status).toBe('DELETED');
        expect(target().delete).toHaveBeenCalledWith(id);
        expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
          auditEntry(`${upper}_DELETED`, type, id),
        );
      } finally {
        spies.forEach((spy) => spy.mockRestore());
      }
    });
  });

  describe('GEN-10 hiding and deleting content directly', () => {
    it('hides a post directly', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await hideContent('post', postId).expect(204);
      await readPost(postId).expect(404);
      expect(
        (await readPost(postId, author.cookie).expect(200)).body.hidden,
      ).toBe(true);
      expect(ctx.fakes.audit.record).toHaveBeenCalledTimes(1);
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        auditEntry('POST_HIDDEN', 'post', postId),
      );

      const again = await hideContent('post', postId).expect(409);
      expect(again.body.statusCode).toBe(409);
      expect(ctx.fakes.audit.record).toHaveBeenCalledTimes(1);
    });

    it('resolves the open reports of the content it hides or deletes', async () => {
      const author = await newUser();
      const reporter = await newUser();
      const hiddenPost = await createPost(author);
      const hiddenReport = await reportId(reporter, 'post', hiddenPost);
      await hideContent('post', hiddenPost).expect(204);
      expect(await findReport(hiddenReport, 'HIDDEN')).toBeDefined();

      const deletedPost = await createPost(author);
      const deletedReport = await reportId(reporter, 'post', deletedPost);
      await deleteContent('post', deletedPost).expect(204);
      expect(await findReport(deletedReport, 'DELETED')).toBeDefined();
    });

    it('deletes a post and a comment directly', async () => {
      const author = await newUser();
      const fan = await newUser();
      const postId = await createPost(author);
      const commentId = await createComment(fan, postId);
      await deleteContent('comment', commentId).expect(204);
      await deleteContent('comment', commentId).expect(404);
      expect((await readPost(postId).expect(200)).body.commentCount).toBe(0);

      await createComment(fan, postId);
      await ctx
        .http()
        .post(`/api/posts/${postId}/like`)
        .set('Cookie', fan.cookie)
        .expect(201);
      await deleteContent('post', postId).expect(204);
      await deleteContent('post', postId).expect(404);
      await readPost(postId).expect(404);
      const filter = { postId: new Types.ObjectId(postId) };
      expect(
        await ctx.connection.collection('comments').countDocuments(filter),
      ).toBe(0);
      expect(
        await ctx.connection.collection('likes').countDocuments(filter),
      ).toBe(0);
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        auditEntry('POST_DELETED', 'post', postId),
      );
      expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
        auditEntry('COMMENT_DELETED', 'comment', commentId),
      );
    });

    it('rejects bad requests and non-admins', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await hideContent('post', objectId()).expect(404);
      await deleteContent('comment', objectId()).expect(404);
      await hideContent('hotel', postId).expect(400);
      await deleteContent('hotel', postId).expect(400);
      await hideContent('post', 'not-an-id').expect(400);
      await deleteContent('post', 'not-an-id').expect(400);
      await hideContent('post', postId, author.cookie).expect(403);
      await deleteContent('post', postId, author.cookie).expect(403);
      await ctx
        .http()
        .patch(`/api/admin/content/post/${postId}/hide`)
        .expect(401);
      await ctx.http().delete(`/api/admin/content/post/${postId}`).expect(401);
      await readPost(postId).expect(200);
      expect(ctx.fakes.audit.record).not.toHaveBeenCalled();
    });

    it.each(['review', 'itinerary'])(
      'gives 404 for a %s that does not exist',
      async (type) => {
        await hideContent(type, objectId()).expect(404);
        await deleteContent(type, objectId()).expect(404);
        expect(ctx.fakes.audit.record).not.toHaveBeenCalled();
      },
    );
    it.each([
      ['review', reviewTarget],
      ['itinerary', itineraryTarget],
    ])('hides and deletes a %s through its owner', async (type, target) => {
      const id = objectId();
      const upper = type.toUpperCase();
      const hide = jest.spyOn(target(), 'hide');
      const remove = jest.spyOn(target(), 'delete');
      try {
        hide.mockResolvedValueOnce('changed');
        await hideContent(type, id).expect(204);
        expect(hide).toHaveBeenCalledWith(id, adminId);
        expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
          auditEntry(`${upper}_HIDDEN`, type, id),
        );

        hide.mockResolvedValueOnce('unchanged');
        await hideContent(type, id).expect(409);
        hide.mockResolvedValueOnce('not_found');
        await hideContent(type, id).expect(404);
        expect(ctx.fakes.audit.record).toHaveBeenCalledTimes(1);

        remove.mockResolvedValueOnce(true);
        await deleteContent(type, id).expect(204);
        expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
          auditEntry(`${upper}_DELETED`, type, id),
        );
        remove.mockResolvedValueOnce(false);
        await deleteContent(type, id).expect(404);
      } finally {
        hide.mockRestore();
        remove.mockRestore();
      }
    });
  });
});
