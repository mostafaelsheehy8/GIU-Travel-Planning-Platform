import type { Metadata } from "next";
import { EmptyRow } from "@/components/admin/empty-row";
import { FilterBar, FilterField, inputClass, selectClass } from "@/components/admin/filter-bar";
import { Pager } from "@/components/admin/pager";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormAlert } from "@/components/forms/form-alert";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { BOOKING_STATUSES, type AdminBookingRow } from "@/lib/admin/types";
import { formatDate, formatMoney } from "@/lib/format";

export const metadata: Metadata = { title: "Bookings" };

type Search = { type?: string; status?: string; from?: string; to?: string; page?: string };

/**
 * ACC-17: read-only list of every booking, filtered by type, status and the
 * start date (departure or check-in). Dynamic SSR.
 */
export default async function BookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["type", "status", "from", "to", "page"] as const) if (params[key]) query.set(key, params[key]!);
  // A bad filter (from after to) is shown above the filters, not as a broken page.
  let page: Page<AdminBookingRow> | null = null;
  let filterError: string | null = null;
  try {
    page = await serverFetch<Page<AdminBookingRow>>(`/api/admin/bookings?${query}`);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 400) throw err;
    filterError = err.message;
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Bookings</h1>
        <p className="text-sm text-muted-foreground">Read-only. Dates filter by departure or check-in, both days included.</p>
      </div>
      <FilterBar resetHref="/admin/bookings">
        <FilterField label="Type" htmlFor="type">
          <select id="type" name="type" defaultValue={params.type ?? ""} className={selectClass}>
            <option value="">Flights and hotels</option>
            <option value="flight">Flights</option>
            <option value="hotel">Hotels</option>
          </select>
        </FilterField>
        <FilterField label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={params.status ?? ""} className={selectClass}>
            <option value="">All statuses</option>
            {BOOKING_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </FilterField>
        <FilterField label="From" htmlFor="from">
          <input id="from" name="from" type="date" defaultValue={params.from} className={inputClass} />
        </FilterField>
        <FilterField label="To" htmlFor="to">
          <input id="to" name="to" type="date" defaultValue={params.to} className={inputClass} />
        </FilterField>
      </FilterBar>

      <FormAlert>{filterError}</FormAlert>
      {page && (
        <>
      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Reference</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Airline or hotel</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.data.length === 0 ? (
              <EmptyRow colSpan={7}>No bookings match these filters.</EmptyRow>
            ) : (
              page.data.map((booking) => (
                <TableRow key={`${booking.type}-${booking.id}`}>
                  <TableCell className="font-mono text-xs">{booking.reference ?? "—"}</TableCell>
                  <TableCell>{booking.type === "flight" ? "Flight" : "Hotel"}</TableCell>
                  <TableCell>{booking.user.name || "—"}</TableCell>
                  <TableCell>{booking.provider.name || "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDate(booking.dates.start)}
                    {booking.dates.end ? ` – ${formatDate(booking.dates.end)}` : ""}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(booking.amount.value, booking.amount.currency)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={booking.status === "Confirmed" || booking.status === "Completed" ? "secondary" : "outline"}>
                      {booking.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Pager page={page.page} totalPages={page.totalPages} total={page.total}
        params={{ type: params.type, status: params.status, from: params.from, to: params.to }} />
        </>
      )}
    </div>
  );
}
