import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { wholeNumber } from './budget-entry.schema';
import { Itinerary } from './itinerary.schema';

/** ITN-16: the transport modes (team decision, API-CONTRACTS.md section 7). */
export const TRANSPORT_MODES = [
  'flight',
  'train',
  'bus',
  'car',
  'ferry',
  'other',
] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];

/**
 * ITN-16: an intercity transport cost, counted on one day of the itinerary
 * and shown as its own line in the budget totals (ITN-14). The two cities are
 * official Cities.csv ids and must differ; they need not be cities of the
 * itinerary's days (team decision). Deleted with its day or itinerary (ITN-07).
 */
@Schema({ timestamps: true })
export class TransportCost {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: Itinerary.name,
    required: true,
  })
  itineraryId!: Types.ObjectId;

  /** The _id of a day embedded in the itinerary. It can be changed (ITN-16). */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  dayId!: Types.ObjectId;

  @Prop({ type: String, enum: TRANSPORT_MODES, required: true })
  mode!: TransportMode;

  @Prop({ required: true })
  fromCityId!: string;

  @Prop({ required: true })
  toCityId!: string;

  /** Integer in the currency's smallest unit, 0 or more (team decision). */
  @Prop({ required: true, min: 0, validate: wholeNumber })
  amount!: number;

  /** A supported currency code from Countries.csv. */
  @Prop({ required: true })
  currency!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export type TransportCostDocument = HydratedDocument<TransportCost>;
export const TransportCostSchema = SchemaFactory.createForClass(TransportCost);

TransportCostSchema.index({ itineraryId: 1, dayId: 1 });
