import { getModelToken } from '@nestjs/mongoose';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { Model, Types } from 'mongoose';
import { tmpdir } from 'os';
import { join } from 'path';
import { ItinerariesService } from '../src/itineraries/itineraries.service';
import { Activity } from '../src/itineraries/schemas/activity.schema';
import { UploadsService } from '../src/uploads/uploads.service';
import { login, loginAdmin, registerUser } from './helpers';
import {
  createItinerariesTestContext,
  ItinerariesTestContext,
} from './itineraries/context';

const ITINERARIES = '/api/itineraries';
const ACTIVITIES = '/api/activities';

// The smallest buffers Member 6's upload service accepts as JPG and PNG.
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const jpeg = { filename: 'photo.jpg', contentType: 'image/jpeg' };
const png = { filename: 'photo.png', contentType: 'image/png' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface ImageBody {
  id: string;
  url: string;
  contentType: string;
  size: number;
}

/**
 * ITN-12, GEN-08: activity images through the real routes and Member 6's real
 * upload service. Files go to a temporary UPLOAD_DIR, removed afterwards.
 */
describe('Itineraries: activity images (ITN-12, GEN-08)', () => {
  let ctx: ItinerariesTestContext;
  let activities: Model<Activity>;
  let dir: string;
  const previous = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'activity-images-e2e-'));
    process.env.UPLOAD_DIR = dir;
    ctx = await createItinerariesTestContext();
    activities = ctx.app.get(getModelToken(Activity.name));
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previous;
  });

  afterEach(() => jest.restoreAllMocks());

  const filesOnDisk = () =>
    existsSync(join(dir, 'activities'))
      ? readdirSync(join(dir, 'activities'))
      : [];
  const fileOf = (url: string) => join(dir, url.replace('/uploads/', ''));

  async function newUser() {
    const { email } = await registerUser(ctx);
    return login(ctx, email);
  }

  /** A new user with an itinerary of two days and one activity on the first. */
  async function newActivity() {
    const cookie = await newUser();
    const created = await ctx
      .http()
      .post(ITINERARIES)
      .set('Cookie', cookie)
      .send({ title: 'Trip', countryCodes: ['EG'], startDate: '2026-12-30' })
      .expect(201);
    const itineraryId = created.body.id as string;
    let dayIds: string[] = [];
    for (const cityId of ['cairo', 'dubai']) {
      const res = await ctx
        .http()
        .post(`${ITINERARIES}/${itineraryId}/days`)
        .set('Cookie', cookie)
        .send({ cityId })
        .expect(201);
      dayIds = res.body.days.map((day: { id: string }) => day.id);
    }
    const activityId = await addActivity(cookie, itineraryId, dayIds[0]);
    return { cookie, itineraryId, dayIds, activityId };
  }

  async function addActivity(
    cookie: string,
    itineraryId: string,
    dayId: string,
  ) {
    const res = await ctx
      .http()
      .post(`${ITINERARIES}/${itineraryId}/days/${dayId}/activities`)
      .set('Cookie', cookie)
      .send({ name: 'Museum', description: 'Morning visit' })
      .expect(201);
    return res.body.id as string;
  }

  const upload = (activityId: string, cookie?: string) => {
    const req = ctx.http().post(`${ACTIVITIES}/${activityId}/images`);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  /** Attaches `count` PNG images in one request and returns them. */
  async function attach(cookie: string, activityId: string, count: number) {
    let req = upload(activityId, cookie);
    for (let i = 0; i < count; i++) req = req.attach('images', PNG, png);
    const res = await req.expect(201);
    return res.body.images as ImageBody[];
  }

  const removeImage = (
    activityId: string,
    imageId: string,
    cookie?: string,
  ) => {
    const req = ctx
      .http()
      .delete(`${ACTIVITIES}/${activityId}/images/${imageId}`);
    return cookie ? req.set('Cookie', cookie) : req;
  };

  const storedImages = async (activityId: string) =>
    (await activities.findById(activityId).lean())?.images ?? [];

  // ---------------------------------------------------------------------------

  describe('POST /api/activities/:id/images', () => {
    it('attaches a JPG and a PNG in one request and returns the activity with them', async () => {
      const { cookie, activityId } = await newActivity();
      const before = filesOnDisk().length;

      const res = await upload(activityId, cookie)
        .attach('images', JPG, jpeg)
        .attach('images', PNG, png)
        .expect(201);

      expect(res.body).toMatchObject({ id: activityId, name: 'Museum' });
      const images = res.body.images as ImageBody[];
      expect(images).toHaveLength(2);
      expect(Object.keys(images[0]).sort()).toEqual([
        'contentType',
        'id',
        'size',
        'url',
      ]);
      expect(images[0]).toEqual({
        id: expect.stringMatching(UUID),
        url: `/uploads/activities/${images[0].id}.jpg`,
        contentType: 'image/jpeg',
        size: JPG.length,
      });
      expect(images[1]).toEqual({
        id: expect.stringMatching(UUID),
        url: `/uploads/activities/${images[1].id}.png`,
        contentType: 'image/png',
        size: PNG.length,
      });
      expect(filesOnDisk()).toHaveLength(before + 2);
    });

    it('serves each image by its URL (GEN-08)', async () => {
      const { cookie, activityId } = await newActivity();
      const [image] = await attach(cookie, activityId, 1);

      const served = await ctx.http().get(image.url).expect(200);

      expect(served.headers['content-type']).toBe('image/png');
      expect(Buffer.compare(served.body as Buffer, PNG)).toBe(0);
    });

    it('shows the images on the activity in the itinerary detail, in the order added', async () => {
      const { cookie, itineraryId, activityId } = await newActivity();
      const [first] = await attach(cookie, activityId, 1);
      const both = await attach(cookie, activityId, 1);

      const detail = await ctx
        .http()
        .get(`${ITINERARIES}/${itineraryId}`)
        .set('Cookie', cookie)
        .expect(200);

      expect(both.map((image) => image.id)[0]).toBe(first.id);
      expect(detail.body.days[0].activities[0].images).toEqual(both);
      expect(detail.body.days[1].activities).toEqual([]);
    });

    it('allows 5 images and rejects a 6th, keeping the 5', async () => {
      const { cookie, activityId } = await newActivity();
      await attach(cookie, activityId, 5);
      const before = filesOnDisk().length;

      const res = await upload(activityId, cookie)
        .attach('images', PNG, png)
        .expect(400);

      expect(res.body.message).toBe(
        'At most 5 images are allowed; 5 already attached',
      );
      expect(await storedImages(activityId)).toHaveLength(5);
      expect(filesOnDisk()).toHaveLength(before);
    });

    it('saves none of a request that would go past 5', async () => {
      const { cookie, activityId } = await newActivity();
      await attach(cookie, activityId, 3);
      const before = filesOnDisk().length;

      await upload(activityId, cookie)
        .attach('images', PNG, png)
        .attach('images', PNG, png)
        .attach('images', PNG, png)
        .expect(400);

      expect(await storedImages(activityId)).toHaveLength(3);
      expect(filesOnDisk()).toHaveLength(before);
    });

    it('never goes past 5 when two uploads arrive at the same moment', async () => {
      const { cookie, activityId } = await newActivity();
      await attach(cookie, activityId, 4);
      const before = filesOnDisk().length;

      const results = await Promise.all([
        upload(activityId, cookie).attach('images', PNG, png),
        upload(activityId, cookie).attach('images', JPG, jpeg),
      ]);

      expect(results.map((res) => res.status).sort()).toEqual([201, 400]);
      expect(await storedImages(activityId)).toHaveLength(5);
      // The rejected upload's file was deleted again.
      expect(filesOnDisk()).toHaveLength(before + 1);
    });

    it('rejects a file that only claims to be an image (415), and saves nothing', async () => {
      const { cookie, activityId } = await newActivity();
      const before = filesOnDisk().length;

      await upload(activityId, cookie)
        .attach('images', PNG, png)
        .attach('images', Buffer.from('not an image at all'), png)
        .expect(415);

      expect(await storedImages(activityId)).toEqual([]);
      expect(filesOnDisk()).toHaveLength(before);
    });

    it('rejects a type that is not JPG or PNG (415)', async () => {
      const { cookie, activityId } = await newActivity();

      await upload(activityId, cookie)
        .attach('images', Buffer.from('GIF89a'), {
          filename: 'photo.gif',
          contentType: 'image/gif',
        })
        .expect(415);
    });

    it('rejects an image over 5 MB (413)', async () => {
      const { cookie, activityId } = await newActivity();
      const tooBig = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);

      await upload(activityId, cookie)
        .attach('images', tooBig, png)
        .expect(413);

      expect(await storedImages(activityId)).toEqual([]);
    });

    it('rejects a request with no image, or with the file in another field (400)', async () => {
      const { cookie, activityId } = await newActivity();

      await upload(activityId, cookie).expect(400);
      await upload(activityId, cookie).attach('photo', PNG, png).expect(400);
    });

    it('moves the itinerary to the top of the owner’s list (ITN-03)', async () => {
      const { cookie, itineraryId, activityId } = await newActivity();
      await ctx
        .http()
        .post(ITINERARIES)
        .set('Cookie', cookie)
        .send({ title: 'Newer', countryCodes: ['EG'], startDate: '2026-12-01' })
        .expect(201);

      await attach(cookie, activityId, 1);

      const list = await ctx
        .http()
        .get(ITINERARIES)
        .set('Cookie', cookie)
        .expect(200);
      expect(list.body.data[0].id).toBe(itineraryId);
    });

    it("is 403 on another user's activity (users and admins), 404 for an unknown one, 401 without a login", async () => {
      const { activityId } = await newActivity();
      const other = await newUser();
      const admin = await loginAdmin(ctx);
      const before = filesOnDisk().length;

      await upload(activityId, other).attach('images', PNG, png).expect(403);
      await upload(activityId, admin).attach('images', PNG, png).expect(403);
      await upload(new Types.ObjectId().toString(), other)
        .attach('images', PNG, png)
        .expect(404);
      await upload('not-an-id', other).attach('images', PNG, png).expect(400);
      await upload(activityId).attach('images', PNG, png).expect(401);

      expect(await storedImages(activityId)).toEqual([]);
      expect(filesOnDisk()).toHaveLength(before);
    });
  });

  describe('DELETE /api/activities/:id/images/:imageId', () => {
    it('removes the image from the activity and deletes its file, with no confirmation body', async () => {
      const { cookie, activityId } = await newActivity();
      const [kept, removed] = await attach(cookie, activityId, 2);

      await removeImage(activityId, removed.id, cookie).expect(204);

      expect((await storedImages(activityId)).map((i) => i.id)).toEqual([
        kept.id,
      ]);
      expect(existsSync(fileOf(removed.url))).toBe(false);
      expect(existsSync(fileOf(kept.url))).toBe(true);
      await ctx.http().get(removed.url).expect(404);
      // Removing it again: it is no longer on the activity.
      await removeImage(activityId, removed.id, cookie).expect(404);
    });

    it('frees a place, so another image can be attached after removing one of 5', async () => {
      const { cookie, activityId } = await newActivity();
      const images = await attach(cookie, activityId, 5);

      await removeImage(activityId, images[0].id, cookie).expect(204);
      await attach(cookie, activityId, 1);

      expect(await storedImages(activityId)).toHaveLength(5);
    });

    it('still succeeds when the file cannot be deleted from disk (team decision)', async () => {
      const { cookie, activityId } = await newActivity();
      const [image] = await attach(cookie, activityId, 1);
      jest
        .spyOn(ctx.app.get(UploadsService), 'remove')
        .mockRejectedValueOnce(new Error('disk is read-only'));

      await removeImage(activityId, image.id, cookie).expect(204);

      // Gone for the user; only the unused file is left behind.
      expect(await storedImages(activityId)).toEqual([]);
      expect(existsSync(fileOf(image.url))).toBe(true);
    });

    it('is 404 for an image of another activity, 400 for a malformed id, 403 for another user, 401 without a login', async () => {
      const { cookie, itineraryId, dayIds, activityId } = await newActivity();
      const [image] = await attach(cookie, activityId, 1);
      const otherActivity = await addActivity(cookie, itineraryId, dayIds[1]);
      const other = await newUser();

      await removeImage(otherActivity, image.id, cookie).expect(404);
      await removeImage(
        activityId,
        '3f2b8c1e-5a47-4c0d-9b1e-2f6a7d8e9c10',
        cookie,
      ).expect(404);
      await removeImage(activityId, 'not-a-uuid', cookie).expect(400);
      await removeImage(activityId, image.id, other).expect(403);
      await removeImage(activityId, image.id).expect(401);

      expect(await storedImages(activityId)).toHaveLength(1);
      expect(existsSync(fileOf(image.url))).toBe(true);
    });
  });

  describe('when the activity, its day or its itinerary is deleted (team decision)', () => {
    it('deleting the activity deletes its image files', async () => {
      const { cookie, activityId } = await newActivity();
      const images = await attach(cookie, activityId, 2);

      await ctx
        .http()
        .delete(`${ACTIVITIES}/${activityId}`)
        .set('Cookie', cookie)
        .expect(204);

      expect(images.some((image) => existsSync(fileOf(image.url)))).toBe(false);
    });

    it('deleting a day deletes the image files of its activities only', async () => {
      const { cookie, itineraryId, dayIds, activityId } = await newActivity();
      const onDeletedDay = await attach(cookie, activityId, 2);
      const otherActivity = await addActivity(cookie, itineraryId, dayIds[1]);
      const [onKeptDay] = await attach(cookie, otherActivity, 1);

      await ctx
        .http()
        .delete(`${ITINERARIES}/${itineraryId}/days/${dayIds[0]}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(200);

      expect(onDeletedDay.some((i) => existsSync(fileOf(i.url)))).toBe(false);
      expect(existsSync(fileOf(onKeptDay.url))).toBe(true);
    });

    it('deleting an itinerary deletes all its image files, and nobody else’s', async () => {
      const first = await newActivity();
      const second = await newActivity();
      const deleted = await attach(first.cookie, first.activityId, 2);
      const [kept] = await attach(second.cookie, second.activityId, 1);

      await ctx
        .http()
        .delete(`${ITINERARIES}/${first.itineraryId}`)
        .set('Cookie', first.cookie)
        .send({ confirm: true })
        .expect(204);

      expect(deleted.some((image) => existsSync(fileOf(image.url)))).toBe(
        false,
      );
      expect(existsSync(fileOf(kept.url))).toBe(true);
    });

    it('an admin delete (GEN-10, Member 8) also deletes the image files', async () => {
      const { cookie, itineraryId, activityId } = await newActivity();
      const [image] = await attach(cookie, activityId, 1);

      await ctx.app.get(ItinerariesService).delete(itineraryId);

      expect(existsSync(fileOf(image.url))).toBe(false);
    });

    it('still deletes the itinerary when a file cannot be deleted', async () => {
      const { cookie, itineraryId, activityId } = await newActivity();
      await attach(cookie, activityId, 1);
      jest
        .spyOn(ctx.app.get(UploadsService), 'remove')
        .mockRejectedValue(new Error('disk is read-only'));

      await ctx
        .http()
        .delete(`${ITINERARIES}/${itineraryId}`)
        .set('Cookie', cookie)
        .send({ confirm: true })
        .expect(204);

      expect(await activities.countDocuments({ itineraryId })).toBe(0);
    });
  });
});
