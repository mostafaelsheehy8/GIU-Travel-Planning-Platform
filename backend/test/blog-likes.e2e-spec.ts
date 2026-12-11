import { Types } from 'mongoose';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();

describe('Likes (BLG-06) and ranking by likes plus comments (BLG-09)', () => {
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
    options: {
      status?: 'DRAFT' | 'PUBLISHED';
      title?: string;
      tags?: string[];
    } = {},
  ): Promise<string> => {
    const res = await ctx
      .http()
      .post('/api/posts')
      .set('Cookie', user.cookie)
      .send({
        title: options.title ?? 'A post',
        body: 'Text of the post.',
        tags: options.tags ?? [],
        status: options.status ?? 'PUBLISHED',
      })
      .expect(201);
    return res.body.id as string;
  };
  const like = (cookie: string, postId: string) =>
    ctx.http().post(`/api/posts/${postId}/like`).set('Cookie', cookie);
  const unlike = (cookie: string, postId: string) =>
    ctx.http().delete(`/api/posts/${postId}/like`).set('Cookie', cookie);
  const likeCount = async (postId: string) =>
    (await ctx.http().get(`/api/posts/${postId}`).expect(200)).body
      .likeCount as number;

  describe('liking and unliking', () => {
    it('requires login and the USER role', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await ctx.http().post(`/api/posts/${postId}/like`).expect(401);
      await ctx.http().delete(`/api/posts/${postId}/like`).expect(401);
      await like(adminCookie, postId).expect(403);
      await unlike(adminCookie, postId).expect(403);
    });

    it('likes a post once and keeps the count', async () => {
      const author = await newUser();
      const fan = await newUser();
      const second = await newUser();
      const postId = await createPost(author);

      const first = await like(fan.cookie, postId).expect(201);
      expect(first.body).toEqual({ liked: true, likeCount: 1 });
      const again = await like(fan.cookie, postId).expect(409);
      expect(again.body.statusCode).toBe(409);
      expect(await likeCount(postId)).toBe(1);

      const other = await like(second.cookie, postId).expect(201);
      expect(other.body).toEqual({ liked: true, likeCount: 2 });
      expect(await likeCount(postId)).toBe(2);
    });

    it('lets an author like their own post', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await like(author.cookie, postId).expect(201);
      expect(await likeCount(postId)).toBe(1);
    });

    it('tells a user whether they like the post, for the page to start right', async () => {
      const author = await newUser();
      const fan = await newUser();
      const other = await newUser();
      const postId = await createPost(author);
      const state = (cookie: string) =>
        ctx.http().get(`/api/posts/${postId}/like`).set('Cookie', cookie);

      expect((await state(fan.cookie).expect(200)).body).toEqual({
        liked: false,
        likeCount: 0,
      });
      await like(fan.cookie, postId).expect(201);
      expect((await state(fan.cookie).expect(200)).body).toEqual({
        liked: true,
        likeCount: 1,
      });
      expect((await state(other.cookie).expect(200)).body).toEqual({
        liked: false,
        likeCount: 1,
      });
      await unlike(fan.cookie, postId).expect(200);
      expect((await state(fan.cookie).expect(200)).body.liked).toBe(false);

      await ctx.http().get(`/api/posts/${postId}/like`).expect(401);
      await state(adminCookie).expect(403);
      const draftId = await createPost(author, { status: 'DRAFT' });
      await ctx
        .http()
        .get(`/api/posts/${draftId}/like`)
        .set('Cookie', fan.cookie)
        .expect(404);
    });

    it('removes a like and lets the user like again', async () => {
      const author = await newUser();
      const fan = await newUser();
      const postId = await createPost(author);
      await like(fan.cookie, postId).expect(201);

      const removed = await unlike(fan.cookie, postId).expect(200);
      expect(removed.body).toEqual({ liked: false, likeCount: 0 });
      expect(await likeCount(postId)).toBe(0);

      await unlike(fan.cookie, postId).expect(404);
      expect(await likeCount(postId)).toBe(0);

      await like(fan.cookie, postId).expect(201);
      expect(await likeCount(postId)).toBe(1);
    });

    it('cannot remove a like that was never given', async () => {
      const author = await newUser();
      const stranger = await newUser();
      const postId = await createPost(author);
      await unlike(stranger.cookie, postId).expect(404);
    });

    it('is not allowed on drafts, hidden posts or unknown posts', async () => {
      const author = await newUser();
      const fan = await newUser();
      const draftId = await createPost(author, { status: 'DRAFT' });
      await like(fan.cookie, draftId).expect(404);
      await like(author.cookie, draftId).expect(404);

      const hiddenId = await createPost(author);
      await ctx.connection
        .collection('posts')
        .updateOne(
          { _id: new Types.ObjectId(hiddenId) },
          { $set: { hiddenAt: new Date() } },
        );
      await like(fan.cookie, hiddenId).expect(404);

      await like(fan.cookie, objectId()).expect(404);
      await like(fan.cookie, 'not-an-id').expect(400);
      await unlike(fan.cookie, 'not-an-id').expect(400);
    });

    it('counts one like when the same user sends many requests at once', async () => {
      const author = await newUser();
      const fan = await newUser();
      const postId = await createPost(author);
      const results = await Promise.all(
        Array.from({ length: 6 }, () => like(fan.cookie, postId)),
      );
      const statuses = results.map((res) => res.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
      expect(await likeCount(postId)).toBe(1);
    });

    it('shows the like count on the post page and in the post list', async () => {
      const author = await newUser();
      const fan = await newUser();
      const tag = `likes${Date.now()}`;
      const postId = await createPost(author, { tags: [tag] });
      await like(fan.cookie, postId).expect(201);
      expect(await likeCount(postId)).toBe(1);
      const cards = await ctx.http().get(`/api/posts?tag=${tag}`).expect(200);
      expect(cards.body.data[0].likeCount).toBe(1);
      const mine = await ctx
        .http()
        .get('/api/posts/mine')
        .set('Cookie', author.cookie)
        .expect(200);
      expect(mine.body.data[0].likeCount).toBe(1);
    });
  });

  describe('BLG-09 ranking with real likes and comments', () => {
    it('ranks search results by likes plus comments, newest first on a tie', async () => {
      const author = await newUser();
      const f1 = await newUser();
      const f2 = await newUser();
      const f3 = await newUser();
      const tok = `rk${Date.now()}x`;

      const quiet = await createPost(author, { title: `${tok} quiet` });
      const likesOnly = await createPost(author, {
        title: `${tok} likes only`,
      });
      const mixedOld = await createPost(author, { title: `${tok} mixed old` });
      const mixedNew = await createPost(author, { title: `${tok} mixed new` });

      // likes only: 2 likes -> score 2
      await like(f1.cookie, likesOnly).expect(201);
      await like(f2.cookie, likesOnly).expect(201);
      // mixed old: 1 like + 2 comments -> score 3
      await like(f1.cookie, mixedOld).expect(201);
      await ctx
        .http()
        .post(`/api/posts/${mixedOld}/comments`)
        .set('Cookie', f2.cookie)
        .send({ content: 'a' })
        .expect(201);
      await ctx
        .http()
        .post(`/api/posts/${mixedOld}/comments`)
        .set('Cookie', f3.cookie)
        .send({ content: 'b' })
        .expect(201);
      // mixed new: 3 comments -> score 3, newer than mixed old
      for (const text of ['x', 'y', 'z']) {
        await ctx
          .http()
          .post(`/api/posts/${mixedNew}/comments`)
          .set('Cookie', f1.cookie)
          .send({ content: text })
          .expect(201);
      }

      const res = await ctx.http().get(`/api/posts?q=${tok}`).expect(200);
      const titles = res.body.data.map((card: { title: string }) => card.title);
      expect(titles).toEqual([
        `${tok} mixed new`,
        `${tok} mixed old`,
        `${tok} likes only`,
        `${tok} quiet`,
      ]);
      expect(quiet).toEqual(expect.any(String));
    });
  });
});
