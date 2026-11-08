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

  describe('Rooms (HTL-03, HTL-05)', () => {
    const validRoom = {
      name: '101',
      type: 'Double',
      beds: 2,
      maxOccupancy: 3,
      pricePerNight: 12000,
    };
    const addRoom = (
      cookie: string,
      hotelId: string,
      body: object = validRoom,
    ) =>
      ctx
        .http()
        .post(`/api/hotels/${hotelId}/rooms`)
        .set('Cookie', cookie)
        .send(body);
    const editRoom = (
      cookie: string,
      hotelId: string,
      roomId: string,
      body: object,
    ) =>
      ctx
        .http()
        .patch(`/api/hotels/${hotelId}/rooms/${roomId}`)
        .set('Cookie', cookie)
        .send(body);
    const listRooms = (cookie: string, hotelId: string, query = '') =>
      ctx
        .http()
        .get(`/api/hotels/${hotelId}/rooms${query}`)
        .set('Cookie', cookie);

    describe('POST /api/hotels/:id/rooms', () => {
      it('adds an active room with no bookable dates yet', async () => {
        const { id, moderator } = await hotelWithModerator();

        const res = await addRoom(moderator, id).expect(201);

        expect(res.body).toMatchObject({
          hotelId: id,
          ...validRoom,
          isActive: true,
          availability: [],
          blocks: [],
        });
        expect(Types.ObjectId.isValid(res.body.id)).toBe(true);
      });

      it('returns 409 for a name already used in the hotel, ignoring case', async () => {
        const { id, moderator } = await hotelWithModerator();
        await addRoom(moderator, id, {
          ...validRoom,
          name: 'Sea Suite',
        }).expect(201);

        const res = await addRoom(moderator, id, {
          ...validRoom,
          name: ' sea SUITE ',
        }).expect(409);
        expect(res.body).toMatchObject({ statusCode: 409, error: 'Conflict' });
      });

      it('allows the same name in another hotel', async () => {
        const a = await hotelWithModerator();
        const b = await hotelWithModerator();

        await addRoom(a.moderator, a.id).expect(201);
        await addRoom(b.moderator, b.id).expect(201);
      });

      it('returns 403 for the moderator of another hotel, and adds nothing', async () => {
        const { id, moderator } = await hotelWithModerator();
        const other = await hotelWithModerator();

        await addRoom(other.moderator, id).expect(403);

        const list = await listRooms(moderator, id).expect(200);
        expect(list.body.total).toBe(0);
      });

      it('returns 403 for an admin and 401 for a guest', async () => {
        const { id } = await hotelWithModerator();
        await addRoom(adminCookie, id).expect(403);
        await ctx
          .http()
          .post(`/api/hotels/${id}/rooms`)
          .send(validRoom)
          .expect(401);
      });

      it('returns 404 for a hotel that does not exist', async () => {
        const { moderator } = await hotelWithModerator();
        await addRoom(moderator, new Types.ObjectId().toString()).expect(404);
      });

      it.each([
        ['a blank name', { name: ' ' }, 'name'],
        ['a missing type', { type: undefined }, 'type'],
        ['0 beds', { beds: 0 }, 'beds'],
        ['a decimal number of beds', { beds: 1.5 }, 'beds'],
        ['a maximum occupancy of 0', { maxOccupancy: 0 }, 'maxOccupancy'],
        ['a price of 0', { pricePerNight: 0 }, 'pricePerNight'],
        [
          'a price in decimal dollars',
          { pricePerNight: 120.5 },
          'pricePerNight',
        ],
        [
          'isActive, which is set in its own step',
          { isActive: false },
          'isActive',
        ],
        [
          'bookable dates, which have their own route',
          { availability: [] },
          'availability',
        ],
      ])('rejects %s', async (_case, change, field) => {
        const { id, moderator } = await hotelWithModerator();

        const res = await addRoom(moderator, id, {
          ...validRoom,
          ...change,
        }).expect(400);

        expect(
          res.body.details.map((d: { field: string }) => d.field),
        ).toContain(field);
      });
    });

    describe('GET /api/hotels/:id/rooms', () => {
      it("lists only this hotel's rooms, sorted by name, 10 per page", async () => {
        const { id, moderator } = await hotelWithModerator();
        const other = await hotelWithModerator();
        await addRoom(other.moderator, other.id, { ...validRoom, name: '000' });
        const names = Array.from(
          { length: 12 },
          (_, i) => `R${String(i + 1).padStart(2, '0')}`,
        ).reverse();
        for (const name of names) {
          await addRoom(moderator, id, { ...validRoom, name }).expect(201);
        }

        const first = await listRooms(moderator, id).expect(200);
        expect(first.body).toMatchObject({
          page: 1,
          pageSize: 10,
          total: 12,
          totalPages: 2,
        });
        expect(first.body.data).toHaveLength(10);
        expect(first.body.data[0].name).toBe('R01');

        const second = await listRooms(moderator, id, '?page=2').expect(200);
        expect(second.body.data.map((r: { name: string }) => r.name)).toEqual([
          'R11',
          'R12',
        ]);
      });

      it('returns an empty page for a hotel with no rooms', async () => {
        const { id, moderator } = await hotelWithModerator();

        const res = await listRooms(moderator, id).expect(200);

        expect(res.body).toEqual({
          data: [],
          page: 1,
          pageSize: 10,
          total: 0,
          totalPages: 0,
        });
      });

      it('returns 403 for the moderator of another hotel', async () => {
        const { id } = await hotelWithModerator();
        const other = await hotelWithModerator();
        await listRooms(other.moderator, id).expect(403);
      });

      it('returns 400 for page 0', async () => {
        const { id, moderator } = await hotelWithModerator();
        await listRooms(moderator, id, '?page=0').expect(400);
      });
    });

    describe('PATCH /api/hotels/:id/rooms/:roomId', () => {
      const roomOf = async () => {
        const hotel = await hotelWithModerator();
        const room = await addRoom(hotel.moderator, hotel.id).expect(201);
        return { ...hotel, roomId: room.body.id as string };
      };

      it('changes beds, occupancy and price and leaves the rest', async () => {
        const { id, moderator, roomId } = await roomOf();

        const res = await editRoom(moderator, id, roomId, {
          beds: 1,
          maxOccupancy: 1,
          pricePerNight: 9900,
        }).expect(200);

        expect(res.body).toMatchObject({
          id: roomId,
          name: '101',
          type: 'Double',
          beds: 1,
          maxOccupancy: 1,
          pricePerNight: 9900,
        });
      });

      it('returns 403 for the moderator of another hotel', async () => {
        const { id, roomId } = await roomOf();
        const other = await hotelWithModerator();
        await editRoom(other.moderator, id, roomId, { beds: 1 }).expect(403);
      });

      it("returns 404 when the room belongs to another hotel, even the caller's own", async () => {
        const a = await roomOf();
        const b = await hotelWithModerator();

        // b's moderator names their own hotel but a's room.
        await editRoom(b.moderator, b.id, a.roomId, { beds: 1 }).expect(404);
      });

      it('returns 404 for an unknown room and 400 for a malformed room id', async () => {
        const { id, moderator } = await roomOf();
        await editRoom(moderator, id, new Types.ObjectId().toString(), {
          beds: 1,
        }).expect(404);
        await editRoom(moderator, id, 'not-an-id', { beds: 1 }).expect(400);
      });

      it.each([
        ['null', { beds: null }, 'beds'],
        ['0 occupancy', { maxOccupancy: 0 }, 'maxOccupancy'],
        ['a price of 0', { pricePerNight: 0 }, 'pricePerNight'],
        ['a new name, which cannot change', { name: '102' }, 'name'],
        ['a new type, which cannot change', { type: 'Suite' }, 'type'],
      ])('rejects %s', async (_case, body, field) => {
        const { id, moderator, roomId } = await roomOf();

        const res = await editRoom(moderator, id, roomId, body).expect(400);

        expect(
          res.body.details.map((d: { field: string }) => d.field),
        ).toContain(field);
      });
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

      const rooms = document.paths['/api/hotels/{id}/rooms'];
      expect(rooms?.get?.summary).toContain('HTL-03');
      expect(rooms?.post?.summary).toContain('HTL-03');
      expect(Object.keys(rooms?.post?.responses ?? {})).toEqual(
        expect.arrayContaining(['201', '400', '401', '403', '404', '409']),
      );
      const room = document.paths['/api/hotels/{id}/rooms/{roomId}']?.patch;
      expect(room?.summary).toContain('HTL-05');
      expect(Object.keys(room?.responses ?? {})).toEqual(
        expect.arrayContaining(['200', '400', '401', '403', '404']),
      );
      expect(document.components?.schemas).toHaveProperty('RoomsPageDto');
    });
  });
});
