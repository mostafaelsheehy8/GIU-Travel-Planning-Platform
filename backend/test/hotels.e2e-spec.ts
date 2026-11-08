import { NotImplementedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { loginAdmin, login, registerUser } from './helpers';
import {
  createHotelsTestContext,
  HotelsTestContext,
  loginHotelModerator,
} from './hotels/context';

const validHotel = {
  name: 'Nile View',
  address: '1 Corniche St',
  cityId: 'cairo',
  starClass: 4,
  description: 'On the river',
  amenities: ['Pool', 'Wi-Fi'],
};

describe('Hotels (HTL-01, ACC-15 provider methods)', () => {
  let ctx: HotelsTestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createHotelsTestContext();
    adminCookie = await loginAdmin(ctx);
  }, 120_000);
  afterAll(() => ctx.close());

  const createHotel = (cookie: string, body: object = validHotel) =>
    ctx.http().post('/api/hotels').set('Cookie', cookie).send(body);

  describe('POST /api/hotels', () => {
    it('lets an admin create a hotel, with the country taken from the city', async () => {
      const res = await createHotel(adminCookie).expect(201);

      expect(res.body).toMatchObject({
        name: 'Nile View',
        address: '1 Corniche St',
        cityId: 'cairo',
        countryCode: 'EG',
        starClass: 4,
        description: 'On the river',
        amenities: ['Pool', 'Wi-Fi'],
        photos: [],
        isActive: true,
        policy: {
          checkInTime: null,
          checkOutTime: null,
          cancellationTiers: [],
        },
      });
      expect(Types.ObjectId.isValid(res.body.id)).toBe(true);
    });

    it('returns 401 for a guest', async () => {
      const res = await ctx
        .http()
        .post('/api/hotels')
        .send(validHotel)
        .expect(401);
      expect(res.body).toMatchObject({
        statusCode: 401,
        error: 'Unauthorized',
      });
    });

    it('returns 403 for a registered user', async () => {
      const { email } = await registerUser(ctx);
      await createHotel(await login(ctx, email)).expect(403);
    });

    it('returns 403 for a hotel moderator', async () => {
      const hotel = await createHotel(adminCookie).expect(201);
      const moderator = await loginHotelModerator(
        ctx,
        adminCookie,
        hotel.body.id,
      );

      await createHotel(moderator).expect(403);
    });

    it('rejects an unknown city with a field-level detail', async () => {
      const res = await createHotel(adminCookie, {
        ...validHotel,
        cityId: 'atlantis',
      }).expect(400);

      expect(res.body.details).toEqual([
        { field: 'cityId', messages: [expect.any(String)] },
      ]);
    });

    it.each([
      ['a missing name', { name: undefined }, 'name'],
      ['a blank address', { address: '   ' }, 'address'],
      ['star class 0', { starClass: 0 }, 'starClass'],
      ['star class 6', { starClass: 6 }, 'starClass'],
      ['a decimal star class', { starClass: 3.5 }, 'starClass'],
      ['duplicate amenities', { amenities: ['Pool', 'Pool'] }, 'amenities'],
      ['an empty amenity', { amenities: [' '] }, 'amenities'],
    ])('rejects %s', async (_case, change, field) => {
      const res = await createHotel(adminCookie, {
        ...validHotel,
        ...change,
      }).expect(400);

      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(
        field,
      );
    });

    it('rejects fields the client may not set', async () => {
      const res = await createHotel(adminCookie, {
        ...validHotel,
        countryCode: 'AE',
        isActive: false,
      }).expect(400);

      const fields = res.body.details.map((d: { field: string }) => d.field);
      expect(fields).toEqual(
        expect.arrayContaining(['countryCode', 'isActive']),
      );
    });

    it('returns 501 while the city lookup is not integrated (Member 6)', async () => {
      ctx.hotelFakes.cities.findCity.mockImplementationOnce(() => {
        throw new NotImplementedException(
          'City lookup is not integrated yet (Member 6)',
        );
      });

      const res = await createHotel(adminCookie).expect(501);
      expect(res.body.statusCode).toBe(501);
    });
  });

  describe('Swagger', () => {
    it('documents POST /api/hotels with its errors', async () => {
      const { SwaggerModule, DocumentBuilder } =
        await import('@nestjs/swagger');
      const document = SwaggerModule.createDocument(
        ctx.app,
        new DocumentBuilder().build(),
      );

      const post = document.paths['/api/hotels']?.post;
      expect(post?.summary).toContain('HTL-01');
      expect(Object.keys(post?.responses ?? {})).toEqual(
        expect.arrayContaining(['201', '400', '401', '403', '501']),
      );
      expect(document.components?.schemas).toHaveProperty('CreateHotelDto');
      expect(document.components?.schemas).toHaveProperty('HotelResponseDto');
    });
  });
});
