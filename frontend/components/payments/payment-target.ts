import type { BookingType } from "./types";

/**
 * What the payment page pays for (PAY-01): the booking itself, or, with
 * `changeId`, the fare difference of a pending flight change on that booking
 * (FLT-27 bonus). A change payment is stored under the change id, so it is
 * looked up with `?changeId=` and never mixed up with the booking's own,
 * already Succeeded payment.
 */
export interface PaymentTarget {
  type: BookingType;
  id: string;
  /** Set for a change payment; flights only. */
  changeId?: string;
}

/** `GET /api/bookings/:type/:id/payment[?changeId=]`: the payment already started, or 404. */
export function existingPaymentPath({ type, id, changeId }: PaymentTarget): string {
  const base = `/api/bookings/${type}/${id}/payment`;
  return changeId ? `${base}?changeId=${encodeURIComponent(changeId)}` : base;
}

/** Body of `POST /api/payments`. */
export function startPaymentBody({ type, id, changeId }: PaymentTarget) {
  return changeId ? { bookingType: type, bookingId: id, changeId } : { bookingType: type, bookingId: id };
}

/** A change id from the URL: a 24-hex id on a flight, otherwise not a change payment. */
export function isValidChangeId(type: BookingType, changeId: string | undefined): boolean {
  return type === "flight" && changeId !== undefined && /^[a-f0-9]{24}$/i.test(changeId);
}
