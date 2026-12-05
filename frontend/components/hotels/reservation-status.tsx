import { Badge } from "@/components/ui/badge";
import type { ReservationStatus } from "@/lib/hotels/booking";

const LABELS: Record<ReservationStatus, string> = {
  "Pending Payment": "Waiting for payment",
  Confirmed: "Confirmed",
  Completed: "Completed",
  Cancelled: "Cancelled",
  Expired: "Expired",
};

/** HTL-20, HTL-22: a reservation's status as a badge. */
export function ReservationStatusBadge({ status }: { status: ReservationStatus }) {
  const variant =
    status === "Confirmed" ? "default" : status === "Cancelled" || status === "Expired" ? "destructive" : status === "Completed" ? "secondary" : "outline";
  return <Badge variant={variant}>{LABELS[status] ?? status}</Badge>;
}

/** "2 adults, 1 child (age 5)" for one room. */
export function guestsText(adults: number, childAges: number[]): string {
  const parts = [`${adults} ${adults === 1 ? "adult" : "adults"}`];
  if (childAges.length > 0) {
    parts.push(
      `${childAges.length} ${childAges.length === 1 ? "child" : "children"} (${childAges.length === 1 ? "age" : "ages"} ${childAges.join(", ")})`,
    );
  }
  return parts.join(", ");
}
