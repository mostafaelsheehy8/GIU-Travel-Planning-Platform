import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const URL = '/api/admin/providers';

/**
 * ACC-13, ACC-15: the admin's list of airlines or hotels, active or not, for
 * picking a moderator's provider and changing its status. Airlines are made
 * through Member 2's API; hotels are inserted into Member 4's collection with
 * the fields the list reads.
 */
describe('Admin list of providers (ACC-13, ACC-15)', () => {
  let ctx: TestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(() => ctx.close());

  const get = (query: string) =>
    ctx.http().get(`${URL}?${query}`).set('Cookie', adminCookie);

  const createAirline = async (name: string, code: string) =>
    (
      await ctx
        .http()
        .post('/api/airlines')
        .set('Cookie', adminCookie)
        .send({ name, code })
        .expect(201)
    ).body.id as string;

  const insertHotel = async (name: string, isActive = true) =>
    (
      await ctx.connection.collection('hotels').insertOne({
        name,
        isActive,
        cityId: 'cairo',
        countryCode: 'EG',
        address: 'Somewhere',
        starClass: 4,
      })
    ).insertedId.toString();

  it('lists airlines by name with their code and status', async () => {
    const zed = await createAirline('Zed Air', 'ZZ1');
    const alpha = await createAirline('Alpha Air', 'AA1');

    const res = await get('type=airline').expect(200);

    const ours = res.body.data.filter((row: { id: string }) =>
      [zed, alpha].includes(row.id),
    );
    expect(ours).toEqual([
      {
        type: 'airline',
        id: alpha,
        name: 'Alpha Air',
        isActive: true,
        detail: 'AA1',
      },
      {
        type: 'airline',
        id: zed,
        name: 'Zed Air',
        isActive: true,
        detail: 'ZZ1',
      },
    ]);
    expect(res.body).toMatchObject({ page: 1, pageSize: 10 });
  });

  it('lists hotels, filtered by part of the name and by status', async () => {
    const open = await insertHotel('Nile Breeze Hotel');
    const closed = await insertHotel('Nile Garden Hotel', false);
    await insertHotel('Desert Rose');

    const nile = await get('type=hotel&search=nile').expect(200);
    const inactive = await get('type=hotel&search=nile&status=inactive').expect(
      200,
    );
    const active = await get('type=hotel&search=NILE&status=active').expect(
      200,
    );

    expect(nile.body.data.map((row: { id: string }) => row.id)).toEqual([
      open,
      closed,
    ]);
    expect(nile.body.data[0]).toMatchObject({
      type: 'hotel',
      detail: 'cairo, EG',
    });
    expect(inactive.body.data.map((row: { id: string }) => row.id)).toEqual([
      closed,
    ]);
    expect(active.body.data.map((row: { id: string }) => row.id)).toEqual([
      open,
    ]);
  });

  it('treats the search as plain text', async () => {
    await insertHotel('Plain (Text) Hotel');

    const res = await get(
      `type=hotel&search=${encodeURIComponent('(Text)')}`,
    ).expect(200);

    expect(res.body.data.map((row: { name: string }) => row.name)).toEqual([
      'Plain (Text) Hotel',
    ]);
  });

  it('pages 10 at a time', async () => {
    for (let i = 0; i < 11; i += 1)
      await insertHotel(`Paged Hotel ${String(i).padStart(2, '0')}`);

    const first = await get('type=hotel&search=Paged').expect(200);
    const second = await get('type=hotel&search=Paged&page=2').expect(200);

    expect(first.body).toMatchObject({ total: 11, totalPages: 2 });
    expect(first.body.data).toHaveLength(10);
    expect(second.body.data.map((row: { name: string }) => row.name)).toEqual([
      'Paged Hotel 10',
    ]);
  });

  it.each([
    ['no type', ''],
    ['an unknown type', 'type=train'],
    ['an unknown status', 'type=hotel&status=closed'],
  ])('answers 400 for %s', async (_case, query) => {
    await get(query).expect(400);
  });

  it('is for admins only', async () => {
    const user = await registerUser(ctx);
    const cookie = await login(ctx, user.email);
    await ctx.http().get(`${URL}?type=hotel`).set('Cookie', cookie).expect(403);
    await ctx.http().get(`${URL}?type=hotel`).expect(401);
  });
});
