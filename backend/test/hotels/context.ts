import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { CITY_LOOKUP, CityRef } from '../../src/hotels/hotels.ports';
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
 * Same setup as createTestContext in ../helpers.ts (Member 1's file), plus
 * fakes for the hotels module's own ports.
 */
export const CITIES: Record<string, CityRef> = {
  cairo: { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' },
  dubai: { cityId: 'dubai', name: 'Dubai', countryCode: 'AE' },
};

export function createHotelFakes() {
  return {
    cities: {
      findCity: jest.fn(async (id: string) => CITIES[id] ?? null),
    },
  };
}

export interface HotelsTestContext extends TestContext {
  hotelFakes: ReturnType<typeof createHotelFakes>;
}

export async function createHotelsTestContext(): Promise<HotelsTestContext> {
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.SESSION_SECRET = 'test-only-secret';

  const fakes = createFakes();
  const hotelFakes = createHotelFakes();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
    .useValue(fakes.audit)
    .overrideProvider(CITY_LOOKUP)
    .useValue(hotelFakes.cities)
    .compile();

  const app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  configureApp(app);
  await app.init();

  const connection = app.get<Connection>(getConnectionToken());
  await Promise.all(Object.values(connection.models).map((m) => m.init()));
  await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });

  return {
    app,
    connection,
    fakes,
    hotelFakes,
    http: () => request(app.getHttpServer()),
    close: async () => {
      await app.close();
      await mongo.stop();
    },
  };
}

const TEMP_PASSWORD = 'T3mp-password';
const NEW_PASSWORD = 'N3w-password';

/**
 * A hotel moderator for `hotelId`, created through ACC-13 and past the forced
 * first-login password change, so hotel routes are reachable.
 */
export async function loginHotelModerator(
  ctx: TestContext,
  adminCookie: string,
  hotelId: string,
): Promise<string> {
  const email = uniqueEmail();
  await ctx
    .http()
    .post('/api/admin/moderators')
    .set('Cookie', adminCookie)
    .send({
      name: 'Hotel Mod',
      email,
      role: 'HOTEL_MODERATOR',
      providerId: hotelId,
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
  return login(ctx, email, NEW_PASSWORD);
}
