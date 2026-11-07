import {
  Body,
  Controller,
  Delete,
  HttpCode,
  INestApplication,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFiles,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { Public } from '../src/auth/decorators';
import { ImageUpload } from '../src/uploads/image-upload';
import {
  MAX_IMAGE_BYTES,
  UploadedImageFile,
} from '../src/uploads/uploads.constants';
import { UploadsService } from '../src/uploads/uploads.service';

/**
 * Stands in for an owner's routes (Members 2, 4, 7, 8). It injects
 * UploadsService without importing UploadsModule, through the global
 * IntegrationModule. Login and ownership are the owner's checks, so these
 * test routes are public.
 */
@Public()
@Controller('upload-probe')
class UploadProbeController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('posts/:existing/images')
  @ImageUpload('post')
  addPostImages(
    @Param('existing', ParseIntPipe) existing: number,
    @UploadedFiles() files: UploadedImageFile[],
  ) {
    return this.uploads.saveImages(files, {
      kind: 'post',
      existingCount: existing,
    });
  }

  @Post('airline-logo')
  @ImageUpload('airline-logo')
  replaceLogo(
    @UploadedFiles() files: UploadedImageFile[],
    @Query('current') current?: string,
  ) {
    return this.uploads.replaceLogo(files, current, async () => undefined);
  }

  @Delete('images')
  @HttpCode(204)
  remove(@Body() body: { url: string }) {
    return this.uploads.remove(body.url);
  }
}

@Module({ controllers: [UploadProbeController] })
class UploadProbeModule {}

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const jpeg = { filename: 'photo.jpg', contentType: 'image/jpeg' };
const png = { filename: 'photo.png', contentType: 'image/png' };

describe('Uploads (e2e, GEN-08)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let dir: string;
  const previous = process.env.UPLOAD_DIR;
  const http = () => request(app.getHttpServer());
  const postImages = (existing = 0) =>
    http().post(`/api/upload-probe/posts/${existing}/images`);

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'uploads-e2e-'));
    process.env.UPLOAD_DIR = dir;
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, UploadProbeModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false, rawBody: true });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previous;
  });

  it('stores JPG and PNG images and serves them by URL', async () => {
    const res = await postImages()
      .attach('images', JPG, jpeg)
      .attach('images', PNG, png)
      .expect(201);

    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      url: expect.stringMatching(/^\/uploads\/posts\/[0-9a-f-]{36}\.jpg$/),
      contentType: 'image/jpeg',
      size: JPG.length,
    });

    const served = await http().get(res.body[1].url).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(served.body)).toEqual(PNG);
  });

  it('accepts an image of exactly 5 MB', async () => {
    const exact = Buffer.concat([
      JPG,
      Buffer.alloc(MAX_IMAGE_BYTES - JPG.length),
    ]);
    const res = await postImages().attach('images', exact, jpeg).expect(201);
    expect(res.body[0].size).toBe(MAX_IMAGE_BYTES);
  });

  it('rejects an image over 5 MB with 413 and stores nothing', async () => {
    const before = countFiles();
    const big = Buffer.concat([JPG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    const res = await postImages().attach('images', big, jpeg).expect(413);
    expect(res.body).toEqual({
      statusCode: 413,
      message: 'File too large',
      error: 'Payload Too Large',
    });
    expect(countFiles()).toBe(before);
  });

  it('rejects a declared type other than JPG or PNG with 415', async () => {
    const res = await postImages()
      .attach('images', Buffer.from('GIF89a'), {
        filename: 'a.gif',
        contentType: 'image/gif',
      })
      .expect(415);
    expect(res.body).toEqual({
      statusCode: 415,
      message: 'a.gif is not a JPG or PNG image',
      error: 'Unsupported Media Type',
    });
  });

  it('rejects a non-image sent as image/jpeg with 415 and stores nothing', async () => {
    const before = countFiles();
    await postImages()
      .attach('images', JPG, jpeg)
      .attach('images', Buffer.from('<?php echo 1; ?>'), {
        filename: 'shell.jpg',
        contentType: 'image/jpeg',
      })
      .expect(415);
    expect(countFiles()).toBe(before);
  });

  it('rejects more than 5 images in one request with 400', async () => {
    let req = postImages();
    for (let i = 0; i < 6; i += 1) req = req.attach('images', JPG, jpeg);
    const res = await req.expect(400);
    expect(res.body.message).toBe('Too many files');
  });

  it('rejects images that would take a post past 5 in total with 400', async () => {
    const res = await postImages(4)
      .attach('images', JPG, jpeg)
      .attach('images', JPG, jpeg)
      .expect(400);
    expect(res.body.message).toBe(
      'At most 5 images are allowed; 4 already attached',
    );
  });

  it('rejects a request with no image with 400', async () => {
    const res = await postImages().field('title', 'x').expect(400);
    expect(res.body.message).toBe(
      'At least one image is required in the "images" field',
    );
  });

  it('rejects files in an unexpected field with 400', async () => {
    await postImages().attach('photos', JPG, jpeg).expect(400);
  });

  it('allows 1 logo per airline and replaces the old one', async () => {
    const first = await http()
      .post('/api/upload-probe/airline-logo')
      .attach('logo', PNG, png)
      .expect(201);
    expect(first.body.url).toMatch(/^\/uploads\/airline-logos\/.+\.png$/);

    const second = await http()
      .post('/api/upload-probe/airline-logo')
      .query({ current: first.body.url })
      .attach('logo', JPG, jpeg)
      .expect(201);

    await http().get(second.body.url).expect(200);
    await http().get(first.body.url).expect(404);
  });

  it('rejects 2 logos in one request with 400', async () => {
    const res = await http()
      .post('/api/upload-probe/airline-logo')
      .attach('logo', PNG, png)
      .attach('logo', PNG, png)
      .expect(400);
    expect(res.body.message).toBe('Too many files');
  });

  it('removes an uploaded image so it is no longer served', async () => {
    const res = await postImages().attach('images', JPG, jpeg).expect(201);
    const { url } = res.body[0];
    await http().delete('/api/upload-probe/images').send({ url }).expect(204);
    await http().get(url).expect(404);
    expect(existsSync(join(dir, url.replace('/uploads/', '')))).toBe(false);
  });

  it('documents the multipart body and GEN-08 errors in Swagger', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const op = doc.paths['/api/upload-probe/posts/{existing}/images'].post!;
    const body = op.requestBody as {
      content: Record<string, { schema: { properties: object } }>;
    };
    expect(body.content['multipart/form-data'].schema.properties).toEqual({
      images: expect.objectContaining({ maxItems: 5, type: 'array' }),
    });
    expect(Object.keys(op.responses)).toEqual(
      expect.arrayContaining(['400', '413', '415']),
    );
  });

  function countFiles(): number {
    const folder = join(dir, 'posts');
    if (!existsSync(folder)) return 0;
    return readdirSync(folder).length;
  }
});
