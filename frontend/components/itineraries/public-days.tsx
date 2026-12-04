import { formatDay } from "@/lib/itineraries/format";
import type { City, ItineraryDetail } from "@/lib/itineraries/types";
import { ActivityCard, CostRow, GroupHeading } from "./itinerary-parts";

/**
 * ITN-21: the days of a public itinerary, read-only: grouped by city (ITN-09),
 * each with its notes, activities and images, and costs. The same parts as
 * the editor, without its buttons. A Server Component, so it is part of the
 * cached ISR page.
 */
export function PublicDays({ itinerary, cities }: { itinerary: ItineraryDetail; cities: City[] }) {
  const cityName = new Map(cities.map((c) => [c.cityId, c.name]));
  const days = new Map(itinerary.days.map((d) => [d.id, d]));

  if (itinerary.days.length === 0) {
    return <p className="text-sm text-muted-foreground">The author has not added any days yet.</p>;
  }

  return (
    <ol className="grid gap-5">
      {itinerary.groups.map((group) => (
        <li key={group.groupNumber} className="grid gap-2">
          <GroupHeading group={group} cityName={cityName} />
          <ol className="grid gap-2">
            {group.dayIds.map((dayId) => {
              const day = days.get(dayId);
              if (!day) return null;
              const hasCosts = day.budgetEntries.length > 0 || day.transportCosts.length > 0;
              return (
                <li key={day.id} className="grid gap-3 rounded-xl border bg-card p-4">
                  <div className="grid gap-0.5">
                    <p className="font-medium">
                      Day {day.dayNumber}
                      <span className="ml-2 text-sm font-normal text-muted-foreground">{formatDay(day.date)}</span>
                    </p>
                    {day.notes && <p className="text-sm whitespace-pre-line text-muted-foreground">{day.notes}</p>}
                  </div>

                  {day.activities.length > 0 && (
                    <ul className="grid gap-2">
                      {day.activities.map((activity) => (
                        <ActivityCard key={activity.id} activity={activity} largeImages />
                      ))}
                    </ul>
                  )}

                  {hasCosts && (
                    <ul className="grid divide-y rounded-lg border text-sm" aria-label={`Costs of day ${day.dayNumber}`}>
                      {day.budgetEntries.map((entry) => (
                        <CostRow key={entry.id} cost={{ kind: "entry", entry }} cityName={cityName} />
                      ))}
                      {day.transportCosts.map((cost) => (
                        <CostRow key={cost.id} cost={{ kind: "transport", transport: cost }} cityName={cityName} />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </li>
      ))}
    </ol>
  );
}
