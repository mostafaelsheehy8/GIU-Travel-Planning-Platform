import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import express from 'express';
import { resolve } from 'path';
import { validationException } from './common/validation';

/** Where uploaded files are stored; served at /uploads (GEN-08). */
export function uploadsDir(): string {
  return resolve(process.env.UPLOAD_DIR ?? 'uploads');
}

const STATIC_OPTIONS = {
  index: false,
  dotfiles: 'deny',
  setHeaders: (res: express.Response) =>
    res.setHeader('X-Content-Type-Options', 'nosniff'),
} as const;

/** Shared by main.ts and the e2e tests, so tests run the real configuration. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  // GEN-08: uploaded images are served by URL, outside the /api prefix.
  app.use('/uploads', express.static(uploadsDir(), STATIC_OPTIONS));
  app.enableCors({ origin: process.env.CLIENT_ORIGIN, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationException,
    }),
  );
}
