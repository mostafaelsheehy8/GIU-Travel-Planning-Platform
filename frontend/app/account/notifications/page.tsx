import type { Metadata } from "next";
import Link from "next/link";
import { Bell } from "lucide-react";
import { describeNotification } from "@/components/notifications/describe";
import { MarkReadButton } from "@/components/notifications/mark-read-button";
import type { NotificationsPage } from "@/components/notifications/types";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { serverFetch } from "@/lib/api/server";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

/**
 * GEN-01 notification list. Dynamic SSR: the list is personal and changes
 * all the time, so it is rendered per request with the visitor's cookies and
 * never cached; the page number is in the URL (GEN-05). The account layout
 * already requires a signed-in user.
 */
export default async function NotificationsListPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page } = await searchParams;
  const pageNumber = /^\d+$/.test(page ?? "") && Number(page) > 0 ? page! : "1";
  const result = await serverFetch<NotificationsPage>(`/api/notifications?page=${pageNumber}`);

  return (
    <div className="mx-auto grid max-w-3xl gap-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>

      {result.total === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications yet"
          description="Booking confirmations, cancellations, refunds, schedule changes and account updates will show here."
        />
      ) : result.data.length === 0 ? (
        <EmptyState
          title="This page is empty"
          action={<Link href="/account/notifications" className={buttonVariants({ variant: "outline" })}>Go to the first page</Link>}
        />
      ) : (
        <ul className="grid gap-2">
          {result.data.map((n) => {
            const view = describeNotification(n);
            return (
              <li
                key={n.id}
                className={cn(
                  "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start",
                  !n.read && "border-primary/40 bg-muted/40",
                )}
              >
                <div className="grid flex-1 gap-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {view.title}
                    {!n.read && <Badge>New</Badge>}
                  </p>
                  <p className="text-sm text-muted-foreground">{view.body}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</p>
                </div>
                <div className="flex gap-2">
                  {view.href && (
                    <Link href={view.href} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                      View booking
                    </Link>
                  )}
                  {!n.read && <MarkReadButton id={n.id} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Pagination page={result} />
    </div>
  );
}
