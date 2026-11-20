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
import { FlightsService } from '../flights/flights.service';
import { Flight } from '../flights/schemas/flight.schema';
import {
  ChangePayable,
  ConfirmResult,
  NOTIFIER,
  REFUNDS,
  Refunds,
  RefundView,
} from '../integration/payment.ports';
import { ProviderStatusService } from '../integration/provider-status.service';
import { ProviderType } from '../users/user.enums';
import {
  FlightBooking,
  FlightBookingChange,
  FlightBookingDocument,
} from './flight-booking.schema';
import {
  FlightLike,
  segmentFlight,
  SegmentFlightView,
} from './flight-booking-views';
import type { NotifierPort } from './flight-bookings.service';
import { SeatInventoryService } from './seat-inventory.service';
import { FlightBookingSeatsService } from './flight-booking-seats.service';

/** FLT-22 hold length, also used for a change waiting for its payment. */
const HOLD_MS = 10 * 60 * 1000;

/** FLT-27: what a change would cost, before the user commits to it. */
export interface FlightChangeQuote {
  bookingId: string;
  from: SegmentFlightView | null;
  to: SegmentFlightView | null;
  cabinClass: string;
  /** Seats moved: one per adult or child. */
  seats: number;
  /** Seats left in that cabin on the new flight. */
  seatsAvailable: number;
  /** Fares of all passengers on the old and new flight, in cents. */
  oldFare: number;
  newFare: number;
  /** newFare - oldFare. */
  difference: number;
  /** To pay when the new flight costs more; 0 otherwise. */
  amountDue: number;
  /** Refunded when the new flight costs less; 0 otherwise. */
  refundAmount: number;
  currency: string;
}

/** FLT-27: the change that was made, and how to pay for it if needed. */
export interface FlightChangeResult {
  changeId: string;
  bookingId: string;
  status: FlightBookingChange['status'];
  difference: number;
  amountDue: number;
  refundAmount: number;
  currency: string;
  /** Pay before this time, or the change expires; null once applied. */
  holdExpiresAt: Date | null;
  /** The body for `POST /api/payments`, when a difference is due. */
  payment: {
    bookingType: 'flight';
    bookingId: string;
    changeId: string;
  } | null;
  /** The refund for a cheaper flight, once issued. */
  refund: RefundView | null;
}

interface TargetCabin {
  _id: Types.ObjectId;
  class: string;
  price: number;
  seatsAvailable: number;
}

type TargetFlight = Omit<FlightLike, 'cabins'> & {
  airlineId: Types.ObjectId;
  cabins: TargetCabin[];
};

interface ChangePlan {
  leg: FlightBookingDocument;
  current: FlightLike;
  target: TargetFlight;
  targetCabin: TargetCabin;
  seats: number;
  oldFare: number;
  newFare: number;
  difference: number;
}

/**
 * FLT-27 (Bonus): a user moves one leg of their Confirmed booking to another
 * flight. Team decisions (2026-11-20, not in the workbook):
 * - same route, same cabin class and the same airline, so the policies the
 *   user accepted before paying (PAY-02) and the refund tiers stay valid;
 * - only before the leg's current flight departs; on a round trip the
 *   outbound must still land before the return leaves;
 * - the fare difference covers seats only (infants at 10%, FLT-12b);
 *   baggage fees do not change;
 * - one change waiting for payment at a time per leg.
 * Seats on the new flight are held atomically like FLT-22. A cheaper or
 * equal flight is applied at once (a cheaper one refunds the difference);
 * a dearer one waits for its payment for 10 minutes.
 */
@Injectable()
export class FlightBookingChangesService {
  private readonly logger = new Logger(FlightBookingChangesService.name);

  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookings: Model<FlightBooking>,
    @InjectModel(Flight.name)
    private readonly flightModel: Model<Flight>,
    @Inject(forwardRef(() => FlightsService))
    private readonly flights: FlightsService,
    private readonly inventory: SeatInventoryService,
    @Inject(NOTIFIER) private readonly notifier: NotifierPort,
    @Optional() @Inject(REFUNDS) private readonly refunds?: Refunds,
    // Optional like REFUNDS: Member 1's global IntegrationModule provides it
    // in the app; test modules that stand in for flight bookings may not.
    @Optional() private readonly providerStatus?: ProviderStatusService,
    // FLT-28: optional for the same reason; no seats chosen means no calls.
    @Optional() private readonly seats?: FlightBookingSeatsService,
  ) {}

  /** `GET /api/flight-bookings/:id/change-quote?flightId=`. Changes nothing. */
  async quote(
    bookingId: string,
    userId: string,
    flightId: string,
    now = new Date(),
  ): Promise<FlightChangeQuote> {
    const plan = await this.plan(bookingId, userId, flightId, now);
    return {
      bookingId: plan.leg._id.toString(),
      from: this.flightView(plan.current, plan.leg.segments[0].cabinId),
      to: this.flightView(plan.target, plan.targetCabin._id),
      cabinClass: plan.targetCabin.class,
      seats: plan.seats,
      seatsAvailable: plan.targetCabin.seatsAvailable,
      oldFare: plan.oldFare,
      newFare: plan.newFare,
      difference: plan.difference,
      amountDue: Math.max(plan.difference, 0),
      refundAmount: Math.max(-plan.difference, 0),
      currency: plan.leg.currency,
    };
  }

  /** `PATCH /api/flight-bookings/:id/change-flight`. */
  async request(
    bookingId: string,
    userId: string,
    flightId: string,
    now = new Date(),
  ): Promise<FlightChangeResult> {
    const plan = await this.plan(bookingId, userId, flightId, now);
    const { leg, target, targetCabin, seats, difference } = plan;
    const segment = leg.segments[0];
    const targetFlightId = target._id.toString();
    const targetCabinId = targetCabin._id.toString();

    // FLT-22: the new seats are held atomically, or 409 if there are too few.
    await this.inventory.hold(targetFlightId, targetCabinId, seats);

    const pending = difference > 0;
    const change = {
      _id: new Types.ObjectId(),
      status: pending ? ('Pending Payment' as const) : ('Confirmed' as const),
      fromFlightId: segment.flightId,
      fromCabinId: segment.cabinId,
      toFlightId: target._id,
      toCabinId: targetCabin._id,
      seats,
      oldFare: plan.oldFare,
      newFare: plan.newFare,
      toCabinFare: targetCabin.price,
      difference,
      holdExpiresAt: pending ? new Date(now.getTime() + HOLD_MS) : null,
      refundAmount: Math.max(-difference, 0),
      refundIssued: false,
      createdAt: now,
      confirmedAt: pending ? null : now,
    };
    // Applied only if the leg is still Confirmed, still on its old flight and
    // has no other change waiting, so two requests cannot both win.
    const changed = await this.bookings.updateOne(
      {
        _id: leg._id,
        status: 'Confirmed',
        'segments.0.flightId': segment.flightId,
        'changes.status': { $ne: 'Pending Payment' },
      },
      pending
        ? { $push: { changes: change } }
        : {
            $push: { changes: change },
            $set: this.moveTo(target, targetCabin._id, targetCabin.price),
            $inc: { totalAmount: difference },
          },
    );
    if (changed.modifiedCount !== 1) {
      await this.inventory.releaseHold(targetFlightId, targetCabinId, seats);
      throw new ConflictException(
        'The booking changed meanwhile; check it and try again',
      );
    }

    let refund: RefundView | null = null;
    if (!pending) {
      refund = await this.finishMove(leg, change as FlightBookingChange);
    }
    return {
      changeId: change._id.toString(),
      bookingId: leg._id.toString(),
      status: change.status,
      difference,
      amountDue: Math.max(difference, 0),
      refundAmount: change.refundAmount,
      currency: leg.currency,
      holdExpiresAt: change.holdExpiresAt,
      payment: pending
        ? {
            bookingType: 'flight',
            bookingId: leg._id.toString(),
            changeId: change._id.toString(),
          }
        : null,
      refund,
    };
  }

  /** PaymentTarget.getChangePayable, for `POST /api/payments` with changeId. */
  async getChangePayable(changeId: string): Promise<ChangePayable | null> {
    if (!isValidObjectId(changeId)) return null;
    const leg = await this.bookings.findOne({
      'changes._id': new Types.ObjectId(changeId),
    });
    const change = leg?.changes.find((item) => item._id.equals(changeId));
    if (!leg || !change) return null;
    return {
      id: changeId,
      bookingId: leg._id.toString(),
      changeOf: this.paymentAnchor(leg),
      userId: leg.userId.toString(),
      status: change.status,
      totalAmount: Math.max(change.difference, 0),
      currency: leg.currency,
      holdExpiresAt: change.holdExpiresAt ?? change.createdAt,
      providerIds: [leg.providerId],
    };
  }

  /**
   * PaymentTarget.confirmChangePaid, from the verified Stripe webhook. Only a
   * Pending Payment change with a live hold, on a leg that is still Confirmed
   * and on its old flight, is applied. Safe to repeat.
   */
  async confirmChangePaid(
    changeId: string,
    _paymentId: string,
    now = new Date(),
  ): Promise<ConfirmResult> {
    if (!isValidObjectId(changeId)) return 'not_payable';
    const id = new Types.ObjectId(changeId);
    const leg = await this.bookings.findOne({ 'changes._id': id });
    const change = leg?.changes.find((item) => item._id.equals(id));
    if (!leg || !change) return 'not_payable';
    if (change.status === 'Confirmed') return 'already_confirmed';
    if (
      change.status !== 'Pending Payment' ||
      leg.status !== 'Confirmed' ||
      !change.holdExpiresAt ||
      change.holdExpiresAt.getTime() <= now.getTime()
    ) {
      return 'not_payable';
    }
    const target = (await this.flightModel
      .findById(change.toFlightId)
      .lean()) as unknown as FlightLike | null;
    if (!target) return 'not_payable';

    const applied = await this.bookings.updateOne(
      {
        _id: leg._id,
        status: 'Confirmed',
        'segments.0.flightId': change.fromFlightId,
      },
      {
        $set: {
          ...this.moveTo(target, change.toCabinId, change.toCabinFare),
          'changes.$[c].status': 'Confirmed',
          'changes.$[c].confirmedAt': now,
        },
        $inc: { totalAmount: change.difference },
      },
      { arrayFilters: [{ 'c._id': id, 'c.status': 'Pending Payment' }] },
    );
    if (applied.modifiedCount !== 1) {
      const fresh = await this.bookings.findById(leg._id).lean();
      const state = fresh?.changes.find((item) => item._id.equals(id))?.status;
      return state === 'Confirmed' ? 'already_confirmed' : 'not_payable';
    }
    await this.finishMove(leg, change);
    return 'confirmed';
  }

  /**
   * GEN-11 for changes: every change still waiting for payment after its hold
   * becomes Expired and its new seats are released. Returns the change ids,
   * so payments cancels their PaymentIntents (stored under the change id).
   */
  async expireChanges(now: Date): Promise<string[]> {
    const legs = await this.bookings.find({
      changes: {
        $elemMatch: {
          status: 'Pending Payment',
          holdExpiresAt: { $lte: now },
        },
      },
    });
    const expired: string[] = [];
    for (const leg of legs) {
      for (const change of leg.changes) {
        if (
          change.status === 'Pending Payment' &&
          change.holdExpiresAt &&
          change.holdExpiresAt.getTime() <= now.getTime() &&
          (await this.expire(leg._id, change))
        ) {
          expired.push(change._id.toString());
        }
      }
    }
    return expired;
  }

  /** On cancellation of these legs: drop their unpaid changes and seats. */
  async expirePendingFor(legs: FlightBookingDocument[]): Promise<string[]> {
    const expired: string[] = [];
    for (const leg of legs) {
      for (const change of leg.changes ?? []) {
        if (
          change.status === 'Pending Payment' &&
          (await this.expire(leg._id, change))
        ) {
          expired.push(change._id.toString());
        }
      }
    }
    return expired;
  }

  /** FLT-06: the airline cancelled a flight some unpaid changes were moving to. */
  async expirePendingToFlight(flightId: string): Promise<string[]> {
    const id = new Types.ObjectId(flightId);
    const legs = await this.bookings.find({
      changes: { $elemMatch: { status: 'Pending Payment', toFlightId: id } },
    });
    const expired: string[] = [];
    for (const leg of legs) {
      for (const change of leg.changes) {
        if (
          change.status === 'Pending Payment' &&
          change.toFlightId.equals(id) &&
          (await this.expire(leg._id, change))
        ) {
          expired.push(change._id.toString());
        }
      }
    }
    return expired;
  }

  /**
   * FLT-28: frees the seats the leg had on its old flight. A failure is
   * recorded on the change and retried by the completion job.
   */
  private async releaseOldSeats(
    leg: FlightBookingDocument,
    change: FlightBookingChange,
  ): Promise<void> {
    const oldSeats = (leg.segments[0]?.seatAssignments ?? []).map(
      (assignment) => assignment.seat,
    );
    if (oldSeats.length === 0 || !this.seats) return;
    const released = await this.seats.releaseOnFlight(
      leg._id.toString(),
      change.fromFlightId.toString(),
    );
    await this.bookings.updateOne(
      { _id: leg._id },
      {
        $set: {
          'changes.$[c].oldSeats': oldSeats,
          'changes.$[c].oldSeatsReleased': released,
        },
      },
      { arrayFilters: [{ 'c._id': change._id }] },
    );
  }

  /** FLT-28: old-flight seat releases that failed (run by the completion job). */
  async retryOldSeatReleases(): Promise<number> {
    if (!this.seats) return 0;
    const legs = await this.bookings.find({
      changes: { $elemMatch: { status: 'Confirmed', oldSeatsReleased: false } },
    });
    let released = 0;
    for (const leg of legs) {
      for (const change of leg.changes) {
        if (change.status !== 'Confirmed' || change.oldSeatsReleased) continue;
        if (
          !(await this.seats.releaseOnFlight(
            leg._id.toString(),
            change.fromFlightId.toString(),
          ))
        ) {
          continue;
        }
        await this.bookings.updateOne(
          { _id: leg._id },
          { $set: { 'changes.$[c].oldSeatsReleased': true } },
          { arrayFilters: [{ 'c._id': change._id }] },
        );
        released += 1;
      }
    }
    return released;
  }

  /** Sends again any change refund that failed (run by the completion job). */
  async retryChangeRefunds(): Promise<number> {
    const legs = await this.bookings.find({
      changes: {
        $elemMatch: {
          status: 'Confirmed',
          refundAmount: { $gt: 0 },
          refundIssued: false,
        },
      },
    });
    let sent = 0;
    for (const leg of legs) {
      for (const change of leg.changes) {
        if (
          change.status === 'Confirmed' &&
          change.refundAmount > 0 &&
          !change.refundIssued &&
          (await this.refundChange(leg, change))
        ) {
          sent += 1;
        }
      }
    }
    return sent;
  }

  // ---------------------------------------------------------------------------

  private async plan(
    bookingId: string,
    userId: string,
    flightId: string,
    now: Date,
  ): Promise<ChangePlan> {
    const leg = await this.bookings.findOne({
      _id: bookingId,
      userId: new Types.ObjectId(userId),
      status: { $ne: 'Expired' },
    });
    if (!leg) throw new NotFoundException('Flight booking not found');
    if (leg.status !== 'Confirmed') {
      throw new ConflictException('Only a Confirmed booking can be changed');
    }
    if (leg.segments.length !== 1) {
      throw new ConflictException('This booking cannot be changed');
    }
    const segment = leg.segments[0];
    if (segment.flightId.equals(flightId)) {
      throw new BadRequestException('The booking is already on this flight');
    }
    // A change whose hold ran out but was not swept yet is expired now.
    for (const change of leg.changes ?? []) {
      if (change.status !== 'Pending Payment') continue;
      if (
        change.holdExpiresAt &&
        change.holdExpiresAt.getTime() > now.getTime()
      ) {
        throw new ConflictException(
          'Another change of this booking is waiting for payment',
        );
      }
      await this.expire(leg._id, change);
    }

    const current = (await this.flightModel
      .findById(segment.flightId)
      .lean()) as unknown as FlightLike | null;
    if (!current) throw new NotFoundException('Flight not found');
    if (current.departureTimeUtc.getTime() <= now.getTime()) {
      throw new ConflictException('The flight has already departed');
    }
    const oldCabin = current.cabins.find((cabin) =>
      cabin._id.equals(segment.cabinId),
    );

    const target = (await this.flightModel
      .findById(flightId)
      .lean()) as unknown as TargetFlight | null;
    if (!target) throw new NotFoundException('Flight not found');
    if (
      target.departureAirport !== current.departureAirport ||
      target.arrivalAirport !== current.arrivalAirport
    ) {
      throw new BadRequestException('The new flight must fly the same route');
    }
    if (target.airlineId.toString() !== leg.providerId) {
      throw new BadRequestException(
        'The new flight must be with the same airline',
      );
    }
    const targetCabin = target.cabins.find(
      (cabin) => cabin.class === oldCabin?.class,
    );
    if (!oldCabin || !targetCabin) {
      throw new ConflictException(
        `The new flight has no ${oldCabin?.class ?? 'matching'} cabin`,
      );
    }
    // Scheduled, not departed (FLT-30), and the airline is active (ACC-15).
    await this.flights.findBookable(flightId, targetCabin._id.toString());
    // ACC-15: no change to a deactivated airline's flights.
    if (!this.providerStatus) {
      throw new NotImplementedException('Provider checks are not integrated');
    }
    await this.providerStatus.assertBookable(
      ProviderType.AIRLINE,
      leg.providerId,
    );
    await this.assertRoundTripOrder(leg, target);

    const seats = leg.passengers.filter((p) => p.type !== 'infant').length;
    const fares = (cabinFare: number) =>
      leg.passengers.reduce(
        (sum, passenger) =>
          sum +
          (passenger.type === 'infant'
            ? Math.round(cabinFare * 0.1)
            : cabinFare),
        0,
      );
    const oldFare = fares(segment.cabinFare);
    const newFare = fares(targetCabin.price);
    return {
      leg,
      current,
      target,
      targetCabin,
      seats,
      oldFare,
      newFare,
      difference: newFare - oldFare,
    };
  }

  /** FLT-12(a): the outbound still lands before the return leaves. */
  private async assertRoundTripOrder(
    leg: FlightBookingDocument,
    target: FlightLike,
  ): Promise<void> {
    if (!leg.roundTripGroupId) return;
    const other = await this.bookings.findOne({
      roundTripGroupId: leg.roundTripGroupId,
      _id: { $ne: leg._id },
      status: { $in: ['Confirmed', 'Completed'] },
    });
    if (!other) return;
    const otherFlight = (await this.flightModel
      .findById(other.segments[0]?.flightId)
      .lean()) as unknown as FlightLike | null;
    if (!otherFlight) return;
    const isOutbound = leg.datesStart.getTime() <= other.datesStart.getTime();
    if (
      isOutbound &&
      target.arrivalTimeUtc.getTime() > otherFlight.departureTimeUtc.getTime()
    ) {
      throw new BadRequestException(
        'The outbound flight must land before the return flight leaves',
      );
    }
    if (
      !isOutbound &&
      target.departureTimeUtc.getTime() < otherFlight.arrivalTimeUtc.getTime()
    ) {
      throw new BadRequestException(
        'The return flight must leave after the outbound flight lands',
      );
    }
  }

  /** The leg's segment and dates on the new flight. */
  private moveTo(
    target: FlightLike,
    cabinId: Types.ObjectId,
    cabinFare: number,
  ): Record<string, unknown> {
    return {
      'segments.0.flightId': target._id,
      'segments.0.cabinId': cabinId,
      'segments.0.departureTimeUtc': target.departureTimeUtc,
      'segments.0.arrivalTimeUtc': target.arrivalTimeUtc,
      'segments.0.startDate': target.departureTimeUtc,
      'segments.0.endDate': target.arrivalTimeUtc,
      'segments.0.cabinFare': cabinFare,
      // FLT-28: seats belong to the old flight's seat map.
      'segments.0.seatAssignments': [],
      datesStart: target.departureTimeUtc,
      datesEnd: target.arrivalTimeUtc,
    };
  }

  /**
   * After the leg moved: the held seats on the new flight become booked, the
   * old flight gets its seats back, the user is told, and a cheaper flight's
   * difference is refunded. A failed refund is retried by the completion job.
   */
  private async finishMove(
    leg: FlightBookingDocument,
    change: FlightBookingChange,
  ): Promise<RefundView | null> {
    await this.inventory.confirm(
      change.toFlightId.toString(),
      change.toCabinId.toString(),
      change.seats,
    );
    await this.inventory.releaseBooked(
      change.fromFlightId.toString(),
      change.fromCabinId.toString(),
      change.seats,
    );
    await this.releaseOldSeats(leg, change);
    const flights = new Map<string, FlightLike>();
    for (const id of [change.fromFlightId, change.toFlightId]) {
      const flight = (await this.flightModel
        .findById(id)
        .lean()) as FlightLike | null;
      if (flight) flights.set(id.toString(), flight);
    }
    await this.notifier.notify([leg.userId.toString()], 'BOOKING_CHANGED', {
      bookingType: 'flight',
      bookingId: leg._id.toString(),
      changeId: change._id.toString(),
      reference: leg.reference,
      from: segmentFlight(
        { flightId: change.fromFlightId, cabinId: change.fromCabinId },
        flights,
      ),
      to: segmentFlight(
        { flightId: change.toFlightId, cabinId: change.toCabinId },
        flights,
      ),
      difference: change.difference,
      currency: leg.currency,
    });
    if (change.refundAmount <= 0) return null;
    try {
      return await this.refundChange(leg, change);
    } catch (error) {
      this.logger.error(
        `Refund for flight change ${change._id.toString()} failed: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async refundChange(
    leg: FlightBookingDocument,
    change: FlightBookingChange,
  ): Promise<RefundView | null> {
    if (!this.refunds) return null;
    const refund = await this.refunds.issueRefund({
      bookingType: 'flight',
      bookingId: this.paymentAnchor(leg),
      changeId: change._id.toString(),
      amount: change.refundAmount,
      reason: 'FLIGHT_CHANGE',
    });
    await this.bookings.updateOne(
      { _id: leg._id },
      { $set: { 'changes.$[c].refundIssued': true } },
      { arrayFilters: [{ 'c._id': change._id }] },
    );
    return refund;
  }

  /** Pending -> Expired and the held seats released, once. */
  private async expire(
    legId: Types.ObjectId,
    change: FlightBookingChange,
  ): Promise<boolean> {
    const result = await this.bookings.updateOne(
      { _id: legId },
      { $set: { 'changes.$[c].status': 'Expired' } },
      {
        arrayFilters: [{ 'c._id': change._id, 'c.status': 'Pending Payment' }],
      },
    );
    if (result.modifiedCount !== 1) return false;
    await this.inventory.releaseHold(
      change.toFlightId.toString(),
      change.toCabinId.toString(),
      change.seats,
    );
    return true;
  }

  /** The booking id the trip's payment is stored under (PAY-03 refunds). */
  private paymentAnchor(leg: FlightBookingDocument): string {
    return leg.paidBookingId ?? leg._id.toString();
  }

  private flightView(
    flight: FlightLike,
    cabinId: Types.ObjectId,
  ): SegmentFlightView | null {
    return segmentFlight(
      { flightId: flight._id, cabinId },
      new Map([[flight._id.toString(), flight]]),
    );
  }
}
