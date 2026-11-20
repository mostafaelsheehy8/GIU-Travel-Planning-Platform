import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export const MAX_REVIEW_LENGTH = 1000;

/** Member 5's decision: blank review text counts as no text. */
function blankToUndefined(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? undefined : value;
}

/**
 * HTL-26 (Bonus): the hotel's one reply to a review. Member 5's decisions:
 * one reply per review; any moderator of the hotel may write, edit or delete
 * it, since it speaks for the hotel.
 */
@Schema({ _id: false })
export class ReviewReply {
  @Prop({ required: true, trim: true, maxlength: MAX_REVIEW_LENGTH })
  text!: string;

  /** The moderator who last wrote it; never shown publicly. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  moderatorId!: Types.ObjectId;

  @Prop({ type: Date, required: true })
  createdAt!: Date;

  @Prop({ type: Date, required: true })
  updatedAt!: Date;
}
export const ReviewReplySchema = SchemaFactory.createForClass(ReviewReply);

/**
 * HTL-23, HTL-24. One review per Completed stay, so the reservation id is
 * unique.
 * - Hidden (GEN-10, Member 8): visible only to its author and admins, and not
 *   counted in the hotel's average or number of ratings (team decision).
 * - Deleted by an admin (Member 8): kept with deletedAt set, so the user cannot
 *   post a new review for that stay (Member 5's decision). It appears nowhere.
 * - Deleted by its author: removed from the database, so a new one can be posted.
 */
@Schema({ timestamps: true })
export class HotelReview {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'HotelReservation',
    required: true,
  })
  reservationId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Hotel', required: true })
  hotelId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({
    required: true,
    min: 1,
    max: 5,
    validate: {
      validator: Number.isInteger,
      message: '{PATH} must be a whole number',
    },
  })
  rating!: number;

  @Prop({
    trim: true,
    maxlength: MAX_REVIEW_LENGTH,
    set: blankToUndefined,
  })
  text?: string;

  @Prop({ default: false })
  hidden!: boolean;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  /** HTL-26: null until a moderator of the hotel replies. */
  @Prop({ type: ReviewReplySchema, default: null })
  reply!: ReviewReply | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export type HotelReviewDocument = HydratedDocument<HotelReview>;
export const HotelReviewSchema = SchemaFactory.createForClass(HotelReview);

/** HTL-23: one review per stay, also after an admin deletes it. */
HotelReviewSchema.index({ reservationId: 1 }, { unique: true });
/** HTL-24: a hotel's visible reviews, newest first, and its average. */
HotelReviewSchema.index({ hotelId: 1, hidden: 1, deletedAt: 1, createdAt: -1 });
