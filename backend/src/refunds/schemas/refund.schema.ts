import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import type { BookingType } from '../../integration/integration.ports';
import type {
  RefundReason,
  RefundStatus,
} from '../../integration/payment.ports';
import { BOOKING_TYPES } from '../../payments/schemas/payment.schema';

export const REFUND_STATUSES: readonly RefundStatus[] = [
  'Pending',
  'Refunded',
  'Failed',
];
export const REFUND_REASONS: readonly RefundReason[] = [
  'USER_CANCELLATION',
  'PROVIDER_CANCELLATION',
  'HOLD_EXPIRED',
  'FLIGHT_CHANGE',
  'DUPLICATE_PAYMENT',
];

/**
 * PAY-03: a Stripe refund for a cancelled booking. Bookings are only ever
 * cancelled as a whole, so there is at most one refund per booking id.
 * FLT-27: a refund for a change to a cheaper flight is recorded under the
 * change id, and when a cancellation is drawn from several payments, each
 * extra part is recorded under that payment's own booking id, so the unique
 * index below still holds.
 */
@Schema({ collection: 'refunds', timestamps: true })
export class Refund {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Payment', required: true })
  paymentId!: Types.ObjectId;

  @Prop({ type: String, enum: BOOKING_TYPES, required: true })
  bookingType!: BookingType;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  bookingId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  /** Set once Stripe accepts the refund request. */
  @Prop({ type: String, default: null })
  stripeRefundId!: string | null;

  /** Integer cents of the platform currency (PAY-04). */
  @Prop({ required: true })
  amount!: number;

  @Prop({ required: true })
  currency!: string;

  @Prop({ type: String, enum: REFUND_STATUSES, default: 'Pending' })
  status!: RefundStatus;

  @Prop({ type: String, enum: REFUND_REASONS, required: true })
  reason!: RefundReason;

  createdAt!: Date;
  updatedAt!: Date;
}

export type RefundDocument = HydratedDocument<Refund>;
export const RefundSchema = SchemaFactory.createForClass(Refund);
RefundSchema.index({ bookingType: 1, bookingId: 1 }, { unique: true });
// Unique only once Stripe has given an id. A sparse index would still index
// the null of every refund Stripe never accepted, so a second Failed refund
// would hit a duplicate-key error.
RefundSchema.index(
  { stripeRefundId: 1 },
  {
    name: 'stripeRefundId_string_unique',
    unique: true,
    partialFilterExpression: { stripeRefundId: { $type: 'string' } },
  },
);
