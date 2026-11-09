import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { MAX_IMAGE_BYTES, UploadedImageFile } from './uploads.constants';
import { UploadsService, detectImageType } from './uploads.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]);
const GIF = Buffer.from('GIF89a....');

function file(buffer: Buffer, name = 'photo.jpg'): UploadedImageFile {
  return {
    fieldname: 'images',
    originalname: name,
    mimetype: 'image/jpeg',
    size: buffer.length,
    buffer,
  };
}

describe('UploadsService (GEN-08)', () => {
  let dir: string;
  let service: UploadsService;
  const onDisk = (url: string) => join(dir, url.replace('/uploads/', ''));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'uploads-'));
    process.env.UPLOAD_DIR = dir;
    service = new UploadsService();
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    delete process.env.UPLOAD_DIR;
  });

  it('detects JPG and PNG by their first bytes only', () => {
    expect(detectImageType(JPG)).toBe('image/jpeg');
    expect(detectImageType(PNG)).toBe('image/png');
    expect(detectImageType(GIF)).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });

  it('stores files under a random name and returns their URLs', async () => {
    const saved = await service.saveImages([file(JPG), file(PNG, 'a.png')], {
      kind: 'post',
      existingCount: 0,
    });
    expect(saved).toHaveLength(2);
    expect(saved[0].url).toMatch(/^\/uploads\/posts\/[0-9a-f-]{36}\.jpg$/);
    expect(saved[1]).toMatchObject({ contentType: 'image/png', size: 9 });
    expect(saved[1].url).toMatch(/\.png$/);
    expect(readFileSync(onDisk(saved[0].url))).toEqual(JPG);
  });

  it('names the file after its real type, not the client filename', async () => {
    const [saved] = await service.saveImages([file(PNG, '../../evil.jpg')], {
      kind: 'hotel',
      existingCount: 0,
    });
    expect(saved.url).toMatch(/^\/uploads\/hotels\/[0-9a-f-]{36}\.png$/);
  });

  it('rejects a file that is not JPG or PNG with 415 and writes nothing', async () => {
    await expect(
      service.saveImages([file(JPG), file(GIF, 'x.gif')], {
        kind: 'post',
        existingCount: 0,
      }),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
    expect(existsSync(join(dir, 'posts'))).toBe(false);
  });

  it('rejects a file over 5 MB with 413 and accepts exactly 5 MB', async () => {
    const big = Buffer.concat([JPG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    await expect(
      service.saveImages([file(big)], { kind: 'post', existingCount: 0 }),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);

    const exact = Buffer.concat([JPG, Buffer.alloc(MAX_IMAGE_BYTES - 5)]);
    await expect(
      service.saveImages([file(exact)], { kind: 'post', existingCount: 0 }),
    ).resolves.toHaveLength(1);
  });

  it('rejects an empty upload with 400', async () => {
    await expect(
      service.saveImages([], { kind: 'activity', existingCount: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.saveImages(undefined, { kind: 'activity', existingCount: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(['post', 'activity', 'hotel'] as const)(
    'allows at most 5 images per %s in total',
    async (kind) => {
      await expect(
        service.saveImages([file(JPG), file(JPG)], { kind, existingCount: 3 }),
      ).resolves.toHaveLength(2);
      await expect(
        service.saveImages([file(JPG), file(JPG)], { kind, existingCount: 4 }),
      ).rejects.toThrow('At most 5 images are allowed; 4 already attached');
    },
  );

  it('allows 1 logo per airline', async () => {
    await expect(
      service.saveImages([file(PNG)], {
        kind: 'airline-logo',
        existingCount: 1,
      }),
    ).rejects.toThrow('Only 1 logo is allowed per airline');
  });

  describe('replaceLogo', () => {
    it('stores the new logo, then deletes the old one', async () => {
      const [old] = await service.saveImages([file(PNG)], {
        kind: 'airline-logo',
        existingCount: 0,
      });
      const persist = jest.fn(async () => undefined);
      const logo = await service.replaceLogo([file(JPG)], old.url, persist);

      expect(persist).toHaveBeenCalledWith(logo);
      expect(logo.url).toMatch(/^\/uploads\/airline-logos\/.+\.jpg$/);
      expect(existsSync(onDisk(logo.url))).toBe(true);
      expect(existsSync(onDisk(old.url))).toBe(false);
    });

    it('keeps the old logo and deletes the new file if persist fails', async () => {
      const [old] = await service.saveImages([file(PNG)], {
        kind: 'airline-logo',
        existingCount: 0,
      });
      const persist = jest.fn(async () => {
        throw new Error('db down');
      });
      await expect(
        service.replaceLogo([file(JPG)], old.url, persist),
      ).rejects.toThrow('db down');

      const [stored] = persist.mock.calls[0] as unknown as [{ url: string }];
      expect(existsSync(onDisk(stored.url))).toBe(false);
      expect(existsSync(onDisk(old.url))).toBe(true);
    });

    it('works for an airline with no logo yet', async () => {
      await expect(
        service.replaceLogo([file(JPG)], null, async () => undefined),
      ).resolves.toMatchObject({ contentType: 'image/jpeg' });
    });

    it('rejects 2 logos in one request', async () => {
      await expect(
        service.replaceLogo(
          [file(JPG), file(JPG)],
          null,
          async () => undefined,
        ),
      ).rejects.toThrow('Only 1 logo is allowed per airline');
    });
  });

  describe('remove', () => {
    it('deletes a stored file and ignores one that is already gone', async () => {
      const [saved] = await service.saveImages([file(JPG)], {
        kind: 'post',
        existingCount: 0,
      });
      await service.remove(saved.url);
      expect(existsSync(onDisk(saved.url))).toBe(false);
      await expect(service.remove([saved.url])).resolves.toBeUndefined();
    });

    it.each([
      '/uploads/posts/../../package.json',
      '/uploads/other/00000000-0000-0000-0000-000000000000.jpg',
      '/uploads/posts/00000000-0000-0000-0000-000000000000.gif',
      'https://example.com/uploads/posts/x.jpg',
      '/etc/passwd',
    ])('refuses a URL it did not create: %s', async (url) => {
      expect(service.isUploadedUrl(url)).toBe(false);
      await expect(service.remove(url)).rejects.toThrow(
        'Not an uploaded image URL',
      );
    });
  });

  describe('copy (ITN-21 clones)', () => {
    it('copies an image to a new, independent file', async () => {
      const [original] = await service.saveImages([file(PNG, 'a.png')], {
        kind: 'activity',
        existingCount: 0,
      });
      const copy = await service.copy(original.url);

      expect(copy.id).not.toBe(original.id);
      expect(copy).toMatchObject({
        contentType: 'image/png',
        size: PNG.length,
      });
      expect(copy.url).toMatch(/^\/uploads\/activities\/[0-9a-f-]{36}\.png$/);
      expect(readFileSync(onDisk(copy.url))).toEqual(PNG);

      await service.remove(original.url);
      expect(existsSync(onDisk(original.url))).toBe(false);
      expect(existsSync(onDisk(copy.url))).toBe(true);
    });

    it('returns 404 when the source file is gone', async () => {
      const [original] = await service.saveImages([file(JPG)], {
        kind: 'activity',
        existingCount: 0,
      });
      await service.remove(original.url);
      await expect(service.copy(original.url)).rejects.toThrow(
        'The image to copy does not exist',
      );
    });

    it('refuses a URL it did not create', async () => {
      await expect(service.copy('/uploads/../.env')).rejects.toThrow(
        'Not an uploaded image URL',
      );
      await expect(service.copy('https://example.com/a.png')).rejects.toThrow(
        'Not an uploaded image URL',
      );
    });
  });
});
