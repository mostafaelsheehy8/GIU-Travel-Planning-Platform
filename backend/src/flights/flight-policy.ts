/** FLT-09 helpers, shared with Member 3 for booking cancellations (FLT-26). */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface RefundTier {
  daysBeforeDeparture: number;
  refundPercent: number;
}

/**
 * Whole days left before departure, rounded down and not clamped, so it is
 * negative after departure. Rounding down is a team decision: the workbook
 * does not say how to count days.
 */
export function daysRemaining(
  departureUtc: Date,
  now: Date = new Date(),
): number {
  return Math.floor((departureUtc.getTime() - now.getTime()) / MS_PER_DAY);
}

/**
 * The tier with the highest threshold not above the days remaining, otherwise
 * 0%. Thresholds are never negative, so negative days always give 0%.
 */
export function refundPercent(
  tiers: readonly RefundTier[],
  daysLeft: number,
): number {
  let best: RefundTier | undefined;
  for (const tier of tiers) {
    if (
      tier.daysBeforeDeparture <= daysLeft &&
      (!best || tier.daysBeforeDeparture > best.daysBeforeDeparture)
    ) {
      best = tier;
    }
  }
  return best?.refundPercent ?? 0;
}
