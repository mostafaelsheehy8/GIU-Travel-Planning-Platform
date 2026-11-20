import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import type { BookingType } from '../../integration/integration.ports';

export const BOOKING_TYPES: readonly BookingType[] = ['flight', 'hotel'];

export const PAYMENT_STATUSES = [
  'Pending',
  'Succeeded',
  'Failed',
  'Cancelled',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * PAY-01: one payment per booking. Card details are never stored: only the
 * Stripe PaymentIntent id, amount, currency and status, plus which booking and
 * user it belongs to and when it changed (specification section 5).
 */
@Schema({ collection: 'payments', timestamps: true })
export class Payment {
  @Prop({ type: String, enum: BOOKING_TYPES, required: true })
  bookingType!: BookingType;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  bookingId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, unique: true })
  stripePaymentIntentId!: string;

  /** Integer cents of the platform currency (PAY-04). */
  @Prop({ required: true })
  amount!: number;

  @Prop({ required: true })
  currency!: string;

  @Prop({ type: String, enum: PAYMENT_STATUSES, default: 'Pending' })
  status!: PaymentStatus;

  /**
   * FLT-27: set on a fare-difference payment for a booking change. Its
   * `bookingId` is then the change id, and this is the booking id the trip's
   * original payment is stored under, so refunds can draw on both. Absent on
   * a booking's own payment.
   */
  @Prop({ type: MongooseSchema.Types.ObjectId, index: true })
  changeOf?: Types.ObjectId;

  createdAt!: Date;
  updatedAt!: Date;
}

export type PaymentDocument = HydratedDocument<Payment>;
export const PaymentSchema = SchemaFactory.createForClass(Payment);
// One payment per booking; a failed attempt is retried on the same one.
PaymentSchema.index({ bookingType: 1, bookingId: 1 }, { unique: true });
