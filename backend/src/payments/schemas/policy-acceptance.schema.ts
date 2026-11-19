import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import type { BookingType } from '../../integration/integration.ports';
import type { ProviderPolicy } from '../../integration/payment.ports';
import { BOOKING_TYPES } from './payment.schema';

/**
 * PAY-02: the user ticked the box accepting the provider's policies for a
 * booking. Keeps the exact policies shown and when they were accepted.
 */
@Schema({ collection: 'policy_acceptances', versionKey: false })
export class PolicyAcceptance {
  @Prop({ type: String, enum: BOOKING_TYPES, required: true })
  bookingType!: BookingType;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  bookingId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  /** The policies as shown when accepted. */
  @Prop({ type: [MongooseSchema.Types.Mixed], required: true })
  policies!: ProviderPolicy[];

  @Prop({ required: true })
  acceptedAt!: Date;
}

export type PolicyAcceptanceDocument = HydratedDocument<PolicyAcceptance>;
export const PolicyAcceptanceSchema =
  SchemaFactory.createForClass(PolicyAcceptance);
PolicyAcceptanceSchema.index(
  { bookingType: 1, bookingId: 1 },
  { unique: true },
);
