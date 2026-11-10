import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { Itinerary } from './itinerary.schema';
import { Money, MoneySchema } from './money.schema';

/** ITN-10: an activity's optional time, "HH:mm" in 24-hour form. */
export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * ITN-10. A separate collection, because the specification gives activities
 * their own routes (/api/activities/:id). An activity belongs to one day of
 * one itinerary; it follows that day when days are moved, and is deleted with
 * the day or the itinerary (ITN-07, team decision).
 */
@Schema({ timestamps: true })
export class Activity {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: Itinerary.name,
    required: true,
  })
  itineraryId!: Types.ObjectId;

  /** The _id of a day embedded in the itinerary. */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  dayId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, trim: true })
  description!: string;

  @Prop({ match: TIME_OF_DAY_PATTERN })
  time?: string;

  /** Counted under Activities in the budget totals (ITN-14). */
  @Prop({ type: MoneySchema })
  cost?: Money;

  createdAt!: Date;
  updatedAt!: Date;
}

export type ActivityDocument = HydratedDocument<Activity>;
export const ActivitySchema = SchemaFactory.createForClass(Activity);

// The itinerary detail loads every activity of one itinerary, grouped by day.
ActivitySchema.index({ itineraryId: 1, dayId: 1 });
