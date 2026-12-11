import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import {
  CombinedAdminBookings,
  CombinedBookingActivity,
} from '../integration/booking-sources.adapter';
import { BOOKING_STATUSES } from '../integration/integration.ports';
import {
  HotelAdminBookingsSource,
  HotelBookingActivitySource,
} from './booking-sources';
import { todayInPlatformZone } from '../common/time';
import { historyGroup } from './rules/grouping';
import { newReservationReference } from './rules/reference';
import {
  HotelReservation,
  HotelReservationSchema,
} from './schemas/hotel-reservation.schema';

// A real database. 2026-11-11 at 10:00 in Cairo.
const NOW = new Date('2026-11-11T08:00:00Z');

describe('Hotel booking sources for Member 1 (ACC-12, ACC-17)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let activity: HotelBookingActivitySource;
  let admin: HotelAdminBookingsSource;
  let reservations: Model<HotelReservation>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: HotelReservation.name, schema: HotelReservationSchema },
        ]),
      ],
      providers: [HotelBookingActivitySource, HotelAdminBookingsSource],
    }).compile();
    activity = moduleRef.get(HotelBookingActivitySource);
    admin = moduleRef.get(HotelAdminBookingsSource);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
    await reservations.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() => reservations.deleteMany({}));

  const userId = new Types.ObjectId();
  const hotelId = new Types.ObjectId();

  const reserve = (overrides: Record<string, unknown> = {}) => {
    const status = (overrides.status as string) ?? 'Confirmed';
    return reservations.create({
      userId,
      hotelId,
      hotelName: 'Nile View',
      checkIn: '2026-12-01',
      checkOut: '2026-12-04',
      status,
      reference: ['Pending Payment', 'Expired'].includes(status)
        ? null
        : newReservationReference(),
      holdExpiresAt: new Date('2026-11-01T10:00:00Z'),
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
      ],
      totalAmount: 30000,
      policy: { checkInTime: null, checkOutTime: null, cancellationTiers: [] },
      ...overrides,
    });
  };

  describe('hasLiveHolds (ACC-12, 2026-11-20)', () => {
    const live = () => activity.hasLiveHolds(userId.toHexString(), NOW);

    it('is true for a Pending Payment hold that has not expired', async () => {
      await reserve({
        status: 'Pending Payment',
        holdExpiresAt: new Date(NOW.getTime() + 5 * 60_000),
      });
      expect(await live()).toBe(true);
    });

    it('is false once the hold has expired, or for other statuses', async () => {
      await reserve({
        status: 'Pending Payment',
        holdExpiresAt: new Date(NOW.getTime() - 1),
      });
      await reserve({
        status: 'Confirmed',
        holdExpiresAt: new Date(NOW.getTime() + 5 * 60_000),
      });
      expect(await live()).toBe(false);
      expect(await activity.hasLiveHolds('not-an-id', NOW)).toBe(false);
    });
  });

  describe('hasUpcomingConfirmedBookings (ACC-12)', () => {
    const upcoming = () =>
      activity.hasUpcomingConfirmedBookings(userId.toHexString(), NOW);

    it('is true for a Confirmed stay starting later', async () => {
      await reserve();

      expect(await upcoming()).toBe(true);
    });

    it('is true for a Confirmed stay starting today (Cairo date)', async () => {
      await reserve({ checkIn: '2026-11-11', checkOut: '2026-11-13' });

      expect(await upcoming()).toBe(true);
    });

    it('is true for a stay in progress, including on its check-out day (Member 1)', async () => {
      await reserve({ checkIn: '2026-11-10', checkOut: '2026-11-13' });
      expect(await upcoming()).toBe(true);

      await reservations.deleteMany({});
      await reserve({ checkIn: '2026-11-08', checkOut: '2026-11-11' });
      expect(await upcoming()).toBe(true);
    });

    it('is false once the stay has ended (check-out yesterday)', async () => {
      await reserve({ checkIn: '2026-11-07', checkOut: '2026-11-10' });

      expect(await upcoming()).toBe(false);
    });

    it('matches the HTL-20 Upcoming group for Confirmed stays', async () => {
      const cases = [
        { checkIn: '2026-12-01', checkOut: '2026-12-04' },
        { checkIn: '2026-11-10', checkOut: '2026-11-13' },
        { checkIn: '2026-11-08', checkOut: '2026-11-11' },
        { checkIn: '2026-11-07', checkOut: '2026-11-10' },
      ];
      for (const dates of cases) {
        await reservations.deleteMany({});
        const r = await reserve(dates);
        const inUpcoming =
          historyGroup(r, todayInPlatformZone(NOW), NOW) === 'Upcoming';

        expect(await upcoming()).toBe(inUpcoming);
      }
    });

    it.each(['Pending Payment', 'Completed', 'Expired', 'Cancelled'])(
      'is false for a future %s reservation',
      async (status) => {
        await reserve({ status });

        expect(await upcoming()).toBe(false);
      },
    );

    it("is false for another user's reservation, or an invalid id", async () => {
      await reserve({ userId: new Types.ObjectId() });

      expect(await upcoming()).toBe(false);
      expect(
        await activity.hasUpcomingConfirmedBookings('not-an-id', NOW),
      ).toBe(false);
    });

    it("works inside Member 1's CombinedBookingActivity", async () => {
      await reserve();
      const noFlights = { hasUpcomingConfirmedBookings: async () => false };
      const combined = new CombinedBookingActivity([
        noFlights,
        {
          hasUpcomingConfirmedBookings: (id) =>
            activity.hasUpcomingConfirmedBookings(id, NOW),
        },
      ]);

      expect(
        await combined.hasUpcomingConfirmedBookings(userId.toHexString()),
      ).toBe(true);
    });
  });

  describe('list (ACC-17)', () => {
    const list = (overrides: Record<string, unknown> = {}) =>
      admin.list({ page: 1, pageSize: 10, ...overrides });

    it('returns one row per reservation in the agreed shape', async () => {
      const r = await reserve();

      expect(await list()).toEqual({
        rows: [
          {
            id: r.id,
            reference: r.reference,
            type: 'hotel',
            user: { id: userId.toHexString(), name: '' },
            provider: { id: hotelId.toHexString(), name: '' },
            dates: {
              start: new Date('2026-12-01'),
              end: new Date('2026-12-04'),
            },
            amount: { value: 30000, currency: 'EGP' },
            status: 'Confirmed',
          },
        ],
        total: 1,
      });
    });

    it('lists every status, with reference null until Confirmed', async () => {
      for (const status of BOOKING_STATUSES) await reserve({ status });

      const { rows, total } = await list();

      expect(total).toBe(5);
      expect(rows.map((r) => r.status).sort()).toEqual(
        [...BOOKING_STATUSES].sort(),
      );
      for (const row of rows) {
        if (['Pending Payment', 'Expired'].includes(row.status)) {
          expect(row.reference).toBeNull();
        }
      }
    });

    it('filters by status', async () => {
      await reserve();
      await reserve({ status: 'Cancelled' });

      const { rows, total } = await list({ status: 'Cancelled' });

      expect(total).toBe(1);
      expect(rows[0].status).toBe('Cancelled');
    });

    it('filters by an inclusive from/to on the start date, ignoring type', async () => {
      await reserve({ checkIn: '2026-11-30', checkOut: '2026-12-02' });
      await reserve({ checkIn: '2026-12-01', checkOut: '2026-12-03' });
      await reserve({ checkIn: '2026-12-05', checkOut: '2026-12-07' });
      await reserve({ checkIn: '2026-12-06', checkOut: '2026-12-08' });

      const { rows } = await list({
        type: 'flight',
        from: new Date('2026-12-01'),
        to: new Date('2026-12-05'),
      });

      expect(rows.map((r) => r.dates.start.toISOString().slice(0, 10))).toEqual(
        ['2026-12-05', '2026-12-01'],
      );
    });

    it('sorts by start date newest first, then id, and returns the full total', async () => {
      const a = await reserve({ checkIn: '2026-12-01' });
      const b = await reserve({ checkIn: '2026-12-01' });
      const c = await reserve({
        checkIn: '2026-12-09',
        checkOut: '2026-12-10',
      });

      const { rows } = await list();

      expect(rows.map((r) => r.id)).toEqual([c.id, ...[a.id, b.id].sort()]);
    });

    it('pages with the given page and page size', async () => {
      for (let day = 1; day <= 7; day += 1) {
        await reserve({
          checkIn: `2027-01-0${day}`,
          checkOut: `2027-01-0${day + 1}`,
        });
      }

      const second = await list({ page: 2, pageSize: 3 });

      expect(second.total).toBe(7);
      expect(
        second.rows.map((r) => r.dates.start.toISOString().slice(0, 10)),
      ).toEqual(['2027-01-04', '2027-01-03', '2027-01-02']);
    });

    it("merges correctly inside Member 1's CombinedAdminBookings", async () => {
      await reserve({ checkIn: '2026-12-01', checkOut: '2026-12-02' });
      await reserve({ checkIn: '2026-12-10', checkOut: '2026-12-11' });
      const flight = {
        id: 'f1',
        reference: 'FLT-AAAAAA',
        type: 'flight' as const,
        user: { id: 'u', name: '' },
        provider: { id: 'a', name: '' },
        dates: { start: new Date('2026-12-05T08:00:00Z') },
        amount: { value: 5000, currency: 'EGP' },
        status: 'Confirmed' as const,
      };
      const combined = new CombinedAdminBookings({
        flight: { list: async () => ({ rows: [flight], total: 1 }) },
        hotel: admin,
      });

      const page = await combined.list({ page: 1, pageSize: 10 });

      expect(page.total).toBe(3);
      expect(page.rows.map((r) => r.type)).toEqual([
        'hotel',
        'flight',
        'hotel',
      ]);
    });
  });
});
