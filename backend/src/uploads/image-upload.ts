import {
  NestInterceptor,
  Type,
  UnsupportedMediaTypeException,
  UseInterceptors,
  applyDecorators,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiProperty } from '@nestjs/swagger';
import { ApiErrors } from '../common/api-errors';
import {
  IMAGE_RULES,
  IMAGE_TYPES,
  ImageKind,
  MAX_IMAGE_BYTES,
  UploadedImageFile,
} from './uploads.constants';

/**
 * GEN-08 multer setup for one kind of image. Files stay in memory (no
 * `storage` means memory storage) until UploadsService has checked them, so
 * a rejected upload never reaches the disk.
 *
 * - more than 5 MB in one file: 413 (multer LIMIT_FILE_SIZE)
 * - more files than the kind allows: 400 (multer LIMIT_FILE_COUNT)
 * - declared type not JPG or PNG: 415
 */
export function ImageUploadInterceptor(kind: ImageKind): Type<NestInterceptor> {
  const rule = IMAGE_RULES[kind];
  return FilesInterceptor(rule.field, rule.max, {
    limits: { fileSize: MAX_IMAGE_BYTES, files: rule.max },
    fileFilter: (
      _req: unknown,
      file: Pick<UploadedImageFile, 'mimetype' | 'originalname'>,
      done: (error: Error | null, accept: boolean) => void,
    ) => {
      if (file.mimetype in IMAGE_TYPES) {
        done(null, true);
      } else {
        done(
          new UnsupportedMediaTypeException(
            `${file.originalname} is not a JPG or PNG image`,
          ),
          false,
        );
      }
    },
  });
}

/** Swagger schema for the image field, to reuse in a custom multipart body. */
export function imageFieldSchema(kind: ImageKind) {
  const rule = IMAGE_RULES[kind];
  return {
    type: 'array' as const,
    maxItems: rule.max,
    items: { type: 'string' as const, format: 'binary' },
    description: `JPG or PNG, up to 5 MB each, at most ${rule.max} in total (GEN-08)`,
  };
}

export const IMAGE_UPLOAD_ERRORS = {
  400: 'No image sent, or the image limit would be exceeded',
  413: 'An image is larger than 5 MB',
  415: 'An image is not JPG or PNG',
};

/**
 * Everything a route that accepts only images needs: the interceptor, the
 * multipart body and the GEN-08 errors in Swagger. Read the files with
 * `@UploadedFiles() files: UploadedImageFile[]` and pass them to
 * UploadsService. Routes that also take text fields use
 * ImageUploadInterceptor with their own ApiBody and imageFieldSchema.
 */
export function ImageUpload(kind: ImageKind): MethodDecorator {
  const rule = IMAGE_RULES[kind];
  return applyDecorators(
    UseInterceptors(ImageUploadInterceptor(kind)),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        required: [rule.field],
        properties: { [rule.field]: imageFieldSchema(kind) },
      },
    }),
    ApiErrors(IMAGE_UPLOAD_ERRORS),
  );
}

/** Swagger shape of SavedImage, for owners' response DTOs. */
export class SavedImageDto {
  id!: string;

  /** Relative to the server origin, outside the /api prefix, e.g. /uploads/posts/<id>.jpg */
  url!: string;

  @ApiProperty({ enum: Object.keys(IMAGE_TYPES) })
  contentType!: string;

  /** Size in bytes. */
  size!: number;
}
