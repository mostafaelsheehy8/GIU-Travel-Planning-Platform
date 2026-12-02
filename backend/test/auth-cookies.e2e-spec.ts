import {
  createTestContext,
  PASSWORD,
  registerUser,
  TestContext,
} from './helpers';

/**
 * ACC-19 with the Next.js frontend (Milestone 2): the access cookie is sent to
 * every path, so server-rendered pages can forward it to the API; the refresh
 * cookie stays limited to the auth routes.
 */
describe('Auth cookie paths (ACC-19)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(() => ctx.close());

  const cookieFor = (setCookie: string[], name: string) =>
    setCookie.find((cookie) => cookie.startsWith(`${name}=`)) ?? '';

  it('sets the access cookie on path / and the refresh cookie on /api/auth', async () => {
    const { email } = await registerUser(ctx);

    const res = await ctx
      .http()
      .post('/api/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const setCookie = res.headers['set-cookie'] as unknown as string[];

    const access = cookieFor(setCookie, 'access_token');
    const refresh = cookieFor(setCookie, 'refresh_token');
    expect(access).toMatch(/; Path=\/;/);
    expect(access).toMatch(/HttpOnly/);
    expect(access).toMatch(/Secure/);
    expect(access).toMatch(/SameSite=Lax/);
    expect(refresh).toMatch(/; Path=\/api\/auth;/);
  });

  it('clears the access cookie on the new and the old path when logging out', async () => {
    const res = await ctx.http().post('/api/auth/logout').expect(204);
    const setCookie = res.headers['set-cookie'] as unknown as string[];
    const cleared = setCookie.filter((cookie) =>
      cookie.startsWith('access_token=;'),
    );

    expect(cleared.some((cookie) => /; Path=\/;/.test(cookie))).toBe(true);
    expect(cleared.some((cookie) => /; Path=\/api;/.test(cookie))).toBe(true);
  });
});
