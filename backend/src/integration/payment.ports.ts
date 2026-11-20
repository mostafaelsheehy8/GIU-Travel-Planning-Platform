/**
 * Contracts between payments (Member 6) and the booking modules: flight
 * bookings (Member 3) and hotel reservations (Member 5). Agreed 2026-11-07.
 *
 * Payments calls the booking modules (confirm, expire, policies) and they call
 * payments (refunds, notifications). Both sides depend on these tokens instead
 * of importing each other's modules, so there is no circular import. Each owner
 * registers its own adapter, e.g. `{ provide: HOTEL_PAYMENT_TARGET, useExisting:
 * HotelReservationsService }`; Member 1 decides the final wiring at integration.
 *
 * Money is always an integer in the smallest unit of the single platform
 * currency (PAY-04), e.g. cents.
 */
import { BookingStatus, BookingType } from './integration.ports';

// ---------------------------------------------------------------------------
// Implemented by Members 3 and 5, used by payments (PAY-01, PAY-02, GEN-11)
// ---------------------------------------------------------------------------

export const FLIGHT_PAYMENT_TARGET = Symbol('FLIGHT_PAYMENT_TARGET');
export const HOTEL_PAYMENT_TARGET = Symbol('HOTEL_PAYMENT_TARGET');

/** What payments needs to know about a booking before charging for it. */
export interface Payable {
  id: string;
  userId: string;
  status: BookingStatus;
  /** Smallest currency unit, e.g. cents. */
  totalAmount: number;
  currency: string;
  holdExpiresAt: Date;
  /**
   * Every airline or hotel in the booking, for the provider-active check
   * (ACC-15). One for a hotel; two for a round trip on different airlines.
   */
  providerIds: string[];
}

/**
 * - `confirmed`: this call moved Pending Payment to Confirmed.
 * - `already_confirmed`: an earlier call did; nothing changed.
 * - `not_payable`: the booking is not Pending Payment, or its hold has expired.
 */
export type ConfirmResult =
  | 'confirmed'
  | 'already_confirmed'
  | 'not_payable'
  /**
   * PAY-03: the booking is already Confirmed by a different payment (a round
   * trip paid once on each leg). Payments refunds this one in full with
   * `DUPLICATE_PAYMENT`. Unlike `already_confirmed`, which a resent webhook
   * for the payment that confirmed it also returns and is never refunded.
   */
  | 'paid_by_other_payment';

export interface CancellationTier {
  /** Days before departure or check-in (integer >= 0). */
  daysBefore: number;
  /** 0 to 100. */
  refundPercent: number;
}

/**
 * The policies shown before payment (PAY-02), as snapshotted when the hold was
 * created. One entry per provider: a round trip on two airlines has two.
 */
export interface ProviderPolicy {
  providerId: string;
  providerName: string;
  cancellationTiers: CancellationTier[];
  /** Flights only (FLT-04, FLT-08). */
  baggage?: {
    freeBags: number;
    maxWeightKg: number;
    /** Smallest currency unit. */
    extraBagPrice: number;
    maxExtraBags: number;
  };
  /** Hotels only (HTL-09), "HH:mm". */
  checkInTime?: string;
  checkOutTime?: string;
}

export interface PaymentTarget {
  /** Null when the booking does not exist. */
  getPayable(bookingId: string): Promise<Payable | null>;

  /**
   * After a verified Stripe success. Must be atomic: only Pending Payment with
   * an unexpired hold becomes Confirmed. Safe to call more than once.
   */
  confirmPaid(bookingId: string, paymentId: string): Promise<ConfirmResult>;

  /**
   * Moves every Pending Payment booking whose hold ended before `now` to
   * Expired, releases its seats or rooms, and returns the expired ids so
   * payments can cancel their PaymentIntents (GEN-11).
   */
  expireHolds(now: Date): Promise<string[]>;

  getPolicies(bookingId: string): Promise<ProviderPolicy[]>;

  /** Users with upcoming Confirmed bookings at a provider (ACC-15 notices). */
  findUserIdsWithUpcomingConfirmedBookings(
    providerId: string,
  ): Promise<string[]>;

  /**
   * FLT-27 (Bonus, flights only): the fare difference of a pending booking
   * change, to pay with `POST /api/payments { bookingType, bookingId,
   * changeId }`. Null when the change does not exist.
   */
  getChangePayable?(changeId: string): Promise<ChangePayable | null>;

  /**
   * FLT-27: after a verified Stripe success for a change payment. Only a
   * Pending Payment change with an unexpired hold, on a booking that is still
   * Confirmed, is applied; otherwise `not_payable` and payments refunds it.
   */
  confirmChangePaid?(
    changeId: string,
    paymentId: string,
  ): Promise<ConfirmResult>;
}

/**
 * FLT-27: a fare difference to pay. `id` is the change id; the payment is
 * stored under it. `bookingId` is the leg being changed, and `changeOf` the
 * booking id the trip's original payment is stored under, so refunds can
 * draw on every payment of the trip.
 */
export interface ChangePayable extends Payable {
  bookingId: string;
  changeOf: string;
}

// ---------------------------------------------------------------------------
// Implemented by Member 6, used by Members 3 and 5 (PAY-03)
// ---------------------------------------------------------------------------

export const REFUNDS = Symbol('REFUNDS');

export type RefundStatus = 'Pending' | 'Refunded' | 'Failed';
/**
 * HOLD_EXPIRED is used by payments only: a payment that Stripe confirms after
 * the hold ended is refunded in full instead of confirming the booking.
 */
export type RefundReason =
  | 'USER_CANCELLATION'
  | 'PROVIDER_CANCELLATION'
  | 'HOLD_EXPIRED'
  /** FLT-27: the difference when a booking moves to a cheaper flight. */
  | 'FLIGHT_CHANGE'
  /** A second payment for a booking another payment already confirmed. */
  | 'DUPLICATE_PAYMENT';

export interface RefundView {
  id: string;
  status: RefundStatus;
  /** Smallest currency unit. */
  amount: number;
  currency: string;
  reason: RefundReason;
  createdAt: Date;
}

export interface IssueRefundInput {
  bookingType: BookingType;
  bookingId: string;
  /**
   * Computed by the booking owner from the provider's tiers (FLT-26, HTL-21);
   * the full paid amount for a provider cancellation (FLT-06).
   */
  amount: number;
  reason: RefundReason;
  /**
   * FLT-27: set for the partial refund of a change to a cheaper flight. The
   * refund is recorded under this id and drawn from the payments of
   * `bookingId`, which stays Confirmed and can still be cancelled later.
   */
  changeId?: string;
}

export interface Refunds {
  /**
   * Issues a Stripe refund for a cancelled booking. Returns null for an amount
   * of 0. Calling it again for the same booking returns the existing refund.
   */
  issueRefund(input: IssueRefundInput): Promise<RefundView | null>;

  /** The refund shown on booking details, or null if there is none. */
  findForBooking(
    bookingType: BookingType,
    bookingId: string,
  ): Promise<RefundView | null>;
}

// ---------------------------------------------------------------------------
// Implemented by Member 6, used by Members 2, 3 and 5 (GEN-01)
// ---------------------------------------------------------------------------

export const NOTIFIER = Symbol('NOTIFIER');

/** Account and provider events go through Notifications.publish instead. */
export type NotificationType =
  | 'BOOKING_CONFIRMED'
  | 'BOOKING_CANCELLED'
  | 'REFUND_UPDATED'
  | 'FLIGHT_SCHEDULE_CHANGED'
  /** FLT-27: the user moved a Confirmed booking to another flight. */
  | 'BOOKING_CHANGED';

export interface Notifier {
  /** One in-app notification per user; `payload` holds the event details. */
  notify(
    userIds: string[],
    type: NotificationType,
    payload: Record<string, unknown>,
  ): Promise<void>;
}
