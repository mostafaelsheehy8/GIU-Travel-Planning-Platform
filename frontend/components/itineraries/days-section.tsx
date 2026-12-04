import { CalendarDays, MapPin } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { dayCountLabel, dayRange, formatDay } from "@/lib/itineraries/format";
import type { City, Country, ItineraryDetail } from "@/lib/itineraries/types";
import { ActivityList } from "./activity-list";
import { DayActions } from "./day-actions";
import { DayFormDialog } from "./day-form-dialog";

/**
 * ITN-05 to ITN-09: the days, grouped by city. Each group is consecutive
 * days in one city, as the backend computes it (ITN-09); its budget subtotal
 * comes with the budget. A Server Component; the buttons inside are Client
 * Components.
 */
export function DaysSection({
  itinerary,
  cities,
  countries,
  currencies,
  defaultCurrency,
}: {
  itinerary: ItineraryDetail;
  cities: City[];
  countries: Country[];
  currencies: string[];
  defaultCurrency: string;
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
