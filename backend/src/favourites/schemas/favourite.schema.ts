import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/** BON-02: what a user can save. Also the path segment of the routes. */
export enum FavouriteType {
  HOTELS = 'hotels',
  ITINERARIES = 'itineraries',
}

/**
 * One saved hotel or public itinerary of one user (BON-02). Kept when the
 * item stops being visible, so it comes back if it becomes visible again;
 * the list then shows it as unavailable.
 */
@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class Favourite {
  @Prop({ type: Types.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(FavouriteType), required: true })
  type!: FavouriteType;

  @Prop({ type: Types.ObjectId, required: true })
  targetId!: Types.ObjectId;

  /** When the user saved it. */
  createdAt!: Date;
}

export type FavouriteDocument = HydratedDocument<Favourite>;
export const FavouriteSchema = SchemaFactory.createForClass(Favourite);

// One favourite per item per user; also serves the list, newest first.
FavouriteSchema.index({ userId: 1, type: 1, targetId: 1 }, { unique: true });
FavouriteSchema.index({ userId: 1, createdAt: -1, _id: -1 });
