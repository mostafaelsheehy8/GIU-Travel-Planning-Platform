import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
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
}

export const FlightBookingSegmentSchema = SchemaFactory.createForClass(
  FlightBookingSegment,
);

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

  @Prop({ required: true, default: 'USD' })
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

  createdAt!: Date;
  updatedAt!: Date;
}

export type FlightBookingDocument = HydratedDocument<FlightBooking>;
export const FlightBookingSchema = SchemaFactory.createForClass(FlightBooking);

FlightBookingSchema.index({ userId: 1, datesStart: -1, _id: 1 });
FlightBookingSchema.index({ status: 1, holdExpiresAt: 1 });
FlightBookingSchema.index({ 'segments.flightId': 1, status: 1 });
