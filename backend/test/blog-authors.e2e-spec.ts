import { Types } from 'mongoose';
import { PUBLIC_ITINERARIES, PublicItineraries } from '../src/blog/blog.ports';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();

describe('Author page (BLG-12)', () => {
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
    return { id, email, cookie };
  }
  type TestUser = Awaited<ReturnType<typeof newUser>>;

  const publish = async (user: TestUser, title: string): Promise<string> => {
    const res = await ctx
      .http()
      .post('/api/posts')
      .set('Cookie', user.cookie)
      .send({ title, body: 'Text of the post.', status: 'PUBLISHED' })
      .expect(201);
    return res.body.id as string;
  };
  const authorPage = (id: string, query = '') =>
    ctx.http().get(`/api/authors/${id}${query}`);
  const titles = (res: { body: { posts: { data: { title: string }[] } } }) =>
    res.body.posts.data.map((card) => card.title);

  it('is open to guests and shows the name, join date and published posts', async () => {
    const user = await newUser('Author Aa');
    await ctx
      .http()
      .post('/api/posts')
      .set('Cookie', user.cookie)
      .send({ title: 'Only a draft', body: 'x' })
      .expect(201);
    await publish(user, 'First post');
    await publish(user, 'Second post');

    const res = await authorPage(user.id).expect(200);
    expect(res.body.author).toMatchObject({ id: user.id, name: 'Author Aa' });
    expect(res.body.author.joinedAt).toEqual(expect.any(String));
    expect(titles(res)).toEqual(['Second post', 'First post']);
    expect(res.body.posts).toMatchObject({ page: 1, pageSize: 10, total: 2 });
    expect(res.body.posts.data[0]).toMatchObject({
      author: { id: user.id, name: 'Author Aa' },
      likeCount: 0,
      commentCount: 0,
    });
    expect(res.body.itineraries).toEqual({
      data: [],
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
  });

  it('never shows the email or other private data', async () => {
    const user = await newUser();
    await publish(user, 'A post');
    const res = await authorPage(user.id).expect(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(user.email);
    expect(text).not.toContain('passwordHash');
    expect(res.body.author).not.toHaveProperty('email');
  });

  it('does not list hidden posts', async () => {
    const user = await newUser();
    await publish(user, 'Visible post');
    const hiddenId = await publish(user, 'Hidden post');
    await ctx.connection
      .collection('posts')
      .updateOne(
        { _id: new Types.ObjectId(hiddenId) },
        { $set: { hiddenAt: new Date() } },
      );
    const res = await authorPage(user.id).expect(200);
    expect(titles(res)).toEqual(['Visible post']);
    expect(res.body.posts.total).toBe(1);
  });

  it('pages the posts 10 at a time', async () => {
    const user = await newUser();
    for (let i = 1; i <= 12; i += 1) await publish(user, `Post ${i}`);
    const first = await authorPage(user.id).expect(200);
    expect(first.body.posts).toMatchObject({ total: 12, totalPages: 2 });
    expect(first.body.posts.data).toHaveLength(10);
    const second = await authorPage(user.id, '?postsPage=2').expect(200);
    expect(titles(second)).toEqual(['Post 2', 'Post 1']);
  });

  it('rejects an invalid page number or id', async () => {
    const user = await newUser();
    await authorPage(user.id, '?postsPage=0').expect(400);
    await authorPage(user.id, '?itinerariesPage=abc').expect(400);
    await authorPage('not-an-id').expect(400);
  });

  it('shows the public itineraries given by the itineraries module', async () => {
    const user = await newUser('Traveller');
    const source = ctx.app.get<PublicItineraries>(PUBLIC_ITINERARIES);
    const itinerariesPage = {
      data: [
        {
          id: 'itinerary1',
          title: 'Cairo and Luxor',
          countryCodes: ['EG'],
          countries: [{ code: 'EG', name: 'Egypt' }],
          cities: [
            { cityId: 'cairo', name: 'Cairo' },
            { cityId: 'luxor', name: 'Luxor' },
          ],
          startDate: '2026-12-01',
          dayCount: 3,
          updatedAt: '2026-11-01T00:00:00.000Z',
          author: { id: user.id, name: 'Traveller' },
        },
      ],
      page: 2,
      pageSize: 10,
      total: 11,
      totalPages: 2,
    };
    const spy = jest
      .spyOn(source, 'findPublicByOwner')
      .mockResolvedValue(itinerariesPage);
    try {
      const res = await authorPage(user.id, '?itinerariesPage=2').expect(200);
      expect(res.body.itineraries).toEqual(itinerariesPage);
      expect(spy).toHaveBeenCalledWith(user.id, 2);
    } finally {
      spy.mockRestore();
    }
  });

  it('still shows a suspended author (ACC-16)', async () => {
    const user = await newUser('Suspended Author');
    await publish(user, 'Still here');
    await ctx
      .http()
      .patch(`/api/admin/accounts/${user.id}/suspend`)
      .set('Cookie', adminCookie)
      .expect(204);
    const res = await authorPage(user.id).expect(200);
    expect(res.body.author.name).toBe('Suspended Author');
    expect(titles(res)).toEqual(['Still here']);
  });

  it('gives 404 for a deactivated author (ACC-12)', async () => {
    const user = await newUser();
    await publish(user, 'Going away');
    await ctx
      .http()
      .delete('/api/users/me')
      .set('Cookie', user.cookie)
      .send({ confirm: true })
      .expect(204);
    await authorPage(user.id).expect(404);
  });

  it('gives 404 for an unknown id and for accounts that cannot write posts', async () => {
    await authorPage(objectId()).expect(404);
    const me = await ctx
      .http()
      .get('/api/auth/me')
      .set('Cookie', adminCookie)
      .expect(200);
    await authorPage(me.body.id as string).expect(404);
  });
});
