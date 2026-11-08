import { getConnectionToken } from '@nestjs/mongoose';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  CatalogRoom,
  HOTEL_CATALOG,
} from '../src/hotel-bookings/hotel-catalog.port';
import { PROVIDER_DIRECTORY } from '../src/integration/integration.ports';
import { UsersService } from '../src/users/users.service';
import {
  ADMIN,
  createFakes,
  loginAdmin,
  login,
  registerUser,
  TestContext,
} from './helpers';

/**
 * HTL-16, HTL-18 over HTTP. Holds use transactions, which need a replica set,
 * so this suite builds its own app instead of createTestContext (whose
 * standalone server cannot run transactions). Member 4's hotel data is a fake.
 */
describe('Hotel bookings (e2e)', () => {
  let ctx: TestContext;
  let replSet: MongoMemoryReplSet;

  const hotelId = new Types.ObjectId().toHexString();
  const room: CatalogRoom = {
    id: new Types.ObjectId().toHexString(),
    hotelId,
    name: '101',
    type: 'Double',
    beds: 2,
    maxOccupancy: 2,
    pricePerNight: 12000,
    availability: [{ startDate: '2026-01-01', endDate: '2099-01-01' }],
    blocks: [],
  };
  const catalog = {
    findById: jest.fn(async () => ({
      id: hotelId,
      name: 'Nile View',
      isActive: true,
    })),
    findRooms: jest.fn(async () => [room]),
    getPolicy: jest.fn(async () => ({
      checkInTime: '14:00',
      checkOutTime: '12:00',
      cancellationTiers: [],
    })),
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = replSet.getUri();
    process.env.SESSION_SECRET = 'test-only-secret';

    const fakes = createFakes();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PROVIDER_DIRECTORY)
      .useValue(fakes.providers)
      .overrideProvider(HOTEL_CATALOG)
      .useValue(catalog)
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();

    const connection = app.get<Connection>(getConnectionToken());
    await Promise.all(Object.values(connection.models).map((m) => m.init()));
    await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });

    ctx = {
      app,
      connection,
      fakes,
      http: () => request(app.getHttpServer()),
      close: async () => {
        await app.close();
        await replSet.stop();
      },
    };
  });

  afterAll(async () => {
    await ctx?.close();
  });

  /** Next year, so the dates are never in the past when the suite runs. */
  const year = new Date().getUTCFullYear() + 1;
  const body = (overrides: Record<string, unknown> = {}) => ({
    hotelId,
    checkIn: `${year}-03-10`,
    checkOut: `${year}-03-12`,
    rooms: [{ roomId: room.id, adults: 2 }],
    ...overrides,
  });

  const asUser = async () => login(ctx, (await registerUser(ctx)).email);

  // The backend is evaluated through Swagger UI, so check what it will show.
  it('documents POST /api/hotel-bookings with every response', () => {
    const doc = SwaggerModule.createDocument(
      ctx.app,
      new DocumentBuilder().build(),
    );
    const op = (
      doc.paths['/api/hotel-bookings'] as Record<
        string,
        { responses: Record<string, unknown> }
      >
    ).post;

    expect(Object.keys(op.responses).sort()).toEqual(
      ['201', '400', '401', '403', '404', '409', '501'].sort(),
    );
  });

  it('rejects a guest with 401', async () => {
    await ctx.http().post('/api/hotel-bookings').send(body()).expect(401);
  });

  it('rejects an admin with 403: only registered users book', async () => {
    const cookie = await loginAdmin(ctx);

    await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body())
      .expect(403);
  });

  it('holds the room for a registered user (201)', async () => {
    const cookie = await asUser();

    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body({ checkIn: `${year}-04-01`, checkOut: `${year}-04-03` }))
      .expect(201);

    expect(res.body).toMatchObject({
      status: 'Pending Payment',
      reference: null,
      nights: 2,
      totalAmount: 24000,
      currency: 'USD',
      rooms: [{ roomId: room.id, adults: 2, childAges: [] }],
    });
  });

  it('rejects a second hold on the same nights with 409', async () => {
    const dates = { checkIn: `${year}-05-01`, checkOut: `${year}-05-03` };
    const first = await asUser();
    const second = await asUser();
    await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', first)
      .send(body(dates))
      .expect(201);

    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', second)
      .send(body(dates))
      .expect(409);

    expect(res.body).toMatchObject({ statusCode: 409, error: 'Conflict' });
  });

  it.each([
    ['an invalid hotel id', { hotelId: 'nope' }, 'hotelId'],
    ['no rooms', { rooms: [] }, 'rooms'],
    [
      'a child aged 18',
      { rooms: [{ roomId: room.id, adults: 1, childAges: [18] }] },
      'rooms.0.childAges',
    ],
    ['an unknown field', { promoCode: 'X' }, 'promoCode'],
  ])('rejects %s with the shared 400 shape', async (_label, change, field) => {
    const cookie = await asUser();
    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body(change))
      .expect(400);

    expect(res.body).toMatchObject({
      statusCode: 400,
      message: 'Validation failed',
      error: 'Bad Request',
    });
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field })]),
    );
  });

  it('rejects a check-in in the past with a field error', async () => {
    const cookie = await asUser();
    const res = await ctx
      .http()
      .post('/api/hotel-bookings')
      .set('Cookie', cookie)
      .send(body({ checkIn: '2020-01-01', checkOut: '2020-01-03' }))
      .expect(400);

    expect(res.body.details).toEqual([
      { field: 'checkIn', messages: ['checkIn cannot be in the past'] },
    ]);
  });
});
