import type { Metadata } from "next";
import { BarChart3, Building2, Flag, Hotel, Plane, Receipt, ScrollText, ShieldCheck, UserPlus, Users } from "lucide-react";
import { LinkCard } from "@/components/layout/link-card";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import type { AdminAccount } from "@/lib/admin/types";

export const metadata: Metadata = { title: "Admin" };

const SECTIONS = [
  { href: "/admin/accounts", title: "Accounts", text: "Search users and moderators, suspend or reactivate them, set a temporary password.", icon: Users },
  { href: "/admin/hotels/new", title: "New hotel", text: "Add a hotel, then create the moderator who manages it.", icon: Hotel },
  { href: "/admin/airlines/new", title: "New airline", text: "Add an airline, then create the moderator who manages its flights.", icon: Plane },
  { href: "/admin/moderators/new", title: "New moderator", text: "Create a hotel or airline moderator account linked to one provider.", icon: UserPlus },
  { href: "/admin/providers", title: "Airlines & hotels", text: "Deactivate or reactivate a provider. Confirmed bookings stay valid.", icon: Building2 },
  { href: "/admin/bookings", title: "Bookings", text: "Read-only list of every flight and hotel booking, with filters.", icon: Receipt },
  { href: "/admin/analytics", title: "Analytics", text: "Bookings and revenue per airline and hotel over a period.", icon: BarChart3 },
  { href: "/admin/reports", title: "Reports", text: "Content users reported: dismiss the report, or hide or delete the content.", icon: Flag },
  { href: "/admin/content", title: "Moderate content", text: "Hide or delete a post, comment, review or itinerary directly.", icon: ShieldCheck },
  { href: "/admin/audit-log", title: "Audit log", text: "Every recorded admin action, newest first: who did what, and when.", icon: ScrollText },
];

/** Dynamic SSR: the counts are live. */
export default async function AdminHome() {
  const [all, suspended] = await Promise.all([
    serverFetch<Page<AdminAccount>>("/api/admin/accounts"),
    serverFetch<Page<AdminAccount>>("/api/admin/accounts?status=SUSPENDED"),
  ]);
  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="text-sm text-muted-foreground">
          {all.total} accounts · {suspended.total} suspended
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SECTIONS.map((section) => (
          <LinkCard key={section.href} {...section} />
        ))}
      </div>
    </div>
  );
}
