import { Types } from 'mongoose';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();
const valid = {
  title: 'Three days in Cairo',
  body: 'We visited the pyramids.',
};

describe('Blog posts (BLG-01, BLG-03, BLG-04, BLG-08)', () => {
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
  const create = (cookie: string, body: object) =>
    ctx.http().post('/api/posts').set('Cookie', cookie).send(body);
  const edit = (cookie: string, id: string, body: object) =>
    ctx.http().patch(`/api/posts/${id}`).set('Cookie', cookie).send(body);
  const remove = (cookie: string, id: string) =>
    ctx.http().delete(`/api/posts/${id}`).set('Cookie', cookie);
  const mine = (cookie: string, query = '') =>
    ctx.http().get(`/api/posts/mine${query}`).set('Cookie', cookie);
  const failedFields = (res: { body: { details: { field: string }[] } }) =>
    res.body.details.map((detail) => detail.field);

  describe('BLG-01 create a post', () => {
    it('requires login and the USER role', async () => {
      const guest = await ctx.http().post('/api/posts').send(valid).expect(401);
      expect(guest.body.statusCode).toBe(401);
      await create(adminCookie, valid).expect(403);
    });

    it('saves a Draft by default, written by the logged-in user', async () => {
      const { id, cookie } = await newUser();
      const res = await create(cookie, valid).expect(201);
      expect(res.body).toMatchObject({
        title: valid.title,
        body: valid.body,
        status: 'DRAFT',
        publishedAt: null,
        tags: [],
        images: [],
        likeCount: 0,
        commentCount: 0,
        hidden: false,
        author: { id, name: 'Test User' },
      });
      expect(res.body.id).toEqual(expect.any(String));
    });

    it('publishes immediately when asked', async () => {
      const { cookie } = await newUser();
      const res = await create(cookie, {
        ...valid,
        status: 'PUBLISHED',
      }).expect(201);
      expect(res.body.status).toBe('PUBLISHED');
      expect(res.body.publishedAt).toEqual(expect.any(String));
    });

    it('rejects a missing title or body', async () => {
      const { cookie } = await newUser();
      const noTitle = await create(cookie, { body: 'x' }).expect(400);
      expect(failedFields(noTitle)).toEqual(['title']);
      const noBody = await create(cookie, { title: 'x' }).expect(400);
      expect(failedFields(noBody)).toEqual(['body']);
    });

    it('rejects a title or body that is only spaces', async () => {
      const { cookie } = await newUser();
      await create(cookie, { ...valid, title: '   ' }).expect(400);
      await create(cookie, { ...valid, body: ' \n ' }).expect(400);
    });

    it('rejects an invalid status', async () => {
      const { cookie } = await newUser();
      await create(cookie, { ...valid, status: 'ARCHIVED' }).expect(400);
    });

    it('rejects fields the client may not set', async () => {
      const { cookie } = await newUser();
      await create(cookie, { ...valid, authorId: objectId() }).expect(400);
      await create(cookie, { ...valid, likeCount: 99 }).expect(400);
    });
  });

  describe('BLG-08 tags', () => {
    it('trims, lower-cases and de-duplicates tags', async () => {
      const { cookie } = await newUser();
      const res = await create(cookie, {
        ...valid,
        tags: [' Cairo ', 'cairo', 'Food'],
      }).expect(201);
      expect(res.body.tags).toEqual(['cairo', 'food']);
    });

    it('allows 5 tags of 30 characters but not 6 tags', async () => {
      const { cookie } = await newUser();
      const five = ['a', 'b', 'c', 'd', 'x'.repeat(30)];
      await create(cookie, { ...valid, tags: five }).expect(201);
      const six = await create(cookie, {
        ...valid,
        tags: [...five, 'f'],
      }).expect(400);
      expect(failedFields(six)).toEqual(['tags']);
    });

    it('rejects a tag longer than 30 characters', async () => {
      const { cookie } = await newUser();
      await create(cookie, { ...valid, tags: ['x'.repeat(31)] }).expect(400);
    });

    it('rejects tags that are not a list of strings', async () => {
      const { cookie } = await newUser();
      await create(cookie, { ...valid, tags: 'food' }).expect(400);
      await create(cookie, { ...valid, tags: [1, 2] }).expect(400);
    });

    it('lets the author replace and clear tags', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, { ...valid, tags: ['old'] }).expect(
        201,
      );
      const replaced = await edit(cookie, post.body.id, {
        tags: ['New', 'cairo'],
      }).expect(200);
      expect(replaced.body.tags).toEqual(['new', 'cairo']);
      const cleared = await edit(cookie, post.body.id, { tags: [] }).expect(
        200,
      );
      expect(cleared.body.tags).toEqual([]);
    });

    it('saves nothing when an edit has too many tags', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, { ...valid, tags: ['keep'] }).expect(
        201,
      );
      await edit(cookie, post.body.id, {
        title: 'Should not save',
        tags: ['a', 'b', 'c', 'd', 'e', 'f'],
      }).expect(400);
      const unchanged = await edit(cookie, post.body.id, {}).expect(200);
      expect(unchanged.body.title).toBe(valid.title);
      expect(unchanged.body.tags).toEqual(['keep']);
    });
  });

  describe('BLG-03 my posts', () => {
    it('requires login and the USER role', async () => {
      await ctx.http().get('/api/posts/mine').expect(401);
      await mine(adminCookie).expect(403);
    });

    it('is empty for a new user', async () => {
      const { cookie } = await newUser();
      const res = await mine(cookie).expect(200);
      expect(res.body).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    it('lists my drafts and published posts, and nobody else is', async () => {
      const a = await newUser();
      const b = await newUser();
      await create(a.cookie, { ...valid, title: 'A draft' }).expect(201);
      await create(a.cookie, {
        ...valid,
        title: 'A published',
        status: 'PUBLISHED',
      }).expect(201);
      await create(b.cookie, { ...valid, title: 'B post' }).expect(201);

      const res = await mine(a.cookie).expect(200);
      expect(res.body.total).toBe(2);
      const titles = res.body.data.map((row: { title: string }) => row.title);
      expect(titles).toEqual(['A published', 'A draft']);
      expect(res.body.data[0]).toMatchObject({
        title: 'A published',
        status: 'PUBLISHED',
        likeCount: 0,
        commentCount: 0,
        hidden: false,
      });
      expect(res.body.data[0].createdAt).toEqual(expect.any(String));
      expect(res.body.data[1].status).toBe('DRAFT');
    });

    it('pages the list 10 at a time', async () => {
      const { cookie } = await newUser();
      for (let i = 1; i <= 12; i += 1) {
        await create(cookie, { ...valid, title: `Post ${i}` }).expect(201);
      }
      const first = await mine(cookie).expect(200);
      expect(first.body).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 12,
        totalPages: 2,
      });
      expect(first.body.data).toHaveLength(10);
      expect(first.body.data[0].title).toBe('Post 12');

      const second = await mine(cookie, '?page=2').expect(200);
      expect(second.body.data).toHaveLength(2);
      expect(second.body.data[1].title).toBe('Post 1');
    });

    it('rejects an invalid page', async () => {
      const { cookie } = await newUser();
      await mine(cookie, '?page=0').expect(400);
      await mine(cookie, '?page=abc').expect(400);
    });
  });

  describe('BLG-04 edit and delete my own post', () => {
    it('edits the title and body', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, valid).expect(201);
      const res = await edit(cookie, post.body.id, {
        title: 'New title',
        body: 'New body',
      }).expect(200);
      expect(res.body).toMatchObject({
        id: post.body.id,
        title: 'New title',
        body: 'New body',
      });
    });

    it('leaves the post unchanged for an empty edit', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, valid).expect(201);
      const res = await edit(cookie, post.body.id, {}).expect(200);
      expect(res.body).toMatchObject({ title: valid.title, body: valid.body });
    });

    it('rejects a blank or null title or body', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, valid).expect(201);
      await edit(cookie, post.body.id, { title: '  ' }).expect(400);
      await edit(cookie, post.body.id, { title: null }).expect(400);
      await edit(cookie, post.body.id, { body: '' }).expect(400);
    });

    it('publishes a draft and moves it back to draft', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, valid).expect(201);
      const published = await edit(cookie, post.body.id, {
        status: 'PUBLISHED',
      }).expect(200);
      expect(published.body.status).toBe('PUBLISHED');
      expect(published.body.publishedAt).toEqual(expect.any(String));

      const draft = await edit(cookie, post.body.id, {
        status: 'DRAFT',
      }).expect(200);
      expect(draft.body.status).toBe('DRAFT');
      expect(draft.body.publishedAt).toBeNull();
    });

    it('requires login and the USER role', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, valid).expect(201);
      const url = `/api/posts/${post.body.id}`;
      await ctx.http().patch(url).send({ title: 'x' }).expect(401);
      await ctx.http().delete(url).expect(401);
      await edit(adminCookie, post.body.id, { title: 'x' }).expect(403);
      await remove(adminCookie, post.body.id).expect(403);
    });

    it("forbids changing another user's published post", async () => {
      const author = await newUser();
      const other = await newUser();
      const post = await create(author.cookie, {
        ...valid,
        status: 'PUBLISHED',
      }).expect(201);
      await edit(other.cookie, post.body.id, { title: 'Hijacked' }).expect(403);
      await remove(other.cookie, post.body.id).expect(403);
      const still = await edit(author.cookie, post.body.id, {}).expect(200);
      expect(still.body.title).toBe(valid.title);
    });

    it("does not reveal another user's draft", async () => {
      const author = await newUser();
      const other = await newUser();
      const post = await create(author.cookie, valid).expect(201);
      await edit(other.cookie, post.body.id, { title: 'x' }).expect(404);
      await remove(other.cookie, post.body.id).expect(404);
    });

    it('returns 404 for an unknown post and 400 for a malformed id', async () => {
      const { cookie } = await newUser();
      await edit(cookie, objectId(), { title: 'x' }).expect(404);
      await remove(cookie, objectId()).expect(404);
      await edit(cookie, 'not-an-id', { title: 'x' }).expect(400);
      await remove(cookie, 'not-an-id').expect(400);
    });

    it('deletes the post', async () => {
      const { cookie } = await newUser();
      const post = await create(cookie, valid).expect(201);
      await remove(cookie, post.body.id).expect(204);
      await edit(cookie, post.body.id, { title: 'x' }).expect(404);
      await remove(cookie, post.body.id).expect(404);
      const list = await mine(cookie).expect(200);
      expect(list.body.total).toBe(0);
    });
  });
});
