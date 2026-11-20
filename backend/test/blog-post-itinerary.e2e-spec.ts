import { Types } from 'mongoose';
import { ItinerariesService } from '../src/itineraries/itineraries.service';
import { login, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const POSTS = '/api/posts';
const ITINERARIES = '/api/itineraries';
const INVALID = 'itineraryId must be one of your own public itineraries';

/**
 * BLG-13 (bonus): an author attaches one of their own public itineraries to a
 * post. Uses Member 7's real itineraries through their routes; only the
 * reference data comes from the shared fakes (Egypt, Cairo).
 */
describe('Attach an itinerary to a post (BLG-13)', () => {
  let ctx: ItinerariesTestContext;

  beforeAll(async () => {
    ctx = await createItinerariesTestContext();
  });
  afterAll(() => ctx.close());

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }

  /** An itinerary with one Cairo day; public unless told otherwise. */
  async function makeItinerary(
    cookie: string,
    { title = 'Cairo trip', isPublic = true } = {},
  ): Promise<string> {
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', cookie)
      .send({ title, countryCodes: ['EG'], startDate: '2026-12-30' })
      .expect(201);
    const id = created.body.id as string;
    await ctx
      .http()
      .post(`${ITINERARIES}/${id}/days`)
      .set('Cookie', cookie)
      .send({ cityId: 'cairo' })
      .expect(201);
    if (isPublic) await setVisibility(cookie, id, 'PUBLIC');
    return id;
  }

  const setVisibility = (cookie: string, id: string, visibility: string) =>
    ctx
      .http()
      .patch(`${ITINERARIES}/${id}`)
      .set('Cookie', cookie)
      .send({ visibility })
      .expect(200);

  const createPost = (cookie: string, body: Record<string, unknown>) =>
    ctx
      .http()
      .post(POSTS)
      .set('Cookie', cookie)
      .send({ title: 'My trip', body: 'It was great', ...body });

  /** The post as a guest sees it. */
  const readAsGuest = async (postId: string) =>
    (await ctx.http().get(`${POSTS}/${postId}`).expect(200)).body as {
      itinerary: { id: string; title: string; dayCount: number } | null;
    };

  const expectInvalid = (res: { status: number; body: unknown }) => {
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      details: [{ field: 'itineraryId', messages: [INVALID] }],
    });
  };

  it('attaches my public itinerary and shows its public summary to readers', async () => {
    const author = await newUser();
    const itineraryId = await makeItinerary(author.cookie, {
      title: 'Five days in Egypt',
    });

    const res = await createPost(author.cookie, {
      status: 'PUBLISHED',
      itineraryId,
    }).expect(201);

    expect(res.body.itinerary).toMatchObject({
      id: itineraryId,
      title: 'Five days in Egypt',
      dayCount: 1,
      cities: [{ cityId: 'cairo', name: 'Cairo' }],
      author: { id: author.id },
    });
    expect((await readAsGuest(res.body.id)).itinerary).toMatchObject({
      id: itineraryId,
    });
  });

  it('is optional: a post without one has itinerary null', async () => {
    const author = await newUser();

    const res = await createPost(author.cookie, {}).expect(201);
    const withNull = await createPost(author.cookie, {
      itineraryId: null,
    }).expect(201);

    expect(res.body.itinerary).toBeNull();
    expect(withNull.body.itinerary).toBeNull();
  });

  it('refuses a private, someone else’s, unknown or malformed itinerary with 400 on itineraryId', async () => {
    const author = await newUser();
    const other = await newUser();
    const myPrivate = await makeItinerary(author.cookie, { isPublic: false });
    const othersPublic = await makeItinerary(other.cookie);
    const othersPrivate = await makeItinerary(other.cookie, {
      isPublic: false,
    });

    // The same message for each, so a private itinerary is never revealed.
    for (const itineraryId of [
      myPrivate,
      othersPublic,
      othersPrivate,
      new Types.ObjectId().toString(),
    ]) {
      expectInvalid(await createPost(author.cookie, { itineraryId }));
    }

    const malformed = await createPost(author.cookie, {
      itineraryId: 'nope',
    }).expect(400);
    expect(malformed.body.details).toEqual([
      { field: 'itineraryId', messages: ['itineraryId must be a valid id'] },
    ]);
  });

  it('can be set, kept, changed and removed when editing', async () => {
    const author = await newUser();
    const first = await makeItinerary(author.cookie, { title: 'First' });
    const second = await makeItinerary(author.cookie, { title: 'Second' });
    const post = await createPost(author.cookie, {}).expect(201);
    const edit = (body: Record<string, unknown>) =>
      ctx
        .http()
        .patch(`${POSTS}/${post.body.id}`)
        .set('Cookie', author.cookie)
        .send(body);

    expect(
      (await edit({ itineraryId: first }).expect(200)).body.itinerary,
    ).toMatchObject({ id: first });
    // Leaving it out keeps it.
    expect(
      (await edit({ title: 'New title' }).expect(200)).body.itinerary,
    ).toMatchObject({ id: first });
    expect(
      (await edit({ itineraryId: second }).expect(200)).body.itinerary,
    ).toMatchObject({ title: 'Second' });
    expect(
      (await edit({ itineraryId: null }).expect(200)).body.itinerary,
    ).toBeNull();

    const other = await newUser();
    expectInvalid(
      await edit({ itineraryId: await makeItinerary(other.cookie) }),
    );
  });

  it('only the post author can attach one', async () => {
    const author = await newUser();
    const other = await newUser();
    // Published, so another user gets 403 (a draft is 404 for them).
    const post = await createPost(author.cookie, {
      status: 'PUBLISHED',
    }).expect(201);
    const othersItinerary = await makeItinerary(other.cookie);

    await ctx
      .http()
      .patch(`${POSTS}/${post.body.id}`)
      .set('Cookie', other.cookie)
      .send({ itineraryId: othersItinerary })
      .expect(403);
  });

  it('hides the itinerary while it is private, hidden or deleted, and the post stays readable', async () => {
    const author = await newUser();
    const itineraryId = await makeItinerary(author.cookie);
    const post = await createPost(author.cookie, {
      status: 'PUBLISHED',
      itineraryId,
    }).expect(201);
    const postId = post.body.id as string;

    // Made private: hidden from the post, then shown again once public.
    await setVisibility(author.cookie, itineraryId, 'PRIVATE');
    expect((await readAsGuest(postId)).itinerary).toBeNull();
    await setVisibility(author.cookie, itineraryId, 'PUBLIC');
    expect((await readAsGuest(postId)).itinerary).toMatchObject({
      id: itineraryId,
    });

    // Hidden by an admin (GEN-10).
    const itineraries = ctx.app.get(ItinerariesService);
    await itineraries.hide(itineraryId);
    expect((await readAsGuest(postId)).itinerary).toBeNull();
    await itineraries.unhide(itineraryId);

    // Deleted by its owner.
    await ctx
      .http()
      .delete(`${ITINERARIES}/${itineraryId}`)
      .set('Cookie', author.cookie)
      .send({ confirm: true })
      .expect(204);
    expect((await readAsGuest(postId)).itinerary).toBeNull();
  });

  it('keeps an attached itinerary that became private when the same id is sent again', async () => {
    const author = await newUser();
    const itineraryId = await makeItinerary(author.cookie);
    const post = await createPost(author.cookie, { itineraryId }).expect(201);
    await setVisibility(author.cookie, itineraryId, 'PRIVATE');

    // A client that re-sends the whole form must not get a 400.
    const res = await ctx
      .http()
      .patch(`${POSTS}/${post.body.id}`)
      .set('Cookie', author.cookie)
      .send({ title: 'Edited', itineraryId })
      .expect(200);

    expect(res.body.itinerary).toBeNull();
    await setVisibility(author.cookie, itineraryId, 'PUBLIC');
    const again = await ctx
      .http()
      .get(`${POSTS}/${post.body.id}`)
      .set('Cookie', author.cookie)
      .expect(200);
    expect(again.body.itinerary).toMatchObject({ id: itineraryId });
  });
});
