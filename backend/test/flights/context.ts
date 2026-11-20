import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync } from 'fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import {
  AirportView,
  BOOKINGS,
  PassengerCounts,
  REFERENCE_DATA,
} from '../../src/flights/flights.ports';
import { NOTIFIER } from '../../src/integration/payment.ports';
import {
  ADMIN_BOOKINGS,
  AUDIT_LOG,
  BOOKING_ACTIVITY,
  CURRENCY_CATALOG,
  NOTIFICATIONS,
  PROVIDER_DIRECTORY,
} from '../../src/integration/integration.ports';
import { UsersService } from '../../src/users/users.service';
import {
  ADMIN,
  createFakes,
  login,
  TestContext,
  uniqueEmail,
} from '../helpers';

/**
 * Test-only airports with their real IANA time zones. The app itself never
 * uses fake airports: it reads Member 6's seeded list.
 */
export const TEST_AIRPORTS: Record<string, AirportView> = {
  CAI: {
    iataCode: 'CAI',
    name: 'Cairo International Airport',
    timeZone: 'Africa/Cairo',
    city: { id: 'cairo', name: 'Cairo' },
    country: { code: 'EG', name: 'Egypt' },
  },
  DXB: {
    iataCode: 'DXB',
    name: 'Dubai International Airport',
    timeZone: 'Asia/Dubai',
    city: { id: 'dubai', name: 'Dubai' },
    country: { code: 'AE', name: 'United Arab Emirates' },
  },
  LHR: {
    iataCode: 'LHR',
    name: 'Heathrow Airport',
    timeZone: 'Europe/London',
    city: { id: 'london', name: 'London' },
    country: { code: 'GB', name: 'United Kingdom' },
  },
  JFK: {
    iataCode: 'JFK',
    name: 'John F. Kennedy International Airport',
    timeZone: 'America/New_York',
    city: { id: 'new-york', name: 'New York' },
    country: { code: 'US', name: 'United States' },
  },
};

/** Fakes for the flights module's ports, with the agreed behavior. */
export function createFlightFakes() {
  const airports = Object.values(TEST_AIRPORTS);
  return {
    referenceData: {
      findByIata: jest.fn(async (code: string) => TEST_AIRPORTS[code] ?? null),
      listAirports: jest.fn(async ({ page }: { q?: string; page: number }) => ({
        data: airports,
        page,
        pageSize: 10,
        total: airports.length,
        totalPages: 1,
      })),
    },
    notifier: { notify: jest.fn(async () => undefined) },
    bookings: {
      hasAnyBooking: jest.fn(async () => false),
      listForFlight: jest.fn(async (_flightId: string, page: number) => ({
        data: [],
        page,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      })),
      listPassengersForFlight: jest.fn(async () => []),
      getConfirmedPassengerUserIds: jest.fn(async (): Promise<string[]> => []),
      syncFlightSchedule: jest.fn(async (_flightId: string) => 0),
      cancelAllForFlight: jest.fn(async () => ({ cancelledCount: 0 })),
      seatsNeeded: jest.fn(
        ({ adults, children = 0 }: PassengerCounts) => adults + children,
      ),
    },
  };
}

export interface FlightsTestContext extends TestContext {
  flightFakes: ReturnType<typeof createFlightFakes>;
  /** The temporary UPLOAD_DIR, removed by close(). */
  uploadDir: string;
}

/**
 * Like createTestContext in ../helpers.ts, plus the flights ports.
 * Uploads always use Member 6's real UploadsService (GEN-08), writing to a
 * temporary UPLOAD_DIR. useFlightFakes: false also runs his real
 * ReferenceDataService (seed it first) and NotificationsService (NOTIFIER),
 * and Member 3's real FlightBookingsService (BOOKINGS).
 */
export async function createFlightsTestContext(
  options: { useFlightFakes: boolean } = { useFlightFakes: true },
): Promise<FlightsTestContext> {
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.SESSION_SECRET = 'test-only-secret';
  // Set before configureApp, which serves /uploads from this folder.
  const previousUploadDir = process.env.UPLOAD_DIR;
  const uploadDir = mkdtempSync(join(tmpdir(), 'flights-e2e-uploads-'));
  process.env.UPLOAD_DIR = uploadDir;

  const fakes = createFakes();
  const flightFakes = createFlightFakes();
  let builder = Test.createTestingModule({ imports: [AppModule] })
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
  if (options.useFlightFakes) {
    builder = builder
      .overrideProvider(REFERENCE_DATA)
      .useValue(flightFakes.referenceData)
      .overrideProvider(NOTIFIER)
      .useValue(flightFakes.notifier)
      .overrideProvider(BOOKINGS)
      .useValue(flightFakes.bookings);
  }
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();

  const connection = app.get<Connection>(getConnectionToken());
  // Unique indexes must exist before the duplicate tests run.
  await Promise.all(Object.values(connection.models).map((m) => m.init()));
  await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });

  return {
    app,
    connection,
    fakes,
    flightFakes,
    uploadDir,
    http: () => request(app.getHttpServer()),
    close: async () => {
      await app.close();
      await mongo.stop();
      rmSync(uploadDir, { recursive: true, force: true });
      if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR;
      else process.env.UPLOAD_DIR = previousUploadDir;
    },
  };
}

let codeCounter = 0;
/** A fresh valid airline code: AA, AB, ... */
export function uniqueAirlineCode(): string {
  const n = codeCounter++;
  return (
    String.fromCharCode(65 + (Math.floor(n / 26) % 26)) +
    String.fromCharCode(65 + (n % 26))
  );
}

/** Creates an airline as the admin and returns its response body. */
export async function createAirline(
  ctx: TestContext,
  adminCookie: string,
  body: Record<string, unknown> = {},
) {
  const res = await ctx
    .http()
    .post('/api/airlines')
    .set('Cookie', adminCookie)
    .send({ name: 'Test Air', code: uniqueAirlineCode(), ...body })
    .expect(201);
  return res.body as { id: string; code: string; name: string };
}

const TEMP_PASSWORD = 'T3mp-password';
const NEW_PASSWORD = 'N3w-password';

/**
 * A logged-in moderator of the given provider (ACC-13), with the first-login
 * password change already done. Returns the session cookie.
 */
export async function createModeratorCookie(
  ctx: TestContext,
  adminCookie: string,
  providerId: string,
  role: 'AIRLINE_MODERATOR' | 'HOTEL_MODERATOR' = 'AIRLINE_MODERATOR',
): Promise<string> {
  const email = uniqueEmail();
  await ctx
    .http()
    .post('/api/admin/moderators')
    .set('Cookie', adminCookie)
    .send({
      name: 'Moderator',
      email,
      role,
      providerId,
      temporaryPassword: TEMP_PASSWORD,
    })
    .expect(201);
  const cookie = await login(ctx, email, TEMP_PASSWORD);
  await ctx
    .http()
    .patch('/api/auth/change-password')
    .set('Cookie', cookie)
    .send({ currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD })
    .expect(204);
  return cookie;
}
