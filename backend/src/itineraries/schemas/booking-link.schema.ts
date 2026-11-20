import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

/** ITN-27: the kinds of booking that can be linked to an itinerary day. */
export const LINKED_BOOKING_TYPES = ['flight', 'hotel'] as const;
export type LinkedBookingType = (typeof LINKED_BOOKING_TYPES)[number];

/**
 * ITN-27 (Bonus): a booked flight trip or hotel stay linked to one itinerary
 * day. Only the reference is stored; the booking's amount and status are read
 * again from Members 3 and 5 every time (team decision), so a cancelled
 * booking drops out of the budget and nothing is copied.
 */
@Schema({ collection: 'itinerary_booking_links', timestamps: true })
export class BookingLink {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true, index: true })
  itineraryId!: Types.ObjectId;

  /** The day it is linked to; deleting the day deletes the link. */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  dayId!: Types.ObjectId;

  /** The itinerary owner, who owns the booking. */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: LINKED_BOOKING_TYPES })
  type!: LinkedBookingType;

  /**
   * The flight trip's outbound booking id, or the hotel reservation id, as
   * the booking module returns it, so one trip is stored the same way
   * whichever leg was sent.
   */
  @Prop({ required: true })
  bookingId!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export type BookingLinkDocument = HydratedDocument<BookingLink>;
export const BookingLinkSchema = SchemaFactory.createForClass(BookingLink);
// A booking is linked to an itinerary at most once; other itineraries may
// link it too (team decision).
BookingLinkSchema.index(
  { itineraryId: 1, type: 1, bookingId: 1 },
  { unique: true },
);
