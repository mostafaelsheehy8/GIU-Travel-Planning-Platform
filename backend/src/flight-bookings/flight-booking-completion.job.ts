import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { FlightBookingsService } from './flight-bookings.service';

/**
 * GEN-11: Confirmed flight bookings become Completed once their flights have
 * Departed (FLT-30, set every minute by Member 2's FlightStatusJob). Runs on
 * Member 6's single ScheduleModule.forRoot() in app.module.ts. Each run
 * catches up everything missed, so a server that was down loses nothing.
 */
@Injectable()
export class FlightBookingCompletionJob {
  private readonly logger = new Logger(FlightBookingCompletionJob.name);

  constructor(private readonly bookings: FlightBookingsService) {}

  @Cron(CronExpression.EVERY_5_MINUTES, {
    name: 'complete-departed-flight-bookings',
  })
  async run(): Promise<void> {
    try {
      const count = await this.bookings.completeDepartedBookings();
      if (count > 0) this.logger.log(`Completed ${count} flight booking(s)`);
    } catch (error) {
      this.logger.error(
        'Completing departed flight bookings failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
