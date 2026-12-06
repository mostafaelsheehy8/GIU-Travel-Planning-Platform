import { Badge } from "@/components/ui/badge";
import type { FlightStatus } from "@/lib/flights/types";

const VARIANT: Record<FlightStatus, "default" | "secondary" | "destructive"> = {
  Scheduled: "default",
  Departed: "secondary",
  Cancelled: "destructive",
};

/** FLT-30: a flight's status on the airline moderator's pages. */
export function FlightStatusBadge({ status }: { status: FlightStatus }) {
  return <Badge variant={VARIANT[status]}>{status}</Badge>;
}
