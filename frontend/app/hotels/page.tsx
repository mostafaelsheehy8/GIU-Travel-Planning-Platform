import type { Metadata } from "next";
import Link from "next/link";
import { BedDouble, SearchX } from "lucide-react";
import { HotelResultCard } from "@/components/hotels/hotel-result-card";
import { HotelSearchForm } from "@/components/hotels/hotel-search-form";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { todayInCairo } from "@/lib/hotels/dates";
import {
  API_FIELD_TO_FORM,
  hasSearch,
  readSearchParams,
  toApiQuery,
  type HotelSearchParams,
} from "@/lib/hotels/search";
import type { City, Country, HotelSearchResult } from "@/lib/hotels/types";

export const metadata: Metadata = {
  title: "Hotels",
  description: "Search hotels by city or country, dates, guests and rooms.",
};

/** The API's 400 details by form field (cityId and countryCode become "place"). */
function toFormErrors(error: ApiError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const { field, messages } of error.details) {
    const key = API_FIELD_TO_FORM[field] ?? field;
    out[key] = [...(out[key] ?? []), ...messages];
  }
  return out;
}

/** Lists that only fill the form; the page still works without them. */
async function loadPlaces(params: HotelSearchParams): Promise<{ countries: Country[] | null; cities: City[] }> {
  const [countries, cities] = await Promise.all([
    serverFetch<Country[]>("/api/countries", { onUnauthorized: "throw" }).catch(() => null),
    params.country
      ? serverFetch<City[]>(`/api/cities?countryCode=${encodeURIComponent(params.country)}`, {
          onUnauthorized: "throw",
        }).catch(() => [])
      : Promise.resolve([] as City[]),
  ]);
  return { countries, cities };
}

/**
 * HTL-11, HTL-12: hotel search. Dynamic SSR (spec section 9): the search is in
 * the URL, so the server runs it against the live API on every request (rooms
 * and prices change all the time, so nothing is cached), and a result page
 * can be shared or reloaded. Public: guests can search.
 */
export default async function HotelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = readSearchParams(await searchParams);
  const searched = hasSearch(params);

  const placesPromise = loadPlaces(params);
  let results: Page<HotelSearchResult> | null = null;
  let refused: ApiError | null = null;
  let failure: unknown = null;
  if (searched) {
    try {
      results = await serverFetch<Page<HotelSearchResult>>(`/api/hotels/search?${toApiQuery(params)}`, {
        onUnauthorized: "throw",
      });
    } catch (err) {
      // A 400 is the user's input: show it on the form. Anything else is ours.
      if (err instanceof ApiError && err.status === 400) refused = err;
      else failure = err;
    }
  }
  const { countries, cities } = await placesPromise;

  // Kept on the links to each hotel and between result pages.
  const stay = new URLSearchParams();
  for (const key of ["checkIn", "checkOut", "guests", "rooms"] as const) {
    if (params[key]) stay.set(key, params[key]);
  }
  // Every search value except the page, for the page links and the form key.
  const pageParams: Record<string, string | undefined> = { ...params };
  delete pageParams.page;

  return (
    <div className="mx-auto grid max-w-5xl gap-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Find a hotel</h1>

      <HotelSearchForm
        // Remount when the URL changes, so the form shows what was searched.
        key={JSON.stringify(pageParams)}
        initial={params}
        countries={countries}
        initialCities={cities}
        today={todayInCairo()}
        fieldErrors={refused ? toFormErrors(refused) : undefined}
        message={refused ? (refused.details.length ? "Check the highlighted fields." : refused.message) : undefined}
      />

      {!searched && (
        <EmptyState
          icon={BedDouble}
          title="Where are you going?"
          description="Choose a country or city, your dates and the number of guests to see the hotels with free rooms."
        />
      )}

      {failure !== null && (
        <ErrorState
          title="We could not search hotels"
          error={failure}
          message={failure instanceof ApiError ? undefined : "The server did not answer. Please try again."}
        />
      )}

      {results && results.total === 0 && (
        <EmptyState
          icon={SearchX}
          title="No hotels found"
          description="No hotel has enough free rooms for these dates and guests. Try other dates, fewer rooms or wider filters."
          action={
            <Link href="/hotels" className={buttonVariants({ variant: "outline" })}>
              Start a new search
            </Link>
          }
        />
      )}

      {results && results.total > 0 && (
        <section aria-label="Search results" className="grid gap-3">
          {results.data.map((hotel) => (
            <HotelResultCard key={hotel.id} hotel={hotel} stay={stay} />
          ))}
          <Pagination page={results} params={pageParams} />
        </section>
      )}
    </div>
  );
}
