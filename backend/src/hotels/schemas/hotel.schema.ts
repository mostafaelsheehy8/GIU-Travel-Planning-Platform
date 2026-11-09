import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** HTL-09: "HH:mm", 24-hour, hotel local time (agreed with Member 5). */
export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** GEN-08: at most 5 photos per hotel. */
export const MAX_HOTEL_PHOTOS = 5;

const wholeNumber = {
  validator: Number.isInteger,
  message: '{PATH} must be a whole number',
};

/**
 * HTL-10. Named daysBefore to match ProviderPolicy in payment.ports.ts.
 * refundPercent may have decimals, the same as airline tiers (team decision).
 */
@Schema({ _id: false })
export class HotelCancellationTier {
  @Prop({ required: true, min: 0, validate: wholeNumber })
  daysBefore!: number;

  @Prop({ required: true, min: 0, max: 100 })
  refundPercent!: number;
}

const HotelCancellationTierSchema = SchemaFactory.createForClass(
  HotelCancellationTier,
);

/** HTL-09, HTL-10. Embedded because the hotel owns it. Unset until the moderator saves it. */
@Schema({ _id: false })
export class HotelPolicy {
  @Prop({ type: String, default: null, match: TIME_OF_DAY_PATTERN })
  checkInTime!: string | null;

  @Prop({ type: String, default: null, match: TIME_OF_DAY_PATTERN })
  checkOutTime!: string | null;

  /** Empty means a 0% refund under the FLT-09 rule. */
  @Prop({
    type: [HotelCancellationTierSchema],
    default: [],
    validate: {
      validator: (tiers: HotelCancellationTier[]) =>
        new Set(tiers.map((tier) => tier.daysBefore)).size === tiers.length,
      message: 'Each daysBefore threshold must be unique',
    },
  })
  cancellationTiers!: HotelCancellationTier[];
}

const HotelPolicySchema = SchemaFactory.createForClass(HotelPolicy);

/** GEN-08. The file itself is stored by Member 6's upload service. */
@Schema()
export class HotelPhoto {
  @Prop({ required: true })
  url!: string;
}

const HotelPhotoSchema = SchemaFactory.createForClass(HotelPhoto);

/** HTL-01. Rooms are a separate collection; see room.schema.ts. */
@Schema({ timestamps: true })
export class Hotel {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, trim: true })
  address!: string;

  /** Official Cities.csv id, for example "cairo". */
  @Prop({ required: true })
  cityId!: string;

  /** Taken from the city, never entered (Countries.csv code, for example "EG"). */
  @Prop({ required: true })
  countryCode!: string;

  @Prop({ trim: true })
  description?: string;

  /** A whole number from 1 to 5 (team default, HOTELS-DESIGN.md section 9). */
  @Prop({ required: true, min: 1, max: 5, validate: wholeNumber })
  starClass!: number;

  @Prop({ type: [String], default: [] })
  amenities!: string[];

  @Prop({
    type: [HotelPhotoSchema],
    default: [],
    validate: {
      validator: (photos: HotelPhoto[]) => photos.length <= MAX_HOTEL_PHOTOS,
      message: `A hotel can have at most ${MAX_HOTEL_PHOTOS} photos`,
    },
  })
  photos!: HotelPhoto[];

  /** ACC-15: false hides the hotel from search and blocks new reservations. */
  @Prop({ default: true })
  isActive!: boolean;

  @Prop({ type: HotelPolicySchema, default: () => ({}) })
  policy!: HotelPolicy;

  createdAt!: Date;
  updatedAt!: Date;
}

export type HotelDocument = HydratedDocument<Hotel>;
export const HotelSchema = SchemaFactory.createForClass(Hotel);

// Member 5's search filters active hotels by city or by country (HTL-11).
HotelSchema.index({ cityId: 1, isActive: 1 });
HotelSchema.index({ countryCode: 1, isActive: 1 });
