import type { Metadata } from "next";
import Link from "next/link";
import { BedDouble } from "lucide-react";
import { ReservationStatusBadge } from "@/components/hotels/reservation-status";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { buttonVariants } from "@/components/ui/button";
import { serverFetch } from "@/lib/api/server";
import { Role, type Page } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import { formatMoney } from "@/lib/format";
import {
  RESERVATION_GROUPS,
  type HotelReservationSummary,
  type ReservationGroup,
} from "@/lib/hotels/booking";
import { formatDay } from "@/lib/hotels/dates";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My reservations" };

type Search = { group?: string; page?: string };

/** HTL-20: everyone staying, adults and children, over all rooms. */
const guestCount = (r: HotelReservationSummary) =>
  r.rooms.reduce((sum, room) => sum + room.adults + room.childAges.length, 0);

const EMPTY: Record<ReservationGroup, { title: string; description: string }> = {
  Upcoming: { title: "No upcoming stays", description: "Reservations you book, and stays in progress, appear here." },
  Past: { title: "No past stays yet", description: "Stays appear here after their check-out date." },
  Cancelled: { title: "No cancelled reservations", description: "Reservations you cancel appear here." },
};

/**
 * HTL-20: the user's hotel reservations in three groups, 10 per page. Dynamic
 * SSR: the list belongs to the signed-in user (their cookie) and changes with
 * every booking, payment and cancellation, so it is read per request.
 */
export default async function MyReservationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  // Only travellers have reservations; other roles see /forbidden.
  await requireUser([Role.USER]);
  const sp = await searchParams;
  const group: ReservationGroup = RESERVATION_GROUPS.includes(sp.group as ReservationGroup)
    ? (sp.group as ReservationGroup)
    : "Upcoming";
  const query = new URLSearchParams({ group, ...(sp.page && { page: sp.page }) });

  let result: Page<HotelReservationSummary> | null = null;
  let failure: unknown = null;
  try {
    result = await serverFetch<Page<HotelReservationSummary>>(`/api/hotel-bookings?${query}`);
  } catch (err) {
    failure = err;
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">My reservations</h1>
        <Link href="/hotels" className={buttonVariants({ variant: "outline" })}>Find a hotel</Link>
      </div>

      <nav aria-label="Reservation groups" className="flex gap-1 border-b">
        {RESERVATION_GROUPS.map((g) => (
          <Link
            key={g}
            href={`/account/reservations?group=${g}`}
            aria-current={g === group ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
              g === group ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {g}
          </Link>
        ))}
      </nav>

      {failure !== null && <ErrorState title="Your reservations could not be loaded" error={failure} />}

      {result && result.total === 0 && (
        <EmptyState
          icon={BedDouble}
          title={EMPTY[group].title}
          description={EMPTY[group].description}
          action={group === "Upcoming" ? <Link href="/hotels" className={buttonVariants()}>Search hotels</Link> : undefined}
        />
      )}

      {result && result.total > 0 && (
        <>
          <ul className="grid gap-3">
            {result.data.map((r) => (
              <li key={r.id}>
                <Link href={`/account/reservations/${r.id}`} className="grid gap-2 rounded-xl border p-4 hover:bg-muted/40 sm:flex sm:items-center sm:justify-between">
                  <div className="grid gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{r.hotelName}</span>
                      <ReservationStatusBadge status={r.status} />
                    </span>
                    <span className="text-sm">
                      {formatDay(r.checkIn)} to {formatDay(r.checkOut)} · {r.nights} {r.nights === 1 ? "night" : "nights"} ·{" "}
                      {r.rooms.length} {r.rooms.length === 1 ? "room" : "rooms"} · {guestCount(r)}{" "}
                      {guestCount(r) === 1 ? "guest" : "guests"}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {r.reference ? `Reference ${r.reference}` : "No reference until paid"}
                    </span>
                  </div>
                  <span className="text-lg font-semibold sm:text-right">{formatMoney(r.totalAmount, r.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination page={result} params={{ group }} />
        </>
      )}
    </div>
  );
}
