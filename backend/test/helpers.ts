import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  ADMIN_BOOKINGS,
  AUDIT_LOG,
  BOOKING_ACTIVITY,
  CURRENCY_CATALOG,
  NOTIFICATIONS,
  PROVIDER_DIRECTORY,
} from '../src/integration/integration.ports';
import { UsersService } from '../src/users/users.service';

export const PASSWORD = 'Passw0rd-test';
export const ADMIN = { email: 'admin@test.local', password: 'Adm1n-test-pass' };

export function createFakes() {
  return {
    currencies: { isSupported: jest.fn(async (c: string) => c !== 'XXX') },
    bookings: {
      hasUpcomingConfirmedBookings: jest.fn(async () => false),
      hasLiveHolds: jest.fn(async () => false),
    },
    adminBookings: { list: jest.fn(async () => ({ rows: [], total: 0 })) },
    providers: {
      exists: jest.fn(async () => true),
      isActive: jest.fn(async () => true),
      setActive: jest.fn(
        async (): Promise<'changed' | 'unchanged' | 'not_found'> => 'changed',
      ),
    },
    notifications: { publish: jest.fn(async () => undefined) },
    audit: { record: jest.fn(async () => undefined) },
  };
}

export interface TestContext {
  app: INestApplication;
  connection: Connection;
  fakes: ReturnType<typeof createFakes>;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

export async function createTestContext(
  options: { useFakes: boolean } = { useFakes: true },
): Promise<TestContext> {
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.SESSION_SECRET = 'test-only-secret';

  const fakes = createFakes();
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (options.useFakes) {
    builder = builder
      .overrideProvider(CURRENCY_CATALOG)
      .useValue(fakes.currencies)
      .overrideProvider(BOOKING_ACTIVITY)
      .useValue(fakes.bookings)
      .overrideProvider(ADMIN_BOOKINGS)
      .useValue(fakes.adminBookings)
      .overrideProvider(PROVIDER_DIRECTORY)
      .useValue(fakes.providers)
      .overrideProvider(NOTIFICATIONS)
      .useValue(fakes.notifications)
      .overrideProvider(AUDIT_LOG)
      .useValue(fakes.audit);
  }
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication({
    logger: false,
    rawBody: true,
  });
  configureApp(app);
  await app.init();

  const connection = app.get<Connection>(getConnectionToken());
  // Unique indexes must exist before the duplicate-email tests run.
  await Promise.all(Object.values(connection.models).map((m) => m.init()));

  await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });

  return {
    app,
    connection,
    fakes,
    http: () => request(app.getHttpServer()),
    close: async () => {
      await app.close();
      await mongo.stop();
    },
  };
}

/** Turns Set-Cookie headers into a Cookie header, like a browser would. */
export function cookiesFrom(res: request.Response): string {
  const headers = (res.headers['set-cookie'] ?? []) as unknown as string[];
  return headers.map((header) => header.split(';')[0]).join('; ');
}

let counter = 0;
export function uniqueEmail(): string {
  counter += 1;
  return `user${counter}@test.local`;
}

export async function registerUser(ctx: TestContext, email = uniqueEmail()) {
  const res = await ctx
    .http()
    .post('/api/auth/register')
    .send({ name: 'Test User', email, password: PASSWORD, consent: true })
    .expect(201);
  // ACC-02 blocks booking until the email is verified; most tests are about
  // other features, so their users are verified here. Use
  // registerUnverifiedUser to test the verification itself.
  await verifyEmailOf(ctx, email);
  return { id: res.body.id as string, email };
}

export async function registerUnverifiedUser(
  ctx: TestContext,
  email = uniqueEmail(),
) {
  const res = await ctx
    .http()
    .post('/api/auth/register')
    .send({ name: 'Test User', email, password: PASSWORD, consent: true })
    .expect(201);
  return { id: res.body.id as string, email };
}

/** Marks a user's email as verified directly in the database. */
export async function verifyEmailOf(ctx: TestContext, email: string) {
  await ctx.connection
    .collection('users')
    .updateOne({ email }, { $set: { emailVerifiedAt: new Date() } });
}

export async function login(
  ctx: TestContext,
  email: string,
  password = PASSWORD,
): Promise<string> {
  const res = await ctx
    .http()
    .post('/api/auth/login')
    .send({ email, password })
    .expect(200);
  return cookiesFrom(res);
}

export const loginAdmin = (ctx: TestContext) =>
  login(ctx, ADMIN.email, ADMIN.password);
