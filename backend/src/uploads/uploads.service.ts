import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { constants } from 'fs';
import { copyFile, mkdir, stat, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { uploadsDir } from '../app.setup';
import {
  IMAGE_RULES,
  IMAGE_TYPES,
  ImageContentType,
  ImageKind,
  MAX_IMAGE_BYTES,
  SavedImage,
  UploadedImageFile,
} from './uploads.constants';

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

const FOLDERS = Object.values(IMAGE_RULES).map((rule) => rule.folder);
/** Only URLs this service created: a known folder, a UUID and jpg or png. */
const UPLOADED_URL = new RegExp(
  `^/uploads/(${FOLDERS.join('|')})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\.(jpg|png)$`,
);

/** Reads the file's first bytes; the client's declared type is not trusted. */
export function detectImageType(buffer: Buffer): ImageContentType | null {
  if (buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (buffer.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE)) {
    return 'image/jpeg';
  }
  return null;
}

/**
 * GEN-08 (Member 6). Stores images under UPLOAD_DIR, served at /uploads.
 * Owners (Members 2, 4, 7, 8) call it from their own routes, after their
 * own ownership checks, and keep the returned images on their documents.
 */
@Injectable()
export class UploadsService {
  /**
   * Validates every file, then writes them all. Nothing is written if any
   * file is rejected. `existingCount` is how many images the owner already
   * has; the owner's document is the source of truth.
   */
  async saveImages(
    files: UploadedImageFile[] | undefined,
    options: { kind: ImageKind; existingCount: number },
  ): Promise<SavedImage[]> {
    const rule = IMAGE_RULES[options.kind];
    if (!files || files.length === 0) {
      throw new BadRequestException(
        `At least one image is required in the "${rule.field}" field`,
      );
    }
    if (options.existingCount + files.length > rule.max) {
      throw new BadRequestException(
        rule.max === 1
          ? 'Only 1 logo is allowed per airline'
          : `At most ${rule.max} images are allowed; ${options.existingCount} already attached`,
      );
    }
    const checked = files.map((file) => ({ file, type: this.check(file) }));

    const folder = join(uploadsDir(), rule.folder);
    await mkdir(folder, { recursive: true });
    const saved: SavedImage[] = [];
    try {
      for (const { file, type } of checked) {
        const id = randomUUID();
        const name = `${id}.${IMAGE_TYPES[type]}`;
        // 'wx' fails rather than overwrite an existing file.
        await writeFile(join(folder, name), file.buffer, { flag: 'wx' });
        saved.push({
          id,
          url: `/uploads/${rule.folder}/${name}`,
          contentType: type,
          size: file.buffer.length,
        });
      }
    } catch (error) {
      await this.remove(saved.map((image) => image.url));
      throw error;
    }
    return saved;
  }

  /**
   * Replaces an airline's logo, keeping 1 logo (GEN-08). Saves the new
   * file, lets the owner store it, then deletes the old file. If `persist`
   * fails the new file is deleted and the old logo is kept.
   */
  async replaceLogo(
    files: UploadedImageFile[] | undefined,
    currentUrl: string | null | undefined,
    persist: (logo: SavedImage) => Promise<void>,
  ): Promise<SavedImage> {
    const [logo] = await this.saveImages(files, {
      kind: 'airline-logo',
      existingCount: 0,
    });
    try {
      await persist(logo);
    } catch (error) {
      await this.remove(logo.url);
      throw error;
    }
    if (currentUrl) {
      await this.remove(currentUrl);
    }
    return logo;
  }

  /**
   * Deletes uploaded files by URL. A file that is already gone is ignored.
   * A URL this service did not create is a programming error and throws,
   * so a stored value can never point the delete outside UPLOAD_DIR.
   */
  async remove(urls: string | string[]): Promise<void> {
    for (const url of Array.isArray(urls) ? urls : [urls]) {
      const match = UPLOADED_URL.exec(url);
      if (!match) {
        throw new Error(`Not an uploaded image URL: ${url}`);
      }
      const [, folder, id, ext] = match;
      try {
        await unlink(join(uploadsDir(), folder, `${id}.${ext}`));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error;
        }
      }
    }
  }

  /**
   * Copies an uploaded image to a new file in the same folder, for an owner
   * that must not share files with the original, such as a cloned itinerary
   * (ITN-21). The copy has its own id and URL, so deleting either one leaves
   * the other. A URL this service did not create throws; 404 if the source
   * file is gone.
   */
  async copy(url: string): Promise<SavedImage> {
    const match = UPLOADED_URL.exec(url);
    if (!match) {
      throw new Error(`Not an uploaded image URL: ${url}`);
    }
    const [, folder, sourceId, ext] = match;
    const id = randomUUID();
    const target = join(uploadsDir(), folder, `${id}.${ext}`);
    try {
      await copyFile(
        join(uploadsDir(), folder, `${sourceId}.${ext}`),
        target,
        constants.COPYFILE_EXCL,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException('The image to copy does not exist');
      }
      throw error;
    }
    return {
      id,
      url: `/uploads/${folder}/${id}.${ext}`,
      contentType: ext === 'png' ? 'image/png' : 'image/jpeg',
      size: (await stat(target)).size,
    };
  }

  /** True for a URL this service could have created. */
  isUploadedUrl(url: string): boolean {
    return UPLOADED_URL.test(url);
  }

  private check(file: UploadedImageFile): ImageContentType {
    // Multer already enforces this; checked again for callers that skip it.
    if (file.buffer.length > MAX_IMAGE_BYTES) {
      throw new PayloadTooLargeException('Each image must be 5 MB or smaller');
    }
    const type = detectImageType(file.buffer);
    if (!type) {
      throw new UnsupportedMediaTypeException(
        `${file.originalname} is not a JPG or PNG image`,
      );
    }
    return type;
  }
}
