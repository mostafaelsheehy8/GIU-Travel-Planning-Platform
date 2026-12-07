/** Shapes from backend/src/payments/dto/payment.dto.ts (PAY-01, PAY-02). */

export type BookingType = "flight" | "hotel";
export const BOOKING_TYPES: readonly BookingType[] = ["flight", "hotel"];

export function isBookingType(value: string): value is BookingType {
  return (BOOKING_TYPES as readonly string[]).includes(value);
}

export interface CancellationTier {
  daysBefore: number;
  refundPercent: number;
}

export interface BaggagePolicy {
  freeBags: number;
  maxWeightKg: number;
  /** Cents. */
  extraBagPrice: number;
  maxExtraBags: number;
}

export interface ProviderPolicy {
  providerId: string;
  providerName: string;
  cancellationTiers: CancellationTier[];
  /** Flights only. */
  baggage?: BaggagePolicy;
  /** Hotels only, "HH:mm". */
  checkInTime?: string;
  checkOutTime?: string;
}

/** `GET /api/bookings/:type/:id/policies`, `POST …/accept-policies`. */
export interface BookingPolicies {
  bookingType: BookingType;
  bookingId: string;
  policies: ProviderPolicy[];
  /** Null until the user accepts. */
  acceptedAt: string | null;
}

export type PaymentStatus = "Pending" | "Succeeded" | "Failed" | "Cancelled";

/** `GET /api/payments/:id`, `GET /api/bookings/:type/:id/payment`. */
export interface Payment {
  id: string;
  bookingType: BookingType;
  bookingId: string;
  changeOf: string | null;
  /** Integer cents of the platform currency (PAY-04). */
  amount: number;
  currency: string;
  status: PaymentStatus;
  createdAt: string;
  updatedAt: string;
}

/** `POST /api/payments`, `POST /api/payments/:id/retry`. */
export interface PaymentSession extends Payment {
  clientSecret: string;
  /** Pay before this, or the booking expires (GEN-11). */
  holdExpiresAt: string;
}
