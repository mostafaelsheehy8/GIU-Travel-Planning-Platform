import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import { PLATFORM_TIME_ZONE, todayInPlatformZone } from '../common/time';
import { assertTransition } from '../integration/booking-lifecycle';
import { HotelReservation } from './schemas/hotel-reservation.schema';

/** Every day at 00:05 in the platform time zone. */
export const COMPLETION_CRON = '5 0 * * *';

/**
 * HTL-23, GEN-11: a Confirmed reservation becomes Completed once its check-out
 * date has passed (Member 5's reading: from the day after check-out). Only
 * then can the user review the stay. ScheduleModule.forRoot() is registered
 * once by Member 6 in app.module.ts; this only adds the job.
 */
@Injectable()
export class HotelCompletionJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(HotelCompletionJob.name);

  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
  ) {}

  @Cron(COMPLETION_CRON, {
    name: 'complete-ended-hotel-stays',
    timeZone: PLATFORM_TIME_ZONE,
  })
  async run(): Promise<void> {
    await this.completeEndedStays();
  }

  /**
   * Member 5's decision: also run once when the app starts, so stays that
   * ended while the server was down don't wait for the next 00:05. A failure
   * here is logged and never stops the app; the 00:05 run tries again.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.completeEndedStays();
    } catch (error) {
      this.logger.error(
        'Could not complete ended hotel stays at startup',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * Completes one Confirmed reservation whose check-out date is before today
   * (HTL-23), for a review posted before the job has run. True if it is
   * Completed afterwards (this call or an earlier one changed it).
   */
  async completeIfEnded(
    reservationId: Types.ObjectId,
    now: Date = new Date(),
  ): Promise<boolean> {
    assertTransition('Confirmed', 'Completed');
    const today = todayInPlatformZone(now);
    await this.reservations.updateOne(
      { _id: reservationId, status: 'Confirmed', checkOut: { $lt: today } },
      { $set: { status: 'Completed' } },
    );
    const current = await this.reservations
      .findById(reservationId, { status: 1 })
      .lean();
    return current?.status === 'Completed';
  }

  /**
   * Completes every Confirmed stay whose check-out date is before today, so a
   * missed run is caught up by the next one. Returns how many changed.
   */
  async completeEndedStays(now: Date = new Date()): Promise<number> {
    assertTransition('Confirmed', 'Completed');
    const today = todayInPlatformZone(now);
    const { modifiedCount } = await this.reservations.updateMany(
      { status: 'Confirmed', checkOut: { $lt: today } },
      { $set: { status: 'Completed' } },
    );
    if (modifiedCount > 0) {
      this.logger.log(`Completed ${modifiedCount} hotel reservation(s)`);
    }
    return modifiedCount;
  }
}
