import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { assertOwnerOrThrow } from '../auth/ownership';
import type { BookingType } from '../integration/integration.ports';
import {
  IssueRefundInput,
  NOTIFIER,
  Notifier,
  Refunds,
  RefundStatus,
  RefundView,
} from '../integration/payment.ports';
import { Payment } from '../payments/schemas/payment.schema';
import { STRIPE_GATEWAY, StripeGateway } from '../payments/stripe.gateway';
import { Role } from '../users/user.enums';
import { RefundResponseDto, toRefundDto, toRefundView } from './dto/refund.dto';
import { Refund, RefundDocument } from './schemas/refund.schema';

/** Stripe refund statuses, as the three PAY-03 shows. */
export function toRefundStatus(stripeStatus: string): RefundStatus {
  if (stripeStatus === 'succeeded') return 'Refunded';
  if (stripeStatus === 'failed' || stripeStatus === 'canceled') return 'Failed';
  return 'Pending';
}

/**
 * PAY-03 refunds through the Stripe Refunds API. Implements the REFUNDS port
 * that the booking modules call when a booking is cancelled.
 */
@Injectable()
export class RefundsService implements Refunds {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    @InjectModel(Refund.name) private readonly refunds: Model<Refund>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
  ) {}

  async issueRefund(input: IssueRefundInput): Promise<RefundView | null> {
    const { bookingType, bookingId, amount, reason } = input;
    if (!Number.isInteger(amount) || amount < 0) {
      throw new ConflictException('A refund must be a whole number of cents');
    }
    // PAY-03 applies only to cancellations with a positive refund amount.
    if (amount === 0) return null;

    const existing = await this.refunds.findOne({ bookingType, bookingId });
    if (existing) {
      // Retry only a request Stripe never accepted (no Stripe refund id);
      // anything else is returned as it is, so a repeat never refunds twice.
      if (existing.status === 'Failed' && !existing.stripeRefundId) {
        const paid = await this.payments.findById(existing.paymentId);
        if (paid) return this.submit(existing, paid.stripePaymentIntentId);
      }
      return toRefundView(existing);
    }

    const payment = await this.payments.findOne({
      bookingType,
      bookingId,
      status: 'Succeeded',
    });
    if (!payment) {
      throw new ConflictException('This booking has no successful payment');
    }
    if (amount > payment.amount) {
      throw new ConflictException('A refund cannot exceed the amount paid');
    }

    let refund: RefundDocument;
    try {
      refund = await this.refunds.create({
        paymentId: payment._id,
        bookingType,
        bookingId,
        userId: payment.userId,
        amount,
        currency: payment.currency,
        reason,
      });
    } catch (error) {
      // Another call created it first: return that one.
      if ((error as { code?: number }).code === 11000) {
        const winner = await this.refunds.findOne({ bookingType, bookingId });
        if (winner) return toRefundView(winner);
      }
      throw error;
    }

    return this.submit(refund, payment.stripePaymentIntentId);
  }

  /**
   * Sends the refund to Stripe and records the result. The idempotency key is
   * the same for every attempt on a booking, so if Stripe did receive an
   * earlier attempt, a retry returns that refund instead of a second one.
   */
  private async submit(
    refund: RefundDocument,
    paymentIntentId: string,
  ): Promise<RefundView> {
    const bookingId = refund.bookingId.toString();
    try {
      const stripeRefund = await this.stripe.createRefund({
        paymentIntentId,
        amount: refund.amount,
        metadata: {
          bookingType: refund.bookingType,
          bookingId,
          refundId: refund.id,
        },
        idempotencyKey: `refund-${refund.bookingType}-${bookingId}`,
      });
      refund.stripeRefundId = stripeRefund.id;
      refund.status = toRefundStatus(stripeRefund.status);
    } catch (error) {
      // The booking is already cancelled; record the failure so it shows.
      this.logger.error(
        `Stripe refund failed for ${refund.bookingType} ${bookingId}: ${(error as Error).message}`,
      );
      refund.status = 'Failed';
    }
    await refund.save();
    await this.notify(refund);
    return toRefundView(refund);
  }

  async findForBooking(
    bookingType: BookingType,
    bookingId: string,
  ): Promise<RefundView | null> {
    const refund = await this.refunds.findOne({ bookingType, bookingId });
    return refund ? toRefundView(refund) : null;
  }

  /** PAY-03: the refund and its status, for the user it belongs to. */
  async findOne(
    actor: { id: string; role: Role },
    id: string,
  ): Promise<RefundResponseDto> {
    const refund = await this.refunds.findById(id);
    if (!refund) throw new NotFoundException('Refund not found');
    assertOwnerOrThrow(actor, refund.userId);
    return toRefundDto(refund);
  }

  /** From the Stripe webhook: records a refund's new status and tells the user. */
  async applyStripeUpdate(stripeRefund: {
    id: string;
    status?: string | null;
  }): Promise<void> {
    const refund = await this.refunds.findOne({
      stripeRefundId: stripeRefund.id,
    });
    if (!refund) return;
    const status = toRefundStatus(stripeRefund.status ?? 'pending');
    if (status === refund.status) return;
    refund.status = status;
    await refund.save();
    await this.notify(refund);
  }

  private notify(refund: RefundDocument): Promise<void> {
    return this.notifier.notify([refund.userId.toString()], 'REFUND_UPDATED', {
      refundId: refund.id,
      bookingType: refund.bookingType,
      bookingId: refund.bookingId.toString(),
      amount: refund.amount,
      currency: refund.currency,
      status: refund.status,
    });
  }
}
