import Link from "next/link";
import { MapPin } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import type { HotelSearchResult } from "@/lib/hotels/types";
import { RatingSummary, StarClass } from "./rating";

/**
 * HTL-11, HTL-12: one hotel in the results. The link keeps the dates, guests
 * and rooms, so the hotel page shows the rooms free for the same stay (HTL-15).
 */
export function HotelResultCard({ hotel, stay }: { hotel: HotelSearchResult; stay: URLSearchParams }) {
  return (
    <article className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="grid gap-1">
        <h2 className="text-lg font-semibold">
          <Link href={`/hotels/${hotel.id}?${stay}`} className="hover:underline">
            {hotel.name}
          </Link>
        </h2>
        <StarClass stars={hotel.starClass} />
        <p className="flex items-center gap-1 text-sm text-muted-foreground">
          <MapPin aria-hidden className="size-3.5" />
          {hotel.city.name}, {hotel.country.name}
        </p>
        <RatingSummary averageRating={hotel.averageRating} ratingCount={hotel.ratingCount} />
      </div>
      <div className="grid gap-1 sm:text-right">
        <p className="text-sm text-muted-foreground">From</p>
        <p className="text-xl font-semibold">{formatMoney(hotel.cheapestPricePerNight, hotel.currency)}</p>
        <p className="text-sm text-muted-foreground">per night</p>
        <Link href={`/hotels/${hotel.id}?${stay}`} className={buttonVariants({ className: "mt-1" })}>
          See rooms
        </Link>
      </div>
    </article>
  );
}
