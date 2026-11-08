import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AirlinesService } from '../src/flights/airlines.service';
import { REFERENCE_DATA } from '../src/flights/flights.ports';
import { NOTIFIER } from '../src/integration/payment.ports';
import { NotificationsService } from '../src/notifications/notifications.service';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { loginAdmin, login, registerUser } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
  uniqueAirlineCode,
} from './flights/context';

const objectId = () => new Types.ObjectId().toString();
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('Airlines (FLT-01, FLT-08, FLT-09)', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;
  let userCookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    adminCookie = await loginAdmin(ctx);
    const { email } = await registerUser(ctx);
    userCookie = await login(ctx, email);
  });
  afterAll(() => ctx.close());
  beforeEach(() => jest.clearAllMocks());

  /** An airline and a logged-in moderator assigned to it. */
  async function ownAirline(body: Record<string, unknown> = {}) {
    const airline = await createAirline(ctx, adminCookie, body);
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);
    return { airline, cookie };
  }
  const getAirline = (id: string) => ctx.http().get(`/api/airlines/${id}`);

  describe('POST /api/airlines', () => {
    const post = (cookie: string, body: Record<string, unknown>) =>
      ctx.http().post('/api/airlines').set('Cookie', cookie).send(body);

    it('lets an admin create an airline, active and with no policies', async () => {
      const code = uniqueAirlineCode();

      const res = await post(adminCookie, { name: ' EgyptAir ', code }).expect(
        201,
      );

      expect(res.body).toEqual({
        id: expect.any(String),
        name: 'EgyptAir',
        code,
        logoUrl: null,
        isActive: true,
        baggagePolicy: null,
        cancellationTiers: [],
      });
    });

    it('accepts an optional baggage policy, shown in USD cents', async () => {
      const res = await post(adminCookie, {
        name: 'Bag Air',
        code: uniqueAirlineCode(),
        baggagePolicy: { extraBagPrice: 2500, maxExtraBagsPerPassenger: 2 },
      }).expect(201);

      expect(res.body.baggagePolicy).toEqual({
        extraBagPrice: 2500,
        maxExtraBagsPerPassenger: 2,
        currency: 'USD',
      });
    });

    it('rejects guests (401) and non-admins (403)', async () => {
      const body = { name: 'X', code: uniqueAirlineCode() };
      const { cookie: moderatorCookie } = await ownAirline();

      await ctx.http().post('/api/airlines').send(body).expect(401);
      await post(userCookie, body).expect(403);
      await post(moderatorCookie, body).expect(403);
    });

    it.each(['M', 'MSRX', 'ms', 'M-', ' MS', 12])(
      'rejects the code %p with a field error',
      async (code) => {
        const res = await post(adminCookie, { name: 'X', code }).expect(400);

        expect(res.body).toMatchObject({
          statusCode: 400,
          message: 'Validation failed',
          details: [expect.objectContaining({ field: 'code' })],
        });
      },
    );

    it.each([
      ['a blank name', { name: '   ' }, 'name'],
      ['a missing name', { name: undefined }, 'name'],
      [
        'an extra-bag price of 0',
        { baggagePolicy: { extraBagPrice: 0, maxExtraBagsPerPassenger: 1 } },
        'baggagePolicy.extraBagPrice',
      ],
      [
        'a negative maximum',
        { baggagePolicy: { extraBagPrice: 100, maxExtraBagsPerPassenger: -1 } },
        'baggagePolicy.maxExtraBagsPerPassenger',
      ],
      ['an unknown field', { isActive: false }, 'isActive'],
      ['tiers on creation', { cancellationTiers: [] }, 'cancellationTiers'],
    ])('rejects %s', async (_label, overrides, field) => {
      const res = await post(adminCookie, {
        name: 'X',
        code: uniqueAirlineCode(),
        ...overrides,
      }).expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field })]),
      );
    });

    it('rejects a duplicate code with 409', async () => {
      const { code } = await createAirline(ctx, adminCookie);

      const res = await post(adminCookie, { name: 'Copy', code }).expect(409);

      expect(res.body).toEqual({
        statusCode: 409,
        message: 'Airline code is already in use',
        error: 'Conflict',
      });
    });
  });

  describe('GET /api/airlines/:id', () => {
    it('is open to guests and includes isActive', async () => {
      const airline = await createAirline(ctx, adminCookie, { name: 'Open' });

      const res = await getAirline(airline.id).expect(200);

      expect(res.body).toMatchObject({ id: airline.id, isActive: true });
    });

    it('still returns a deactivated airline, with isActive false', async () => {
      const airline = await createAirline(ctx, adminCookie);
      await ctx.app.get(AirlinesService).setActive(airline.id, false);

      const res = await getAirline(airline.id).expect(200);

      expect(res.body.isActive).toBe(false);
    });

    it('returns 404 for an unknown id and 400 for a malformed one', async () => {
      await getAirline(objectId()).expect(404);
      await getAirline('not-an-id').expect(400);
    });
  });

  describe('PATCH /api/airlines/:id', () => {
    const patch = (cookie: string, id: string) =>
      ctx.http().patch(`/api/airlines/${id}`).set('Cookie', cookie);

    it("lets the moderator edit their own airline's name and code", async () => {
      const { airline, cookie } = await ownAirline();
      const code = uniqueAirlineCode();

      const res = await patch(cookie, airline.id)
        .send({ name: 'Renamed Air', code })
        .expect(200);

      expect(res.body).toMatchObject({ name: 'Renamed Air', code });
      expect((await getAirline(airline.id)).body.name).toBe('Renamed Air');
    });

    it('accepts multipart text fields without a file', async () => {
      const { airline, cookie } = await ownAirline();

      await patch(cookie, airline.id).field('name', 'Form Air').expect(200);

      expect((await getAirline(airline.id)).body.name).toBe('Form Air');
      expect(ctx.flightFakes.uploads.save).not.toHaveBeenCalled();
    });

    it("rejects another airline's moderator (403) and changes nothing", async () => {
      const target = await createAirline(ctx, adminCookie, { name: 'Target' });
      const { cookie: otherCookie } = await ownAirline();

      const res = await patch(otherCookie, target.id)
        .send({ name: 'Hijacked' })
        .expect(403);

      expect(res.body.message).toBe('You do not manage this provider');
      expect((await getAirline(target.id)).body.name).toBe('Target');
    });

    it('answers 403, not 404, for an airline the moderator does not manage', async () => {
      const { cookie } = await ownAirline();

      await patch(cookie, objectId()).send({ name: 'X' }).expect(403);
    });

    it('rejects guests, users, admins and hotel moderators', async () => {
      const airline = await createAirline(ctx, adminCookie);
      const hotelCookie = await createModeratorCookie(
        ctx,
        adminCookie,
        airline.id,
        'HOTEL_MODERATOR',
      );

      await ctx
        .http()
        .patch(`/api/airlines/${airline.id}`)
        .send({ name: 'X' })
        .expect(401);
      for (const cookie of [userCookie, adminCookie, hotelCookie]) {
        await patch(cookie, airline.id).send({ name: 'X' }).expect(403);
      }
    });

    it('lets the moderator of a deactivated airline still edit it (D3)', async () => {
      const { airline, cookie } = await ownAirline();
      await ctx.app.get(AirlinesService).setActive(airline.id, false);

      const res = await patch(cookie, airline.id)
        .send({ name: 'Still Mine' })
        .expect(200);

      expect(res.body).toMatchObject({ name: 'Still Mine', isActive: false });
    });

    it('returns 404 when the assigned airline does not exist', async () => {
      const missingId = objectId();
      const cookie = await createModeratorCookie(ctx, adminCookie, missingId);

      await patch(cookie, missingId).send({ name: 'X' }).expect(404);
    });

    it('rejects a code already used by another airline (409)', async () => {
      const other = await createAirline(ctx, adminCookie);
      const { airline, cookie } = await ownAirline();

      await patch(cookie, airline.id).send({ code: other.code }).expect(409);
    });

    it("keeps the airline's own code without a conflict", async () => {
      const { airline, cookie } = await ownAirline();

      await patch(cookie, airline.id).send({ code: airline.code }).expect(200);
    });

    it.each([
      ['an invalid code', { code: 'toolong' }, 'code'],
      ['a null name', { name: null }, 'name'],
      ['a blank name', { name: ' ' }, 'name'],
      ['isActive', { isActive: false }, 'isActive'],
      ['a logoUrl', { logoUrl: 'http://evil.example/x.png' }, 'logoUrl'],
    ])('rejects %s', async (_label, body, field) => {
      const { airline, cookie } = await ownAirline();

      const res = await patch(cookie, airline.id).send(body).expect(400);

      expect(res.body.details).toEqual([expect.objectContaining({ field })]);
    });

    describe('logo (GEN-08)', () => {
      it("passes the file to Member 6's uploads and stores the URL", async () => {
        const { airline, cookie } = await ownAirline();

        const res = await patch(cookie, airline.id)
          .attach('logo', PNG, {
            filename: 'logo.png',
            contentType: 'image/png',
          })
          .expect(200);

        expect(res.body.logoUrl).toBe('/uploads/airline-logo-1.png');
        expect(ctx.flightFakes.uploads.save).toHaveBeenCalledWith(
          expect.objectContaining({
            originalname: 'logo.png',
            mimetype: 'image/png',
            size: PNG.length,
            buffer: PNG,
          }),
          { ownerType: 'airline', ownerId: airline.id, max: 1 },
        );
      });

      it('replaces the old logo with the new one', async () => {
        const { airline, cookie } = await ownAirline();
        ctx.flightFakes.uploads.save
          .mockResolvedValueOnce({ id: 'u1', url: '/uploads/first.png' })
          .mockResolvedValueOnce({ id: 'u2', url: '/uploads/second.png' });
        const upload = () =>
          patch(cookie, airline.id).attach('logo', PNG, 'logo.png').expect(200);

        await upload();
        await upload();

        expect((await getAirline(airline.id)).body.logoUrl).toBe(
          '/uploads/second.png',
        );
      });

      it('saves the name and the logo together', async () => {
        const { airline, cookie } = await ownAirline();

        await patch(cookie, airline.id)
          .field('name', 'Logo Air')
          .attach('logo', PNG, 'logo.png')
          .expect(200);

        expect((await getAirline(airline.id)).body).toMatchObject({
          name: 'Logo Air',
          logoUrl: '/uploads/airline-logo-1.png',
        });
      });

      it('passes on a rejected file and changes nothing', async () => {
        const { airline, cookie } = await ownAirline({ name: 'Unchanged' });
        ctx.flightFakes.uploads.save.mockRejectedValueOnce(
          new BadRequestException('Only JPG or PNG images up to 5 MB'),
        );

        const res = await patch(cookie, airline.id)
          .field('name', 'Should Not Save')
          .attach('logo', Buffer.from('GIF89a'), 'logo.gif')
          .expect(400);

        expect(res.body.message).toBe('Only JPG or PNG images up to 5 MB');
        expect((await getAirline(airline.id)).body).toMatchObject({
          name: 'Unchanged',
          logoUrl: null,
        });
      });

      it('does not upload when a text field is invalid', async () => {
        const { airline, cookie } = await ownAirline();

        await patch(cookie, airline.id)
          .field('code', 'bad!')
          .attach('logo', PNG, 'logo.png')
          .expect(400);

        expect(ctx.flightFakes.uploads.save).not.toHaveBeenCalled();
      });

      it("does not upload for another airline's moderator", async () => {
        const target = await createAirline(ctx, adminCookie);
        const { cookie } = await ownAirline();

        await patch(cookie, target.id)
          .attach('logo', PNG, 'logo.png')
          .expect(403);

        expect(ctx.flightFakes.uploads.save).not.toHaveBeenCalled();
      });
    });
  });

  describe('PUT /api/airlines/:id/baggage-policy (FLT-08)', () => {
    const put = (cookie: string, id: string, body: unknown) =>
      ctx
        .http()
        .put(`/api/airlines/${id}/baggage-policy`)
        .set('Cookie', cookie)
        .send(body as object);

    it('sets the policy and replaces it later', async () => {
      const { airline, cookie } = await ownAirline();

      await put(cookie, airline.id, {
        extraBagPrice: 3000,
        maxExtraBagsPerPassenger: 3,
      }).expect(200);
      const res = await put(cookie, airline.id, {
        extraBagPrice: 4500,
        maxExtraBagsPerPassenger: 1,
      }).expect(200);

      expect(res.body.baggagePolicy).toEqual({
        extraBagPrice: 4500,
        maxExtraBagsPerPassenger: 1,
        currency: 'USD',
      });
      expect((await getAirline(airline.id)).body.baggagePolicy).toEqual(
        res.body.baggagePolicy,
      );
    });

    it('allows a maximum of 0 extra bags and a price of 1 cent', async () => {
      const { airline, cookie } = await ownAirline();

      const res = await put(cookie, airline.id, {
        extraBagPrice: 1,
        maxExtraBagsPerPassenger: 0,
      }).expect(200);

      expect(res.body.baggagePolicy.maxExtraBagsPerPassenger).toBe(0);
    });

    it.each([
      [
        'price 0',
        { extraBagPrice: 0, maxExtraBagsPerPassenger: 1 },
        'extraBagPrice',
      ],
      [
        'a negative price',
        { extraBagPrice: -100, maxExtraBagsPerPassenger: 1 },
        'extraBagPrice',
      ],
      [
        'a fractional price',
        { extraBagPrice: 10.5, maxExtraBagsPerPassenger: 1 },
        'extraBagPrice',
      ],
      [
        'a text price',
        { extraBagPrice: '100', maxExtraBagsPerPassenger: 1 },
        'extraBagPrice',
      ],
      [
        'a negative maximum',
        { extraBagPrice: 100, maxExtraBagsPerPassenger: -1 },
        'maxExtraBagsPerPassenger',
      ],
      [
        'a fractional maximum',
        { extraBagPrice: 100, maxExtraBagsPerPassenger: 1.5 },
        'maxExtraBagsPerPassenger',
      ],
      ['a missing maximum', { extraBagPrice: 100 }, 'maxExtraBagsPerPassenger'],
    ])('rejects %s', async (_label, body, field) => {
      const { airline, cookie } = await ownAirline();

      const res = await put(cookie, airline.id, body).expect(400);

      expect(res.body.details).toEqual([expect.objectContaining({ field })]);
      expect((await getAirline(airline.id)).body.baggagePolicy).toBeNull();
    });

    it("rejects another airline's moderator, users and guests", async () => {
      const target = await createAirline(ctx, adminCookie);
      const { cookie } = await ownAirline();
      const body = { extraBagPrice: 100, maxExtraBagsPerPassenger: 1 };

      await put(cookie, target.id, body).expect(403);
      await put(userCookie, target.id, body).expect(403);
      await ctx
        .http()
        .put(`/api/airlines/${target.id}/baggage-policy`)
        .send(body)
        .expect(401);
    });
  });

  describe('PUT /api/airlines/:id/cancellation-policy (FLT-09)', () => {
    const put = (cookie: string, id: string, body: unknown) =>
      ctx
        .http()
        .put(`/api/airlines/${id}/cancellation-policy`)
        .set('Cookie', cookie)
        .send(body as object);

    it('replaces the tiers and returns them lowest threshold first', async () => {
      const { airline, cookie } = await ownAirline();
      await put(cookie, airline.id, {
        tiers: [{ daysBeforeDeparture: 1, refundPercent: 5 }],
      }).expect(200);

      const res = await put(cookie, airline.id, {
        tiers: [
          { daysBeforeDeparture: 30, refundPercent: 100 },
          { daysBeforeDeparture: 0, refundPercent: 0 },
          { daysBeforeDeparture: 7, refundPercent: 37.5 },
        ],
      }).expect(200);

      const expected = [
        { daysBeforeDeparture: 0, refundPercent: 0 },
        { daysBeforeDeparture: 7, refundPercent: 37.5 },
        { daysBeforeDeparture: 30, refundPercent: 100 },
      ];
      expect(res.body.cancellationTiers).toEqual(expected);
      expect((await getAirline(airline.id)).body.cancellationTiers).toEqual(
        expected,
      );
    });

    it('allows an empty list, so every cancellation gets 0%', async () => {
      const { airline, cookie } = await ownAirline();
      await put(cookie, airline.id, {
        tiers: [{ daysBeforeDeparture: 0, refundPercent: 50 }],
      }).expect(200);

      const res = await put(cookie, airline.id, { tiers: [] }).expect(200);

      expect(res.body.cancellationTiers).toEqual([]);
    });

    it('rejects duplicate thresholds and keeps the old tiers', async () => {
      const { airline, cookie } = await ownAirline();
      const before = [{ daysBeforeDeparture: 3, refundPercent: 20 }];
      await put(cookie, airline.id, { tiers: before }).expect(200);

      const res = await put(cookie, airline.id, {
        tiers: [
          { daysBeforeDeparture: 7, refundPercent: 50 },
          { daysBeforeDeparture: 7, refundPercent: 80 },
        ],
      }).expect(400);

      expect(res.body.details).toEqual([
        {
          field: 'tiers',
          messages: [
            'Each daysBeforeDeparture threshold can be used only once',
          ],
        },
      ]);
      expect((await getAirline(airline.id)).body.cancellationTiers).toEqual(
        before,
      );
    });

    it.each([
      [
        'a refund of -1',
        { daysBeforeDeparture: 1, refundPercent: -1 },
        'tiers.0.refundPercent',
      ],
      [
        'a refund of 101',
        { daysBeforeDeparture: 1, refundPercent: 101 },
        'tiers.0.refundPercent',
      ],
      [
        'a text refund',
        { daysBeforeDeparture: 1, refundPercent: '50' },
        'tiers.0.refundPercent',
      ],
      [
        '-1 days',
        { daysBeforeDeparture: -1, refundPercent: 50 },
        'tiers.0.daysBeforeDeparture',
      ],
      [
        '1.5 days',
        { daysBeforeDeparture: 1.5, refundPercent: 50 },
        'tiers.0.daysBeforeDeparture',
      ],
      [
        'a missing threshold',
        { refundPercent: 50 },
        'tiers.0.daysBeforeDeparture',
      ],
      [
        'an unknown tier field',
        { daysBeforeDeparture: 1, refundPercent: 50, fee: 5 },
        'tiers.0.fee',
      ],
    ])('rejects %s', async (_label, tier, field) => {
      const { airline, cookie } = await ownAirline();

      const res = await put(cookie, airline.id, { tiers: [tier] }).expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ field })]),
      );
    });

    it.each([
      ['a missing tiers list', {}],
      ['tiers that are not a list', { tiers: { daysBeforeDeparture: 1 } }],
      ['a null tier', { tiers: [null] }],
    ])('rejects %s', async (_label, body) => {
      const { airline, cookie } = await ownAirline();

      await put(cookie, airline.id, body).expect(400);
    });

    it('accepts the boundary values 0 days, 0% and 100%', async () => {
      const { airline, cookie } = await ownAirline();

      await put(cookie, airline.id, {
        tiers: [
          { daysBeforeDeparture: 0, refundPercent: 0 },
          { daysBeforeDeparture: 365, refundPercent: 100 },
        ],
      }).expect(200);
    });

    it("rejects another airline's moderator, users and guests", async () => {
      const target = await createAirline(ctx, adminCookie);
      const { cookie } = await ownAirline();
      const body = { tiers: [] };

      await put(cookie, target.id, body).expect(403);
      await put(userCookie, target.id, body).expect(403);
      await ctx
        .http()
        .put(`/api/airlines/${target.id}/cancellation-policy`)
        .send(body)
        .expect(401);
    });
  });
});

describe('Flights ports with the agreed stubs (before other modules merge)', () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext({ useFlightFakes: false });
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(() => ctx.close());

  it("uses Member 6's real ReferenceDataService and NotificationsService", () => {
    expect(ctx.app.get(REFERENCE_DATA)).toBe(ctx.app.get(ReferenceDataService));
    expect(ctx.app.get(NOTIFIER)).toBe(ctx.app.get(NotificationsService));
  });

  it('a logo upload fails with 501 and saves nothing', async () => {
    const airline = await createAirline(ctx, adminCookie, { name: 'Before' });
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);

    await ctx
      .http()
      .patch(`/api/airlines/${airline.id}`)
      .set('Cookie', cookie)
      .field('name', 'After')
      .attach('logo', PNG, 'logo.png')
      .expect(501);

    const res = await ctx.http().get(`/api/airlines/${airline.id}`);
    expect(res.body).toMatchObject({ name: 'Before', logoUrl: null });
  });

  it('editing without a logo still works', async () => {
    const airline = await createAirline(ctx, adminCookie);
    const cookie = await createModeratorCookie(ctx, adminCookie, airline.id);

    await ctx
      .http()
      .patch(`/api/airlines/${airline.id}`)
      .set('Cookie', cookie)
      .send({ name: 'No Logo Air' })
      .expect(200);
  });
});
