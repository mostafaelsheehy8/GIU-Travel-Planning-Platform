import { Map as MapIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DeleteItineraryButton } from "@/components/itineraries/delete-itinerary-button";
import { ItineraryFormDialog } from "@/components/itineraries/itinerary-form-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { publicFetch } from "@/lib/api/public";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { dayCountLabel, formatCalendarDate } from "@/lib/itineraries/format";
import type { Country, ItineraryListItem } from "@/lib/itineraries/types";

export const metadata: Metadata = { title: "My itineraries" };

/**
 * ITN-03 my itineraries (most recently updated first), ITN-01 create and
 * delete. Dynamic SSR (spec section 9): the list is private and differs per
 * user, so it is rendered on each request with the visitor's cookies; the
 * account layout already sends a guest to login. Errors go to error.tsx.
 */
export default async function MyItinerariesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page } = await searchParams;
  const current = Number(page) > 0 ? Math.floor(Number(page)) : 1;
  const [itineraries, countries] = await Promise.all([
    serverFetch<Page<ItineraryListItem>>(`/api/itineraries?page=${current}`),
    // Reference data rarely changes, so it is cached for an hour.
    publicFetch<Country[]>("/api/countries", 3600),
  ]);
  // Past the last page, e.g. after deleting the only itinerary on it.
  if (itineraries.data.length === 0 && itineraries.totalPages > 0 && current > itineraries.totalPages) {
    redirect(`/account/itineraries?page=${itineraries.totalPages}`);
  }
  const countryList = countries ?? [];
  const countryName = new Map(countryList.map((c) => [c.code, c.name]));

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">My itineraries</h1>
          <p className="text-sm text-muted-foreground">Plan trips day by day, with a budget.</p>
        </div>
        {itineraries.total > 0 && <ItineraryFormDialog countries={countryList} />}
      </div>

      {itineraries.total === 0 ? (
        <EmptyState
          icon={MapIcon}
          title="No itineraries yet"
          description="Create one to plan your days, activities and budget."
          action={<ItineraryFormDialog countries={countryList} label="Create your first itinerary" />}
        />
      ) : (
        <ul className="grid gap-3">
          {itineraries.data.map((itinerary) => (
            <li
              key={itinerary.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20"
            >
              <div className="grid min-w-0 gap-1">
                <Link
                  href={`/account/itineraries/${itinerary.id}`}
                  className="truncate font-medium rounded-sm underline-offset-4 hover:underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {itinerary.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {itinerary.countryCodes.map((code) => countryName.get(code) ?? code).join(", ")}
                </p>
                <p className="text-xs text-muted-foreground">
                  Starts {formatCalendarDate(itinerary.startDate)} · {dayCountLabel(itinerary.dayCount)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={itinerary.visibility === "PUBLIC" ? "default" : "secondary"}>
                  {itinerary.visibility === "PUBLIC" ? "Public" : "Private"}
                </Badge>
                <Link
                  href={`/account/itineraries/${itinerary.id}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Open
                </Link>
                <DeleteItineraryButton
                  id={itinerary.id}
                  title={itinerary.title}
                  isPublic={itinerary.visibility === "PUBLIC"}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {itineraries.total > 0 && <Pagination page={itineraries} />}
    </div>
  );
}
