"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { HotelPolicy } from "@/lib/hotels/types";

/** A tier row as typed; numbers are converted only when sent. */
interface TierRow {
  key: number;
  daysBefore: string;
  refundPercent: string;
}

let nextKey = 0;
const row = (daysBefore = "", refundPercent = ""): TierRow => ({ key: nextKey++, daysBefore, refundPercent });

/** "" is sent as null so the API reports the field, instead of 0 being saved. */
const toNumber = (value: string): number | null => (value.trim() === "" ? null : Number(value));

/**
 * HTL-09, HTL-10: check-in/out times and cancellation tiers.
 * `PUT /api/hotels/:id/policies` replaces the whole policy. The API checks
 * every rule (HH:mm times, whole-day thresholds >= 0, unique thresholds,
 * refund 0 to 100) and its messages show next to each input.
 */
export function HotelPolicyForm({ hotelId, policy }: { hotelId: string; policy: HotelPolicy }) {
  const router = useRouter();
  const [checkInTime, setCheckInTime] = useState(policy.checkInTime ?? "");
  const [checkOutTime, setCheckOutTime] = useState(policy.checkOutTime ?? "");
  const [tiers, setTiers] = useState<TierRow[]>(() =>
    [...policy.cancellationTiers]
      .sort((a, b) => b.daysBefore - a.daysBefore)
      .map((t) => row(String(t.daysBefore), String(t.refundPercent))),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function updateTier(key: number, patch: Partial<TierRow>) {
    setTiers((list) => list.map((t) => (t.key === key ? { ...t, ...patch } : t)));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await apiFetch(`/api/hotels/${hotelId}/policies`, {
        method: "PUT",
        json: {
          checkInTime,
          checkOutTime,
          cancellationTiers: tiers.map((t) => ({
            daysBefore: toNumber(t.daysBefore),
            refundPercent: toNumber(t.refundPercent),
          })),
        },
      });
      toast.success("Policies saved. New reservations use them; existing ones keep theirs.");
      router.refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const invalid = (field: string) => !!fieldMessages(error, field) || undefined;

  return (
    <form onSubmit={onSubmit} className="grid gap-6" noValidate>
      <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-medium">Check-in and check-out (HTL-09)</legend>
        <div className="grid gap-2">
          <Label htmlFor="checkInTime">Check-in from</Label>
          <Input
            id="checkInTime"
            type="time"
            value={checkInTime}
            onChange={(e) => setCheckInTime(e.target.value)}
            aria-invalid={invalid("checkInTime")}
            aria-describedby="checkInTime-error"
            className="w-fit"
          />
          <FieldErrors id="checkInTime-error" error={error} field="checkInTime" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="checkOutTime">Check-out by</Label>
          <Input
            id="checkOutTime"
            type="time"
            value={checkOutTime}
            onChange={(e) => setCheckOutTime(e.target.value)}
            aria-invalid={invalid("checkOutTime")}
            aria-describedby="checkOutTime-error"
            className="w-fit"
          />
          <FieldErrors id="checkOutTime-error" error={error} field="checkOutTime" />
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">Hotel local time, 24-hour.</p>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-base font-medium">Cancellation tiers (HTL-10)</legend>
        <p className="text-sm text-muted-foreground">
          A guest who cancels gets the refund of the tier with the highest number of days that is not more
          than the days left before check-in. If no tier applies, there is no refund. Each number of days
          can be used once.
        </p>

        {tiers.length === 0 ? (
          <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
            No tiers: cancelled reservations get no refund.
          </p>
        ) : (
          <ul className="grid gap-3">
            {tiers.map((tier, index) => {
              const base = `cancellationTiers.${index}`;
              return (
                <li key={tier.key} className="grid gap-2 rounded-md border p-3">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="grid gap-1">
                      <Label htmlFor={`${base}.daysBefore`}>Days before check-in (at least)</Label>
                      <Input
                        id={`${base}.daysBefore`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={tier.daysBefore}
                        onChange={(e) => updateTier(tier.key, { daysBefore: e.target.value })}
                        aria-invalid={invalid(`${base}.daysBefore`)}
                        aria-describedby={`${base}.daysBefore-error`}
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
                        onChange={(e) => updateTier(tier.key, { refundPercent: e.target.value })}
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
                      onClick={() => setTiers((list) => list.filter((t) => t.key !== tier.key))}
                    >
                      <Trash2 aria-hidden />
                      Remove
                    </Button>
                  </div>
                  <FieldErrors id={`${base}.daysBefore-error`} error={error} field={`${base}.daysBefore`} />
                  <FieldErrors id={`${base}.refundPercent-error`} error={error} field={`${base}.refundPercent`} />
                </li>
              );
            })}
          </ul>
        )}
        <FieldErrors id="cancellationTiers-error" error={error} field="cancellationTiers" />

        <Button type="button" variant="outline" className="w-fit" onClick={() => setTiers((list) => [...list, row()])}>
          <Plus aria-hidden />
          Add tier
        </Button>
      </fieldset>

      <p className="text-sm text-muted-foreground">
        Saving replaces the whole policy. Existing reservations keep the policy they were made under.
      </p>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save policies"}
        </Button>
      </div>
    </form>
  );
}
