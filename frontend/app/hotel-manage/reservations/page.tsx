import type { Metadata } from "next";
import { CalendarX } from "lucide-react";
import { FilterBar, FilterField, selectClass } from "@/components/admin/filter-bar";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { guestsText, ReservationStatusBadge } from "@/components/hotels/reservation-status";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import {
  RESERVATION_STATUSES,
  type ModeratorReservation,
  type ReservationStatus,
} from "@/lib/hotels/booking";
import { formatDay } from "@/lib/hotels/dates";
import { myHotelId } from "@/lib/hotels/my-hotel";

export const metadata: Metadata = { title: "Hotel reservations" };

type Search = { status?: string; page?: string };

/**
 * HTL-22: the reservations of the moderator's own hotel (guest, dates,
 * status), newest stay first, 10 per page, with an optional status filter.
 * Dynamic SSR: the list is private to this moderator and changes with every
 * booking; the filter is a GET form, so it is in the URL and works without
 * JavaScript.
 */
export default async function HotelReservationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const hotelId = await myHotelId();
  const sp = await searchParams;
  const status = RESERVATION_STATUSES.includes(sp.status as ReservationStatus) ? (sp.status as ReservationStatus) : undefined;

  let result: Page<ModeratorReservation> | null = null;
  let failure: unknown = null;
  if (hotelId) {
    const query = new URLSearchParams({ ...(status && { status }), ...(sp.page && { page: sp.page }) });
    try {
      result = await serverFetch<Page<ModeratorReservation>>(`/api/hotels/${hotelId}/reservations?${query}`);
    } catch (err) {
      failure = err;
    }
  }

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      {!hotelId ? (
        <NoHotelAssigned />
      ) : (
        <>
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Reservations</h1>
            <p className="text-sm text-muted-foreground">Every reservation at your hotel, newest stay first.</p>
          </div>

          <FilterBar resetHref="/hotel-manage/reservations">
            <FilterField label="Status" htmlFor="status">
              <select id="status" name="status" defaultValue={status ?? ""} className={selectClass}>
                <option value="">All statuses</option>
                {RESERVATION_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </FilterField>
          </FilterBar>

          {failure !== null && <ErrorState title="Reservations could not be loaded" error={failure} />}

          {result && result.total === 0 && (
            <EmptyState
              icon={CalendarX}
              title={status ? `No ${status} reservations` : "No reservations yet"}
              description={status ? "Try another status." : "Reservations appear here as soon as guests book."}
            />
          )}

          {result && result.total > 0 && (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Guest</TableHead>
                    <TableHead>Stay</TableHead>
                    <TableHead>Rooms</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Reference</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.data.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-normal">
                        <span className="font-medium">{r.guest.name ?? "Unknown guest"}</span>
                        {r.guest.email && (
                          <a href={`mailto:${r.guest.email}`} className="block text-sm text-muted-foreground hover:underline">
                            {r.guest.email}
                          </a>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {formatDay(r.checkIn)} to {formatDay(r.checkOut)}
                        <span className="block text-sm text-muted-foreground">
                          {r.nights} {r.nights === 1 ? "night" : "nights"} · {r.guestCount} {r.guestCount === 1 ? "guest" : "guests"}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-normal text-sm">
                        {r.rooms.map((room) => (
                          <span key={room.name} className="block">
                            {room.type} {room.name}: {guestsText(room.adults, room.childAges)}
                          </span>
                        ))}
                      </TableCell>
                      <TableCell><ReservationStatusBadge status={r.status} /></TableCell>
                      <TableCell className="text-sm">{r.reference ?? "Not paid yet"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination page={result} params={{ status }} />
            </>
          )}
        </>
      )}
    </div>
  );
}
