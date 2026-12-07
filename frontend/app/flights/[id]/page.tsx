import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, ArrowRight, Info } from "lucide-react";
import { CabinTable } from "@/components/flights/cabin-table";
import { AirlineMark } from "@/components/flights/flight-result-card";
import { CancellationPolicy, ExtraBagPolicy } from "@/components/flights/policy-summary";
import { ZonedTime } from "@/components/flights/zoned-time";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { airportName, findAirport } from "@/lib/flights/airports";
import { formatDuration, readPassengers, readSearchParams, type Passengers } from "@/lib/flights/query";
import type { FlightDetails, FlightStatus } from "@/lib/flights/types";

/**
 * The flight, or null for an unknown or malformed id (404 / 400). Wrapped in
 * React's cache so generateMetadata and the page share one request.
 */
const loadFlight = cache(async (id: string): Promise<FlightDetails | null> => {
  try {
    return await serverFetch<FlightDetails>(`/api/flights/${encodeURIComponent(id)}`, { onUnauthorized: "throw" });
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) return null;
    throw err; // anything else is shown by error.tsx
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const flight = await loadFlight((await params).id).catch(() => null);
  if (!flight) return { title: "Flight" };
  return {
    title: `${flight.airline.name} ${flight.flightNumber}: ${flight.departureAirport} to ${flight.arrivalAirport}`,
    description: `Cabins, prices, seats left, baggage and cancellation policy of flight ${flight.flightNumber}.`,
  };
}

function passengerText(p: Passengers): string {
  const parts = [`${p.adults} ${p.adults === 1 ? "adult" : "adults"}`];
  if (p.children) parts.push(`${p.children} ${p.children === 1 ? "child" : "children"}`);
  if (p.infants) parts.push(`${p.infants} ${p.infants === 1 ? "infant" : "infants"} on a lap`);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

const STATUS_VARIANT: Record<FlightStatus, "default" | "secondary" | "destructive"> = {
  Scheduled: "default",
  Departed: "secondary",
  Cancelled: "destructive",
};

/** Why the flight cannot be booked (FLT-30, ACC-15), or null when it can. */
function unavailableReason(flight: FlightDetails, now: number): string | null {
  if (flight.status === "Cancelled") return "This flight was cancelled by the airline and cannot be booked.";
  if (flight.status === "Departed" || Date.parse(flight.departure.utc) <= now) {
    return "This flight has already departed and cannot be booked.";
  }
  if (!flight.airline.isActive) return "This airline is not taking bookings at the moment.";
  return null;
}

/**
 * FLT-17, FLT-30, GEN-06: flight details.
 *
 * Dynamic SSR (spec section 9): seats left change with every booking and
 * hold, so the server reads the live flight on each request; nothing is
 * cached. Public: guests can view it, and the Book button sends them to login
 * first. Reads adults, children, infants (default 1/0/0) and cabinClass from
 * the query, the same names as the search (team agreement).
 */
export default async function FlightDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = readSearchParams(await searchParams);
  const flight = await loadFlight(id);
  if (!flight) notFound();

  const passengers = readPassengers(query);
  const [from, to] = await Promise.all([findAirport(flight.departureAirport), findAirport(flight.arrivalAirport)]);
  // Request time, for "already departed" while the status job has not run yet.
  const reason = unavailableReason(flight, Date.now());

  // Back to a search for the same route, day and passengers.
  const search = new URLSearchParams({
    from: flight.departureAirport,
    to: flight.arrivalAirport,
    date: flight.departureLocalDate,
    adults: String(passengers.adults),
    children: String(passengers.children),
    infants: String(passengers.infants),
  });
  if (query.cabinClass) search.set("cabinClass", query.cabinClass);

  return (
    <div className="mx-auto grid max-w-5xl gap-6 py-6">
      <Link href={`/flights?${search}`} className="flex w-fit items-center gap-1 text-sm text-primary hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> Flights on this route and day
      </Link>

      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AirlineMark name={flight.airline.name} logoUrl={flight.airline.logoUrl} />
          <div className="grid">
            <h1 className="text-2xl font-semibold tracking-tight">
              {airportName(flight.departureAirport, from)} to {airportName(flight.arrivalAirport, to)}
            </h1>
            <p className="text-sm text-muted-foreground">
              {flight.airline.name} ({flight.airline.code}) · Flight {flight.flightNumber}
            </p>
          </div>
        </div>
        <Badge variant={STATUS_VARIANT[flight.status]}>{flight.status}</Badge>
      </header>

      {reason && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          {reason}
        </p>
      )}

      <section aria-label="Schedule" className="grid items-center gap-4 rounded-xl border p-4 sm:grid-cols-[1fr_auto_1fr]">
        <div className="grid gap-1">
          <p className="text-sm text-muted-foreground">Departs {from ? `from ${from.name}` : ""}</p>
          <ZonedTime value={flight.departure} airport={flight.departureAirport} />
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground sm:flex-col sm:gap-0">
          <ArrowRight aria-hidden className="size-4" />
          <span>{formatDuration(flight.durationMinutes)}</span>
        </div>
        <div className="grid gap-1 sm:text-right">
          <p className="text-sm text-muted-foreground">Arrives {to ? `at ${to.name}` : ""}</p>
          <ZonedTime value={flight.arrival} airport={flight.arrivalAirport} />
        </div>
      </section>

      <section aria-labelledby="cabins" className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="cabins" className="text-lg font-semibold">Cabins</h2>
          <p className="text-sm text-muted-foreground">Seats for {passengerText(passengers)}</p>
        </div>
        {flight.cabins.length === 0 ? (
          <EmptyState
            title="No cabins yet"
            description="The airline has not added any cabins to this flight."
            action={<Link href={`/flights?${search}`} className={buttonVariants({ variant: "outline" })}>See other flights</Link>}
          />
        ) : (
          <CabinTable
            flightId={flight.id}
            flightNumber={flight.flightNumber}
            cabins={flight.cabins}
            passengers={passengers}
            requestedClass={query.cabinClass}
            bookable={reason === null}
          />
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <ExtraBagPolicy policy={flight.airline.baggagePolicy} />
        <CancellationPolicy tiers={flight.airline.cancellationTiers} />
      </div>
    </div>
  );
}
