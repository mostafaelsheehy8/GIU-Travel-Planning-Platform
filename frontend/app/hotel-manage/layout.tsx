import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";

/**
 * Hotel moderator area. Owners: hotel profile, rooms, availability and
 * policies (Member 4); reservations and review replies (Member 5). Dynamic SSR.
 */
export default async function HotelManageLayout({ children }: { children: React.ReactNode }) {
  await requireUser([Role.HOTEL_MODERATOR]);
  return children;
}
