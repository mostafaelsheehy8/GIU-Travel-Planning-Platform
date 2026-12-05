import type { Metadata } from "next";
import Link from "next/link";
import { PlaneTakeoff, SearchX } from "lucide-react";
import { FlightResultCard } from "@/components/flights/flight-result-card";
import { FlightSearchForm } from "@/components/flights/flight-search-form";
import { RoundTripSummary, type ChosenLeg } from "@/components/flights/round-trip-summary";
import type { Airport } from "@/components/shared/airport-picker";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/feedback";
import { Pagination } from "@/components/shared/pagination";
import { buttonVariants } from "@/components/ui/button";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { formatDate } from "@/lib/format";
import {
  detailsHref,
  hasSearch,
  legChoiceValue,
  readLegChoice,
  readPassengers,
  readSearchParams,
  toApiQuery,
  type FlightSearchParams,
  type LegChoice,
} from "@/lib/flights/query";
import type { Flight, FlightSearchItem, FlightSearchPage, FlightSearchResponse } from "@/lib/flights/types";

export const metadata: Metadata = {
  title: "Flights",
  description: "Search one-way and round-trip flights by airport, date, passengers, cabin and price.",
};

/** The airport for an IATA code in the URL, to show it in the picker. Null if unknown. */
async function findAirport(code: string | undefined): Promise<Airport | null> {
  if (!code) return null;
  try {
    const page = await serverFetch<Page<Airport>>(`/api/airports?q=${encodeURIComponent(code)}`, {
      onUnauthorized: "throw",
    });
    return page.data.find((a) => a.iataCode === code.toUpperCase()) ?? null;
  } catch {
    return null;
  }
}

/**
 * A chosen leg for the round-trip summary: taken from the results on this
 * page, or read from the flight details when the user has paged away from it.
 */
async function resolveLeg(choice: LegChoice | null, results: FlightSearchItem[]): Promise<ChosenLeg | null> {
  if (!choice) return null;
  let flight: Pick<Flight, "flightNumber" | "departureAirport" | "arrivalAirport" | "departure" | "cabins"> | null =
    results.find((f) => f.id === choice.flightId) ?? null;
  if (!flight) {
    flight = await serverFetch<Flight>(`/api/flights/${choice.flightId}`, { onUnauthorized: "throw" }).catch(
      () => null,
    );
  }
  const cabin = flight?.cabins.find((c) => c.id === choice.cabinId);
  if (!flight || !cabin) return null;
  return {
    choice,
    flightNumber: flight.flightNumber,
    departureAirport: flight.departureAirport,
    arrivalAirport: flight.arrivalAirport,
    departure: flight.departure,
    cabin,
  };
}

/** This page's URL with some values changed (undefined removes one). */
function hrefWith(params: FlightSearchParams, patch: Partial<FlightSearchParams>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...patch })) if (value) q.set(key, value);
  return `/flights?${q}`;
}

function LegResults({
  title,
  description,
  page,
  children,
}: {
  title: string;
  description: string;
  page: FlightSearchPage;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {page.total === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No flights found"
          description="No scheduled flight on this date has enough seats for your passengers within these filters. Try another date, cabin or price range."
          action={
            <Link href="/flights" className={buttonVariants({ variant: "outline" })}>
              Start a new search
            </Link>
          }
        />
      ) : (
        children
      )}
    </section>
  );
}

/**
 * FLT-11, FLT-12 (form), FLT-15, FLT-30, GEN-06: flight search.
 *
 * Dynamic SSR (spec section 9): the search lives in the URL, so the server
 * runs it against the live API on every request. Seats and prices change all
 * the time, so nothing is cached, and any result page can be shared or
 * reloaded. Public: guests can search. Only Scheduled flights of active
 * airlines are returned (the API filters them, FLT-30).
 */
export default async function FlightsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = readSearchParams(await searchParams);
  const searched = hasSearch(params);
  const passengers = readPassengers(params);
  const roundTrip = Boolean(params.returnDate);

  const airportsPromise = Promise.all([findAirport(params.from), findAirport(params.to)]);
  let results: FlightSearchResponse | null = null;
  let refused: ApiError | null = null;
  let failure: unknown = null;
  if (searched) {
    try {
      results = await serverFetch<FlightSearchResponse>(`/api/flights/search?${toApiQuery(params)}`, {
        onUnauthorized: "throw",
      });
    } catch (err) {
      // A 400 is the user's input (e.g. min price above max): show it on the form.
      if (err instanceof ApiError && err.status === 400) refused = err;
      else failure = err;
    }
  }
  const [initialFrom, initialTo] = await airportsPromise;

  const outboundChoice = roundTrip ? readLegChoice(params.out) : null;
  const returnChoice = roundTrip ? readLegChoice(params.ret) : null;
  const [outboundLeg, returnLeg] = await Promise.all([
    resolveLeg(outboundChoice, results?.outbound.data ?? []),
    resolveLeg(returnChoice, results?.return?.data ?? []),
  ]);

  // Every value except the page, for the form key and the page links.
  const pageParams: Record<string, string | undefined> = { ...params };
  delete pageParams.page;
  const formKey = JSON.stringify({ ...pageParams, out: undefined, ret: undefined });

  // `page` applies to both legs (API), so one control moves both lists.
  const outbound = results?.outbound;
  const inbound = results?.return;
  const pager =
    outbound && (outbound.total > 0 || (inbound?.total ?? 0) > 0)
      ? {
          page: outbound.page,
          totalPages: Math.max(outbound.totalPages, inbound?.totalPages ?? 0),
          total: outbound.total + (inbound?.total ?? 0),
        }
      : null;

  const dateLabel = (day: string | undefined) => (day ? formatDate(`${day}T00:00:00`) : "");

  return (
    <div className="mx-auto grid max-w-5xl gap-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Find a flight</h1>

      <FlightSearchForm
        // Remount when the search changes, so the form shows what was searched.
        key={formKey}
        initial={params}
        initialFrom={initialFrom}
        initialTo={initialTo}
        fieldErrors={refused?.fieldErrors}
        message={refused ? errorMessage(refused) : undefined}
      />

      {!searched && (
        <EmptyState
          icon={PlaneTakeoff}
          title="Where are you flying?"
          description="Choose the airports, a date and the passengers to see the flights with enough seats. Times are shown in each airport's local time."
        />
      )}

      {failure !== null && (
        <ErrorState
          title="We could not search flights"
          error={failure}
          message={failure instanceof ApiError ? undefined : "The server did not answer. Please try again."}
        />
      )}

      {roundTrip && results && (
        <RoundTripSummary
          outbound={outboundLeg}
          inbound={returnLeg}
          passengers={passengers}
          clearOutboundHref={hrefWith(params, { out: undefined })}
          clearReturnHref={hrefWith(params, { ret: undefined })}
        />
      )}

      {outbound && (
        <LegResults
          title={roundTrip ? "Outbound flights" : "Flights"}
          description={`${params.from} → ${params.to} · ${dateLabel(params.date)} · ${outbound.total} found`}
          page={outbound}
        >
          {outbound.data.map((flight) => (
            <FlightResultCard
              key={flight.id}
              flight={flight}
              detailsHref={detailsHref(flight.id, passengers, params.cabinClass)}
              chooseHref={
                roundTrip ? (cabinId) => hrefWith(params, { out: legChoiceValue({ flightId: flight.id, cabinId }) }) : undefined
              }
              chosenCabinId={outboundChoice?.flightId === flight.id ? outboundChoice.cabinId : undefined}
            />
          ))}
        </LegResults>
      )}

      {inbound && (
        <LegResults
          title="Return flights"
          description={`${params.to} → ${params.from} · ${dateLabel(params.returnDate)} · ${inbound.total} found`}
          page={inbound}
        >
          {inbound.data.map((flight) => (
            <FlightResultCard
              key={flight.id}
              flight={flight}
              detailsHref={detailsHref(flight.id, passengers, params.cabinClass)}
              chooseHref={(cabinId) => hrefWith(params, { ret: legChoiceValue({ flightId: flight.id, cabinId }) })}
              chosenCabinId={returnChoice?.flightId === flight.id ? returnChoice.cabinId : undefined}
            />
          ))}
        </LegResults>
      )}

      {pager && <Pagination page={pager} params={pageParams} />}
    </div>
  );
}
