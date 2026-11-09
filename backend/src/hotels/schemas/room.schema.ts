import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

/** A date with no time, as agreed for hotel dates: "YYYY-MM-DD". */
export const DATE_ONLY_PATTERN =
  /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const wholeNumber = {
  validator: Number.isInteger,
  message: '{PATH} must be a whole number',
};

/**
 * Nights [startDate, endDate): endDate is the first night NOT included, the
 * same rule as a stay [checkIn, checkOut). Agreed with Member 5.
 * Used for bookable ranges (HTL-04) and blocks (HTL-06).
 */
@Schema()
export class DateRange {
  @Prop({ required: true, match: DATE_ONLY_PATTERN })
  startDate!: string;

  @Prop({
    required: true,
    match: DATE_ONLY_PATTERN,
    validate: {
      // Dates in this format compare correctly as strings. In update queries
      // `this` is the query, not the range; the service checks the order there.
      validator(this: Partial<DateRange> | undefined, endDate: string) {
        const startDate = this?.startDate;
        return typeof startDate !== 'string' || endDate > startDate;
      },
      message: 'endDate must be after startDate',
    },
  })
  endDate!: string;
}

export const DateRangeSchema = SchemaFactory.createForClass(DateRange);

/** HTL-03: an individually bookable unit of one hotel. */
@Schema({ timestamps: true })
export class Room {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Hotel',
    required: true,
  })
  hotelId!: Types.ObjectId;

  /** Room number or name, unique within the hotel, ignoring case. */
  @Prop({ required: true, trim: true })
  name!: string;

  /** Free text, for example "Double" or "Suite" (team default). */
  @Prop({ required: true, trim: true })
  type!: string;

  @Prop({ required: true, min: 1, validate: wholeNumber })
  beds!: number;

  @Prop({ required: true, min: 1, validate: wholeNumber })
  maxOccupancy!: number;

  /** USD cents (PAY-04). Reservations keep their own copy (Member 5). */
  @Prop({ required: true, min: 1, validate: wholeNumber })
  pricePerNight!: number;

  /** HTL-06: false excludes the room from search. */
  @Prop({ default: true })
  isActive!: boolean;

  /** HTL-04: never overlapping. No range means the room is not bookable. */
  @Prop({ type: [DateRangeSchema], default: [] })
  availability!: DateRange[];

  /** HTL-06. Each block also holds room-night locks in Member 5's collection. */
  @Prop({ type: [DateRangeSchema], default: [] })
  blocks!: DateRange[];

  /**
   * Goes up by one on every change to `availability` or `blocks`. A change is
   * saved only if the number is still the one it read, so two changes to the
   * same room at the same time cannot overwrite each other.
   */
  @Prop({ default: 0 })
  rangesVersion!: number;

  createdAt!: Date;
  updatedAt!: Date;
}

export type RoomDocument = HydratedDocument<Room>;
export const RoomSchema = SchemaFactory.createForClass(Room);

/** Case-insensitive collation, so "101A" and "101a" count as the same name. */
export const ROOM_NAME_COLLATION = { locale: 'en', strength: 2 } as const;

RoomSchema.index(
  { hotelId: 1, name: 1 },
  { unique: true, collation: ROOM_NAME_COLLATION },
);
// Member 5 reads a hotel's active rooms (HTL-11, HTL-15).
RoomSchema.index({ hotelId: 1, isActive: 1 });
