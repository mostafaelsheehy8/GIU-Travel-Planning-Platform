import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HiddenItineraryFallback } from "@/components/itineraries/hidden-itinerary-fallback";
import { PublicItineraryView } from "@/components/itineraries/public-itinerary-view";
import { publicFetch } from "@/lib/api/public";
import { dayCountLabel } from "@/lib/itineraries/format";
import type { City, PublicItineraryDetail } from "@/lib/itineraries/types";

/**
 * ITN-21: a public itinerary, read-only, with its author credit and a Clone
 * button. ISR (spec section 9): it is the same for every visitor, so it is
 * rendered once and refreshed at most every 60 seconds; making it private or
 * deleting it refreshes it at once (ITN-20, lib/itineraries/revalidate.ts).
 * It sends no cookies (publicFetch), so its budget is in the guest default,
 * USD; anything that depends on the visitor (Clone or Edit, another
 * currency) is a Client Component. A hidden itinerary is not in the cache;
 * HiddenItineraryFallback shows it to its author and admins (GEN-10).
 */
export const revalidate = 60;

/** None is built ahead of time; each is rendered on its first visit, then refreshed every 60 s. */
export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ id: string }> };

const ITINERARY_ID = /^[a-f0-9]{24}$/i;

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

/**
 * The itinerary, or null when it is not public (not an id, private, hidden or
 * deleted: the API answers 400 or 404). Unlike publicFetch, any other failure
 * (backend restarting, 500) throws, so Next.js keeps the last good cached
 * page instead of caching "not found" for everyone. No cookies are sent, so
 * the page stays the same for every visitor.
 */
async function load(id: string): Promise<PublicItineraryDetail | null> {
  if (!ITINERARY_ID.test(id)) return null;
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
  // A hidden one is shown to its author and admins by the client fallback.
  if (!itinerary) return { title: "Itinerary" };
  const description = `${dayCountLabel(itinerary.dayCount)} in ${itinerary.countries.map((c) => c.name).join(", ")}, by ${itinerary.author.name}.`;
  return {
    title: itinerary.title,
    description,
    openGraph: { title: itinerary.title, description },
  };
}

export default async function PublicItineraryPage({ params }: Props) {
  const { id } = await params;
  if (!ITINERARY_ID.test(id)) notFound();
  const [itinerary, cityList] = await Promise.all([
    load(id),
    // Reference data rarely changes, so it is cached for an hour.
    publicFetch<City[]>("/api/cities", 3600),
  ]);
  // Not public: a hidden one may still be readable by its author or an admin (GEN-10).
  if (!itinerary) return <HiddenItineraryFallback id={id} />;
  return <PublicItineraryView itinerary={itinerary} cities={cityList ?? []} />;
}
