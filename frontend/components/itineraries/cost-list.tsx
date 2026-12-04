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
import { CostRow, transportRoute } from "./itinerary-parts";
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
  const entryForm = {
    itineraryId,
    dayId: day.id,
    dayNumber: day.dayNumber,
    currencies,
    defaultCurrency,
  };
  const transportForm = {
    itineraryId,
    day,
    days,
    cities,
    countries,
    preferredCountryCodes,
    defaultFromCityId:
      previousCityId && previousCityId !== day.cityId
        ? previousCityId
        : undefined,
    currencies,
    defaultCurrency,
  };

  async function remove(path: string, message: string) {
    await apiFetch(path, { method: "DELETE" });
    toast.success(message);
    router.refresh();
  }

  const hasCosts =
    day.budgetEntries.length > 0 || day.transportCosts.length > 0;
  return (
    <div className="grid gap-2">
      {hasCosts && (
        <ul
          className="grid divide-y rounded-lg border text-sm"
          aria-label={`Costs of day ${day.dayNumber}`}
        >
          {day.budgetEntries.map((entry) => (
            <CostRow
              key={entry.id}
              cost={{ kind: "entry", entry }}
              cityName={cityName}
              actions={
                <>
                  <BudgetEntryFormDialog {...entryForm} entry={entry} />
                  <ConfirmDialog
                    trigger={
                      <>
                        <Trash2 aria-hidden />
                        <span className="sr-only">
                          Delete {CATEGORY_LABELS[entry.category]} cost
                        </span>
                      </>
                    }
                    triggerClassName={DELETE_CLASS}
                    title={`Delete this ${CATEGORY_LABELS[entry.category].toLowerCase()} cost?`}
                    description={`${formatItineraryMoney(entry.amount, entry.currency)} on day ${day.dayNumber}. This cannot be undone.`}
                    confirmLabel="Delete cost"
                    pendingLabel="Deleting…"
                    cancelLabel="Keep it"
                    onConfirm={() =>
                      remove(
                        `/api/budgets/${entry.id}`,
                        "Budget entry deleted.",
                      )
                    }
                  />
                </>
              }
            />
          ))}
          {day.transportCosts.map((cost) => {
            const route = transportRoute(cost, cityName);
            return (
              <CostRow
                key={cost.id}
                cost={{ kind: "transport", transport: cost }}
                cityName={cityName}
                actions={
                  <>
                    <TransportFormDialog {...transportForm} cost={cost} />
                    <ConfirmDialog
                      trigger={
                        <>
                          <Trash2 aria-hidden />
                          <span className="sr-only">
                            Delete {MODE_LABELS[cost.mode]} cost
                          </span>
                        </>
                      }
                      triggerClassName={DELETE_CLASS}
                      title="Delete this transport cost?"
                      description={`${MODE_LABELS[cost.mode]} ${route}, ${formatItineraryMoney(cost.amount, cost.currency)}. This cannot be undone.`}
                      confirmLabel="Delete cost"
                      pendingLabel="Deleting…"
                      cancelLabel="Keep it"
                      onConfirm={() =>
                        remove(
                          `/api/transport-costs/${cost.id}`,
                          "Transport cost deleted.",
                        )
                      }
                    />
                  </>
                }
              />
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
