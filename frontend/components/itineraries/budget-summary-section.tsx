import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/format";
import { Wallet } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import {
  dayCountLabel,
  dayRange,
  formatCalendarDate,
  formatDay,
} from "@/lib/itineraries/format";
import type {
  BudgetSummary,
  CategoryTotals,
  City,
} from "@/lib/itineraries/types";

const CATEGORY_ROWS: { key: keyof CategoryTotals; label: string }[] = [
  { key: "accommodation", label: "Accommodation" },
  { key: "food", label: "Food" },
  { key: "activities", label: "Activities" },
  { key: "inCityTransport", label: "In-city transport" },
  { key: "intercityTransport", label: "Intercity transport" },
];

/** "EGP 300.00 + USD 250.00": the costs as entered, one per currency. */
function asEntered(totals: { currency: string; total: number }[]): string {
  return totals.map((t) => formatMoney(t.total, t.currency)).join(" + ");
}

/**
 * ITN-18 (with ITN-14 and ITN-09): the budget in one display currency, by
 * category, by city group and by day, with the amounts as entered and the
 * date of the exchange rates used. Everything is computed by the backend.
 */
export function BudgetSummarySection({
  summary,
  cities,
  readOnly = false,
}: {
  summary: BudgetSummary;
  cities: City[];
  /** The public page (ITN-21): readers cannot add costs. */
  readOnly?: boolean;
}) {
  const cityName = new Map(cities.map((c) => [c.cityId, c.name]));
  const converted = summary.converted;

  if (summary.totals.length === 0) {
    return (
      <EmptyState
        icon={Wallet}
        title="No costs yet"
        description={
          readOnly
            ? "The author has not added any costs."
            : "Add budget entries, transport or activity costs to the days, and the totals appear here."
        }
      />
    );
  }

  // Only the public view answers without rates (team decision): show the totals as entered.
  if (!converted) {
    return (
      <section
        aria-label="Total"
        className="grid gap-1 rounded-xl border bg-card p-5"
      >
        <p className="text-sm text-muted-foreground">Total budget</p>
        <p className="text-xl font-semibold tracking-tight tabular-nums">
          {asEntered(summary.totals)}
        </p>
        <p className="text-sm text-muted-foreground">
          Exchange rates are unavailable right now, so the totals are shown in
          the currencies they were entered in.
        </p>
      </section>
    );
  }

  const money = (amount: number) => formatMoney(amount, converted.currency);
  const needsAsEntered = (totals: { currency: string }[]) =>
    totals.length > 1 ||
    (totals[0] && totals[0].currency !== converted.currency);

  return (
    <div className="grid gap-6">
      <section
        aria-label="Total"
        className="grid gap-1 rounded-xl border bg-card p-5"
      >
        <p className="text-sm text-muted-foreground">Total budget</p>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">
          {money(converted.total)}
        </p>
        <p className="text-sm text-muted-foreground">
          {converted.rateDate
            ? `Converted with the exchange rates of ${formatCalendarDate(converted.rateDate)}.`
            : `Every cost is in ${converted.currency}, so nothing was converted.`}
        </p>
        {needsAsEntered(summary.totals) && (
          <p className="text-sm text-muted-foreground">
            As entered: {asEntered(summary.totals)}
          </p>
        )}
      </section>

      <section aria-labelledby="by-category" className="grid gap-2">
        <h3 id="by-category" className="text-sm font-medium">
          By category
        </h3>
        <dl className="grid divide-y rounded-xl border text-sm">
          {CATEGORY_ROWS.map(({ key, label }) => (
            <div key={key} className="flex justify-between gap-3 px-4 py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd
                className={cn(
                  "tabular-nums",
                  !converted.byCategory[key] && "text-muted-foreground",
                )}
              >
                {money(converted.byCategory[key])}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="by-city" className="grid gap-2">
        <h3 id="by-city" className="text-sm font-medium">
          By city
        </h3>
        <ul className="grid divide-y rounded-xl border text-sm">
          {summary.groups.map((group) => (
            <li
              key={group.groupNumber}
              className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-4 py-2"
            >
              <span>
                <span className="font-medium">
                  {cityName.get(group.cityId) ?? group.cityId}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {dayRange(group.firstDayNumber, group.lastDayNumber)} ·{" "}
                  {dayCountLabel(group.dayCount)}
                </span>
              </span>
              <span className="text-right tabular-nums">
                <span className={cn(!group.converted?.total && "text-muted-foreground")}>
                  {money(group.converted?.total ?? 0)}
                </span>
                {needsAsEntered(group.totals) && (
                  <span className="block text-xs text-muted-foreground">
                    {asEntered(group.totals)}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="by-day" className="grid gap-2">
        <h3 id="by-day" className="text-sm font-medium">
          By day
        </h3>
        <ul className="grid divide-y rounded-xl border text-sm">
          {summary.days.map((day) => (
            <li
              key={day.dayId}
              className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-4 py-2"
            >
              <span>
                <span className="font-medium">Day {day.dayNumber}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {formatDay(day.date)} ·{" "}
                  {cityName.get(day.cityId) ?? day.cityId}
                </span>
              </span>
              <span className="text-right tabular-nums">
                <span className={cn(!day.converted?.total && "text-muted-foreground")}>
                  {money(day.converted?.total ?? 0)}
                </span>
                {needsAsEntered(day.totals) && (
                  <span className="block text-xs text-muted-foreground">
                    {asEntered(day.totals)}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
