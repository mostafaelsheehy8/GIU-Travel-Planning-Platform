import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import Stripe from 'stripe';
import { RefundsService } from '../refunds/refunds.service';
import { PaymentTargets } from './payment-targets';
import { Payment, PaymentStatus } from './schemas/payment.schema';
import { ProcessedStripeEvent } from './schemas/stripe-event.schema';
import { STRIPE_GATEWAY, StripeGateway } from './stripe.gateway';

/**
 * PAY-01: the only place a booking gets confirmed. Stripe calls this webhook;
 * the signature proves the event really came from Stripe, so a client cannot
 * fake a successful payment.
 */
@Injectable()
export class PaymentWebhookService {
  constructor(
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectModel(ProcessedStripeEvent.name)
    private readonly events: Model<ProcessedStripeEvent>,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
    private readonly targets: PaymentTargets,
    private readonly refunds: RefundsService,
  ) {}

  async handle(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ): Promise<{ received: true }> {
    if (!signature) {
      throw new BadRequestException('Missing Stripe-Signature header');
    }
    if (!rawBody) throw new BadRequestException('Missing request body');
    const event = this.stripe.constructWebhookEvent(rawBody, signature);

    try {
      await this.events.create({ eventId: event.id, type: event.type });
    } catch (error) {
      // Already handled: acknowledge so Stripe stops resending it.
      if ((error as { code?: number }).code === 11000)
        return { received: true };
      throw error;
    }
    try {
      await this.process(event);
    } catch (error) {
      // Forget the event so Stripe's retry processes it again.
      await this.events.deleteOne({ eventId: event.id });
      throw error;
    }
    return { received: true };
  }

  private async process(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case 'payment_intent.succeeded':
        return this.succeeded(event.data.object.id);
      case 'payment_intent.payment_failed':
        // PAY-01: the user may retry while the hold lasts.
        return this.setStatus(event.data.object.id, 'Failed', ['Pending']);
      case 'payment_intent.canceled':
        return this.setStatus(event.data.object.id, 'Cancelled', [
          'Pending',
          'Failed',
        ]);
      case 'refund.created':
      case 'refund.updated':
      case 'refund.failed':
      case 'charge.refund.updated':
        return this.refunds.applyStripeUpdate(event.data.object);
      default:
        // Other events are not used.
        return;
    }
  }

  /**
   * Confirms the booking after a verified success. If the hold already ended,
   * the booking module refuses, and the payment is refunded in full.
   * Safe to repeat: confirmPaid and issueRefund are both idempotent.
   */
  private async succeeded(paymentIntentId: string): Promise<void> {
    const payment = await this.payments.findOne({
      stripePaymentIntentId: paymentIntentId,
    });
    if (!payment) return; // Not a payment this platform created.
    if (payment.status !== 'Succeeded') {
      payment.status = 'Succeeded';
      await payment.save();
    }

    const target = this.targets.get(payment.bookingType);
    // FLT-27: a fare-difference payment confirms the change, not the booking.
    const result = payment.changeOf
      ? target.confirmChangePaid
        ? await target.confirmChangePaid(
            payment.bookingId.toString(),
            payment.id,
          )
        : 'not_payable'
      : await target.confirmPaid(payment.bookingId.toString(), payment.id);
    // Refund in full only when this payment did not confirm the booking:
    // its hold ended, or another payment confirmed it first. Never on
    // `already_confirmed`, which a resent event for the paid booking returns.
    if (result === 'not_payable' || result === 'paid_by_other_payment') {
      await this.refunds.issueRefund({
        bookingType: payment.bookingType,
        bookingId: payment.bookingId.toString(),
        amount: payment.amount,
        reason:
          result === 'paid_by_other_payment'
            ? 'DUPLICATE_PAYMENT'
            : 'HOLD_EXPIRED',
      });
    }
  }

  private async setStatus(
    paymentIntentId: string,
    status: PaymentStatus,
    from: PaymentStatus[],
  ): Promise<void> {
    await this.payments.updateOne(
      { stripePaymentIntentId: paymentIntentId, status: { $in: from } },
      { status },
    );
  }
}
