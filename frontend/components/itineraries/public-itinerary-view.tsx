import { Suspense } from "react";
import { AuthorLink } from "@/components/blog/post-card";
import { FavouriteButton } from "@/components/favourites/favourite-button";
import { Badge } from "@/components/ui/badge";
import { dayCountLabel, formatCalendarDate } from "@/lib/itineraries/format";
import type { City, PublicItineraryDetail } from "@/lib/itineraries/types";
import { PublicBudget } from "./public-budget";
import { PublicDays } from "./public-days";
import { PublicItineraryActions } from "./public-itinerary-actions";

/**
 * ITN-21: a public itinerary, read-only, with its author credit and actions.
 * Shared by the cached (ISR) page and by the fallback that shows a hidden
 * itinerary to its author and admins (GEN-10). No hooks, so it works in both.
 */
export function PublicItineraryView({ itinerary, cities }: { itinerary: PublicItineraryDetail; cities: City[] }) {
  return (
    <article className="mx-auto grid max-w-3xl gap-8">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-tight break-words">{itinerary.title}</h1>
          {/* useRequireAuth reads the URL, which needs a Suspense boundary on a cached page. */}
          <Suspense fallback={null}>
            <div className="flex items-center gap-2">
              {/* BON-02 (Member 4): save it to My favourites; checks the visitor in the browser. */}
              <FavouriteButton type="itineraries" id={itinerary.id} />
              <PublicItineraryActions itineraryId={itinerary.id} authorId={itinerary.author.id} />
            </div>
          </Suspense>
        </div>
        {itinerary.isHidden && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="destructive">Hidden by an admin</Badge>
            Only its author and admins can see it.
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          By <AuthorLink author={itinerary.author} />
          {itinerary.clonedFrom && <> · based on an itinerary by {itinerary.clonedFrom.author.name}</>}
        </p>
        <p className="text-sm text-muted-foreground">
          {itinerary.countries.map((c) => c.name).join(", ")}
          {" · "}
          {itinerary.endDate
            ? `${formatCalendarDate(itinerary.startDate)} – ${formatCalendarDate(itinerary.endDate)}`
            : `Starts ${formatCalendarDate(itinerary.startDate)}`}
          {" · "}
          {dayCountLabel(itinerary.dayCount)}
        </p>
      </header>

      <section aria-labelledby="public-days-heading" className="grid gap-4">
        <h2 id="public-days-heading" className="text-lg font-semibold tracking-tight">
          Days
        </h2>
        <PublicDays itinerary={itinerary} cities={cities} />
      </section>

      <PublicBudget itineraryId={itinerary.id} initial={itinerary.budget} cities={cities} />
    </article>
  );
}
