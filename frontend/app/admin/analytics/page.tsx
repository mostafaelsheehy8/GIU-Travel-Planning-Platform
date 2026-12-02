import type { Metadata } from "next";
import { EmptyRow } from "@/components/admin/empty-row";
import { FilterBar, FilterField, inputClass, selectClass } from "@/components/admin/filter-bar";
import { Pager } from "@/components/admin/pager";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormAlert } from "@/components/forms/form-alert";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import type { ProviderAnalytics } from "@/lib/admin/types";
import { formatMoney, isoDay } from "@/lib/format";

export const metadata: Metadata = { title: "Analytics" };

type Search = { from?: string; to?: string; type?: string; page?: string };

/** The current month, used when no period is chosen. */
function thisMonth(): { from: string; to: string } {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  return { from: isoDay(from), to: isoDay(to) };
}

/**
 * BON-01 (bonus): bookings and revenue per airline and hotel over a period,
 * by booking start date. Dynamic SSR.
 */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const period = { from: params.from || thisMonth().from, to: params.to || thisMonth().to };
  const query = new URLSearchParams(period);
  if (params.type) query.set("type", params.type);
  if (params.page) query.set("page", params.page);
  // A bad filter (from after to) is shown above the filters, not as a broken page.
  let data: ProviderAnalytics | null = null;
  let filterError: string | null = null;
  try {
    data = await serverFetch<ProviderAnalytics>(`/api/admin/analytics/providers?${query}`);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 400) throw err;
    filterError = err.message;
  }

  const tiles = !data ? [] : [
    { label: "Revenue", value: formatMoney(data.totals.revenue, data.totals.currency), note: "Confirmed and completed" },
    { label: "Bookings", value: String(data.totals.bookings), note: `${data.totals.confirmed} confirmed · ${data.totals.completed} completed` },
    { label: "Cancelled", value: String(data.totals.cancelled), note: "Counted, not in revenue" },
  ];

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
        <p className="text-sm text-muted-foreground">
          Paid bookings by departure or check-in date. Pending and expired bookings are not counted.
        </p>
      </div>
      <FilterBar resetHref="/admin/analytics">
        <FilterField label="From" htmlFor="from">
          <input id="from" name="from" type="date" defaultValue={period.from} required className={inputClass} />
        </FilterField>
        <FilterField label="To" htmlFor="to">
          <input id="to" name="to" type="date" defaultValue={period.to} required className={inputClass} />
        </FilterField>
        <FilterField label="Type" htmlFor="type">
          <select id="type" name="type" defaultValue={params.type ?? ""} className={selectClass}>
            <option value="">Airlines and hotels</option>
            <option value="flight">Airlines</option>
            <option value="hotel">Hotels</option>
          </select>
        </FilterField>
      </FilterBar>

      <FormAlert>{filterError}</FormAlert>
      {data && (
        <>
      <div className="grid gap-4 sm:grid-cols-3">
        {tiles.map((tile) => (
          <Card key={tile.label}>
            <CardHeader>
              <CardDescription>{tile.label}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{tile.value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{tile.note}</CardContent>
          </Card>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Airline or hotel</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Bookings</TableHead>
              <TableHead className="text-right">Confirmed</TableHead>
              <TableHead className="text-right">Completed</TableHead>
              <TableHead className="text-right">Cancelled</TableHead>
              <TableHead className="text-right">Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.providers.data.length === 0 ? (
              <EmptyRow colSpan={7}>No paid bookings in this period.</EmptyRow>
            ) : (
              data.providers.data.map((row) => (
                <TableRow key={`${row.provider.type}-${row.provider.id}`}>
                  <TableCell className="font-medium">{row.provider.name || "Unknown"}</TableCell>
                  <TableCell>{row.provider.type === "flight" ? "Airline" : "Hotel"}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.bookings}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.confirmed}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.completed}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.cancelled}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(row.revenue, data.totals.currency)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Pager page={data.providers.page} totalPages={data.providers.totalPages} total={data.providers.total}
        params={{ from: period.from, to: period.to, type: params.type }} />
        </>
      )}
    </div>
  );
}
