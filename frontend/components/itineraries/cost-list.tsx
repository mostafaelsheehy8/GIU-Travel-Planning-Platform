"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { CATEGORY_LABELS, MODE_LABELS } from "@/lib/itineraries/labels";
import { formatItineraryMoney } from "@/lib/itineraries/money";
import type { City, Country, ItineraryDay } from "@/lib/itineraries/types";
import { BudgetEntryFormDialog } from "./budget-entry-form-dialog";
import { TransportFormDialog } from "./transport-form-dialog";

const DELETE_CLASS =
  buttonVariants({ variant: "ghost", size: "icon-sm" }) +
  " bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive";

/**
 * A day's costs: budget entries (ITN-14) and transport costs (ITN-16), each
 * with edit and delete after confirmation. Totals are in the budget summary.
 */
export function CostList({
  itineraryId,
  day,
  days,
  previousCityId,
  cities,
  countries,
  preferredCountryCodes,
  currencies,
  defaultCurrency,
}: {
  itineraryId: string;
  day: ItineraryDay;
  days: Pick<ItineraryDay, "id" | "dayNumber" | "date">[];
  /** The day before's city, for the transport form's starting "from". */
  previousCityId?: string;
  cities: City[];
  countries: Country[];
  preferredCountryCodes: string[];
  currencies: string[];
  defaultCurrency: string;
}) {
  const router = useRouter();
  const cityName = new Map(cities.map((c) => [c.cityId, c.name]));
  const entryForm = { itineraryId, dayId: day.id, dayNumber: day.dayNumber, currencies, defaultCurrency };
  const transportForm = {
    itineraryId,
    day,
    days,
    cities,
    countries,
    preferredCountryCodes,
    defaultFromCityId: previousCityId && previousCityId !== day.cityId ? previousCityId : undefined,
    currencies,
    defaultCurrency,
  };

  async function remove(path: string, message: string) {
    await apiFetch(path, { method: "DELETE" });
    toast.success(message);
    router.refresh();
  }

  const hasCosts = day.budgetEntries.length > 0 || day.transportCosts.length > 0;
  return (
    <div className="grid gap-2">
      {hasCosts && (
        <ul className="grid divide-y rounded-lg border text-sm" aria-label={`Costs of day ${day.dayNumber}`}>
          {day.budgetEntries.map((entry) => (
            <li key={entry.id} className="flex items-center justify-between gap-2 py-1 pr-1 pl-3">
              <span>{CATEGORY_LABELS[entry.category]}</span>
              <span className="flex items-center gap-1">
                <span className="mr-1 tabular-nums">{formatItineraryMoney(entry.amount, entry.currency)}</span>
                <BudgetEntryFormDialog {...entryForm} entry={entry} />
                <ConfirmDialog
                  trigger={
                    <>
                      <Trash2 aria-hidden />
                      <span className="sr-only">Delete {CATEGORY_LABELS[entry.category]} cost</span>
                    </>
                  }
                  triggerClassName={DELETE_CLASS}
                  title={`Delete this ${CATEGORY_LABELS[entry.category].toLowerCase()} cost?`}
                  description={`${formatItineraryMoney(entry.amount, entry.currency)} on day ${day.dayNumber}. This cannot be undone.`}
                  confirmLabel="Delete cost"
                  pendingLabel="Deleting…"
                  cancelLabel="Keep it"
                  onConfirm={() => remove(`/api/budgets/${entry.id}`, "Budget entry deleted.")}
                />
              </span>
            </li>
          ))}
          {day.transportCosts.map((cost) => {
            const route = `${cityName.get(cost.fromCityId) ?? cost.fromCityId} → ${cityName.get(cost.toCityId) ?? cost.toCityId}`;
            return (
              <li key={cost.id} className="flex items-center justify-between gap-2 py-1 pr-1 pl-3">
                <span className="min-w-0">
                  {MODE_LABELS[cost.mode]} <span className="text-muted-foreground">{route}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span className="mr-1 tabular-nums">{formatItineraryMoney(cost.amount, cost.currency)}</span>
                  <TransportFormDialog {...transportForm} cost={cost} />
                  <ConfirmDialog
                    trigger={
                      <>
                        <Trash2 aria-hidden />
                        <span className="sr-only">Delete {MODE_LABELS[cost.mode]} cost</span>
                      </>
                    }
                    triggerClassName={DELETE_CLASS}
                    title="Delete this transport cost?"
                    description={`${MODE_LABELS[cost.mode]} ${route}, ${formatItineraryMoney(cost.amount, cost.currency)}. This cannot be undone.`}
                    confirmLabel="Delete cost"
                    pendingLabel="Deleting…"
                    cancelLabel="Keep it"
                    onConfirm={() => remove(`/api/transport-costs/${cost.id}`, "Transport cost deleted.")}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <BudgetEntryFormDialog {...entryForm} />
        <TransportFormDialog {...transportForm} />
      </div>
    </div>
  );
}
