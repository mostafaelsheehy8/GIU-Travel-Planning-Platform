import { CalendarDays, MapPin } from "lucide-react";
import { Suspense } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { dayCountLabel, dayRange, formatDay } from "@/lib/itineraries/format";
import type { City, Country, ItineraryDetail } from "@/lib/itineraries/types";
import { ActivityList } from "./activity-list";
import { CostList } from "./cost-list";
import { DayActions } from "./day-actions";
import { DayFormDialog } from "./day-form-dialog";

/** ITN-09: one group's subtotal, once the budget summary has arrived. */
async function GroupSubtotal({
  subtotals,
  groupNumber,
}: {
  subtotals: Promise<Map<number, string> | undefined>;
  groupNumber: number;
}) {
  const subtotal = (await subtotals)?.get(groupNumber);
  if (!subtotal) return null;
  return (
    <>
      <span aria-hidden>·</span>
      <span className="tabular-nums">{subtotal}</span>
    </>
  );
}

/**
 * ITN-05 to ITN-09: the days, grouped by city. Each group is consecutive
 * days in one city, as the backend computes it, with its day count and budget
 * subtotal (ITN-09). A Server Component; the buttons inside are Client
 * Components.
 */
export function DaysSection({
  itinerary,
  cities,
  countries,
  currencies,
  defaultCurrency,
  groupSubtotals,
}: {
  itinerary: ItineraryDetail;
  cities: City[];
  countries: Country[];
  currencies: string[];
  defaultCurrency: string;
  /**
   * ITN-09: each city group's budget subtotal, by group number, already
   * formatted. A promise, so the days do not wait for it; it gives undefined
   * when the summary could not load (e.g. no exchange rates).
   */
  groupSubtotals?: Promise<Map<number, string> | undefined>;
}) {
  const cityName = new Map(cities.map((c) => [c.cityId, c.name]));
  const days = new Map(itinerary.days.map((d) => [d.id, d]));
  const dayForm = { itineraryId: itinerary.id, cities, countries, preferredCountryCodes: itinerary.countryCodes };

  if (itinerary.days.length === 0) {
    return (
      <EmptyState
        icon={CalendarDays}
        title="No days yet"
        description="Add the first day and pick the city you will be in. Its date follows from the start date."
        action={<DayFormDialog {...dayForm} label="Add the first day" />}
      />
    );
  }

  return (
    <section aria-labelledby="days-heading" className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="days-heading" className="text-lg font-semibold tracking-tight">
          Days
        </h2>
        <DayFormDialog {...dayForm} />
      </div>

      <ol className="grid gap-5">
        {itinerary.groups.map((group) => (
          <li key={group.groupNumber} className="grid gap-2">
            <h3 className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
              <MapPin aria-hidden className="size-4" />
              <span className="font-medium text-foreground">{cityName.get(group.cityId) ?? group.cityId}</span>
              <span aria-hidden>·</span>
              <span>{dayRange(group.firstDayNumber, group.lastDayNumber)}</span>
              <span aria-hidden>·</span>
              <span>{dayCountLabel(group.dayCount)}</span>
              {groupSubtotals && (
                // The days show at once; the subtotal appears when the summary arrives.
                <Suspense fallback={null}>
                  <GroupSubtotal subtotals={groupSubtotals} groupNumber={group.groupNumber} />
                </Suspense>
              )}
            </h3>
            <ol className="grid gap-2">
              {group.dayIds.map((dayId) => {
                const day = days.get(dayId);
                if (!day) return null;
                return (
                  <li key={day.id} className="rounded-xl border bg-card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="grid gap-0.5">
                        <p className="font-medium">
                          Day {day.dayNumber}
                          <span className="ml-2 text-sm font-normal text-muted-foreground">{formatDay(day.date)}</span>
                        </p>
                        {day.notes && <p className="text-sm whitespace-pre-line text-muted-foreground">{day.notes}</p>}
                      </div>
                      <div className="flex items-center">
                        <DayFormDialog {...dayForm} day={day} />
                        <DayActions
                          itineraryId={itinerary.id}
                          dayId={day.id}
                          dayNumber={day.dayNumber}
                          dayCount={itinerary.dayCount}
                          activityCount={day.activities.length}
                        />
                      </div>
                    </div>
                    <div className="mt-3">
                      <ActivityList
                        itineraryId={itinerary.id}
                        day={day}
                        currencies={currencies}
                        defaultCurrency={defaultCurrency}
                      />
                    </div>
                    <div className="mt-4 grid gap-2 border-t pt-3">
                      <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Costs</h4>
                      <CostList
                        itineraryId={itinerary.id}
                        day={day}
                        days={itinerary.days}
                        previousCityId={itinerary.days[day.dayNumber - 2]?.cityId}
                        cities={cities}
                        countries={countries}
                        preferredCountryCodes={itinerary.countryCodes}
                        currencies={currencies}
                        defaultCurrency={defaultCurrency}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
    </section>
  );
}
