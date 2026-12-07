import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MailWarning, PlaneTakeoff } from "lucide-react";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";
import { BookingFlow, type BookingLegInput } from "@/components/flight-bookings/booking-flow";
import { EmptyState } from "@/components/shared/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import type { BaggageRules } from "@/lib/flight-bookings/booking-rules";
import { detailsHref, readPassengers, seatsNeeded, type Passengers } from "@/lib/flights/query";
import type { FlightDetails } from "@/lib/flights/types";

export const metadata: Metadata = { title: "Book your flight" };

/**
 * FLT-12, FLT-19, FLT-21, FLT-22 (Member 3). Dynamic SSR: the user must be
 * signed in and prices and seats change all the time, so both flights are
 * read live on every request. The form, review, hold and countdown are
 * Client Components inside BookingFlow.
 *
 * URL (team agreement with Member 2):
 * `?cabinId&adults&children&infants[&returnFlightId&returnCabinId]`.
 */
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The flight, or null for a malformed or unknown id. */
async function loadFlight(id: string): Promise<FlightDetails | null> {
  try {
    return await serverFetch<FlightDetails>(`/api/flights/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof ApiError && [400, 404].includes(err.status)) return null;
    throw err; // shown by error.tsx
  }
}

/** Why a leg cannot be booked now (the backend checks again), or null. */
function unbookableReason(flight: FlightDetails, now: number): string | null {
  const name = `Flight ${flight.flightNumber}`;
  if (flight.status === "Cancelled") return `${name} was cancelled by the airline.`;
  if (flight.status === "Departed" || Date.parse(flight.departure.utc) <= now) {
    return `${name} has already departed.`;
  }
  if (!flight.airline.isActive) return `${flight.airline.name} is not taking bookings at the moment.`;
  return null;
}

function toLeg(flight: FlightDetails, cabinId: string | undefined): BookingLegInput | null {
  const cabin = flight.cabins.find((c) => c.id === cabinId);
  if (!cabin) return null;
  return {
    flightId: flight.id,
    cabinId: cabin.id,
    flightNumber: flight.flightNumber,
    airlineName: flight.airline.name,
    departureAirport: flight.departureAirport,
    arrivalAirport: flight.arrivalAirport,
    departure: flight.departure,
    arrival: flight.arrival,
    cabinClass: cabin.class,
    fare: cabin.price,
    currency: cabin.currency,
    seatsAvailable: cabin.seatsAvailable,
  };
}

function Unavailable({ title, description, href }: { title: string; description: string; href: string }) {
  return (
    <div className="mx-auto max-w-3xl py-6">
      <EmptyState
        icon={PlaneTakeoff}
        title={title}
        description={description}
        action={
          <Link href={href} className={buttonVariants({ variant: "outline" })}>
            Back to the flight
          </Link>
        }
      />
    </div>
  );
}

export default async function BookFlightPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  // A guest goes to login and comes back to this exact URL (ACC-10).
  const user = await requireUser([Role.USER]);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const passengers: Passengers = readPassengers({
    adults: one(query.adults),
    children: one(query.children),
    infants: one(query.infants),
  });
  const backHref = detailsHref(id, passengers);

  const returnFlightId = one(query.returnFlightId);
  const returnCabinId = one(query.returnCabinId);
  const [outboundFlight, returnFlight] = await Promise.all([
    loadFlight(id),
    returnFlightId ? loadFlight(returnFlightId) : Promise.resolve(null),
  ]);
  if (!outboundFlight) notFound();

  if (!user.emailVerified) {
    return (
      <div className="mx-auto max-w-3xl py-6">
        <EmptyState
          icon={MailWarning}
          title="Verify your email to book"
          description={`We sent a link to ${user.email}. Open it, then come back to this page.`}
          action={<ResendVerificationButton />}
        />
      </div>
    );
  }

  const outbound = toLeg(outboundFlight, one(query.cabinId));
  if (!outbound) {
    return (
      <Unavailable
        title="Choose a cabin first"
        description="This booking link has no valid cabin. Pick a cabin on the flight page."
        href={backHref}
      />
    );
  }

  let inbound: BookingLegInput | null = null;
  if (returnFlightId || returnCabinId) {
    inbound = returnFlight ? toLeg(returnFlight, returnCabinId) : null;
    if (!returnFlight || !inbound) {
      return (
        <Unavailable
          title="Return flight not found"
          description="The return flight or its cabin in this link does not exist. Choose your flights again."
          href="/flights"
        />
      );
    }
    if (
      returnFlight.departureAirport !== outboundFlight.arrivalAirport ||
      returnFlight.arrivalAirport !== outboundFlight.departureAirport ||
      Date.parse(returnFlight.departure.utc) <= Date.parse(outboundFlight.arrival.utc)
    ) {
      return (
        <Unavailable
          title="These flights do not make a round trip"
          description="The return flight must fly back on the same route and leave after the outbound flight lands."
          href="/flights"
        />
      );
    }
  }

  const now = Date.now();
  const reason = unbookableReason(outboundFlight, now) ?? (returnFlight && unbookableReason(returnFlight, now));
  if (reason) {
    return <Unavailable title="This trip cannot be booked" description={reason} href={backHref} />;
  }
  if (passengers.infants > passengers.adults) {
    return (
      <Unavailable
        title="Too many infants"
        description="Each infant sits on an adult's lap, so there cannot be more infants than adults."
        href={backHref}
      />
    );
  }
  const seats = seatsNeeded(passengers);
  for (const leg of [outbound, inbound]) {
    if (leg && leg.seatsAvailable < seats) {
      return (
        <Unavailable
          title="Not enough seats left"
          description={`Flight ${leg.flightNumber} has ${leg.seatsAvailable} ${leg.cabinClass} seat(s) left, and you need ${seats}.`}
          href={backHref}
        />
      );
    }
  }

  // The backend uses the outbound flight's baggage policy for every leg.
  const cabin = outboundFlight.cabins.find((c) => c.id === outbound.cabinId)!;
  const rules: BaggageRules = {
    freeBags: cabin.freeBagsPerPassenger,
    maxWeightKg: cabin.maxBagWeightKg,
    extraBagPrice: outboundFlight.airline.baggagePolicy?.extraBagPrice ?? 0,
    maxExtraBags: outboundFlight.airline.baggagePolicy?.maxExtraBagsPerPassenger ?? 0,
  };

  return (
    <BookingFlow
      legs={inbound ? [outbound, inbound] : [outbound]}
      passengers={passengers}
      rules={rules}
      changePassengersHref={backHref}
    />
  );
}
