import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { AuditEntry } from '../../integration/integration.ports';
import { ProviderType } from '../../users/user.enums';

export type AuditTargetType = AuditEntry['targetType'];

export const AUDIT_TARGET_TYPES: readonly AuditTargetType[] = [
  'account',
  ProviderType.HOTEL,
  ProviderType.AIRLINE,
  'post',
  'comment',
  'review',
  'itinerary',
];

/**
 * GEN-07: one admin action. Entries are only ever added; there is no update
 * or delete path, so the log stays a faithful record.
 */
@Schema({
  collection: 'audit_logs',
  timestamps: { createdAt: true, updatedAt: false },
})
export class AuditLogEntry {
  /** The admin who acted. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  actorId!: Types.ObjectId;

  /** What was done, e.g. ACCOUNT_SUSPENDED or POST_DELETED. */
  @Prop({ required: true })
  action!: string;

  @Prop({ type: String, enum: AUDIT_TARGET_TYPES, required: true })
  targetType!: AuditTargetType;

  /**
   * The id of the account, provider or content acted on. Stored as given:
   * it points into a different collection for each target type, so it is not
   * a single Mongoose reference, and recording must not fail on a cast.
   */
  @Prop({ required: true })
  targetId!: string;

  createdAt!: Date;
}

export type AuditLogDocument = HydratedDocument<AuditLogEntry>;
export const AuditLogSchema = SchemaFactory.createForClass(AuditLogEntry);
AuditLogSchema.index({ createdAt: -1 });
