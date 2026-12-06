"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Armchair, CreditCard } from "lucide-react";
import { ErrorState } from "@/components/shared/feedback";
import { SeatMap } from "@/components/flights/seat-map";
import { Button, buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import {
  emptyPassengers,
  seatedCount,
  toRequestPassengers,
  validatePassengers,
  type BaggageRules,
  type FieldMessages,
  type PassengerCounts,
  type PassengerDraft,
} from "@/lib/flight-bookings/booking-rules";
import { formatFlightMoney, payHref, type FlightBookingTrip } from "@/lib/flight-bookings/types";
import type { SeatSelection } from "@/lib/flights/seats";
import type { CabinClass, SeatMapData, ZonedTime } from "@/lib/flights/types";
import { BookingReview, LegSummary, legTitle } from "./booking-review";
import { HoldCountdown } from "./hold-countdown";
import { PassengerFields } from "./passenger-fields";

/** One flight of the trip, as the server page read it. */
export interface BookingLegInput {
  flightId: string;
  cabinId: string;
  flightNumber: string;
  airlineName: string;
  departureAirport: string;
  arrivalAirport: string;
  departure: ZonedTime;
  arrival: ZonedTime;
  cabinClass: CabinClass;
  /** Per seat, in cents. */
  fare: number;
  currency: string;
  seatsAvailable: number;
}

type Step = "form" | "review" | "held";

/**
 * FLT-19 passengers and baggage, FLT-21 review, FLT-22 hold with its
 * 10-minute countdown, then Member 6's payment page. FLT-28 (bonus): seats
 * can be chosen per flight with Member 2's SeatMap; its selection is sent
 * as each segment's `seats` unchanged (team agreement).
 */
export function BookingFlow({
  legs,
  passengers: counts,
  rules,
  changePassengersHref,
}: {
  legs: BookingLegInput[];
  passengers: PassengerCounts;
  rules: BaggageRules;
  changePassengersHref: string;
}) {
  const [step, setStep] = useState<Step>("form");
  const [passengers, setPassengers] = useState<PassengerDraft[]>(() => emptyPassengers(counts));
  const [seats, setSeats] = useState<SeatSelection[][]>(() => legs.map(() => []));
  const [showSeats, setShowSeats] = useState(false);
  const [errors, setErrors] = useState<FieldMessages>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const [trip, setTrip] = useState<FlightBookingTrip | null>(null);
  const [tripError, setTripError] = useState<{ id: string; error: unknown } | null>(null);
  const [expired, setExpired] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const roundTrip = legs.length > 1;
  const seated = seatedCount(passengers);
  const currency = legs[0].currency;

  // Each step starts at the top, with its heading focused for screen readers.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    heading.current?.focus();
  }, [step]);

  function update(index: number, patch: Partial<PassengerDraft>) {
    setPassengers((list) => list.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    // An edited field no longer shows its old error.
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[`passengers.${index}.${key}`];
      return next;
    });
  }

  function review() {
    const found = validatePassengers(passengers, rules, new Date());
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      setFormError("Some details need fixing. Check the highlighted fields.");
      // Move to the first field with a problem.
      const first = Object.keys(found).find((k) => k.startsWith("passengers."));
      if (first) {
        const [, index, name] = first.split(".");
        document.getElementById(`passenger-${index}-${name}`)?.focus();
      }
      return;
    }
    setStep("review");
  }

  /** FLT-22: creates the Pending Payment booking, which holds the seats. */
  async function hold() {
    setHolding(true);
    setFormError(null);
    try {
      const created = await apiFetch<{ _id: string } | { _id: string }[]>("/api/flight-bookings", {
        method: "POST",
        json: {
          segments: legs.map((leg, i) => ({
            flightId: leg.flightId,
            cabinId: leg.cabinId,
            ...(seats[i].length > 0 ? { seats: seats[i] } : {}),
          })),
          passengers: toRequestPassengers(passengers),
        },
      });
      // A round trip returns both legs; it is paid and shown by the outbound id.
      const id = Array.isArray(created) ? created[0]._id : created._id;
      setExpired(false);
      setStep("held");
      await loadTrip(id);
    } catch (error) {
      showApiError(error);
    } finally {
      setHolding(false);
    }
  }

  async function loadTrip(id: string) {
    setTripError(null);
    try {
      setTrip(await apiFetch<FlightBookingTrip>(`/api/flight-bookings/${id}`));
    } catch (error) {
      setTripError({ id, error });
    }
  }

  /** GEN-02: the API's field errors go back onto the form. */
  function showApiError(error: unknown) {
    if (error instanceof ApiError && error.details.length > 0) {
      const inline = Object.fromEntries(
        error.details.filter((d) => /^passengers\.\d+\./.test(d.field)).map((d) => [d.field, d.messages]),
      );
      const other = error.details.filter((d) => !(d.field in inline)).flatMap((d) => d.messages);
      setErrors(inline);
      setFormError(other.length > 0 ? other.join(" ") : "Some details need fixing. Check the highlighted fields.");
      setStep("form");
      return;
    }
    if (error instanceof ApiError && error.status === 403) {
      setFormError(`${errorMessage(error)} Verify your email, then try again.`);
      return;
    }
    // 409: not enough seats, or a chosen seat was taken while the user was booking.
    if (error instanceof ApiError && error.status === 409 && seats.some((leg) => leg.length > 0)) {
      void dropTakenSeats();
      setFormError(`${errorMessage(error).replace(/\.$/, "")}. Choose another seat, or continue without one.`);
      setShowSeats(true);
      setStep("form");
      return;
    }
    setFormError(errorMessage(error));
  }

  /** FLT-28: after a 409, keep only the chosen seats that are still free. */
  async function dropTakenSeats() {
    const maps = await Promise.all(
      legs.map((leg) =>
        apiFetch<SeatMapData>(
          `/api/flights/${encodeURIComponent(leg.flightId)}/seats?cabinId=${encodeURIComponent(leg.cabinId)}`,
        ).catch(() => null),
      ),
    );
    setSeats((all) =>
      all.map((chosen, i) => {
        const map = maps[i];
        if (!map) return [];
        const free = new Set(map.rows.flatMap((r) => r.seats).filter((s) => s.status === "free").map((s) => s.seat));
        return chosen.filter((s) => free.has(s.seat));
      }),
    );
  }

  const onExpire = useCallback(() => setExpired(true), []);

  function startAgain() {
    setTrip(null);
    setTripError(null);
    setExpired(false);
    setStep("review");
  }

  const title =
    step === "form" ? "Passenger details" : step === "review" ? "Review your booking" : "Your seats are held";

  return (
    <div className="mx-auto grid max-w-3xl gap-6 py-6">
      <header className="grid gap-2">
        <ol aria-label="Booking steps" className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {(["form", "review", "held"] as const).map((s, i) => (
            <li
              key={s}
              aria-current={s === step ? "step" : undefined}
              className={s === step ? "font-semibold text-foreground" : undefined}
            >
              {i + 1}. {s === "form" ? "Passengers" : s === "review" ? "Review" : "Pay"}
              {i < 2 && <span aria-hidden> ›</span>}
            </li>
          ))}
        </ol>
        <h1 ref={heading} tabIndex={-1} className="text-3xl font-semibold tracking-tight outline-none">
          {title}
        </h1>
      </header>

      {formError && step !== "held" && <ErrorState title="We could not continue" message={formError} />}

      {step === "form" && (
        <>
          <section className="grid gap-3">
            {legs.map((leg, i) => (
              <LegSummary key={leg.flightId} leg={leg} title={legTitle(i, roundTrip)} />
            ))}
            <p className="text-sm text-muted-foreground">
              {counts.adults} adult(s), {counts.children} child(ren), {counts.infants} infant(s).{" "}
              <Link href={changePassengersHref} className="underline underline-offset-4">
                Change passengers
              </Link>
            </p>
          </section>

          {errors.passengers && <ErrorState title="Passengers" message={errors.passengers.join(" ")} />}
          {passengers.map((p, i) => (
            <PassengerFields
              key={i}
              index={i}
              passenger={p}
              errors={errors}
              rules={rules}
              currency={currency}
              onChange={(patch) => update(i, patch)}
            />
          ))}

          <section className="grid gap-3 rounded-xl border p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Seats (optional)</h2>
                <p className="text-sm text-muted-foreground">
                  Pick a seat for each adult and child, or skip this and book without seats. Infants have no seat.
                </p>
              </div>
              <Button variant="outline" onClick={() => setShowSeats((v) => !v)} aria-expanded={showSeats}>
                <Armchair aria-hidden className="mr-2 size-4" />
                {showSeats ? "Hide seat maps" : "Choose seats"}
              </Button>
            </div>
            {showSeats &&
              legs.map((leg, i) => (
                <div key={leg.flightId} className="grid gap-2 border-t pt-3">
                  <h3 className="text-sm font-medium">
                    {legTitle(i, roundTrip)}: {leg.flightNumber}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    A seat shows the passenger number it is for.{" "}
                    {seats[i].length > 0
                      ? seats[i].map((s) => `Passenger ${s.passenger + 1}: ${s.seat}`).join(" · ")
                      : "No seats chosen yet."}
                  </p>
                  <SeatMap
                    flightId={leg.flightId}
                    cabinId={leg.cabinId}
                    selectable
                    maxSeats={seated}
                    selected={seats[i]}
                    onChange={(next) => setSeats((all) => all.map((s, l) => (l === i ? next : s)))}
                  />
                </div>
              ))}
          </section>

          <div className="flex justify-end">
            <Button size="lg" onClick={review}>
              Review booking
            </Button>
          </div>
        </>
      )}

      {step === "review" && (
        <>
          <BookingReview legs={legs} passengers={passengers} seats={seats} rules={rules} />
          <div className="flex flex-col-reverse justify-between gap-3 sm:flex-row">
            <Button variant="outline" onClick={() => setStep("form")} disabled={holding}>
              <ArrowLeft aria-hidden className="mr-2 size-4" />
              Edit details
            </Button>
            <Button size="lg" onClick={() => void hold()} disabled={holding}>
              {holding ? "Holding your seats…" : "Hold seats and continue"}
            </Button>
          </div>
        </>
      )}

      {step === "held" && (
        <HeldStep
          trip={trip}
          tripError={tripError}
          expired={expired}
          currency={currency}
          onExpire={onExpire}
          onRetry={() => tripError && void loadTrip(tripError.id)}
          onStartAgain={startAgain}
        />
      )}
    </div>
  );
}

/** FLT-22: the server's booking, its countdown and the way to pay. */
function HeldStep({
  trip,
  tripError,
  expired,
  currency,
  onExpire,
  onRetry,
  onStartAgain,
}: {
  trip: FlightBookingTrip | null;
  tripError: { id: string; error: unknown } | null;
  expired: boolean;
  currency: string;
  onExpire: () => void;
  onRetry: () => void;
  onStartAgain: () => void;
}) {
  if (tripError) {
    return (
      <div className="grid gap-3">
        <ErrorState
          title="Your seats are held, but the summary did not load"
          error={tripError.error}
          onRetry={onRetry}
        />
        <Link href={payHref(tripError.id)} className={buttonVariants({ size: "lg" })}>
          Continue to payment
        </Link>
      </div>
    );
  }
  if (!trip) return <p className="text-sm text-muted-foreground">Loading your booking…</p>;

  return (
    <div className="grid gap-5">
      <HoldCountdown until={trip.holdExpiresAt} onExpire={onExpire} className="w-fit" />
      {expired ? (
        <ErrorState
          title="The hold on your seats has expired"
          message="The seats were released. Start again to hold them for another 10 minutes, if they are still free."
          onRetry={onStartAgain}
          retryLabel="Start again"
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Pay before the timer ends to confirm your booking. After that the seats are released.
        </p>
      )}

      <section className="grid gap-3 rounded-xl border p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Booking summary</h2>
        <dl className="grid gap-2 text-sm">
          {trip.legs.map((leg) => {
            const flight = leg.segments[0]?.flight;
            return (
              <div key={leg._id} className="flex justify-between gap-4">
                <dt>
                  {flight
                    ? `${flight.flightNumber}: ${flight.departureAirport} → ${flight.arrivalAirport}`
                    : "Flight"}
                </dt>
                <dd>{formatFlightMoney(leg.totalAmount, leg.currency)}</dd>
              </div>
            );
          })}
          <div className="flex justify-between gap-4 text-muted-foreground">
            <dt>Passengers</dt>
            <dd>{trip.passengers.map((p) => `${p.fullName} (${p.type})`).join(", ")}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t pt-2 font-semibold">
            <dt>Total to pay</dt>
            <dd>{formatFlightMoney(trip.tripTotalAmount, trip.currency ?? currency)}</dd>
          </div>
        </dl>
      </section>

      <div className="flex flex-col-reverse justify-between gap-3 sm:flex-row">
        <Link href={`/account/bookings/${trip._id}`} className={buttonVariants({ variant: "outline" })}>
          View booking
        </Link>
        {!expired && (
          <Link href={payHref(trip._id)} className={buttonVariants({ size: "lg" })}>
            <CreditCard aria-hidden className="mr-2 size-4" />
            Pay now
          </Link>
        )}
      </div>
    </div>
  );
}
