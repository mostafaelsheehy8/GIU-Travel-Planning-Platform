import type { Metadata } from "next";
import Link from "next/link";
import { EmptyTableRow } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Audit log" };

/** `GET /api/admin/audit-logs` (GEN-07), one row (AuditLogDto). */
interface AuditLog {
  id: string;
  /** e.g. "ACCOUNT_SUSPENDED", "POST_DELETED", "PROVIDER_DEACTIVATED". */
  action: string;
  targetType: "account" | "hotel" | "airline" | "post" | "comment" | "review" | "itinerary" | (string & {});
  targetId: string;
  /** null when the admin's account no longer exists. */
  actor: { id: string; name: string; email: string } | null;
  createdAt: string;
}

/** "ACCOUNT_PASSWORD_RESET" -> "Account password reset". */
function actionLabel(action: string): string {
  const words = action.toLowerCase().split("_").filter(Boolean).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Public pages that show a target; deleted content simply 404s there. */
function targetHref(type: string, id: string): string | undefined {
  if (!/^[a-f\d]{24}$/i.test(id)) return undefined;
  if (type === "hotel") return `/hotels/${id}`;
  if (type === "post") return `/blog/${id}`;
  if (type === "itinerary") return `/itineraries/${id}`;
  return undefined;
}

/**
 * GEN-07 audit log of admin actions (suspensions, deletions, provider
 * changes, moderation). Dynamic SSR: admin-only data that changes with every
 * action, so it is rendered per request with the admin's cookies and never
 * cached; the page number is in the URL (GEN-05). The admin layout already
 * requires the ADMIN role, and the backend checks it again.
 */
export default async function AuditLogPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page } = await searchParams;
  const pageNumber = /^\d+$/.test(page ?? "") && Number(page) > 0 ? page! : "1";
  const logs = await serverFetch<Page<AuditLog>>(`/api/admin/audit-logs?page=${pageNumber}`);

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="text-sm text-muted-foreground">Every recorded admin action, newest first.</p>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Admin</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Target</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.data.length === 0 && (
              <EmptyTableRow colSpan={4}>
                {logs.total === 0 ? "No admin actions have been recorded yet." : "This page is empty."}
              </EmptyTableRow>
            )}
            {logs.data.map((log) => {
              const href = targetHref(log.targetType, log.targetId);
              return (
                <TableRow key={log.id}>
                  <TableCell className="whitespace-nowrap">{formatDateTime(log.createdAt)}</TableCell>
                  <TableCell>
                    {log.actor ? (
                      <>
                        <div className="font-medium">{log.actor.name}</div>
                        <div className="text-xs text-muted-foreground">{log.actor.email}</div>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Deleted account</span>
                    )}
                  </TableCell>
                  <TableCell>{actionLabel(log.action)}</TableCell>
                  <TableCell>
                    <div className="capitalize">{log.targetType}</div>
                    {href ? (
                      <Link href={href} className="font-mono text-xs underline">{log.targetId}</Link>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground">{log.targetId}</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Pagination page={logs} />
    </div>
  );
}
