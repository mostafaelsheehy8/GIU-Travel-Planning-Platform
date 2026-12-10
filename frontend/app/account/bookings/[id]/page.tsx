import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Plane, Ticket } from "lucide-react";
import { CancelFlightBooking } from "@/components/flight-bookings/cancel-flight-booking";
import { ChangeFlight } from "@/components/flight-bookings/change-flight";
import { ChangeSeats } from "@/components/flight-bookings/change-seats";
import { PendingHold } from "@/components/flight-bookings/pending-hold";
import { EmptyState } from "@/components/shared/empty-state";
import { RefundStatus } from "@/components/shared/refund-status";
import { SuccessMessage } from "@/components/shared/feedback";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import { Role } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import type {
  BookingLeg,
  FlightBookingTrip,
} from "@/lib/flight-bookings/types";
import {
  changePayHref,
  formatBirthDate,
  formatFlightMoney,
  formatFlightTime,
  payHref,
  segmentSeats,
} from "@/lib/flight-bookings/types";

export const metadata: Metadata = { title: "Flight booking details" };
export const dynamic = "force-dynamic";

function LegCard({
  leg,
  index,
  booking,
}: {
  leg: BookingLeg;
  index: number;
  booking: FlightBookingTrip;
}) {
  const segment = leg.segments[0];
  const flight = segment?.flight;
  const roundTrip = booking.legs.length > 1;
  const now = Date.now();
  // FLT-27: a change to a dearer flight waits for the difference to be paid.
  const pendingChange = leg.changes?.find(
    (c) =>
      c.status === "Pending Payment" &&
      c.holdExpiresAt !== null &&
      Date.parse(c.holdExpiresAt) > now,
  );
  // FLT-27 / FLT-28 (bonus): only a confirmed leg that has not left.
  const canChange =
    leg.status === "Confirmed" &&
    !!flight &&
    !!segment &&
    flight.status === "Scheduled" &&
    Date.parse(flight.departure.utc) > now &&
    !pendingChange;
  // Each leg of a round trip is its own booking with its own passenger ids.
  const names = new Map(leg.passengers.map((p) => [p._id, p.fullName]));
  const count = (type: string) =>
    leg.passengers.filter((p) => p.type === type).length;
  return (
    <section className="grid gap-3 rounded-xl border p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          {!roundTrip
            ? "Your flight"
            : index === 0
              ? "Outbound flight"
              : "Return flight"}
        </h2>
        {flight && <Badge variant="outline">{flight.status}</Badge>}
      </div>
      {flight ? (
        <>
          <p className="text-lg font-medium">
            {flight.departureAirport} → {flight.arrivalAirport}
          </p>
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-muted-foreground">Departure</p>
              <p>{formatFlightTime(flight.departure)}</p>
              <p className="text-xs text-muted-foreground">
                {flight.departure.timeZone}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Arrival</p>
              <p>{formatFlightTime(flight.arrival)}</p>
              <p className="text-xs text-muted-foreground">
                {flight.arrival.timeZone}
              </p>
            </div>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Flight</dt>
              <dd>{flight.flightNumber}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Cabin</dt>
              <dd>{flight.cabinClass ?? "Unavailable"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Seats</dt>
              <dd>{segment ? segmentSeats(segment) : 0}</dd>
            </div>
          </dl>
          {segment?.seatAssignments && segment.seatAssignments.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Selected seats:{" "}
              {segment.seatAssignments
                .map((a) => `${a.seat} (${names.get(a.passengerId) ?? "passenger"})`)
                .join(", ")}
            </p>
          )}
          {pendingChange?.holdExpiresAt && (
            <div className="grid gap-2 rounded-lg border bg-muted p-3 text-sm">
              <p>
                Your change to another flight is waiting for payment of{" "}
                <strong>
                  {formatFlightMoney(pendingChange.difference, leg.currency)}
                </strong>
                . Your current flight stays booked until it is paid.
              </p>
              <PendingHold
                holdExpiresAt={pendingChange.holdExpiresAt}
                payUrl={changePayHref(leg._id, pendingChange._id, booking._id)}
                payLabel="Pay the difference"
                expiredText="The change expired, so you keep your current flight."
              />
            </div>
          )}
          {canChange && segment && (
            <div className="flex flex-wrap items-start gap-2 border-t pt-3">
              <ChangeSeats
                legId={leg._id}
                flightId={segment.flightId}
                cabinId={segment.cabinId}
                passengers={leg.passengers}
                assignments={segment.seatAssignments ?? []}
              />
              <ChangeFlight
                legId={leg._id}
                currentFlightId={segment.flightId}
                from={flight.departureAirport}
                to={flight.arrivalAirport}
                cabinClass={flight.cabinClass ?? ""}
                departureDay={flight.departure.local.slice(0, 10)}
                counts={{
                  adults: count("adult"),
                  children: count("child"),
                  infants: count("infant"),
                }}
              />
            </div>
          )}
        </>
      ) : (
        <EmptyState
          icon={Plane}
          title="Flight details unavailable"
          description="The flight schedule could not be loaded."
        />
      )}
    </section>
  );
}

function PassengerList({ booking }: { booking: FlightBookingTrip }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">Passengers and baggage</h2>
      {booking.passengers.map((passenger, index) => (
        <article
          key={passenger._id}
          className="grid gap-2 rounded-xl border p-4 sm:grid-cols-[1fr_auto] sm:items-center"
        >
          <div>
            <p className="font-medium">
              {index + 1}. {passenger.fullName}
            </p>
            <p className="text-sm capitalize text-muted-foreground">
              {passenger.type} · Born {formatBirthDate(passenger.dateOfBirth)}
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            {passenger.baggageBags} bag(s) · {passenger.baggageWeightKg} kg
            {passenger.baggageFee > 0 &&
              ` · ${formatFlightMoney(passenger.baggageFee, booking.currency)}`}
          </p>
        </article>
      ))}
    </section>
  );
}

export default async function FlightBookingDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ confirmed?: string; changed?: string }>;
}) {
  // Only travellers have bookings: other roles get the forbidden page, not an error.
  await requireUser([Role.USER]);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  // FLT-23: the payment page returns here with ?confirmed=1.
  const justPaid = query.confirmed === "1";
  // FLT-27: the payment page returns here with ?changed=1 after a difference.
  const changed = query.changed === "1";
  let booking: FlightBookingTrip;
  try {
    booking = await serverFetch<FlightBookingTrip>(
      `/api/flight-bookings/${encodeURIComponent(id)}`,
    );
  } catch (err) {
    // A bad id, a missing booking or someone else's booking: not found,
    // so the page does not reveal which bookings exist.
    if (err instanceof ApiError && [400, 403, 404].includes(err.status)) notFound();
    throw err;
  }
  const outboundFlight = booking.legs[0]?.segments[0]?.flight;
  const canCancel =
    booking.status === "Confirmed" &&
    outboundFlight !== null &&
    outboundFlight !== undefined &&
    Date.parse(outboundFlight.departure.utc) > Date.now();
  const canDownloadTicket =
    booking.status === "Confirmed" || booking.status === "Completed";

  return (
    <div className="mx-auto grid max-w-4xl gap-6 py-6">
      <Link
        href="/account/bookings"
        className={buttonVariants({ variant: "ghost", size: "sm", className: "w-fit" })}
      >
        <ArrowLeft aria-hidden className="mr-2 size-4" />
        My flights
      </Link>

      {changed && (
        <SuccessMessage>
          <strong>Payment received.</strong> Your flight change is applied
          once the payment is confirmed; the new flight then shows below.
        </SuccessMessage>
      )}
      {justPaid && booking.status === "Confirmed" && (
        <SuccessMessage>
          <strong>Booking confirmed.</strong> Your reference is{" "}
          <strong>{booking.reference}</strong>. We sent the details to your
          notifications, and your e-ticket is ready to download.
        </SuccessMessage>
      )}
      {justPaid && booking.status === "Pending Payment" && (
        <p className="rounded-xl border p-4 text-sm text-muted-foreground">
          We are confirming your payment. Refresh in a moment to see your
          booking reference.
        </p>
      )}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Flight trip</h1>
          <div className="flex flex-wrap items-center gap-2">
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
            {booking.reference && (
              <span className="text-sm text-muted-foreground">
                Reference {booking.reference}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {booking.status === "Pending Payment" && (
            <PendingHold
              holdExpiresAt={booking.holdExpiresAt}
              payUrl={payHref(booking._id)}
            />
          )}
          {canDownloadTicket && (
            <a
              href={`/api/flight-bookings/${booking._id}/e-ticket`}
              className={buttonVariants({ variant: "outline" })}
            >
              <Download aria-hidden className="mr-2 size-4" />
              Download e-ticket
            </a>
          )}
        </div>
      </header>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Your flights</h2>
        {booking.legs.map((leg, index) => (
          <LegCard key={leg._id} leg={leg} index={index} booking={booking} />
        ))}
      </section>

      <PassengerList booking={booking} />

      <section className="grid gap-3 rounded-xl border p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Payment summary</h2>
        <dl className="grid gap-2 text-sm">
          {booking.legs.map((leg) => (
            <div key={leg._id} className="flex justify-between gap-4">
              <dt>
                {leg.segments[0]?.flight?.flightNumber ?? "Flight"} fare
              </dt>
              <dd>{formatFlightMoney(leg.totalAmount, leg.currency)}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-4 border-t pt-2 font-semibold">
            <dt>Total for trip</dt>
            <dd>{formatFlightMoney(booking.tripTotalAmount, booking.currency)}</dd>
          </div>
        </dl>
      </section>

      {/* PAY-03 / FLT-26: Member 6's shared refund status. */}
      {(booking.refund || booking.status === "Cancelled") && (
        <section className="grid gap-2">
          <h2 className="font-semibold">Refund</h2>
          {booking.refund ? (
            <RefundStatus refund={booking.refund} />
          ) : (
            <p className="text-sm text-muted-foreground">No refund has been issued.</p>
          )}
        </section>
      )}

      {canCancel && (
        <section className="grid gap-2 border-t pt-5">
          <h2 className="font-semibold">Need to cancel?</h2>
          <p className="text-sm text-muted-foreground">
            Review the refund amount before confirming.
            {booking.legs.length > 1 &&
              " Cancelling a round trip cancels both flights."}
          </p>
          <CancelFlightBooking
            bookingId={booking._id}
            roundTrip={booking.legs.length > 1}
          />
        </section>
      )}

      {booking.status === "Pending Payment" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Ticket aria-hidden className="size-4" />
          An e-ticket is available after payment is confirmed.
        </p>
      )}
    </div>
  );
}
