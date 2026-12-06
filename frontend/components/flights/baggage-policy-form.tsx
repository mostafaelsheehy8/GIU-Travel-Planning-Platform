"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { SuccessMessage } from "@/components/shared/feedback";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { centsToDollars, dollarsToCents } from "@/lib/flights/query";
import type { Airline, BaggagePolicy } from "@/lib/flights/types";

/** "" is sent as null so the API reports the field, instead of 0 being saved. */
const toNumber = (value: string): number | null => (value.trim() === "" ? null : Number(value));

/**
 * FLT-08: the airline's extra-bag policy, `PUT /api/airlines/:id/baggage-policy`.
 * The price is typed in dollars and sent in cents. The API checks the rules
 * (price a whole number of cents above 0, maximum 0 or more) and its
 * messages show under the inputs. A maximum of 0 means no extra bags.
 */
export function BaggagePolicyForm({ airlineId, policy }: { airlineId: string; policy: BaggagePolicy | null }) {
  const router = useRouter();
  const [price, setPrice] = useState(policy ? centsToDollars(policy.extraBagPrice) : "");
  const [maxBags, setMaxBags] = useState(policy ? String(policy.maxExtraBagsPerPassenger) : "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      await apiFetch<Airline>(`/api/airlines/${airlineId}/baggage-policy`, {
        method: "PUT",
        json: { extraBagPrice: dollarsToCents(price), maxExtraBagsPerPassenger: toNumber(maxBags) },
      });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const invalid = (key: string) => !!fieldMessages(error, key) || undefined;

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {saved && <SuccessMessage>Extra-bag policy saved. New bookings use it.</SuccessMessage>}
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="extraBagPrice">Price per extra bag (USD)</Label>
          <Input
            id="extraBagPrice"
            type="number"
            inputMode="decimal"
            min={0.01}
            step={0.01}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            aria-invalid={invalid("extraBagPrice")}
            aria-describedby="extraBagPrice-error"
            className="w-40"
          />
          <FieldErrors id="extraBagPrice-error" error={error} field="extraBagPrice" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="maxExtraBagsPerPassenger">Most extra bags per passenger</Label>
          <Input
            id="maxExtraBagsPerPassenger"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={maxBags}
            onChange={(e) => setMaxBags(e.target.value)}
            aria-invalid={invalid("maxExtraBagsPerPassenger")}
            aria-describedby="maxExtraBagsPerPassenger-hint maxExtraBagsPerPassenger-error"
            className="w-40"
          />
          <p id="maxExtraBagsPerPassenger-hint" className="text-xs text-muted-foreground">
            0 means passengers cannot buy extra bags.
          </p>
          <FieldErrors id="maxExtraBagsPerPassenger-error" error={error} field="maxExtraBagsPerPassenger" />
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        Each extra bag can weigh as much as the cabin&apos;s free bags (set on each cabin).
      </p>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save extra-bag policy"}
        </Button>
      </div>
    </form>
  );
}
