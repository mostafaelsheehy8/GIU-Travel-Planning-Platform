"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { AirportPicker, type Airport } from "@/components/shared/airport-picker";
import { Spinner } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { Flight } from "@/lib/flights/types";
import { CabinFields, cabinBody, emptyCabin, type CabinDraft } from "./cabin-fields";
import { LocalTimeInput } from "./local-time-input";

interface CabinRow extends CabinDraft {
  key: number;
}

let nextKey = 0;

/**
 * FLT-02, FLT-03, FLT-04: create a flight for the moderator's airline,
 * `POST /api/flights`. Airports come from the predefined list (AirportPicker),
 * each time is the wall-clock time at its airport, labelled with that
 * airport's time zone, and cabins are optional (they can be added later).
 *
 * The API checks every rule (airports in the list and different, the arrival
 * after the departure, no past departure, a unique flight number per day,
 * each cabin class once). Field messages show under their inputs
 * (`cabins.<index>.<field>` for a cabin), other messages above the form.
 * On success the moderator goes to the new flight's page.
 */
export function FlightCreateForm() {
  const router = useRouter();
  const [flightNumber, setFlightNumber] = useState("");
  const [from, setFrom] = useState<Airport | null>(null);
  const [to, setTo] = useState<Airport | null>(null);
  const [departureLocal, setDepartureLocal] = useState("");
  const [arrivalLocal, setArrivalLocal] = useState("");
  const [cabins, setCabins] = useState<CabinRow[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function updateCabin(key: number, patch: Partial<CabinDraft>) {
    setCabins((list) => list.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const flight = await apiFetch<Flight>("/api/flights", {
        method: "POST",
        json: {
          flightNumber,
          // An empty picker is sent as "" so the API names the field.
          departureAirport: from?.iataCode ?? "",
          arrivalAirport: to?.iataCode ?? "",
          departureLocal,
          arrivalLocal,
          ...(cabins.length > 0 ? { cabins: cabins.map(cabinBody) } : {}),
        },
      });
      router.push(`/airline/flights/${flight.id}?created=1`);
    } catch (err) {
      setError(err);
      setPending(false);
    }
  }

  const invalid = (field: string) => !!fieldMessages(error, field) || undefined;
  const taken = cabins.flatMap((c) => (c.class ? [c.class] : []));

  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

      <div className="grid gap-1.5 sm:max-w-xs">
        <Label htmlFor="flightNumber">Flight number</Label>
        <Input
          id="flightNumber"
          value={flightNumber}
          onChange={(e) => setFlightNumber(e.target.value)}
          placeholder="MS985"
          autoComplete="off"
          aria-invalid={invalid("flightNumber")}
          aria-describedby="flightNumber-hint flightNumber-error"
        />
        <p id="flightNumber-hint" className="text-xs text-muted-foreground">
          Saved in capitals. Used once per local departure date.
        </p>
        <FieldErrors id="flightNumber-error" error={error} field="flightNumber" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <AirportPicker
            id="departureAirport"
            label="From"
            value={from}
            onChange={setFrom}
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
            invalid={invalid("arrivalAirport")}
            describedBy="arrivalAirport-error"
          />
          <FieldErrors id="arrivalAirport-error" error={error} field="arrivalAirport" />
        </div>
        <LocalTimeInput
          id="departureLocal"
          label="Departure"
          airportCode={from?.iataCode}
          timeZone={from?.timeZone}
          value={departureLocal}
          onChange={setDepartureLocal}
          error={error}
        />
        <LocalTimeInput
          id="arrivalLocal"
          label="Arrival"
          airportCode={to?.iataCode}
          timeZone={to?.timeZone}
          value={arrivalLocal}
          onChange={setArrivalLocal}
          error={error}
        />
      </div>

      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">Cabins (optional)</legend>
        <p className="text-sm text-muted-foreground">
          Each class can be used once per flight. You can also add cabins after creating the flight.
        </p>
        {cabins.map((cabin, index) => (
          <div key={cabin.key} className="grid gap-3 rounded-md border p-3">
            <CabinFields
              idPrefix={`cabin-${cabin.key}`}
              prefix={`cabins.${index}.`}
              value={cabin}
              onChange={(patch) => updateCabin(cabin.key, patch)}
              error={error}
              takenClasses={taken}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-fit"
              aria-label={`Remove cabin ${index + 1}`}
              onClick={() => setCabins((list) => list.filter((c) => c.key !== cabin.key))}
            >
              <Trash2 aria-hidden />
              Remove
            </Button>
          </div>
        ))}
        <FieldErrors id="cabins-error" error={error} field="cabins" />
        {cabins.length < 4 && (
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            onClick={() => setCabins((list) => [...list, { key: nextKey++, ...emptyCabin() }])}
          >
            <Plus aria-hidden />
            Add cabin
          </Button>
        )}
      </fieldset>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner label="Creating…" /> : "Create flight"}
        </Button>
      </div>
    </form>
  );
}
