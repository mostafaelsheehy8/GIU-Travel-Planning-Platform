import { NotImplementedException } from '@nestjs/common';
import { DateTime } from 'luxon';
import { Types } from 'mongoose';
import { todayInPlatformZone } from '../src/common/time';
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

    describe('GET /api/hotels/:id/rooms/:roomId (Milestone 2 room page)', () => {
      const getRoom = (cookie: string, hotelId: string, roomId: string) =>
        ctx
          .http()
          .get(`/api/hotels/${hotelId}/rooms/${roomId}`)
          .set('Cookie', cookie);

      it('returns one room, including an inactive one', async () => {
        const { id, moderator } = await hotelWithModerator();
        const room = await addRoom(moderator, id).expect(201);
        await editRoom(moderator, id, room.body.id, {
          isActive: false,
        }).expect(200);

        const res = await getRoom(moderator, id, room.body.id).expect(200);

        expect(res.body).toMatchObject({
          id: room.body.id,
          hotelId: id,
          ...validRoom,
          isActive: false,
          availability: [],
          blocks: [],
        });
      });

      it('returns 403 for the moderator of another hotel, an admin, and 401 for a guest', async () => {
        const { id, moderator } = await hotelWithModerator();
        const room = await addRoom(moderator, id).expect(201);
        const other = await hotelWithModerator();

        await getRoom(other.moderator, id, room.body.id).expect(403);
        await getRoom(adminCookie, id, room.body.id).expect(403);
        await ctx
          .http()
          .get(`/api/hotels/${id}/rooms/${room.body.id}`)
          .expect(401);
      });

      it("returns 404 for a room of another hotel, even the caller's own, and 400 for a malformed id", async () => {
        const a = await hotelWithModerator();
        const room = await addRoom(a.moderator, a.id).expect(201);
        const b = await hotelWithModerator();

        await getRoom(b.moderator, b.id, room.body.id).expect(404);
        await getRoom(a.moderator, a.id, 'not-an-id').expect(400);
      });

      it('still serves "available" as the public free-rooms route', async () => {
        const { id } = await hotelWithModerator();
        await ctx
          .http()
          .get(`/api/hotels/${id}/rooms/available`)
          .query({ checkIn: '2099-01-01', checkOut: '2099-01-02' })
          .expect(200);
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

  describe('Bookable ranges, blocks, deactivation and deletion (HTL-04, HTL-05, HTL-06)', () => {
    const today = todayInPlatformZone();
    /** Today plus n days, "YYYY-MM-DD". */
    const day = (n: number) =>
      DateTime.fromISO(today, { zone: 'utc' })
        .plus({ days: n })
        .toISODate() as string;
    const inventory = () => ctx.hotelFakes.inventory;

    beforeEach(() => {
      const fake = inventory();
      fake.lockNights.mockClear();
      fake.unlockNights.mockClear();
      fake.findOverlapping.mockClear();
      fake.hasEverBeenReserved.mockClear();
    });

    const newRoom = async () => {
      const hotel = await hotelWithModerator();
      const room = await ctx
        .http()
        .post(`/api/hotels/${hotel.id}/rooms`)
        .set('Cookie', hotel.moderator)
        .send({
          name: '101',
          type: 'Double',
          beds: 2,
          maxOccupancy: 2,
          pricePerNight: 12000,
        })
        .expect(201);
      return { ...hotel, roomId: room.body.id as string };
    };
    const addRange = (
      r: { id: string; roomId: string; moderator: string },
      startDate: string,
      endDate: string,
      cookie = r.moderator,
    ) =>
      ctx
        .http()
        .post(`/api/hotels/${r.id}/rooms/${r.roomId}/availability`)
        .set('Cookie', cookie)
        .send({ startDate, endDate });
    const changeRange = (
      r: { id: string; roomId: string; moderator: string },
      body: object,
      cookie = r.moderator,
    ) =>
      ctx
        .http()
        .patch(`/api/hotels/${r.id}/rooms/${r.roomId}/availability`)
        .set('Cookie', cookie)
        .send(body);
    const editRoom = (
      r: { id: string; roomId: string; moderator: string },
      body: object,
    ) =>
      ctx
        .http()
        .patch(`/api/hotels/${r.id}/rooms/${r.roomId}`)
        .set('Cookie', r.moderator)
        .send(body);
    const deleteRoom = (
      r: { id: string; roomId: string; moderator: string },
      cookie = r.moderator,
    ) =>
      ctx
        .http()
        .delete(`/api/hotels/${r.id}/rooms/${r.roomId}`)
        .set('Cookie', cookie);
    const ranges = (body: {
      availability: { startDate: string; endDate: string }[];
    }) => body.availability.map((a) => [a.startDate, a.endDate]);
    const notIntegrated = () => {
      throw new NotImplementedException(
        'Reservation checks are not integrated yet (Member 5)',
      );
    };

    describe('POST …/availability (HTL-04)', () => {
      it('adds bookable ranges in date order, and adjacent ranges are allowed', async () => {
        const r = await newRoom();
        await addRange(r, day(20), day(30)).expect(201);

        const res = await addRange(r, day(10), day(20)).expect(201);

        expect(ranges(res.body)).toEqual([
          [day(10), day(20)],
          [day(20), day(30)],
        ]);
        expect(res.body.availability[0].id).toEqual(expect.any(String));
        // Adding bookable dates never touches reservations.
        expect(inventory().lockNights).not.toHaveBeenCalled();
      });

      it('returns 409 for a range that overlaps another bookable range', async () => {
        const r = await newRoom();
        await addRange(r, day(10), day(20)).expect(201);

        const res = await addRange(r, day(19), day(25)).expect(409);

        expect(res.body.message).toContain(day(10));
      });

      it('lets only one of two overlapping ranges added at the same time win', async () => {
        const r = await newRoom();

        const results = await Promise.all([
          addRange(r, day(10), day(20)),
          addRange(r, day(15), day(25)),
        ]);

        expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator)
          .expect(200);
        expect(list.body.data[0].availability).toHaveLength(1);
      });

      it.each([
        ['a start in the past', () => [day(-1), day(5)], 'startDate'],
        ['an end equal to the start', () => [day(5), day(5)], 'endDate'],
        ['an end before the start', () => [day(5), day(2)], 'endDate'],
        [
          'a date that does not exist',
          () => ['2027-02-30', '2027-03-05'],
          'startDate',
        ],
        ['a date with a time', () => [`${day(5)}T10:00`, day(9)], 'startDate'],
      ])('rejects %s', async (_case, dates, field) => {
        const r = await newRoom();
        const [startDate, endDate] = dates();

        const res = await addRange(r, startDate, endDate).expect(400);

        expect(
          res.body.details.map((d: { field: string }) => d.field),
        ).toContain(field);
      });

      it('accepts a range starting today', async () => {
        const r = await newRoom();
        await addRange(r, day(0), day(1)).expect(201);
      });

      it('returns 403 for the moderator of another hotel and 404 for a room of another hotel', async () => {
        const r = await newRoom();
        const other = await newRoom();

        await addRange(r, day(1), day(2), other.moderator).expect(403);
        await ctx
          .http()
          .post(`/api/hotels/${other.id}/rooms/${r.roomId}/availability`)
          .set('Cookie', other.moderator)
          .send({ startDate: day(1), endDate: day(2) })
          .expect(404);
      });
    });

    describe('PATCH …/availability, action removeRange (HTL-05)', () => {
      it('splits a range when the middle is removed and releases its temporary locks', async () => {
        const r = await newRoom();
        await addRange(r, day(10), day(20)).expect(201);

        const res = await changeRange(r, {
          action: 'removeRange',
          startDate: day(13),
          endDate: day(15),
        }).expect(200);

        expect(ranges(res.body)).toEqual([
          [day(10), day(13)],
          [day(15), day(20)],
        ]);
        expect(inventory().lockNights).toHaveBeenCalledWith(
          r.roomId,
          day(13),
          day(15),
          expect.objectContaining({ kind: 'MAINTENANCE' }),
        );
        expect(inventory().lockedNights(r.roomId)).toEqual([]);
      });

      it('locks only the nights that were bookable', async () => {
        const r = await newRoom();
        await addRange(r, day(10), day(12)).expect(201);
        await addRange(r, day(20), day(22)).expect(201);

        const res = await changeRange(r, {
          action: 'removeRange',
          startDate: day(11),
          endDate: day(21),
        }).expect(200);

        expect(ranges(res.body)).toEqual([
          [day(10), day(11)],
          [day(21), day(22)],
        ]);
        const locked = inventory().lockNights.mock.calls.map((c) => [
          c[1],
          c[2],
        ]);
        expect(locked).toEqual([
          [day(11), day(12)],
          [day(20), day(21)],
        ]);
      });

      it('changes nothing when none of the nights were bookable', async () => {
        const r = await newRoom();
        await addRange(r, day(10), day(12)).expect(201);

        const res = await changeRange(r, {
          action: 'removeRange',
          startDate: day(30),
          endDate: day(31),
        }).expect(200);

        expect(ranges(res.body)).toEqual([[day(10), day(12)]]);
        expect(inventory().lockNights).not.toHaveBeenCalled();
      });

      it('returns 409 when a reservation holds one of the nights, and keeps the range', async () => {
        const r = await newRoom();
        await addRange(r, day(10), day(20)).expect(201);
        inventory().reserve(r.roomId, day(14), day(16));

        const res = await changeRange(r, {
          action: 'removeRange',
          startDate: day(12),
          endDate: day(18),
        }).expect(409);

        expect(res.body.message).toContain('HTL-REF1');
        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(ranges(list.body.data[0])).toEqual([[day(10), day(20)]]);
        // Only the reservation's own nights are still locked.
        expect(inventory().lockedNights(r.roomId)).toEqual([day(14), day(15)]);
      });

      it('returns 501 and changes nothing while reservation checks are not integrated (Member 5)', async () => {
        const r = await newRoom();
        await addRange(r, day(10), day(20)).expect(201);
        inventory().lockNights.mockImplementationOnce(notIntegrated);

        await changeRange(r, {
          action: 'removeRange',
          startDate: day(12),
          endDate: day(14),
        }).expect(501);

        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(ranges(list.body.data[0])).toEqual([[day(10), day(20)]]);
      });
    });

    describe('PATCH …/availability, action block (HTL-06)', () => {
      it('stores the block and locks its nights for the block', async () => {
        const r = await newRoom();

        const res = await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(8),
        }).expect(200);

        expect(res.body.blocks).toEqual([
          { id: expect.any(String), startDate: day(5), endDate: day(8) },
        ]);
        expect(inventory().lockNights).toHaveBeenCalledWith(
          r.roomId,
          day(5),
          day(8),
          { kind: 'BLOCK', blockId: res.body.blocks[0].id },
        );
        expect(inventory().lockedNights(r.roomId)).toEqual([
          day(5),
          day(6),
          day(7),
        ]);
      });

      it('returns 409 when a reservation holds one of the nights, and stores nothing', async () => {
        const r = await newRoom();
        inventory().reserve(r.roomId, day(6), day(7));

        const res = await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(8),
        }).expect(409);

        expect(res.body.message).toContain('HTL-REF1');
        expect(inventory().lockedNights(r.roomId)).toEqual([day(6)]);
      });

      it('returns 409 for a block that overlaps another block', async () => {
        const r = await newRoom();
        await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(8),
        }).expect(200);

        const res = await changeRange(r, {
          action: 'block',
          startDate: day(7),
          endDate: day(9),
        }).expect(409);

        expect(res.body.message).toContain('already blocked');
      });

      it('accepts a block of exactly 365 nights (audit #13)', async () => {
        const r = await newRoom();

        const res = await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(5 + 365),
        }).expect(200);

        expect(res.body.blocks).toHaveLength(1);
      });

      it('rejects a block longer than 365 nights on endDate, and locks nothing (audit #13)', async () => {
        const r = await newRoom();

        const res = await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(5 + 366),
        }).expect(400);

        expect(res.body.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              field: 'endDate',
              messages: [expect.stringContaining('at most 365 nights')],
            }),
          ]),
        );
        expect(inventory().lockNights).not.toHaveBeenCalled();
        expect(inventory().lockedNights(r.roomId)).toEqual([]);
      });

      it('does not limit removeRange (the limit is for blocks only)', async () => {
        const r = await newRoom();

        await changeRange(r, {
          action: 'removeRange',
          startDate: day(5),
          endDate: day(5 + 366),
        }).expect(200);
      });

      it('returns 501 while reservation checks are not integrated (Member 5)', async () => {
        const r = await newRoom();
        inventory().lockNights.mockImplementationOnce(notIntegrated);

        await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(8),
        }).expect(501);
      });

      it.each([
        ['an unknown action', { action: 'delete' }, 'action'],
        ['a missing action', { action: undefined }, 'action'],
        ['a start in the past', { startDate: day(-2) }, 'startDate'],
      ])('rejects %s', async (_case, change, field) => {
        const r = await newRoom();

        const res = await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(8),
          ...change,
        }).expect(400);

        expect(
          res.body.details.map((d: { field: string }) => d.field),
        ).toContain(field);
      });
    });

    describe('PATCH /api/hotels/:id/rooms/:roomId with isActive false (HTL-06)', () => {
      it('deactivates a room with no reservations from today on', async () => {
        const r = await newRoom();

        const res = await editRoom(r, { isActive: false }).expect(200);

        expect(res.body.isActive).toBe(false);
        expect(inventory().findOverlapping).toHaveBeenCalledWith(
          [r.roomId],
          today,
        );
      });

      it('returns 409, keeps the room active and saves no other field when a reservation is found', async () => {
        const r = await newRoom();
        inventory().findOverlapping.mockResolvedValueOnce([
          {
            roomId: r.roomId,
            reservationId: 'res-9',
            reference: 'HTL-REF9',
            status: 'Confirmed',
            checkIn: day(3),
            checkOut: day(5),
          },
        ]);

        const res = await editRoom(r, {
          isActive: false,
          pricePerNight: 1,
        }).expect(409);

        expect(res.body.message).toContain('HTL-REF9');
        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(list.body.data[0]).toMatchObject({
          isActive: true,
          pricePerNight: 12000,
        });
      });

      it('keeps the room active when the check returns 501 (Member 5)', async () => {
        const r = await newRoom();
        inventory().findOverlapping.mockImplementationOnce(notIntegrated);

        await editRoom(r, { isActive: false }).expect(501);

        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(list.body.data[0].isActive).toBe(true);
      });

      it('reactivates a deactivated room without a reservation check', async () => {
        const r = await newRoom();
        await editRoom(r, { isActive: false }).expect(200);
        inventory().findOverlapping.mockClear();

        const res = await editRoom(r, { isActive: true }).expect(200);

        expect(res.body.isActive).toBe(true);
        expect(inventory().findOverlapping).not.toHaveBeenCalled();
      });

      it('rejects a non-boolean isActive', async () => {
        const r = await newRoom();

        const res = await editRoom(r, { isActive: 'no' }).expect(400);

        expect(res.body.details[0].field).toBe('isActive');
      });
    });

    describe('PATCH …/availability, action unblock', () => {
      const blockNights = async (
        r: { id: string; roomId: string; moderator: string },
        from: number,
        to: number,
      ) => {
        const res = await changeRange(r, {
          action: 'block',
          startDate: day(from),
          endDate: day(to),
        }).expect(200);
        return res.body.blocks.find(
          (b: { startDate: string }) => b.startDate === day(from),
        ).id as string;
      };

      it('removes the block and frees its nights, leaving other blocks alone', async () => {
        const r = await newRoom();
        const first = await blockNights(r, 5, 7);
        await blockNights(r, 10, 11);

        const res = await changeRange(r, {
          action: 'unblock',
          blockId: first,
        }).expect(200);

        expect(res.body.blocks.map((b: { id: string }) => b.id)).not.toContain(
          first,
        );
        expect(res.body.blocks).toHaveLength(1);
        expect(inventory().lockedNights(r.roomId)).toEqual([day(10)]);
        // The nights can be blocked again now.
        await blockNights(r, 5, 7);
      });

      it('returns 404 for a block that is not in this room', async () => {
        const r = await newRoom();
        const other = await newRoom();
        const otherBlock = await blockNights(other, 5, 6);

        await changeRange(r, { action: 'unblock', blockId: otherBlock }).expect(
          404,
        );
        // The other room's block is untouched.
        expect(inventory().lockedNights(other.roomId)).toEqual([day(5)]);
      });

      it('rejects a missing or malformed blockId, and does not need dates', async () => {
        const r = await newRoom();

        const missing = await changeRange(r, { action: 'unblock' }).expect(400);
        expect(missing.body.details[0].field).toBe('blockId');

        const malformed = await changeRange(r, {
          action: 'unblock',
          blockId: 'not-an-id',
        }).expect(400);
        expect(malformed.body.details[0].field).toBe('blockId');
      });

      it('still requires dates for block and removeRange', async () => {
        const r = await newRoom();

        const res = await changeRange(r, { action: 'block' }).expect(400);

        const fields = res.body.details.map((d: { field: string }) => d.field);
        expect(fields).toEqual(
          expect.arrayContaining(['startDate', 'endDate']),
        );
      });
    });

    describe('DELETE /api/hotels/:id/rooms/:roomId (HTL-06)', () => {
      it('deletes a room that was never reserved and releases its block locks', async () => {
        const r = await newRoom();
        await changeRange(r, {
          action: 'block',
          startDate: day(5),
          endDate: day(7),
        }).expect(200);

        await deleteRoom(r).expect(204);

        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(list.body.total).toBe(0);
        expect(inventory().lockedNights(r.roomId)).toEqual([]);
      });

      it('returns 409 and keeps the room active when it has ever been reserved', async () => {
        const r = await newRoom();
        inventory().hasEverBeenReserved.mockResolvedValueOnce(true);

        const res = await deleteRoom(r).expect(409);

        expect(res.body.message).toContain('Deactivate it instead');
        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(list.body.data[0].isActive).toBe(true);
      });

      it('keeps a deactivated room inactive when the delete is refused', async () => {
        const r = await newRoom();
        await editRoom(r, { isActive: false }).expect(200);
        inventory().hasEverBeenReserved.mockResolvedValueOnce(true);

        await deleteRoom(r).expect(409);

        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(list.body.data[0].isActive).toBe(false);
      });

      it('returns 501 and keeps the room while the check is not integrated (Member 5)', async () => {
        const r = await newRoom();
        inventory().hasEverBeenReserved.mockImplementationOnce(notIntegrated);

        await deleteRoom(r).expect(501);

        const list = await ctx
          .http()
          .get(`/api/hotels/${r.id}/rooms`)
          .set('Cookie', r.moderator);
        expect(list.body.data[0].isActive).toBe(true);
      });

      it('returns 403 for the moderator of another hotel, and 404 for an unknown room', async () => {
        const r = await newRoom();
        const other = await newRoom();

        await deleteRoom(r, other.moderator).expect(403);
        await ctx
          .http()
          .delete(
            `/api/hotels/${r.id}/rooms/${new Types.ObjectId().toString()}`,
          )
          .set('Cookie', r.moderator)
          .expect(404);
      });
    });

    describe('GET /api/hotels/:id/availability (HTL-08)', () => {
      const grid = (
        cookie: string,
        hotelId: string,
        from: string,
        to: string,
        extra = '',
      ) =>
        ctx
          .http()
          .get(
            `/api/hotels/${hotelId}/availability?from=${from}&to=${to}${extra}`,
          )
          .set('Cookie', cookie);
      const statusesOf = (room: { nights: { status: string }[] }) =>
        room.nights.map((n) => n.status);

      it('shows Available, Booked with reference, Blocked and Not bookable per night', async () => {
        const r = await newRoom();
        await addRange(r, day(1), day(6)).expect(201);
        const blocked = await changeRange(r, {
          action: 'block',
          startDate: day(4),
          endDate: day(5),
        }).expect(200);
        inventory().findOverlapping.mockResolvedValueOnce([
          {
            roomId: r.roomId,
            reservationId: 'res-1',
            reference: 'HTL-GRID1',
            status: 'Confirmed',
            checkIn: day(2),
            checkOut: day(3),
          },
          {
            roomId: r.roomId,
            reservationId: 'res-2',
            reference: null,
            status: 'Pending Payment',
            checkIn: day(3),
            checkOut: day(4),
          },
        ]);

        const res = await grid(r.moderator, r.id, day(0), day(7)).expect(200);

        expect(res.body).toMatchObject({
          from: day(0),
          to: day(7),
          page: 1,
          pageSize: 10,
          total: 1,
          totalPages: 1,
        });
        const [room] = res.body.data;
        expect(room).toMatchObject({
          roomId: r.roomId,
          name: '101',
          type: 'Double',
          isActive: true,
        });
        expect(statusesOf(room)).toEqual([
          'Not bookable',
          'Available',
          'Booked',
          'Booked',
          'Blocked',
          'Available',
          'Not bookable',
        ]);
        expect(room.nights[2]).toEqual({
          date: day(2),
          status: 'Booked',
          reference: 'HTL-GRID1',
          reservationStatus: 'Confirmed',
        });
        expect(room.nights[3]).toEqual({
          date: day(3),
          status: 'Booked',
          reference: null,
          reservationStatus: 'Pending Payment',
        });
        expect(room.nights[4]).toEqual({
          date: day(4),
          status: 'Blocked',
          blockId: blocked.body.blocks[0].id,
        });
        expect(inventory().findOverlapping).toHaveBeenCalledWith(
          [r.roomId],
          day(0),
          day(7),
        );
      });

      it('includes inactive rooms, flagged with isActive false', async () => {
        const r = await newRoom();
        await editRoom(r, { isActive: false }).expect(200);

        const res = await grid(r.moderator, r.id, day(0), day(1)).expect(200);

        expect(res.body.data[0].isActive).toBe(false);
      });

      it('pages the rooms, 10 per page, and looks up reservations once per page', async () => {
        const r = await newRoom();
        for (let i = 2; i <= 12; i++) {
          await ctx
            .http()
            .post(`/api/hotels/${r.id}/rooms`)
            .set('Cookie', r.moderator)
            .send({
              name: `${100 + i}`,
              type: 'Single',
              beds: 1,
              maxOccupancy: 1,
              pricePerNight: 5000,
            })
            .expect(201);
        }
        inventory().findOverlapping.mockClear();

        const second = await grid(
          r.moderator,
          r.id,
          day(0),
          day(1),
          '&page=2',
        ).expect(200);

        expect(second.body).toMatchObject({
          page: 2,
          total: 12,
          totalPages: 2,
        });
        expect(second.body.data.map((x: { name: string }) => x.name)).toEqual([
          '111',
          '112',
        ]);
        expect(inventory().findOverlapping).toHaveBeenCalledTimes(1);
        expect(inventory().findOverlapping.mock.calls[0][0]).toHaveLength(2);
      });

      it('returns an empty page without a reservation lookup for a hotel with no rooms', async () => {
        const { id, moderator } = await hotelWithModerator();

        const res = await grid(moderator, id, day(0), day(1)).expect(200);

        expect(res.body.data).toEqual([]);
        expect(inventory().findOverlapping).not.toHaveBeenCalled();
      });

      it('accepts exactly 92 nights and past dates', async () => {
        const r = await newRoom();

        const res = await grid(r.moderator, r.id, day(-30), day(62)).expect(
          200,
        );

        expect(res.body.data[0].nights).toHaveLength(92);
      });

      it.each([
        ['93 nights', () => [day(0), day(93)], 'to'],
        ['to equal to from', () => [day(5), day(5)], 'to'],
        ['to before from', () => [day(5), day(1)], 'to'],
        ['a missing from', () => ['', day(1)], 'from'],
        [
          'a date that does not exist',
          () => ['2027-02-30', '2027-03-02'],
          'from',
        ],
      ])('rejects %s', async (_case, dates, field) => {
        const r = await newRoom();
        const [from, to] = dates();

        const res = await grid(r.moderator, r.id, from, to).expect(400);

        expect(
          res.body.details.map((d: { field: string }) => d.field),
        ).toContain(field);
      });

      it('returns 403 for the moderator of another hotel and 401 for a guest', async () => {
        const r = await newRoom();
        const other = await newRoom();

        await grid(other.moderator, r.id, day(0), day(1)).expect(403);
        await ctx
          .http()
          .get(`/api/hotels/${r.id}/availability?from=${day(0)}&to=${day(1)}`)
          .expect(401);
      });

      it('returns 501 while reservation checks are not integrated (Member 5)', async () => {
        const r = await newRoom();
        inventory().findOverlapping.mockImplementationOnce(notIntegrated);

        await grid(r.moderator, r.id, day(0), day(1)).expect(501);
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
      // No 501 since Member 6's city lookup is integrated.
      expect(Object.keys(post?.responses ?? {}).sort()).toEqual([
        '201',
        '400',
        '401',
        '403',
      ]);
      expect(document.components?.schemas).toHaveProperty('CreateHotelDto');
      expect(document.components?.schemas).toHaveProperty('HotelResponseDto');

      const patch = document.paths['/api/hotels/{id}']?.patch;
      expect(patch?.summary).toContain('HTL-01');
      expect(Object.keys(patch?.responses ?? {}).sort()).toEqual([
        '200',
        '400',
        '401',
        '403',
        '404',
      ]);

      const put = document.paths['/api/hotels/{id}/policies']?.put;
      expect(put?.summary).toEqual(expect.stringContaining('HTL-09'));
      expect(put?.summary).toEqual(expect.stringContaining('HTL-10'));
      expect(Object.keys(put?.responses ?? {})).toEqual(
        expect.arrayContaining(['200', '400', '401', '403', '404']),
      );
      expect(document.components?.schemas).toHaveProperty(
        'HotelPolicyInputDto',
      );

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

      expect(
        Object.keys(
          document.paths['/api/hotels/{id}/rooms/{roomId}']?.delete
            ?.responses ?? {},
        ),
      ).toEqual(['204', '400', '401', '403', '404', '409']);
      const availability =
        document.paths['/api/hotels/{id}/rooms/{roomId}/availability'];
      expect(availability?.post?.summary).toContain('HTL-04');
      expect(availability?.patch?.summary).toEqual(
        expect.stringContaining('HTL-06'),
      );
      // No 501 since Member 5's reservation inventory is integrated.
      expect(Object.keys(availability?.patch?.responses ?? {}).sort()).toEqual([
        '200',
        '400',
        '401',
        '403',
        '404',
        '409',
      ]);
      expect(document.components?.schemas).toHaveProperty(
        'UpdateAvailabilityDto',
      );

      const status = document.paths['/api/hotels/{id}/availability']?.get;
      expect(status?.summary).toContain('HTL-08');
      expect(status?.description).toContain('92 nights');
      expect(Object.keys(status?.responses ?? {}).sort()).toEqual([
        '200',
        '400',
        '401',
        '403',
        '404',
      ]);
      expect(document.components?.schemas).toHaveProperty('RoomStatusPageDto');
    });
  });
});
