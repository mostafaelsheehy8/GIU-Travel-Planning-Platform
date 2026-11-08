import { Types } from 'mongoose';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

let counter = 0;
/** A unique lower-case word, so each test only finds its own posts. */
const token = () => {
  counter += 1;
  return `zq${counter}k`;
};

describe('Searching posts (BLG-09)', () => {
  let ctx: TestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(() => ctx.close());

  async function newUser(name?: string) {
    const { id, email } = await registerUser(ctx);
    const cookie = await login(ctx, email);
    if (name) {
      await ctx
        .http()
        .patch('/api/users/me')
        .set('Cookie', cookie)
        .send({ name })
        .expect(200);
    }
    return { id, cookie };
  }
  type TestUser = Awaited<ReturnType<typeof newUser>>;

  const publish = async (
    user: TestUser,
    title: string,
    options: { tags?: string[]; body?: string } = {},
  ): Promise<string> => {
    const res = await ctx
      .http()
      .post('/api/posts')
      .set('Cookie', user.cookie)
      .send({
        title,
        body: options.body ?? 'Some text about the trip.',
        tags: options.tags ?? [],
        status: 'PUBLISHED',
      })
      .expect(201);
    return res.body.id as string;
  };
  const search = (q: string, query = '') =>
    ctx.http().get(`/api/posts?q=${encodeURIComponent(q)}${query}`);
  const titles = (res: { body: { data: { title: string }[] } }) =>
    res.body.data.map((card) => card.title);
  const setCounts = (id: string, likeCount: number, commentCount: number) =>
    ctx.connection
      .collection('posts')
      .updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { likeCount, commentCount } },
      );

  describe('what is searched', () => {
    it('finds posts by title, ignoring case and matching part of a word', async () => {
      const user = await newUser();
      const tok = token();
      await publish(user, `Sunset over ${tok.toUpperCase()} beach`);
      await publish(user, 'A post about something else');
      const res = await search(tok.slice(0, 4)).expect(200);
      expect(titles(res)).toEqual([`Sunset over ${tok.toUpperCase()} beach`]);
    });

    it('finds posts by tag', async () => {
      const user = await newUser();
      const tok = token();
      await publish(user, 'Tagged post', { tags: [`${tok}food`] });
      await publish(user, 'Untagged post');
      const res = await search(tok).expect(200);
      expect(titles(res)).toEqual(['Tagged post']);
    });

    it('finds posts by author name', async () => {
      const tok = token();
      const named = await newUser(`Zed ${tok}`);
      const plain = await newUser();
      await publish(named, 'First by the named author');
      await publish(named, 'Second by the named author');
      await publish(plain, 'By someone else');
      const res = await search(tok).expect(200);
      expect(res.body.total).toBe(2);
      expect(res.body.data[0].author.name).toBe(`Zed ${tok}`);
    });

    it('does not search the post text', async () => {
      const user = await newUser();
      const tok = token();
      await publish(user, 'Title without the word', {
        body: `Only the text contains ${tok}`,
      });
      const res = await search(tok).expect(200);
      expect(res.body.total).toBe(0);
    });

    it('shows an excerpt with each result', async () => {
      const user = await newUser();
      const tok = token();
      await publish(user, `Excerpt ${tok}`, { body: 'The body of the post.' });
      const res = await search(tok).expect(200);
      expect(res.body.data[0].excerpt).toBe('The body of the post.');
    });

    it('treats special characters as plain text', async () => {
      const user = await newUser();
      const tok = token();
      await publish(user, `A${tok} C++ (guide)`);
      await publish(user, `B${tok} Cxx guide`);
      const literal = await search('c++ (guide)').expect(200);
      expect(titles(literal)).toEqual([`A${tok} C++ (guide)`]);
      const wildcard = await search('.*').expect(200);
      expect(wildcard.body.total).toBe(0);
      await search('(').expect(200);
      await search('[').expect(200);
    });
  });

  describe('ranking', () => {
    it('ranks by likes plus comments, with the newest first on a tie', async () => {
      const user = await newUser();
      const tok = token();
      const low = await publish(user, `${tok} low`);
      const tieOld = await publish(user, `${tok} tie old`);
      const tieNew = await publish(user, `${tok} tie new`);
      const likesHeavy = await publish(user, `${tok} likes heavy`);
      const commentsHeavy = await publish(user, `${tok} comments heavy`);
      await setCounts(low, 0, 0);
      await setCounts(tieOld, 2, 1);
      await setCounts(tieNew, 1, 2);
      await setCounts(likesHeavy, 7, 0);
      await setCounts(commentsHeavy, 1, 8);

      const res = await search(tok).expect(200);
      expect(titles(res)).toEqual([
        `${tok} comments heavy`,
        `${tok} likes heavy`,
        `${tok} tie new`,
        `${tok} tie old`,
        `${tok} low`,
      ]);
    });

    it('lists the newest first when there is no keyword', async () => {
      const user = await newUser();
      const tok = token();
      const older = await publish(user, `${tok} older`, { tags: [tok] });
      await publish(user, `${tok} newer`, { tags: [tok] });
      await setCounts(older, 50, 50);
      const res = await ctx.http().get(`/api/posts?tag=${tok}`).expect(200);
      expect(titles(res)).toEqual([`${tok} newer`, `${tok} older`]);
    });
  });

  describe('results and paging', () => {
    it('gives an empty list when nothing matches', async () => {
      const res = await search('nothing-matches-this-keyword').expect(200);
      expect(res.body).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    it('pages the results 10 at a time', async () => {
      const user = await newUser();
      const tok = token();
      for (let i = 1; i <= 12; i += 1)
        await publish(user, `${tok} number ${i}`);
      const first = await search(tok).expect(200);
      expect(first.body).toMatchObject({ page: 1, total: 12, totalPages: 2 });
      expect(first.body.data).toHaveLength(10);
      const second = await search(tok, '&page=2').expect(200);
      expect(second.body.data).toHaveLength(2);
      const all = [...titles(first), ...titles(second)];
      expect(new Set(all).size).toBe(12);
    });

    it('combines the keyword with a tag filter', async () => {
      const user = await newUser();
      const tok = token();
      const tagA = `${tok}a`;
      const tagB = `${tok}b`;
      await publish(user, `${tok} in a`, { tags: [tagA] });
      await publish(user, `${tok} in b`, { tags: [tagB] });
      const res = await search(tok, `&tag=${tagA}`).expect(200);
      expect(titles(res)).toEqual([`${tok} in a`]);
    });

    it('ignores a blank keyword and rejects an over-long one', async () => {
      const user = await newUser();
      const tok = token();
      await publish(user, 'Found without a keyword', { tags: [tok] });
      const blank = await search('   ', `&tag=${tok}`).expect(200);
      expect(titles(blank)).toEqual(['Found without a keyword']);
      await search('x'.repeat(101)).expect(400);
    });
  });

  describe('what is never found', () => {
    it('skips drafts, hidden posts and posts of deactivated authors', async () => {
      const user = await newUser();
      const gone = await newUser();
      const tok = token();
      await ctx
        .http()
        .post('/api/posts')
        .set('Cookie', user.cookie)
        .send({ title: `${tok} draft`, body: 'x' })
        .expect(201);
      const hiddenId = await publish(user, `${tok} hidden`);
      await ctx.connection
        .collection('posts')
        .updateOne(
          { _id: new Types.ObjectId(hiddenId) },
          { $set: { hiddenAt: new Date() } },
        );
      await publish(gone, `${tok} deactivated author`);
      await ctx
        .http()
        .delete('/api/users/me')
        .set('Cookie', gone.cookie)
        .send({ confirm: true })
        .expect(204);
      await publish(user, `${tok} visible`);
      const res = await search(tok).expect(200);
      expect(titles(res)).toEqual([`${tok} visible`]);
    });

    it('still finds the posts of a suspended author (ACC-16)', async () => {
      const user = await newUser();
      const tok = token();
      await publish(user, `${tok} from a suspended author`);
      await ctx
        .http()
        .patch(`/api/admin/accounts/${user.id}/suspend`)
        .set('Cookie', adminCookie)
        .expect(204);
      const res = await search(tok).expect(200);
      expect(titles(res)).toEqual([`${tok} from a suspended author`]);
    });
  });
});
