import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { DateTime } from 'luxon';
import {
  CITY_LOOKUP,
  CityRef,
  LockOwner,
  LockResult,
  RESERVATION_INVENTORY,
  ReservationOverlap,
} from '../../src/hotels/hotels.ports';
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

/** Every night in [from, to), as "YYYY-MM-DD". */
export function nightsIn(from: string, to: string): string[] {
  const nights: string[] = [];
  let night = DateTime.fromISO(from, { zone: 'utc' });
  const end = DateTime.fromISO(to, { zone: 'utc' });
  while (night < end) {
    nights.push(night.toISODate() as string);
    night = night.plus({ days: 1 });
  }
  return nights;
}

const ownerKey = (owner: LockOwner) => JSON.stringify(owner);

/**
 * Stands in for Member 5's room-night lock collection: one lock per room per
 * night, all-or-nothing, as agreed in HOTELS-DESIGN.md section 4.
 */
export class FakeReservationInventory {
  /** "roomId|night" -> owner */
  readonly locks = new Map<string, LockOwner>();

  lockNights = jest.fn(
    async (
      roomId: string,
      from: string,
      to: string,
      owner: LockOwner,
    ): Promise<LockResult> => {
      const keys = nightsIn(from, to).map((night) => `${roomId}|${night}`);
      for (const key of keys) {
        const holder = this.locks.get(key);
        if (holder && ownerKey(holder) !== ownerKey(owner)) {
          const night = key.split('|')[1];
          return holder.kind === 'RESERVATION'
            ? {
                ok: false,
                conflict: {
                  night,
                  owner: holder,
                  reference: 'HTL-REF1',
                  status: 'Confirmed',
                },
              }
            : { ok: false, conflict: { night, owner: holder } };
        }
      }
      for (const key of keys) this.locks.set(key, owner);
      return { ok: true };
    },
  );

  unlockNights = jest.fn(async (owner: LockOwner): Promise<void> => {
    for (const [key, holder] of this.locks) {
      if (ownerKey(holder) === ownerKey(owner)) this.locks.delete(key);
    }
  });

  findOverlapping = jest.fn(
    async (
      _roomIds: string[],
      _from: string,
      _to?: string,
    ): Promise<ReservationOverlap[]> => [],
  );

  hasEverBeenReserved = jest.fn(async (_roomId: string) => false);

  /** A Confirmed reservation holding these nights, as Member 5's hold would. */
  reserve(roomId: string, from: string, to: string, reservationId = 'res-1') {
    for (const night of nightsIn(from, to)) {
      this.locks.set(`${roomId}|${night}`, {
        kind: 'RESERVATION',
        reservationId,
      });
    }
  }

  /** Nights of this room held by anyone. */
  lockedNights(roomId: string): string[] {
    return [...this.locks.keys()]
      .filter((key) => key.startsWith(`${roomId}|`))
      .map((key) => key.split('|')[1])
      .sort();
  }
}

export function createHotelFakes() {
  return {
    cities: {
      findCity: jest.fn(async (id: string) => CITIES[id] ?? null),
    },
    inventory: new FakeReservationInventory(),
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
    .overrideProvider(RESERVATION_INVENTORY)
    .useValue(hotelFakes.inventory)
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
