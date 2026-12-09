import Link from "next/link";
import { Plane, Ticket } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import type {
  BookingGroup,
  FlightBookingsPage,
} from "@/lib/flight-bookings/types";
import {
  bookingFlights,
  bookingRoute,
  formatFlightMoney,
  formatFlightTime,
} from "@/lib/flight-bookings/types";

const GROUPS: BookingGroup[] = ["Upcoming", "Past", "Cancelled"];

export function MyBookingsList({
  group,
  bookings,
}: {
  group: BookingGroup;
  bookings: FlightBookingsPage;
}) {
  return (
    <div className="mx-auto grid max-w-4xl gap-6 py-6">
      <header className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">My flights</h1>
        <p className="text-sm text-muted-foreground">
          View your flight trips, payment status, and travel details.
        </p>
      </header>

      <nav aria-label="Booking groups" className="flex flex-wrap gap-2">
        {GROUPS.map((item) => (
          <Link
            key={item}
            href={`/account/bookings?group=${encodeURIComponent(item)}`}
            aria-current={item === group ? "page" : undefined}
            className={buttonVariants({
              variant: item === group ? "default" : "outline",
              size: "sm",
            })}
          >
            {item}
          </Link>
        ))}
      </nav>

      {bookings.data.length === 0 && bookings.total > 0 ? (
        <EmptyState
          icon={Plane}
          title="This page is empty"
          description={`There are only ${bookings.totalPages} page(s) of ${group.toLowerCase()} trips.`}
          action={
            <Link
              href={`/account/bookings?group=${encodeURIComponent(group)}`}
              className={buttonVariants({ variant: "outline" })}
            >
              Go to the first page
            </Link>
          }
        />
      ) : bookings.data.length === 0 ? (
        <EmptyState
          icon={Plane}
          title={`No ${group.toLowerCase()} flight bookings`}
          description="Your flight trips will appear here."
          action={
            <Link href="/flights" className={buttonVariants({ variant: "outline" })}>
              Find a flight
            </Link>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {bookings.data.map((booking) => {
            const outbound = booking.legs[0]?.segments[0];
            const returning = booking.legs[1]?.segments[0];
            const flights = bookingFlights(booking);
            return (
              <li key={booking._id}>
                <article className="grid gap-4 rounded-xl border p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-5">
                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{bookingRoute(booking)}</h2>
                      <Badge
                        variant={
                          booking.status === "Cancelled"
                            ? "destructive"
                            : booking.status === "Pending Payment"
                              ? "secondary"
                              : "default"
                        }
                      >
                        {booking.status}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {outbound?.flight
                        ? formatFlightTime(outbound.flight.departure)
                        : "Schedule unavailable"}
                      {returning && (
                        <>
                          {" · Return "}
                          {returning.flight
                            ? formatFlightTime(returning.flight.departure)
                            : "schedule unavailable"}
                        </>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {booking.reference
                        ? `Reference ${booking.reference}`
                        : "Reference will be issued after payment"}
                      {" · "}
                      {flights && `${flights} · `}
                      {booking.passengers.length}{" "}
                      {booking.passengers.length === 1 ? "passenger" : "passengers"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                    <span className="font-semibold">
                      {formatFlightMoney(
                        booking.tripTotalAmount,
                        booking.currency,
                      )}
                    </span>
                    <Link
                      href={`/account/bookings/${booking._id}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      <Ticket aria-hidden className="mr-2 size-4" />
                      View trip
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination page={bookings} params={{ group }} />
    </div>
  );
}
