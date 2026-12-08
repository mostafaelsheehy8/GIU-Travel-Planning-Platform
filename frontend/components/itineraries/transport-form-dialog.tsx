"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { FieldErrors, fieldMessages } from "@/components/shared/field-errors";
import { Spinner } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { formatDay } from "@/lib/itineraries/format";
import { MODE_LABELS } from "@/lib/itineraries/labels";
import { amountHint, parseAmount, toAmountText } from "@/lib/itineraries/money";
import {
  type ItineraryDay,
  TRANSPORT_MODES,
  type TransportCost,
  type TransportMode,
} from "@/lib/itineraries/types";
import { CityPicker } from "@/components/shared/place-picker";
import { MoneyField } from "./money-field";
import { SELECT_CLASS } from "./select-class";

/**
 * ITN-16: add an intercity transport cost to a day (mode, from-city, to-city,
 * amount, currency), or edit one when `cost` is given; an edit can move it to
 * another day. The backend checks the cities differ and exist.
 */
export function TransportFormDialog({
  itineraryId,
  day,
  days,
  cost,
  defaultFromCityId,
  defaultCurrency,
}: {
  itineraryId: string;
  /** The day it is added to. */
  day: Pick<ItineraryDay, "id" | "dayNumber" | "cityId">;
  /** Every day of the itinerary, for moving a cost to another day. */
  days: Pick<ItineraryDay, "id" | "dayNumber" | "date">[];
  cost?: TransportCost;
  /** Starting "from": the previous day's city, when it differs from this day's. */
  defaultFromCityId?: string;
  defaultCurrency: string;
}) {
  const router = useRouter();
  const editing = cost !== undefined;
  const [open, setOpen] = useState(false);
  const [dayId, setDayId] = useState(day.id);
  const [mode, setMode] = useState<TransportMode>("flight");
  const [fromCityId, setFromCityId] = useState("");
  const [toCityId, setToCityId] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    setError(null);
    setAmountError(null);
    const c = next ? cost : undefined;
    setDayId(c?.dayId ?? day.id);
    setMode(c?.mode ?? "flight");
    // Starting values only (team decision); the user can change both.
    setFromCityId(c?.fromCityId ?? defaultFromCityId ?? "");
    setToCityId(c?.toCityId ?? (defaultFromCityId ? day.cityId : ""));
    setAmount(c ? toAmountText(c.amount, c.currency) : "");
    setCurrency(c?.currency ?? defaultCurrency);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setAmountError(null);
    const minor = parseAmount(amount, currency);
    if (minor === null) {
      setAmountError(amountHint(currency));
      return;
    }
    setPending(true);
    try {
      const body = {
        dayId,
        mode,
        fromCityId,
        toCityId,
        amount: minor,
        currency,
      };
      if (editing) {
        await apiFetch(`/api/transport-costs/${cost.id}`, {
          method: "PATCH",
          json: body,
        });
        toast.success("Transport cost saved.");
      } else {
        await apiFetch(`/api/itineraries/${itineraryId}/transport-costs`, {
          method: "POST",
          json: body,
        });
        toast.success(`Transport cost added to day ${day.dayNumber}.`);
      }
      setPending(false);
      changeOpen(false);
      router.refresh();
    } catch (err) {
      setError(err);
      setPending(false);
    }
  }

  const moneyMessages = [
    ...(fieldMessages(error, "amount") ?? []),
    ...(fieldMessages(error, "currency") ?? []),
    ...(amountError ? [amountError] : []),
  ];

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        className={
          editing
            ? buttonVariants({ variant: "ghost", size: "icon-sm" })
            : buttonVariants({ variant: "outline", size: "sm" })
        }
        aria-label={editing ? `Edit ${MODE_LABELS[cost.mode]} cost` : undefined}
      >
        {editing ? (
          <Pencil aria-hidden />
        ) : (
          <>
            <Plus aria-hidden />
            Add transport
          </>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? "Edit transport cost"
              : `Add transport to day ${day.dayNumber}`}
          </DialogTitle>
          <DialogDescription>
            A trip between two cities. It counts as intercity transport.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

          {editing && (
            <div className="grid gap-2">
              <Label htmlFor="transport-day">Day</Label>
              <select
                id="transport-day"
                value={dayId}
                onChange={(e) => setDayId(e.target.value)}
                aria-invalid={!!fieldMessages(error, "dayId")}
                aria-describedby="transport-day-error"
                className={SELECT_CLASS}
              >
                {days.map((d) => (
                  <option key={d.id} value={d.id}>
                    Day {d.dayNumber} · {formatDay(d.date)}
                  </option>
                ))}
              </select>
              <FieldErrors
                id="transport-day-error"
                error={error}
                field="dayId"
              />
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="transport-mode">Mode</Label>
            <select
              id="transport-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as TransportMode)}
              aria-invalid={!!fieldMessages(error, "mode")}
              aria-describedby="transport-mode-error"
              className={SELECT_CLASS}
            >
              {TRANSPORT_MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_LABELS[m]}
                </option>
              ))}
            </select>
            <FieldErrors id="transport-mode-error" error={error} field="mode" />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <CityPicker
                id="transport-from"
                label="From"
                value={fromCityId ? { cityId: fromCityId } : null}
                onChange={(city) => setFromCityId(city?.cityId ?? "")}
                invalid={!!fieldMessages(error, "fromCityId")}
                describedBy="transport-from-error"
              />
              <FieldErrors
                id="transport-from-error"
                error={error}
                field="fromCityId"
              />
            </div>
            <div className="grid content-start gap-2">
              <CityPicker
                id="transport-to"
                label="To"
                value={toCityId ? { cityId: toCityId } : null}
                onChange={(city) => setToCityId(city?.cityId ?? "")}
                invalid={!!fieldMessages(error, "toCityId")}
                describedBy="transport-to-error"
              />
              <FieldErrors
                id="transport-to-error"
                error={error}
                field="toCityId"
              />
            </div>
          </div>

          <MoneyField
            id="transport-amount"
            label="Amount"
            amount={amount}
            onAmountChange={setAmount}
            currency={currency}
            onCurrencyChange={setCurrency}
            messages={moneyMessages}
          />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => changeOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <Spinner label="Saving…" className="text-primary-foreground" />
              ) : editing ? (
                "Save"
              ) : (
                "Add transport"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
