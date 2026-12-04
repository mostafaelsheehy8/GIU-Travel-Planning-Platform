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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { parseAmount, toAmountText } from "@/lib/itineraries/money";
import type { Activity } from "@/lib/itineraries/types";
import { cn } from "@/lib/utils";
import { ActivityImages } from "./activity-images";

/**
 * ITN-10: add an activity to a day (name, description, optional time,
 * optional cost), or edit one when `activity` is given; its images (ITN-12)
 * are managed here too. Amounts are typed as normal numbers ("12.50") and
 * sent in the currency's smallest unit, as the backend stores them.
 */
export function ActivityFormDialog({
  itineraryId,
  dayId,
  dayNumber,
  activity,
  currencies,
  defaultCurrency,
}: {
  itineraryId: string;
  dayId: string;
  dayNumber: number;
  activity?: Activity;
  /** Supported currency codes (GEN-12). */
  currencies: string[];
  /** The starting value of the currency field (decision: preferred, else the first country's). */
  defaultCurrency: string;
}) {
  const router = useRouter();
  const editing = activity !== undefined;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [time, setTime] = useState("");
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
    const a = next ? activity : undefined;
    setName(a?.name ?? "");
    setDescription(a?.description ?? "");
    setTime(a?.time ?? "");
    setAmount(a?.cost ? toAmountText(a.cost.amount, a.cost.currency) : "");
    setCurrency(a?.cost?.currency ?? defaultCurrency);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setAmountError(null);
    let cost: { amount: number; currency: string } | null = null;
    if (amount.trim()) {
      const minor = parseAmount(amount, currency);
      if (minor === null) {
        setAmountError(currency === "JPY" ? "Enter a whole number, for example 1500." : "Enter an amount like 12.50.");
        return;
      }
      cost = { amount: minor, currency };
    }
    setPending(true);
    try {
      if (editing) {
        // null clears the time or the cost.
        await apiFetch(`/api/activities/${activity.id}`, {
          method: "PATCH",
          json: { name, description, time: time || null, cost },
        });
        toast.success("Activity saved.");
      } else {
        await apiFetch(`/api/itineraries/${itineraryId}/days/${dayId}/activities`, {
          method: "POST",
          json: { name, description, ...(time && { time }), ...(cost && { cost }) },
        });
        toast.success(`Activity added to day ${dayNumber}.`);
      }
      setPending(false);
      changeOpen(false);
      router.refresh();
    } catch (err) {
      setError(err);
      setPending(false);
    }
  }

  const costMessages = [
    ...(fieldMessages(error, "cost") ?? []),
    ...(fieldMessages(error, "cost.amount") ?? []),
    ...(fieldMessages(error, "cost.currency") ?? []),
    ...(amountError ? [amountError] : []),
  ];

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        className={
          editing ? buttonVariants({ variant: "ghost", size: "icon-sm" }) : buttonVariants({ variant: "outline", size: "sm" })
        }
        aria-label={editing ? `Edit ${activity.name}` : undefined}
      >
        {editing ? (
          <Pencil aria-hidden />
        ) : (
          <>
            <Plus aria-hidden />
            Add activity
          </>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit activity" : `Add an activity to day ${dayNumber}`}</DialogTitle>
          <DialogDescription>
            {editing ? "Change the details, or add and remove images." : "You can add images after saving it."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

          <div className="grid gap-2">
            <Label htmlFor="activity-name">Name</Label>
            <Input
              id="activity-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Giza Pyramids"
              autoFocus
              aria-invalid={!!fieldMessages(error, "name")}
              aria-describedby="activity-name-error"
            />
            <FieldErrors id="activity-name-error" error={error} field="name" />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="activity-description">Description</Label>
            <Textarea
              id="activity-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Guided tour of the pyramids and the Sphinx"
              aria-invalid={!!fieldMessages(error, "description")}
              aria-describedby="activity-description-error"
            />
            <FieldErrors id="activity-description-error" error={error} field="description" />
          </div>

          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <div className="grid content-start gap-2">
              <Label htmlFor="activity-time">
                Time <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="activity-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                aria-invalid={!!fieldMessages(error, "time")}
                aria-describedby="activity-time-error"
              />
              <FieldErrors id="activity-time-error" error={error} field="time" />
            </div>

            <div className="grid content-start gap-2">
              <Label htmlFor="activity-amount">
                Cost <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <div className="flex gap-2">
                <Input
                  id="activity-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={currency === "JPY" ? "1500" : "12.50"}
                  aria-invalid={costMessages.length > 0}
                  aria-describedby="activity-cost-error"
                />
                <select
                  aria-label="Currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className={cn(
                    "h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  {(currencies.includes(currency) ? currencies : [currency, ...currencies]).map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>
              <FieldErrors id="activity-cost-error" messages={costMessages.length > 0 ? costMessages : undefined} />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <Spinner label="Saving…" className="text-primary-foreground" />
              ) : editing ? (
                "Save activity"
              ) : (
                "Add activity"
              )}
            </Button>
          </DialogFooter>
        </form>

        {editing && <ActivityImages activity={activity} />}
      </DialogContent>
    </Dialog>
  );
}
