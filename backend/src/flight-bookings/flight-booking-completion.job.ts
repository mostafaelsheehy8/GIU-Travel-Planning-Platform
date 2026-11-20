import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightBookingChangesService } from './flight-booking-changes.service';
import { FlightBookingSeatsService } from './flight-booking-seats.service';

/**
 * GEN-11: Confirmed flight bookings become Completed once their flights have
 * Departed (FLT-30, set every minute by Member 2's FlightStatusJob). Runs on
 * Member 6's single ScheduleModule.forRoot() in app.module.ts. Each run
 * catches up everything missed, so a server that was down loses nothing.
 */
@Injectable()
export class FlightBookingCompletionJob {
  private readonly logger = new Logger(FlightBookingCompletionJob.name);

  constructor(
    private readonly bookings: FlightBookingsService,
    private readonly changes: FlightBookingChangesService,
    private readonly seats: FlightBookingSeatsService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES, {
    name: 'complete-departed-flight-bookings',
  })
  async run(): Promise<void> {
    try {
      const count = await this.bookings.completeDepartedBookings();
      if (count > 0) this.logger.log(`Completed ${count} flight booking(s)`);
      // FLT-27: refunds for cheaper flights that failed are sent again.
      const refunds = await this.changes.retryChangeRefunds();
      if (refunds > 0) this.logger.log(`Retried ${refunds} change refund(s)`);
      // FLT-28: seat releases that failed after an expiry or cancellation.
      const released =
        (await this.seats.retryReleases()) +
        (await this.changes.retryOldSeatReleases());
      if (released > 0) this.logger.log(`Retried ${released} seat release(s)`);
    } catch (error) {
      this.logger.error(
        'Completing departed flight bookings failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
