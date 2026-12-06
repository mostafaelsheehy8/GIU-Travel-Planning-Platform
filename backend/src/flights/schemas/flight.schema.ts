import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { CabinClass, FlightStatus } from '../flight.enums';
import { SEAT_LABEL_PATTERN, SeatState } from '../seat-map';

/** Official airport IDs are IATA codes (team decision, API-CONTRACTS §7). */
export const IATA_CODE_PATTERN = /^[A-Z]{3}$/;
/** The departure date at the departure airport, used by search and FLT-03. */
export const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const wholeNumber = {
  validator: Number.isInteger,
  message: '{PATH} must be a whole number',
};
const aboveZero = {
  validator: (value: number) => value > 0,
  message: '{PATH} must be greater than 0',
};

/**
 * FLT-28. One taken seat of a cabin. Only taken seats are stored; a seat with
 * no entry is free. Changed only through FlightSeatsService, with one atomic
 * update each time (FLIGHTS-DESIGN.md §10.6). The seat map never changes the
 * cabin's counters, and the counters never change it.
 */
@Schema({ _id: false })
export class SeatAssignment {
  /** A label of the cabin's layout, e.g. "12C" (seat-map.ts). */
  @Prop({ required: true, match: SEAT_LABEL_PATTERN })
  seat!: string;

  /** Member 3's FlightBooking document (one leg of a trip). */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  bookingId!: Types.ObjectId;

  /** held: a Pending Payment booking; booked: paid. */
  @Prop({ type: String, enum: ['held', 'booked'], required: true })
  state!: SeatState;

  @Prop({ required: true })
  updatedAt!: Date;
}

export const SeatAssignmentSchema =
  SchemaFactory.createForClass(SeatAssignment);

/**
 * FLT-04. Embedded because a cabin belongs to one flight. Only Member 3 changes
 * seatsBooked and only Members 3 and 6 change seatsHeld, always with one atomic
 * $inc that also moves seatsAvailable by the same amount.
 */
@Schema()
export class Cabin {
  _id!: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(CabinClass), required: true })
  class!: CabinClass;

  @Prop({ required: true, min: 1, validate: wholeNumber })
  totalSeats!: number;

  @Prop({ default: 0, min: 0, validate: wholeNumber })
  seatsBooked!: number;

  @Prop({ default: 0, min: 0, validate: wholeNumber })
  seatsHeld!: number;

  /** Stored so search and holds can filter with one indexed condition. */
  @Prop({
    min: 0,
    validate: wholeNumber,
    default(this: Cabin) {
      return this.totalSeats - this.seatsBooked - this.seatsHeld;
    },
  })
  seatsAvailable!: number;

  /** USD cents. */
  @Prop({ required: true, min: 1, validate: wholeNumber })
  price!: number;

  @Prop({ required: true, min: 0, validate: wholeNumber })
  freeBagsPerPassenger!: number;

  /** Also the weight limit of each extra bag (FLT-08). */
  @Prop({ required: true, validate: aboveZero })
  maxBagWeightKg!: number;

  /**
   * FLT-28: the taken seats. Flights saved before seat selection have no such
   * field; the default fills it when a document is read, so nothing is
   * migrated. A seat appears at most once (a safety net: the atomic filter in
   * FlightSeatsService is the real guard, and validators don't run on its
   * updates).
   */
  @Prop({
    type: [SeatAssignmentSchema],
    default: [],
    validate: {
      validator: (seats: SeatAssignment[]) =>
        new Set(seats.map((item) => item.seat)).size === seats.length,
      message: 'A seat can be assigned only once per cabin',
    },
  })
  seatAssignments!: SeatAssignment[];
}

export const CabinSchema = SchemaFactory.createForClass(Cabin);

CabinSchema.path('seatsAvailable').validate(function (
  this: Cabin,
  value: number,
) {
  return value === this.totalSeats - this.seatsBooked - this.seatsHeld;
}, 'seatsAvailable must equal totalSeats - seatsBooked - seatsHeld');

/**
 * FLT-03, FLT-30. Times are stored in UTC. Rules that need the reference data
 * or the clock (listed airports, non-past departure) are checked by the service.
 */
@Schema({ timestamps: true })
export class Flight {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Airline', required: true })
  airlineId!: Types.ObjectId;

  /** Trimmed and uppercased, so "ms101" cannot get around the duplicate rule. */
  @Prop({ required: true, trim: true, uppercase: true })
  flightNumber!: string;

  @Prop({ required: true, match: IATA_CODE_PATTERN })
  departureAirport!: string;

  @Prop({
    required: true,
    match: IATA_CODE_PATTERN,
    validate: {
      validator(this: Flight, value: string) {
        return value !== this.departureAirport;
      },
      message: 'arrivalAirport must differ from departureAirport',
    },
  })
  arrivalAirport!: string;

  @Prop({ required: true })
  departureTimeUtc!: Date;

  @Prop({
    required: true,
    validate: {
      validator(this: Flight, value: Date) {
        return value.getTime() > this.departureTimeUtc?.getTime();
      },
      message: 'arrivalTimeUtc must be after departureTimeUtc',
    },
  })
  arrivalTimeUtc!: Date;

  /**
   * GEN-06: each airport's IANA time zone, copied from the reference data when
   * the airports are set, so responses can show local times without a lookup.
   */
  @Prop({ required: true })
  departureTimeZone!: string;

  @Prop({ required: true })
  arrivalTimeZone!: string;

  @Prop({ required: true, match: LOCAL_DATE_PATTERN })
  departureLocalDate!: string;

  /** arrivalTimeUtc - departureTimeUtc. */
  @Prop({ required: true, min: 1, validate: wholeNumber })
  durationMinutes!: number;

  @Prop({
    type: String,
    enum: Object.values(FlightStatus),
    default: FlightStatus.SCHEDULED,
  })
  status!: FlightStatus;

  @Prop({
    type: [CabinSchema],
    default: [],
    validate: {
      validator: (cabins: Cabin[]) =>
        new Set(cabins.map((cabin) => cabin.class)).size === cabins.length,
      message: 'Each cabin class can be used only once per flight',
    },
  })
  cabins!: Cabin[];

  @Prop()
  cancelledAt?: Date;

  createdAt!: Date;
  updatedAt!: Date;
}

export type FlightDocument = HydratedDocument<Flight>;
export const FlightSchema = SchemaFactory.createForClass(Flight);

/** FLT-03: one flight number per airline and local departure date. */
FlightSchema.index(
  { airlineId: 1, flightNumber: 1, departureLocalDate: 1 },
  { unique: true },
);
/**
 * The airline dashboard's list (GET /api/airlines/:id/flights): one
 * airline's flights, optionally of one status, newest departure first.
 */
FlightSchema.index({ airlineId: 1, status: 1, departureTimeUtc: -1 });
/** FLT-11: search by route, local date and status. */
FlightSchema.index({
  departureAirport: 1,
  arrivalAirport: 1,
  departureLocalDate: 1,
  status: 1,
});
