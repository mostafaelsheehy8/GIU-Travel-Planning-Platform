import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import {
  BOOKING_STATUSES,
  BookingStatus,
} from '../../integration/integration.ports';
import { isValidDate } from '../rules/dates';
import { MAX_CHILD_AGE } from '../rules/occupancy';

/** Agreed with Member 3: `HTL-` plus 6 random capital letters or digits. */
export const RESERVATION_REFERENCE_PATTERN = /^HTL-[A-Z0-9]{6}$/;
/** HTL-09, agreed with Member 4: 24-hour "HH:mm". */
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const wholeNumber = {
  validator: Number.isInteger,
  message: '{PATH} must be a whole number',
};
const realDate = {
  validator: isValidDate,
  message: '{PATH} must be a real date (YYYY-MM-DD)',
};

/**
 * HTL-16, HTL-05. One reserved room, copied from Member 4's room when the hold
 * is created. Later edits or deactivation of the room never change it.
 */
@Schema({ _id: false })
export class ReservedRoom {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  roomId!: Types.ObjectId;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  type!: string;

  @Prop({ required: true, min: 1, validate: wholeNumber })
  beds!: number;

  /** USD cents, the price at hold time (HTL-05). */
  @Prop({ required: true, min: 1, validate: wholeNumber })
  pricePerNight!: number;

  @Prop({ required: true, min: 0, validate: wholeNumber })
  adults!: number;

  @Prop({
    type: [Number],
    default: [],
    validate: {
      validator: (ages: number[]) =>
        ages.every(
          (age) => Number.isInteger(age) && age >= 0 && age <= MAX_CHILD_AGE,
        ),
      message: `Each child's age must be a whole number from 0 to ${MAX_CHILD_AGE}`,
    },
  })
  childAges!: number[];
}

export const ReservedRoomSchema = SchemaFactory.createForClass(ReservedRoom);

/** HTL-10 tier, the same shape as `CancellationTier` in payment.ports.ts. */
@Schema({ _id: false })
export class PolicyTier {
  @Prop({ required: true, min: 0, validate: wholeNumber })
  daysBefore!: number;

  @Prop({ required: true, min: 0, max: 100 })
  refundPercent!: number;
}

export const PolicyTierSchema = SchemaFactory.createForClass(PolicyTier);

/**
 * HTL-09, HTL-10, PAY-02. The hotel's policy copied when the hold is created,
 * so the policy the user accepts is the one used for the refund (HTL-21).
 * Times are null when the hotel has not set them yet (agreed with Member 4).
 */
@Schema({ _id: false })
export class PolicySnapshot {
  @Prop({ type: String, default: null, match: TIME_PATTERN })
  checkInTime!: string | null;

  @Prop({ type: String, default: null, match: TIME_PATTERN })
  checkOutTime!: string | null;

  @Prop({ type: [PolicyTierSchema], default: [] })
  cancellationTiers!: PolicyTier[];
}

export const PolicySnapshotSchema =
  SchemaFactory.createForClass(PolicySnapshot);

/**
 * HTL-16 to HTL-23. One reservation covers one hotel, one date range and one
 * or more rooms; it is paid and cancelled as a whole. Dates are YYYY-MM-DD
 * strings and the stay covers the nights [checkIn, checkOut).
 */
@Schema({ timestamps: true })
export class HotelReservation {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Hotel', required: true })
  hotelId!: Types.ObjectId;

  /** Copied at hold time, for history and the admin list. */
  @Prop({ required: true })
  hotelName!: string;

  @Prop({ required: true, validate: realDate })
  checkIn!: string;

  @Prop({
    required: true,
    validate: [
      realDate,
      {
        validator(this: HotelReservation, value: string) {
          return value > this.checkIn;
        },
        message: 'checkOut must be after checkIn',
      },
    ],
  })
  checkOut!: string;

  @Prop({
    type: String,
    enum: BOOKING_STATUSES,
    default: 'Pending Payment',
  })
  status!: BookingStatus;

  /** Set when the reservation is Confirmed (HTL-17); null before that. */
  @Prop({ type: String, default: null, match: RESERVATION_REFERENCE_PATTERN })
  reference!: string | null;

  /** HTL-18: the end of the 10-minute hold. Kept after payment. */
  @Prop({ required: true })
  holdExpiresAt!: Date;

  @Prop({
    type: [ReservedRoomSchema],
    validate: [
      {
        validator: (rooms: ReservedRoom[]) => rooms.length > 0,
        message: 'A reservation needs at least one room',
      },
      {
        validator: (rooms: ReservedRoom[]) =>
          new Set(rooms.map((room) => String(room.roomId))).size ===
          rooms.length,
        message: 'The same room cannot be reserved twice',
      },
    ],
  })
  rooms!: ReservedRoom[];

  /** USD cents: the sum of each room's price per night x nights (HTL-16). */
  @Prop({ required: true, min: 1, validate: wholeNumber })
  totalAmount!: number;

  @Prop({ type: PolicySnapshotSchema, required: true })
  policy!: PolicySnapshot;

  /** Member 6's payment id, set by confirmPaid. */
  @Prop()
  paymentId?: string;

  @Prop()
  confirmedAt?: Date;

  @Prop()
  cancelledAt?: Date;

  /**
   * HTL-21: the refund worked out when the user cancelled (USD cents and the
   * tier's percentage), kept so a retried refund uses the same amount.
   */
  @Prop({ min: 0, validate: wholeNumber })
  refundAmount?: number;

  @Prop({ min: 0, max: 100 })
  refundPercent?: number;

  createdAt!: Date;
  updatedAt!: Date;
}

export type HotelReservationDocument = HydratedDocument<HotelReservation>;
export const HotelReservationSchema =
  SchemaFactory.createForClass(HotelReservation);

/** HTL-17: references are unique. Reservations without one are not indexed. */
HotelReservationSchema.index(
  { reference: 1 },
  { unique: true, partialFilterExpression: { reference: { $type: 'string' } } },
);
/** HTL-20: a user's history, newest stay first. */
HotelReservationSchema.index({ userId: 1, checkIn: -1 });
/** HTL-22: a hotel's reservations for its moderator. */
HotelReservationSchema.index({ hotelId: 1, checkIn: -1 });
/** Member 4's findOverlapping and hasEverBeenReserved, by room. */
HotelReservationSchema.index({ 'rooms.roomId': 1, status: 1 });
/** GEN-11 expiry (Member 6's worker) and HTL-23 completion, by status. */
HotelReservationSchema.index({ status: 1, holdExpiresAt: 1 });
HotelReservationSchema.index({ status: 1, checkOut: 1 });
