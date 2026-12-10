"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { addDays, formatDay, nightCount, todayInCairo } from "@/lib/hotels/dates";

export interface NightRange {
  startDate: string;
  endDate: string;
}

/**
 * A "first night / check-out day" pair of date inputs with one action:
 * add bookable dates, remove bookable dates, or block dates (HTL-04 to
 * HTL-06). With `confirm`, the action asks first (GEN-03).
 *
 * Field errors from the API (startDate, endDate) show under the inputs; any
 * other refusal, such as a 409 for an overlap or a reservation, shows in the
 * confirmation dialog, or above the inputs when there is no dialog.
 */
export function DateRangeAction({
  idPrefix,
  submitLabel,
  maxNights,
  confirm,
  onSubmit,
}: {
  /** Makes the input ids unique when several forms are on one page. */
  idPrefix: string;
  submitLabel: string;
  /** The most nights the API accepts for this action, e.g. 365 for a block (audit #13). */
  maxNights?: number;
  confirm?: {
    title: string;
    description: (range: NightRange) => React.ReactNode;
    confirmLabel: string;
  };
  /** Sends the request; throws ApiError when the API refuses. */
  onSubmit: (range: NightRange) => Promise<void>;
}) {
  const today = todayInCairo();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [missing, setMissing] = useState<{ startDate?: string[]; endDate?: string[] }>({});
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const range = { startDate, endDate };

  /** Runs the request. Field errors go under the inputs; other errors are rethrown. */
  async function run(): Promise<void> {
    try {
      await onSubmit(range);
      setStartDate("");
      setEndDate("");
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.details.length > 0) {
        setError(err);
        return;
      }
      throw err;
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A quick check before the confirmation; the API checks the same rules.
    const tooLong =
      maxNights !== undefined && startDate && endDate > startDate && nightCount(startDate, endDate) > maxNights;
    const empty = {
      ...(startDate ? {} : { startDate: ["Choose the first night."] }),
      ...(endDate ? {} : { endDate: ["Choose the check-out day."] }),
      ...(tooLong ? { endDate: [`At most ${maxNights} nights. Add several for a longer period.`] } : {}),
    };
    setMissing(empty);
    setError(null);
    if (Object.keys(empty).length > 0) return;
    if (confirm) {
      setConfirming(true);
      return;
    }
    setPending(true);
    try {
      await run();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const messages = (field: "startDate" | "endDate") => missing[field] ?? fieldMessages(error, field);
  const otherError = error instanceof ApiError && error.details.length > 0 ? null : error;
  const nights = startDate && endDate && endDate > startDate ? nightCount(startDate, endDate) : 0;

  return (
    <form onSubmit={submit} className="grid gap-3" noValidate>
      {otherError ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {errorMessage(otherError)}
        </p>
      ) : null}
      <div className="flex flex-wrap items-start gap-3">
        <div className="grid gap-1">
          <Label htmlFor={`${idPrefix}-start`}>First night</Label>
          <Input
            id={`${idPrefix}-start`}
            type="date"
            min={today}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-invalid={!!messages("startDate") || undefined}
            aria-describedby={`${idPrefix}-start-error`}
            className="w-44"
          />
          <FieldErrors id={`${idPrefix}-start-error`} messages={messages("startDate")} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`${idPrefix}-end`}>Check-out day</Label>
          <Input
            id={`${idPrefix}-end`}
            type="date"
            min={startDate ? addDays(startDate, 1) : addDays(today, 1)}
            max={maxNights !== undefined && startDate ? addDays(startDate, maxNights) : undefined}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-invalid={!!messages("endDate") || undefined}
            aria-describedby={`${idPrefix}-end-help ${idPrefix}-end-error`}
            className="w-44"
          />
          <p id={`${idPrefix}-end-help`} className="text-xs text-muted-foreground">
            Not included: the last night is the day before.
            {maxNights !== undefined && ` At most ${maxNights} nights.`}
          </p>
          <FieldErrors id={`${idPrefix}-end-error`} messages={messages("endDate")} />
        </div>
        <Button type="submit" variant="outline" className="mt-6" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
      {nights > 0 && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {nights} night{nights === 1 ? "" : "s"}: {formatDay(startDate)} to {formatDay(addDays(endDate, -1))}.
        </p>
      )}
      {confirm && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={confirm.title}
          description={nights > 0 ? confirm.description(range) : null}
          confirmLabel={confirm.confirmLabel}
          cancelLabel="Go back"
          onConfirm={run}
        />
      )}
    </form>
  );
}
