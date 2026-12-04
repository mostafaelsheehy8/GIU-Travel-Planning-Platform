import { Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AuthorLink } from "@/components/blog/post-card";
import { FormAlert } from "@/components/forms/form-alert";
import { SELECT_CLASS } from "@/components/itineraries/money-field";
import { EmptyState } from "@/components/shared/empty-state";
import { FieldErrors } from "@/components/shared/field-errors";
import { Pagination } from "@/components/shared/pagination";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { publicFetch } from "@/lib/api/public";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { dayCountLabel, formatCalendarDate } from "@/lib/itineraries/format";
import type { City, Country, PublicItinerarySummary } from "@/lib/itineraries/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Itineraries",
  description: "Browse trip plans other travellers made public, and clone one to make it yours.",
};

const FILTERS = ["q", "countryCode", "cityId", "minDays", "maxDays"] as const;
type Filters = Partial<Record<(typeof FILTERS)[number] | "page", string>>;

/**
 * ITN-21: search public itineraries by keyword, country, city and length.
 * Dynamic SSR (spec section 9): the filters are in the URL, so each result
 * page is rendered on the server and can be shared; the form is a plain GET
 * form, so it works without JavaScript. Open to guests.
 */
export default async function PublicItinerariesPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const params = await searchParams;
  const filters: Record<string, string> = {};
  for (const key of FILTERS) {
    const value = params[key]?.trim();
    if (value) filters[key] = value.slice(0, 100);
  }
  const query = new URLSearchParams({ ...filters, ...(params.page ? { page: params.page } : {}) });

  const [result, countryList, cityList] = await Promise.all([
    serverFetch<Page<PublicItinerarySummary>>(`/api/itineraries/public/search?${query}`, {
      onUnauthorized: "throw",
    }).then(
      (page) => ({ page, error: null }),
      (error: unknown) => ({ page: null, error }),
    ),
    // Reference data rarely changes, so it is cached for an hour.
    publicFetch<Country[]>("/api/countries", 3600),
    publicFetch<City[]>("/api/cities", 3600),
  ]);
  const countries = countryList ?? [];
  const cities = cityList ?? [];
  const filtered = Object.keys(filters).length > 0;
  const error = result.error;
  const fields = error instanceof ApiError ? error.fieldErrors : {};

  return (
    <div className="mx-auto grid max-w-4xl gap-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Itineraries</h1>
          <p className="text-sm text-muted-foreground">Trip plans other travellers made public. Clone one to make it yours.</p>
        </div>
        <Link href="/account/itineraries" className={buttonVariants({ variant: "outline" })}>
          Plan your own
        </Link>
      </div>

      <form method="get" role="search" className="grid gap-4 rounded-xl border bg-card p-4">
        <FormAlert>{error ? errorMessage(error) : null}</FormAlert>
        <div className="grid gap-2">
          <Label htmlFor="q">Keyword</Label>
          <Input id="q" name="q" type="search" defaultValue={filters.q} placeholder="A title, country or city" maxLength={100} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid content-start gap-2">
            <Label htmlFor="countryCode">Country</Label>
            <select id="countryCode" name="countryCode" defaultValue={filters.countryCode ?? ""} className={cn(SELECT_CLASS, "w-full")}>
              <option value="">Any country</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
            <FieldErrors id="countryCode-error" messages={fields.countryCode} />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="cityId">City</Label>
            <select id="cityId" name="cityId" defaultValue={filters.cityId ?? ""} className={cn(SELECT_CLASS, "w-full")}>
              <option value="">Any city</option>
              {countries.map((country) => {
                const list = cities.filter((c) => c.countryCode === country.code);
                return list.length === 0 ? null : (
                  <optgroup key={country.code} label={country.name}>
                    {list.map((c) => (
                      <option key={c.cityId} value={c.cityId}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
            <FieldErrors id="cityId-error" messages={fields.cityId} />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="minDays">At least (days)</Label>
            <Input id="minDays" name="minDays" type="number" min={1} defaultValue={filters.minDays} aria-invalid={!!fields.minDays} />
            <FieldErrors id="minDays-error" messages={fields.minDays} />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="maxDays">At most (days)</Label>
            <Input id="maxDays" name="maxDays" type="number" min={1} defaultValue={filters.maxDays} aria-invalid={!!fields.maxDays} />
            <FieldErrors id="maxDays-error" messages={fields.maxDays} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">
            <Search aria-hidden />
            Search
          </Button>
          {filtered && (
            <Link href="/itineraries" className={buttonVariants({ variant: "ghost" })}>
              Clear filters
            </Link>
          )}
        </div>
      </form>

      {result.page && result.page.total === 0 && (
        <EmptyState
          icon={Search}
          title={filtered ? "No itineraries match" : "No public itineraries yet"}
          description={filtered ? "Try fewer filters or another keyword." : "When travellers make their itineraries public, they appear here."}
          action={
            filtered ? (
              <Link href="/itineraries" className={buttonVariants({ variant: "outline" })}>
                Clear filters
              </Link>
            ) : undefined
          }
        />
      )}

      {result.page && result.page.total > 0 && (
        <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {result.page.data.map((itinerary) => (
              <li key={itinerary.id} className="grid gap-1.5 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20">
                <Link
                  href={`/itineraries/${itinerary.id}`}
                  className="font-medium break-words underline-offset-4 hover:underline"
                >
                  {itinerary.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {itinerary.cities.map((c) => c.name).join(" → ") || itinerary.countries.map((c) => c.name).join(", ")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {dayCountLabel(itinerary.dayCount)} · from {formatCalendarDate(itinerary.startDate)} · by{" "}
                  <AuthorLink author={itinerary.author} />
                </p>
              </li>
            ))}
          </ul>
          <Pagination page={result.page} params={filters} />
        </>
      )}
    </div>
  );
}
