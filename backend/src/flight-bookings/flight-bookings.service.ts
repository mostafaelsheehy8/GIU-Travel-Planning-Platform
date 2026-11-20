import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import {
  NOTIFIER,
  PaymentTarget,
  REFUNDS,
  Refunds,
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
import { ProviderType } from '../users/user.enums';
import { FlightsService } from '../flights/flights.service';
import { AirlinesService } from '../flights/airlines.service';
import { daysRemaining, refundPercent } from '../flights/flight-policy';
import { SeatInventoryService } from './seat-inventory.service';
import { FlightBooking, FlightBookingDocument } from './flight-booking.schema';
import {
  BookableSegmentInput,
  BaggagePolicy,
  PassengerInput,
} from './flight-booking.types';
import { PassengerValidationService } from './passenger-validation.service';

export interface NotifierPort {
  notify(
    userIds: string[],
    type: 'BOOKING_CONFIRMED' | 'BOOKING_CANCELLED' | 'REFUND_UPDATED',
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

@Injectable()
export class FlightBookingsService implements PaymentTarget, BookingsPort {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookings: Model<FlightBooking>,
    @Inject(forwardRef(() => FlightsService))
    private readonly flights: FlightsService,
    private readonly airlines: AirlinesService,
    private readonly providerStatus: ProviderStatusService,
    private readonly inventory: SeatInventoryService,
    private readonly passengerValidation: PassengerValidationService,
    @Inject(NOTIFIER) private readonly notifier: NotifierPort,
    @Optional() @Inject(REFUNDS) private readonly refunds?: Refunds,
  ) {}

  async hasAnyBooking(flightId: string): Promise<boolean> {
    return Boolean(
      await this.bookings.exists({
        'segments.flightId': new Types.ObjectId(flightId),
      }),
    );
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

  async createPendingForUser(
    userId: string,
    input: {
      segments: { flightId: string; cabinId: string }[];
      passengers: PassengerInput[];
    },
  ): Promise<FlightBookingDocument | FlightBookingDocument[]> {
    if (input.segments.length > 2) {
      throw new ConflictException('A round trip may contain only two segments');
    }
    const bookable = await Promise.all(
      input.segments.map((segment) =>
        this.flights.findBookable(segment.flightId, segment.cabinId),
      ),
    );
    const first = bookable[0];
    if (!first)
      throw new ConflictException('At least one flight segment is required');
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
    if (segments.length === 1) {
      return this.createPending({
        userId,
        providerId,
        segments,
        passengers: input.passengers,
        baggagePolicy: policy,
      });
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
      return created;
    } catch (error) {
      await Promise.all(
        created.map((booking) => this.cancelPendingWithoutRefund(booking)),
      );
      throw error;
    }
  }

  async createPending(
    input: CreateFlightBookingInput,
  ): Promise<FlightBookingDocument> {
    if (input.segments.length === 0) {
      throw new ConflictException('At least one flight segment is required');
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

    try {
      for (const segment of input.segments) {
        await this.inventory.hold(
          segment.flightId,
          segment.cabinId,
          pricing.seatsNeeded,
        );
        heldSegments.push(segment);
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
        currency: input.currency ?? 'USD',
        holdExpiresAt,
        confirmedAt: null,
        cancelledAt: null,
        completedAt: null,
        passengers: pricing.passengers.map((passenger) => ({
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
  ): Promise<'confirmed' | 'already_confirmed' | 'not_payable'> {
    const booking = await this.bookings.findById(bookingId);
    if (!booking) return 'not_payable';
    if (booking.status === 'Confirmed') return 'already_confirmed';
    if (
      booking.status !== 'Pending Payment' ||
      booking.holdExpiresAt.getTime() <= Date.now()
    ) {
      return 'not_payable';
    }

    const group = booking.roundTripGroupId
      ? await this.bookings.find({
          roundTripGroupId: booking.roundTripGroupId,
          status: 'Pending Payment',
        })
      : [booking];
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
    await this.notifier.notify(
      [booking.userId.toString()],
      'BOOKING_CONFIRMED',
      { bookingId: booking.id, bookingIds: group.map((item) => item.id) },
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
      ids.push(booking._id.toString());
    }
    return ids;
  }

  async getPolicies(bookingId: string): Promise<ProviderPolicy[]> {
    const booking = await this.bookings.findById(bookingId).lean();
    if (!booking) return [];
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

  async listForUser(
    userId: string,
    group: BookingGroup,
    page: number,
  ): Promise<Page<FlightBookingDocument>> {
    const now = new Date();
    const filter: Record<string, unknown> = {
      userId: new Types.ObjectId(userId),
      status: { $ne: 'Expired' },
    };
    if (group === 'Cancelled') {
      filter.status = 'Cancelled';
    } else if (group === 'Upcoming') {
      filter.$or = [
        { status: 'Pending Payment', holdExpiresAt: { $gt: now } },
        { status: 'Confirmed', datesStart: { $gt: now } },
      ];
    } else {
      filter.$or = [
        { status: 'Completed' },
        { status: 'Confirmed', datesEnd: { $lte: now } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.bookings
        .find(filter)
        .sort({ datesStart: -1, _id: 1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.bookings.countDocuments(filter),
    ]);
    return toPage(rows, total, page);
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

  async listAdmin(
    query: AdminBookingsQuery,
  ): Promise<{ rows: AdminBookingRow[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;

    const bookings = await this.bookings
      .find(filter)
      .sort({ datesStart: -1, _id: 1 });
    const grouped = new Map<string, FlightBookingDocument[]>();
    for (const booking of bookings) {
      const key = booking.roundTripGroupId ?? booking._id.toString();
      const group = grouped.get(key) ?? [];
      group.push(booking);
      grouped.set(key, group);
    }
    const groups = [...grouped.values()].filter((group) => {
      if (!query.from && !query.to) return true;
      const outbound = group.reduce((earliest, booking) =>
        booking.datesStart < earliest.datesStart ? booking : earliest,
      );
      return (
        (!query.from || outbound.datesStart >= query.from) &&
        (!query.to || outbound.datesStart <= query.to)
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

  async cancelConfirmed(
    bookingId: string,
    userId: string,
    refundAmount?: number,
    now = new Date(),
  ): Promise<void> {
    const booking = await this.bookings.findOne({
      _id: bookingId,
      userId: new Types.ObjectId(userId),
    });
    if (!booking) throw new NotFoundException('Flight booking not found');
    if (
      booking.status !== 'Confirmed' &&
      booking.status !== 'Pending Payment'
    ) {
      throw new ConflictException('Only active bookings can be cancelled');
    }
    const group = booking.roundTripGroupId
      ? await this.bookings.find({
          roundTripGroupId: booking.roundTripGroupId,
          userId: new Types.ObjectId(userId),
          status: { $in: ['Confirmed', 'Pending Payment'] },
        })
      : [booking];
    const outbound = group.reduce((earliest, candidate) =>
      candidate.datesStart < earliest.datesStart ? candidate : earliest,
    );
    if (outbound.datesStart.getTime() <= now.getTime()) {
      throw new ConflictException('A flight has already departed');
    }
    const outboundPolicies = await this.getPolicies(outbound._id.toString());
    const percent = refundPercent(
      outboundPolicies[0]?.cancellationTiers.map((tier) => ({
        daysBeforeDeparture: tier.daysBefore,
        refundPercent: tier.refundPercent,
      })) ?? [],
      daysRemaining(outbound.datesStart, now),
    );
    const cancelled: FlightBookingDocument[] = [];
    for (const candidate of group) {
      const changed = await this.bookings.updateOne(
        { _id: candidate._id, status: candidate.status },
        {
          $set:
            candidate.status === 'Pending Payment'
              ? { status: 'Expired' }
              : { status: 'Cancelled', cancelledAt: new Date() },
        },
      );
      if (changed.modifiedCount !== 1) continue;
      cancelled.push(candidate);
      await Promise.all(
        candidate.segments.map((segment) =>
          candidate.status === 'Confirmed'
            ? this.inventory.releaseBooked(
                segment.flightId.toString(),
                segment.cabinId.toString(),
                segment.seatsBooked,
              )
            : this.inventory.releaseHold(
                segment.flightId.toString(),
                segment.cabinId.toString(),
                segment.seatsHeld,
              ),
        ),
      );
    }

    const paid = cancelled.filter((item) => item.status === 'Confirmed');
    if (paid.length > 0) {
      await this.refundGroup(
        paid,
        refundAmount !== undefined && group.length === 1
          ? refundAmount
          : paid.reduce(
              (sum, item) =>
                sum + Math.floor((item.totalAmount * percent) / 100),
              0,
            ),
        'USER_CANCELLATION',
      );
    }
    for (const candidate of cancelled) {
      await this.notifier.notify([userId], 'BOOKING_CANCELLED', {
        bookingId: candidate._id.toString(),
      });
    }
  }

  /**
   * FLT-06, FLT-26, PAY-03: a round trip is two booking documents paid by one
   * payment, stored under the id of the leg the user paid with. Refund the
   * legs once, for their combined amount, against the leg that holds the
   * payment. The refunds module answers 409 for a leg without a payment, so
   * the next leg is tried.
   */
  private async refundGroup(
    legs: FlightBookingDocument[],
    amount: number,
    reason: 'USER_CANCELLATION' | 'PROVIDER_CANCELLATION',
  ): Promise<void> {
    if (!this.refunds) {
      throw new NotImplementedException('Refunds are not integrated yet');
    }
    let lastError: unknown;
    for (const leg of legs) {
      try {
        await this.refunds.issueRefund({
          bookingType: 'flight',
          bookingId: leg._id.toString(),
          amount,
          reason,
        });
        return;
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }

  async cancelAllForFlight(
    flightId: string,
  ): Promise<{ cancelledCount: number }> {
    const matches = await this.bookings.find({
      'segments.flightId': new Types.ObjectId(flightId),
      status: { $in: ['Confirmed', 'Pending Payment'] },
    });
    const bookings: FlightBookingDocument[] = [];
    const seen = new Set<string>();
    for (const match of matches) {
      const candidates = match.roundTripGroupId
        ? await this.bookings.find({
            roundTripGroupId: match.roundTripGroupId,
            status: { $in: ['Confirmed', 'Pending Payment'] },
          })
        : [match];
      for (const candidate of candidates) {
        const id = candidate._id.toString();
        if (!seen.has(id)) {
          seen.add(id);
          bookings.push(candidate);
        }
      }
    }
    const cancelled: string[] = [];
    const refundedGroups = new Set<string>();
    for (const booking of bookings) {
      const changed = await this.bookings.updateOne(
        { _id: booking._id, status: booking.status },
        {
          $set:
            booking.status === 'Pending Payment'
              ? { status: 'Expired' }
              : { status: 'Cancelled', cancelledAt: new Date() },
        },
      );
      if (changed.modifiedCount !== 1) continue;
      await Promise.all(
        booking.segments.map((segment) =>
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
      const groupId = booking.roundTripGroupId;
      if (
        booking.status === 'Confirmed' &&
        !(groupId && refundedGroups.has(groupId))
      ) {
        // A round trip is refunded once, in full, for both legs.
        const paidLegs = groupId
          ? bookings.filter(
              (item) =>
                item.roundTripGroupId === groupId &&
                item.status === 'Confirmed',
            )
          : [booking];
        if (groupId) refundedGroups.add(groupId);
        await this.refundGroup(
          paidLegs,
          paidLegs.reduce((sum, item) => sum + item.totalAmount, 0),
          'PROVIDER_CANCELLATION',
        );
      }
      await this.notifier.notify(
        [booking.userId.toString()],
        'BOOKING_CANCELLED',
        { bookingId: booking._id.toString(), reason: 'PROVIDER_CANCELLATION' },
      );
      cancelled.push(booking._id.toString());
    }
    return { cancelledCount: cancelled.length };
  }
}
