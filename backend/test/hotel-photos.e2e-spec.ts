import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Types } from 'mongoose';
import { loginAdmin, login, registerUser } from './helpers';
import {
  createHotelsTestContext,
  HotelsTestContext,
  loginHotelModerator,
} from './hotels/context';

// The smallest buffers Member 6's upload service accepts as JPG and PNG.
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const jpeg = { filename: 'photo.jpg', contentType: 'image/jpeg' };
const png = { filename: 'photo.png', contentType: 'image/png' };

/**
 * HTL-01, GEN-08: hotel photos through the real routes and Member 6's real
 * upload service. Files go to a temporary UPLOAD_DIR, removed afterwards.
 */
describe('Hotel photos (e2e, HTL-01, GEN-08)', () => {
  let ctx: HotelsTestContext;
  let dir: string;
  let admin: string;
  const previous = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hotel-photos-e2e-'));
    process.env.UPLOAD_DIR = dir;
    ctx = await createHotelsTestContext();
    admin = await loginAdmin(ctx);
  }, 120_000);

  afterAll(async () => {
    await ctx?.close();
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previous;
  });

  /** A new hotel and a logged-in moderator assigned to it. */
  const hotelWithModerator = async () => {
    const hotel = await ctx
      .http()
      .post('/api/hotels')
      .set('Cookie', admin)
      .send({ name: 'Nile View', address: 'x', cityId: 'cairo', starClass: 4 })
      .expect(201);
    const id = hotel.body.id as string;
    return { id, moderator: await loginHotelModerator(ctx, admin, id) };
  };
  const upload = (id: string, cookie?: string) => {
    const req = ctx.http().post(`/api/hotels/${id}/photos`);
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const remove = (id: string, photoId: string, cookie: string) =>
    ctx
      .http()
      .delete(`/api/hotels/${id}/photos/${photoId}`)
      .set('Cookie', cookie);
  const filesOnDisk = () =>
    existsSync(join(dir, 'hotels')) ? readdirSync(join(dir, 'hotels')) : [];
  const fileOf = (url: string) => join(dir, url.replace('/uploads/', ''));

  describe('POST /api/hotels/:id/photos', () => {
    it('adds JPG and PNG photos, serves them and shows them on the hotel', async () => {
      const { id, moderator } = await hotelWithModerator();

      const res = await upload(id, moderator)
        .attach('images', JPG, jpeg)
        .attach('images', PNG, png)
        .expect(201);

      expect(res.body.id).toBe(id);
      expect(res.body.photos).toEqual([
        {
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          url: expect.stringMatching(/^\/uploads\/hotels\/[0-9a-f-]{36}\.jpg$/),
        },
        {
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          url: expect.stringMatching(/^\/uploads\/hotels\/[0-9a-f-]{36}\.png$/),
        },
      ]);
      const served = await ctx.http().get(res.body.photos[1].url).expect(200);
      expect(Buffer.from(served.body)).toEqual(PNG);
    });

    it('refuses a sixth photo with 400 and keeps no file of it', async () => {
      const { id, moderator } = await hotelWithModerator();
      const five = upload(id, moderator);
      for (let i = 0; i < 5; i++) five.attach('images', JPG, jpeg);
      await five.expect(201);
      const before = filesOnDisk().length;

      const res = await upload(id, moderator)
        .attach('images', PNG, png)
        .expect(400);
      expect(res.body.message).toBe(
        'At most 5 images are allowed; 5 already attached',
      );
      expect(filesOnDisk()).toHaveLength(before);
    });

    it('refuses no file with 400, a file over 5 MB with 413 and a non-image with 415', async () => {
      const { id, moderator } = await hotelWithModerator();

      await upload(id, moderator).field('x', 'y').expect(400);
      await upload(id, moderator)
        .attach('images', Buffer.alloc(5 * 1024 * 1024 + 1), jpeg)
        .expect(413);
      await upload(id, moderator)
        .attach('images', Buffer.from('hello'), {
          filename: 'a.txt',
          contentType: 'text/plain',
        })
        .expect(415);
      // Named and declared as JPG, but the bytes are text.
      await upload(id, moderator)
        .attach('images', Buffer.from('not really a jpg'), jpeg)
        .expect(415);
    });

    it('refuses a guest (401), a user, an admin and another moderator (403)', async () => {
      const { id } = await hotelWithModerator();
      const other = await hotelWithModerator();
      const user = await login(ctx, (await registerUser(ctx)).email);

      await upload(id).attach('images', JPG, jpeg).expect(401);
      await upload(id, user).attach('images', JPG, jpeg).expect(403);
      await upload(id, admin).attach('images', JPG, jpeg).expect(403);
      await upload(id, other.moderator).attach('images', JPG, jpeg).expect(403);
    });

    it('returns 404 for an unknown hotel and 400 for a malformed id', async () => {
      const { moderator } = await hotelWithModerator();

      await upload(new Types.ObjectId().toString(), moderator)
        .attach('images', JPG, jpeg)
        .expect(404);
      await upload('not-an-id', moderator)
        .attach('images', JPG, jpeg)
        .expect(400);
    });
  });

  describe('DELETE /api/hotels/:id/photos/:photoId', () => {
    it('removes the photo from the hotel and deletes its file', async () => {
      const { id, moderator } = await hotelWithModerator();
      const added = await upload(id, moderator)
        .attach('images', JPG, jpeg)
        .attach('images', PNG, png)
        .expect(201);
      const [first, second] = added.body.photos;
      expect(existsSync(fileOf(first.url))).toBe(true);

      await remove(id, first.id, moderator).expect(204);

      expect(existsSync(fileOf(first.url))).toBe(false);
      const hotel = await ctx.http().get(`/api/hotels/${id}`).expect(200);
      expect(hotel.body.photos).toEqual([second]);
      await ctx.http().get(first.url).expect(404);
    });

    it('returns 404 for a photo that is not on this hotel, and 400 for a malformed id', async () => {
      const { id, moderator } = await hotelWithModerator();
      const other = await hotelWithModerator();
      const theirs = await upload(other.id, other.moderator)
        .attach('images', JPG, jpeg)
        .expect(201);

      await remove(id, theirs.body.photos[0].id, moderator).expect(404);
      await remove(id, new Types.ObjectId().toString(), moderator).expect(404);
      await remove(id, 'not-an-id', moderator).expect(400);
      expect(existsSync(fileOf(theirs.body.photos[0].url))).toBe(true);
    });

    it("refuses another hotel's moderator with 403", async () => {
      const { id, moderator } = await hotelWithModerator();
      const other = await hotelWithModerator();
      const added = await upload(id, moderator)
        .attach('images', JPG, jpeg)
        .expect(201);

      await remove(id, added.body.photos[0].id, other.moderator).expect(403);
      expect(existsSync(fileOf(added.body.photos[0].url))).toBe(true);
    });
  });

  describe('Swagger', () => {
    it('documents both routes with their errors and the multipart body', () => {
      const document = SwaggerModule.createDocument(
        ctx.app,
        new DocumentBuilder().build(),
      );
      const paths = document.paths as Record<
        string,
        Record<
          string,
          {
            responses: Record<string, unknown>;
            requestBody?: { content: Record<string, unknown> };
          }
        >
      >;
      const post = paths['/api/hotels/{id}/photos'].post;
      expect(Object.keys(post.responses).sort()).toEqual([
        '201',
        '400',
        '401',
        '403',
        '404',
        '413',
        '415',
      ]);
      expect(post.requestBody?.content).toHaveProperty('multipart/form-data');

      const del = paths['/api/hotels/{id}/photos/{photoId}'].delete;
      expect(Object.keys(del.responses).sort()).toEqual([
        '204',
        '400',
        '401',
        '403',
        '404',
      ]);
    });
  });
});
