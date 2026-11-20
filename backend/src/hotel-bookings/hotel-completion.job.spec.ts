import { Logger } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { SchedulerRegistry, ScheduleModule } from '@nestjs/schedule';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { COMPLETION_CRON, HotelCompletionJob } from './hotel-completion.job';
import { newReservationReference } from './rules/reference';
import {
  HotelReservation,
  HotelReservationSchema,
} from './schemas/hotel-reservation.schema';

describe('HotelCompletionJob (HTL-23, GEN-11)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let job: HotelCompletionJob;
  let reservations: Model<HotelReservation>;

  // 2026-11-08 at 10:00 in Cairo.
  const NOW = new Date('2026-11-08T08:00:00Z');

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: HotelReservation.name, schema: HotelReservationSchema },
        ]),
        ScheduleModule.forRoot(),
      ],
      providers: [HotelCompletionJob],
    }).compile();
    // init() registers the @Cron job, so its schedule can be checked.
    await moduleRef.init();
    job = moduleRef.get(HotelCompletionJob);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await reservations.deleteMany({});
    jest.restoreAllMocks();
  });

  const reserve = (overrides: Record<string, unknown> = {}) =>
    reservations.create({
      userId: new Types.ObjectId(),
      hotelId: new Types.ObjectId(),
      hotelName: 'Nile View',
      checkIn: '2026-11-01',
      checkOut: '2026-11-07',
      status: 'Confirmed',
      // References are unique, so each test reservation gets its own.
      reference: newReservationReference(),
      holdExpiresAt: new Date('2026-10-01T10:00:00Z'),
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
      totalAmount: 60000,
      policy: { checkInTime: null, checkOutTime: null, cancellationTiers: [] },
      ...overrides,
    });

  const statusOf = async (id: string) =>
    (await reservations.findById(id).lean())?.status;

  it('completes a stay the day after its check-out date', async () => {
    const ended = await reserve({ checkOut: '2026-11-07' });

    expect(await job.completeEndedStays(NOW)).toBe(1);
    expect(await statusOf(ended.id)).toBe('Completed');
  });

  it('keeps a stay Confirmed on its check-out day and before', async () => {
    const today = await reserve({
      checkIn: '2026-11-05',
      checkOut: '2026-11-08',
    });
    const later = await reserve({
      checkIn: '2026-11-06',
      checkOut: '2026-11-10',
    });

    expect(await job.completeEndedStays(NOW)).toBe(0);
    expect(await statusOf(today.id)).toBe('Confirmed');
    expect(await statusOf(later.id)).toBe('Confirmed');
  });

  it.each(['Cancelled', 'Expired', 'Pending Payment', 'Completed'])(
    'never changes a %s reservation',
    async (status) => {
      const other = await reserve({
        status,
        reference:
          status === 'Pending Payment' || status === 'Expired'
            ? null
            : 'HTL-AB12CD',
      });

      expect(await job.completeEndedStays(NOW)).toBe(0);
      expect(await statusOf(other.id)).toBe(status);
    },
  );

  it('changes nothing more when it runs twice', async () => {
    await reserve();

    expect(await job.completeEndedStays(NOW)).toBe(1);
    expect(await job.completeEndedStays(NOW)).toBe(0);
  });

  it('catches up every stay missed while it did not run', async () => {
    await reserve({ checkIn: '2026-10-01', checkOut: '2026-10-03' });
    await reserve({ checkIn: '2026-10-20', checkOut: '2026-10-25' });
    await reserve({ checkIn: '2026-11-01', checkOut: '2026-11-07' });

    expect(await job.completeEndedStays(NOW)).toBe(3);
  });

  it('uses the Cairo date, not the UTC date', async () => {
    const ended = await reserve({ checkOut: '2026-11-07' });
    // 2026-11-07 at 23:30 UTC is already 2026-11-08 at 01:30 in Cairo.
    const lateUtc = new Date('2026-11-07T23:30:00Z');

    expect(await job.completeEndedStays(lateUtc)).toBe(1);
    expect(await statusOf(ended.id)).toBe('Completed');
  });

  it('logs how many it completed, and stays quiet when none', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();

    await job.completeEndedStays(NOW);
    expect(log).not.toHaveBeenCalled();

    await reserve();
    await job.completeEndedStays(NOW);
    expect(log).toHaveBeenCalledWith('Completed 1 hotel reservation(s)');
  });

  describe('at startup (Member 5: also run when the app starts)', () => {
    it('completes stays that ended while the server was down', async () => {
      const ended = await reserve({ checkOut: '2026-11-07' });
      const future = await reserve({
        checkIn: '2099-01-01',
        checkOut: '2099-01-03',
      });

      await job.onApplicationBootstrap();

      expect(await statusOf(ended.id)).toBe('Completed');
      expect(await statusOf(future.id)).toBe('Confirmed');
    });

    it('logs a failure instead of stopping the app', async () => {
      jest
        .spyOn(job, 'completeEndedStays')
        .mockRejectedValueOnce(new Error('database not ready'));
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();

      await expect(job.onApplicationBootstrap()).resolves.toBeUndefined();
      expect(error).toHaveBeenCalledWith(
        'Could not complete ended hotel stays at startup',
        expect.stringContaining('database not ready'),
      );
    });
  });

  describe('completeIfEnded (one stay, for a review)', () => {
    it('completes one ended Confirmed stay and no other', async () => {
      const mine = await reserve({ checkOut: '2026-11-07' });
      const other = await reserve({ checkOut: '2026-11-07' });

      expect(await job.completeIfEnded(mine._id, NOW)).toBe(true);
      expect(await statusOf(mine.id)).toBe('Completed');
      expect(await statusOf(other.id)).toBe('Confirmed');
    });

    it('leaves a stay ending today Confirmed', async () => {
      const today = await reserve({
        checkIn: '2026-11-06',
        checkOut: '2026-11-08',
      });

      expect(await job.completeIfEnded(today._id, NOW)).toBe(false);
      expect(await statusOf(today.id)).toBe('Confirmed');
    });

    it('never changes a Cancelled stay', async () => {
      const cancelled = await reserve({ status: 'Cancelled' });

      expect(await job.completeIfEnded(cancelled._id, NOW)).toBe(false);
      expect(await statusOf(cancelled.id)).toBe('Cancelled');
    });

    it('is true for a stay already Completed', async () => {
      const done = await reserve({ status: 'Completed' });

      expect(await job.completeIfEnded(done._id, NOW)).toBe(true);
    });
  });

  it('is scheduled daily at 00:05 Cairo time', () => {
    const cron = moduleRef
      .get(SchedulerRegistry)
      .getCronJob('complete-ended-hotel-stays');

    expect(COMPLETION_CRON).toBe('5 0 * * *');
    expect(cron.cronTime.source).toBe(COMPLETION_CRON);
    expect(cron.cronTime.timeZone).toBe('Africa/Cairo');
  });
});
