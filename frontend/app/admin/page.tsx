import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import type { AdminAccount } from "@/lib/admin/types";

export const metadata: Metadata = { title: "Admin" };

const SECTIONS = [
  { href: "/admin/accounts", title: "Accounts", text: "Search users and moderators, suspend or reactivate them, set a temporary password." },
  { href: "/admin/moderators/new", title: "New moderator", text: "Create a hotel or airline moderator account linked to one provider." },
  { href: "/admin/providers", title: "Airlines & hotels", text: "Deactivate or reactivate a provider. Confirmed bookings stay valid." },
  { href: "/admin/bookings", title: "Bookings", text: "Read-only list of every flight and hotel booking, with filters." },
  { href: "/admin/analytics", title: "Analytics", text: "Bookings and revenue per airline and hotel over a period." },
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
          <Link key={section.href} href={section.href} className="rounded-xl focus-visible:outline-2">
            <Card className="h-full transition-colors hover:bg-muted/50">
              <CardHeader>
                <CardTitle>{section.title}</CardTitle>
                <CardDescription>{section.text}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
