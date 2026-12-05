import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuthorLink } from "@/components/blog/post-card";
import { FavouriteButton } from "@/components/favourites/favourite-button";
import { PublicBudget } from "@/components/itineraries/public-budget";
import { PublicDays } from "@/components/itineraries/public-days";
import { PublicItineraryActions } from "@/components/itineraries/public-itinerary-actions";
import { publicFetch } from "@/lib/api/public";
import { dayCountLabel, formatCalendarDate } from "@/lib/itineraries/format";
import type { City, PublicItineraryDetail } from "@/lib/itineraries/types";

/**
 * ITN-21: a public itinerary, read-only, with its author credit and a Clone
 * button. ISR (spec section 9): it is the same for every visitor, so it is
 * rendered once and refreshed at most every 60 seconds; making it private or
 * deleting it refreshes it at once (ITN-20, lib/itineraries/revalidate.ts).
 * It sends no cookies (publicFetch), so its budget is in the guest default,
 * USD; anything that depends on the visitor (Clone or Edit, another
 * currency) is a Client Component.
 */
export const revalidate = 60;

/** None is built ahead of time; each is rendered on its first visit, then refreshed every 60 s. */
export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ id: string }> };

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

/**
 * The itinerary, or null when it is not public (not an id, private, hidden or
 * deleted: the API answers 400 or 404). Unlike publicFetch, any other failure
 * (backend restarting, 500) throws, so Next.js keeps the last good cached
 * page instead of caching "not found" for everyone. No cookies are sent, so
 * the page stays the same for every visitor.
 */
async function load(id: string): Promise<PublicItineraryDetail | null> {
  if (!/^[a-f0-9]{24}$/i.test(id)) return null;
  const res = await fetch(`${BACKEND_URL}/api/itineraries/public/${id}`, {
    headers: { Accept: "application/json" },
    next: { revalidate },
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`The itinerary could not load (${res.status}).`);
  return (await res.json()) as PublicItineraryDetail;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const itinerary = await load((await params).id);
  if (!itinerary) return { title: "Itinerary not found" };
  const description = `${dayCountLabel(itinerary.dayCount)} in ${itinerary.countries.map((c) => c.name).join(", ")}, by ${itinerary.author.name}.`;
  return { title: itinerary.title, description, openGraph: { title: itinerary.title, description } };
}

export default async function PublicItineraryPage({ params }: Props) {
  const { id } = await params;
  const [itinerary, cityList, currencyList] = await Promise.all([
    load(id),
    // Reference data rarely changes, so it is cached for an hour.
    publicFetch<City[]>("/api/cities", 3600),
    publicFetch<{ code: string }[]>("/api/currencies", 3600),
  ]);
  if (!itinerary) notFound();
  const cities = cityList ?? [];

  return (
    <article className="mx-auto grid max-w-3xl gap-8 py-6">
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

      <PublicBudget
        itineraryId={itinerary.id}
        initial={itinerary.budget}
        cities={cities}
        currencies={(currencyList ?? []).map((c) => c.code)}
      />
    </article>
  );
}
