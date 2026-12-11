import type { Metadata } from "next";
import Link from "next/link";
import { EmptyRow } from "@/components/admin/empty-row";
import { FilterBar, FilterField, selectClass } from "@/components/admin/filter-bar";
import { Pager } from "@/components/admin/pager";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import type { AdminReport } from "@/lib/blog/types";
import { formatDateTime } from "@/lib/format";
import { ReportActions } from "./report-actions";

export const metadata: Metadata = { title: "Reports" };

type Search = { status?: string; type?: string; page?: string };

/** GEN-09 report queue. Dynamic SSR: filters are in the URL; open reports first by default. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["status", "type", "page"] as const) if (params[key]) query.set(key, params[key]!);
  const reports = await serverFetch<Page<AdminReport>>(`/api/admin/reports?${query}`);

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
      <FilterBar resetHref="/admin/reports">
        <FilterField label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={params.status ?? "OPEN"} className={selectClass}>
            {["OPEN", "DISMISSED", "HIDDEN", "DELETED"].map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
          </select>
        </FilterField>
        <FilterField label="Content" htmlFor="type">
          <select id="type" name="type" defaultValue={params.type ?? ""} className={selectClass}>
            <option value="">All types</option>
            {["post", "comment", "review", "itinerary"].map((t) => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
          </select>
        </FilterField>
      </FilterBar>

      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Content</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Reported by</TableHead>
              <TableHead>Status</TableHead>
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reports.data.length === 0 && <EmptyRow colSpan={5}>No reports here. Nothing needs your attention.</EmptyRow>}
            {reports.data.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <div className="font-medium capitalize">{r.targetType}</div>
                  {/* GEN-10: a comment opens its post, a review its hotel. */}
                  {r.contentPath ? (
                    <Link href={r.contentPath} className="text-xs underline">
                      {r.targetType === "comment" ? "View the post" : r.targetType === "review" ? "View the hotel" : `View ${r.targetType}`}
                    </Link>
                  ) : (
                    <span className="text-xs text-muted-foreground">{r.status === "DELETED" ? "Deleted" : "No longer available"}</span>
                  )}
                </TableCell>
                <TableCell className="max-w-xs whitespace-pre-wrap break-words">{r.reason}</TableCell>
                <TableCell>{r.reporter.name}<div className="text-xs text-muted-foreground">{formatDateTime(r.createdAt)}</div></TableCell>
                <TableCell><Badge variant={r.status === "OPEN" ? "default" : "secondary"}>{r.status.toLowerCase()}</Badge></TableCell>
                <TableCell>{r.status === "OPEN" && <ReportActions id={r.id} targetType={r.targetType} targetId={r.targetId} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Pager page={reports.page} totalPages={reports.totalPages} total={reports.total} params={{ status: params.status, type: params.type }} />
    </div>
  );
}
