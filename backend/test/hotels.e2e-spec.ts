import { NotImplementedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { HotelsService } from '../src/hotels/hotels.service';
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

  /** A hotel plus a logged-in moderator assigned to it. */
  const hotelWithModerator = async () => {
    const hotel = await createHotel(adminCookie).expect(201);
    const id = hotel.body.id as string;
    return { id, moderator: await loginHotelModerator(ctx, adminCookie, id) };
  };

  describe('PATCH /api/hotels/:id (HTL-01)', () => {
    const patch = (cookie: string, id: string, body: object) =>
      ctx.http().patch(`/api/hotels/${id}`).set('Cookie', cookie).send(body);

    it("lets the hotel's moderator edit the profile", async () => {
      const { id, moderator } = await hotelWithModerator();

      const res = await patch(moderator, id, {
        name: 'Nile View Deluxe',
        description: '',
        starClass: 5,
        amenities: ['Spa'],
      }).expect(200);

      expect(res.body).toMatchObject({
        id,
        name: 'Nile View Deluxe',
        address: '1 Corniche St',
        description: '',
        starClass: 5,
        amenities: ['Spa'],
      });
    });

    it('changes the country together with the city', async () => {
      const { id, moderator } = await hotelWithModerator();

      const res = await patch(moderator, id, { cityId: 'dubai' }).expect(200);

      expect(res.body).toMatchObject({ cityId: 'dubai', countryCode: 'AE' });
    });

    it('returns 403 for the moderator of another hotel and changes nothing', async () => {
      const { id } = await hotelWithModerator();
      const other = await hotelWithModerator();

      await patch(other.moderator, id, { name: 'Hijacked' }).expect(403);

      const unchanged = await ctx.app.get(HotelsService).findById(id);
      expect(unchanged?.name).toBe('Nile View');
    });

    it('returns 403 for an admin (admins create hotels, moderators edit them)', async () => {
      const { id } = await hotelWithModerator();
      await patch(adminCookie, id, { name: 'x' }).expect(403);
    });

    it('returns 401 for a guest', async () => {
      const { id } = await hotelWithModerator();
      await ctx
        .http()
        .patch(`/api/hotels/${id}`)
        .send({ name: 'x' })
        .expect(401);
    });

    it('returns 404 for a hotel that does not exist', async () => {
      const { moderator } = await hotelWithModerator();
      await patch(moderator, new Types.ObjectId().toString(), {
        name: 'x',
      }).expect(404);
    });

    it('returns 400 for a malformed id', async () => {
      const { moderator } = await hotelWithModerator();
      await patch(moderator, 'not-an-id', { name: 'x' }).expect(400);
    });

    it.each([
      ['null for a required field', { name: null }, 'name'],
      ['an empty name', { name: '  ' }, 'name'],
      ['star class 6', { starClass: 6 }, 'starClass'],
      ['duplicate amenities', { amenities: ['Spa', 'Spa'] }, 'amenities'],
      [
        'isActive, which only an admin changes',
        { isActive: false },
        'isActive',
      ],
      [
        'countryCode, which comes from the city',
        { countryCode: 'AE' },
        'countryCode',
      ],
      ['photos, which have their own routes', { photos: [] }, 'photos'],
    ])('rejects %s', async (_case, body, field) => {
      const { id, moderator } = await hotelWithModerator();

      const res = await patch(moderator, id, body).expect(400);

      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(
        field,
      );
    });

    it('rejects an unknown city with a field-level detail', async () => {
      const { id, moderator } = await hotelWithModerator();

      const res = await patch(moderator, id, { cityId: 'atlantis' }).expect(
        400,
      );

      expect(res.body.details[0].field).toBe('cityId');
    });

    it('still lets the moderator edit a deactivated hotel (team decision)', async () => {
      const { id, moderator } = await hotelWithModerator();
      await ctx.app.get(HotelsService).setActive(id, false);

      const res = await patch(moderator, id, { name: 'Closed for now' }).expect(
        200,
      );
      expect(res.body.isActive).toBe(false);
    });
  });

  describe('PUT /api/hotels/:id/policies (HTL-09, HTL-10)', () => {
    const validPolicy = {
      checkInTime: '14:00',
      checkOutTime: '12:00',
      cancellationTiers: [
        { daysBefore: 7, refundPercent: 100 },
        { daysBefore: 2, refundPercent: 50 },
        { daysBefore: 0, refundPercent: 12.5 },
      ],
    };
    const put = (cookie: string, id: string, body: object) =>
      ctx
        .http()
        .put(`/api/hotels/${id}/policies`)
        .set('Cookie', cookie)
        .send(body);

    it('saves the times and tiers and returns the policy', async () => {
      const { id, moderator } = await hotelWithModerator();

      const res = await put(moderator, id, validPolicy).expect(200);

      expect(res.body).toEqual(validPolicy);
      const stored = await ctx.app.get(HotelsService).findById(id);
      expect(stored?.policy.checkInTime).toBe('14:00');
      expect(stored?.policy.cancellationTiers).toHaveLength(3);
    });

    it('replaces the whole policy, and an empty tier list is allowed', async () => {
      const { id, moderator } = await hotelWithModerator();
      await put(moderator, id, validPolicy).expect(200);

      const res = await put(moderator, id, {
        checkInTime: '15:30',
        checkOutTime: '11:00',
        cancellationTiers: [],
      }).expect(200);

      expect(res.body).toEqual({
        checkInTime: '15:30',
        checkOutTime: '11:00',
        cancellationTiers: [],
      });
    });

    it('returns 403 for the moderator of another hotel', async () => {
      const { id } = await hotelWithModerator();
      const other = await hotelWithModerator();
      await put(other.moderator, id, validPolicy).expect(403);
    });

    it('returns 403 for an admin and 401 for a guest', async () => {
      const { id } = await hotelWithModerator();
      await put(adminCookie, id, validPolicy).expect(403);
      await ctx
        .http()
        .put(`/api/hotels/${id}/policies`)
        .send(validPolicy)
        .expect(401);
    });

    it.each([
      ['a check-in time of 24:00', { checkInTime: '24:00' }, 'checkInTime'],
      ['a check-out time of 9:00', { checkOutTime: '9:00' }, 'checkOutTime'],
      ['a missing check-in time', { checkInTime: undefined }, 'checkInTime'],
      [
        'a repeated threshold',
        {
          cancellationTiers: [
            { daysBefore: 3, refundPercent: 100 },
            { daysBefore: 3, refundPercent: 50 },
          ],
        },
        'cancellationTiers',
      ],
      [
        'a negative threshold',
        { cancellationTiers: [{ daysBefore: -1, refundPercent: 50 }] },
        'cancellationTiers.0.daysBefore',
      ],
      [
        'a decimal threshold',
        { cancellationTiers: [{ daysBefore: 1.5, refundPercent: 50 }] },
        'cancellationTiers.0.daysBefore',
      ],
      [
        'a refund over 100%',
        { cancellationTiers: [{ daysBefore: 1, refundPercent: 101 }] },
        'cancellationTiers.0.refundPercent',
      ],
      [
        'a negative refund',
        { cancellationTiers: [{ daysBefore: 1, refundPercent: -5 }] },
        'cancellationTiers.0.refundPercent',
      ],
      [
        'a missing tier list',
        { cancellationTiers: undefined },
        'cancellationTiers',
      ],
    ])('rejects %s', async (_case, change, field) => {
      const { id, moderator } = await hotelWithModerator();

      const res = await put(moderator, id, {
        ...validPolicy,
        ...change,
      }).expect(400);

      expect(res.body.details.map((d: { field: string }) => d.field)).toContain(
        field,
      );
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

      const patch = document.paths['/api/hotels/{id}']?.patch;
      expect(patch?.summary).toContain('HTL-01');
      expect(Object.keys(patch?.responses ?? {})).toEqual(
        expect.arrayContaining(['200', '400', '401', '403', '404']),
      );

      const put = document.paths['/api/hotels/{id}/policies']?.put;
      expect(put?.summary).toEqual(expect.stringContaining('HTL-09'));
      expect(put?.summary).toEqual(expect.stringContaining('HTL-10'));
      expect(Object.keys(put?.responses ?? {})).toEqual(
        expect.arrayContaining(['200', '400', '401', '403', '404']),
      );
      expect(document.components?.schemas).toHaveProperty('HotelPolicyDto');
    });
  });
});
