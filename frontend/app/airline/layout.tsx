import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";

/**
 * Airline moderator area. Owners: airline, policies, flights and seat map
 * (Member 2); bookings per flight and CSV (Member 3). Dynamic SSR.
 */
export default async function AirlineLayout({ children }: { children: React.ReactNode }) {
  await requireUser([Role.AIRLINE_MODERATOR]);
  return children;
}
