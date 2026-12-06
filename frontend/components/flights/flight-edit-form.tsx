"use client";

import { Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { AirportPicker, type Airport } from "@/components/shared/airport-picker";
import { Spinner, SuccessMessage } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { toLocalInput } from "@/lib/flights/manage";
import type { Flight } from "@/lib/flights/types";
import { LocalTimeInput } from "./local-time-input";

/**
 * FLT-05: change a Scheduled flight's times or airports,
 * `PATCH /api/flights/:id`. Only the fields that changed are sent; a time not
 * sent keeps its wall-clock time at its (possibly new) airport, as the API
 * documents.
 *
 * `airportsLocked` hides the airport pickers when the page knows the flight
 * has bookings. The API is still the judge: it answers 409 for any booking
 * (also ones this page cannot see), and that message shows above the form.
 */
export function FlightEditForm({
  flight,
  departureAirport,
  arrivalAirport,
  airportsLocked,
}: {
  flight: Flight;
  /** The current airports, looked up by the page; null if the lookup failed. */
  departureAirport: Airport | null;
  arrivalAirport: Airport | null;
  airportsLocked: boolean;
}) {
  const router = useRouter();
  const [from, setFrom] = useState<Airport | null>(departureAirport);
  const [to, setTo] = useState<Airport | null>(arrivalAirport);
  const [departureLocal, setDepartureLocal] = useState(toLocalInput(flight.departure));
  const [arrivalLocal, setArrivalLocal] = useState(toLocalInput(flight.arrival));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  /**
   * The airport to send: undefined when unchanged. A picker the moderator
   * cleared is sent as "" so the API names the field; a picker that is empty
   * only because the page could not look the airport up counts as unchanged.
   */
  function airportChange(picked: Airport | null, initial: Airport | null, current: string): string | undefined {
    if (airportsLocked) return undefined;
    if (picked) return picked.iataCode === current ? undefined : picked.iataCode;
    return initial ? "" : undefined;
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaved(false);

    const body: Record<string, string> = {};
    const dep = airportChange(from, departureAirport, flight.departureAirport);
    const arr = airportChange(to, arrivalAirport, flight.arrivalAirport);
    if (dep !== undefined) body.departureAirport = dep;
    if (arr !== undefined) body.arrivalAirport = arr;
    if (departureLocal !== toLocalInput(flight.departure)) body.departureLocal = departureLocal;
    if (arrivalLocal !== toLocalInput(flight.arrival)) body.arrivalLocal = arrivalLocal;
    if (Object.keys(body).length === 0) {
      setNotice("Nothing has changed.");
      return;
    }

    setPending(true);
    try {
      await apiFetch<Flight>(`/api/flights/${flight.id}`, { method: "PATCH", json: body });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const invalid = (field: string) => !!fieldMessages(error, field) || undefined;

  // The zone each time is typed in: the chosen airport's, or the flight's own
  // when the airport is unchanged and could not be looked up.
  const departureZone = from?.timeZone ?? (departureAirport ? undefined : flight.departure.timeZone);
  const arrivalZone = to?.timeZone ?? (arrivalAirport ? undefined : flight.arrival.timeZone);

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {saved && (
        <SuccessMessage>
          Flight saved. If a time changed, passengers with confirmed bookings are notified.
        </SuccessMessage>
      )}
      <FormAlert>{error ? errorMessage(error) : notice}</FormAlert>

      {airportsLocked ? (
        <p className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            Route {flight.departureAirport} → {flight.arrivalAirport}. The airports cannot change because this
            flight has bookings. You can still change the times.
          </span>
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <AirportPicker
              id="departureAirport"
              label="From"
              value={from}
              onChange={setFrom}
              placeholder={departureAirport ? undefined : `${flight.departureAirport} (unchanged)`}
              invalid={invalid("departureAirport")}
              describedBy="departureAirport-error"
            />
            <FieldErrors id="departureAirport-error" error={error} field="departureAirport" />
          </div>
          <div className="grid gap-1.5">
            <AirportPicker
              id="arrivalAirport"
              label="To"
              value={to}
              onChange={setTo}
              placeholder={arrivalAirport ? undefined : `${flight.arrivalAirport} (unchanged)`}
              invalid={invalid("arrivalAirport")}
              describedBy="arrivalAirport-error"
            />
            <FieldErrors id="arrivalAirport-error" error={error} field="arrivalAirport" />
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <LocalTimeInput
          id="departureLocal"
          label="Departure"
          airportCode={from?.iataCode ?? flight.departureAirport}
          timeZone={departureZone}
          value={departureLocal}
          onChange={setDepartureLocal}
          error={error}
        />
        <LocalTimeInput
          id="arrivalLocal"
          label="Arrival"
          airportCode={to?.iataCode ?? flight.arrivalAirport}
          timeZone={arrivalZone}
          value={arrivalLocal}
          onChange={setArrivalLocal}
          error={error}
        />
      </div>
      {!airportsLocked && (
        <p className="text-sm text-muted-foreground">
          If you change only an airport, its local time stays the same and the time in UTC is recalculated.
        </p>
      )}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner label="Saving…" /> : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
