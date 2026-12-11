"use client";

import { Plane, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import {
  AirportPicker,
  type Airport,
} from "@/components/shared/airport-picker";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadingState, Spinner } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/api/errors";
import { formatCalendarDate, formatDay } from "@/lib/itineraries/format";
import {
  CABIN_CLASSES,
  type FlightPage,
  type ItineraryFlights,
} from "@/lib/itineraries/types";
import { SELECT_CLASS } from "./select-class";
import { useLookup } from "./use-lookup";
import { formatMoney } from "@/lib/format";

const CABIN_LABELS: Record<(typeof CABIN_CLASSES)[number], string> = {
  Economy: "Economy",
  PremiumEconomy: "Premium economy",
  Business: "Business",
  First: "First",
};

/** "2026-12-01T10:00:00" -> "10:00", shown as the airport's own time. */
const clock = (local: string) => local.slice(11, 16);
const duration = (minutes: number) =>
  `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

/**
 * ITN-26: one-way or round-trip flights from a chosen airport to any airport
 * in the city of the itinerary's first day, from Member 2's flight search.
 * The dates start as the itinerary's start date and last day; the trip type
 * has no default (team decision). Booking happens on the flight's page.
 */
export function FlightLookup({
  itineraryId,
  startDate,
  endDate,
  destinationName,
}: {
  itineraryId: string;
  startDate: string;
  /** The last day's date. */
  endDate: string;
  destinationName: string;
}) {
  const [from, setFrom] = useState<Airport | null>(null);
  const [tripType, setTripType] = useState<"" | "one_way" | "round_trip">("");
  const [departureDate, setDepartureDate] = useState(startDate);
  const [returnDate, setReturnDate] = useState(endDate);
  const [adults, setAdults] = useState("1");
  const [children, setChildren] = useState("0");
  const [infants, setInfants] = useState("0");
  const [cabinClass, setCabinClass] = useState("");
  const { result, pending, error, search, goToPage } =
    useLookup<ItineraryFlights>(`/api/itineraries/${itineraryId}/flights`);

  function searchFromForm() {
    // Empty fields are left out, so the backend reports what is missing (from, tripType).
    const values: Record<string, string> = {
      from: from?.iataCode ?? "",
      tripType,
      departureDate,
      ...(tripType === "round_trip" && { returnDate }),
      adults,
      children,
      infants,
      cabinClass,
    };
    void search(
      new URLSearchParams(Object.entries(values).filter(([, v]) => v !== "")),
    );
  }

  const number = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    min: number,
  ) => (
    <div className="grid content-start gap-2">
      <Label htmlFor={`flight-${id}`}>{label}</Label>
      <Input
        id={`flight-${id}`}
        type="number"
        min={min}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!fieldMessages(error, id)}
        aria-describedby={`flight-${id}-error`}
      />
      <FieldErrors id={`flight-${id}-error`} error={error} field={id} />
    </div>
  );

  return (
    <section aria-labelledby="flights-heading" className="grid gap-4">
      <h3 id="flights-heading" className="flex items-center gap-2 font-medium">
        <Plane aria-hidden className="size-4" />
        Flights to {destinationName}
      </h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          searchFromForm();
        }}
        noValidate
        className="grid gap-4 rounded-xl border bg-card p-4"
      >
        <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <AirportPicker
              id="flight-from"
              label="From"
              value={from}
              onChange={setFrom}
              invalid={!!fieldMessages(error, "from")}
              describedBy="flight-from-error"
            />
            <FieldErrors id="flight-from-error" error={error} field="from" />
          </div>
          <fieldset
            className="grid content-start gap-2"
            aria-describedby="flight-tripType-error"
          >
            <legend className="mb-2 text-sm font-medium">Trip</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["one_way", "One way"],
                  ["round_trip", "Round trip"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-center gap-2"
                >
                  <input
                    type="radio"
                    name="tripType"
                    value={value}
                    checked={tripType === value}
                    onChange={() => setTripType(value)}
                    className="size-4 accent-foreground"
                  />
                  {label}
                </label>
              ))}
            </div>
            <FieldErrors
              id="flight-tripType-error"
              error={error}
              field="tripType"
            />
          </fieldset>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <Label htmlFor="flight-departureDate">Depart</Label>
            <Input
              id="flight-departureDate"
              type="date"
              value={departureDate}
              onChange={(e) => setDepartureDate(e.target.value)}
              aria-invalid={!!fieldMessages(error, "departureDate")}
              aria-describedby="flight-departureDate-error"
            />
            <FieldErrors
              id="flight-departureDate-error"
              error={error}
              field="departureDate"
            />
          </div>
          {tripType === "round_trip" && (
            <div className="grid content-start gap-2">
              <Label htmlFor="flight-returnDate">Return</Label>
              <Input
                id="flight-returnDate"
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                aria-invalid={!!fieldMessages(error, "returnDate")}
                aria-describedby="flight-returnDate-error"
              />
              <FieldErrors
                id="flight-returnDate-error"
                error={error}
                field="returnDate"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {number("adults", "Adults", adults, setAdults, 1)}
          {number("children", "Children (2–11)", children, setChildren, 0)}
          {number("infants", "Infants (under 2)", infants, setInfants, 0)}
          <div className="grid content-start gap-2">
            <Label htmlFor="flight-cabinClass">Cabin</Label>
            <select
              id="flight-cabinClass"
              value={cabinClass}
              onChange={(e) => setCabinClass(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">Any</option>
              {CABIN_CLASSES.map((c) => (
                <option key={c} value={c}>
                  {CABIN_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <Button type="submit" disabled={pending}>
            {pending ? (
              <Spinner label="Searching…" className="text-primary-foreground" />
            ) : (
              <>
                <Search aria-hidden />
                Find flights
              </>
            )}
          </Button>
        </div>
      </form>

      {pending && !result && (
        <LoadingState rows={2} label="Searching flights" />
      )}

      {result && (
        <div className="grid gap-4" aria-live="polite">
          <FlightList
            title={`Outbound · ${result.search.from} → ${result.search.destination.name} · ${formatCalendarDate(result.search.departureDate)}`}
            page={result.outbound}
            linkQuery={flightPageQuery(result.search)}
            emptyText={
              result.search.destination.airports.length === 0
                ? `${result.search.destination.name} has no airport in our list.`
                : "No flights on this date. Try another day or airport."
            }
          />
          {result.return && result.search.returnDate && (
            <FlightList
              title={`Return · ${result.search.destination.name} → ${result.search.from} · ${formatCalendarDate(result.search.returnDate)}`}
              page={result.return}
              linkQuery={flightPageQuery(result.search)}
              emptyText="No return flights on this date. Try another day."
            />
          )}
          {/* One page number for both lists (the backend pages them together). */}
          {result.outbound.total + (result.return?.total ?? 0) > 0 && (
            <Pagination
              page={{
                page: result.outbound.page,
                total: result.outbound.total + (result.return?.total ?? 0),
                totalPages: Math.max(
                  result.outbound.totalPages,
                  result.return?.totalPages ?? 0,
                ),
              }}
              onPageChange={goToPage}
            />
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The values Member 2's /flights/[id] reads (Kareem, the backend's search
 * names), from the search the results came from: passengers always, the cabin
 * only if one was chosen (without it the page shows every cabin).
 */
function flightPageQuery(search: ItineraryFlights["search"]): string {
  const { adults, children, infants } = search.passengers;
  return new URLSearchParams({
    adults: String(adults),
    children: String(children),
    infants: String(infants),
    ...(search.cabinClass && { cabinClass: search.cabinClass }),
  }).toString();
}

function FlightList({
  title,
  page,
  linkQuery,
  emptyText,
}: {
  title: string;
  page: FlightPage;
  /** Added to each flight's link, so its page keeps the passengers and cabin. */
  linkQuery: string;
  emptyText: string;
}) {
  return (
    <div className="grid gap-2">
      <h4 className="text-sm font-medium">{title}</h4>
      {page.total === 0 ? (
        <EmptyState
          icon={Plane}
          title="No flights found"
          description={emptyText}
          className="py-6"
        />
      ) : (
        <ul className="grid gap-2">
          {page.data.map((flight) => (
            <li key={flight.id}>
              <Link
                // Each leg of a round trip has its own id, so each links to its own page.
                href={`/flights/${flight.id}?${linkQuery}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20 hover:bg-muted/30 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="grid gap-0.5">
                  <span className="font-medium tabular-nums">
                    {clock(flight.departure.local)} {flight.departureAirport} →{" "}
                    {clock(flight.arrival.local)} {flight.arrivalAirport}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {flight.airline.name} {flight.flightNumber} ·{" "}
                    {duration(flight.durationMinutes)}
                    {flight.arrival.local.slice(0, 10) !==
                      flight.departure.local.slice(0, 10) &&
                      ` · arrives ${formatDay(flight.arrival.local.slice(0, 10))}`}
                  </span>
                </span>
                <span className="text-right text-sm">
                  <span className="font-medium tabular-nums">
                    {formatMoney(flight.lowestPrice, flight.currency)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    from
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
