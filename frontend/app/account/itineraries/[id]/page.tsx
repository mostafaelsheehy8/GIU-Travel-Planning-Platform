import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DaysSection } from "@/components/itineraries/days-section";
import { ItineraryFormDialog } from "@/components/itineraries/itinerary-form-dialog";
import { VisibilityButton } from "@/components/itineraries/visibility-button";
import { Badge } from "@/components/ui/badge";
import { ApiError } from "@/lib/api/errors";
import { publicFetch } from "@/lib/api/public";
import { getCurrentUser, serverFetch } from "@/lib/api/server";
import { dayCountLabel, formatCalendarDate } from "@/lib/itineraries/format";
import type { City, Country, ItineraryDetail } from "@/lib/itineraries/types";

export const metadata: Metadata = { title: "Edit itinerary" };

/**
 * The itinerary editor (ITN-05 to ITN-12, ITN-20). SSR + Client Components
 * (spec section 9): the itinerary is private, so it is loaded on the server
 * for each request with the visitor's cookies; the editing controls are
 * Client Components that call the API and then refresh this page, so day
 * numbers, dates and city groups always come from the backend.
 */
export default async function ItineraryEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Everything is requested at once. publicFetch and getCurrentUser never
  // throw, so only the itinerary needs error handling.
  const itineraryRequest = serverFetch<ItineraryDetail>(`/api/itineraries/${encodeURIComponent(id)}`);
  const others = Promise.all([
    // Reference data rarely changes, so it is cached for an hour.
    publicFetch<Country[]>("/api/countries", 3600),
    publicFetch<City[]>("/api/cities", 3600),
    publicFetch<{ code: string }[]>("/api/currencies", 3600),
    getCurrentUser(),
  ]);
  let itinerary: ItineraryDetail;
  try {
    itinerary = await itineraryRequest;
  } catch (err) {
    // Not found, not an id, or someone else's: the same "not found" page for all three.
    if (err instanceof ApiError && [400, 403, 404].includes(err.status)) notFound();
    throw err;
  }
  const [countryList, cityList, currencyList, user] = await others;
  const countries = countryList ?? [];
  const cities = cityList ?? [];
  const currencies = (currencyList ?? []).map((c) => c.code);
  // Only the starting value of a cost's currency field: the user's preferred
  // currency (ACC-09), else the first country's, else the platform's USD.
  const defaultCurrency =
    user?.preferredCurrency ??
    countries.find((c) => c.code === itinerary.countryCodes[0])?.currency ??
    "USD";
  const countryName = new Map(countries.map((c) => [c.code, c.name]));

  return (
    <div className="mx-auto grid max-w-3xl gap-6 py-6">
      <Link
        href="/account/itineraries"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        My itineraries
      </Link>

      <header className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <h1 className="text-2xl font-semibold tracking-tight break-words">{itinerary.title}</h1>
            <p className="text-sm text-muted-foreground">
              {itinerary.countryCodes.map((code) => countryName.get(code) ?? code).join(", ")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ItineraryFormDialog countries={countries} itinerary={itinerary} variant="outline" />
            <VisibilityButton id={itinerary.id} visibility={itinerary.visibility} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            {itinerary.endDate
              ? `${formatCalendarDate(itinerary.startDate)} – ${formatCalendarDate(itinerary.endDate)}`
              : `Starts ${formatCalendarDate(itinerary.startDate)}`}
          </span>
          <span aria-hidden>·</span>
          <span>{dayCountLabel(itinerary.dayCount)}</span>
          <Badge variant={itinerary.visibility === "PUBLIC" ? "default" : "secondary"}>
            {itinerary.visibility === "PUBLIC" ? "Public" : "Private"}
          </Badge>
          {itinerary.isHidden && <Badge variant="destructive">Hidden by an admin</Badge>}
        </div>

        {itinerary.clonedFrom && (
          <p className="text-sm text-muted-foreground">
            Cloned from an itinerary by <span className="font-medium text-foreground">{itinerary.clonedFrom.author.name}</span>
          </p>
        )}
      </header>

      <DaysSection
        itinerary={itinerary}
        cities={cities}
        countries={countries}
        currencies={currencies}
        defaultCurrency={defaultCurrency}
      />
    </div>
  );
}
