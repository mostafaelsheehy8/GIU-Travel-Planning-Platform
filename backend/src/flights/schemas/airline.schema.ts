import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** Team decision: letters and digits only, 2 or 3 characters, uppercase. */
export const AIRLINE_CODE_PATTERN = /^[A-Z0-9]{2,3}$/;

const wholeNumber = {
  validator: Number.isInteger,
  message: '{PATH} must be a whole number',
};

/** FLT-08. Each extra bag has the cabin's maxBagWeightKg as its weight limit. */
@Schema({ _id: false })
export class BaggagePolicy {
  /** USD cents. */
  @Prop({ required: true, min: 1, validate: wholeNumber })
  extraBagPrice!: number;

  @Prop({ required: true, min: 0, validate: wholeNumber })
  maxExtraBagsPerPassenger!: number;
}

const BaggagePolicySchema = SchemaFactory.createForClass(BaggagePolicy);

/** FLT-09. */
@Schema({ _id: false })
export class CancellationTier {
  @Prop({ required: true, min: 0, validate: wholeNumber })
  daysBeforeDeparture!: number;

  @Prop({ required: true, min: 0, max: 100 })
  refundPercent!: number;
}

const CancellationTierSchema = SchemaFactory.createForClass(CancellationTier);

/**
 * FLT-01, GEN-08. The image Member 6's UploadsService.replaceLogo returns,
 * stored as it is. Clients get only `url` (as logoUrl).
 */
@Schema({ _id: false })
export class AirlineLogo {
  @Prop({ required: true })
  id!: string;

  /** Relative to the server, e.g. /uploads/airline-logos/<id>.png */
  @Prop({ required: true })
  url!: string;

  @Prop({ required: true, enum: ['image/jpeg', 'image/png'] })
  contentType!: 'image/jpeg' | 'image/png';

  /** Bytes. */
  @Prop({ required: true })
  size!: number;
}

const AirlineLogoSchema = SchemaFactory.createForClass(AirlineLogo);

/** FLT-01. Policies are embedded because the airline owns them (FLT-08, FLT-09). */
@Schema({ timestamps: true })
export class Airline {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, unique: true, match: AIRLINE_CODE_PATTERN })
  code!: string;

  /**
   * Absent until a logo is uploaded. An older string `logoUrl` field is not
   * in the schema any more, so it is ignored (it could never be set while
   * uploads returned 501).
   */
  @Prop({ type: AirlineLogoSchema })
  logo?: AirlineLogo;

  /** ACC-15: false hides the airline from search and blocks new bookings. */
  @Prop({ default: true })
  isActive!: boolean;

  /** Absent means no extra bags are allowed, the same as a maximum of 0. */
  @Prop({ type: BaggagePolicySchema })
  baggagePolicy?: BaggagePolicy;

  @Prop({ type: [CancellationTierSchema], default: [] })
  cancellationTiers!: CancellationTier[];

  createdAt!: Date;
  updatedAt!: Date;
}

export type AirlineDocument = HydratedDocument<Airline>;
export const AirlineSchema = SchemaFactory.createForClass(Airline);
