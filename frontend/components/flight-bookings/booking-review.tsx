import { Badge } from "@/components/ui/badge";
import {
  estimateLeg,
  TYPE_LABEL,
  type BaggageRules,
  type PassengerDraft,
} from "@/lib/flight-bookings/booking-rules";
import { formatFlightMoney, formatFlightTime } from "@/lib/flight-bookings/types";
import type { SeatSelection } from "@/lib/flights/seats";
import { cabinLabel } from "@/lib/flights/types";
import type { BookingLegInput } from "./booking-flow";

/** One flight of the trip: route, airport-local times (GEN-06) and cabin. */
export function LegSummary({ leg, title }: { leg: BookingLegInput; title: string }) {
  return (
    <div className="grid gap-1 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{title}</p>
        <Badge variant="outline">{cabinLabel(leg.cabinClass)}</Badge>
      </div>
      <p className="font-semibold">
        {leg.departureAirport} → {leg.arrivalAirport} · {leg.airlineName} {leg.flightNumber}
      </p>
      <p className="text-sm">
        Departs {formatFlightTime(leg.departure)}{" "}
        <span className="text-muted-foreground">({leg.departure.timeZone})</span>
      </p>
      <p className="text-sm">
        Arrives {formatFlightTime(leg.arrival)}{" "}
        <span className="text-muted-foreground">({leg.arrival.timeZone})</span>
      </p>
    </div>
  );
}

export const legTitle = (index: number, roundTrip: boolean) =>
  roundTrip ? (index === 0 ? "Outbound flight" : "Return flight") : "Your flight";

/** FLT-21: the booking summary before payment, with an estimated total. */
export function BookingReview({
  legs,
  passengers,
  seats,
  rules,
}: {
  legs: BookingLegInput[];
  passengers: PassengerDraft[];
  seats: SeatSelection[][];
  rules: BaggageRules;
}) {
  const currency = legs[0].currency;
  const estimates = legs.map((leg) => estimateLeg(passengers, leg.flightNumber, leg.fare, rules));
  const total = estimates.reduce((sum, e) => sum + e.total, 0);
  const roundTrip = legs.length > 1;

  return (
    <div className="grid gap-6">
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Flights</h2>
        {legs.map((leg, i) => (
          <LegSummary key={leg.flightId} leg={leg} title={legTitle(i, roundTrip)} />
        ))}
      </section>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Passengers</h2>
        <ul className="grid gap-2">
          {passengers.map((p, i) => {
            const bags = Number(p.baggageBags || 0);
            const chosen = legs
              .map((leg, l) => {
                const seat = seats[l]?.find((s) => s.passenger === i)?.seat;
                return seat ? `${leg.flightNumber} seat ${seat}` : null;
              })
              .filter(Boolean);
            return (
              <li key={i} className="grid gap-1 rounded-xl border p-4 text-sm sm:grid-cols-[1fr_auto]">
                <div>
                  <p className="font-medium">
                    {i + 1}. {p.fullName.trim()}
                  </p>
                  <p className="text-muted-foreground">
                    {TYPE_LABEL[p.type]} · Born {p.dateOfBirth} · ID {p.passportOrIdNumber.trim()}
                  </p>
                  {chosen.length > 0 && <p className="text-muted-foreground">{chosen.join(" · ")}</p>}
                </div>
                <p className="text-muted-foreground sm:text-right">
                  {bags} bag(s) · {Number(p.baggageWeightKg || 0)} kg
                  {bags > rules.freeBags && (
                    <>
                      <br />
                      {bags - rules.freeBags} extra ×{" "}
                      {formatFlightMoney(rules.extraBagPrice, currency)}
                      {roundTrip && " per flight"}
                    </>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="grid gap-3 rounded-xl border p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Price</h2>
        {estimates.map((e) => (
          <dl key={e.flightNumber} className="grid gap-1 text-sm">
            <dt className="font-medium">{e.flightNumber}</dt>
            {e.fares.map((line) => (
              <div key={line.label} className="flex justify-between gap-4 text-muted-foreground">
                <dd>
                  {line.count} × {line.label} fare ({formatFlightMoney(line.each, currency)})
                </dd>
                <dd>{formatFlightMoney(line.count * line.each, currency)}</dd>
              </div>
            ))}
            {e.baggageFee > 0 && (
              <div className="flex justify-between gap-4 text-muted-foreground">
                <dd>Extra baggage</dd>
                <dd>{formatFlightMoney(e.baggageFee, currency)}</dd>
              </div>
            )}
          </dl>
        ))}
        <div className="flex justify-between gap-4 border-t pt-3 font-semibold">
          <span>Total</span>
          <span>{formatFlightMoney(total, currency)}</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Your seats are held for 10 minutes when you continue, and the final total is confirmed then.
        </p>
      </section>
    </div>
  );
}
