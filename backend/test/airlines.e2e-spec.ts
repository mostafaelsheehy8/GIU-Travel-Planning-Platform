import { existsSync, readdirSync } from 'fs';
import { Types } from 'mongoose';
import { join } from 'path';
import { AirlinesService } from '../src/flights/airlines.service';
import { REFERENCE_DATA, UPLOADS } from '../src/flights/flights.ports';
import { NOTIFIER } from '../src/integration/payment.ports';
import { NotificationsService } from '../src/notifications/notifications.service';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';
import { MAX_IMAGE_BYTES } from '../src/uploads/uploads.constants';
import { UploadsService } from '../src/uploads/uploads.service';
import { loginAdmin, login, registerUser } from './helpers';
import {
  createAirline,
  createFlightsTestContext,
  createModeratorCookie,
  FlightsTestContext,
  uniqueAirlineCode,
} from './flights/context';

const objectId = () => new Types.ObjectId().toString();
// The smallest buffers Member 6's upload service accepts as PNG and JPG.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const GIF = Buffer.from('GIF89a');
const png = { filename: 'logo.png', contentType: 'image/png' };
const jpeg = { filename: 'logo.jpg', contentType: 'image/jpeg' };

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
        currency: 'EGP',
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

      expect((await getAirline(airline.id)).body).toMatchObject({
        name: 'Form Air',
        logoUrl: null,
      });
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

    // Member 6's real UploadsService, writing to the context's temporary
    // UPLOAD_DIR. Logos go to <UPLOAD_DIR>/airline-logos.
    describe('logo (GEN-08)', () => {
      const logoFiles = (): string[] => {
        const folder = join(ctx.uploadDir, 'airline-logos');
        return existsSync(folder) ? readdirSync(folder).sort() : [];
      };
      const fileOf = (url: string) =>
        join(ctx.uploadDir, 'airline-logos', url.split('/').pop()!);
      const uploadLogo = (cookie: string, id: string) =>
        patch(cookie, id).attach('logo', PNG, png).expect(200);

      it.each([
        ['PNG', PNG, png, 'png'],
        ['JPG', JPG, jpeg, 'jpg'],
      ])(
        'stores a %s logo and returns its URL as logoUrl',
        async (_label, buffer, file, ext) => {
          const { airline, cookie } = await ownAirline();

          const res = await patch(cookie, airline.id)
            .attach('logo', buffer, file)
            .expect(200);

          const url = res.body.logoUrl as string;
          expect(url).toMatch(
            new RegExp(`^/uploads/airline-logos/[0-9a-f-]{36}\\.${ext}$`),
          );
          expect(existsSync(fileOf(url))).toBe(true);
          expect((await getAirline(airline.id)).body.logoUrl).toBe(url);
          // GEN-08: served by URL, outside /api and without login.
          await ctx.http().get(url).expect(200);
        },
      );

      it('replaces the old logo with the new one and deletes the old file', async () => {
        const { airline, cookie } = await ownAirline();

        const first = (await uploadLogo(cookie, airline.id)).body
          .logoUrl as string;
        const second = (await uploadLogo(cookie, airline.id)).body
          .logoUrl as string;

        expect(second).not.toBe(first);
        expect((await getAirline(airline.id)).body.logoUrl).toBe(second);
        expect(existsSync(fileOf(first))).toBe(false);
        expect(existsSync(fileOf(second))).toBe(true);
        await ctx.http().get(first).expect(404);
        await ctx.http().get(second).expect(200);
      });

      it('saves the name and the logo together', async () => {
        const { airline, cookie } = await ownAirline();

        const res = await patch(cookie, airline.id)
          .field('name', 'Logo Air')
          .attach('logo', PNG, png)
          .expect(200);

        expect((await getAirline(airline.id)).body).toMatchObject({
          name: 'Logo Air',
          logoUrl: res.body.logoUrl,
        });
      });

      it.each([
        ['a GIF', GIF, { filename: 'logo.gif', contentType: 'image/gif' }],
        ['GIF bytes sent as image/png', GIF, png],
      ])(
        'rejects %s with 415 and changes nothing',
        async (_label, buffer, file) => {
          const { airline, cookie } = await ownAirline({ name: 'Unchanged' });
          const before = logoFiles();

          await patch(cookie, airline.id)
            .field('name', 'Should Not Save')
            .attach('logo', buffer, file)
            .expect(415);

          expect((await getAirline(airline.id)).body).toMatchObject({
            name: 'Unchanged',
            logoUrl: null,
          });
          expect(logoFiles()).toEqual(before);
        },
      );

      it('rejects a file over 5 MB with 413 and changes nothing', async () => {
        const { airline, cookie } = await ownAirline({ name: 'Unchanged' });
        const before = logoFiles();
        const tooBig = Buffer.concat([
          PNG,
          Buffer.alloc(MAX_IMAGE_BYTES + 1 - PNG.length),
        ]);

        await patch(cookie, airline.id)
          .field('name', 'Should Not Save')
          .attach('logo', tooBig, png)
          .expect(413);

        expect((await getAirline(airline.id)).body).toMatchObject({
          name: 'Unchanged',
          logoUrl: null,
        });
        expect(logoFiles()).toEqual(before);
      });

      it('rejects two logo files with 400', async () => {
        const { airline, cookie } = await ownAirline();
        const before = logoFiles();

        await patch(cookie, airline.id)
          .attach('logo', PNG, png)
          .attach('logo', PNG, png)
          .expect(400);

        expect((await getAirline(airline.id)).body.logoUrl).toBeNull();
        expect(logoFiles()).toEqual(before);
      });

      it('keeps the old logo when the save fails (409) and deletes the new file', async () => {
        const other = await createAirline(ctx, adminCookie);
        const { airline, cookie } = await ownAirline();
        const old = (await uploadLogo(cookie, airline.id)).body
          .logoUrl as string;
        const before = logoFiles();

        await patch(cookie, airline.id)
          .field('code', other.code)
          .attach('logo', PNG, png)
          .expect(409);

        expect((await getAirline(airline.id)).body).toMatchObject({
          code: airline.code,
          logoUrl: old,
        });
        expect(logoFiles()).toEqual(before);
        expect(existsSync(fileOf(old))).toBe(true);
      });

      it('writes no file when a text field is invalid', async () => {
        const { airline, cookie } = await ownAirline();
        const before = logoFiles();

        await patch(cookie, airline.id)
          .field('code', 'bad!')
          .attach('logo', PNG, png)
          .expect(400);

        expect(logoFiles()).toEqual(before);
      });

      it("writes no file for another airline's moderator", async () => {
        const target = await createAirline(ctx, adminCookie);
        const { cookie } = await ownAirline();
        const before = logoFiles();

        await patch(cookie, target.id).attach('logo', PNG, png).expect(403);

        expect(logoFiles()).toEqual(before);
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
        currency: 'EGP',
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

describe("Flights ports bound to the owners' real services", () => {
  let ctx: FlightsTestContext;
  let adminCookie: string;

  beforeAll(async () => {
    ctx = await createFlightsTestContext({ useFlightFakes: false });
    adminCookie = await loginAdmin(ctx);
  });
  afterAll(() => ctx.close());

  it("uses Member 6's real ReferenceDataService, NotificationsService and UploadsService", () => {
    expect(ctx.app.get(REFERENCE_DATA)).toBe(ctx.app.get(ReferenceDataService));
    expect(ctx.app.get(NOTIFIER)).toBe(ctx.app.get(NotificationsService));
    expect(ctx.app.get(UPLOADS)).toBe(ctx.app.get(UploadsService));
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
