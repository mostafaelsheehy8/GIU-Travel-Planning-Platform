import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, isValidObjectId, Model } from 'mongoose';
import { todayInPlatformZone } from '../common/time';
import { assertTransition } from '../integration/booking-lifecycle';
import {
  ConfirmResult,
  NOTIFIER,
  Notifier,
  Payable,
  PaymentTarget,
  ProviderPolicy,
} from '../integration/payment.ports';
import { PLATFORM_CURRENCY } from './dto/hotel-reservation.dto';
import { isDuplicateKeyError, RoomLocksService } from './room-locks.service';
import { listNights } from './rules/dates';
import { newReservationReference } from './rules/reference';
import {
  HotelReservation,
  HotelReservationDocument,
} from './schemas/hotel-reservation.schema';

/** Tries for a new reference after a clash (about 1 in 2 billion each). */
const REFERENCE_ATTEMPTS = 5;

/** Thrown inside the transaction to undo it when the hold is not payable. */
class NotPayable extends Error {}

/**
 * HTL-17, GEN-11, PAY-02, ACC-15: what Member 6's payments module calls for a
 * hotel reservation (`PaymentTarget` in integration/payment.ports.ts). It is
 * provided as HOTEL_PAYMENT_TARGET; Member 1 connects it at integration.
 */
@Injectable()
export class HotelPaymentTarget implements PaymentTarget {
  private readonly logger = new Logger(HotelPaymentTarget.name);

  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
    @InjectConnection() private readonly connection: Connection,
    private readonly locks: RoomLocksService,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
  ) {}

  async getPayable(bookingId: string): Promise<Payable | null> {
    const reservation = await this.find(bookingId);
    if (!reservation) return null;
    return {
      id: reservation.id,
      userId: reservation.userId.toString(),
      status: reservation.status,
      totalAmount: reservation.totalAmount,
      currency: PLATFORM_CURRENCY,
      holdExpiresAt: reservation.holdExpiresAt,
      providerIds: [reservation.hotelId.toString()],
    };
  }

  /**
   * HTL-17: after a verified payment, Pending Payment becomes Confirmed with a
   * unique reference, but only while the hold is unexpired. One transaction
   * also makes the room locks permanent. Safe to call more than once, and only
   * one of confirmPaid and expireHolds can win for the same reservation.
   */
  async confirmPaid(
    bookingId: string,
    paymentId: string,
    now: Date = new Date(),
  ): Promise<ConfirmResult> {
    if (!isValidObjectId(bookingId)) return 'not_payable';

    for (let attempt = 1; attempt <= REFERENCE_ATTEMPTS; attempt += 1) {
      try {
        const confirmed = await this.confirmOnce(bookingId, paymentId, now);
        if (confirmed) {
          await this.notifyConfirmed(confirmed);
          return 'confirmed';
        }
        break;
      } catch (error) {
        // A reference clash: try again with a new one.
        if (!isDuplicateKeyError(error) || attempt === REFERENCE_ATTEMPTS) {
          throw error;
        }
      }
    }

    const current = await this.reservations
      .findById(bookingId, { status: 1 })
      .lean();
    return current?.status === 'Confirmed'
      ? 'already_confirmed'
      : 'not_payable';
  }

  /**
   * GEN-11: every Pending Payment reservation whose hold has ended becomes
   * Expired and its rooms are released. Returns the ids that this call
   * expired, so Member 6 can cancel their PaymentIntents.
   */
  async expireHolds(now: Date): Promise<string[]> {
    assertTransition('Pending Payment', 'Expired');
    const due = await this.reservations
      .find(
        { status: 'Pending Payment', holdExpiresAt: { $lte: now } },
        { _id: 1 },
      )
      .lean();

    const expired: string[] = [];
    for (const { _id } of due) {
      // The status condition makes a payment confirmed at the same moment win.
      const result = await this.reservations.updateOne(
        { _id, status: 'Pending Payment', holdExpiresAt: { $lte: now } },
        { $set: { status: 'Expired' } },
      );
      if (result.modifiedCount === 1) {
        await this.locks.releaseOwner('RESERVATION', _id.toString());
        expired.push(_id.toString());
      }
    }
    return expired;
  }

  /**
   * PAY-02: the policy copied when the hold was made, so the policy the user
   * accepts is the one HTL-21 uses. Unset times are left out.
   */
  async getPolicies(bookingId: string): Promise<ProviderPolicy[]> {
    const reservation = await this.find(bookingId);
    if (!reservation) return [];
    const { checkInTime, checkOutTime, cancellationTiers } = reservation.policy;
    return [
      {
        providerId: reservation.hotelId.toString(),
        providerName: reservation.hotelName,
        cancellationTiers: cancellationTiers.map((tier) => ({
          daysBefore: tier.daysBefore,
          refundPercent: tier.refundPercent,
        })),
        ...(checkInTime ? { checkInTime } : {}),
        ...(checkOutTime ? { checkOutTime } : {}),
      },
    ];
  }

  /**
   * ACC-15: users with a Confirmed reservation at this hotel whose check-in is
   * today or later (Cairo date), as agreed with Member 6.
   */
  async findUserIdsWithUpcomingConfirmedBookings(
    providerId: string,
    now: Date = new Date(),
  ): Promise<string[]> {
    if (!isValidObjectId(providerId)) return [];
    const userIds = await this.reservations.distinct('userId', {
      hotelId: providerId,
      status: 'Confirmed',
      checkIn: { $gte: todayInPlatformZone(now) },
    });
    return userIds.map((id) => id.toString());
  }

  private find(bookingId: string): Promise<HotelReservationDocument | null> {
    if (!isValidObjectId(bookingId)) return Promise.resolve(null);
    return this.reservations.findById(bookingId).exec();
  }

  /** Returns the confirmed reservation, or null if it is not payable. */
  private async confirmOnce(
    bookingId: string,
    paymentId: string,
    now: Date,
  ): Promise<HotelReservationDocument | null> {
    assertTransition('Pending Payment', 'Confirmed');
    const session = await this.connection.startSession();
    try {
      let confirmed: HotelReservationDocument | null = null;
      await session.withTransaction(async () => {
        confirmed = null;
        const updated = await this.reservations.findOneAndUpdate(
          {
            _id: bookingId,
            status: 'Pending Payment',
            holdExpiresAt: { $gt: now },
          },
          {
            $set: {
              status: 'Confirmed',
              reference: newReservationReference(),
              paymentId,
              confirmedAt: now,
            },
          },
          { session, new: true },
        );
        if (!updated) return;

        // Every room-night must still be locked by this hold; if not, undo.
        const expected =
          updated.rooms.length *
          listNights(updated.checkIn, updated.checkOut).length;
        const locked = await this.locks.makePermanent(updated.id, session);
        if (locked !== expected) throw new NotPayable();
        confirmed = updated;
      });
      return confirmed;
    } catch (error) {
      if (error instanceof NotPayable) return null;
      throw error;
    } finally {
      await session.endSession();
    }
  }

  /**
   * HTL-17: the user is notified once. The payment has already succeeded, so a
   * notification failure is logged instead of failing the confirmation.
   */
  private async notifyConfirmed(
    reservation: HotelReservationDocument,
  ): Promise<void> {
    try {
      await this.notifier.notify(
        [reservation.userId.toString()],
        'BOOKING_CONFIRMED',
        // "With the reservation details" (HTL-17): the fields HTL-20 lists.
        {
          bookingType: 'hotel',
          reservationId: reservation.id,
          reference: reservation.reference,
          hotelId: reservation.hotelId.toString(),
          hotelName: reservation.hotelName,
          checkIn: reservation.checkIn,
          checkOut: reservation.checkOut,
          rooms: reservation.rooms.map((room) => ({
            name: room.name,
            type: room.type,
            adults: room.adults,
            childAges: [...room.childAges],
          })),
          totalAmount: reservation.totalAmount,
          currency: PLATFORM_CURRENCY,
        },
      );
    } catch (error) {
      this.logger.error(
        `Could not notify the user about reservation ${reservation.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
