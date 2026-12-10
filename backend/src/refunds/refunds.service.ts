import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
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
import { Payment, PaymentDocument } from '../payments/schemas/payment.schema';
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
    const { bookingType, bookingId, amount, reason, changeId } = input;
    if (!Number.isInteger(amount) || amount < 0) {
      throw new ConflictException('A refund must be a whole number of cents');
    }
    // PAY-03 applies only to cancellations with a positive refund amount.
    if (amount === 0) return null;

    // FLT-27: a change to a cheaper flight is refunded under the change id,
    // so the booking can still be cancelled (and refunded) later.
    const key = changeId ?? bookingId;
    const existing = await this.refunds.findOne({
      bookingType,
      bookingId: key,
    });
    if (existing) {
      // Retry only a request Stripe never accepted (no Stripe refund id);
      // anything else is returned as it is, so a repeat never refunds twice.
      if (existing.status === 'Failed' && !existing.stripeRefundId) {
        const paid = await this.payments.findById(existing.paymentId);
        if (paid) return this.submit(existing, paid.stripePaymentIntentId);
      }
      return toRefundView(existing);
    }

    const parts = await this.planRefund(bookingType, bookingId, amount, key, {
      singlePayment: Boolean(changeId),
    });

    let main: RefundView | null = null;
    for (const part of parts) {
      let refund: RefundDocument;
      try {
        refund = await this.refunds.create({
          paymentId: part.payment._id,
          bookingType,
          bookingId: part.key,
          userId: part.payment.userId,
          amount: part.amount,
          currency: part.payment.currency,
          reason,
        });
      } catch (error) {
        // Another call created it first: return that one.
        if ((error as { code?: number }).code === 11000) {
          const winner = await this.refunds.findOne({
            bookingType,
            bookingId: part.key,
          });
          if (winner) {
            main ??= toRefundView(winner);
            continue;
          }
        }
        throw error;
      }
      const view = await this.submit(
        refund,
        part.payment.stripePaymentIntentId,
      );
      main ??= view;
    }
    return main;
  }

  /**
   * Which payments a refund is drawn from. Normally the booking has one
   * payment. After FLT-27 changes it can also have fare-difference payments
   * (`changeOf` = this booking) and earlier partial refunds, so the amount
   * still refundable on each payment is what was paid minus what was already
   * refunded. A Stripe refund cannot exceed its own payment, so a larger
   * refund is split: the original payment first, then the change payments.
   * The first part is recorded under `key`, each further part under its
   * payment's own booking id (a change id), which keeps one refund per id.
   */
  private async planRefund(
    bookingType: BookingType,
    bookingId: string,
    amount: number,
    key: string,
    options: { singlePayment: boolean },
  ): Promise<{ payment: PaymentDocument; amount: number; key: string }[]> {
    const payments = await this.payments
      .find({
        bookingType,
        status: 'Succeeded',
        $or: [{ bookingId }, { changeOf: bookingId }],
      })
      .sort({ createdAt: 1, _id: 1 });
    if (payments.length === 0) {
      throw new ConflictException('This booking has no successful payment');
    }
    // The booking's own payment first.
    payments.sort(
      (left, right) =>
        Number(Boolean(left.changeOf)) - Number(Boolean(right.changeOf)),
    );

    const refunded = await this.refunds.aggregate<{
      _id: Types.ObjectId;
      total: number;
    }>([
      {
        $match: { paymentId: { $in: payments.map((payment) => payment._id) } },
      },
      { $group: { _id: '$paymentId', total: { $sum: '$amount' } } },
    ]);
    const left = new Map(
      payments.map((payment) => [
        payment.id as string,
        payment.amount -
          (refunded.find((row) => row._id.equals(payment._id))?.total ?? 0),
      ]),
    );

    if (options.singlePayment) {
      const payment = payments.find((p) => (left.get(p.id) ?? 0) >= amount);
      if (!payment) {
        throw new ConflictException('A refund cannot exceed the amount paid');
      }
      return [{ payment, amount, key }];
    }

    const available = [...left.values()].reduce((sum, value) => sum + value, 0);
    if (amount > available) {
      throw new ConflictException('A refund cannot exceed the amount paid');
    }
    const parts: { payment: PaymentDocument; amount: number; key: string }[] =
      [];
    let remaining = amount;
    for (const payment of payments) {
      const share = Math.min(remaining, left.get(payment.id) ?? 0);
      if (share <= 0) continue;
      parts.push({
        payment,
        amount: share,
        key: parts.length === 0 ? key : payment.bookingId.toString(),
      });
      remaining -= share;
      if (remaining === 0) break;
    }
    return parts;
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

  /**
   * GEN-01: `bookingId` is the booking the user can open. A refund recorded
   * under a change id (FLT-27: a cheaper flight, an expired change payment,
   * or an extra part of a split cancellation) names the trip through its
   * payment: a change payment's `changeOf`, else the payment's own booking.
   * The change id is sent as `changeId`, only when it differs.
   */
  private async notify(refund: RefundDocument): Promise<void> {
    const recordId = refund.bookingId.toString();
    const payment = await this.payments
      .findById(refund.paymentId, { bookingId: 1, changeOf: 1 })
      .lean();
    const bookingId = (
      payment?.changeOf ??
      payment?.bookingId ??
      recordId
    ).toString();
    await this.notifier.notify([refund.userId.toString()], 'REFUND_UPDATED', {
      refundId: refund.id,
      bookingType: refund.bookingType,
      bookingId,
      ...(bookingId !== recordId && { changeId: recordId }),
      amount: refund.amount,
      currency: refund.currency,
      status: refund.status,
    });
  }
}
