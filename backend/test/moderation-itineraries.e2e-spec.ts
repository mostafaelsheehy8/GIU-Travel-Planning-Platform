import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Itinerary,
  ItineraryVisibility,
} from '../src/itineraries/schemas/itinerary.schema';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const VALID = {
  title: 'Five days in Egypt',
  countryCodes: ['EG'],
  startDate: '2026-12-20',
};

/** GEN-09 and GEN-10 against the real itineraries service (not a fake). */
describe('Moderation of real itineraries (GEN-09, GEN-10)', () => {
  let ctx: ItinerariesTestContext;
  let itineraries: Model<Itinerary>;
  let adminCookie: string;
  let adminId: string;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
    itineraries = ctx.app.get(getModelToken(Itinerary.name));
    adminCookie = await loginAdmin(ctx);
    const me = await ctx
      .http()
      .get('/api/auth/me')
      .set('Cookie', adminCookie)
      .expect(200);
    adminId = me.body.id as string;
  }, 120_000);
  afterAll(() => ctx.close());
  beforeEach(() => jest.clearAllMocks());

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }
  type TestUser = Awaited<ReturnType<typeof newUser>>;

  async function createItinerary(owner: TestUser, isPublic: boolean) {
    const res = await ctx
      .http()
      .post('/api/itineraries')
      .set('Cookie', owner.cookie)
      .send(VALID)
      .expect(201);
    const id = (res.body as { id: string }).id;
    if (isPublic) {
      await itineraries.updateOne(
        { _id: id },
        { $set: { visibility: ItineraryVisibility.PUBLIC } },
      );
    }
    return id;
  }

  const report = (user: TestUser, targetId: string) =>
    ctx
      .http()
      .post('/api/reports')
      .set('Cookie', user.cookie)
      .send({ targetType: 'itinerary', targetId, reason: 'Spam' });
  const hide = (id: string) =>
    ctx
      .http()
      .patch(`/api/admin/content/itinerary/${id}/hide`)
      .set('Cookie', adminCookie);
  const remove = (id: string) =>
    ctx
      .http()
      .delete(`/api/admin/content/itinerary/${id}`)
      .set('Cookie', adminCookie);
  const auditEntry = (action: string, targetId: string) => ({
    actorId: adminId,
    action,
    targetType: 'itinerary',
    targetId,
  });

  it('reports a public itinerary once per user', async () => {
    const owner = await newUser();
    const reporter = await newUser();
    const id = await createItinerary(owner, true);

    const res = await report(reporter, id).expect(201);
    expect(res.body).toMatchObject({ targetType: 'itinerary', targetId: id });

    await report(reporter, id).expect(409);
  });

  it('does not accept a report for a private itinerary', async () => {
    const owner = await newUser();
    const reporter = await newUser();
    const id = await createItinerary(owner, false);

    await report(reporter, id).expect(404);
  });

  it('hides a public itinerary, audits it and keeps it for its owner', async () => {
    const owner = await newUser();
    const reporter = await newUser();
    const id = await createItinerary(owner, true);

    await hide(id).expect(204);

    expect(ctx.fakes.audit.record).toHaveBeenCalledTimes(1);
    expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
      auditEntry('ITINERARY_HIDDEN', id),
    );
    await hide(id).expect(409);
    await ctx
      .http()
      .get(`/api/itineraries/${id}`)
      .set('Cookie', owner.cookie)
      .expect(200);
    await report(reporter, id).expect(404);
  });

  it('deletes an itinerary for good and audits it', async () => {
    const owner = await newUser();
    const id = await createItinerary(owner, true);

    await remove(id).expect(204);

    expect(ctx.fakes.audit.record).toHaveBeenCalledTimes(1);
    expect(ctx.fakes.audit.record).toHaveBeenCalledWith(
      auditEntry('ITINERARY_DELETED', id),
    );
    expect(await itineraries.exists({ _id: id })).toBeNull();
    await ctx
      .http()
      .get(`/api/itineraries/${id}`)
      .set('Cookie', owner.cookie)
      .expect(404);
  });

  it('lets only an admin hide or delete an itinerary', async () => {
    const owner = await newUser();
    const id = await createItinerary(owner, true);

    await ctx
      .http()
      .patch(`/api/admin/content/itinerary/${id}/hide`)
      .set('Cookie', owner.cookie)
      .expect(403);
    await ctx
      .http()
      .delete(`/api/admin/content/itinerary/${id}`)
      .set('Cookie', owner.cookie)
      .expect(403);

    expect(ctx.fakes.audit.record).not.toHaveBeenCalled();
    expect(await itineraries.exists({ _id: id })).not.toBeNull();
  });
});
