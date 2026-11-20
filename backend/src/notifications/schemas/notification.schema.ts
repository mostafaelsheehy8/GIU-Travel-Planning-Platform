import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import {
  AccountEvent,
  ProviderEvent,
} from '../../integration/integration.ports';
import { NotificationType as BookingNotificationType } from '../../integration/payment.ports';

/** Every in-app notification type (GEN-01), from both notification ports. */
export type NotificationType =
  BookingNotificationType | AccountEvent['type'] | ProviderEvent['type'];

export const NOTIFICATION_TYPES: readonly NotificationType[] = [
  'BOOKING_CONFIRMED',
  'BOOKING_CANCELLED',
  'REFUND_UPDATED',
  'FLIGHT_SCHEDULE_CHANGED',
  'BOOKING_CHANGED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_REACTIVATED',
  'PROVIDER_DEACTIVATED',
  'PROVIDER_REACTIVATED',
];

@Schema({
  collection: 'notifications',
  timestamps: { createdAt: true, updatedAt: false },
})
export class Notification {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: NOTIFICATION_TYPES, required: true })
  type!: NotificationType;

  /** Event details, such as a booking reference or the old and new times. */
  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  data!: Record<string, unknown>;

  /** Null while unread. */
  @Prop({ type: Date, default: null })
  readAt!: Date | null;

  createdAt!: Date;
}

export type NotificationDocument = HydratedDocument<Notification>;
export const NotificationSchema = SchemaFactory.createForClass(Notification);

// The list is newest first per user; the unread count filters on readAt.
NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, readAt: 1 });
