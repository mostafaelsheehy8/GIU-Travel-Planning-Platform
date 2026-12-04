import { Heart, Hotel, Map as MapIcon, Star } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RemoveFavourite } from "@/components/favourites/remove-favourite";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { serverFetch } from "@/lib/api/server";
import { Role, type Page } from "@/lib/api/types";
import { requireUser } from "@/lib/auth/require";
import type { City, Favourite, FavouriteType } from "@/lib/favourites/types";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Favourites" };

const TABS: { type?: FavouriteType; label: string }[] = [
  { label: "All" },
  { type: "hotels", label: "Hotels" },
  { type: "itineraries", label: "Itineraries" },
];

function FavouriteRow({ favourite, cityName }: { favourite: Favourite; cityName: (id: string) => string }) {
  const kind = favourite.type === "hotels" ? "Hotel" : "Itinerary";
  const Icon = favourite.type === "hotels" ? Hotel : MapIcon;

  if (!favourite.available) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-4">
        <div className="flex items-center gap-3">
          <Icon aria-hidden className="size-5 text-muted-foreground" />
          <div>
            <p className="font-medium text-muted-foreground">{kind} no longer available</p>
            <p className="text-xs text-muted-foreground">
              It was deactivated or is no longer public. Saved {formatDate(favourite.savedAt)}.
            </p>
          </div>
        </div>
        <RemoveFavourite type={favourite.type} id={favourite.id} name={`This ${kind.toLowerCase()}`} />
      </li>
    );
  }

  if (favourite.hotel) {
    const hotel = favourite.hotel;
    return (
      <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
        <Link href={`/hotels/${hotel.id}`} className="flex min-w-0 items-center gap-4 hover:underline">
          {hotel.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- served by the backend through the /uploads rewrite
            <img src={hotel.photoUrl} alt="" className="size-16 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-muted">
              <Hotel aria-hidden className="size-6 text-muted-foreground" />
            </span>
          )}
          <span className="min-w-0">
            <span className="block truncate font-medium">{hotel.name}</span>
            <span className="flex items-center gap-1 text-sm text-muted-foreground">
              <span aria-label={`${hotel.starClass} stars`} className="flex">
                {Array.from({ length: hotel.starClass }, (_, i) => (
                  <Star key={i} aria-hidden className="size-3.5 fill-current" />
                ))}
              </span>
              · {cityName(hotel.cityId)}, {hotel.countryCode}
            </span>
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">Hotel</Badge>
          <RemoveFavourite type="hotels" id={hotel.id} name={hotel.name} />
        </div>
      </li>
    );
  }

  const itinerary = favourite.itinerary!;
  const places = [...itinerary.cities.map((c) => c.name), ...itinerary.countries.map((c) => c.name)];
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
      <Link href={`/itineraries/${itinerary.id}`} className="flex min-w-0 items-center gap-4 hover:underline">
        <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-muted">
          <MapIcon aria-hidden className="size-6 text-muted-foreground" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{itinerary.title}</span>
          <span className="block text-sm text-muted-foreground">
            {itinerary.dayCount} day{itinerary.dayCount === 1 ? "" : "s"} from {formatDate(itinerary.startDate)}
            {places.length > 0 && ` · ${places.slice(0, 3).join(", ")}${places.length > 3 ? "…" : ""}`}
          </span>
          <span className="block text-xs text-muted-foreground">By {itinerary.author.name}</span>
        </span>
      </Link>
      <div className="flex items-center gap-2">
        <Badge variant="secondary">Itinerary</Badge>
        <RemoveFavourite type="itineraries" id={itinerary.id} name={itinerary.title} />
      </div>
    </li>
  );
}

/**
 * BON-02 (bonus): the user's saved hotels and public itineraries.
 *
 * Dynamic SSR (spec section 9): the list belongs to one signed-in user and
 * changes when they save or remove something, so it is read per request with
 * serverFetch and never cached. The type tab and page are in the URL; only
 * the Remove buttons are Client Components.
 */
export default async function FavouritesPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; page?: string }>;
}) {
  // Only registered users have favourites (admins and moderators get 403).
  await requireUser([Role.USER]);
  const sp = await searchParams;
  const type = sp.type === "hotels" || sp.type === "itineraries" ? sp.type : undefined;
  const query = new URLSearchParams({ page: sp.page ?? "1", ...(type && { type }) });

  const [favourites, cities] = await Promise.all([
    serverFetch<Page<Favourite>>(`/api/favourites?${query}`),
    // Public reference data, for city names; the page still works without it.
    serverFetch<City[]>("/api/cities").catch(() => [] as City[]),
  ]);
  const names = new Map(cities.map((c) => [c.cityId, c.name]));
  const cityName = (id: string) => names.get(id) ?? id;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Favourites</h1>
        <p className="text-sm text-muted-foreground">Hotels and itineraries you saved, newest first.</p>
      </div>

      <nav aria-label="Favourite type" className="flex gap-1 border-b pb-2">
        {TABS.map((tab) => {
          const active = tab.type === type;
          return (
            <Link
              key={tab.label}
              href={tab.type ? `/account/favourites?type=${tab.type}` : "/account/favourites"}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground",
                active && "bg-muted font-medium text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {favourites.total === 0 ? (
        <EmptyState
          icon={Heart}
          title={type === "hotels" ? "No saved hotels" : type === "itineraries" ? "No saved itineraries" : "No favourites yet"}
          description="Use the Save button on a hotel or a public itinerary to keep it here."
          action={
            <div className="flex gap-2">
              <Link href="/hotels" className={buttonVariants({ variant: "outline" })}>
                Find hotels
              </Link>
              <Link href="/itineraries" className={buttonVariants({ variant: "outline" })}>
                Browse itineraries
              </Link>
            </div>
          }
        />
      ) : (
        <>
          <ul className="grid gap-3">
            {favourites.data.map((favourite) => (
              <FavouriteRow key={`${favourite.type}-${favourite.id}`} favourite={favourite} cityName={cityName} />
            ))}
          </ul>
          <Pagination page={favourites} params={{ type }} />
        </>
      )}
    </div>
  );
}
