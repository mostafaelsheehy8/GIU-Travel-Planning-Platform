import { Types } from 'mongoose';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();

let tagCounter = 0;
const uniqueTag = () => {
  tagCounter += 1;
  return `tag${tagCounter}`;
};

describe('Browsing posts (BLG-02, BLG-08, GEN-10 visibility, ACC-12, ACC-16)', () => {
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

  const create = (cookie: string, body: object) =>
    ctx.http().post('/api/posts').set('Cookie', cookie).send(body);
  const publish = async (
    user: TestUser,
    tag: string,
    title = 'A published post',
    body = 'Some text about the trip.',
  ): Promise<string> => {
    const res = await create(user.cookie, {
      title,
      body,
      tags: [tag],
      status: 'PUBLISHED',
    }).expect(201);
    return res.body.id as string;
  };
  const list = (tag: string, query = '') =>
    ctx.http().get(`/api/posts?tag=${encodeURIComponent(tag)}${query}`);
  const titles = (res: { body: { data: { title: string }[] } }) =>
    res.body.data.map((card) => card.title);
  const hide = (id: string) =>
    ctx.connection
      .collection('posts')
      .updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { hiddenAt: new Date() } },
      );
  const suspend = (userId: string) =>
    ctx
      .http()
      .patch(`/api/admin/accounts/${userId}/suspend`)
      .set('Cookie', adminCookie)
      .expect(204);
  const deactivate = (user: TestUser) =>
    ctx
      .http()
      .delete('/api/users/me')
      .set('Cookie', user.cookie)
      .send({ confirm: true })
      .expect(204);

  describe('GET /api/posts', () => {
    it('is open to guests and lists only published posts', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      await create(user.cookie, {
        title: 'Still a draft',
        body: 'x',
        tags: [tag],
      }).expect(201);
      await publish(user, tag, 'Published one');
      const res = await list(tag).expect(200);
      expect(titles(res)).toEqual(['Published one']);
      expect(res.body).toMatchObject({ page: 1, pageSize: 10, total: 1 });
    });

    it('shows the card fields with an excerpt instead of the full body', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      await publish(user, tag, 'Long post', 'word '.repeat(100));
      const res = await list(tag).expect(200);
      const card = res.body.data[0];
      expect(card).toMatchObject({
        title: 'Long post',
        author: { id: user.id, name: 'Test User' },
        tags: [tag],
        likeCount: 0,
        commentCount: 0,
      });
      expect(card.publishedAt).toEqual(expect.any(String));
      expect(Array.from(card.excerpt as string).length).toBeLessThanOrEqual(
        150,
      );
      expect(card.excerpt.endsWith('…')).toBe(true);
      expect(card).not.toHaveProperty('body');
    });

    it('lists the newest post first', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      await publish(user, tag, 'first');
      await publish(user, tag, 'second');
      await publish(user, tag, 'third');
      const res = await list(tag).expect(200);
      expect(titles(res)).toEqual(['third', 'second', 'first']);
    });

    it('pages 10 at a time', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      for (let i = 1; i <= 12; i += 1) await publish(user, tag, `Post ${i}`);

      const first = await list(tag).expect(200);
      expect(first.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 12,
        totalPages: 2,
      });
      expect(first.body.data).toHaveLength(10);

      const second = await list(tag, '&page=2').expect(200);
      expect(second.body.data).toHaveLength(2);
      expect(titles(second)).toEqual(['Post 2', 'Post 1']);
    });

    it('rejects an invalid page', async () => {
      await ctx.http().get('/api/posts?page=0').expect(400);
      await ctx.http().get('/api/posts?page=abc').expect(400);
    });

    it('filters by tag, ignoring case and spaces', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      const other = uniqueTag();
      await publish(user, tag, 'Has the tag');
      await publish(user, other, 'Has another tag');
      const res = await list(`  ${tag.toUpperCase()} `).expect(200);
      expect(titles(res)).toEqual(['Has the tag']);
    });

    it('returns an empty list for a tag nobody uses', async () => {
      const res = await list('no-such-tag-anywhere').expect(200);
      expect(res.body).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    it('ignores a blank tag filter and rejects an over-long one', async () => {
      await ctx.http().get('/api/posts?tag=').expect(200);
      await list('x'.repeat(31)).expect(400);
    });

    it('does not list a post that went back to draft', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      const id = await publish(user, tag, 'Taken back');
      await ctx
        .http()
        .patch(`/api/posts/${id}`)
        .set('Cookie', user.cookie)
        .send({ status: 'DRAFT' })
        .expect(200);
      expect((await list(tag).expect(200)).body.total).toBe(0);
    });

    it('does not list hidden posts', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      await publish(user, tag, 'Visible');
      const hiddenId = await publish(user, tag, 'Hidden');
      await hide(hiddenId);
      const res = await list(tag).expect(200);
      expect(titles(res)).toEqual(['Visible']);
    });

    it('keeps listing the posts of a suspended author (ACC-16)', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      await publish(user, tag, 'Before suspension');
      await suspend(user.id);
      const res = await list(tag).expect(200);
      expect(titles(res)).toEqual(['Before suspension']);
      expect(res.body.data[0].author).toEqual({
        id: user.id,
        name: 'Test User',
      });
    });

    it('stops listing the posts of a deactivated author (ACC-12)', async () => {
      const gone = await newUser();
      const stays = await newUser();
      const tag = uniqueTag();
      await publish(gone, tag, 'From the deactivated user');
      await publish(stays, tag, 'From an active user');
      await deactivate(gone);
      const res = await list(tag).expect(200);
      expect(titles(res)).toEqual(['From an active user']);
      expect(res.body.total).toBe(1);
    });
  });

  describe('GET /api/tags/:tag/posts', () => {
    it('lists the posts of a tag for guests, ignoring case', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      await publish(user, tag, 'Tagged');
      await publish(user, uniqueTag(), 'Not tagged');
      const res = await ctx
        .http()
        .get(`/api/tags/${tag.toUpperCase()}/posts`)
        .expect(200);
      expect(titles(res)).toEqual(['Tagged']);
    });

    it('gives an empty list for an unknown or blank tag', async () => {
      const unknown = await ctx.http().get('/api/tags/nobody-uses-this/posts');
      expect(unknown.status).toBe(200);
      expect(unknown.body.data).toEqual([]);
      const blank = await ctx.http().get('/api/tags/%20/posts');
      expect(blank.status).toBe(200);
      expect(blank.body).toMatchObject({ data: [], total: 0, totalPages: 0 });
    });

    it('pages the list and rejects an invalid page', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      for (let i = 1; i <= 11; i += 1) await publish(user, tag, `Post ${i}`);
      const second = await ctx
        .http()
        .get(`/api/tags/${tag}/posts?page=2`)
        .expect(200);
      expect(second.body.data).toHaveLength(1);
      await ctx.http().get(`/api/tags/${tag}/posts?page=0`).expect(400);
    });
  });

  describe('GET /api/posts/:id', () => {
    const open = (id: string, cookie?: string) => {
      const req = ctx.http().get(`/api/posts/${id}`);
      return cookie ? req.set('Cookie', cookie) : req;
    };

    it('shows a published post to a guest', async () => {
      const user = await newUser();
      const tag = uniqueTag();
      const id = await publish(
        user,
        tag,
        'Open post',
        'Full text of the post.',
      );
      const res = await open(id).expect(200);
      expect(res.body).toMatchObject({
        id,
        title: 'Open post',
        body: 'Full text of the post.',
        author: { id: user.id, name: 'Test User' },
        status: 'PUBLISHED',
        tags: [tag],
        images: [],
        likeCount: 0,
        commentCount: 0,
        hidden: false,
      });
      expect(res.body.publishedAt).toEqual(expect.any(String));
    });

    it('keeps a draft private to its author', async () => {
      const author = await newUser();
      const other = await newUser();
      const draft = await create(author.cookie, {
        title: 'Private',
        body: 'x',
      }).expect(201);
      const id = draft.body.id as string;
      await open(id).expect(404);
      await open(id, other.cookie).expect(404);
      await open(id, adminCookie).expect(404);
      const own = await open(id, author.cookie).expect(200);
      expect(own.body.status).toBe('DRAFT');
    });

    it('shows a hidden post only to its author and admins (GEN-10)', async () => {
      const author = await newUser();
      const other = await newUser();
      const id = await publish(author, uniqueTag());
      await hide(id);
      await open(id).expect(404);
      await open(id, other.cookie).expect(404);
      const own = await open(id, author.cookie).expect(200);
      expect(own.body.hidden).toBe(true);
      const asAdmin = await open(id, adminCookie).expect(200);
      expect(asAdmin.body.hidden).toBe(true);
    });

    it('still shows the post of a suspended author (ACC-16)', async () => {
      const author = await newUser();
      const id = await publish(author, uniqueTag());
      await suspend(author.id);
      const res = await open(id).expect(200);
      expect(res.body.author).toEqual({ id: author.id, name: 'Test User' });
    });

    it('hides the post of a deactivated author from everyone but admins (ACC-12)', async () => {
      const author = await newUser();
      const other = await newUser();
      const id = await publish(author, uniqueTag());
      await deactivate(author);
      await open(id).expect(404);
      await open(id, other.cookie).expect(404);
      const asAdmin = await open(id, adminCookie).expect(200);
      expect(asAdmin.body.author).toEqual({ id: null, name: 'Deleted user' });
    });

    it('returns 404 for an unknown post and 400 for a malformed id', async () => {
      await open(objectId()).expect(404);
      await open('not-an-id').expect(400);
    });

    it('does not mistake /mine for a post id', async () => {
      const user = await newUser();
      await ctx.http().get('/api/posts/mine').expect(401);
      await ctx
        .http()
        .get('/api/posts/mine')
        .set('Cookie', user.cookie)
        .expect(200);
    });
  });
});
