import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { FlightsService } from './flights.service';

/**
 * FLT-30: every minute, Scheduled flights whose departure has passed become
 * Departed. It runs on Member 6's single ScheduleModule.forRoot() in
 * app.module.ts. Search, edits and bookings also check departureTimeUtc > now,
 * so the minute between runs never lets a departed flight through.
 */
@Injectable()
export class FlightStatusJob {
  private readonly logger = new Logger(FlightStatusJob.name);

  constructor(private readonly flights: FlightsService) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'flights-mark-departed' })
  async markDeparted(): Promise<void> {
    try {
      const count = await this.flights.markDeparted();
      if (count > 0) this.logger.log(`${count} flight(s) marked Departed`);
    } catch (error) {
      // Logged, not thrown: the next run tries again.
      this.logger.error(
        'Marking departed flights failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
