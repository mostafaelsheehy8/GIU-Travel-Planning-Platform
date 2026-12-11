import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/format";
import type { BaggagePolicy, CancellationTier } from "@/lib/flights/types";

/**
 * FLT-08: the airline's extra-bag policy. Each extra bag has the cabin's
 * maximum bag weight, shown in the cabin table.
 */
export function ExtraBagPolicy({ policy }: { policy: BaggagePolicy | null }) {
  return (
    <section aria-labelledby="extra-bags" className="grid gap-2">
      <h2 id="extra-bags" className="text-lg font-semibold">Extra bags</h2>
      {!policy || policy.maxExtraBagsPerPassenger === 0 ? (
        <p className="text-sm text-muted-foreground">This airline does not sell extra bags.</p>
      ) : (
        <p className="text-sm">
          {formatMoney(policy.extraBagPrice, policy.currency)} per extra bag, up to{" "}
          {policy.maxExtraBagsPerPassenger} per passenger. Each extra bag can weigh as much as the cabin&apos;s
          free bags.
        </p>
      )}
    </section>
  );
}

function tierLabel(days: number): string {
  if (days === 0) return "Any time before departure";
  return `${days} or more ${days === 1 ? "day" : "days"} before departure`;
}

/**
 * FLT-09, FLT-17: the airline's cancellation tiers. The refund uses the tier
 * with the highest number of days that is not more than the days left before
 * departure; when no tier applies, there is no refund. Shown from the most
 * days to the fewest, so the user reads it as a timeline.
 */
export function CancellationPolicy({ tiers }: { tiers: CancellationTier[] }) {
  const sorted = [...tiers].sort((a, b) => b.daysBeforeDeparture - a.daysBeforeDeparture);
  const fewest = sorted.at(-1)?.daysBeforeDeparture;
  return (
    <section aria-labelledby="cancellation" className="grid gap-2">
      <h2 id="cancellation" className="text-lg font-semibold">Cancellation policy</h2>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">Cancelling a booking on this airline gives no refund.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When you cancel</TableHead>
              <TableHead className="text-right">Refund</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((tier) => (
              <TableRow key={tier.daysBeforeDeparture}>
                <TableCell className="whitespace-normal">{tierLabel(tier.daysBeforeDeparture)}</TableCell>
                <TableCell className="text-right tabular-nums">{tier.refundPercent}%</TableCell>
              </TableRow>
            ))}
            {fewest !== undefined && fewest > 0 && (
              <TableRow>
                <TableCell className="whitespace-normal">
                  Fewer than {fewest} {fewest === 1 ? "day" : "days"} before departure
                </TableCell>
                <TableCell className="text-right tabular-nums">0%</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
