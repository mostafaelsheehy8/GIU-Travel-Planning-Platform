import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { Itinerary } from './itinerary.schema';

/** ITN-14: the four daily budget categories. Intercity transport is ITN-16. */
export const BUDGET_CATEGORIES = [
  'food',
  'accommodation',
  'in_city_transport',
  'activities',
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const wholeNumber = {
  validator: Number.isInteger,
  message: '{PATH} must be a whole number',
};

/**
 * ITN-14. A separate collection, because the specification gives budget
 * entries their own routes (/api/budgets/:id). A day may have any number of
 * entries in the same category (team decision). Deleted with its day or
 * itinerary (ITN-07).
 */
@Schema({ timestamps: true })
export class BudgetEntry {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: Itinerary.name,
    required: true,
  })
  itineraryId!: Types.ObjectId;

  /** The _id of a day embedded in the itinerary. */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  dayId!: Types.ObjectId;

  @Prop({ type: String, enum: BUDGET_CATEGORIES, required: true })
  category!: BudgetCategory;

  /** Integer in the currency's smallest unit, 0 or more (team decision). */
  @Prop({ required: true, min: 0, validate: wholeNumber })
  amount!: number;

  /** A supported currency code from Countries.csv. */
  @Prop({ required: true })
  currency!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export type BudgetEntryDocument = HydratedDocument<BudgetEntry>;
export const BudgetEntrySchema = SchemaFactory.createForClass(BudgetEntry);

BudgetEntrySchema.index({ itineraryId: 1, dayId: 1 });
