import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { isValidDate } from '../rules/dates';

/**
 * Who holds a night (agreed with Member 4, HOTELS-DESIGN.md section 4):
 * - RESERVATION: a hold or a Confirmed reservation (Member 5);
 * - BLOCK: a blocked range (HTL-06, Member 4);
 * - MAINTENANCE: a short lock while Member 4 removes bookable nights (HTL-05).
 */
export const LOCK_OWNER_KINDS = [
  'RESERVATION',
  'BLOCK',
  'MAINTENANCE',
] as const;
export type LockOwnerKind = (typeof LOCK_OWNER_KINDS)[number];

/**
 * One room for one night. The unique index on { roomId, night } means only one
 * owner can take a night, so a hold, a block and a removal can never all
 * succeed for the same night, even when they run at the same moment (HTL-18).
 */
@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class RoomNightLock {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  roomId!: Types.ObjectId;

  /** The night starting on this date (YYYY-MM-DD); a stay [checkIn, checkOut). */
  @Prop({
    required: true,
    validate: {
      validator: isValidDate,
      message: '{PATH} must be a real date (YYYY-MM-DD)',
    },
  })
  night!: string;

  @Prop({ type: String, enum: LOCK_OWNER_KINDS, required: true })
  ownerKind!: LockOwnerKind;

  /** The reservation id, Member 4's blockId, or the maintenance operation id. */
  @Prop({ required: true })
  ownerId!: string;

  /**
   * When the lock stops counting: a hold's holdExpiresAt. Null for a Confirmed
   * reservation, a block or a maintenance lock. An expired hold's locks count
   * as free and are released by the next request that needs the night; the
   * reservation's status is changed by Member 6's worker, not here.
   */
  @Prop({ type: Date, default: null })
  expiresAt!: Date | null;

  createdAt!: Date;
}

export type RoomNightLockDocument = HydratedDocument<RoomNightLock>;
export const RoomNightLockSchema = SchemaFactory.createForClass(RoomNightLock);

/** One owner per room per night. */
RoomNightLockSchema.index({ roomId: 1, night: 1 }, { unique: true });
/** unlockNights(owner) and confirming a hold. */
RoomNightLockSchema.index({ ownerKind: 1, ownerId: 1 });
