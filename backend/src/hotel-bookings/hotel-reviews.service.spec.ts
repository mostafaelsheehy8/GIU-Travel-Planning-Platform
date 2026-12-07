import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { fakeIntegrationModule } from '../../test/hotel-bookings/fake-integration.module';
import { AuthenticatedUser } from '../auth/decorators';
import { User, UserSchema } from '../users/schemas/user.schema';
import { AccountStatus, ProviderType, Role } from '../users/user.enums';
import { HotelBookingsModule } from './hotel-bookings.module';
import { HOTEL_CATALOG } from './hotel-catalog.port';
import { HotelReviewsService } from './hotel-reviews.service';
import { newReservationReference } from './rules/reference';
import { HotelReservation } from './schemas/hotel-reservation.schema';
import { HotelReview } from './schemas/hotel-review.schema';

// A real database; author names come from Member 1's User model.
describe('HotelReviewsService (HTL-23, HTL-24, GEN-10)', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let service: HotelReviewsService;
  let reservations: Model<HotelReservation>;
  let reviews: Model<HotelReview>;
  let users: Model<User>;

  const hotelId = new Types.ObjectId().toHexString();
  let hotelExists: boolean;
  const catalog = {
    findById: jest.fn(async (id: string) =>
      hotelExists && id === hotelId
        ? { id: hotelId, name: 'Nile View', isActive: true }
        : null,
    ),
    findRooms: jest.fn(async () => []),
    getPolicy: jest.fn(),
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        // Registered here as Member 1's UsersModule does in the real app.
        MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
        fakeIntegrationModule({
          providers: {
            exists: async () => true,
            isActive: async () => true,
            setActive: async () => 'changed',
          },
          notifier: { notify: async () => undefined },
        }),
        HotelBookingsModule,
      ],
    })
      .overrideProvider(HOTEL_CATALOG)
      .useValue(catalog)
      .compile();
    service = moduleRef.get(HotelReviewsService);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    reviews = moduleRef.get(getModelToken(HotelReview.name));
    users = moduleRef.get(getModelToken(User.name));
    await Promise.all([reservations.init(), reviews.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      reservations.deleteMany({}),
      reviews.deleteMany({}),
      users.deleteMany({}),
    ]);
    hotelExists = true;
  });

  let emailCounter = 0;
  /** A real user, returned as the logged-in AuthenticatedUser. */
  const createUser = async (
    overrides: Record<string, unknown> = {},
  ): Promise<AuthenticatedUser> => {
    emailCounter += 1;
    const user = await users.create({
      name: 'Sara Ali',
      email: `reviewer${emailCounter}@test.local`,
      passwordHash: 'not-a-real-hash',
      ...overrides,
    });
    return {
      id: user.id,
      name: user.name,
      role: user.role,
      status: user.status,
    } as AuthenticatedUser;
  };

  /** A reservation of `user` at the hotel, Completed unless told otherwise. */
  const stay = async (
    user: AuthenticatedUser,
    overrides: Record<string, unknown> = {},
  ) =>
    (
      await reservations.create({
        userId: new Types.ObjectId(user.id),
        hotelId: new Types.ObjectId(hotelId),
        hotelName: 'Nile View',
        checkIn: '2026-10-01',
        checkOut: '2026-10-04',
        status: 'Completed',
        reference: newReservationReference(),
        holdExpiresAt: new Date('2026-09-01T10:00:00Z'),
        rooms: [
          {
            roomId: new Types.ObjectId(),
            name: '101',
            type: 'Double',
            beds: 2,
            pricePerNight: 10000,
            adults: 2,
            childAges: [],
          },
          {
            roomId: new Types.ObjectId(),
            name: '102',
            type: 'Double',
            beds: 2,
            pricePerNight: 10000,
            adults: 1,
            childAges: [],
          },
        ],
        totalAmount: 60000,
        policy: {
          checkInTime: null,
          checkOutTime: null,
          cancellationTiers: [],
        },
        ...overrides,
      })
    ).id;

  const failure = async (call: Promise<unknown>) => {
    try {
      await call;
    } catch (error) {
      return error as Error;
    }
    throw new Error('Expected the call to fail');
  };

  describe('posting (HTL-23)', () => {
    it('posts one rating and review for a Completed stay', async () => {
      const user = await createUser();
      const reservationId = await stay(user);

      const review = await service.create(user, reservationId, {
        rating: 4,
        text: 'Great view',
      });

      expect(review).toMatchObject({
        reservationId,
        hotelId,
        author: { id: user.id, name: 'Sara Ali' },
        rating: 4,
        text: 'Great view',
        hidden: false,
      });
    });

    it('allows a rating with no text, and treats blank text as none', async () => {
      const user = await createUser();

      const noText = await service.create(user, await stay(user), {
        rating: 5,
      });
      const blank = await service.create(user, await stay(user), {
        rating: 3,
        text: '   ',
      });

      expect(noText.text).toBeNull();
      expect(blank.text).toBeNull();
    });

    it('allows one review per reservation, however many rooms it has', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      await service.create(user, reservationId, { rating: 4 });

      const error = await failure(
        service.create(user, reservationId, { rating: 5 }),
      );

      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toMatch(/already has a review/);
      expect(await reviews.countDocuments()).toBe(1);
    });

    it.each(['Confirmed', 'Cancelled'])(
      'refuses a %s reservation (409)',
      async (status) => {
        const user = await createUser();
        const reservationId = await stay(user, {
          status,
          checkIn: '2027-01-01',
          checkOut: '2027-01-03',
        });

        const error = await failure(
          service.create(user, reservationId, { rating: 4 }),
        );

        expect(error).toBeInstanceOf(ConflictException);
        expect(error.message).toMatch(/Only a Completed stay/);
      },
    );

    describe('before the daily job has run (HTL-23, Member 5: complete on review)', () => {
      // 2026-11-20 at 00:02 in Cairo: after midnight, before the 00:05 job.
      const NOW = new Date('2026-11-19T22:02:00Z');

      it('accepts a review for a Confirmed stay whose check-out has passed, and completes it', async () => {
        const user = await createUser();
        const reservationId = await stay(user, {
          status: 'Confirmed',
          checkIn: '2026-11-16',
          checkOut: '2026-11-19',
        });

        const review = await service.create(
          user,
          reservationId,
          { rating: 5 },
          NOW,
        );

        expect(review.rating).toBe(5);
        expect(
          (await reservations.findById(reservationId).lean())?.status,
        ).toBe('Completed');
      });

      it.each([
        ['ending today', '2026-11-18', '2026-11-20'],
        ['still in progress', '2026-11-19', '2026-11-22'],
        ['not started', '2026-12-01', '2026-12-03'],
      ])(
        'still refuses a Confirmed stay %s (409), leaving it Confirmed',
        async (_label, checkIn, checkOut) => {
          const user = await createUser();
          const reservationId = await stay(user, {
            status: 'Confirmed',
            checkIn,
            checkOut,
          });

          const error = await failure(
            service.create(user, reservationId, { rating: 4 }, NOW),
          );

          expect(error).toBeInstanceOf(ConflictException);
          expect(
            (await reservations.findById(reservationId).lean())?.status,
          ).toBe('Confirmed');
        },
      );

      it('still refuses a Cancelled stay whose check-out has passed', async () => {
        const user = await createUser();
        const reservationId = await stay(user, {
          status: 'Cancelled',
          checkIn: '2026-11-16',
          checkOut: '2026-11-19',
        });

        await expect(
          service.create(user, reservationId, { rating: 4 }, NOW),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(
          (await reservations.findById(reservationId).lean())?.status,
        ).toBe('Cancelled');
      });

      it('keeps one review per stay when two arrive together', async () => {
        const user = await createUser();
        const reservationId = await stay(user, {
          status: 'Confirmed',
          checkIn: '2026-11-16',
          checkOut: '2026-11-19',
        });

        const results = await Promise.allSettled([
          service.create(user, reservationId, { rating: 5 }, NOW),
          service.create(user, reservationId, { rating: 3 }, NOW),
        ]);

        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect(await reviews.countDocuments({ reservationId })).toBe(1);
      });
    });

    it("refuses another user's reservation (404)", async () => {
      const owner = await createUser();
      const stranger = await createUser();
      const reservationId = await stay(owner);

      await expect(
        service.create(stranger, reservationId, { rating: 4 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses a new review after an admin deleted the old one', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      const { id } = await service.create(user, reservationId, { rating: 1 });
      await service.delete(id);

      const error = await failure(
        service.create(user, reservationId, { rating: 5 }),
      );

      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toMatch(/removed by an admin/);
    });
  });

  describe('reading my review (HTL-23, for the reservation page)', () => {
    it('returns my review with its reservation and the hotel reply', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      const { id } = await service.create(user, reservationId, {
        rating: 4,
        text: 'Great view',
      });
      const moderator = {
        id: new Types.ObjectId().toHexString(),
        role: Role.HOTEL_MODERATOR,
        assignedProvider: { type: ProviderType.HOTEL, id: hotelId },
      } as AuthenticatedUser;
      await service.addReply(moderator, id, { text: 'Thank you!' });

      expect(await service.findOwn(user, reservationId)).toMatchObject({
        id,
        reservationId,
        rating: 4,
        text: 'Great view',
        hidden: false,
        author: { name: 'Sara Ali' },
        reply: { text: 'Thank you!' },
      });
    });

    it('returns a hidden review to its author, marked hidden', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      const { id } = await service.create(user, reservationId, { rating: 2 });
      await service.hide(id);

      expect((await service.findOwn(user, reservationId)).hidden).toBe(true);
    });

    it("is 404 with no review, for another user's, deleted or an invalid id", async () => {
      const user = await createUser();
      const other = await createUser();
      const noReview = await stay(user);
      const reviewed = await stay(user);
      const { id } = await service.create(user, reviewed, { rating: 3 });

      for (const [who, reservationId] of [
        [user, noReview],
        [other, reviewed],
        [user, 'not-an-id'],
      ] as const) {
        await expect(
          service.findOwn(who, reservationId),
        ).rejects.toBeInstanceOf(NotFoundException);
      }

      await service.delete(id);
      await expect(service.findOwn(user, reviewed)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('editing and deleting my review (HTL-23)', () => {
    it('edits the rating and the text, keeping what is left out', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      await service.create(user, reservationId, { rating: 2, text: 'Noisy' });

      const rated = await service.update(user, reservationId, { rating: 4 });
      const retexted = await service.update(user, reservationId, {
        text: 'Quiet after all',
      });

      expect(rated).toMatchObject({ rating: 4, text: 'Noisy' });
      expect(retexted).toMatchObject({ rating: 4, text: 'Quiet after all' });
    });

    it('removes the text when it is edited to blank', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      await service.create(user, reservationId, { rating: 2, text: 'Noisy' });

      expect(
        (await service.update(user, reservationId, { text: '' })).text,
      ).toBeNull();
    });

    it('refuses an edit with nothing to change (400)', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      await service.create(user, reservationId, { rating: 2 });

      await expect(
        service.update(user, reservationId, {}),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses to edit a review an admin has hidden (409)', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      const { id } = await service.create(user, reservationId, { rating: 1 });
      await service.hide(id);

      const error = await failure(
        service.update(user, reservationId, { rating: 5 }),
      );

      expect(error).toBeInstanceOf(ConflictException);
      expect((await reviews.findById(id).lean())?.rating).toBe(1);
    });

    it('deletes my review completely, so I can post a new one', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      await service.create(user, reservationId, { rating: 1 });

      await service.removeOwn(user, reservationId);

      expect(await reviews.countDocuments()).toBe(0);
      await expect(
        service.create(user, reservationId, { rating: 5 }),
      ).resolves.toMatchObject({ rating: 5 });
    });

    it.each(['edit', 'delete'] as const)(
      "cannot %s another user's review (404)",
      async (action) => {
        const owner = await createUser();
        const stranger = await createUser();
        const reservationId = await stay(owner);
        await service.create(owner, reservationId, { rating: 3 });

        const call =
          action === 'edit'
            ? service.update(stranger, reservationId, { rating: 1 })
            : service.removeOwn(stranger, reservationId);

        await expect(call).rejects.toBeInstanceOf(NotFoundException);
        expect((await reviews.findOne().lean())?.rating).toBe(3);
      },
    );
  });

  describe("the hotel's rating and reviews (HTL-24)", () => {
    const review = async (
      rating: number,
      overrides: Record<string, unknown> = {},
    ) => {
      const user = await createUser(overrides);
      return service.create(user, await stay(user), { rating });
    };

    it('averages visible ratings to 1 decimal place', async () => {
      await review(5);
      await review(4);
      await review(4);

      expect(await service.ratingSummary(hotelId)).toEqual({
        averageRating: 4.3,
        ratingCount: 3,
      });
    });

    it('recalculates after an edit, a delete, a hide and an admin delete', async () => {
      const user = await createUser();
      const mine = await stay(user);
      await service.create(user, mine, { rating: 1 });
      const other = await review(5);
      expect((await service.ratingSummary(hotelId)).averageRating).toBe(3);

      await service.update(user, mine, { rating: 3 });
      expect((await service.ratingSummary(hotelId)).averageRating).toBe(4);

      await service.hide(other.id);
      expect(await service.ratingSummary(hotelId)).toEqual({
        averageRating: 3,
        ratingCount: 1,
      });

      await service.removeOwn(user, mine);
      expect(await service.ratingSummary(hotelId)).toEqual({
        averageRating: null,
        ratingCount: 0,
      });

      await service.unhide(other.id);
      await service.delete(other.id);
      expect((await service.ratingSummary(hotelId)).ratingCount).toBe(0);
    });

    it('lists reviews newest first, 10 per page, with the rating summary', async () => {
      for (let i = 0; i < 12; i += 1) await review(4);

      const first = await service.listForHotel(hotelId, 1);
      const second = await service.listForHotel(hotelId, 2);

      expect(first).toMatchObject({
        averageRating: 4,
        ratingCount: 12,
        page: 1,
        pageSize: 10,
        total: 12,
        totalPages: 2,
      });
      expect(second.data).toHaveLength(2);
      const dates = [...first.data, ...second.data].map((r) =>
        r.createdAt.getTime(),
      );
      expect(dates).toEqual([...dates].sort((a, b) => b - a));
    });

    it('shows a deactivated author as "Deleted user", never an email', async () => {
      await review(4, { status: AccountStatus.DEACTIVATED });

      const [shown] = (await service.listForHotel(hotelId, 1)).data;

      expect(shown.author).toEqual({ id: null, name: 'Deleted user' });
      expect(JSON.stringify(shown)).not.toMatch(/@test\.local/);
    });

    it('keeps a suspended author named, and counts their rating', async () => {
      await review(2, { status: AccountStatus.SUSPENDED });

      const page = await service.listForHotel(hotelId, 1);

      expect(page.data[0].author.name).toBe('Sara Ali');
      expect(page.ratingCount).toBe(1);
    });

    describe('hidden reviews (GEN-10)', () => {
      it('are visible only to their author and admins', async () => {
        const author = await createUser();
        const { id } = await service.create(author, await stay(author), {
          rating: 1,
        });
        await review(5);
        await service.hide(id);
        const admin = { id: 'admin', role: Role.ADMIN } as AuthenticatedUser;
        const stranger = await createUser();

        const idsFor = async (viewer?: AuthenticatedUser) =>
          (await service.listForHotel(hotelId, 1, viewer)).data.map(
            (r) => r.id,
          );

        expect(await idsFor()).not.toContain(id);
        expect(await idsFor(stranger)).not.toContain(id);
        expect(await idsFor(author)).toContain(id);
        expect(await idsFor(admin)).toContain(id);
        const [own] = (
          await service.listForHotel(hotelId, 1, author)
        ).data.filter((r) => r.id === id);
        expect(own.hidden).toBe(true);
      });

      it('are not counted, even for the author or an admin', async () => {
        const author = await createUser();
        const { id } = await service.create(author, await stay(author), {
          rating: 1,
        });
        await review(5);
        await service.hide(id);

        const page = await service.listForHotel(hotelId, 1, author);

        expect(page).toMatchObject({ averageRating: 5, ratingCount: 1 });
      });
    });

    it('never lists a review an admin deleted, even to an admin', async () => {
      const { id } = await review(1);
      await service.delete(id);
      const admin = { id: 'admin', role: Role.ADMIN } as AuthenticatedUser;

      expect((await service.listForHotel(hotelId, 1, admin)).total).toBe(0);
    });

    it('returns 404 for an unknown hotel', async () => {
      hotelExists = false;

      await expect(service.listForHotel(hotelId, 1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('gives an empty summary for a hotel with no reviews', async () => {
      expect(await service.listForHotel(hotelId, 1)).toEqual({
        averageRating: null,
        ratingCount: 0,
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });
  });

  describe("Member 8's moderation methods (agreed signatures)", () => {
    const posted = async () => {
      const user = await createUser();
      return (await service.create(user, await stay(user), { rating: 3 })).id;
    };
    const unknownId = new Types.ObjectId().toHexString();

    it('isPublic: true only while a user can see it (GEN-09: hidden ones cannot be reported)', async () => {
      const id = await posted();

      expect(await service.isPublic(id)).toBe(true);
      await service.hide(id);
      expect(await service.isPublic(id)).toBe(false);
      // exists() stays true, so moderation can still unhide or delete it.
      expect(await service.exists(id)).toBe(true);
      await service.unhide(id);
      expect(await service.isPublic(id)).toBe(true);
      await service.delete(id);
      expect(await service.isPublic(id)).toBe(false);
      expect(await service.isPublic(unknownId)).toBe(false);
      expect(await service.isPublic('not-an-id')).toBe(false);
    });

    it('isPublic agrees with the public list for every review', async () => {
      const shown = await posted();
      const hidden = await posted();
      const deleted = await posted();
      await service.hide(hidden);
      await service.delete(deleted);

      const listed = (await service.listForHotel(hotelId, 1)).data.map(
        (r) => r.id,
      );

      for (const id of [shown, hidden, deleted]) {
        expect(await service.isPublic(id)).toBe(listed.includes(id));
      }
    });

    it('exists: true even when hidden, false once deleted or unknown', async () => {
      const id = await posted();

      expect(await service.exists(id)).toBe(true);
      await service.hide(id);
      expect(await service.exists(id)).toBe(true);
      await service.delete(id);
      expect(await service.exists(id)).toBe(false);
      expect(await service.exists(unknownId)).toBe(false);
      expect(await service.exists('not-an-id')).toBe(false);
    });

    it("hide / unhide: 'changed', then 'unchanged'", async () => {
      const id = await posted();

      expect(await service.hide(id)).toBe('changed');
      expect(await service.hide(id)).toBe('unchanged');
      expect(await service.unhide(id)).toBe('changed');
      expect(await service.unhide(id)).toBe('unchanged');
    });

    it("hide / unhide: 'not_found' for unknown, invalid or deleted", async () => {
      const id = await posted();
      await service.delete(id);

      for (const target of [id, unknownId, 'not-an-id']) {
        expect(await service.hide(target)).toBe('not_found');
        expect(await service.unhide(target)).toBe('not_found');
      }
    });

    it('delete: true once, then false; keeps the record', async () => {
      const id = await posted();

      expect(await service.delete(id)).toBe(true);
      expect(await service.delete(id)).toBe(false);
      expect(await service.delete(unknownId)).toBe(false);
      expect(await service.delete('not-an-id')).toBe(false);
      expect((await reviews.findById(id).lean())?.deletedAt).toBeInstanceOf(
        Date,
      );
    });
  });

  describe("the hotel moderator's reply (HTL-26, Bonus)", () => {
    const moderatorOf = (hotel: string) =>
      ({
        id: new Types.ObjectId().toHexString(),
        name: 'Hotel Moderator',
        role: Role.HOTEL_MODERATOR,
        status: AccountStatus.ACTIVE,
        assignedProvider: { type: ProviderType.HOTEL, id: hotel },
      }) as AuthenticatedUser;
    const moderator = moderatorOf(hotelId);
    const otherHotel = moderatorOf(new Types.ObjectId().toHexString());
    const REPLIED = new Date('2026-11-20T09:00:00Z');
    const EDITED = new Date('2026-11-20T10:00:00Z');

    const posted = async () => {
      const user = await createUser();
      return (await service.create(user, await stay(user), { rating: 3 })).id;
    };

    it('adds one reply, shown with the review in the public list', async () => {
      const id = await posted();

      const review = await service.addReply(
        moderator,
        id,
        { text: 'Thank you for staying with us' },
        REPLIED,
      );

      const reply = {
        text: 'Thank you for staying with us',
        createdAt: REPLIED,
        updatedAt: REPLIED,
      };
      expect(review).toMatchObject({ id, author: { name: 'Sara Ali' }, reply });
      const page = await service.listForHotel(hotelId, 1);
      expect(page.data[0].reply).toEqual(reply);
    });

    it('never shows which moderator wrote it', async () => {
      const id = await posted();

      const review = await service.addReply(moderator, id, { text: 'Thanks' });

      expect(review.reply).not.toHaveProperty('moderatorId');
      // Stored for the record, not shown.
      expect((await reviews.findById(id).lean())?.reply?.moderatorId).toEqual(
        new Types.ObjectId(moderator.id),
      );
    });

    it('a review has no reply until a moderator writes one', async () => {
      const id = await posted();

      const page = await service.listForHotel(hotelId, 1);
      expect(page.data.find((r) => r.id === id)?.reply).toBeNull();
    });

    it('allows only one reply per review (409)', async () => {
      const id = await posted();
      await service.addReply(moderator, id, { text: 'First' });

      const second = moderatorOf(hotelId);
      const error = await failure(
        service.addReply(second, id, { text: 'Second' }),
      );
      expect(error).toBeInstanceOf(ConflictException);
    });

    it('lets exactly one of 5 simultaneous replies win', async () => {
      const id = await posted();

      const results = await Promise.allSettled(
        [1, 2, 3, 4, 5].map((n) =>
          service.addReply(moderatorOf(hotelId), id, { text: `Reply ${n}` }),
        ),
      );

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      for (const r of results.filter((r) => r.status === 'rejected')) {
        expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
          ConflictException,
        );
      }
    });

    it('refuses a moderator of another hotel (403) and changes nothing', async () => {
      const id = await posted();

      const error = await failure(
        service.addReply(otherHotel, id, { text: 'Not mine' }),
      );

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((await reviews.findById(id).lean())?.reply).toBeNull();
    });

    it('404 for an unknown or invalid id, before checking the hotel', async () => {
      for (const id of [new Types.ObjectId().toHexString(), 'not-an-id']) {
        expect(
          await failure(service.addReply(otherHotel, id, { text: 'Hi' })),
        ).toBeInstanceOf(NotFoundException);
      }
    });

    it('cannot reply to a hidden or deleted review (404)', async () => {
      const hidden = await posted();
      await service.hide(hidden);
      const deleted = await posted();
      await service.delete(deleted);

      for (const id of [hidden, deleted]) {
        expect(
          await failure(service.addReply(moderator, id, { text: 'Hi' })),
        ).toBeInstanceOf(NotFoundException);
      }
    });

    it('any moderator of the hotel edits the reply; created stays', async () => {
      const id = await posted();
      await service.addReply(moderator, id, { text: 'Thanks' }, REPLIED);

      const colleague = moderatorOf(hotelId);
      const review = await service.updateReply(
        colleague,
        id,
        { text: 'Thanks a lot' },
        EDITED,
      );

      expect(review.reply).toEqual({
        text: 'Thanks a lot',
        createdAt: REPLIED,
        updatedAt: EDITED,
      });
    });

    it('any moderator of the hotel deletes the reply; a new one can follow', async () => {
      const id = await posted();
      await service.addReply(moderator, id, { text: 'Thanks' });

      await service.removeReply(moderatorOf(hotelId), id);
      expect((await reviews.findById(id).lean())?.reply).toBeNull();

      const again = await service.addReply(moderator, id, { text: 'Again' });
      expect(again.reply?.text).toBe('Again');
    });

    it('edit and delete: 404 when there is no reply', async () => {
      const id = await posted();

      expect(
        await failure(service.updateReply(moderator, id, { text: 'Hi' })),
      ).toBeInstanceOf(NotFoundException);
      expect(await failure(service.removeReply(moderator, id))).toBeInstanceOf(
        NotFoundException,
      );
    });

    it('edit and delete: 403 for another hotel, and 404 once hidden', async () => {
      const id = await posted();
      await service.addReply(moderator, id, { text: 'Thanks' });

      expect(
        await failure(service.updateReply(otherHotel, id, { text: 'x' })),
      ).toBeInstanceOf(ForbiddenException);
      expect(await failure(service.removeReply(otherHotel, id))).toBeInstanceOf(
        ForbiddenException,
      );

      await service.hide(id);
      expect(
        await failure(service.updateReply(moderator, id, { text: 'x' })),
      ).toBeInstanceOf(NotFoundException);
      expect(await failure(service.removeReply(moderator, id))).toBeInstanceOf(
        NotFoundException,
      );
    });

    it('the reply stays when the author edits the review, and goes when they delete it', async () => {
      const user = await createUser();
      const reservationId = await stay(user);
      const { id } = await service.create(user, reservationId, { rating: 3 });
      await service.addReply(moderator, id, { text: 'Thanks' });

      const edited = await service.update(user, reservationId, { rating: 5 });
      expect(edited.reply?.text).toBe('Thanks');

      await service.removeOwn(user, reservationId);
      expect(await reviews.findById(id)).toBeNull();
    });

    it('does not change the rating summary', async () => {
      const id = await posted();
      const before = await service.ratingSummary(hotelId);

      await service.addReply(moderator, id, { text: 'Thanks' });

      expect(await service.ratingSummary(hotelId)).toEqual(before);
    });
  });
});
