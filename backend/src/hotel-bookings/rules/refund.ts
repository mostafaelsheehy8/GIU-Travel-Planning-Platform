import { refundPercent } from '../../flights/flight-policy';
import { BookingStatus } from '../../integration/integration.ports';
import { CancellationTier } from '../../integration/payment.ports';
import { daysBetween } from './dates';

/**
 * Whole days from today until the check-in date (HTL-10: the check-in date
 * minus today's date in the platform time zone, agreed with Member 4).
 */
export function daysBeforeCheckIn(checkIn: string, today: string): number {
  return daysBetween(today, checkIn);
}

/**
 * HTL-10 / FLT-09: the percentage of the tier with the highest threshold not
 * above the days left, otherwise 0%. Uses Member 2's `refundPercent()` so
 * hotels and flights pick tiers the same way (agreed with Member 4). Its tiers
 * name the threshold `daysBeforeDeparture`, so ours are renamed for the call.
 */
export function tierPercent(
  tiers: readonly CancellationTier[],
  daysLeft: number,
): number {
  return refundPercent(
    tiers.map((tier) => ({
      daysBeforeDeparture: tier.daysBefore,
      refundPercent: tier.refundPercent,
    })),
    daysLeft,
  );
}

/**
 * Splits a non-negative number into an exact integer and a power of ten, so
 * 33.3339 becomes { digits: 333339n, scale: 4 } (333339 / 10^4). Uses the
 * number's shortest decimal form, including exponent forms such as 1e-7.
 */
function toExactDecimal(value: number): { digits: bigint; scale: number } {
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value));
  if (!match) throw new Error(`Cannot read ${value} as a decimal number`);
  const [, whole, fraction = '', exponent = '0'] = match;
  const scale = fraction.length - Number(exponent);
  const digits = BigInt(whole + fraction);
  return scale >= 0
    ? { digits, scale }
    : { digits: digits * 10n ** BigInt(-scale), scale: 0 };
}

/**
 * HTL-21: the refund is a percentage of the full total, in cents, rounded down
 * so it never exceeds the tier (Member 5's approved decision). It uses exact
 * integer arithmetic, so the result is correct whatever number of decimals the
 * hotel's percentage has (Member 4 sets that precision in HTL-10).
 */
export function refundAmount(
  totalCents: number,
  refundPercent: number,
): number {
  if (!Number.isInteger(totalCents) || totalCents < 0) {
    throw new Error('totalCents must be a whole number of 0 or more');
  }
  if (
    !Number.isFinite(refundPercent) ||
    refundPercent < 0 ||
    refundPercent > 100
  ) {
    throw new Error('refundPercent must be between 0 and 100');
  }
  const { digits, scale } = toExactDecimal(refundPercent);
  // total x percent / 100, with the percent written as digits / 10^scale.
  // BigInt division of positive values rounds down.
  const refund = (BigInt(totalCents) * digits) / (100n * 10n ** BigInt(scale));
  return Number(refund);
}

export interface RefundQuote {
  daysBeforeCheckIn: number;
  /** 0 when no tier applies. */
  refundPercent: number;
  refundAmount: number;
}

/** HTL-21: the refund the user sees before confirming a cancellation. */
export function quoteRefund(
  tiers: readonly CancellationTier[],
  totalCents: number,
  checkIn: string,
  today: string,
): RefundQuote {
  const daysLeft = daysBeforeCheckIn(checkIn, today);
  const percent = tierPercent(tiers, daysLeft);
  return {
    daysBeforeCheckIn: daysLeft,
    refundPercent: percent,
    refundAmount: refundAmount(totalCents, percent),
  };
}

/**
 * HTL-21, GEN-11: only a Confirmed reservation can be cancelled, and only
 * before its check-in date. Returns why it cannot be cancelled, or null.
 */
export function cancellationProblem(
  status: BookingStatus,
  checkIn: string,
  today: string,
): string | null {
  if (status !== 'Confirmed') {
    return `Only Confirmed reservations can be cancelled (this one is ${status})`;
  }
  if (today >= checkIn) {
    return 'A reservation can only be cancelled before its check-in date';
  }
  return null;
}
