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
import { CATEGORY_LABELS } from "@/lib/itineraries/labels";
import { amountHint, parseAmount, toAmountText } from "@/lib/itineraries/money";
import {
  BUDGET_CATEGORIES,
  type BudgetCategory,
  type BudgetEntry,
} from "@/lib/itineraries/types";
import { MoneyField } from "./money-field";
import { SELECT_CLASS } from "./select-class";

/**
 * ITN-14: add a budget entry to a day (a category, an amount, a currency), or
 * edit one when `entry` is given. The day of an entry cannot change (team
 * decision); delete it and add it to the other day instead.
 */
export function BudgetEntryFormDialog({
  itineraryId,
  dayId,
  dayNumber,
  entry,
  defaultCurrency,
}: {
  itineraryId: string;
  dayId: string;
  dayNumber: number;
  entry?: BudgetEntry;
  defaultCurrency: string;
}) {
  const router = useRouter();
  const editing = entry !== undefined;
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<BudgetCategory>("food");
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
    const e = next ? entry : undefined;
    setCategory(e?.category ?? "food");
    setAmount(e ? toAmountText(e.amount, e.currency) : "");
    setCurrency(e?.currency ?? defaultCurrency);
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
      const body = { category, amount: minor, currency };
      if (editing) {
        await apiFetch(`/api/budgets/${entry.id}`, {
          method: "PATCH",
          json: body,
        });
        toast.success("Budget entry saved.");
      } else {
        await apiFetch(
          `/api/itineraries/${itineraryId}/days/${dayId}/budgets`,
          { method: "POST", json: body },
        );
        toast.success(`Budget entry added to day ${dayNumber}.`);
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
        aria-label={
          editing ? `Edit ${CATEGORY_LABELS[entry.category]} cost` : undefined
        }
      >
        {editing ? (
          <Pencil aria-hidden />
        ) : (
          <>
            <Plus aria-hidden />
            Add budget entry
          </>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? "Edit budget entry"
              : `Add a budget entry to day ${dayNumber}`}
          </DialogTitle>
          <DialogDescription>
            Food, accommodation, in-city transport or activities.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormAlert>{error ? errorMessage(error) : null}</FormAlert>

          <div className="grid gap-2">
            <Label htmlFor="budget-category">Category</Label>
            <select
              id="budget-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as BudgetCategory)}
              aria-invalid={!!fieldMessages(error, "category")}
              aria-describedby="budget-category-error"
              className={SELECT_CLASS}
            >
              {BUDGET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
            <FieldErrors
              id="budget-category-error"
              error={error}
              field="category"
            />
          </div>

          <MoneyField
            id="budget-amount"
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
                "Add entry"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
