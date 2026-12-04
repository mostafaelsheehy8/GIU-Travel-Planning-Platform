"use client";

import { useState } from "react";
import { Spinner } from "@/components/shared/feedback";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { BudgetSummary, City, PublicItineraryDetail } from "@/lib/itineraries/types";
import { cn } from "@/lib/utils";
import { BudgetSummarySection } from "./budget-summary-section";
import { SELECT_CLASS } from "./money-field";

/**
 * ITN-21, ITN-18: the public page's budget. The page is ISR, so it arrives in
 * the guest default (USD); choosing another currency loads the totals again
 * in the browser, so the cached page stays the same for everyone.
 */
export function PublicBudget({
  itineraryId,
  initial,
  cities,
  currencies,
}: {
  itineraryId: string;
  initial: BudgetSummary;
  cities: City[];
  currencies: string[];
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="public-budget-heading" className="text-lg font-semibold tracking-tight">
          Budget
        </h2>
        {summary.totals.length > 0 && (
          <div className="flex items-center gap-2">
            <Label htmlFor="public-currency" className="text-sm font-normal text-muted-foreground">
              Show in
            </Label>
            <select
              id="public-currency"
              value={current}
              disabled={pending}
              onChange={(e) => void show(e.target.value)}
              className={cn(SELECT_CLASS)}
            >
              {(currencies.includes(current) ? currencies : [current, ...currencies]).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            {pending && <Spinner label="Converting…" />}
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
