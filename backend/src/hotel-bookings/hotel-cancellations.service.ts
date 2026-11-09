import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';
import { todayInPlatformZone } from '../common/time';
import { assertTransition } from '../integration/booking-lifecycle';
import {
  NOTIFIER,
  Notifier,
  REFUNDS,
  Refunds,
  RefundView,
} from '../integration/payment.ports';
import { CancellationQuoteDto } from './dto/cancel-reservation.dto';
import {
  HotelReservationDto,
  PLATFORM_CURRENCY,
  toHotelReservationDto,
} from './dto/hotel-reservation.dto';
import { HotelReservationsService } from './hotel-reservations.service';
import { RoomLocksService } from './room-locks.service';
import { cancellationProblem, quoteRefund, RefundQuote } from './rules/refund';
import {
  HotelReservation,
  HotelReservationDocument,
} from './schemas/hotel-reservation.schema';

/**
 * HTL-21: a user cancels their own Confirmed reservation as a whole, before
 * the check-in date, after seeing the refund from the hotel's tiers (copied
 * at hold time) on the full total. Partial cancellation is not supported.
 */
@Injectable()
export class HotelCancellationsService {
  private readonly logger = new Logger(HotelCancellationsService.name);

  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
    @InjectConnection() private readonly connection: Connection,
    private readonly owned: HotelReservationsService,
    private readonly locks: RoomLocksService,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
    // Member 6 registers REFUNDS; until then cancelling fails with 501.
    @Optional() @Inject(REFUNDS) private readonly refunds?: Refunds,
  ) {}

  /** HTL-21: the refund the user would get if they cancelled now. */
  async quote(
    userId: string,
    reservationId: string,
    now: Date = new Date(),
  ): Promise<CancellationQuoteDto> {
    const reservation = await this.owned.findOwned(userId, reservationId, now);
    const quote = this.quoteOrThrow(reservation, todayInPlatformZone(now));
    return {
      daysBeforeCheckIn: quote.daysBeforeCheckIn,
      refundPercent: quote.refundPercent,
      refundAmount: quote.refundAmount,
      currency: PLATFORM_CURRENCY,
    };
  }

  /**
   * HTL-21: in one transaction, Confirmed becomes Cancelled and every room
   * lock is released, so the nights can be booked again. Then the user is
   * notified and the refund is created (PAY-03).
   *
   * Member 5's decision: if creating the refund fails, the reservation stays
   * Cancelled and the error is returned; calling cancel again only retries
   * the refund, which Member 6 makes safe to repeat.
   */
  async cancel(
    userId: string,
    reservationId: string,
    now: Date = new Date(),
  ): Promise<HotelReservationDto> {
    // Checked first, so nothing changes while refunds cannot be created.
    const refunds = this.refunds;
    if (!refunds) {
      throw new NotImplementedException(
        'Refunds are not integrated yet (Member 6)',
      );
    }

    const reservation = await this.owned.findOwned(userId, reservationId, now);
    if (reservation.status === 'Cancelled') {
      return this.withRefund(refunds, reservation);
    }

    const quote = this.quoteOrThrow(reservation, todayInPlatformZone(now));
    assertTransition('Confirmed', 'Cancelled');
    const cancelled = await this.cancelAndRelease(reservation, quote, now);
    if (!cancelled) {
      // Changed since it was read: another cancel won (return its result),
      // or the check-in date was reached (409).
      const current = await this.owned.findOwned(userId, reservationId, now);
      if (current.status === 'Cancelled') {
        return this.withRefund(refunds, current);
      }
      this.quoteOrThrow(current, todayInPlatformZone(now));
      throw new ConflictException('The reservation could not be cancelled');
    }

    await this.notifyCancelled(cancelled);
    return this.withRefund(refunds, cancelled);
  }

  /** The tier refund, or 409 if the reservation cannot be cancelled. */
  private quoteOrThrow(
    reservation: HotelReservationDocument,
    today: string,
  ): RefundQuote {
    const problem = cancellationProblem(
      reservation.status,
      reservation.checkIn,
      today,
    );
    if (problem) throw new ConflictException(problem);
    return quoteRefund(
      reservation.policy.cancellationTiers,
      reservation.totalAmount,
      reservation.checkIn,
      today,
    );
  }

  /**
   * Cancelled only if still Confirmed and before check-in, so two cancels
   * cannot both win. Returns null if the reservation changed in the meantime.
   */
  private async cancelAndRelease(
    reservation: HotelReservationDocument,
    quote: RefundQuote,
    now: Date,
  ): Promise<HotelReservationDocument | null> {
    const session = await this.connection.startSession();
    try {
      let cancelled: HotelReservationDocument | null = null;
      await session.withTransaction(async () => {
        cancelled = await this.reservations.findOneAndUpdate(
          {
            _id: reservation._id,
            status: 'Confirmed',
            checkIn: { $gt: todayInPlatformZone(now) },
          },
          {
            $set: {
              status: 'Cancelled',
              cancelledAt: now,
              refundAmount: quote.refundAmount,
              refundPercent: quote.refundPercent,
            },
          },
          { session, new: true },
        );
        if (cancelled) {
          await this.locks.releaseOwner('RESERVATION', reservation.id, session);
        }
      });
      return cancelled;
    } finally {
      await session.endSession();
    }
  }

  /** PAY-03: creates (or, on a retry, returns) the refund. */
  private async withRefund(
    refunds: Refunds,
    reservation: HotelReservationDocument,
  ): Promise<HotelReservationDto> {
    const refund: RefundView | null = await refunds.issueRefund({
      bookingType: 'hotel',
      bookingId: reservation.id,
      amount: reservation.refundAmount ?? 0,
      reason: 'USER_CANCELLATION',
    });
    return toHotelReservationDto(reservation, refund);
  }

  /**
   * The cancellation has happened, so a notification failure is logged
   * rather than undoing it.
   */
  private async notifyCancelled(
    reservation: HotelReservationDocument,
  ): Promise<void> {
    try {
      await this.notifier.notify(
        [reservation.userId.toString()],
        'BOOKING_CANCELLED',
        {
          bookingType: 'hotel',
          reservationId: reservation.id,
          reference: reservation.reference,
          hotelId: reservation.hotelId.toString(),
          hotelName: reservation.hotelName,
          checkIn: reservation.checkIn,
          checkOut: reservation.checkOut,
          refundPercent: reservation.refundPercent ?? 0,
          refundAmount: reservation.refundAmount ?? 0,
          currency: PLATFORM_CURRENCY,
        },
      );
    } catch (error) {
      this.logger.error(
        `Could not notify the user about cancelled reservation ${reservation.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
