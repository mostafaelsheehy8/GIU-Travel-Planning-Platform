import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Model } from 'mongoose';
import type { BookingType } from '../integration/integration.ports';
import { BOOKING_TYPE_LIST, PaymentTargets } from './payment-targets';
import { Payment } from './schemas/payment.schema';
import { STRIPE_GATEWAY, StripeGateway } from './stripe.gateway';

/**
 * GEN-11: the single hold-expiry job for flight and hotel bookings. Each
 * minute the booking modules expire holds that ended (Pending Payment ->
 * Expired, inventory released) and this job cancels their PaymentIntents, so
 * nobody can pay for an expired hold (PAY-01).
 */
@Injectable()
export class HoldExpiryWorker {
  private readonly logger = new Logger(HoldExpiryWorker.name);
  private running = false;

  constructor(
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
    private readonly targets: PaymentTargets,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    if (this.running) return; // The previous run is still going.
    this.running = true;
    try {
      await this.run(new Date());
    } finally {
      this.running = false;
    }
  }

  /** Returns how many PaymentIntents were cancelled. */
  async run(now: Date): Promise<number> {
    let cancelled = 0;
    for (const type of BOOKING_TYPE_LIST) {
      const target = this.targets.find(type);
      if (!target) continue;
      let expired: string[];
      try {
        expired = await target.expireHolds(now);
      } catch (error) {
        this.logger.error(
          `Expiring ${type} holds failed: ${(error as Error).message}`,
        );
        continue;
      }
      for (const bookingId of expired) {
        if (await this.cancelPayment(type, bookingId)) cancelled += 1;
      }
    }
    return cancelled;
  }

  private async cancelPayment(
    type: BookingType,
    bookingId: string,
  ): Promise<boolean> {
    const payment = await this.payments.findOne({
      bookingType: type,
      bookingId,
      status: { $in: ['Pending', 'Failed'] },
    });
    if (!payment) return false; // No payment was started.
    try {
      const status = await this.stripe.cancelPaymentIntent(
        payment.stripePaymentIntentId,
      );
      // If it was paid just before the cancel, the success webhook refunds it.
      if (status !== 'canceled') return false;
      payment.status = 'Cancelled';
      await payment.save();
      return true;
    } catch (error) {
      this.logger.error(
        `Cancelling the payment for ${type} ${bookingId} failed: ${(error as Error).message}`,
      );
      return false;
    }
  }
}
