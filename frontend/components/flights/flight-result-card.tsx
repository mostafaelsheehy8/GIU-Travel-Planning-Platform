import Link from "next/link";
import { ArrowRight, Check, Plane } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import { formatDuration } from "@/lib/flights/query";
import { cabinLabel, type FlightSearchItem } from "@/lib/flights/types";
import { cn } from "@/lib/utils";
import { ZonedTime } from "./zoned-time";

/** The airline's logo (GEN-08), or a plane when it has none. */
export function AirlineMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  if (!logoUrl) {
    return (
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted">
        <Plane aria-hidden className="size-5 text-muted-foreground" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- served by the backend through the /uploads rewrite
    <img src={logoUrl} alt={`${name} logo`} className="size-10 shrink-0 rounded-md border object-contain" />
  );
}

/**
 * FLT-11, GEN-06: one flight in the results, with the cabins that match the
 * search (enough seats, cabin class, price range). Times are local at each
 * airport, with the time zone.
 *
 * One way: "View details" opens `/flights/[id]`, where a cabin is booked.
 * Round trip: each cabin has a "Choose" link (`chooseHref`) that keeps the
 * choice in the URL, so the page can offer "Book both".
 */
export function FlightResultCard({
  flight,
  detailsHref,
  chooseHref,
  chosenCabinId,
}: {
  flight: FlightSearchItem;
  detailsHref: string;
  chooseHref?: (cabinId: string) => string;
  chosenCabinId?: string;
}) {
  const chosen = chosenCabinId !== undefined && flight.cabins.some((c) => c.id === chosenCabinId);
  return (
    <article
      aria-label={`${flight.airline.name} ${flight.flightNumber}, ${flight.departureAirport} to ${flight.arrivalAirport}`}
      className={cn("grid gap-4 rounded-xl border p-4", chosen && "border-primary ring-2 ring-primary/30")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AirlineMark name={flight.airline.name} logoUrl={flight.airline.logoUrl} />
          <div className="grid">
            <h3 className="font-semibold">{flight.airline.name}</h3>
            <p className="text-sm text-muted-foreground">
              Flight {flight.flightNumber} · {flight.airline.code}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm text-muted-foreground">From</p>
          <p className="text-xl font-semibold">{formatMoney(flight.lowestPrice, flight.currency)}</p>
          <p className="text-xs text-muted-foreground">per seat</p>
        </div>
      </div>

      <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <ZonedTime value={flight.departure} airport={flight.departureAirport} />
        <div className="flex items-center gap-2 text-sm text-muted-foreground sm:flex-col sm:gap-0">
          <ArrowRight aria-hidden className="size-4" />
          <span>{formatDuration(flight.durationMinutes)}</span>
        </div>
        <ZonedTime value={flight.arrival} airport={flight.arrivalAirport} className="sm:text-right" />
      </div>

      <ul aria-label="Cabins" className="grid gap-2 sm:grid-cols-2">
        {flight.cabins.map((cabin) => {
          const isChosen = cabin.id === chosenCabinId;
          return (
            <li key={cabin.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
              <span className="grid">
                <span className="font-medium">{cabinLabel(cabin.class)}</span>
                <span className="text-xs text-muted-foreground">
                  {cabin.seatsAvailable} {cabin.seatsAvailable === 1 ? "seat" : "seats"} left
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span className="font-medium tabular-nums">{formatMoney(cabin.price, cabin.currency)}</span>
                {chooseHref &&
                  (isChosen ? (
                    <Badge><Check aria-hidden /> Chosen</Badge>
                  ) : (
                    <Link
                      href={chooseHref(cabin.id)}
                      scroll={false}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                      aria-label={`Choose ${cabinLabel(cabin.class)} on flight ${flight.flightNumber}`}
                    >
                      Choose
                    </Link>
                  ))}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="flex justify-end">
        <Link
          href={detailsHref}
          className={buttonVariants({ variant: chooseHref ? "ghost" : "default" })}
          aria-label={`View details of flight ${flight.flightNumber}`}
        >
          View details
        </Link>
      </div>
    </article>
  );
}
