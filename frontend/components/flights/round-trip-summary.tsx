import Link from "next/link";
import { formatMoney } from "@/lib/format";
import { bookHref, ROUND_TRIP_BOOKING_AGREED, type LegChoice, type Passengers } from "@/lib/flights/query";
import { cabinLabel, type Cabin, type ZonedTime as ZonedTimeValue } from "@/lib/flights/types";
import { BookButton } from "./book-button";
import { ZonedTime } from "./zoned-time";

/** What the summary shows of one chosen leg. */
export interface ChosenLeg {
  choice: LegChoice;
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departure: ZonedTimeValue;
  cabin: Cabin;
}

function Leg({ title, leg, clearHref }: { title: string; leg: ChosenLeg | null; clearHref: string }) {
  return (
    <div className="grid gap-1 rounded-lg border p-3">
      <p className="text-sm font-medium">{title}</p>
      {leg ? (
        <>
          <p className="text-sm">
            Flight {leg.flightNumber} · {leg.departureAirport} → {leg.arrivalAirport}
          </p>
          <ZonedTime value={leg.departure} className="text-sm" />
          <p className="text-sm">
            {cabinLabel(leg.cabin.class)} · {formatMoney(leg.cabin.price, leg.cabin.currency)} per seat
          </p>
          <Link href={clearHref} scroll={false} className="text-sm text-primary underline-offset-4 hover:underline">
            Change
          </Link>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Not chosen yet. Choose a cabin in the list below.</p>
      )}
    </div>
  );
}

/**
 * FLT-11, FLT-12 (Member 3's rule, chosen here): the two legs chosen for a
 * round trip and the "Book both" button. Both legs go to Member 3's booking
 * page in one URL (proposed `returnFlightId` and `returnCabinId`).
 */
export function RoundTripSummary({
  outbound,
  inbound,
  passengers,
  clearOutboundHref,
  clearReturnHref,
}: {
  outbound: ChosenLeg | null;
  inbound: ChosenLeg | null;
  passengers: Passengers;
  clearOutboundHref: string;
  clearReturnHref: string;
}) {
  const ready = outbound !== null && inbound !== null;
  return (
    <section aria-label="Your round trip" className="grid gap-3 rounded-xl border bg-muted/30 p-4">
      <h2 className="font-semibold">Your round trip</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Leg title="Outbound" leg={outbound} clearHref={clearOutboundHref} />
        <Leg title="Return" leg={inbound} clearHref={clearReturnHref} />
      </div>
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end">
        {!ROUND_TRIP_BOOKING_AGREED && (
          <p className="text-sm text-muted-foreground">Booking both flights together is coming soon.</p>
        )}
        <BookButton
          // TODO(FLT-12, Ali/Member 3): enabled once ROUND_TRIP_BOOKING_AGREED is true.
          disabled={!ready || !ROUND_TRIP_BOOKING_AGREED}
          href={
            ready
              ? bookHref({
                  flightId: outbound.choice.flightId,
                  cabinId: outbound.choice.cabinId,
                  passengers,
                  returnFlightId: inbound.choice.flightId,
                  returnCabinId: inbound.choice.cabinId,
                })
              : "#"
          }
        >
          Book both flights
        </BookButton>
      </div>
    </section>
  );
}
