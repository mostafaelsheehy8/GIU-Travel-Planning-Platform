import type { Metadata } from "next";
import Link from "next/link";
import { Plane, Plus } from "lucide-react";
import { AirlineNav } from "@/components/flights/airline-nav";
import { FlightStatusBadge } from "@/components/flights/flight-status-badge";
import { NoAirlineAssigned } from "@/components/flights/no-airline-assigned";
import { ZonedTime } from "@/components/flights/zoned-time";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { serverFetch } from "@/lib/api/server";
import type { Page } from "@/lib/api/types";
import { FLIGHT_STATUSES, readPage, readStatus } from "@/lib/flights/manage";
import { myAirlineId } from "@/lib/flights/my-airline";
import { cabinLabel, type Flight, type FlightStatus } from "@/lib/flights/types";

export const metadata: Metadata = { title: "Airline flights" };

/** The status filter as links, so it works without JavaScript and keeps the URL shareable. */
function StatusFilter({ current }: { current?: FlightStatus }) {
  const options: { label: string; status?: FlightStatus }[] = [
    { label: "All" },
    ...FLIGHT_STATUSES.map((status) => ({ label: status, status })),
  ];
  return (
    <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
      {options.map((o) => {
        const active = o.status === current;
        return (
          <Link
            key={o.label}
            href={o.status ? `/airline/flights?status=${o.status}` : "/airline/flights"}
            aria-current={active ? "page" : undefined}
            className={buttonVariants({ variant: active ? "default" : "outline", size: "sm" })}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * FLT-03, FLT-05, FLT-06, FLT-30: the moderator's flights, newest departure
 * first, 10 per page (GEN-05), with an optional status filter, from
 * `GET /api/airlines/:id/flights?status=&page=`. Each row links to the edit
 * page and to Member 3's bookings page.
 *
 * Dynamic SSR (spec section 9): the list belongs to one signed-in moderator
 * and changes with every edit, cancel and booking, so it is read per request
 * with serverFetch and never cached. The filter and pages are plain links.
 */
export default async function AirlineFlightsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const airlineId = await myAirlineId();
  // Unknown values in the URL are ignored instead of becoming a 400.
  const status = readStatus(sp.status);
  const page = readPage(sp.page);

  if (!airlineId) {
    return (
      <div className="grid gap-6">
        <AirlineNav />
        <NoAirlineAssigned />
      </div>
    );
  }

  const query = new URLSearchParams({ page: String(page) });
  if (status) query.set("status", status);
  const result = await serverFetch<Page<Flight>>(`/api/airlines/${airlineId}/flights?${query}`);

  return (
    <div className="grid gap-6">
      <AirlineNav />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Flights</h1>
          <p className="text-sm text-muted-foreground">Newest departure first. Times are local at each airport.</p>
        </div>
        <Link href="/airline/flights/new" className={buttonVariants()}>
          <Plus aria-hidden />
          New flight
        </Link>
      </div>

      <StatusFilter current={status} />

      {result.total === 0 ? (
        status ? (
          <EmptyState
            icon={Plane}
            title={`No ${status.toLowerCase()} flights`}
            description="Try another status, or show all flights."
            action={
              <Link href="/airline/flights" className={buttonVariants({ variant: "outline" })}>
                Show all flights
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={Plane}
            title="No flights yet"
            description="Create your airline's first flight."
            action={
              <Link href="/airline/flights/new" className={buttonVariants()}>
                Create a flight
              </Link>
            }
          />
        )
      ) : result.data.length === 0 ? (
        <EmptyState
          icon={Plane}
          title="This page is empty"
          description={`There are ${result.total} flights on ${result.totalPages} ${result.totalPages === 1 ? "page" : "pages"}.`}
          action={
            <Link
              href={status ? `/airline/flights?status=${status}` : "/airline/flights"}
              className={buttonVariants({ variant: "outline" })}
            >
              Go to the first page
            </Link>
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Flight</TableHead>
                <TableHead>Departure</TableHead>
                <TableHead>Arrival</TableHead>
                <TableHead>Cabins</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.data.map((flight) => (
                <TableRow key={flight.id}>
                  <TableCell>
                    <span className="font-medium">{flight.flightNumber}</span>
                    <span className="block text-xs text-muted-foreground">
                      {flight.departureAirport} → {flight.arrivalAirport}
                    </span>
                  </TableCell>
                  <TableCell>
                    <ZonedTime value={flight.departure} airport={flight.departureAirport} className="text-sm" />
                  </TableCell>
                  <TableCell>
                    <ZonedTime value={flight.arrival} airport={flight.arrivalAirport} className="text-sm" />
                  </TableCell>
                  <TableCell className="text-sm">
                    {flight.cabins.length === 0 ? (
                      <span className="text-muted-foreground">None yet</span>
                    ) : (
                      flight.cabins.map((c) => (
                        <span key={c.id} className="block">
                          {cabinLabel(c.class)}: {c.seatsAvailable}/{c.totalSeats} left
                        </span>
                      ))
                    )}
                  </TableCell>
                  <TableCell>
                    <FlightStatusBadge status={flight.status} />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Link
                        href={`/airline/flights/${flight.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                        aria-label={`${flight.status === "Scheduled" ? "Edit" : "View"} flight ${flight.flightNumber}`}
                      >
                        {flight.status === "Scheduled" ? "Edit" : "View"}
                      </Link>
                      <Link
                        href={`/airline/flights/${flight.id}/bookings`}
                        className={buttonVariants({ variant: "ghost", size: "sm" })}
                        aria-label={`Bookings on flight ${flight.flightNumber}`}
                      >
                        Bookings
                      </Link>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pagination page={result} params={{ status }} />
        </>
      )}
    </div>
  );
}
