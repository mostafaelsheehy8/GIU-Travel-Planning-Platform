import type { CancellationTier } from "@/lib/hotels/types";

/**
 * HTL-10, HTL-21: the refund a guest gets when cancelling, in words. The tier
 * with the highest threshold not above the days left applies; with no tier
 * that applies, the refund is 0%.
 */
export function CancellationPolicy({ tiers }: { tiers: CancellationTier[] }) {
  if (tiers.length === 0) {
    return <p className="text-sm text-muted-foreground">No refund if you cancel.</p>;
  }
  const sorted = [...tiers].sort((a, b) => b.daysBefore - a.daysBefore);
  const lowest = sorted[sorted.length - 1];
  return (
    <ul className="grid gap-1 text-sm">
      {sorted.map((tier) => (
        <li key={tier.daysBefore}>
          {tier.daysBefore === 0
            ? "Up to the check-in date"
            : `${tier.daysBefore} or more ${tier.daysBefore === 1 ? "day" : "days"} before check-in`}
          : <strong>{tier.refundPercent}% refund</strong>
        </li>
      ))}
      {lowest.daysBefore > 0 && (
        <li className="text-muted-foreground">
          Fewer than {lowest.daysBefore} {lowest.daysBefore === 1 ? "day" : "days"} before check-in: no refund
        </li>
      )}
    </ul>
  );
}
