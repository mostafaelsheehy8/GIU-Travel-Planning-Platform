import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model } from 'mongoose';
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
export class HotelCompletionJob {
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
