import { Types } from 'mongoose';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();

describe('Comments (BLG-05, BLG-07) and deleting a post (BLG-04)', () => {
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

  const createPost = async (
    user: TestUser,
    status: 'DRAFT' | 'PUBLISHED' = 'PUBLISHED',
  ): Promise<string> => {
    const res = await ctx
      .http()
      .post('/api/posts')
      .set('Cookie', user.cookie)
      .send({ title: 'A post', body: 'Text of the post.', status })
      .expect(201);
    return res.body.id as string;
  };
  const comment = (cookie: string, postId: string, content: unknown) =>
    ctx
      .http()
      .post(`/api/posts/${postId}/comments`)
      .set('Cookie', cookie)
      .send({ content });
  const addComment = async (user: TestUser, postId: string, content: string) =>
    (await comment(user.cookie, postId, content).expect(201)).body.id as string;
  const list = (postId: string, query = '', cookie?: string) => {
    const req = ctx.http().get(`/api/posts/${postId}/comments${query}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const detail = (postId: string, cookie?: string) => {
    const req = ctx.http().get(`/api/posts/${postId}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const edit = (cookie: string, commentId: string, body: object) =>
    ctx
      .http()
      .patch(`/api/comments/${commentId}`)
      .set('Cookie', cookie)
      .send(body);
  const remove = (cookie: string, commentId: string) =>
    ctx.http().delete(`/api/comments/${commentId}`).set('Cookie', cookie);
  const contents = (res: { body: { data: { content: string }[] } }) =>
    res.body.data.map((row) => row.content);
  const hideComment = (id: string) =>
    ctx.connection
      .collection('comments')
      .updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { hiddenAt: new Date() } },
      );

  describe('BLG-05 add and read comments', () => {
    it('requires login and the USER role', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await ctx
        .http()
        .post(`/api/posts/${postId}/comments`)
        .send({ content: 'hi' })
        .expect(401);
      await comment(adminCookie, postId, 'hi').expect(403);
    });

    it('adds a comment and counts it', async () => {
      const author = await newUser();
      const reader = await newUser();
      const postId = await createPost(author);
      const res = await comment(
        reader.cookie,
        postId,
        '  Great post!  ',
      ).expect(201);
      expect(res.body).toMatchObject({
        postId,
        content: 'Great post!',
        author: { id: reader.id, name: 'Test User' },
        hidden: false,
      });
      expect(res.body.id).toEqual(expect.any(String));

      const page = await detail(postId).expect(200);
      expect(page.body.commentCount).toBe(1);
      expect(page.body.comments.total).toBe(1);
      expect(page.body.comments.data[0].content).toBe('Great post!');
    });

    it('rejects empty, blank, missing and over-long comments', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await comment(author.cookie, postId, '').expect(400);
      await comment(author.cookie, postId, '   ').expect(400);
      await comment(author.cookie, postId, undefined).expect(400);
      await comment(author.cookie, postId, 5).expect(400);
      await comment(author.cookie, postId, 'x'.repeat(501)).expect(400);
      await comment(author.cookie, postId, 'x'.repeat(500)).expect(201);
      const page = await detail(postId).expect(200);
      expect(page.body.commentCount).toBe(1);
    });

    it('rejects fields the client may not set', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await ctx
        .http()
        .post(`/api/posts/${postId}/comments`)
        .set('Cookie', author.cookie)
        .send({ content: 'hi', authorId: objectId() })
        .expect(400);
    });

    it('is not allowed on drafts, hidden posts, unknown posts or deactivated authors', async () => {
      const author = await newUser();
      const other = await newUser();
      const draftId = await createPost(author, 'DRAFT');
      await comment(other.cookie, draftId, 'hi').expect(404);
      await comment(author.cookie, draftId, 'hi').expect(404);

      const hiddenId = await createPost(author);
      await ctx.connection
        .collection('posts')
        .updateOne(
          { _id: new Types.ObjectId(hiddenId) },
          { $set: { hiddenAt: new Date() } },
        );
      await comment(other.cookie, hiddenId, 'hi').expect(404);

      await comment(other.cookie, objectId(), 'hi').expect(404);
      await comment(other.cookie, 'not-an-id', 'hi').expect(400);

      const gone = await newUser();
      const goneId = await createPost(gone);
      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', gone.cookie)
        .send({ confirm: true })
        .expect(204);
      await comment(other.cookie, goneId, 'hi').expect(404);
    });

    it('lists comments oldest first and lets guests read them', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await addComment(author, postId, 'first');
      await addComment(author, postId, 'second');
      await addComment(author, postId, 'third');
      const res = await list(postId).expect(200);
      expect(contents(res)).toEqual(['first', 'second', 'third']);
      expect(res.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 3,
        totalPages: 1,
      });
    });

    it('pages the comments 10 at a time, and the post page shows the first page', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      for (let i = 1; i <= 12; i += 1)
        await addComment(author, postId, `c${i}`);

      const first = await list(postId).expect(200);
      expect(first.body.data).toHaveLength(10);
      expect(first.body).toMatchObject({ total: 12, totalPages: 2 });
      expect(contents(first)[0]).toBe('c1');

      const second = await list(postId, '?page=2').expect(200);
      expect(contents(second)).toEqual(['c11', 'c12']);
      await list(postId, '?page=0').expect(400);

      const page = await detail(postId).expect(200);
      expect(page.body.commentCount).toBe(12);
      expect(page.body.comments.data).toHaveLength(10);
      expect(page.body.comments.total).toBe(12);
    });

    it('does not let others read the comments of a draft', async () => {
      const author = await newUser();
      const postId = await createPost(author, 'DRAFT');
      await list(postId).expect(404);
    });
  });

  describe('BLG-07 edit and delete my own comment', () => {
    it('edits my comment', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const commentId = await addComment(author, postId, 'before');
      const res = await edit(author.cookie, commentId, {
        content: '  after  ',
      }).expect(200);
      expect(res.body).toMatchObject({ id: commentId, content: 'after' });
      const read = await list(postId).expect(200);
      expect(contents(read)).toEqual(['after']);
    });

    it('rejects an invalid edit and keeps the old text', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const commentId = await addComment(author, postId, 'keep me');
      await edit(author.cookie, commentId, {}).expect(400);
      await edit(author.cookie, commentId, { content: '  ' }).expect(400);
      await edit(author.cookie, commentId, { content: 'x'.repeat(501) }).expect(
        400,
      );
      const read = await list(postId).expect(200);
      expect(contents(read)).toEqual(['keep me']);
    });

    it("forbids changing someone else's comment", async () => {
      const author = await newUser();
      const other = await newUser();
      const postId = await createPost(author);
      const commentId = await addComment(author, postId, 'mine');
      await edit(other.cookie, commentId, { content: 'hijack' }).expect(403);
      await remove(other.cookie, commentId).expect(403);
      await ctx
        .http()
        .patch(`/api/comments/${commentId}`)
        .send({ content: 'x' })
        .expect(401);
      await ctx.http().delete(`/api/comments/${commentId}`).expect(401);
      await edit(adminCookie, commentId, { content: 'x' }).expect(403);
      await remove(adminCookie, commentId).expect(403);
      const read = await list(postId).expect(200);
      expect(contents(read)).toEqual(['mine']);
    });

    it('returns 404 for an unknown comment and 400 for a malformed id', async () => {
      const user = await newUser();
      await edit(user.cookie, objectId(), { content: 'x' }).expect(404);
      await remove(user.cookie, objectId()).expect(404);
      await edit(user.cookie, 'not-an-id', { content: 'x' }).expect(400);
      await remove(user.cookie, 'not-an-id').expect(400);
    });

    it('deletes my comment and lowers the comment count', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const keep = await addComment(author, postId, 'keep');
      const drop = await addComment(author, postId, 'drop');
      expect((await detail(postId).expect(200)).body.commentCount).toBe(2);

      await remove(author.cookie, drop).expect(204);
      await remove(author.cookie, drop).expect(404);
      const page = await detail(postId).expect(200);
      expect(page.body.commentCount).toBe(1);
      expect(
        page.body.comments.data.map((row: { content: string }) => row.content),
      ).toEqual(['keep']);
      expect(keep).toEqual(expect.any(String));
    });
  });

  describe('hidden comments and deactivated authors (GEN-10, ACC-12)', () => {
    it('shows a hidden comment only to its author and admins', async () => {
      const author = await newUser();
      const commenter = await newUser();
      const other = await newUser();
      const postId = await createPost(author);
      const commentId = await addComment(commenter, postId, 'hidden one');
      await addComment(other, postId, 'visible one');
      await hideComment(commentId);

      expect(contents(await list(postId).expect(200))).toEqual(['visible one']);
      expect(
        contents(await list(postId, '', other.cookie).expect(200)),
      ).toEqual(['visible one']);

      const own = await list(postId, '', commenter.cookie).expect(200);
      expect(contents(own)).toEqual(['hidden one', 'visible one']);
      expect(own.body.data[0].hidden).toBe(true);

      const asAdmin = await list(postId, '', adminCookie).expect(200);
      expect(contents(asAdmin)).toEqual(['hidden one', 'visible one']);

      await edit(other.cookie, commentId, { content: 'x' }).expect(404);
      await remove(other.cookie, commentId).expect(404);
    });

    it('shows the comments of a deactivated user as "Deleted user"', async () => {
      const author = await newUser();
      const leaver = await newUser();
      const postId = await createPost(author);
      await addComment(leaver, postId, 'I was here');
      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', leaver.cookie)
        .send({ confirm: true })
        .expect(204);
      const res = await list(postId).expect(200);
      expect(res.body.data[0].author).toEqual({
        id: null,
        name: 'Deleted user',
      });
      expect(res.body.data[0].content).toBe('I was here');
    });

    it('keeps the comments of a suspended user visible with their name (ACC-16)', async () => {
      const author = await newUser();
      const commenter = await newUser();
      const postId = await createPost(author);
      await addComment(commenter, postId, 'still here');
      await ctx
        .http()
        .patch(`/api/admin/accounts/${commenter.id}/suspend`)
        .set('Cookie', adminCookie)
        .expect(204);
      const res = await list(postId).expect(200);
      expect(res.body.data[0].author).toEqual({
        id: commenter.id,
        name: 'Test User',
      });
    });
  });

  describe('BLG-04 deleting a post', () => {
    it('also deletes its comments and likes', async () => {
      const author = await newUser();
      const reader = await newUser();
      const postId = await createPost(author);
      await addComment(reader, postId, 'a comment');
      await ctx
        .http()
        .post(`/api/posts/${postId}/like`)
        .set('Cookie', reader.cookie)
        .expect(201);
      const filter = { postId: new Types.ObjectId(postId) };
      expect(
        await ctx.connection.collection('comments').countDocuments(filter),
      ).toBe(1);
      expect(
        await ctx.connection.collection('likes').countDocuments(filter),
      ).toBe(1);

      await ctx
        .http()
        .delete(`/api/posts/${postId}`)
        .set('Cookie', author.cookie)
        .expect(204);
      expect(
        await ctx.connection.collection('comments').countDocuments(filter),
      ).toBe(0);
      expect(
        await ctx.connection.collection('likes').countDocuments(filter),
      ).toBe(0);
      await detail(postId).expect(404);
    });
  });
});
