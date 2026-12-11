import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";

/**
 * Payment (PAY-01, Member 6). Only registered users pay for their own
 * bookings; a guest goes to login and comes back here (ACC-10). The API still
 * checks ownership on every request. Dynamic: depends on the visitor's cookie.
 */
export default async function PayLayout({ children }: { children: React.ReactNode }) {
  await requireUser([Role.USER]);
  return children;
}
