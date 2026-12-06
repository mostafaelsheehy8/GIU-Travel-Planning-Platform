import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Plane } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/lib/auth/require";
import { Role } from "@/lib/api/types";
import type { AirlineFlightBookingPage } from "@/lib/flight-bookings/airline-types";

export const metadata: Metadata = { title: "Flight bookings" };
export const dynamic = "force-dynamic";

function parsePage(value?: string): number {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export default async function AirlineFlightBookingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  await requireUser([Role.AIRLINE_MODERATOR]);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const page = parsePage(query.page);
  let bookings: AirlineFlightBookingPage;
  try {
    bookings = await serverFetch<AirlineFlightBookingPage>(
      `/api/flights/${encodeURIComponent(id)}/bookings?page=${page}`,
    );
  } catch (err) {
    // A bad id, a missing flight or another airline's flight: not found.
    if (err instanceof ApiError && [400, 403, 404].includes(err.status)) notFound();
    throw err;
  }
  const { flight } = bookings;

  return (
    <div className="mx-auto grid max-w-5xl gap-6 py-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-2">
          <p className="text-sm text-muted-foreground">Airline bookings</p>
          <h1 className="text-3xl font-semibold tracking-tight">
            {flight.flightNumber}: {flight.departureAirport} → {flight.arrivalAirport}
          </h1>
          <p className="text-sm text-muted-foreground">
            {/* A local calendar day at the departure airport, so no zone shift. */}
            {formatDate(`${flight.departureLocalDate}T00:00:00Z`, { timeZone: "UTC" })}{" "}
            · {flight.status}
          </p>
        </div>
        <a
          href={`/api/flights/${encodeURIComponent(id)}/passengers/export`}
          className={buttonVariants({ variant: "outline" })}
        >
          <Download aria-hidden className="mr-2 size-4" />
          Export passenger CSV
        </a>
      </header>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Seats remaining</h2>
        {bookings.cabins.length === 0 ? (
          <EmptyState
            icon={Plane}
            title="No cabins on this flight"
            description="This flight does not have cabin inventory configured."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bookings.cabins.map((cabin) => (
              <li key={cabin.id} className="grid gap-2 rounded-xl border p-4">
                <h3 className="font-semibold">{cabin.class}</h3>
                <p className="text-2xl font-semibold">{cabin.seatsRemaining}</p>
                <p className="text-sm text-muted-foreground">seats remaining</p>
                <p className="text-xs text-muted-foreground">
                  {cabin.seatsBooked} booked · {cabin.seatsHeld} held · {cabin.totalSeats} total
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Bookings</h2>
        {bookings.data.length === 0 ? (
          <EmptyState
            icon={Plane}
            title="No bookings for this flight"
            description="Confirmed, completed and cancelled bookings will appear here."
          />
        ) : (
          <ul className="grid gap-3">
            {bookings.data.map((booking) => (
              <li
                key={booking.id}
                className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div className="grid gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{booking.reference}</h3>
                    <Badge
                      variant={
                        booking.status === "Cancelled"
                          ? "destructive"
                          : booking.status === "Completed"
                            ? "secondary"
                            : "default"
                      }
                    >
                      {booking.status}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {booking.passengerNames.join(", ")}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm sm:text-right">
                  <div>
                    <dt className="text-muted-foreground">Cabin</dt>
                    <dd>{booking.cabin ?? "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Seats</dt>
                    <dd>{booking.seats}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Pagination page={bookings} />
      <Link href="/airline" className={buttonVariants({ variant: "ghost", size: "sm" })}>
        Back to airline dashboard
      </Link>
    </div>
  );
}
