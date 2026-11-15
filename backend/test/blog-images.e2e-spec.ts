import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Types } from 'mongoose';
import { MAX_IMAGE_BYTES } from '../src/uploads/uploads.constants';
import {
  createTestContext,
  login,
  loginAdmin,
  registerUser,
  TestContext,
} from './helpers';

const objectId = () => new Types.ObjectId().toString();

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const jpeg = { filename: 'photo.jpg', contentType: 'image/jpeg' };
const png = { filename: 'photo.png', contentType: 'image/png' };

describe('Post images (BLG-10, GEN-08)', () => {
  let ctx: TestContext;
  let adminCookie: string;
  let dir: string;
  const previous = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    // Files go to a temporary folder, never to the real uploads folder.
    dir = mkdtempSync(join(tmpdir(), 'blog-images-e2e-'));
    process.env.UPLOAD_DIR = dir;
    ctx = await createTestContext();
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(async () => {
    await ctx.close();
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previous;
  });

  async function newUser() {
    const { id, email } = await registerUser(ctx);
    return { id, cookie: await login(ctx, email) };
  }
  type TestUser = Awaited<ReturnType<typeof newUser>>;

  const createPost = async (
    user: TestUser,
    status: 'DRAFT' | 'PUBLISHED' = 'PUBLISHED',
  ): Promise<string> => {
    const res = await ctx
      .http()
      .post('/api/posts')
      .set('Cookie', user.cookie)
      .send({ title: 'A post', body: 'Text of the post.', status })
      .expect(201);
    return res.body.id as string;
  };

  /** Sends `count` images (alternating JPG and PNG) to the upload route. */
  const addImages = (cookie: string | undefined, postId: string, count = 1) => {
    let req = ctx.http().post(`/api/posts/${postId}/images`);
    if (cookie) req = req.set('Cookie', cookie);
    for (let i = 0; i < count; i++) {
      req =
        i % 2 === 0
          ? req.attach('images', JPG, jpeg)
          : req.attach('images', PNG, png);
    }
    return req;
  };
  const removeImage = (cookie: string, postId: string, imageId: string) =>
    ctx
      .http()
      .delete(`/api/posts/${postId}/images/${imageId}`)
      .set('Cookie', cookie);
  const readPost = (cookie: string, postId: string) =>
    ctx.http().get(`/api/posts/${postId}`).set('Cookie', cookie);
  const imageCount = async (user: TestUser, postId: string) =>
    ((await readPost(user.cookie, postId).expect(200)).body.images as unknown[])
      .length;
  /** How many image files are on disk (the folder only exists after the first upload). */
  const filesOnDisk = () => {
    const folder = join(dir, 'posts');
    return existsSync(folder) ? readdirSync(folder).length : 0;
  };

  describe('attaching images', () => {
    it('attaches JPG and PNG images and shows them on the post', async () => {
      const author = await newUser();
      const postId = await createPost(author);

      const res = await addImages(author.cookie, postId, 2).expect(201);

      expect(res.body.images).toHaveLength(2);
      expect(res.body.images[0]).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        url: expect.stringMatching(/^\/uploads\/posts\/[0-9a-f-]{36}\.jpg$/),
        contentType: 'image/jpeg',
        size: JPG.length,
      });
      expect(res.body.images[1].contentType).toBe('image/png');

      const served = await ctx.http().get(res.body.images[1].url).expect(200);
      expect(Buffer.from(served.body)).toEqual(PNG);

      const read = await ctx.http().get(`/api/posts/${postId}`).expect(200);
      expect(read.body.images).toHaveLength(2);
    });

    it('adds to the images the post already has', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await addImages(author.cookie, postId, 2).expect(201);
      const res = await addImages(author.cookie, postId, 1).expect(201);
      expect(res.body.images).toHaveLength(3);
    });

    it('allows exactly 5 images and rejects any more, saving nothing extra', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await addImages(author.cookie, postId, 3).expect(201);
      const before = filesOnDisk();

      await addImages(author.cookie, postId, 3).expect(400);
      expect(await imageCount(author, postId)).toBe(3);
      expect(filesOnDisk()).toBe(before);

      await addImages(author.cookie, postId, 2).expect(201);
      expect(await imageCount(author, postId)).toBe(5);
      await addImages(author.cookie, postId, 1).expect(400);
      expect(await imageCount(author, postId)).toBe(5);
    });

    it('never goes past 5 images when uploads arrive at the same time', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const before = filesOnDisk();

      const results = await Promise.all(
        [1, 2, 3].map(() => addImages(author.cookie, postId, 2)),
      );

      expect(results.map((res) => res.status).sort()).toEqual([201, 201, 400]);
      expect(await imageCount(author, postId)).toBe(4);
      // The rejected upload's files were deleted again.
      expect(filesOnDisk() - before).toBe(4);
    });

    it('works on a draft', async () => {
      const author = await newUser();
      const postId = await createPost(author, 'DRAFT');
      await addImages(author.cookie, postId).expect(201);
      expect(await imageCount(author, postId)).toBe(1);
    });
  });

  describe('files that are not accepted (GEN-08)', () => {
    it('rejects a file that is not JPG or PNG with 415', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await ctx
        .http()
        .post(`/api/posts/${postId}/images`)
        .set('Cookie', author.cookie)
        .attach('images', Buffer.from('hello'), {
          filename: 'notes.txt',
          contentType: 'text/plain',
        })
        .expect(415);
      expect(await imageCount(author, postId)).toBe(0);
    });

    it('rejects an image larger than 5 MB with 413', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const big = Buffer.concat([JPG, Buffer.alloc(MAX_IMAGE_BYTES)]);
      await ctx
        .http()
        .post(`/api/posts/${postId}/images`)
        .set('Cookie', author.cookie)
        .attach('images', big, jpeg)
        .expect(413);
      expect(await imageCount(author, postId)).toBe(0);
    });

    it('rejects a request that sends no image with 400', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await ctx
        .http()
        .post(`/api/posts/${postId}/images`)
        .set('Cookie', author.cookie)
        .field('note', 'no file here')
        .expect(400);
    });

    it('saves none of the files when one of them is not an image', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const before = filesOnDisk();
      await ctx
        .http()
        .post(`/api/posts/${postId}/images`)
        .set('Cookie', author.cookie)
        .attach('images', JPG, jpeg)
        .attach('images', Buffer.from('hello'), {
          filename: 'notes.txt',
          contentType: 'text/plain',
        })
        .expect(415);
      expect(await imageCount(author, postId)).toBe(0);
      expect(filesOnDisk()).toBe(before);
    });
  });

  describe('who may attach and remove', () => {
    it('only lets the author attach images', async () => {
      const author = await newUser();
      const other = await newUser();
      const postId = await createPost(author);
      const before = filesOnDisk();

      await addImages(undefined, postId).expect(401);
      await addImages(other.cookie, postId).expect(403);
      await addImages(adminCookie, postId).expect(403);
      expect(await imageCount(author, postId)).toBe(0);
      expect(filesOnDisk()).toBe(before);
    });

    it("hides another user's draft completely", async () => {
      const author = await newUser();
      const other = await newUser();
      const postId = await createPost(author, 'DRAFT');
      await addImages(other.cookie, postId).expect(404);
    });

    it('gives 404 for an unknown post and 400 for a malformed id', async () => {
      const author = await newUser();
      await addImages(author.cookie, objectId()).expect(404);
      await addImages(author.cookie, 'not-an-id').expect(400);
    });

    it('only lets the author remove images', async () => {
      const author = await newUser();
      const other = await newUser();
      const postId = await createPost(author);
      const added = await addImages(author.cookie, postId).expect(201);
      const imageId = added.body.images[0].id as string;

      await ctx
        .http()
        .delete(`/api/posts/${postId}/images/${imageId}`)
        .expect(401);
      await removeImage(other.cookie, postId, imageId).expect(403);
      expect(await imageCount(author, postId)).toBe(1);
    });
  });

  describe('removing images', () => {
    it('removes one image and deletes its file', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const added = await addImages(author.cookie, postId, 2).expect(201);
      const [first, second] = added.body.images as {
        id: string;
        url: string;
      }[];
      const before = filesOnDisk();

      await removeImage(author.cookie, postId, first.id).expect(204);

      const read = await readPost(author.cookie, postId).expect(200);
      expect(read.body.images.map((image: { id: string }) => image.id)).toEqual(
        [second.id],
      );
      expect(filesOnDisk()).toBe(before - 1);
    });

    it('gives 404 for an image the post does not have, and 400 for a bad id', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      await addImages(author.cookie, postId).expect(201);
      await removeImage(author.cookie, postId, objectId()).expect(404);
      await removeImage(author.cookie, objectId(), objectId()).expect(404);
      await removeImage(author.cookie, postId, 'not-an-id').expect(400);
      expect(await imageCount(author, postId)).toBe(1);
    });

    it('gives 404 when the image is removed a second time', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const added = await addImages(author.cookie, postId).expect(201);
      const imageId = added.body.images[0].id as string;
      await removeImage(author.cookie, postId, imageId).expect(204);
      await removeImage(author.cookie, postId, imageId).expect(404);
    });

    it('frees room for a new image after one is removed', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const added = await addImages(author.cookie, postId, 5).expect(201);
      await addImages(author.cookie, postId).expect(400);
      await removeImage(author.cookie, postId, added.body.images[0].id).expect(
        204,
      );
      await addImages(author.cookie, postId).expect(201);
      expect(await imageCount(author, postId)).toBe(5);
    });
  });

  describe('deleting a post', () => {
    it('deletes the files of its images when the author deletes it (BLG-04)', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const before = filesOnDisk();
      await addImages(author.cookie, postId, 3).expect(201);
      expect(filesOnDisk()).toBe(before + 3);

      await ctx
        .http()
        .delete(`/api/posts/${postId}`)
        .set('Cookie', author.cookie)
        .expect(204);
      expect(filesOnDisk()).toBe(before);
    });

    it('deletes the files of its images when an admin deletes it (GEN-10)', async () => {
      const author = await newUser();
      const postId = await createPost(author);
      const before = filesOnDisk();
      await addImages(author.cookie, postId, 2).expect(201);

      await ctx
        .http()
        .delete(`/api/admin/content/post/${postId}`)
        .set('Cookie', adminCookie)
        .expect(204);
      expect(filesOnDisk()).toBe(before);
    });
  });
});
