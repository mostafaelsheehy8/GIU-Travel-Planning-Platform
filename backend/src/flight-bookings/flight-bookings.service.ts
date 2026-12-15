import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import {
  ChangePayable,
  ConfirmResult,
  NOTIFIER,
  PaymentTarget,
  REFUNDS,
  Refunds,
  RefundReason,
  RefundView,
} from '../integration/payment.ports';
import {
  AdminBookingRow,
  AdminBookingsQuery,
} from '../integration/integration.ports';
import {
  BookingsPort,
  FlightBookingView,
  FlightBookingViewStatus,
  FlightPassengerView,
  PassengerCounts,
} from '../flights/flights.ports';
import { ProviderPolicy } from '../integration/payment.ports';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { ProviderStatusService } from '../integration/provider-status.service';
import { assertTransition } from '../integration/booking-lifecycle';
import { ProviderType } from '../users/user.enums';
import { FlightsService } from '../flights/flights.service';
import { AirlinesService } from '../flights/airlines.service';
import { daysRemaining, refundPercent } from '../flights/flight-policy';
import { FlightStatus } from '../flights/flight.enums';
import { Flight } from '../flights/schemas/flight.schema';
import { SeatInventoryService } from './seat-inventory.service';
import { FlightBooking, FlightBookingDocument } from './flight-booking.schema';
import {
  BookableSegmentInput,
  BaggagePolicy,
  PassengerInput,
} from './flight-booking.types';
import { PassengerValidationService } from './passenger-validation.service';
import { FlightBookingChangesService } from './flight-booking-changes.service';
import { FlightBookingSeatsService } from './flight-booking-seats.service';
import {
  FlightBookingLegView,
  FlightBookingTripView,
  FlightLike,
  FlightsById,
  historyGroup,
  liveDeparture,
  orderLegs,
  segmentFlight,
  tripView,
} from './flight-booking-views';
import { PLATFORM_CURRENCY } from '../common/currency';

export interface NotifierPort {
  notify(
    userIds: string[],
    type:
      | 'BOOKING_CONFIRMED'
      | 'BOOKING_CANCELLED'
      | 'REFUND_UPDATED'
      | 'BOOKING_CHANGED',
    payload: Record<string, unknown>,
  ): Promise<void>;
}

export interface CreateFlightBookingInput {
  userId: string;
  providerId: string;
  segments: BookableSegmentInput[];
  passengers: PassengerInput[];
  baggagePolicy: BaggagePolicy;
  currency?: string;
  now?: Date;
  roundTripGroupId?: string;
}

export type BookingGroup = 'Upcoming' | 'Past' | 'Cancelled';

/** FLT-26: what the user sees before confirming a cancellation. */
export interface FlightCancellationQuote {
  bookingId: string;
  bookingIds: string[];
  /** Live departure of the outbound flight, which decides the tier. */
  departureTimeUtc: Date;
  daysRemaining: number;
  refundPercent: number;
  /** Cents, rounded down. */
  refundAmount: number;
  /** What was paid for the whole trip, in cents. */
  totalPaid: number;
  currency: string;
}

export interface FlightCancellationResult {
  cancelled: true;
  refundPercent: number;
  refundAmount: number;
  currency: string;
  refund: RefundView | null;
}

/** A round trip on one payment, or a one-way booking. */
type Trip = { key: string; legs: FlightBookingDocument[] };

/** FLT-29: what the airline moderator's booking list shows. */
const VIEW_STATUSES: readonly FlightBookingViewStatus[] = [
  'Confirmed',
  'Completed',
  'Cancelled',
];
/** FLT-29: the passengers who fly, for the CSV export. */
const FLYING_STATUSES: readonly FlightBookingViewStatus[] = [
  'Confirmed',
  'Completed',
];

const ACTIVE_STATUSES = ['Confirmed', 'Pending Payment'];

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class FlightBookingsService implements PaymentTarget, BookingsPort {
  private readonly logger = new Logger(FlightBookingsService.name);

  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookings: Model<FlightBooking>,
    @InjectModel(Flight.name)
    private readonly flightModel: Model<Flight>,
    @Inject(forwardRef(() => FlightsService))
    private readonly flights: FlightsService,
    private readonly airlines: AirlinesService,
    private readonly providerStatus: ProviderStatusService,
    private readonly inventory: SeatInventoryService,
    private readonly passengerValidation: PassengerValidationService,
    private readonly changes: FlightBookingChangesService,
    @Inject(NOTIFIER) private readonly notifier: NotifierPort,
    @Optional() @Inject(REFUNDS) private readonly refunds?: Refunds,
    // FLT-28 (Bonus): optional, so modules that stand in for parts of the app
    // still build; booking without seats never needs it.
    @Optional() private readonly seats?: FlightBookingSeatsService,
  ) {}

  /** Any booking ever on the flight, including one moved off it (FLT-27). */
  async hasAnyBooking(flightId: string): Promise<boolean> {
    const id = new Types.ObjectId(flightId);
    return Boolean(
      await this.bookings.exists({
        $or: [
          { 'segments.flightId': id },
          { 'changes.fromFlightId': id },
          { 'changes.toFlightId': id },
        ],
      }),
    );
  }

  /** FLT-27: PaymentTarget, for paying a change's fare difference. */
  getChangePayable(changeId: string): Promise<ChangePayable | null> {
    return this.changes.getChangePayable(changeId);
  }

  /** FLT-27: PaymentTarget, from the verified Stripe webhook. */
  confirmChangePaid(changeId: string, paymentId: string) {
    return this.changes.confirmChangePaid(changeId, paymentId);
  }

  async getConfirmedPassengerUserIds(flightId: string): Promise<string[]> {
    const userIds = await this.bookings
      .find({
        'segments.flightId': new Types.ObjectId(flightId),
        status: 'Confirmed',
      })
      .distinct('userId');
    return userIds.map((userId) => userId.toString());
  }

  seatsNeeded(passengers: PassengerCounts): number {
    return passengers.adults + (passengers.children ?? 0);
  }

  /**
   * FLT-29: the bookings an airline moderator sees on one flight. Only paid
   * bookings (they have a reference) in Confirmed, Completed or Cancelled;
   * oldest confirmation first. Member 2's FlightsService checks the
   * moderator owns the flight before calling this.
   */
  async listForFlight(
    flightId: string,
    page: number,
  ): Promise<Page<FlightBookingView>> {
    const filter = this.flightViewFilter(flightId, VIEW_STATUSES);
    const [rows, total] = await Promise.all([
      this.bookings
        .find(filter)
        .sort({ confirmedAt: 1, _id: 1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.bookings.countDocuments(filter),
    ]);
    const data = rows.map((booking) => {
      const segment = this.segmentFor(booking, flightId);
      return {
        id: booking.id as string,
        reference: booking.reference as string,
        status: booking.status as FlightBookingViewStatus,
        cabinId: segment.cabinId.toString(),
        seats: segment.seatsBooked,
        passengerNames: booking.passengers.map((p) => p.fullName),
      };
    });
    return toPage(data, total, page);
  }

  /**
   * FLT-29: one row per passenger of the Confirmed and Completed bookings on
   * the flight (the people who fly), for the CSV export. Same order as
   * listForFlight, passengers in the order they were entered.
   */
  async listPassengersForFlight(
    flightId: string,
  ): Promise<FlightPassengerView[]> {
    const rows = await this.bookings
      .find(this.flightViewFilter(flightId, FLYING_STATUSES))
      .sort({ confirmedAt: 1, _id: 1 });
    return rows.flatMap((booking) => {
      const cabinId = this.segmentFor(booking, flightId).cabinId.toString();
      return booking.passengers.map((passenger) => ({
        reference: booking.reference as string,
        status: booking.status as FlightBookingViewStatus,
        cabinId,
        fullName: passenger.fullName,
        type: passenger.type,
      }));
    });
  }

  private flightViewFilter(
    flightId: string,
    statuses: readonly FlightBookingViewStatus[],
  ): Record<string, unknown> {
    return {
      'segments.flightId': new Types.ObjectId(flightId),
      status: { $in: statuses },
      reference: { $ne: null },
    };
  }

  /** The segment of a booking on this flight (a round trip stores one per leg). */
  private segmentFor(booking: FlightBookingDocument, flightId: string) {
    const segment = booking.segments.find(
      (s) => s.flightId.toString() === flightId,
    );
    // The query matched on segments.flightId, so the segment is always there.
    return segment!;
  }

  /**
   * FLT-19, FLT-22, FLT-12, FLT-21. Holds the seats and returns the booking
   * summary: a one-way trip as one object, a round trip as its two legs. Each
   * segment carries the flight number, airports, local times and cabin class,
   * and `tripTotalAmount` is the total for the whole trip.
   */
  async createPendingForUser(
    userId: string,
    input: {
      segments: {
        flightId: string;
        cabinId: string;
        seats?: { passenger: number; seat: string }[];
      }[];
      passengers: PassengerInput[];
    },
  ): Promise<FlightBookingTripView | FlightBookingLegView[]> {
    if (input.segments.length < 1 || input.segments.length > 2) {
      throw new BadRequestException(
        'A booking has one segment (one-way) or two (round trip)',
      );
    }
    const bookable = await Promise.all(
      input.segments.map((segment) =>
        this.flights.findBookable(segment.flightId, segment.cabinId),
      ),
    );
    if (bookable.length === 2) {
      this.assertRoundTrip(bookable[0].flight, bookable[1].flight);
    }
    const first = bookable[0];
    const providerId = first.flight.airlineId.toString();
    const policy = {
      freeBags: first.cabin.freeBagsPerPassenger,
      maxWeightKg: first.cabin.maxBagWeightKg,
      extraBagPrice: first.airline.baggagePolicy?.extraBagPrice ?? 0,
      maxExtraBags: first.airline.baggagePolicy?.maxExtraBagsPerPassenger ?? 0,
    };
    const segments = input.segments.map((segment, index) => ({
      ...segment,
      flight: bookable[index].flight,
      cabin: bookable[index].cabin,
    }));
    const flights: FlightsById = new Map(
      bookable.map(({ flight }) => [
        flight._id.toString(),
        flight as unknown as FlightLike,
      ]),
    );
    if (segments.length === 1) {
      const booking = await this.createPending({
        userId,
        providerId,
        segments,
        passengers: input.passengers,
        baggagePolicy: policy,
      });
      return tripView([booking], flights);
    }

    const roundTripGroupId = new Types.ObjectId().toString();
    const created: FlightBookingDocument[] = [];
    try {
      for (const segment of segments) {
        created.push(
          await this.createPending({
            userId,
            providerId: segment.flight.airlineId.toString(),
            segments: [segment],
            passengers: input.passengers,
            baggagePolicy: policy,
            roundTripGroupId,
          }),
        );
      }
    } catch (error) {
      await Promise.all(
        created.map((booking) => this.cancelPendingWithoutRefund(booking)),
      );
      throw error;
    }
    const trip = tripView(created, flights);
    return trip.legs.map((leg) => ({
      ...leg,
      tripTotalAmount: trip.tripTotalAmount,
      bookingIds: trip.bookingIds,
    }));
  }

  /**
   * FLT-12(a): the return leg flies the reverse route and leaves after the
   * outbound flight lands.
   */
  private assertRoundTrip(
    outbound: Pick<
      Flight,
      'departureAirport' | 'arrivalAirport' | 'arrivalTimeUtc'
    >,
    inbound: Pick<
      Flight,
      'departureAirport' | 'arrivalAirport' | 'departureTimeUtc'
    >,
  ): void {
    if (
      inbound.departureAirport !== outbound.arrivalAirport ||
      inbound.arrivalAirport !== outbound.departureAirport
    ) {
      throw new BadRequestException(
        'The return flight must fly the reverse route of the outbound flight',
      );
    }
    if (
      inbound.departureTimeUtc.getTime() < outbound.arrivalTimeUtc.getTime()
    ) {
      throw new BadRequestException(
        'The return flight must depart after the outbound flight lands',
      );
    }
  }

  async createPending(
    input: CreateFlightBookingInput,
  ): Promise<FlightBookingDocument> {
    if (input.segments.length === 0) {
      throw new BadRequestException('At least one flight segment is required');
    }
    await this.providerStatus.assertBookable(
      ProviderType.AIRLINE,
      input.providerId,
    );
    for (const segment of input.segments) {
      await this.flights.findBookable(segment.flightId, segment.cabinId);
    }

    const firstCabin = input.segments[0].cabin;
    const pricing = this.passengerValidation.validateAndPrice(
      input.passengers,
      firstCabin.price,
      input.baggagePolicy,
      input.now,
    );
    const now = input.now ?? new Date();
    const holdExpiresAt = new Date(now.getTime() + 10 * 60 * 1000);
    const heldSegments: BookableSegmentInput[] = [];

    // FLT-28: ids come first, so the chosen seats can be reserved for this
    // booking before it is stored, and the counts are checked (400) before
    // anything is held.
    const bookingId = new Types.ObjectId();
    const passengers = pricing.passengers.map((passenger) => ({
      _id: new Types.ObjectId(),
      type: passenger.type,
      passenger,
    }));
    const seatAssignments = input.segments.map((segment) => {
      if (!segment.seats?.length) return [];
      if (!this.seats) {
        throw new NotImplementedException('Seat selection is not available');
      }
      return this.seats.assignmentsFor(passengers, segment.seats);
    });
    const seatFlights: string[] = [];

    try {
      for (const segment of input.segments) {
        await this.inventory.hold(
          segment.flightId,
          segment.cabinId,
          pricing.seatsNeeded,
        );
        heldSegments.push(segment);
      }
      // After the counter hold (FLIGHTS-DESIGN 10.7): 409 if a seat is taken.
      for (const [index, segment] of input.segments.entries()) {
        if (seatAssignments[index].length === 0 || !this.seats) continue;
        seatFlights.push(segment.flightId);
        await this.seats.reserve(
          bookingId.toString(),
          segment.flightId,
          segment.cabinId,
          seatAssignments[index],
        );
      }

      const datesStart = input.segments.reduce(
        (earliest, segment) =>
          segment.flight.departureTimeUtc < earliest
            ? segment.flight.departureTimeUtc
            : earliest,
        input.segments[0].flight.departureTimeUtc,
      );
      const datesEnd = input.segments.reduce(
        (latest, segment) =>
          segment.flight.arrivalTimeUtc > latest
            ? segment.flight.arrivalTimeUtc
            : latest,
        input.segments[0].flight.arrivalTimeUtc,
      );

      const airline = await this.airlines.findById(input.providerId);
      const policySnapshots = airline
        ? [
            {
              providerId: input.providerId,
              providerName: airline.name,
              cancellationTiers: airline.cancellationTiers.map((tier) => ({
                daysBefore: tier.daysBeforeDeparture,
                refundPercent: tier.refundPercent,
              })),
              baggage: {
                freeBags: firstCabin.freeBagsPerPassenger,
                maxWeightKg: firstCabin.maxBagWeightKg,
                extraBagPrice: airline.baggagePolicy?.extraBagPrice ?? 0,
                maxExtraBags:
                  airline.baggagePolicy?.maxExtraBagsPerPassenger ?? 0,
              },
            },
          ]
        : [];

      return await this.bookings.create({
        _id: bookingId,
        userId: new Types.ObjectId(input.userId),
        providerId: input.providerId,
        status: 'Pending Payment',
        reference: null,
        totalAmount:
          pricing.totalAmount * input.segments.length -
          pricing.passengers.reduce(
            (sum, passenger) => sum + passenger.baggageFee,
            0,
          ) *
            (input.segments.length - 1),
        currency: input.currency ?? PLATFORM_CURRENCY,
        holdExpiresAt,
        confirmedAt: null,
        cancelledAt: null,
        completedAt: null,
        passengers: passengers.map(({ _id, passenger }) => ({
          _id,
          fullName: passenger.passenger.fullName,
          dateOfBirth: passenger.passenger.dateOfBirth,
          passportOrIdNumber: passenger.passenger.passportOrIdNumber,
          type: passenger.type,
          baggageBags: passenger.baggageBags,
          baggageWeightKg: passenger.baggageWeightKg,
          baggageFee: passenger.baggageFee,
        })),
        segments: input.segments.map((segment) => ({
          flightId: new Types.ObjectId(segment.flightId),
          cabinId: new Types.ObjectId(segment.cabinId),
          departureTimeUtc: segment.flight.departureTimeUtc,
          arrivalTimeUtc: segment.flight.arrivalTimeUtc,
          startDate: segment.flight.departureTimeUtc,
          endDate: segment.flight.arrivalTimeUtc,
          seatsHeld: pricing.seatsNeeded,
          seatsBooked: 0,
          cabinFare: segment.cabin.price,
          seatAssignments: seatAssignments[input.segments.indexOf(segment)],
        })),
        datesStart,
        datesEnd,
        roundTripGroupId: input.roundTripGroupId ?? null,
        policySnapshots,
      });
    } catch (error) {
      await Promise.all(
        heldSegments.map((segment) =>
          this.inventory.releaseHold(
            segment.flightId,
            segment.cabinId,
            pricing.seatsNeeded,
          ),
        ),
      );
      await this.seats?.releaseReserved(bookingId.toString(), seatFlights);
      throw error;
    }
  }

  private async cancelPendingWithoutRefund(
    booking: FlightBookingDocument,
  ): Promise<void> {
    const changed = await this.bookings.updateOne(
      { _id: booking._id, status: 'Pending Payment' },
      { $set: { status: 'Expired' } },
    );
    if (changed.modifiedCount !== 1) return;
    await Promise.all(
      booking.segments.map((segment) =>
        this.inventory.releaseHold(
          segment.flightId.toString(),
          segment.cabinId.toString(),
          segment.seatsHeld,
        ),
      ),
    );
    await this.seats?.release(booking);
  }

  async getPayable(bookingId: string) {
    const booking = await this.bookings.findById(bookingId).lean();
    if (!booking) return null;
    const group = booking.roundTripGroupId
      ? await this.bookings
          .find({
            roundTripGroupId: booking.roundTripGroupId,
            status: 'Pending Payment',
          })
          .lean()
      : [booking];
    return {
      id: booking._id.toString(),
      userId: booking.userId.toString(),
      status: booking.status,
      totalAmount: group.reduce((sum, item) => sum + item.totalAmount, 0),
      currency: booking.currency,
      holdExpiresAt: group.reduce(
        (earliest, item) =>
          item.holdExpiresAt < earliest ? item.holdExpiresAt : earliest,
        group[0]?.holdExpiresAt ?? booking.holdExpiresAt,
      ),
      providerIds: [...new Set(group.map((item) => item.providerId))],
    };
  }

  async confirmPaid(
    bookingId: string,
    _paymentId: string,
  ): Promise<ConfirmResult> {
    const booking = await this.bookings.findById(bookingId);
    if (!booking) return 'not_payable';
    if (booking.status === 'Confirmed' || booking.status === 'Completed') {
      // A round trip has one payment. A second payment made under the other
      // leg's id is not this booking's: payments refunds it in full as a
      // duplicate instead of keeping the money.
      return !booking.paidBookingId || booking.paidBookingId === bookingId
        ? 'already_confirmed'
        : 'paid_by_other_payment';
    }
    if (
      booking.status !== 'Pending Payment' ||
      booking.holdExpiresAt.getTime() <= Date.now()
    ) {
      return 'not_payable';
    }

    // The trip is claimed for this payment with one atomic update on its
    // outbound leg, so when two legs are paid at the same time only one
    // payment confirms the trip; the other is refunded.
    const legs = booking.roundTripGroupId
      ? await this.bookings.find({ roundTripGroupId: booking.roundTripGroupId })
      : [booking];
    const anchor = orderLegs(legs)[0];
    const claimed = await this.bookings.updateOne(
      { _id: anchor._id, status: 'Pending Payment', paidBookingId: null },
      { $set: { paidBookingId: bookingId } },
    );
    if (claimed.modifiedCount !== 1) {
      const winner = await this.bookings.findById(anchor._id).lean();
      if (winner?.paidBookingId && winner.paidBookingId !== bookingId) {
        return 'paid_by_other_payment';
      }
      if (winner?.paidBookingId !== bookingId) return 'not_payable';
      // The same payment again (a webhook retry): carry on.
    }

    const group = legs.filter((leg) => leg.status === 'Pending Payment');
    const reference = `FLT-${new Types.ObjectId().toString().slice(-10).toUpperCase()}`;
    const changed = await this.bookings.updateMany(
      {
        _id: { $in: group.map((item) => item._id) },
        status: 'Pending Payment',
      },
      {
        $set: {
          status: 'Confirmed',
          confirmedAt: new Date(),
          reference,
          // The payment is stored under this id, so refunds go to it.
          paidBookingId: booking._id.toString(),
        },
      },
    );
    if (changed.modifiedCount !== group.length) {
      return (await this.bookings.exists({
        _id: booking._id,
        status: 'Confirmed',
      }))
        ? 'already_confirmed'
        : 'not_payable';
    }

    await Promise.all(
      group
        .flatMap((item) => item.segments)
        .map((segment) =>
          this.inventory.confirm(
            segment.flightId.toString(),
            segment.cabinId.toString(),
            segment.seatsHeld,
          ),
        ),
    );
    await Promise.all(
      group.flatMap((item) =>
        item.segments.map((segment) =>
          this.bookings.updateOne(
            { _id: item._id, 'segments._id': segment._id },
            {
              $set: {
                'segments.$.seatsHeld': 0,
                'segments.$.seatsBooked': segment.seatsHeld,
              },
            },
          ),
        ),
      ),
    );
    // FLT-28: the chosen seats become booked with the counters.
    for (const item of group) await this.seats?.confirm(item);
    // FLT-23: the in-app notification carries the booking details.
    const flights = await this.flightsFor(group);
    const confirmed = orderLegs(group, flights);
    await this.notifier.notify(
      [booking.userId.toString()],
      'BOOKING_CONFIRMED',
      {
        bookingType: 'flight',
        bookingId: booking.id,
        bookingIds: confirmed.map((item) => item.id as string),
        reference,
        totalAmount: confirmed.reduce((sum, item) => sum + item.totalAmount, 0),
        currency: booking.currency,
        passengers: booking.passengers.map((passenger) => passenger.fullName),
        flights: confirmed.flatMap((item) =>
          item.segments.map((segment) => segmentFlight(segment, flights)),
        ),
      },
    );
    return 'confirmed';
  }

  async expireHolds(now: Date): Promise<string[]> {
    const expired = await this.bookings.find({
      status: 'Pending Payment',
      holdExpiresAt: { $lte: now },
    });
    const ids: string[] = [];
    for (const booking of expired) {
      const changed = await this.bookings.updateOne(
        { _id: booking._id, status: 'Pending Payment' },
        { $set: { status: 'Expired' } },
      );
      if (changed.modifiedCount !== 1) continue;
      await Promise.all(
        booking.segments.map((segment) =>
          this.inventory.releaseHold(
            segment.flightId.toString(),
            segment.cabinId.toString(),
            segment.seatsHeld,
          ),
        ),
      );
      await this.seats?.release(booking);
      ids.push(booking._id.toString());
    }
    // FLT-27: changes waiting for payment expire on the same schedule; their
    // ids let payments cancel the PaymentIntents stored under them.
    ids.push(...(await this.changes.expireChanges(now)));
    return ids;
  }

  /**
   * PAY-02: the policies of every airline in the booking. A round trip on two
   * airlines returns both, whichever leg's id is asked for.
   */
  async getPolicies(bookingId: string): Promise<ProviderPolicy[]> {
    const booking = await this.bookings.findById(bookingId).lean();
    if (!booking) return [];
    const legs = booking.roundTripGroupId
      ? await this.bookings
          .find({ roundTripGroupId: booking.roundTripGroupId })
          .sort({ datesStart: 1, _id: 1 })
          .lean()
      : [booking];
    const policies = new Map<string, ProviderPolicy>();
    for (const leg of legs) {
      for (const policy of await this.legPolicies(leg)) {
        if (!policies.has(policy.providerId)) {
          policies.set(policy.providerId, policy);
        }
      }
    }
    return [...policies.values()];
  }

  /** The leg's own snapshot, or the airline's current policy for old data. */
  private async legPolicies(
    booking: Pick<FlightBooking, 'policySnapshots' | 'providerId'>,
  ): Promise<ProviderPolicy[]> {
    if (booking.policySnapshots?.length) {
      return booking.policySnapshots.map((policy) => ({
        providerId: policy.providerId,
        providerName: policy.providerName,
        cancellationTiers: policy.cancellationTiers,
        baggage: policy.baggage ?? undefined,
      }));
    }
    const airline = await this.airlines.findById(booking.providerId);
    if (!airline) return [];
    return [
      {
        providerId: booking.providerId,
        providerName: airline.name,
        cancellationTiers: airline.cancellationTiers.map((tier) => ({
          daysBefore: tier.daysBeforeDeparture,
          refundPercent: tier.refundPercent,
        })),
        ...(airline.baggagePolicy
          ? {
              baggage: {
                freeBags: 0,
                maxWeightKg: 0,
                extraBagPrice: airline.baggagePolicy.extraBagPrice,
                maxExtraBags: airline.baggagePolicy.maxExtraBagsPerPassenger,
              },
            }
          : {}),
      },
    ];
  }

  async findUserIdsWithUpcomingConfirmedBookings(
    providerId: string,
  ): Promise<string[]> {
    const rows = await this.bookings
      .find({
        providerId,
        status: 'Confirmed',
        datesStart: { $gt: new Date() },
      })
      .distinct('userId');
    return rows.map((id) => id.toString());
  }

  async hasUpcomingConfirmedBooking(userId: string): Promise<boolean> {
    return Boolean(
      await this.bookings.exists({
        userId: new Types.ObjectId(userId),
        status: 'Confirmed',
        datesStart: { $gt: new Date() },
      }),
    );
  }

  /** ACC-12: a hold that could still be paid. */
  async hasLiveHold(userId: string, now = new Date()): Promise<boolean> {
    if (!isValidObjectId(userId)) return false;
    return Boolean(
      await this.bookings.exists({
        userId: new Types.ObjectId(userId),
        status: 'Pending Payment',
        holdExpiresAt: { $gt: now },
      }),
    );
  }

  /**
   * FLT-25: the user's bookings in one history group, 10 per page, newest
   * trip first. A round trip is one entry (API-CONTRACTS section 7). Groups
   * use the flights' live times, so a rescheduled or departed flight is
   * placed correctly. A user's own bookings are few, so they are grouped in
   * memory.
   */
  async listForUser(
    userId: string,
    group: BookingGroup,
    page: number,
    now = new Date(),
  ): Promise<Page<FlightBookingTripView>> {
    const rows = await this.bookings
      .find({
        userId: new Types.ObjectId(userId),
        status: { $ne: 'Expired' },
      })
      .sort({ datesStart: 1, _id: 1 });
    const flights = await this.flightsFor(rows);
    const trips = this.groupTrips(rows)
      .map((trip) => {
        const legs = orderLegs(trip.legs, flights);
        const start = liveDeparture(legs[0], flights);
        return { legs, start, group: historyGroup(legs, start, now) };
      })
      .filter((trip) => trip.group === group)
      .sort(
        (left, right) =>
          right.start.getTime() - left.start.getTime() ||
          left.legs[0]._id
            .toString()
            .localeCompare(right.legs[0]._id.toString()),
      );
    const data = trips
      .slice(pageOffset(page), pageOffset(page) + PAGE_SIZE)
      .map((trip) => tripView(trip.legs, flights));
    return toPage(data, trips.length, page);
  }

  async getOwnedBooking(
    bookingId: string,
    userId: string,
  ): Promise<FlightBookingDocument> {
    const booking = await this.bookings.findOne({
      _id: bookingId,
      userId: new Types.ObjectId(userId),
      status: { $ne: 'Expired' },
    });
    if (!booking) throw new NotFoundException('Flight booking not found');
    return booking;
  }

  async getOwnedBookingGroup(
    bookingId: string,
    userId: string,
  ): Promise<FlightBookingDocument[]> {
    const booking = await this.getOwnedBooking(bookingId, userId);
    if (!booking.roundTripGroupId) return [booking];
    return this.bookings
      .find({
        roundTripGroupId: booking.roundTripGroupId,
        userId: new Types.ObjectId(userId),
        status: { $ne: 'Expired' },
      })
      .sort({ datesStart: 1, _id: 1 });
  }

  /**
   * FLT-25 details: the whole trip with flight details and local times, and
   * the refund and its status (PAY-03) once the booking is cancelled.
   */
  async getOwnedTrip(
    bookingId: string,
    userId: string,
  ): Promise<FlightBookingTripView> {
    const group = await this.getOwnedBookingGroup(bookingId, userId);
    const flights = await this.flightsFor(group);
    const legs = orderLegs(group, flights);
    const view = tripView(legs, flights);
    view.refund = this.refunds
      ? await this.refunds.findForBooking('flight', this.refundTarget(legs))
      : null;
    return view;
  }

  /**
   * ACC-17: one row per trip, newest first. `from` and `to` are whole days
   * (inclusive), compared with the outbound departure date, as hotels do.
   */
  async listAdmin(
    query: AdminBookingsQuery,
  ): Promise<{ rows: AdminBookingRow[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;

    const bookings = await this.bookings
      .find(filter)
      .sort({ datesStart: -1, _id: 1 });
    const groups = this.groupTrips(bookings)
      .map((trip) => trip.legs)
      .filter((group) => {
        const outbound = group.reduce((earliest, booking) =>
          booking.datesStart < earliest.datesStart ? booking : earliest,
        );
        const start = day(outbound.datesStart);
        return (
          (!query.from || start >= day(query.from)) &&
          (!query.to || start <= day(query.to))
        );
      });
    const rows = groups
      .map((group) => {
        const ordered = [...group].sort(
          (left, right) =>
            left.datesStart.getTime() - right.datesStart.getTime(),
        );
        const outbound = ordered[0];
        return {
          id: outbound._id.toString(),
          reference: outbound.reference,
          type: 'flight' as const,
          user: { id: outbound.userId.toString(), name: '' },
          provider: { id: outbound.providerId, name: '' },
          dates: {
            start: outbound.datesStart,
            end: ordered.reduce(
              (latest, booking) =>
                booking.datesEnd > latest ? booking.datesEnd : latest,
              outbound.datesEnd,
            ),
          },
          amount: {
            value: group.reduce((sum, booking) => sum + booking.totalAmount, 0),
            currency: outbound.currency,
          },
          status: outbound.status,
          sortDate: outbound.datesStart.getTime(),
        };
      })
      .sort((left, right) => right.sortDate - left.sortDate)
      .slice(pageOffset(query.page), pageOffset(query.page) + query.pageSize)
      .map(({ sortDate: _sortDate, ...row }) => row);
    return {
      rows,
      total: groups.length,
    };
  }

  /**
   * FLT-26: the refund the user would get if they cancelled now. Uses the
   * outbound flight's live departure and the outbound airline's tiers, for
   * the whole amount paid (both legs of a round trip, FLT-12).
   */
  async quoteCancellation(
    bookingId: string,
    userId: string,
    now = new Date(),
  ): Promise<FlightCancellationQuote> {
    const booking = await this.getOwnedBooking(bookingId, userId);
    if (booking.status !== 'Confirmed') {
      throw new ConflictException('Only a Confirmed booking can be cancelled');
    }
    const group = await this.tripLegs(booking, ['Confirmed']);
    const flights = await this.flightsFor(group);
    return this.quote(orderLegs(group, flights), flights, now);
  }

  private async quote(
    legs: FlightBookingDocument[],
    flights: FlightsById,
    now: Date,
  ): Promise<FlightCancellationQuote> {
    const outbound = legs[0];
    const departure = liveDeparture(outbound, flights);
    if (departure.getTime() <= now.getTime()) {
      throw new ConflictException('The flight has already departed');
    }
    const [policy] = await this.legPolicies(outbound);
    const daysLeft = daysRemaining(departure, now);
    const percent = refundPercent(
      policy?.cancellationTiers.map((tier) => ({
        daysBeforeDeparture: tier.daysBefore,
        refundPercent: tier.refundPercent,
      })) ?? [],
      daysLeft,
    );
    const totalPaid = legs.reduce((sum, leg) => sum + leg.totalAmount, 0);
    return {
      bookingId: outbound._id.toString(),
      bookingIds: legs.map((leg) => leg._id.toString()),
      departureTimeUtc: departure,
      daysRemaining: daysLeft,
      refundPercent: percent,
      refundAmount: Math.floor((totalPaid * percent) / 100),
      totalPaid,
      currency: outbound.currency,
    };
  }

  /**
   * FLT-26. A Confirmed booking (both legs of a round trip) becomes
   * Cancelled before departure, its seats return to inventory, and one refund
   * for the quoted amount is created (PAY-03).
   *
   * - A Pending Payment booking becomes Expired at once and its held seats
   *   are released (API-CONTRACTS section 7). A payment that still completes
   *   afterwards finds it not payable, and payments refunds it in full.
   * - Calling it again on a Cancelled booking whose refund failed sends the
   *   refund again (PAY-03 retries are idempotent).
   */
  async cancelConfirmed(
    bookingId: string,
    userId: string,
    now = new Date(),
  ): Promise<FlightCancellationResult> {
    const booking = await this.getOwnedBooking(bookingId, userId);

    if (booking.status === 'Pending Payment') {
      const group = await this.tripLegs(booking, ['Pending Payment']);
      await Promise.all(
        group.map((leg) => this.cancelPendingWithoutRefund(leg)),
      );
      return this.cancellationResult(booking, null);
    }

    if (booking.status === 'Cancelled') {
      const group = await this.tripLegs(booking, ['Cancelled']);
      if (!this.refundOwed(group)) {
        throw new ConflictException('The booking is already cancelled');
      }
      const refund = await this.issueTripRefund(group, 'USER_CANCELLATION');
      return this.cancellationResult(group[0], refund);
    }

    if (booking.status !== 'Confirmed') {
      throw new ConflictException('Only active bookings can be cancelled');
    }
    const group = await this.tripLegs(booking, ['Confirmed']);
    const flights = await this.flightsFor(group);
    const legs = orderLegs(group, flights);
    const quote = await this.quote(legs, flights, now);
    // FLT-27: a change still waiting for payment is dropped with the booking.
    await this.changes.expirePendingFor(legs);

    const cancelled: FlightBookingDocument[] = [];
    for (const leg of legs) {
      const changed = await this.bookings.updateOne(
        { _id: leg._id, status: 'Confirmed' },
        {
          $set: {
            status: 'Cancelled',
            cancelledAt: now,
            refundAmount: quote.refundAmount,
            refundPercent: quote.refundPercent,
            refundIssued: false,
          },
        },
      );
      if (changed.modifiedCount !== 1) continue;
      await this.releaseBookedSeats(leg);
      leg.status = 'Cancelled';
      leg.refundAmount = quote.refundAmount;
      leg.refundPercent = quote.refundPercent;
      leg.refundIssued = false;
      cancelled.push(leg);
    }
    // Another request cancelled it first: that one refunds and notifies.
    if (cancelled.length === 0) {
      throw new ConflictException('The booking is already cancelled');
    }

    await this.notifyCancelled(cancelled, 'USER_CANCELLATION', quote);
    const refund = await this.issueTripRefund(legs, 'USER_CANCELLATION');
    return this.cancellationResult(legs[0], refund);
  }

  /**
   * FLT-06, called by Member 2 when an airline cancels a flight. Idempotent:
   * it only changes bookings that are still Confirmed or Pending Payment, and
   * a later call re-sends refunds that failed. If either flight of a round
   * trip is cancelled, the whole trip is cancelled with a 100% refund
   * (API-CONTRACTS section 7). One failing refund does not stop the others.
   */
  async cancelAllForFlight(
    flightId: string,
  ): Promise<{ cancelledCount: number }> {
    // FLT-27: unpaid changes moving to this flight lose their held seats.
    await this.changes.expirePendingToFlight(flightId);
    const matches = await this.bookings.find({
      'segments.flightId': new Types.ObjectId(flightId),
      $or: [
        { status: { $in: ACTIVE_STATUSES } },
        // A refund that failed on an earlier call is sent again.
        { status: 'Cancelled', refundIssued: false, refundAmount: { $gt: 0 } },
      ],
    });
    const trips = new Map<string, FlightBookingDocument[]>();
    for (const match of matches) {
      const key = match.roundTripGroupId ?? match._id.toString();
      if (trips.has(key)) continue;
      trips.set(
        key,
        match.roundTripGroupId
          ? await this.bookings.find({
              roundTripGroupId: match.roundTripGroupId,
            })
          : [match],
      );
    }

    let cancelledCount = 0;
    const now = new Date();
    for (const legs of trips.values()) {
      const tripRefund = legs
        .filter((leg) => leg.status === 'Confirmed')
        .reduce((sum, leg) => sum + leg.totalAmount, 0);
      await this.changes.expirePendingFor(legs);
      const changed: FlightBookingDocument[] = [];
      for (const leg of legs) {
        if (!ACTIVE_STATUSES.includes(leg.status)) continue;
        const wasConfirmed = leg.status === 'Confirmed';
        const result = await this.bookings.updateOne(
          { _id: leg._id, status: leg.status },
          {
            $set: wasConfirmed
              ? {
                  status: 'Cancelled',
                  cancelledAt: now,
                  refundAmount: tripRefund,
                  refundPercent: 100,
                  refundIssued: false,
                }
              : { status: 'Expired' },
          },
        );
        if (result.modifiedCount !== 1) continue;
        if (wasConfirmed) {
          await this.releaseBookedSeats(leg);
          leg.status = 'Cancelled';
          leg.refundAmount = tripRefund;
          leg.refundPercent = 100;
          leg.refundIssued = false;
        } else {
          await this.releaseHeldSeats(leg);
          leg.status = 'Expired';
        }
        changed.push(leg);
      }
      cancelledCount += changed.length;
      if (changed.length > 0) {
        await this.notifyCancelled(changed, 'PROVIDER_CANCELLATION', null);
      }
      if (!this.refundOwed(legs)) continue;
      try {
        await this.issueTripRefund(legs, 'PROVIDER_CANCELLATION');
      } catch (error) {
        // Left with refundIssued false, so the next call retries it.
        this.logger.error(
          `Refund failed for cancelled flight booking ${legs[0]._id.toString()}: ${(error as Error).message}`,
        );
      }
    }
    return { cancelledCount };
  }

  /**
   * FLT-05, called by Member 2 after a flight's times change. Copies the new
   * times onto every booking of the flight (segment times, datesStart and
   * datesEnd), so the admin list (ACC-17) and the upcoming-booking checks
   * (ACC-12, ACC-15) see the new schedule. Cancel, the quote, history and
   * the e-ticket already read the flight's live times. Safe to repeat.
   * Returns how many bookings changed.
   */
  async syncFlightSchedule(flightId: string): Promise<number> {
    const flight = await this.flightModel.findById(flightId).lean();
    if (!flight) return 0;
    const { departureTimeUtc, arrivalTimeUtc } = flight;
    await this.bookings.updateMany(
      { 'segments.flightId': flight._id },
      {
        $set: {
          'segments.$[leg].departureTimeUtc': departureTimeUtc,
          'segments.$[leg].arrivalTimeUtc': arrivalTimeUtc,
          'segments.$[leg].startDate': departureTimeUtc,
          'segments.$[leg].endDate': arrivalTimeUtc,
        },
      },
      { arrayFilters: [{ 'leg.flightId': flight._id }] },
    );

    let changed = 0;
    const affected = await this.bookings.find({
      'segments.flightId': flight._id,
    });
    for (const booking of affected) {
      const starts = booking.segments.map((s) => s.departureTimeUtc.getTime());
      const ends = booking.segments.map((s) => s.arrivalTimeUtc.getTime());
      const datesStart = new Date(Math.min(...starts));
      const datesEnd = new Date(Math.max(...ends));
      if (
        datesStart.getTime() === booking.datesStart.getTime() &&
        datesEnd.getTime() === booking.datesEnd.getTime()
      ) {
        continue;
      }
      await this.bookings.updateOne(
        { _id: booking._id },
        { $set: { datesStart, datesEnd } },
      );
      changed += 1;
    }
    return changed;
  }

  /**
   * GEN-11 (with FLT-30): a Confirmed booking becomes Completed once every
   * flight in it has Departed. A round trip completes as a whole, after its
   * return flight departs. Run by FlightBookingCompletionJob; returns how
   * many booking documents changed.
   */
  async completeDepartedBookings(now = new Date()): Promise<number> {
    assertTransition('Confirmed', 'Completed');
    const confirmed = await this.bookings.find({ status: 'Confirmed' });
    if (confirmed.length === 0) return 0;
    const flightIds = [
      ...new Set(
        confirmed.flatMap((booking) =>
          booking.segments.map((segment) => segment.flightId.toString()),
        ),
      ),
    ].map((id) => new Types.ObjectId(id));
    const departed = new Set(
      (
        await this.flightModel
          .find({ _id: { $in: flightIds }, status: FlightStatus.DEPARTED })
          .distinct('_id')
      ).map((id) => id.toString()),
    );
    const ids = this.groupTrips(confirmed)
      .filter((trip) =>
        trip.legs.every((leg) =>
          leg.segments.every((segment) =>
            departed.has(segment.flightId.toString()),
          ),
        ),
      )
      .flatMap((trip) => trip.legs.map((leg) => leg._id));
    if (ids.length === 0) return 0;
    const { modifiedCount } = await this.bookings.updateMany(
      { _id: { $in: ids }, status: 'Confirmed' },
      { $set: { status: 'Completed', completedAt: now } },
    );
    return modifiedCount;
  }

  // ---------------------------------------------------------------------------

  private groupTrips(bookings: FlightBookingDocument[]): Trip[] {
    const trips = new Map<string, FlightBookingDocument[]>();
    for (const booking of bookings) {
      const key = booking.roundTripGroupId ?? booking._id.toString();
      const legs = trips.get(key) ?? [];
      legs.push(booking);
      trips.set(key, legs);
    }
    return [...trips.entries()].map(([key, legs]) => ({ key, legs }));
  }

  /** Every leg of the booking's trip that has one of these statuses. */
  private async tripLegs(
    booking: FlightBookingDocument,
    statuses: string[],
  ): Promise<FlightBookingDocument[]> {
    if (!booking.roundTripGroupId) return [booking];
    const legs = await this.bookings.find({
      roundTripGroupId: booking.roundTripGroupId,
      userId: booking.userId,
      status: { $in: statuses },
    });
    return legs.length ? legs : [booking];
  }

  /** The flights of these bookings, read live, by id. */
  private async flightsFor(
    bookings: Pick<FlightBooking, 'segments'>[],
  ): Promise<FlightsById> {
    const ids = [
      ...new Set(
        bookings.flatMap((booking) =>
          booking.segments.map((segment) => segment.flightId.toString()),
        ),
      ),
    ];
    if (ids.length === 0) return new Map();
    const rows = (await this.flightModel
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .lean()) as unknown as FlightLike[];
    return new Map(rows.map((flight) => [flight._id.toString(), flight]));
  }

  /** The booking id the trip's payment is stored under (PAY-03 refunds). */
  private refundTarget(legs: FlightBookingDocument[]): string {
    const paid = legs.find((leg) => leg.paidBookingId)?.paidBookingId;
    if (paid) return paid;
    // Bookings paid before paidBookingId existed: the outbound leg.
    const outbound = legs.reduce((earliest, leg) =>
      leg.datesStart < earliest.datesStart ? leg : earliest,
    );
    return outbound._id.toString();
  }

  private refundOwed(legs: FlightBookingDocument[]): boolean {
    return legs.some(
      (leg) =>
        leg.status === 'Cancelled' &&
        !leg.refundIssued &&
        (leg.refundAmount ?? 0) > 0,
    );
  }

  /**
   * One refund for the whole trip, against the booking id the payment is
   * stored under, so a round trip is refunded once for both legs.
   */
  private async issueTripRefund(
    legs: FlightBookingDocument[],
    reason: RefundReason,
  ): Promise<RefundView | null> {
    const cancelled = legs.filter((leg) => leg.status === 'Cancelled');
    const amount = cancelled[0]?.refundAmount ?? 0;
    if (amount === 0) return null;
    if (!this.refunds) {
      throw new NotImplementedException('Refunds are not integrated yet');
    }
    const refund = await this.refunds.issueRefund({
      bookingType: 'flight',
      bookingId: this.refundTarget(legs),
      amount,
      reason,
    });
    await this.bookings.updateMany(
      { _id: { $in: cancelled.map((leg) => leg._id) } },
      { $set: { refundIssued: true } },
    );
    return refund;
  }

  private async releaseBookedSeats(leg: FlightBookingDocument): Promise<void> {
    await Promise.all(
      leg.segments.map((segment) =>
        segment.seatsBooked > 0
          ? this.inventory.releaseBooked(
              segment.flightId.toString(),
              segment.cabinId.toString(),
              segment.seatsBooked,
            )
          : segment.seatsHeld > 0
            ? this.inventory.releaseHold(
                segment.flightId.toString(),
                segment.cabinId.toString(),
                segment.seatsHeld,
              )
            : Promise.resolve(),
      ),
    );
    // FLT-28: the chosen seats go with the counters.
    await this.seats?.release(leg);
  }

  private async releaseHeldSeats(leg: FlightBookingDocument): Promise<void> {
    await Promise.all(
      leg.segments
        .filter((segment) => segment.seatsHeld > 0)
        .map((segment) =>
          this.inventory.releaseHold(
            segment.flightId.toString(),
            segment.cabinId.toString(),
            segment.seatsHeld,
          ),
        ),
    );
    await this.seats?.release(leg);
  }

  /** One notification per trip, to its owner. */
  private async notifyCancelled(
    legs: FlightBookingDocument[],
    reason: RefundReason,
    quote: FlightCancellationQuote | null,
  ): Promise<void> {
    const [first] = legs;
    await this.notifier.notify([first.userId.toString()], 'BOOKING_CANCELLED', {
      bookingType: 'flight',
      bookingId: first._id.toString(),
      bookingIds: legs.map((leg) => leg._id.toString()),
      reference: first.reference,
      reason,
      refundPercent: quote?.refundPercent ?? first.refundPercent ?? 0,
      refundAmount: quote?.refundAmount ?? first.refundAmount ?? 0,
      currency: first.currency,
    });
  }

  private cancellationResult(
    booking: FlightBookingDocument,
    refund: RefundView | null,
  ): FlightCancellationResult {
    return {
      cancelled: true,
      refundPercent: booking.refundPercent ?? 0,
      refundAmount: booking.refundAmount ?? 0,
      currency: booking.currency,
      refund,
    };
  }
}
