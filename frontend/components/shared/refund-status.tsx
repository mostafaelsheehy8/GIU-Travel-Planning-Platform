import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

/** PAY-03: the three refund statuses the backend records. */
export type RefundStatusValue = "Pending" | "Refunded" | "Failed";

/**
 * The `refund` object on both booking details: hotel `GET /api/hotel-bookings/:id`
 * and flight `GET /api/flight-bookings/:id`, or `GET /api/refunds/:id`.
 * Only status, amount and currency are needed.
 */
export interface RefundLike {
  status: RefundStatusValue | (string & {});
  /** Smallest currency unit (cents), as the API sends it. */
  amount: number;
  currency: string;
  reason?: string | null;
  createdAt?: string | null;
}

const STATUS: Record<RefundStatusValue, { label: string; text: string; icon: typeof Clock; badge: "secondary" | "default" | "destructive" }> = {
  Pending: { label: "Pending", text: "Your refund is being processed.", icon: Clock, badge: "secondary" },
  Refunded: { label: "Refunded", text: "The money was sent back to your original payment method.", icon: CheckCircle2, badge: "default" },
  Failed: { label: "Failed", text: "The refund could not be completed. Please contact support.", icon: XCircle, badge: "destructive" },
};

/**
 * PAY-03: a refund's status (Pending, Refunded, Failed) and amount on a
 * booking details page. Works in Server and Client Components.
 *
 *   {booking.refund ? <RefundStatus refund={booking.refund} /> : <p>No refund has been issued.</p>}
 *
 * `compact` shows just the badge and amount, for a table cell.
 */
export function RefundStatus({
  refund,
  compact = false,
  className,
}: {
  refund: RefundLike;
  compact?: boolean;
  className?: string;
}) {
  const known = STATUS[refund.status as RefundStatusValue];
  const amount = formatMoney(refund.amount, refund.currency);
  const badge = (
    <Badge variant={known?.badge ?? "outline"}>
      {known && <known.icon aria-hidden />}
      {known?.label ?? refund.status}
    </Badge>
  );

  if (compact) {
    return (
      <span className={cn("inline-flex items-center gap-2 text-sm", className)}>
        {badge}
        <span>{amount}</span>
      </span>
    );
  }

  return (
    <div role="status" className={cn("grid gap-1 rounded-xl border p-4 text-sm", className)}>
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Refund of {amount}</span>
        {badge}
      </p>
      <p className="text-muted-foreground">{known?.text ?? `Status: ${refund.status}.`}</p>
      {refund.createdAt && (
        <p className="text-xs text-muted-foreground">Requested {formatDateTime(refund.createdAt)}</p>
      )}
    </div>
  );
}
