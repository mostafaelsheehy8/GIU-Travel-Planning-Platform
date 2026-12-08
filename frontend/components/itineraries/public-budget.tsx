"use client";

import { useState } from "react";
import { CurrencyPicker } from "@/components/shared/currency-picker";
import { Spinner } from "@/components/shared/feedback";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type {
  BudgetSummary,
  City,
  PublicItineraryDetail,
} from "@/lib/itineraries/types";
import { BudgetSummarySection } from "./budget-summary-section";

/**
 * ITN-21, ITN-18: the public page's budget. The page is ISR, so it arrives in
 * the guest default (USD); choosing another currency loads the totals again
 * in the browser, so the cached page stays the same for everyone.
 */
export function PublicBudget({
  itineraryId,
  initial,
  cities,
}: {
  itineraryId: string;
  initial: BudgetSummary;
  cities: City[];
}) {
  const [summary, setSummary] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = summary.converted?.currency ?? "USD";

  async function show(currency: string) {
    setPending(true);
    setError(null);
    try {
      const detail = await apiFetch<PublicItineraryDetail>(
        `/api/itineraries/public/${itineraryId}?currency=${encodeURIComponent(currency)}`,
      );
      setSummary(detail.budget);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="public-budget-heading" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2
          id="public-budget-heading"
          className="text-lg font-semibold tracking-tight"
        >
          Budget
        </h2>
        {summary.totals.length > 0 && (
          <div className="flex items-end gap-2">
            <CurrencyPicker
              id="public-currency"
              label="Show in"
              value={current}
              disabled={pending}
              className="w-52"
              onChange={(code) => code && void show(code)}
            />
            {pending && <Spinner label="Converting…" className="pb-1.5" />}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <BudgetSummarySection summary={summary} cities={cities} readOnly />
    </section>
  );
}
