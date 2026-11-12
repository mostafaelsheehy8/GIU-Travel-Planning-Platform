import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { IMAGE_RULES, IMAGE_TYPES } from '../../uploads/uploads.constants';
import { Itinerary } from './itinerary.schema';
import { Money, MoneySchema } from './money.schema';

/** ITN-10: an activity's optional time, "HH:mm" in 24-hour form. */
export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** GEN-08: at most 5 images per activity (Member 6's shared rule). */
export const MAX_ACTIVITY_IMAGES = IMAGE_RULES.activity.max;

/**
 * ITN-12, GEN-08: an image attached to an activity. The fields are the ones
 * Member 6's UploadsService returns for a saved file (team decision: all four
 * are shown). `id` is that service's id for the file, and is how the image is
 * removed again. The file itself lives under UPLOAD_DIR, served at `url`.
 */
@Schema({ _id: false })
export class ActivityImage {
  @Prop({ required: true })
  id!: string;

  /** Relative to the server origin, for example /uploads/activities/<id>.jpg */
  @Prop({ required: true })
  url!: string;

  @Prop({ type: String, required: true, enum: Object.keys(IMAGE_TYPES) })
  contentType!: string;

  /** Size in bytes. */
  @Prop({ required: true, min: 0 })
  size!: number;
}

const ActivityImageSchema = SchemaFactory.createForClass(ActivityImage);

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

  /** ITN-12: in the order added. The files are deleted with the activity. */
  @Prop({
    type: [ActivityImageSchema],
    default: [],
    validate: {
      validator: (images: ActivityImage[]) =>
        images.length <= MAX_ACTIVITY_IMAGES,
      message: `An activity can have at most ${MAX_ACTIVITY_IMAGES} images`,
    },
  })
  images!: ActivityImage[];

  createdAt!: Date;
  updatedAt!: Date;
}

export type ActivityDocument = HydratedDocument<Activity>;
export const ActivitySchema = SchemaFactory.createForClass(Activity);

// The itinerary detail loads every activity of one itinerary, grouped by day.
ActivitySchema.index({ itineraryId: 1, dayId: 1 });
