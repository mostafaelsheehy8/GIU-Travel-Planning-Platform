import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { PLATFORM_CURRENCY } from '../common/currency';
import {
  BOOKING_STATUSES,
  BookingStatus,
} from '../integration/integration.ports';

@Schema({ _id: false })
export class FlightBookingPolicySnapshot {
  @Prop({ required: true })
  providerId!: string;

  @Prop({ required: true })
  providerName!: string;

  @Prop({ type: [Object], default: [] })
  cancellationTiers!: { daysBefore: number; refundPercent: number }[];

  @Prop({ type: Object, default: null })
  baggage?: {
    freeBags: number;
    maxWeightKg: number;
    extraBagPrice: number;
    maxExtraBags: number;
  };
}

export const FlightBookingPolicySnapshotSchema = SchemaFactory.createForClass(
  FlightBookingPolicySnapshot,
);

@Schema({ _id: true })
export class FlightBookingPassenger {
  _id!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  fullName!: string;

  @Prop({ required: true })
  dateOfBirth!: Date;

  @Prop({ required: true, trim: true })
  passportOrIdNumber!: string;

  @Prop({ type: String, required: true, enum: ['adult', 'child', 'infant'] })
  type!: 'adult' | 'child' | 'infant';

  @Prop({ required: true, min: 0 })
  baggageBags!: number;

  @Prop({ required: true, min: 0 })
  baggageWeightKg!: number;

  @Prop({ required: true, min: 0 })
  baggageFee!: number;
}

export const FlightBookingPassengerSchema = SchemaFactory.createForClass(
  FlightBookingPassenger,
);

/** FLT-28: one passenger's chosen seat on a segment's flight. */
@Schema({ _id: false })
export class FlightBookingSeatAssignment {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  passengerId!: Types.ObjectId;

  /** Seat label in the segment's cabin, e.g. "12C" (FLIGHTS-DESIGN 10.3). */
  @Prop({ required: true })
  seat!: string;
}

export const FlightBookingSeatAssignmentSchema = SchemaFactory.createForClass(
  FlightBookingSeatAssignment,
);

@Schema({ _id: true })
export class FlightBookingSegment {
  _id!: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Flight',
    required: true,
  })
  flightId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  cabinId!: Types.ObjectId;

  @Prop({ required: true })
  departureTimeUtc!: Date;

  @Prop({ required: true })
  arrivalTimeUtc!: Date;

  @Prop({ required: true })
  startDate!: Date;

  @Prop({ required: true })
  endDate!: Date;

  @Prop({ required: true, min: 0 })
  seatsHeld!: number;

  @Prop({ required: true, min: 0 })
  seatsBooked!: number;

  @Prop({ required: true, min: 0 })
  cabinFare!: number;

  /**
   * FLT-28 (Bonus): who sits where on this segment's flight. Optional: any,
   * some or no passengers may have a seat; infants never do.
   */
  @Prop({ type: [FlightBookingSeatAssignmentSchema], default: [] })
  seatAssignments!: FlightBookingSeatAssignment[];
}

export const FlightBookingSegmentSchema =
  SchemaFactory.createForClass(FlightBookingSegment);

export const CHANGE_STATUSES = [
  'Pending Payment',
  'Confirmed',
  'Expired',
] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];

/**
 * FLT-27 (Bonus): moving one leg of a Confirmed booking to another flight on
 * the same route, cabin class and airline. A change that costs more waits in
 * Pending Payment (seats held on the new flight for 10 minutes) until the
 * difference is paid; a change that costs the same or less is Confirmed at
 * once. Its `_id` is the change id payments use.
 */
@Schema({ _id: true })
export class FlightBookingChange {
  _id!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: CHANGE_STATUSES })
  status!: ChangeStatus;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  fromFlightId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  fromCabinId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  toFlightId!: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  toCabinId!: Types.ObjectId;

  /** Seats moved: one per adult or child (infants take none). */
  @Prop({ required: true, min: 1 })
  seats!: number;

  /** Fares of every passenger on the old and new flight, in cents. */
  @Prop({ required: true, min: 0 })
  oldFare!: number;

  @Prop({ required: true, min: 0 })
  newFare!: number;

  /** The new cabin's fare per seat when the change was made, in cents. */
  @Prop({ required: true, min: 0 })
  toCabinFare!: number;

  /** newFare - oldFare: paid when positive, refunded when negative. */
  @Prop({ required: true })
  difference!: number;

  /** End of the seat hold while the difference is unpaid; null otherwise. */
  @Prop({ type: Date, default: null })
  holdExpiresAt!: Date | null;

  /** The refund for a cheaper flight, in cents (0 if none). */
  @Prop({ default: 0, min: 0 })
  refundAmount!: number;

  @Prop({ default: false })
  refundIssued!: boolean;

  @Prop({ required: true })
  createdAt!: Date;

  @Prop({ type: Date, default: null })
  confirmedAt!: Date | null;

  /**
   * FLT-28: seats the leg had on the old flight. Once the change is applied
   * they are freed (the new flight has its own seat map, and the user picks
   * new seats with PATCH /seat); false until that release succeeded, and the
   * completion job retries it.
   */
  @Prop({ type: [String], default: [] })
  oldSeats!: string[];

  @Prop({ type: Boolean, default: true })
  oldSeatsReleased!: boolean;
}

export const FlightBookingChangeSchema =
  SchemaFactory.createForClass(FlightBookingChange);

@Schema({ timestamps: true })
export class FlightBooking {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId!: Types.ObjectId;

  @Prop({ required: true })
  providerId!: string;

  @Prop({ type: String, required: true, enum: BOOKING_STATUSES, index: true })
  status!: BookingStatus;

  @Prop({ type: String, default: null, index: true })
  reference!: string | null;

  @Prop({ required: true, min: 0 })
  totalAmount!: number;

  @Prop({ required: true, default: PLATFORM_CURRENCY })
  currency!: string;

  @Prop({ required: true, index: true })
  holdExpiresAt!: Date;

  @Prop({ type: Date, default: null })
  confirmedAt!: Date | null;

  @Prop({ type: Date, default: null })
  cancelledAt!: Date | null;

  @Prop({ type: Date, default: null })
  completedAt!: Date | null;

  @Prop({ type: [FlightBookingPassengerSchema], required: true })
  passengers!: FlightBookingPassenger[];

  @Prop({ type: [FlightBookingSegmentSchema], required: true })
  segments!: FlightBookingSegment[];

  @Prop({ required: true, index: true })
  datesStart!: Date;

  @Prop({ required: true })
  datesEnd!: Date;

  @Prop({ type: String, default: null, index: true })
  roundTripGroupId!: string | null;

  @Prop({ type: [FlightBookingPolicySnapshotSchema], default: [] })
  policySnapshots!: FlightBookingPolicySnapshot[];

  /**
   * The booking id the payment was made under (PAY-01). A round trip has one
   * payment for both legs, stored under whichever leg was paid, so its refund
   * must go to that id. Set on every leg by confirmPaid.
   */
  @Prop({ type: String, default: null })
  paidBookingId!: string | null;

  /**
   * FLT-26, FLT-06: the refund owed for the whole trip, in cents, the same on
   * every leg of a round trip. Stored when the booking is cancelled so that a
   * refund that failed can be sent again.
   */
  @Prop({ type: Number, default: null, min: 0 })
  refundAmount!: number | null;

  @Prop({ type: Number, default: null, min: 0, max: 100 })
  refundPercent!: number | null;

  /** FLT-27: every change of this leg, the newest last. */
  @Prop({ type: [FlightBookingChangeSchema], default: [] })
  changes!: FlightBookingChange[];

  /**
   * FLT-28: true once the chosen seats were freed after the booking expired
   * or was cancelled. Until then the completion job retries the release, so
   * a seat is never left held by a dead booking.
   */
  @Prop({ type: Boolean, default: false })
  seatsReleased!: boolean;

  /** True once the refund for refundAmount has been handed to payments. */
  @Prop({ type: Boolean, default: false })
  refundIssued!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export type FlightBookingDocument = HydratedDocument<FlightBooking>;
export const FlightBookingSchema = SchemaFactory.createForClass(FlightBooking);

FlightBookingSchema.index({ userId: 1, datesStart: -1, _id: 1 });
FlightBookingSchema.index({ status: 1, holdExpiresAt: 1 });
FlightBookingSchema.index({ 'segments.flightId': 1, status: 1 });
// GEN-11: the completion job and cancellation retries look up by status.
FlightBookingSchema.index({ status: 1, refundIssued: 1 });
// FLT-27: payments find a change by its id; the expiry job finds held ones.
FlightBookingSchema.index({ 'changes._id': 1 });
FlightBookingSchema.index({ 'changes.status': 1, 'changes.holdExpiresAt': 1 });
