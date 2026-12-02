import { AdminNav } from "@/components/admin/admin-nav";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";

/**
 * Admin area. Owners: accounts, moderators, providers, bookings and analytics
 * (Member 1); hotel creation (Member 4); audit log (Member 6); reports and
 * content (Member 8). Dynamic SSR (spec section 9): every page shows live
 * data for one admin, so nothing here is cached.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireUser([Role.ADMIN]);
  return (
    <div className="grid gap-6">
      <AdminNav />
      {children}
    </div>
  );
}
