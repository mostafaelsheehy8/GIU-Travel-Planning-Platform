import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/**
 * Stripe may deliver the same webhook event more than once. Each event id is
 * stored once, so a repeat is acknowledged without being processed again.
 */
@Schema({ collection: 'stripe_events', versionKey: false })
export class ProcessedStripeEvent {
  @Prop({ required: true, unique: true })
  eventId!: string;

  @Prop({ required: true })
  type!: string;

  @Prop({ default: () => new Date() })
  processedAt!: Date;
}

export const ProcessedStripeEventSchema =
  SchemaFactory.createForClass(ProcessedStripeEvent);
