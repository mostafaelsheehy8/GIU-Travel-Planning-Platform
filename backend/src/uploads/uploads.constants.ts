/**
 * GEN-08 limits (Member 6). JPG or PNG, up to 5 MB each, up to 5 images per
 * post, activity or hotel, and 1 logo per airline.
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type ImageKind = 'post' | 'activity' | 'hotel' | 'airline-logo';

interface KindRule {
  /** Most images one owner (a post, activity, hotel or airline) can have. */
  max: number;
  /** Multipart field the client sends the files in. */
  field: 'images' | 'logo';
  /** Folder under UPLOAD_DIR, and the URL segment under /uploads. */
  folder: string;
}

export const IMAGE_RULES: Record<ImageKind, KindRule> = {
  post: { max: 5, field: 'images', folder: 'posts' },
  activity: { max: 5, field: 'images', folder: 'activities' },
  hotel: { max: 5, field: 'images', folder: 'hotels' },
  'airline-logo': { max: 1, field: 'logo', folder: 'airline-logos' },
};

export const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;

export type ImageContentType = keyof typeof IMAGE_TYPES;

/** The file object multer gives a route with memory storage. */
export interface UploadedImageFile {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** What the owner stores on its document and returns to clients. */
export interface SavedImage {
  id: string;
  url: string;
  contentType: ImageContentType;
  size: number;
}
