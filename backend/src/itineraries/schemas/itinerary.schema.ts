import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema';

/** ITN-01: the title is required and at most 100 characters. */
export const MAX_TITLE_LENGTH = 100;

/** ITN-05: an itinerary has at most 60 days. */
export const MAX_ITINERARY_DAYS = 60;

/** Date-only values are YYYY-MM-DD (team decision, see common/time.ts). */
export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** ITN-01, ITN-20: private by default; public itineraries appear in search. */
export enum ItineraryVisibility {
  PRIVATE = 'PRIVATE',
  PUBLIC = 'PUBLIC',
}

/**
 * ITN-05, ITN-09. A day stores only its city and notes. Its number and date
 * come from its position in `days` and the start date, so adding, deleting or
 * moving a day (ITN-07, ITN-08) never leaves stored numbers or dates stale.
 */
@Schema()
export class ItineraryDay {
  /** Official Cities.csv id, for example "cairo" (GEN-12). */
  @Prop({ required: true })
  cityId!: string;

  @Prop({ trim: true })
  notes?: string;
}

const ItineraryDaySchema = SchemaFactory.createForClass(ItineraryDay);

/**
 * ITN-21: a clone credits the original author. The ids are plain references
 * with no cascade, so deleting the original leaves the clone as it is (ITN-01).
 */
@Schema({ _id: false })
export class ClonedFrom {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  itineraryId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: User.name, required: true })
  authorId!: Types.ObjectId;
}

const ClonedFromSchema = SchemaFactory.createForClass(ClonedFrom);

/**
 * ITN-01. Days are embedded: there are at most 60 and the itinerary owns them.
 * Activities, budget entries and transport costs have their own collections,
 * because the specification gives them their own routes.
 */
@Schema({ timestamps: true })
export class Itinerary {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: User.name,
    required: true,
  })
  ownerId!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: MAX_TITLE_LENGTH })
  title!: string;

  /** Official Countries.csv codes, for example "EG". One or more, no repeats. */
  @Prop({
    type: [String],
    required: true,
    validate: {
      validator: (codes: string[]) =>
        codes.length > 0 && new Set(codes).size === codes.length,
      message: 'countryCodes must have at least one country and no repeats',
    },
  })
  countryCodes!: string[];

  /** Day 1's date, YYYY-MM-DD. Day n is startDate + (n - 1) days. */
  @Prop({ required: true, match: DATE_ONLY_PATTERN })
  startDate!: string;

  @Prop({
    type: [ItineraryDaySchema],
    default: [],
    validate: {
      validator: (days: ItineraryDay[]) => days.length <= MAX_ITINERARY_DAYS,
      message: `An itinerary can have at most ${MAX_ITINERARY_DAYS} days`,
    },
  })
  days!: Types.DocumentArray<ItineraryDay & { _id: Types.ObjectId }>;

  @Prop({
    type: String,
    enum: Object.values(ItineraryVisibility),
    default: ItineraryVisibility.PRIVATE,
  })
  visibility!: ItineraryVisibility;

  /** GEN-10: set by an admin (Member 8). Hidden itineraries are seen only by their owner and admins. */
  @Prop({ default: false })
  isHidden!: boolean;

  @Prop({ type: ClonedFromSchema })
  clonedFrom?: ClonedFrom;

  createdAt!: Date;
  updatedAt!: Date;
}

export type ItineraryDocument = HydratedDocument<Itinerary>;
export const ItinerarySchema = SchemaFactory.createForClass(Itinerary);

// ITN-03: a user's own list, most recently updated first.
ItinerarySchema.index({ ownerId: 1, updatedAt: -1 });
// ITN-21: public search and the author page show public, non-hidden itineraries.
ItinerarySchema.index({ visibility: 1, isHidden: 1, updatedAt: -1 });
