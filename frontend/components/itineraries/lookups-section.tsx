import { CalendarDays } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import type { City, ItineraryDetail } from "@/lib/itineraries/types";
import { FlightLookup } from "./flight-lookup";
import { HotelLookup } from "./hotel-lookup";

/**
 * The editor's "Find hotels & flights" tab (ITN-25, ITN-26). Both searches
 * need days: hotels search a city group's dates, flights go to the first
 * day's city. The searches run in the browser; booking happens on the
 * hotel's and flight's own pages (Members 5 and 2).
 */
export function LookupsSection({
  itinerary,
  cities,
}: {
  itinerary: ItineraryDetail;
  cities: City[];
}) {
  if (itinerary.days.length === 0 || !itinerary.endDate) {
    return (
      <EmptyState
        icon={CalendarDays}
        title="Add days first"
        description="Hotels are searched for the dates of each city on your trip, and flights go to the first day's city."
      />
    );
  }
  const cityName = Object.fromEntries(cities.map((c) => [c.cityId, c.name]));
  const firstCity = itinerary.days[0].cityId;

  return (
    <section aria-labelledby="lookups-heading" className="grid gap-8">
      <h2 id="lookups-heading" className="sr-only">
        Find hotels and flights
      </h2>
      <FlightLookup
        itineraryId={itinerary.id}
        startDate={itinerary.startDate}
        endDate={itinerary.endDate}
        destinationName={cityName[firstCity] ?? firstCity}
      />
      <HotelLookup
        itineraryId={itinerary.id}
        groups={itinerary.groups}
        cityName={cityName}
      />
    </section>
  );
}
