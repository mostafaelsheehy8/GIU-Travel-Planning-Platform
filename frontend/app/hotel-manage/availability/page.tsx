import { BedDouble } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar, FilterField, inputClass } from "@/components/admin/filter-bar";
import { HotelManageNav } from "@/components/hotels/hotel-manage-nav";
import { NoHotelAssigned } from "@/components/hotels/no-hotel-assigned";
import { BookedStays, RoomStatusGrid, StatusLegend } from "@/components/hotels/room-status-grid";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { addDays, isDay, nightCount, todayInCairo } from "@/lib/hotels/dates";
import { myHotelId } from "@/lib/hotels/my-hotel";
import type { RoomStatusPage } from "@/lib/hotels/types";

export const metadata: Metadata = { title: "Availability" };

/** Nights shown when no period is chosen. The API allows up to 92. */
const DEFAULT_NIGHTS = 14;

/**
 * HTL-08: each room's status for every night of a chosen period: Available,
 * Booked (with the reservation reference), Blocked or Not bookable.
 *
 * Dynamic SSR (spec section 9): the grid is live inventory for one
 * moderator, read per request with serverFetch. The period and page are a
 * GET form in the URL, so the page works without JavaScript and can be
 * bookmarked; no Client Component is needed.
 */
export default async function AvailabilityPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; page?: string }>;
}) {
  const hotelId = await myHotelId();
  const sp = await searchParams;
  const from = sp.from || todayInCairo();
  const to = sp.to || (isDay(from) ? addDays(from, DEFAULT_NIGHTS) : "");
  const page = sp.page ?? "1";

  if (!hotelId) {
    return (
      <div className="grid gap-6">
        <HotelManageNav />
        <NoHotelAssigned />
      </div>
    );
  }

  let result: RoomStatusPage | null = null;
  let problem: ApiError | null = null;
  try {
    const query = new URLSearchParams({ from, to, page });
    result = await serverFetch<RoomStatusPage>(`/api/hotels/${hotelId}/availability?${query}`);
  } catch (error) {
    // A bad period (e.g. more than 92 nights) is the moderator's input: show it, keep the form.
    if (error instanceof ApiError && error.status === 400) problem = error;
    else throw error;
  }

  const nights = result
    ? Array.from({ length: nightCount(result.from, result.to) }, (_, i) => addDays(result.from, i))
    : [];

  return (
    <div className="grid gap-6">
      <HotelManageNav />
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Availability</h1>
        <p className="text-sm text-muted-foreground">
          Each room&apos;s status per night. Up to 92 nights at a time; past nights are shown too.
        </p>
      </div>

      <FilterBar resetHref="/hotel-manage/availability">
        <FilterField label="First night" htmlFor="from">
          <input id="from" name="from" type="date" defaultValue={from} className={inputClass} />
        </FilterField>
        <FilterField label="Up to (not included)" htmlFor="to">
          <input id="to" name="to" type="date" defaultValue={to} className={inputClass} />
        </FilterField>
      </FilterBar>

      {problem && (
        <ErrorState
          title="This period cannot be shown"
          message={problem.details.flatMap((d) => d.messages).join(" ") || problem.message}
        />
      )}

      {result && result.total === 0 && (
        <EmptyState
          icon={BedDouble}
          title="No rooms yet"
          description="Add rooms and their bookable dates to see them here."
          action={
            <Link href="/hotel-manage/rooms/new" className={buttonVariants()}>
              Add room
            </Link>
          }
        />
      )}

      {result && result.total > 0 && (
        <>
          <StatusLegend />
          <RoomStatusGrid rooms={result.data} nights={nights} />
          <Pagination page={result} params={{ from, to }} />
          <section className="grid gap-3" aria-labelledby="stays-heading">
            <h2 id="stays-heading" className="text-lg font-medium">
              Booked nights
            </h2>
            <BookedStays rooms={result.data} />
          </section>
        </>
      )}
    </div>
  );
}
