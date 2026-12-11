"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { Spinner, SuccessMessage } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { formatMoney } from "@/lib/format";
import { toNumber } from "@/lib/flights/manage";
import { centsToDollars, dollarsToCents } from "@/lib/flights/query";
import { cabinLabel, type Cabin, type Flight } from "@/lib/flights/types";

/**
 * FLT-04, FLT-05: change one cabin's price (typed in dollars, sent in cents)
 * or seat count, `PATCH /api/flights/:id/cabins/:cabinId`. Only what changed
 * is sent. Existing bookings keep their price; the API refuses (409) a seat
 * count below the seats booked or held, and its message shows above the
 * inputs.
 */
export function CabinEditForm({ flightId, cabin }: { flightId: string; cabin: Cabin }) {
  const router = useRouter();
  const [price, setPrice] = useState(centsToDollars(cabin.price));
  const [totalSeats, setTotalSeats] = useState(String(cabin.totalSeats));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const id = (field: string) => `cabin-${cabin.id}-${field}`;
  const invalid = (field: string) => !!fieldMessages(error, field) || undefined;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaved(false);

    const body: { price?: number | null; totalSeats?: number | null } = {};
    if (price !== centsToDollars(cabin.price)) body.price = dollarsToCents(price);
    if (totalSeats !== String(cabin.totalSeats)) body.totalSeats = toNumber(totalSeats);
    if (Object.keys(body).length === 0) {
      setNotice("Nothing has changed.");
      return;
    }

    setPending(true);
    try {
      await apiFetch<Flight>(`/api/flights/${flightId}/cabins/${cabin.id}`, { method: "PATCH", json: body });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const taken = cabin.totalSeats - cabin.seatsAvailable;

  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-md border p-4" noValidate>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">{cabinLabel(cabin.class)}</h3>
        <p className="text-sm text-muted-foreground">
          {formatMoney(cabin.price, cabin.currency)} · {cabin.seatsAvailable} of {cabin.totalSeats} seats left
          {taken > 0 ? ` (${taken} booked or held)` : ""} · {cabin.freeBagsPerPassenger} free{" "}
          {cabin.freeBagsPerPassenger === 1 ? "bag" : "bags"} up to {cabin.maxBagWeightKg} kg
        </p>
      </div>
      {saved && <SuccessMessage>Cabin saved. Existing bookings keep their price.</SuccessMessage>}
      <FormAlert>{error ? errorMessage(error) : notice}</FormAlert>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={id("price")}>Price per seat (USD)</Label>
          <Input
            id={id("price")}
            type="number"
            inputMode="decimal"
            min={0.01}
            step={0.01}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            aria-invalid={invalid("price")}
            aria-describedby={`${id("price")}-error`}
            className="w-36"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={id("totalSeats")}>Seats</Label>
          <Input
            id={id("totalSeats")}
            type="number"
            inputMode="numeric"
            min={Math.max(1, taken)}
            step={1}
            value={totalSeats}
            onChange={(e) => setTotalSeats(e.target.value)}
            aria-invalid={invalid("totalSeats")}
            aria-describedby={`${id("totalSeats")}-error`}
            className="w-28"
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? <Spinner label="Saving…" /> : "Save cabin"}
        </Button>
      </div>
      <FieldErrors id={`${id("price")}-error`} error={error} field="price" />
      <FieldErrors id={`${id("totalSeats")}-error`} error={error} field="totalSeats" />
    </form>
  );
}
