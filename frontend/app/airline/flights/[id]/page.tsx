import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AddCabinForm } from "@/components/flights/add-cabin-form";
import { AirlineNav } from "@/components/flights/airline-nav";
import { CabinEditForm } from "@/components/flights/cabin-edit-form";
import { CancelFlightButton } from "@/components/flights/cancel-flight-button";
import { FlightEditForm } from "@/components/flights/flight-edit-form";
import { FlightStatusBadge } from "@/components/flights/flight-status-badge";
import { NoAirlineAssigned } from "@/components/flights/no-airline-assigned";
import { ZonedTime } from "@/components/flights/zoned-time";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState, SuccessMessage } from "@/components/shared/feedback";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { findAirport } from "@/lib/flights/airports";
import { readOnlyReason } from "@/lib/flights/manage";
import { myAirlineId } from "@/lib/flights/my-airline";
import { formatDuration } from "@/lib/flights/query";
import { formatMoney } from "@/lib/format";
import { cabinLabel, type Flight } from "@/lib/flights/types";

export const metadata: Metadata = { title: "Manage flight" };

/** The part of `GET /api/flights/:id/bookings` (FLT-29) this page reads. */
interface FlightBookingsSummary {
  total: number;
  cabins: { seatsBooked: number; seatsHeld: number }[];
}

/** The flight, or null for an unknown or malformed id (404 / 400). */
async function loadFlight(id: string): Promise<Flight | null> {
  try {
    return await serverFetch<Flight>(`/api/flights/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) return null;
    throw err;
  }
}

/**
 * Whether the flight has bookings, which lock its airports (FLT-05). Null if
 * the bookings route cannot answer; the API still refuses the change (409).
 */
async function hasBookings(flight: Flight): Promise<boolean | null> {
  // Seats booked or held by a pending payment show on the cabins already.
  const seatsTaken = flight.cabins.some((c) => c.seatsAvailable < c.totalSeats);
  try {
    const page = await serverFetch<FlightBookingsSummary>(`/api/flights/${flight.id}/bookings`, {
      onUnauthorized: "throw",
    });
    // `total` also counts cancelled and completed bookings, which no longer take seats.
    return seatsTaken || page.total > 0 || page.cabins.some((c) => c.seatsBooked + c.seatsHeld > 0);
  } catch {
    return seatsTaken ? true : null;
  }
}

/** A whole number from the URL (cancelledCount after FLT-06), or null. */
function readCount(value: string | string[] | undefined): number | null {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return value !== undefined && Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * FLT-04, FLT-05, FLT-06, FLT-30: one flight of the moderator's airline. A
 * Scheduled flight that has not departed can have its times and airports
 * changed (airports locked once it has bookings), its cabins edited or added,
 * and can be cancelled after a confirmation. Any other flight is read-only.
 *
 * Dynamic SSR (spec section 9): seats, bookings and status change all the
 * time and the page belongs to one moderator, so it is read per request with
 * serverFetch. The forms are Client Components that save with apiFetch and
 * refresh this page. Another airline's flight is shown as not found.
 */
export default async function ManageFlightPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp, airlineId] = await Promise.all([params, searchParams, myAirlineId()]);
  if (!airlineId) {
    return (
      <div className="grid gap-6">
        <AirlineNav />
        <NoAirlineAssigned />
      </div>
    );
  }

  const flight = await loadFlight(id);
  if (!flight || flight.airlineId !== airlineId) notFound();

  // Request time, for "already departed" while the status job has not run yet.
  const reason = readOnlyReason(flight, Date.now());
  const [from, to, booked] = await Promise.all([
    findAirport(flight.departureAirport),
    findAirport(flight.arrivalAirport),
    reason ? Promise.resolve(null) : hasBookings(flight),
  ]);
  const created = sp.created === "1";
  const cancelledCount = readCount(sp.cancelled);
  // After "Finish cancelling bookings". The count is not shown: it can be 0.
  const retried = sp.retried !== undefined;
  const isCancelled = flight.status === "Cancelled";

  return (
    <div className="grid gap-6">
      <AirlineNav />
      <Link href="/airline/flights" className="flex w-fit items-center gap-1 text-sm text-primary hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> All flights
      </Link>

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Flight {flight.flightNumber}: {flight.departureAirport} → {flight.arrivalAirport}
          </h1>
          <p className="text-sm text-muted-foreground">Duration {formatDuration(flight.durationMinutes)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FlightStatusBadge status={flight.status} />
          <Link
            href={`/airline/flights/${flight.id}/bookings`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            View bookings
          </Link>
        </div>
      </header>

      {created && (
        <SuccessMessage>
          Flight {flight.flightNumber} created.{flight.cabins.length === 0 ? " Add a cabin below so it can be booked." : ""}
        </SuccessMessage>
      )}
      {cancelledCount !== null && isCancelled && (
        <SuccessMessage>
          Flight cancelled. {cancelledCount} {cancelledCount === 1 ? "booking was" : "bookings were"} cancelled
          with a full refund, and the passengers were notified.
        </SuccessMessage>
      )}
      {retried && isCancelled && (
        <SuccessMessage>Remaining bookings and refunds were processed again.</SuccessMessage>
      )}
      {reason && <ErrorState title="Read only" message={reason} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <CardDescription>Departure</CardDescription>
          </CardHeader>
          <CardContent>
            <ZonedTime value={flight.departure} airport={flight.departureAirport} />
          </CardContent>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardDescription>Arrival</CardDescription>
          </CardHeader>
          <CardContent>
            <ZonedTime value={flight.arrival} airport={flight.arrivalAirport} />
          </CardContent>
        </Card>
      </div>

      {!reason && (
        <Card>
          <CardHeader>
            <CardTitle>Times and airports (FLT-05)</CardTitle>
            <CardDescription>
              Passengers with confirmed bookings are notified when a time changes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FlightEditForm
              flight={flight}
              departureAirport={from}
              arrivalAirport={to}
              airportsLocked={booked === true}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Cabins (FLT-04)</CardTitle>
          <CardDescription>
            {reason ? "The cabins of this flight." : "Change a cabin's price or seats. Existing bookings keep their price."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {flight.cabins.length === 0 ? (
            <EmptyState title="No cabins yet" description={reason ? undefined : "Add one below so travellers can book this flight."} />
          ) : reason ? (
            <ul className="grid gap-2">
              {flight.cabins.map((c) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-3 text-sm">
                  <span className="font-medium">{cabinLabel(c.class)}</span>
                  <span className="text-muted-foreground">
                    {formatMoney(c.price, c.currency)} · {c.totalSeats} seats · {c.freeBagsPerPassenger} free{" "}
                    {c.freeBagsPerPassenger === 1 ? "bag" : "bags"} up to{" "}
                    {c.maxBagWeightKg} kg
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            flight.cabins.map((c) => <CabinEditForm key={c.id} flightId={flight.id} cabin={c} />)
          )}
        </CardContent>
      </Card>

      {!reason && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Add a cabin</CardTitle>
              <CardDescription>Each class once per flight. Cabins can be added after the flight has bookings.</CardDescription>
            </CardHeader>
            <CardContent>
              <AddCabinForm flightId={flight.id} existingClasses={flight.cabins.map((c) => c.class)} />
            </CardContent>
          </Card>

          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle>Cancel this flight (FLT-06)</CardTitle>
              <CardDescription>
                Confirmed bookings are cancelled with a full refund and the passengers are notified.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <CancelFlightButton flightId={flight.id} flightNumber={flight.flightNumber} />
            </CardContent>
          </Card>
        </>
      )}

      {/*
        FLT-06 retry: the flight is set to Cancelled before its bookings are
        cancelled and refunded, so a failure there leaves work behind. Always
        offered on a Cancelled flight, not only when hasBookings() says so,
        because the seats may already be released. The API only does what is left.
      */}
      {isCancelled && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>Finish cancelling bookings (FLT-06)</CardTitle>
            <CardDescription>
              Any bookings or refunds that didn&apos;t finish will be completed. Nobody is refunded twice.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CancelFlightButton
              flightId={flight.id}
              flightNumber={flight.flightNumber}
              trigger="Finish cancelling bookings"
              title={`Finish cancelling flight ${flight.flightNumber}?`}
              description="Any bookings or refunds that didn't finish will be completed. Nobody is refunded twice."
              confirmLabel="Finish cancelling"
              pendingLabel="Processing…"
              cancelLabel="Not now"
              resultParam="retried"
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
