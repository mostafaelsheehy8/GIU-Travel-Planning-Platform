import { requireUser } from "@/lib/auth/require";

/**
 * Any signed-in account (ACC-11 ownership is enforced by the API). Owners:
 * profile and password (Member 1), bookings (Member 3), reservations
 * (Member 5), itineraries (Member 7), posts (Member 8), favourites (Member 4),
 * notifications (Member 6). Dynamic: depends on the visitor's cookie.
 */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return children;
}
