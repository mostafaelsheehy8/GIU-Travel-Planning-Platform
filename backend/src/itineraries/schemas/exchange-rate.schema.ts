import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { DATE_ONLY_PATTERN } from './itinerary.schema';

/** Rates are stored against one base currency; other pairs go through it. */
export const FX_BASE_CURRENCY = 'USD';

/**
 * ITN-18: the exchange rates fetched for one day, cached in the database.
 * One document per Cairo day (team decision: date-only rules use the platform
 * time zone). If the API is unavailable, the newest document is used instead.
 */
@Schema({ collection: 'exchangerates', versionKey: false })
export class ExchangeRate {
  @Prop({ required: true, default: FX_BASE_CURRENCY })
  base!: string;

  /** The Cairo day the rates were fetched on, YYYY-MM-DD. Shown as the rate date. */
  @Prop({ required: true, match: DATE_ONLY_PATTERN })
  rateDate!: string;

  /** Units of each currency per 1 unit of the base, for example { EGP: 53.3 }. */
  @Prop({ type: Object, required: true })
  rates!: Record<string, number>;

  @Prop({ required: true })
  fetchedAt!: Date;
}

export type ExchangeRateDocument = HydratedDocument<ExchangeRate>;
export const ExchangeRateSchema = SchemaFactory.createForClass(ExchangeRate);

// One set of rates per day; also lets two servers fetching at once store one row.
ExchangeRateSchema.index({ base: 1, rateDate: 1 }, { unique: true });
