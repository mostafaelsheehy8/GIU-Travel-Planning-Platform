"use client";

import { Plus, Trash2 } from "lucide-react";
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
import type { Airline, CancellationTier } from "@/lib/flights/types";

/** A tier row as typed; numbers are converted only when sent. */
interface TierRow {
  key: number;
  days: string;
  refundPercent: string;
}

let nextKey = 0;
const row = (days = "", refundPercent = ""): TierRow => ({ key: nextKey++, days, refundPercent });

/** "" is sent as null so the API reports the field, instead of 0 being saved. */
const toNumber = (value: string): number | null => (value.trim() === "" ? null : Number(value));

/**
 * FLT-09: the airline's cancellation tiers,
 * `PUT /api/airlines/:id/cancellation-policy` with `{ tiers }`, which
 * replaces all of them. The API checks every rule (whole days from 0, each
 * number of days once, refund 0 to 100); its messages show next to each row
 * (`tiers.<index>.<field>`) or under the list (`tiers`). An empty list is
 * allowed and means no refund.
 */
export function CancellationTiersForm({ airlineId, tiers }: { airlineId: string; tiers: CancellationTier[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<TierRow[]>(() =>
    [...tiers]
      .sort((a, b) => b.daysBeforeDeparture - a.daysBeforeDeparture)
      .map((t) => row(String(t.daysBeforeDeparture), String(t.refundPercent))),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);

  function updateRow(key: number, patch: Partial<TierRow>) {
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      await apiFetch<Airline>(`/api/airlines/${airlineId}/cancellation-policy`, {
        method: "PUT",
        json: {
          tiers: rows.map((r) => ({
            daysBeforeDeparture: toNumber(r.days),
            refundPercent: toNumber(r.refundPercent),
          })),
        },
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
      {saved && <SuccessMessage>Cancellation policy saved. New bookings use it.</SuccessMessage>}
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

      <p className="text-sm text-muted-foreground">
        A passenger who cancels gets the refund of the tier with the highest number of days that is not more
        than the days left before departure. If no tier applies, there is no refund. Each number of days can be
        used once.
      </p>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
          No tiers: cancelled bookings get no refund.
        </p>
      ) : (
        <ul className="grid gap-3" aria-label="Cancellation tiers">
          {rows.map((tier, index) => {
            const base = `tiers.${index}`;
            return (
              <li key={tier.key} className="grid gap-2 rounded-md border p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="grid gap-1">
                    <Label htmlFor={`${base}.daysBeforeDeparture`}>Days before departure (at least)</Label>
                    <Input
                      id={`${base}.daysBeforeDeparture`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      value={tier.days}
                      onChange={(e) => updateRow(tier.key, { days: e.target.value })}
                      aria-invalid={invalid(`${base}.daysBeforeDeparture`)}
                      aria-describedby={`${base}.daysBeforeDeparture-error`}
                      className="w-32"
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor={`${base}.refundPercent`}>Refund (%)</Label>
                    <Input
                      id={`${base}.refundPercent`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={100}
                      step="any"
                      value={tier.refundPercent}
                      onChange={(e) => updateRow(tier.key, { refundPercent: e.target.value })}
                      aria-invalid={invalid(`${base}.refundPercent`)}
                      aria-describedby={`${base}.refundPercent-error`}
                      className="w-32"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove tier ${index + 1}`}
                    onClick={() => setRows((list) => list.filter((r) => r.key !== tier.key))}
                  >
                    <Trash2 aria-hidden />
                    Remove
                  </Button>
                </div>
                <FieldErrors
                  id={`${base}.daysBeforeDeparture-error`}
                  error={error}
                  field={`${base}.daysBeforeDeparture`}
                />
                <FieldErrors id={`${base}.refundPercent-error`} error={error} field={`${base}.refundPercent`} />
              </li>
            );
          })}
        </ul>
      )}
      <FieldErrors id="tiers-error" error={error} field="tiers" />

      <Button type="button" variant="outline" className="w-fit" onClick={() => setRows((list) => [...list, row()])}>
        <Plus aria-hidden />
        Add tier
      </Button>

      <p className="text-sm text-muted-foreground">
        Saving replaces all tiers. Removing a row takes effect only when you save.
      </p>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save cancellation policy"}
        </Button>
      </div>
    </form>
  );
}
